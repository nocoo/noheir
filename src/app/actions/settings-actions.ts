import {
  accountClassificationSchema,
  balanceAnchorSchema,
  type FinancialPreferencesInput,
  type ReconcileAccountInput,
  type ReconcileAccountResult,
  reconcileAccountSchema,
} from "@/domain/api-contract";
import type { AccountTypeConfig, BalanceAnchor } from "@/domain/types";
import { type ActionResult, runAction } from "@/lib/action-result";
import { financeApi } from "@/lib/finance-api";

const save = (op: () => Promise<unknown>): Promise<ActionResult> =>
  runAction(async () => {
    await op();
  }, "Failed to save financial data");

export const saveFinancialPreferences = (
  data: Partial<FinancialPreferencesInput>,
  version: number,
) => save(() => financeApi.saveFinancialPreferences(data, version));

export const saveActiveIncomeCategories = (categories: string[], version: number) =>
  saveFinancialPreferences({ activeIncomeCategories: categories }, version);

export const saveFixedExpenseCategories = (categories: string[], version: number) =>
  saveFinancialPreferences({ fixedExpenseCategories: categories }, version);

export const saveBalanceAnchors = (anchors: BalanceAnchor[], revision: number) =>
  save(() =>
    financeApi.replaceBalanceAnchors(
      anchors.map((a) =>
        balanceAnchorSchema.parse({
          accountName: a.accountName,
          date: a.date,
          currency: a.currency ?? "CNY",
          balanceCents: Math.round(a.balance * 100),
        }),
      ),
      revision,
    ),
  );

export const saveAccountTypes = (types: AccountTypeConfig[], revision: number) =>
  save(() =>
    financeApi.replaceAccountClassifications(
      types.map((item) => accountClassificationSchema.parse(item)),
      revision,
    ),
  );

export const reconcileAccountBalance = (
  input: ReconcileAccountInput,
): Promise<ActionResult<ReconcileAccountResult>> =>
  runAction(
    async () => (await financeApi.reconcileAccount(reconcileAccountSchema.parse(input))).data,
    "Failed to reconcile account balance",
  );
