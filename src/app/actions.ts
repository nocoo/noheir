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
} from "@/lib/recurring-expense/rule-types";
import {
  type RecurringExpenseUpdatePayload,
  WorkerDbError,
  workerDbClient,
} from "@/lib/worker-db-client";

const toCents = (v: number | null | undefined) => (v == null ? v : Math.round(v * 100));
const voidAction = (op: () => Promise<unknown>, fallback: string): Promise<ActionResult> =>
  runAction(async () => {
    await op();
  }, fallback);

// ── Metadata & Data Backup ──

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
    const res = await workerDbClient.importData(data);
    return { transactions: res.transactions_imported, transfers: res.transfers_imported };
  }, "Failed to restore backup");

export const clearAllData = () =>
  voidAction(async () => {
    await workerDbClient.importData({ transactions: [], transfers: [] });
    const { units } = await workerDbClient.listUnits();
    for (const raw of units) {
      const u = raw as Record<string, unknown>;
      await workerDbClient.deleteUnit(String(u.id), Number(u.version));
    }
    const { products } = await workerDbClient.listProducts({ includeArchived: true });
    for (const raw of products) {
      const p = raw as Record<string, unknown>;
      await workerDbClient.deleteProduct(String(p.id), Number(p.version));
    }
    const cls = await financeApi.listAccountClassifications();
    if (cls.meta.dataRevision === undefined) throw new Error("Missing financial data revision");
    await financeApi.replaceAccountClassifications([], cls.meta.dataRevision);
    const anc = await financeApi.listBalanceAnchors();
    if (anc.meta.dataRevision === undefined) throw new Error("Missing financial data revision");
    await financeApi.replaceBalanceAnchors([], anc.meta.dataRevision);
    const pref = await financeApi.getFinancialPreferences();
    await financeApi.resetFinancialPreferences(pref.data.version);
  }, "Failed to clear data");

// ── CSV Import ──

export const countTransactionsByYear = (year: number) =>
  runAction(() => workerDbClient.countTransactionsByYear(year), "Failed to count transactions");
export const deleteAndImportTransactions = (
  rows: Record<string, unknown>[],
  year: number,
): Promise<ActionResult<{ imported: number }>> =>
  rows.length === 0
    ? Promise.resolve({ success: false, error: "No valid transactions to import" })
    : runAction(
        async () => ({ imported: (await workerDbClient.importTransactions(year, rows)).imported }),
        "Failed to import transactions",
      );
export const countTransfersByYear = (year: number) =>
  runAction(() => workerDbClient.countTransfersByYear(year), "Failed to count transfers");
export const deleteAndImportTransfers = (
  rows: Record<string, unknown>[],
  year: number,
): Promise<ActionResult<{ imported: number }>> =>
  rows.length === 0
    ? Promise.resolve({ success: false, error: "No valid transfers to import" })
    : runAction(
        async () => ({ imported: (await workerDbClient.importTransfers(year, rows)).imported }),
        "Failed to import transfers",
      );

// ── Financial Settings ──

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
        types.map((item) => accountClassificationSchema.parse(item)),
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

// ── Products & Capital Units & Contribution Logs ──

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
    const res = await workerDbClient.createProduct({
      ...definedEntries({
        name: data.name,
        code: data.code ?? undefined,
        channel: data.channel ?? undefined,
        category: data.category ?? undefined,
        lockPeriodDays: data.lockPeriodDays ?? undefined,
        openDays: data.openDays ?? undefined,
        cycleDays: data.cycleDays ?? undefined,
        annualReturnRate: data.annualReturnRate ?? undefined,
      }),
      currency: data.currency || "CNY",
      isArchived: data.isArchived ?? false,
    });
    return { id: String((res.product as Record<string, unknown>).id) };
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
    const res = await workerDbClient.createUnit({
      ...rest,
      amountCents: Math.round(amount * 100),
      ...(productId ? { productId } : {}),
      ...(startDate ? { startDate } : {}),
      ...(note ? { note } : {}),
    });
    return { id: String((res.unit as Record<string, unknown>).id) };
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
    const res = await workerDbClient.createContributionLog({
      unitId: data.unitId,
      operationType: data.operationType,
      amountCents: Math.round(data.amount * 100),
      operationDate: data.operationDate,
      ...(data.productId != null ? { productId: data.productId } : {}),
      ...(data.productName != null ? { productName: data.productName } : {}),
      ...(data.balanceAfter != null
        ? { balanceAfterCents: Math.round(data.balanceAfter * 100) }
        : {}),
      ...(data.pnl != null ? { pnlCents: Math.round(data.pnl * 100) } : {}),
      ...(data.source ? { source: data.source } : {}),
      ...(data.note != null ? { note: data.note } : {}),
    });
    return { id: String((res.log as Record<string, unknown>).id) };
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

// ── Recurring Plan Categories & Rules ──

async function runCategoryAction<T>(
  op: () => Promise<T>,
  fallback: string,
): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await op() };
  } catch (err) {
    if (err instanceof WorkerDbError && err.statusCode === 409)
      return { success: false, error: "分类名已存在" };
    return { success: false, error: err instanceof Error ? err.message : fallback };
  }
}

export async function createExpenseCategory(data: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = categoryInputSchema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  return runCategoryAction(
    async () => ({ id: (await workerDbClient.createExpenseCategory(parsed.data)).category.id }),
    "Failed to create category",
  );
}

export async function updateExpenseCategory(
  id: string,
  data: unknown,
  version: number | undefined,
): Promise<ActionResult> {
  const parsed = categoryInputSchema.partial().safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  return runCategoryAction(async () => {
    await workerDbClient.updateExpenseCategory(id, parsed.data, version);
  }, "Failed to update category");
}

export const deleteExpenseCategory = (id: string, version: number | undefined) =>
  voidAction(() => workerDbClient.deleteExpenseCategory(id, version), "Failed to delete category");

export async function createRecurringExpense(data: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = recurringExpenseInputSchema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  const { amount, ...rest } = parsed.data;
  return runAction(
    async () => ({
      id: (
        await workerDbClient.createRecurringExpense({
          ...rest,
          amountCents: Math.round(amount * 100),
        })
      ).rule.id,
    }),
    "Failed to create recurring expense",
  );
}

export async function updateRecurringExpense(
  id: string,
  data: unknown,
  version: number | undefined,
): Promise<ActionResult> {
  const parsed = recurringExpenseUpdateSchema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  const { amount, ...rest } = parsed.data;
  const payload: RecurringExpenseUpdatePayload = {
    ...rest,
    ...(amount != null ? { amountCents: Math.round(amount * 100) } : {}),
  };
  return voidAction(
    () => workerDbClient.updateRecurringExpense(id, payload, version),
    "Failed to update recurring expense",
  );
}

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
