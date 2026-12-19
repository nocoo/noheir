import { beforeEach, describe, expect, test, vi } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import { accountsLoader } from "@/app/accounts/page";
import {
  clearAllData,
  createExpenseCategory,
  createRecurringExpense,
  deleteExpenseCategory,
  deleteRecurringExpense,
  endRecurringExpense,
  exportBackup,
  pauseRecurringExpense,
  restoreBackup,
  resumeRecurringExpense,
  updateExpenseCategory,
  updateRecurringExpense,
} from "@/app/actions";
import { cashflowLoader } from "@/app/cashflow/page";
import { healthLoader } from "@/app/health/page";
import { overviewLoader } from "@/app/page";
import { financeApi } from "@/lib/finance-api";
import { NAV_GROUPS } from "@/lib/navigation";
import { workerDbClient } from "@/lib/worker-db-client";

import cloudflareConfig from "../../cloudflare.config.ts";

vi.mock("@/lib/finance-api", () => ({
  financeApi: Object.fromEntries(
    "getFinancialPreferences getBalanceSheet getAccountBalances listBalanceAnchors listAccountClassifications replaceAccountClassifications replaceBalanceAnchors resetFinancialPreferences"
      .split(" ")
      .map((k) => [k, vi.fn()]),
  ),
}));
vi.mock("@/lib/worker-db-client", () => ({
  workerDbClient: Object.fromEntries(
    "getMetadata getYearlySummary getCategorySummary getFlowSummary searchTransactions getAllTransactionsByYear getAllTransfersByYear exportData importData listProducts deleteProduct listUnits deleteUnit listRecurringExpenses createExpenseCategory updateExpenseCategory deleteExpenseCategory createRecurringExpense updateRecurringExpense deleteRecurringExpense transitionRecurringExpense"
      .split(" ")
      .map((k) => [k, vi.fn()]),
  ),
}));
const mv = <T>(fn: T, v: unknown) => vi.mocked(fn as ReturnType<typeof vi.fn>).mockResolvedValue(v);

beforeEach(() => vi.resetAllMocks());

