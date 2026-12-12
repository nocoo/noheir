import type { z } from "zod";
import {
  accountClassificationSchema,
  balanceAnchorSchema,
  type FinancialPreferencesInput,
  type ReconcileAccountInput,
  type ReconcileAccountResult,
  reconcileAccountSchema,
} from "@/domain/api-contract";
import type {
  AccountTypeConfig,
  BalanceAnchor,
  DomainContributionLog,
  ExpectedUnitSnapshot,
} from "@/domain/types";
import { type ActionResult, definedEntries, runAction } from "@/lib/action-result";
import { toDomainContributionLog } from "@/lib/capital-mappers";
import { financeApi } from "@/lib/finance-api";
import {
  categoryInputSchema,
  recurringExpenseInputSchema,
  recurringExpenseUpdateSchema,
} from "@/lib/recurring-expense";
import {
  type RecurringExpenseUpdatePayload,
  WorkerDbError,
  workerDbClient,
} from "@/lib/worker-db-client";

const toCents = (v: number | null | undefined) => (v == null ? v : Math.round(v * 100));
const idOf = (row: unknown) => ({ id: String((row as Record<string, unknown>).id) });
const voidAction = (op: () => Promise<unknown>, fallback: string): Promise<ActionResult> =>
  runAction(async () => {
    await op();
  }, fallback);

async function parseAndRun<T, R>(
  schema: z.ZodType<T>,
  data: unknown,
  op: (parsed: T) => Promise<R>,
  fallback: string,
  conflictMsg?: string,
): Promise<ActionResult<R>> {
  const parsed = schema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  try {
    return { success: true, data: await op(parsed.data) };
  } catch (err) {
    if (conflictMsg && err instanceof WorkerDbError && err.statusCode === 409)
      return { success: false, error: conflictMsg };
    return { success: false, error: err instanceof Error ? err.message : fallback };
  }
}

export async function getAvailableYears(): Promise<number[]> {
  try {
    return (await workerDbClient.getMetadata()).years.sort((a, b) => b - a);
  } catch {
    return [];
  }
}

export const exportBackup = () =>
  runAction(() => workerDbClient.exportData(), "Failed to export backup");
export const restoreBackup = (data: { transactions: unknown[]; transfers: unknown[] }) =>
  runAction(async () => {
    const r = await workerDbClient.importData(data);
    return { transactions: r.transactions_imported, transfers: r.transfers_imported };
  }, "Failed to restore backup");

export const clearAllData = () =>
  voidAction(async () => {
    await workerDbClient.importData({ transactions: [], transfers: [] });
    const [{ units }, { products }, cls, anc, pref] = await Promise.all([
      workerDbClient.listUnits(),
      workerDbClient.listProducts({ includeArchived: true }),
      financeApi.listAccountClassifications(),
      financeApi.listBalanceAnchors(),
      financeApi.getFinancialPreferences(),
    ]);
    for (const u of units as Record<string, unknown>[])
      await workerDbClient.deleteUnit(String(u.id), Number(u.version));
    for (const p of products as Record<string, unknown>[])
      await workerDbClient.deleteProduct(String(p.id), Number(p.version));
    if (cls.meta.dataRevision === undefined || anc.meta.dataRevision === undefined)
      throw new Error("Missing financial data revision");
    await financeApi.replaceAccountClassifications([], cls.meta.dataRevision);
    await financeApi.replaceBalanceAnchors([], anc.meta.dataRevision);
    await financeApi.resetFinancialPreferences(pref.data.version);
  }, "Failed to clear data");

const importLedger = (
  kind: "transactions" | "transfers",
  rows: Record<string, unknown>[],
  year: number,
): Promise<ActionResult<{ imported: number }>> =>
  rows.length === 0
    ? Promise.resolve({ success: false, error: `No valid ${kind} to import` })
    : runAction(
        async () => ({
          imported: (
            await (kind === "transactions"
              ? workerDbClient.importTransactions(year, rows)
              : workerDbClient.importTransfers(year, rows))
          ).imported,
        }),
        `Failed to import ${kind}`,
      );

export const countTransactionsByYear = (year: number) =>
  runAction(() => workerDbClient.countTransactionsByYear(year), "Failed to count transactions");
