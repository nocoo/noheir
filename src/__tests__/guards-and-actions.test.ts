import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { accountDetailLoader } from "@/app/account-detail/page";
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
import { expenseLoader } from "@/app/expense/page";
import { financialHealthLoader } from "@/app/financial-health/page";
import { freedomLoader } from "@/app/freedom/page";
import { incomeLoader } from "@/app/income/page";
import { overviewLoader } from "@/app/page";
import { financeApi } from "@/lib/finance-api";
import { NAV_GROUPS } from "@/lib/navigation";
import { workerDbClient } from "@/lib/worker-db-client";
import cloudflareConfig from "../../cloudflare.config.ts";

vi.mock("@/lib/finance-api", () => ({
  financeApi: {
    getFinancialPreferences: vi.fn(),
    listBalanceAnchors: vi.fn(),
    listAccountClassifications: vi.fn(),
    replaceAccountClassifications: vi.fn(),
    replaceBalanceAnchors: vi.fn(),
    resetFinancialPreferences: vi.fn(),
  },
}));
vi.mock("@/lib/worker-db-client", () => ({
  workerDbClient: {
    getMetadata: vi.fn(),
    getYearlySummary: vi.fn(),
    searchTransactions: vi.fn(),
    getAllTransactionsByYear: vi.fn(),
    getAllTransfersByYear: vi.fn(),
    exportData: vi.fn(),
    importData: vi.fn(),
    listProducts: vi.fn(),
    deleteProduct: vi.fn(),
    listUnits: vi.fn(),
    deleteUnit: vi.fn(),
    createExpenseCategory: vi.fn(),
    updateExpenseCategory: vi.fn(),
    deleteExpenseCategory: vi.fn(),
    createRecurringExpense: vi.fn(),
    updateRecurringExpense: vi.fn(),
    deleteRecurringExpense: vi.fn(),
    transitionRecurringExpense: vi.fn(),
  },
}));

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
    expect(deps["@modelcontextprotocol/sdk"]).toBeUndefined();
    expect(deps["@nocoo/base-mcp"]).toBeUndefined();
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
    for (const p of ["/api-keys", "/analyses", "/plan/calendar"]) expect(paths).toContain(p);
    expect(readFileSync("src/routes.tsx", "utf8")).not.toMatch(/ai-insight|ai-settings|mcp-tokens/);
    expect(readFileSync("scripts/demo-catalog.ts", "utf8")).not.toMatch(
      /mcp_clients|mcp_tokens|ai_config/,
    );
  });

  test("data, category & recurring actions handle success and validation failure", async () => {
    vi.mocked(workerDbClient.exportData).mockResolvedValue({
      transactions: [],
      transfers: [],
      products: [],
      units: [],
      settings: null,
      exported_at: "2026-01-01",
    });
    vi.mocked(workerDbClient.importData).mockResolvedValue({
      transactions_imported: 0,
      transfers_imported: 0,
    });
    vi.mocked(workerDbClient.listProducts).mockResolvedValue({
      products: [{ id: "p1", version: 1 }],
      total_returned: 1,
    });
    vi.mocked(workerDbClient.listUnits).mockResolvedValue({
      units: [{ id: "u1", version: 1 }],
      total_returned: 1,
    });
    vi.mocked(financeApi.listAccountClassifications).mockResolvedValue({
      data: [],
      meta: { dataRevision: 1 },
    } as never);
    vi.mocked(financeApi.listBalanceAnchors).mockResolvedValue({
      data: [],
      meta: { dataRevision: 1 },
    } as never);
    vi.mocked(financeApi.getFinancialPreferences).mockResolvedValue({
      data: { version: 1 },
      meta: {},
    } as never);
    const cat = { id: "c1", version: 1, name: "A", colorToken: "chart-1", sortOrder: 0 };
    vi.mocked(workerDbClient.createExpenseCategory).mockResolvedValue({ category: cat } as never);
    vi.mocked(workerDbClient.updateExpenseCategory).mockResolvedValue({
      category: { ...cat, version: 2, name: "B" },
    } as never);
    vi.mocked(workerDbClient.deleteExpenseCategory).mockResolvedValue(undefined);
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
    vi.mocked(workerDbClient.createRecurringExpense).mockResolvedValue({ rule } as never);
    vi.mocked(workerDbClient.updateRecurringExpense).mockResolvedValue({ rule } as never);
    vi.mocked(workerDbClient.deleteRecurringExpense).mockResolvedValue(undefined);
    vi.mocked(workerDbClient.transitionRecurringExpense).mockResolvedValue({ success: true });

    for (const [res, ok] of [
      [await exportBackup(), true],
      [await restoreBackup({ transactions: [], transfers: [] }), true],
      [await clearAllData(), true],
      [await createExpenseCategory({ name: "A", colorToken: "chart-1" }), true],
      [await createExpenseCategory({ name: "", colorToken: "bad" }), false],
      [await updateExpenseCategory("c1", { name: "B", colorToken: "chart-1" }, 1), true],
      [await deleteExpenseCategory("c1", 2), true],
      [
        await createRecurringExpense({
          name: "Rent",
          amount: 10,
          currency: "CNY",
          frequency: "monthly",
          interval: 1,
          dayOfMonth: 1,
          startDate: "2026-01-01",
        }),
        true,
      ],
      [
        await createRecurringExpense({
          name: "",
          amount: 0,
          currency: "CNY",
          frequency: "monthly",
          interval: 1,
          startDate: "2026-01-01",
        }),
        false,
      ],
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
    vi.mocked(workerDbClient.getMetadata).mockResolvedValue({ years: [2026] } as never);
    vi.mocked(workerDbClient.getYearlySummary).mockResolvedValue({
      months: [],
      totals: { income: 100, expense: 50, count: 2 },
    });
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
    vi.mocked(workerDbClient.searchTransactions).mockResolvedValue({
      transactions: rows,
      total_returned: 2,
    });
    vi.mocked(workerDbClient.getAllTransactionsByYear).mockResolvedValue({
      transactions: rows,
      total_returned: 2,
    });
    vi.mocked(workerDbClient.getAllTransfersByYear).mockResolvedValue({
      transfers: [],
      total_returned: 0,
    });
    vi.mocked(financeApi.getFinancialPreferences).mockResolvedValue({
      data: {
        savingsRateTarget: 30,
        activeIncomeCategories: ["Salary"],
        fixedExpenseCategories: ["Rent"],
      },
      meta: {},
    } as never);
    vi.mocked(financeApi.listBalanceAnchors).mockResolvedValue({
      data: ["CNY", "USD"].map((currency) => ({
        accountName: "A",
        date: "2026-01-01",
        balanceCents: currency === "CNY" ? 1000 : 9900,
        currency,
      })),
      meta: {},
    } as never);

    for (const loader of [overviewLoader, incomeLoader, expenseLoader, freedomLoader])
      expect((await loader({ request })).transactions.map((r) => r.currency)).toEqual(["CNY"]);
    await financialHealthLoader({ request });
    expect((await accountDetailLoader({ request })).summary).toMatchObject({
      initialBalance: 10,
      finalBalance: 11,
      hasAnchor: true,
    });
  });
});
