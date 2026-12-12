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
  workerDbClient as db,
  type RecurringExpenseUpdatePayload,
  WorkerDbError,
} from "@/lib/worker-db-client";

type Ver = number | undefined;
const cents = (v: number | null | undefined) => (v == null ? v : Math.round(v * 100));
const idOf = (row: unknown) => ({ id: String((row as Record<string, unknown>).id) });
const voidOp = (op: () => Promise<unknown>, err: string): Promise<ActionResult> =>
  runAction(async () => void (await op()), err);

async function parseAndRun<T, R>(
  schema: z.ZodType<T>,
  data: unknown,
  op: (parsed: T) => Promise<R>,
  fallback: string,
  conflictMsg?: string,
): Promise<ActionResult<R>> {
  const p = schema.safeParse(data);
  if (!p.success) return { success: false, error: p.error.issues.map((i) => i.message).join("; ") };
  try {
    return { success: true, data: await op(p.data) };
  } catch (err) {
    if (conflictMsg && err instanceof WorkerDbError && err.statusCode === 409)
      return { success: false, error: conflictMsg };
    return { success: false, error: err instanceof Error ? err.message : fallback };
  }
}

export const getAvailableYears = async (): Promise<number[]> =>
  db
    .getMetadata()
    .then((m) => m.years.sort((a, b) => b - a))
    .catch(() => []);
export const exportBackup = () => runAction(() => db.exportData(), "Failed to export backup");
export const restoreBackup = (data: { transactions: unknown[]; transfers: unknown[] }) =>
  runAction(async () => {
    const r = await db.importData(data);
    return { transactions: r.transactions_imported, transfers: r.transfers_imported };
  }, "Failed to restore backup");

export const clearAllData = () =>
  voidOp(async () => {
    await db.importData({ transactions: [], transfers: [] });
    const [{ units }, { products }, cls, anc, pref] = await Promise.all([
      db.listUnits(),
      db.listProducts({ includeArchived: true }),
      financeApi.listAccountClassifications(),
      financeApi.listBalanceAnchors(),
      financeApi.getFinancialPreferences(),
    ]);
    for (const u of units as Record<string, unknown>[])
      await db.deleteUnit(String(u.id), Number(u.version));
    for (const p of products as Record<string, unknown>[])
      await db.deleteProduct(String(p.id), Number(p.version));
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
) =>
  rows.length === 0
    ? Promise.resolve<ActionResult<{ imported: number }>>({
        success: false,
        error: `No valid ${kind} to import`,
      })
    : runAction(
        async () => ({
          imported: (
            await (kind === "transactions"
              ? db.importTransactions(year, rows)
              : db.importTransfers(year, rows))
          ).imported,
        }),
        `Failed to import ${kind}`,
      );
export const countTransactionsByYear = (year: number) =>
  runAction(() => db.countTransactionsByYear(year), "Failed to count transactions");
export const deleteAndImportTransactions = (rows: Record<string, unknown>[], year: number) =>
  importLedger("transactions", rows, year);
export const countTransfersByYear = (year: number) =>
  runAction(() => db.countTransfersByYear(year), "Failed to count transfers");
export const deleteAndImportTransfers = (rows: Record<string, unknown>[], year: number) =>
  importLedger("transfers", rows, year);

export const saveFinancialPreferences = (d: Partial<FinancialPreferencesInput>, v: number) =>
  voidOp(() => financeApi.saveFinancialPreferences(d, v), "Failed to save financial data");
export const saveBalanceAnchors = (anchors: BalanceAnchor[], rev: number) =>
  voidOp(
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
        rev,
      ),
    "Failed to save financial data",
  );
