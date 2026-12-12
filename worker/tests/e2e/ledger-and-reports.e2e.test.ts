import { beforeEach, describe, expect, test } from "vitest";
import { cleanupUser } from "./helpers/cleanup";
import { api, rawFetch, TEST_USER_A, TEST_USER_B } from "./helpers/client";
import { makeTransaction, makeTransfer } from "./helpers/seed";

beforeEach(async () => {
  await cleanupUser(TEST_USER_A);
  await cleanupUser(TEST_USER_B);
});

describe("E2E: Atomic year import, rollback, backup & reports", () => {
  test.each([
    ["transactions", makeTransaction],
    ["transfers", makeTransfer],
  ] as const)("%s atomic year replace, isolation & rollback", async (kind, makeRow) => {
    const seed = (userId: string, year: number, note: string) =>
      api({
        method: "POST",
        path: `/api/${kind}/import`,
        userId,
        body: { year, rows: [makeRow({ year, date: `${year}-06-15`, note })] },
      });
    await seed(TEST_USER_A, 2025, "survives-failure");
    await seed(TEST_USER_A, 2024, "prior-year");
    await seed(TEST_USER_B, 2025, "other-user");

    // Validation fails before deleting existing rows
    const bad = await rawFetch({
      method: "POST",
      path: `/api/${kind}/import`,
      userId: TEST_USER_A,
      body: { year: 2025, rows: [] },
    });
    expect(bad.status).toBe(400);
    expect(
      (await api<{ count: number }>({ path: `/api/${kind}/years/2025/count`, userId: TEST_USER_A }))
        .count,
    ).toBe(1);

    // Injected DB write failure rolls back entire chunked batch atomically
    const failRows = Array.from({ length: 1200 }, (_, i) =>
      makeRow({ id: `rb-${kind}-${i}`, note: "x".repeat(500) }),
    );
    failRows.push(makeRow({ note: "test-injected-write-failure" }));
    const failed = await rawFetch({
      method: "POST",
      path: `/api/${kind}/import`,
      userId: TEST_USER_A,
      body: { year: 2025, rows: failRows },
    });
    expect(failed.status).toBe(500);
    const afterFail = await api<Record<string, Array<{ note: string }>>>({
      path: `/api/${kind}/years/2025`,
      userId: TEST_USER_A,
    });
    expect(afterFail[kind]?.[0]?.note).toBe("survives-failure");

    // Valid atomic year replacement preserves other year & other user
    const imported = await api<{ imported: number }>({
      method: "POST",
      path: `/api/${kind}/import`,
      userId: TEST_USER_A,
      body: { year: 2025, rows: [makeRow({ note: "r1" }), makeRow({ note: "r2" })] },
    });
    expect(imported.imported).toBe(2);
    for (const [path, userId, count] of [
      [`/api/${kind}/years/2025/count`, TEST_USER_A, 2],
      [`/api/${kind}/years/2024/count`, TEST_USER_A, 1],
      [`/api/${kind}/years/2025/count`, TEST_USER_B, 1],
    ] as const) {
      expect((await api<{ count: number }>({ path, userId })).count).toBe(count);
    }
  });

  test("reports, metadata, settings, and backup export/import roundtrip", async () => {
    await api({
      method: "POST",
      path: "/api/data/import",
      userId: TEST_USER_A,
      body: {
        transactions: [
          makeTransaction({ type: "income", primaryCategory: "工资", amountCents: 200000 }),
          makeTransaction({ type: "expense", primaryCategory: "餐饮", amountCents: 5000 }),
        ],
        transfers: [makeTransfer()],
      },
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
