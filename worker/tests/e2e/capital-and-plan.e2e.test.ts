import { beforeEach, describe, expect, test } from "vitest";
import { cleanupUser } from "./helpers/cleanup";
import { delA, getA, postA, rawFetch, TEST_USER_A } from "./helpers/client";
import { makeContributionLog, makeProduct, makeUnit } from "./helpers/seed";

const rawSt = async (opts: Parameters<typeof rawFetch>[0]) => (await rawFetch(opts)).status;
beforeEach(() => cleanupUser(TEST_USER_A));

describe("E2E: Products, units, atomic commit, contribution logs & recurring plan", () => {
  test("products, units, atomic commit & contribution logs lifecycle", async () => {
    const { product: p1 } = await postA<{ product: { id: string } }>(
      "/api/products",
      makeProduct({ name: "Prod 1" }),
    );
    const { product: p2 } = await postA<{ product: { id: string } }>(
      "/api/products",
      makeProduct({ name: "Prod 2", code: "P2" }),
    );
    const { unit } = await postA<{ unit: { id: string } }>(
      "/api/units",
      makeUnit({ productId: p1.id, amountCents: 100000 }),
    );
    expect((await getA<{ units: unknown[] }>("/api/units?with_products=true")).units).toHaveLength(
      1,
    );

    const snap = await getA<{ version: number; expected: Record<string, unknown> }>(
      `/api/units/${unit.id}/logs`,
    );
    expect(
      await rawSt({
        method: "POST",
        path: `/api/units/${unit.id}/commit`,
        version: snap.version + 9,
        body: { expected: snap.expected, metadata: { unitNote: "stale" } },
      }),
    ).toBe(412);
    const committed = await postA<{ unit: { productId: string } }>(
      `/api/units/${unit.id}/commit`,
      {
        expected: snap.expected,
        operations: [
          { kind: "switch_product", toProductId: p2.id, pnlCents: 1200 },
          { kind: "set_available_date", availableDate: "2026-08-01" },
        ],
        operationDate: "2026-04-15",
        commitNote: "rebalance",
      },
      snap.version,
    );
    expect(committed.unit.productId).toBe(p2.id);

    const { log } = await postA<{ log: { id: string; version: number } }>(
      "/api/contribution-logs",
      makeContributionLog({ unitId: unit.id, productId: p2.id }),
    );
    expect(
      (await postA<{ total: number }>("/api/contribution-logs/search", { unitId: unit.id })).total,
    ).toBeGreaterThan(0);
    await delA(`/api/contribution-logs/${log.id}`, log.version);
    expect(
      (
        await postA<{ log: { deletedAt: number | null } }>(
          `/api/contribution-logs/${log.id}/restore`,
          {},
          log.version + 1,
        )
      ).log.deletedAt,
    ).toBeNull();
  });

  test("expense categories and recurring expenses state machine guard", async () => {
    const { category } = await postA<{ category: { id: string } }>("/api/expense-categories", {
      name: "订阅",
      colorToken: "chart-2",
    });
    const { rule } = await postA<{ rule: { id: string; status: string } }>(
      "/api/recurring-expenses",
      {
        name: "Cloud",
        amountCents: 9900,
        currency: "CNY",
        categoryId: category.id,
        frequency: "monthly",
        dayOfMonth: 5,
        startDate: "2026-01-01",
      },
    );
    expect(rule.status).toBe("active");
    for (const [transition, v] of [
      ["pause", 1],
      ["resume", 2],
      ["end", 3],
    ] as const)
      await postA(`/api/recurring-expenses/${rule.id}/state`, { transition }, v);
    expect(
      await rawSt({
        method: "POST",
        path: `/api/recurring-expenses/${rule.id}/state`,
        version: 4,
        body: { transition: "resume" },
      }),
    ).toBe(409);
    expect(
      await rawSt({ method: "DELETE", path: `/api/recurring-expenses/${rule.id}`, version: 4 }),
    ).toBe(204);
    expect(
      await rawSt({ method: "DELETE", path: `/api/expense-categories/${category.id}`, version: 1 }),
    ).toBe(204);
  });
});
