import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { accountDetailLoader } from "@/app/account-detail/page";
import { clearAllData, exportBackup, restoreBackup } from "@/app/actions/data-actions";
import {
  createExpenseCategory,
  deleteExpenseCategory,
  updateExpenseCategory,
} from "@/app/actions/expense-category-actions";
import {
  createRecurringExpense,
  deleteRecurringExpense,
  updateRecurringExpense,
} from "@/app/actions/recurring-expense-actions";
import {
  endRecurringExpense,
  pauseRecurringExpense,
  resumeRecurringExpense,
} from "@/app/actions/recurring-expense-state-actions";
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

describe("deployment & retirement architectural invariants", () => {
  test("cloudflare.config enforces runWorkerFirst, no workersDev/previews, no local bypass", () => {
    const w = cloudflareConfig.worker;
    const env = w?.env as Record<string, { value?: string }> | undefined;
    expect(w?.assets?.runWorkerFirst).toBe(true);
    expect(w?.workersDev).toBe(false);
    expect(w?.previewUrls).toBe(false);
    expect(env?.ENVIRONMENT?.value).toBe("production");
    expect(env).not.toHaveProperty("LOCAL_USER_EMAIL");
    expect(env?.CF_ACCESS_AUD?.value).toBe(
      "19d100ea22080f644154aad7b35785c1381874d27dec7fd238a2cb8fd7d640ee",
    );
    expect(cloudflareConfig).not.toHaveProperty("environments");
  });

  test("retired AI/MCP packages, files, routes & seeds stay deleted", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8"));
    expect(manifest.dependencies["@modelcontextprotocol/sdk"]).toBeUndefined();
    expect(manifest.dependencies["@nocoo/base-mcp"]).toBeUndefined();
    for (const p of [
      "worker/src/mcp.ts",
      "src/lib/mcp",
      "src/app/ai-insight",
      "src/app/ai-settings",
      "src/app/mcp-tokens",
      "src/domain/settings/ai-config.ts",
      "src/domain/settings/mcp-config.ts",
    ]) {
      expect(existsSync(p), p).toBe(false);
    }
    const paths = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href));
    expect(paths).toContain("/api-keys");
    expect(paths).toContain("/analyses");
    expect(paths).toContain("/plan/calendar");
    expect(readFileSync("src/routes.tsx", "utf8")).not.toMatch(/ai-insight|ai-settings|mcp-tokens/);
    expect(readFileSync("scripts/demo-catalog.ts", "utf8")).not.toMatch(
      /mcp_clients|mcp_tokens|ai_config/,
    );
  });
});

describe("actions & single-currency loader guards", () => {
  test("data, category, recurring & state actions handle success and failure", async () => {
    vi.mocked(workerDbClient.exportData).mockResolvedValue({
      transactions: [],
      transfers: [],
      products: [],
      units: [],
      settings: null,
      exported_at: "2026-01-01",
    });
    expect((await exportBackup()).success).toBe(true);
    vi.mocked(workerDbClient.importData).mockResolvedValue({
      transactions_imported: 0,
      transfers_imported: 0,
    });
    expect((await restoreBackup({ transactions: [], transfers: [] })).success).toBe(true);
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
    expect((await clearAllData()).success).toBe(true);

    vi.mocked(workerDbClient.createExpenseCategory).mockResolvedValue({
      category: {
        id: "c1",
        version: 1,
        name: "A",
        colorToken: "chart-1",
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    } as never);
    vi.mocked(workerDbClient.updateExpenseCategory).mockResolvedValue({
      category: {
        id: "c1",
        version: 2,
        name: "B",
        colorToken: "chart-1",
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    } as never);
    vi.mocked(workerDbClient.deleteExpenseCategory).mockResolvedValue(undefined);
    expect((await createExpenseCategory({ name: "A", colorToken: "chart-1" })).success).toBe(true);
    expect((await createExpenseCategory({ name: "", colorToken: "bad" })).success).toBe(false);
    expect(
      (await updateExpenseCategory("c1", { name: "B", colorToken: "chart-1" }, 1)).success,
    ).toBe(true);
    expect((await deleteExpenseCategory("c1", 2)).success).toBe(true);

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
      createdAt: 1,
      updatedAt: 1,
    };
    vi.mocked(workerDbClient.createRecurringExpense).mockResolvedValue({ rule } as never);
    vi.mocked(workerDbClient.updateRecurringExpense).mockResolvedValue({ rule } as never);
    vi.mocked(workerDbClient.deleteRecurringExpense).mockResolvedValue(undefined);
    vi.mocked(workerDbClient.transitionRecurringExpense).mockResolvedValue({ success: true });
    expect(
      (
        await createRecurringExpense({
          name: "Rent",
          amount: 10,
          currency: "CNY",
          frequency: "monthly",
          interval: 1,
          dayOfMonth: 1,
          startDate: "2026-01-01",
        })
      ).success,
    ).toBe(true);
    expect(
      (
        await createRecurringExpense({
          name: "",
          amount: 0,
          currency: "CNY",
          frequency: "monthly",
          interval: 1,
          startDate: "2026-01-01",
        })
      ).success,
    ).toBe(false);
    expect((await updateRecurringExpense("r1", { name: "Rent2" }, 1)).success).toBe(true);
    expect((await deleteRecurringExpense("r1", 1)).success).toBe(true);
    expect((await pauseRecurringExpense("r1", 1)).success).toBe(true);
    expect((await resumeRecurringExpense("r1", 2)).success).toBe(true);
    expect((await endRecurringExpense("r1", 3)).success).toBe(true);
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

    expect((await overviewLoader({ request })).transactions.map((r) => r.currency)).toEqual([
      "CNY",
    ]);
    for (const loader of [incomeLoader, expenseLoader, freedomLoader]) {
      expect((await loader({ request })).transactions.map((r) => r.currency)).toEqual(["CNY"]);
    }
    await financialHealthLoader({ request });
    expect((await accountDetailLoader({ request })).summary).toMatchObject({
      initialBalance: 10,
      finalBalance: 11,
      hasAnchor: true,
    });
  });
});
