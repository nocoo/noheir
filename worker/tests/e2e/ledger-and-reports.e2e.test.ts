import { beforeEach, describe, expect, test } from "vitest";
import { cleanupUser } from "./helpers/cleanup";
import { api, delA, getA, postA, rawFetch, TEST_USER_A, TEST_USER_B } from "./helpers/client";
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
      postA(
        `/api/${kind}/import`,
        { year, rows: [makeRow({ year, date: `${year}-06-15`, note })] },
        undefined,
        userId,
      );
    await seed(TEST_USER_A, 2025, "survives-failure");
    await seed(TEST_USER_A, 2024, "prior-year");
    await seed(TEST_USER_B, 2025, "other-user");

    expect(
      (
        await rawFetch({
          method: "POST",
          path: `/api/${kind}/import`,
          body: { year: 2025, rows: [] },
        })
      ).status,
    ).toBe(400);
    expect((await getA<{ count: number }>(`/api/${kind}/years/2025/count`)).count).toBe(1);

    const failRows = [
      ...Array.from({ length: 1200 }, (_, i) =>
        makeRow({ id: `rb-${kind}-${i}`, note: "x".repeat(500) }),
      ),
      makeRow({ note: "test-injected-write-failure" }),
    ];
    expect(
      (
        await rawFetch({
          method: "POST",
          path: `/api/${kind}/import`,
          body: { year: 2025, rows: failRows },
        })
      ).status,
    ).toBe(500);
    expect(
      (await getA<Record<string, Array<{ note: string }>>>(`/api/${kind}/years/2025`))[kind]?.[0]
        ?.note,
    ).toBe("survives-failure");

    expect(
      (
        await postA<{ imported: number }>(`/api/${kind}/import`, {
          year: 2025,
          rows: [makeRow({ note: "r1" }), makeRow({ note: "r2" })],
        })
      ).imported,
    ).toBe(2);
    for (const [path, userId, count] of [
      [`/api/${kind}/years/2025/count`, TEST_USER_A, 2],
      [`/api/${kind}/years/2024/count`, TEST_USER_A, 1],
      [`/api/${kind}/years/2025/count`, TEST_USER_B, 1],
    ] as const)
      expect((await getA<{ count: number }>(path, userId)).count).toBe(count);
  });

  test("reports, metadata, settings, and backup export/import roundtrip", async () => {
    await postA("/api/data/import", {
      transactions: [
        makeTransaction({ type: "income", primaryCategory: "工资", amountCents: 200000 }),
        makeTransaction({ type: "expense", primaryCategory: "餐饮", amountCents: 5000 }),
      ],
      transfers: [makeTransfer()],
    });
    expect(await getA("/api/reports/metadata")).toMatchObject({
      transaction_count: 2,
      transfer_count: 1,
      years: [2025],
    });
    for (const path of [
      "/api/reports/yearly-summary?year=2025",
      "/api/reports/category-summary?year=2025&type=expense",
      "/api/reports/account-summary?year=2025",
      "/api/reports/flow-summary?year=2025",
    ])
      expect((await rawFetch({ path })).status).toBe(200);

    const exported = await getA<{ transactions: unknown[]; transfers: unknown[] }>(
      "/api/data/export",
    );
    expect([exported.transactions.length, exported.transfers.length]).toEqual([2, 1]);
    expect(
      await postA("/api/data/import", {
        transactions: exported.transactions,
        transfers: exported.transfers,
      }),
    ).toEqual({ transactions_imported: 2, transfers_imported: 1 });
    expect(
      (
        await api<{ settings: { siteName: string } }>({
          method: "PUT",
          path: "/api/settings",
          body: { siteName: "Noheir E2E", settings: '{"theme":"dark"}' },
        })
      ).settings.siteName,
    ).toBe("Noheir E2E");
    expect((await delA<{ success: boolean }>("/api/settings")).success).toBe(true);
  });
});
