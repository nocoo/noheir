import { beforeEach, describe, expect, test } from "vitest";
import { cleanupUser } from "./helpers/cleanup";
import { api, rawFetch, TEST_USER_A, TEST_USER_B } from "./helpers/client";
import { makeTransaction, makeTransfer } from "./helpers/seed";

beforeEach(async () => {
  await cleanupUser(TEST_USER_A);
  await cleanupUser(TEST_USER_B);
});

describe("E2E: Ledger CRUD, atomic year import, backup & reports", () => {
  test.each([
    ["transactions", "transaction", makeTransaction],
    ["transfers", "transfer", makeTransfer],
  ] as const)(
    "%s CRUD, If-Match, ownership immunity & atomic year replace/rollback",
    async (kind, key, makeRow) => {
      const created = (
        await api<Record<string, { id: string; version: number; userId: string }>>({
          method: "POST",
          path: `/api/${kind}`,
          userId: TEST_USER_A,
          body: makeRow({ note: "survives-failure" }),
        })
      )[key]!;
      expect(created.userId).toBe(TEST_USER_A);

      // Stale If-Match rejected; valid update succeeds; ownership cannot be spoofed
      expect(
        (
          await rawFetch({
            method: "PUT",
            path: `/api/${kind}/${created.id}`,
            userId: TEST_USER_A,
            version: 99,
            body: { note: "stale" },
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await rawFetch({
            method: "PUT",
            path: `/api/${kind}/${created.id}`,
            userId: TEST_USER_A,
            version: created.version,
            body: { userId: TEST_USER_B, note: "spoof" },
          })
        ).status,
      ).toBe(400);

      // Other year + other user preserved on year replace
      await api({
        method: "POST",
        path: `/api/${kind}`,
        userId: TEST_USER_A,
        body: makeRow({ year: 2024, date: "2024-06-15" }),
      });
      await api({ method: "POST", path: `/api/${kind}`, userId: TEST_USER_B, body: makeRow() });

      // Validation fails before deleting existing rows
      expect(
        (
          await rawFetch({
            method: "POST",
            path: `/api/${kind}/import`,
            userId: TEST_USER_A,
            body: { year: 2025, rows: [] },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await api<{ count: number }>({
            path: `/api/${kind}/years/2025/count`,
            userId: TEST_USER_A,
          })
        ).count,
      ).toBe(1);

      // Injected DB write failure rolls back entire chunked batch atomically
      const failRows = Array.from({ length: 1200 }, (_, i) =>
        makeRow({ id: `rb-${kind}-${i}`, note: "x".repeat(500) }),
      );
      failRows.push(makeRow({ note: "test-injected-write-failure" }));
      expect(
        (
          await rawFetch({
            method: "POST",
            path: `/api/${kind}/import`,
            userId: TEST_USER_A,
            body: { year: 2025, rows: failRows },
          })
        ).status,
      ).toBe(500);
      expect(
        (await rawFetch({ path: `/api/${kind}/${created.id}`, userId: TEST_USER_A })).status,
      ).toBe(200);

      // Valid atomic year replacement
      const imported = await api<{ imported: number }>({
        method: "POST",
        path: `/api/${kind}/import`,
        userId: TEST_USER_A,
        body: { year: 2025, rows: [makeRow({ note: "r1" }), makeRow({ note: "r2" })] },
      });
      expect(imported.imported).toBe(2);
      expect(
        (
          await api<{ count: number }>({
            path: `/api/${kind}/years/2025/count`,
            userId: TEST_USER_A,
          })
        ).count,
      ).toBe(2);
      expect(
        (
          await api<{ count: number }>({
            path: `/api/${kind}/years/2024/count`,
            userId: TEST_USER_A,
          })
        ).count,
      ).toBe(1);
      expect(
        (
          await api<{ count: number }>({
            path: `/api/${kind}/years/2025/count`,
            userId: TEST_USER_B,
          })
        ).count,
      ).toBe(1);
    },
  );

  test("reports, metadata, settings, and backup export/import roundtrip", async () => {
    await api({
      method: "POST",
      path: "/api/transactions/bulk",
      userId: TEST_USER_A,
      body: {
        rows: [
          makeTransaction({ type: "income", primaryCategory: "工资", amountCents: 200000 }),
          makeTransaction({ type: "expense", primaryCategory: "餐饮", amountCents: 5000 }),
        ],
      },
    });
    await api({
      method: "POST",
      path: "/api/transfers",
      userId: TEST_USER_A,
      body: makeTransfer(),
    });

    const meta = await api<{ transaction_count: number; transfer_count: number; years: number[] }>({
      path: "/api/reports/metadata",
      userId: TEST_USER_A,
    });
    expect(meta).toMatchObject({ transaction_count: 2, transfer_count: 1, years: [2025] });

    for (const path of [
      "/api/reports/yearly-summary?year=2025",
      "/api/reports/category-summary?year=2025&type=expense",
      "/api/reports/account-summary?year=2025",
      "/api/reports/flow-summary?year=2025",
      "/api/reports/monthly-summary?year=2025&month=6",
    ]) {
      expect((await rawFetch({ path, userId: TEST_USER_A })).status).toBe(200);
    }

    const exported = await api<{ transactions: unknown[]; transfers: unknown[] }>({
      path: "/api/data/export",
      userId: TEST_USER_A,
    });
    expect(exported.transactions).toHaveLength(2);
    expect(exported.transfers).toHaveLength(1);

    const restored = await api<{ transactions_imported: number; transfers_imported: number }>({
      method: "POST",
      path: "/api/data/import",
      userId: TEST_USER_A,
      body: { transactions: exported.transactions, transfers: exported.transfers },
    });
    expect(restored).toEqual({ transactions_imported: 2, transfers_imported: 1 });

    const saved = await api<{ settings: { siteName: string } }>({
      method: "PUT",
      path: "/api/settings",
      userId: TEST_USER_A,
      body: { siteName: "Noheir E2E", settings: '{"theme":"dark"}' },
    });
    expect(saved.settings.siteName).toBe("Noheir E2E");
    expect(
      (
        await api<{ success: boolean }>({
          method: "DELETE",
          path: "/api/settings",
          userId: TEST_USER_A,
        })
      ).success,
    ).toBe(true);
  });
});