export const saveAccountTypes = (types: AccountTypeConfig[], rev: number) =>
  voidOp(
    () =>
      financeApi.replaceAccountClassifications(
        types.map((i) => accountClassificationSchema.parse(i)),
        rev,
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

type ProductFields = Partial<{
  name: string;
  code: string | null;
  channel: string | null;
  category: string | null;
  currency: string;
  lockPeriodDays: number | null;
  openDays: number | null;
  cycleDays: number | null;
  annualReturnRate: number | null;
  isArchived: boolean;
}>;
export const createProduct = (d: ProductFields & { name: string }) =>
  runAction(
    async () =>
      idOf(
        (
          await db.createProduct({
            ...definedEntries(d, true),
            currency: d.currency || "CNY",
            isArchived: d.isArchived ?? false,
          })
        ).product,
      ),
    "Failed to create product",
  );
export const updateProduct = (id: string, d: ProductFields, v: Ver) =>
  voidOp(() => db.updateProduct(id, definedEntries(d), v), "Failed to update product");
export const deleteProduct = (id: string, v: Ver) =>
  voidOp(() => db.deleteProduct(id, v), "Failed to delete product");

export const createUnit = ({
  amount,
  productId,
  startDate,
  note,
  ...rest
}: {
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
  runAction(
    async () =>
      idOf(
        (
          await db.createUnit({
            ...rest,
            amountCents: Math.round(amount * 100),
            ...definedEntries({
              productId: productId || undefined,
              startDate: startDate || undefined,
              note: note || undefined,
            }),
          })
        ).unit,
      ),
    "Failed to create unit",
  );
export const deleteUnit = (id: string, v: Ver) =>
  voidOp(() => db.deleteUnit(id, v), "Failed to delete unit");

type LogFields = Partial<{
  operationType: string;
  amount: number;
  balanceAfter: number | null;
  pnl: number | null;
  operationDate: string;
  note: string | null;
}>;
export const createContributionLog = ({
  amount,
  balanceAfter,
  pnl,
  source,
  ...rest
}: LogFields & {
  unitId: string;
  operationType: string;
  amount: number;
  operationDate: string;
  productId?: string | null;
  productName?: string | null;
  source?: string;
}) =>
  runAction(
    async () =>
      idOf(
        (
          await db.createContributionLog(
            definedEntries(
              {
                ...rest,
                amountCents: Math.round(amount * 100),
                balanceAfterCents: cents(balanceAfter),
                pnlCents: cents(pnl),
                source: source || undefined,
              },
              true,
            ),
          )
        ).log,
      ),
    "Failed to create contribution log",
  );
export const updateContributionLog = (
  id: string,
  { amount, balanceAfter, pnl, ...rest }: LogFields,
  v: Ver,
) =>
  voidOp(
    () =>
      db.updateContributionLog(
        id,
        definedEntries({
          ...rest,
          amountCents: amount !== undefined ? Math.round(amount * 100) : undefined,
          balanceAfterCents: balanceAfter !== undefined ? cents(balanceAfter) : undefined,
          pnlCents: pnl !== undefined ? cents(pnl) : undefined,
        }),
        v,
      ),
    "Failed to update contribution log",
  );
export const deleteContributionLog = (id: string, v: Ver) =>
  voidOp(() => db.deleteContributionLog(id, v), "Failed to delete contribution log");
export const restoreContributionLog = (id: string, v: Ver) =>
  voidOp(() => db.restoreContributionLog(id, v), "Failed to restore contribution log");

export const listUnitContributionLogs = (unitId: string) =>
  runAction(async () => {
    const r = await db.listUnitLogs(unitId);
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
  v: Ver,
) => voidOp(() => db.commitUnit(unitId, payload, v), "Failed to commit unit changes");

export const createExpenseCategory = (d: unknown) =>
  parseAndRun(
    categoryInputSchema,
    d,
    async (x) => ({ id: (await db.createExpenseCategory(x)).category.id }),
    "Failed to create category",
    "分类名已存在",
  );
export const updateExpenseCategory = (id: string, d: unknown, v: Ver) =>
  parseAndRun(
    categoryInputSchema.partial(),
    d,
    async (x) => void (await db.updateExpenseCategory(id, x, v)),
    "Failed to update category",
    "分类名已存在",
  );
export const deleteExpenseCategory = (id: string, v: Ver) =>
  voidOp(() => db.deleteExpenseCategory(id, v), "Failed to delete category");

export const createRecurringExpense = (d: unknown) =>
  parseAndRun(
    recurringExpenseInputSchema,
    d,
    async ({ amount, ...rest }) => ({
      id: (await db.createRecurringExpense({ ...rest, amountCents: Math.round(amount * 100) })).rule
        .id,
    }),
    "Failed to create recurring expense",
  );
export const updateRecurringExpense = (id: string, d: unknown, v: Ver) =>
  parseAndRun(
    recurringExpenseUpdateSchema,
    d,
    async ({ amount, ...rest }) => {
      const payload: RecurringExpenseUpdatePayload = {
        ...rest,
        ...(amount != null ? { amountCents: Math.round(amount * 100) } : {}),
      };
      await db.updateRecurringExpense(id, payload, v);
    },
    "Failed to update recurring expense",
  );
export const deleteRecurringExpense = (id: string, v: Ver) =>
  voidOp(() => db.deleteRecurringExpense(id, v), "Failed to delete recurring expense");

const ruleState = (id: string, a: "pause" | "resume" | "end", v: Ver) =>
  voidOp(() => db.transitionRecurringExpense(id, a, v), `Failed to ${a} recurring expense`);
export const pauseRecurringExpense = (id: string, v: Ver) => ruleState(id, "pause", v);
export const resumeRecurringExpense = (id: string, v: Ver) => ruleState(id, "resume", v);
export const endRecurringExpense = (id: string, v: Ver) => ruleState(id, "end", v);
