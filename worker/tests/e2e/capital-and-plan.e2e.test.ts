import { beforeEach, describe, expect, test } from "vitest";
import { cleanupUser } from "./helpers/cleanup";
import { api, rawFetch, TEST_USER_A } from "./helpers/client";
import { makeContributionLog, makeProduct, makeUnit } from "./helpers/seed";

beforeEach(async () => {
  await cleanupUser(TEST_USER_A);
});

describe("E2E: Products, units, atomic commit, contribution logs & recurring plan", () => {
  test("products, units, atomic commit & contribution logs lifecycle", async () => {
    const { product: p1 } = await api<{ product: { id: string; version: number } }>({
      method: "POST",
      path: "/api/products",
      userId: TEST_USER_A,
      body: makeProduct({ name: "Prod 1" }),
    });
    const { product: p2 } = await api<{ product: { id: string; version: number } }>({
      method: "POST",
      path: "/api/products",
      userId: TEST_USER_A,
      body: makeProduct({ name: "Prod 2", code: "P2" }),
    });

    const pSum = await api<{ total_products: number }>({
      path: "/api/products/summary",
      userId: TEST_USER_A,
    });
    expect(pSum.total_products).toBe(2);

    const { unit } = await api<{ unit: { id: string; version: number; amountCents: number } }>({
      method: "POST",
      path: "/api/units",
      userId: TEST_USER_A,
      body: makeUnit({ productId: p1.id, amountCents: 100000 }),
    });
    expect(
      (
        await api<{ total_units: number }>({
          path: "/api/units/summary?currency=CNY",
          userId: TEST_USER_A,
        })
      ).total_units,
    ).toBe(1);

    // Atomic commit: switch product + set available date; stale If-Match rejected
    const snapshot = await api<{ version: number; expected: Record<string, unknown> }>({
      path: `/api/units/${unit.id}/logs`,
      userId: TEST_USER_A,
    });
    expect(
      (
        await rawFetch({
          method: "POST",
          path: `/api/units/${unit.id}/commit`,
          userId: TEST_USER_A,
          version: snapshot.version + 9,
          body: { expected: snapshot.expected, metadata: { unitNote: "stale" } },
        })
      ).status,
    ).toBe(409);

    const committed = await api<{ unit: { version: number; productId: string } }>({
      method: "POST",
      path: `/api/units/${unit.id}/commit`,
      userId: TEST_USER_A,
      version: snapshot.version,
      body: {
        expected: snapshot.expected,
        operations: [
          { kind: "switch_product", toProductId: p2.id, pnlCents: 1200 },
          { kind: "set_available_date", availableDate: "2026-08-01" },
        ],
        operationDate: "2026-04-15",
        commitNote: "rebalance",
      },
    });
    expect(committed.unit.productId).toBe(p2.id);

    // Contribution log create, summary, soft-delete, restore
    const { log } = await api<{ log: { id: string; version: number } }>({
      method: "POST",
      path: "/api/contribution-logs",
      userId: TEST_USER_A,
      body: makeContributionLog({ unitId: unit.id, productId: p2.id }),
    });
    const logSum = await api<{ summary: { totalInvested: number } }>({
      path: `/api/contribution-logs/summary/unit/${unit.id}`,
      userId: TEST_USER_A,
    });
    expect(logSum.summary.totalInvested).toBeGreaterThan(0);

    await api({
      method: "DELETE",
      path: `/api/contribution-logs/${log.id}`,
      version: log.version,
      userId: TEST_USER_A,
    });
    const restored = await api<{ log: { deletedAt: number | null } }>({
      method: "POST",
      path: `/api/contribution-logs/${log.id}/restore`,
      version: log.version + 1,
      userId: TEST_USER_A,
      body: {},
    });
    expect(restored.log.deletedAt).toBeNull();
  });

  test("expense categories and recurring expenses state machine guard", async () => {
    const { category } = await api<{ category: { id: string; version: number } }>({
      method: "POST",
      path: "/api/expense-categories",
      userId: TEST_USER_A,
      body: { name: "订阅", colorToken: "chart-2" },
    });
    const { rule } = await api<{ rule: { id: string; version: number; status: string } }>({
      method: "POST",
      path: "/api/recurring-expenses",
      userId: TEST_USER_A,
      body: {
        name: "Cloud",
        amountCents: 9900,
        currency: "CNY",
        categoryId: category.id,
        frequency: "monthly",
        dayOfMonth: 5,
        startDate: "2026-01-01",
      },
    });
    expect(rule.status).toBe("active");

    // active -> pause -> resume -> end; ended cannot resume
    await api({
      method: "POST",
      path: `/api/recurring-expenses/${rule.id}/state`,
      version: 1,
      userId: TEST_USER_A,
      body: { transition: "pause" },
    });
    await api({
      method: "POST",
      path: `/api/recurring-expenses/${rule.id}/state`,
      version: 2,
      userId: TEST_USER_A,
      body: { transition: "resume" },
    });
    await api({
      method: "POST",
      path: `/api/recurring-expenses/${rule.id}/state`,
      version: 3,
      userId: TEST_USER_A,
      body: { transition: "end" },
    });
    expect(
      (
        await rawFetch({
          method: "POST",
          path: `/api/recurring-expenses/${rule.id}/state`,
          version: 4,
          userId: TEST_USER_A,
          body: { transition: "resume" },
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await rawFetch({
          method: "DELETE",
          path: `/api/recurring-expenses/${rule.id}`,
          version: 4,
          userId: TEST_USER_A,
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await rawFetch({
          method: "DELETE",
          path: `/api/expense-categories/${category.id}`,
          version: 1,
          userId: TEST_USER_A,
        })
      ).status,
    ).toBe(204);
  });
});