export const deleteAndImportTransactions = (rows: Record<string, unknown>[], year: number) =>
  importLedger("transactions", rows, year);
export const countTransfersByYear = (year: number) =>
  runAction(() => workerDbClient.countTransfersByYear(year), "Failed to count transfers");
export const deleteAndImportTransfers = (rows: Record<string, unknown>[], year: number) =>
  importLedger("transfers", rows, year);

export const saveFinancialPreferences = (
  data: Partial<FinancialPreferencesInput>,
  version: number,
) =>
  voidAction(
    () => financeApi.saveFinancialPreferences(data, version),
    "Failed to save financial data",
  );
export const saveBalanceAnchors = (anchors: BalanceAnchor[], revision: number) =>
  voidAction(
    () =>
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
    "Failed to save financial data",
  );
export const saveAccountTypes = (types: AccountTypeConfig[], revision: number) =>
  voidAction(
    () =>
      financeApi.replaceAccountClassifications(
        types.map((i) => accountClassificationSchema.parse(i)),
        revision,
      ),
    "Failed to save financial data",
  );
export const reconcileAccountBalance = (
  input: ReconcileAccountInput,
): Promise<ActionResult<ReconcileAccountResult>> =>
  runAction(
    async () => (await financeApi.reconcileAccount(reconcileAccountSchema.parse(input))).data,
    "Failed to reconcile account balance",
  );

type ProductFields = {
  name?: string;
  code?: string | null;
  channel?: string | null;
  category?: string | null;
  currency?: string;
  lockPeriodDays?: number | null;
  openDays?: number | null;
  cycleDays?: number | null;
  annualReturnRate?: number | null;
  isArchived?: boolean;
};

export const createProduct = (data: ProductFields & { name: string }) =>
  runAction(async () => {
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v != null));
    return idOf(
      (
        await workerDbClient.createProduct({
          ...clean,
          currency: data.currency || "CNY",
          isArchived: data.isArchived ?? false,
        })
      ).product,
    );
  }, "Failed to create product");
export const updateProduct = (id: string, data: ProductFields, version: number | undefined) =>
  voidAction(
    () => workerDbClient.updateProduct(id, definedEntries(data), version),
    "Failed to update product",
  );
export const deleteProduct = (id: string, version: number | undefined) =>
  voidAction(() => workerDbClient.deleteProduct(id, version), "Failed to delete product");

export const createUnit = (data: {
  unitCode: string;
  amount: number;
  currency: string;
  status: string;
  strategy: string;
  tactics: string;
  productId?: string;
  startDate?: string;
  note?: string;
}) =>
  runAction(async () => {
    const { amount, productId, startDate, note, ...rest } = data;
    return idOf(
      (
        await workerDbClient.createUnit({
          ...rest,
          amountCents: Math.round(amount * 100),
          ...definedEntries({
            productId: productId || undefined,
            startDate: startDate || undefined,
            note: note || undefined,
          }),
        })
      ).unit,
    );
  }, "Failed to create unit");
export const deleteUnit = (id: string, version: number | undefined) =>
  voidAction(() => workerDbClient.deleteUnit(id, version), "Failed to delete unit");

export const createContributionLog = (data: {
  unitId: string;
  productId?: string | null;
  productName?: string | null;
  operationType: string;
  amount: number;
  balanceAfter?: number | null;
  pnl?: number | null;
  operationDate: string;
  source?: string;
  note?: string | null;
}) =>
  runAction(async () => {
    const { amount, balanceAfter, pnl, source, ...rest } = data;
    const body = Object.fromEntries(
      Object.entries({
        ...rest,
        amountCents: Math.round(amount * 100),
        balanceAfterCents: toCents(balanceAfter),
        pnlCents: toCents(pnl),
        source: source || undefined,
      }).filter(([, v]) => v != null),
    );
    return idOf((await workerDbClient.createContributionLog(body)).log);
  }, "Failed to create contribution log");

