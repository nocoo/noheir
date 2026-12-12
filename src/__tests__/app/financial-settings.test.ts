import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountTypesLoader } from "@/app/account-types/page";
import {
  reconcileAccountBalance,
  saveAccountTypes,
  saveBalanceAnchors,
  saveFinancialPreferences,
} from "@/app/actions";
import { balanceAnchorsLoader } from "@/app/balance-anchors/page";
import { categorySettingsLoader } from "@/app/category-settings/page";
import { settingsLoader } from "@/app/settings/page";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";

vi.mock("@/lib/finance-api", () => ({
  financeApi: Object.fromEntries(
    "listAccountClassifications listBalanceAnchors getAccountBalances getBalanceSheet reconcileAccount getFinancialPreferences replaceAccountClassifications replaceBalanceAnchors saveFinancialPreferences"
      .split(" ")
      .map((k) => [k, vi.fn()]),
  ),
}));
vi.mock("@/lib/worker-db-client", () => ({
  workerDbClient: { getMetadata: vi.fn(), getCategorySummary: vi.fn() },
}));
const mv = <T>(fn: T, v: unknown) => vi.mocked(fn as ReturnType<typeof vi.fn>).mockResolvedValue(v);
beforeEach(() => vi.resetAllMocks());

describe("typed financial settings", () => {
  it("loads leaf categories, account types, anchors, reconcile & preferences", async () => {
    mv(workerDbClient.getMetadata, { years: [2026], accounts: ["Z", "A"] });
    mv(workerDbClient.getCategorySummary, {
      categories: [
        {
          primary_category: "Income",
          secondary_category: "Work",
          tertiary_category: "Salary",
          total: 100,
          count: 1,
        },
      ],
    });
    mv(financeApi.getFinancialPreferences, {
      data: {
        activeIncomeCategories: ["Salary"],
        fixedExpenseCategories: [],
        savingsRateTarget: 0,
        version: 2,
      },
    });
    mv(financeApi.listAccountClassifications, {
      data: [{ accountName: "A", type: "debit" }],
      meta: { dataRevision: 7 },
    });
    mv(financeApi.listBalanceAnchors, {
      data: [{ accountName: "A", date: "2026-01-01", balanceCents: 123, currency: "USD" }],
      meta: { dataRevision: 8 },
    });
    mv(financeApi.getAccountBalances, { data: [], meta: { dataRevision: 8 } });
    mv(financeApi.reconcileAccount, {
      data: {
        anchorId: "anc-1",
        transactionId: "tx-1",
        reconstructedBalanceCents: 100,
        actualBalanceCents: 200,
        deltaCents: 100,
        mode: "adjust_and_anchor",
      },
      meta: { requestId: "req-1" },
    });

    expect(await categorySettingsLoader()).toMatchObject({
      incomeCategories: ["Salary"],
      expenseCategories: ["Salary"],
      version: 2,
    });
    expect(await accountTypesLoader()).toMatchObject({
      accountTypes: [
        {
          accountName: "A",
          type: "debit",
          status: "active",
          includeInNetWorth: true,
          isUnitMirrored: false,
          note: null,
        },
      ],
      revision: 7,
    });
    expect(await balanceAnchorsLoader()).toMatchObject({
      accounts: ["A", "Z"],
      anchors: [{ accountName: "A", date: "2026-01-01", balance: 1.23, currency: "USD" }],
      balances: [],
      revision: 8,
    });
    expect(
      await reconcileAccountBalance({
        accountName: "A",
        currency: "CNY",
        date: "2026-12-10",
        actualBalanceCents: 200,
        mode: "adjust_and_anchor",
      }),
    ).toMatchObject({ success: true, data: { deltaCents: 100 } });
    expect(await settingsLoader()).toMatchObject({
      preferences: { savingsRateTarget: 0, version: 2 },
    });
  });

  it("saves whole arrays with integer cents, patches preferences independently & surfaces errors", async () => {
    expect(await saveAccountTypes([{ accountName: "Cash", type: "debit" }], 7)).toEqual({
      success: true,
      data: undefined,
    });
    expect(financeApi.replaceAccountClassifications).toHaveBeenCalledWith(
      [
        {
          accountName: "Cash",
          type: "debit",
          status: "active",
          includeInNetWorth: true,
          isUnitMirrored: false,
        },
      ],
      7,
    );
    expect(
      await saveBalanceAnchors(
        [{ accountName: "Cash", date: "2026-01-01", balance: -1.23, currency: "USD" }],
        8,
      ),
    ).toEqual({
      success: true,
      data: undefined,
    });
    expect(financeApi.replaceBalanceAnchors).toHaveBeenCalledWith(
      [{ accountName: "Cash", date: "2026-01-01", balanceCents: -123, currency: "USD" }],
      8,
    );

    for (const [patch, v] of [
      [{ savingsRateTarget: 0, minReturnRate: 2, maxReturnRate: 6 }, 3],
      [{ activeIncomeCategories: ["Salary"] }, 4],
      [{ fixedExpenseCategories: ["Rent"] }, 5],
    ] as [Parameters<typeof saveFinancialPreferences>[0], number][]) {
      expect(await saveFinancialPreferences(patch, v)).toMatchObject({ success: true });
      expect(financeApi.saveFinancialPreferences).toHaveBeenCalledWith(patch, v);
    }
    expect(financeApi.getFinancialPreferences).not.toHaveBeenCalled();

    vi.mocked(financeApi.replaceAccountClassifications).mockRejectedValue(
      new Error("Changed; reload first"),
    );
    expect(await saveAccountTypes([], 1)).toEqual({
      success: false,
      error: "Changed; reload first",
    });
    vi.mocked(financeApi.replaceBalanceAnchors).mockRejectedValue("offline");
    expect(await saveBalanceAnchors([], 1)).toEqual({
      success: false,
      error: "Failed to save financial data",
    });
    expect(
      await saveBalanceAnchors([{ accountName: "Cash", date: "invalid", balance: Number.NaN }], 1),
    ).toMatchObject({
      success: false,
    });
    vi.mocked(financeApi.saveFinancialPreferences).mockRejectedValue(new Error("Stale version"));
    expect(await saveFinancialPreferences({ savingsRateTarget: 40 }, 1)).toEqual({
      success: false,
      error: "Stale version",
    });
    expect(financeApi.replaceAccountClassifications).toHaveBeenCalledTimes(2);
  });
});