describe("architectural invariants, actions & single-currency guards", () => {
  test("cloudflare.config & retirement boundaries hold", () => {
    const w = cloudflareConfig.worker;
    const env = w?.env as Record<string, { value?: string }> | undefined;
    expect([
      w?.assets?.runWorkerFirst,
      w?.workersDev,
      w?.previewUrls,
      env?.ENVIRONMENT?.value,
    ]).toEqual([true, false, false, "production"]);
    expect(env).not.toHaveProperty("LOCAL_USER_EMAIL");
    expect(env?.CF_ACCESS_AUD?.value).toBe(
      "19d100ea22080f644154aad7b35785c1381874d27dec7fd238a2cb8fd7d640ee",
    );
    expect(cloudflareConfig).not.toHaveProperty("environments");

    const deps = JSON.parse(readFileSync("package.json", "utf8")).dependencies;
    expect([deps["@modelcontextprotocol/sdk"], deps["@nocoo/base-mcp"]]).toEqual([
      undefined,
      undefined,
    ]);
    for (const p of [
      "worker/src/mcp.ts",
      "src/lib/mcp",
      "src/app/ai-insight",
      "src/app/ai-settings",
      "src/app/mcp-tokens",
      "src/domain/settings/ai-config.ts",
      "src/domain/settings/mcp-config.ts",
    ])
      expect(existsSync(p), p).toBe(false);
    const paths = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href));
    for (const p of ["/api-keys", "/analyses", "/plan"]) expect(paths).toContain(p);
    expect(readFileSync("src/routes.tsx", "utf8")).not.toMatch(/ai-insight|ai-settings|mcp-tokens/);
    expect(readFileSync("scripts/demo-catalog.ts", "utf8")).not.toMatch(
      /mcp_clients|mcp_tokens|ai_config/,
    );
  });

  test("data, category & recurring actions handle success and validation failure", async () => {
    const cat = { id: "c1", version: 1, name: "A", colorToken: "chart-1", sortOrder: 0 };
    const rule = {
      id: "r1",
      version: 1,
      name: "Rent",
      categoryId: null,
      amountCents: 1000,
      currency: "CNY",
      account: null,
      frequency: "monthly",
      interval: 1,
      dayOfMonth: 1,
      monthOfYear: null,
      weekday: null,
      startDate: "2026-01-01",
      endDate: null,
      status: "active",
      endedAt: null,
      note: null,
    };
    mv(workerDbClient.exportData, {
      transactions: [],
      transfers: [],
      products: [],
      units: [],
      settings: null,
      exported_at: "2026-01-01",
    });
    mv(workerDbClient.importData, { transactions_imported: 0, transfers_imported: 0 });
    mv(workerDbClient.listProducts, { products: [{ id: "p1", version: 1 }], total_returned: 1 });
    mv(workerDbClient.listUnits, { units: [{ id: "u1", version: 1 }], total_returned: 1 });
    mv(financeApi.listAccountClassifications, { data: [], meta: { dataRevision: 1 } });
    mv(financeApi.listBalanceAnchors, { data: [], meta: { dataRevision: 1 } });
    mv(financeApi.getFinancialPreferences, { data: { version: 1 }, meta: {} });
    mv(workerDbClient.createExpenseCategory, { category: cat });
    mv(workerDbClient.updateExpenseCategory, { category: { ...cat, version: 2, name: "B" } });
    mv(workerDbClient.deleteExpenseCategory, undefined);
    mv(workerDbClient.createRecurringExpense, { rule });
    mv(workerDbClient.updateRecurringExpense, { rule });
    mv(workerDbClient.deleteRecurringExpense, undefined);
    mv(workerDbClient.transitionRecurringExpense, { success: true });

    const rBase = {
      currency: "CNY" as const,
      frequency: "monthly" as const,
      interval: 1,
      startDate: "2026-01-01",
    };
    for (const [res, ok] of [
      [await exportBackup(), true],
      [await restoreBackup({ transactions: [], transfers: [] }), true],
      [await clearAllData(), true],
      [await createExpenseCategory({ name: "A", colorToken: "chart-1" }), true],
      [await createExpenseCategory({ name: "", colorToken: "bad" }), false],
      [await updateExpenseCategory("c1", { name: "B", colorToken: "chart-1" }, 1), true],
      [await deleteExpenseCategory("c1", 2), true],
      [await createRecurringExpense({ ...rBase, name: "Rent", amount: 10, dayOfMonth: 1 }), true],
      [await createRecurringExpense({ ...rBase, name: "", amount: 0 }), false],
      [await updateRecurringExpense("r1", { name: "Rent2" }, 1), true],
      [await deleteRecurringExpense("r1", 1), true],
      [await pauseRecurringExpense("r1", 1), true],
      [await resumeRecurringExpense("r1", 2), true],
      [await endRecurringExpense("r1", 3), true],
    ] as const)
      expect(res.success).toBe(ok);
  });

  test("single-currency loaders filter mixed raw rows defensively", async () => {
    const request = new Request("https://example.test/?year=2026");
    const rows = ["CNY", "USD"].map((currency) => ({
      id: currency,
      account: "A",
      currency,
      amountCents: 100,
      type: "income",
      date: "2026-01-02",
      year: 2026,
      month: 1,
    }));
    mv(workerDbClient.getMetadata, { years: [2026] });
    mv(workerDbClient.getYearlySummary, {
      months: [],
      totals: { income: 100, expense: 50, count: 2 },
    });
    mv(workerDbClient.getCategorySummary, { categories: [] });
    mv(workerDbClient.getFlowSummary, { account_to_category: [], category_to_subcategory: [] });
    mv(workerDbClient.searchTransactions, { transactions: rows, total_returned: 2 });
    mv(workerDbClient.getAllTransactionsByYear, { transactions: rows, total_returned: 2 });
    mv(workerDbClient.getAllTransfersByYear, { transfers: [], total_returned: 0 });
    mv(workerDbClient.listUnits, { units: [], total_returned: 0 });
    mv(workerDbClient.listRecurringExpenses, { rules: [] });
    mv(financeApi.getBalanceSheet, { data: [], meta: {} });
    mv(financeApi.getAccountBalances, { data: [], meta: {} });
    mv(financeApi.getFinancialPreferences, {
      data: {
        savingsRateTarget: 30,
        activeIncomeCategories: ["Salary"],
        fixedExpenseCategories: ["Rent"],
      },
      meta: {},
    });
    mv(financeApi.listBalanceAnchors, {
      data: ["CNY", "USD"].map((currency) => ({
        accountName: "A",
        date: "2026-01-01",
        balanceCents: currency === "CNY" ? 1000 : 9900,
        currency,
      })),
      meta: {},
    });

    for (const loader of [overviewLoader, cashflowLoader, healthLoader])
      expect((await loader({ request })).transactions.map((r) => r.currency)).toEqual(["CNY"]);
    expect((await accountsLoader({ request })).summary).toMatchObject({
      initialBalance: 10,
      finalBalance: 11,
      hasAnchor: true,
    });
  });
});