export const updateContributionLog = (
  id: string,
  data: {
    operationType?: string;
    amount?: number;
    balanceAfter?: number | null;
    pnl?: number | null;
    operationDate?: string;
    note?: string | null;
  },
  version: number | undefined,
) =>
  voidAction(() => {
    const { amount, balanceAfter, pnl, ...rest } = data;
    return workerDbClient.updateContributionLog(
      id,
      definedEntries({
        ...rest,
        amountCents: amount !== undefined ? Math.round(amount * 100) : undefined,
        balanceAfterCents: balanceAfter !== undefined ? toCents(balanceAfter) : undefined,
        pnlCents: pnl !== undefined ? toCents(pnl) : undefined,
      }),
      version,
    );
  }, "Failed to update contribution log");
export const deleteContributionLog = (id: string, version: number | undefined) =>
  voidAction(
    () => workerDbClient.deleteContributionLog(id, version),
    "Failed to delete contribution log",
  );
export const restoreContributionLog = (id: string, version: number | undefined) =>
  voidAction(
    () => workerDbClient.restoreContributionLog(id, version),
    "Failed to restore contribution log",
  );

export const listUnitContributionLogs = (unitId: string) =>
  runAction(async () => {
    const r = await workerDbClient.listUnitLogs(unitId);
    return {
      logs: r.logs.map(
        (raw): DomainContributionLog => toDomainContributionLog(raw as Record<string, unknown>),
      ),
      expected: r.expected,
      version: r.version,
      currentProductName: r.currentProductName,
      availableDate: r.availableDate ?? null,
      latestInvestDate: r.latestInvestDate ?? null,
    };
  }, "Failed to load unit logs");

export const commitUnit = (
  unitId: string,
  payload: {
    expected: ExpectedUnitSnapshot;
    metadata?: Record<string, unknown>;
    operations?: Array<Record<string, unknown>>;
    operationDate?: string;
    commitNote?: string | null;
  },
  version: number | undefined,
) =>
  voidAction(
    () => workerDbClient.commitUnit(unitId, payload, version),
    "Failed to commit unit changes",
  );

export const createExpenseCategory = (data: unknown) =>
  parseAndRun(
    categoryInputSchema,
    data,
    async (d) => ({ id: (await workerDbClient.createExpenseCategory(d)).category.id }),
    "Failed to create category",
    "分类名已存在",
  );
export const updateExpenseCategory = (id: string, data: unknown, version: number | undefined) =>
  parseAndRun(
    categoryInputSchema.partial(),
    data,
    async (d) => void (await workerDbClient.updateExpenseCategory(id, d, version)),
    "Failed to update category",
    "分类名已存在",
  );
export const deleteExpenseCategory = (id: string, version: number | undefined) =>
  voidAction(() => workerDbClient.deleteExpenseCategory(id, version), "Failed to delete category");

export const createRecurringExpense = (data: unknown) =>
  parseAndRun(
    recurringExpenseInputSchema,
    data,
    async ({ amount, ...rest }) => ({
      id: (
        await workerDbClient.createRecurringExpense({
          ...rest,
          amountCents: Math.round(amount * 100),
        })
      ).rule.id,
    }),
    "Failed to create recurring expense",
  );
export const updateRecurringExpense = (id: string, data: unknown, version: number | undefined) =>
  parseAndRun(
    recurringExpenseUpdateSchema,
    data,
    async ({ amount, ...rest }) => {
      const payload: RecurringExpenseUpdatePayload = {
        ...rest,
        ...(amount != null ? { amountCents: Math.round(amount * 100) } : {}),
      };
      await workerDbClient.updateRecurringExpense(id, payload, version);
    },
    "Failed to update recurring expense",
  );
export const deleteRecurringExpense = (id: string, version: number | undefined) =>
  voidAction(
    () => workerDbClient.deleteRecurringExpense(id, version),
    "Failed to delete recurring expense",
  );

const transitionRule = (
  id: string,
  action: "pause" | "resume" | "end",
  version: number | undefined,
) =>
  voidAction(
    () => workerDbClient.transitionRecurringExpense(id, action, version),
    `Failed to ${action} recurring expense`,
  );
export const pauseRecurringExpense = (id: string, v: number | undefined) =>
  transitionRule(id, "pause", v);
export const resumeRecurringExpense = (id: string, v: number | undefined) =>
  transitionRule(id, "resume", v);
export const endRecurringExpense = (id: string, v: number | undefined) =>
  transitionRule(id, "end", v);
