import type { RawExpenseCategory, RawRecurringExpense } from "@/lib/worker-db-client";
import type { RecurrenceFrequency, RecurrenceRule, RecurringExpenseStatus } from "./rule-types";

export type RecurringExpenseRow = RawRecurringExpense;
export type CategoryRow = RawExpenseCategory;

const FREQUENCIES = new Set<string>(["daily", "weekly", "monthly", "yearly"]);
const STATUSES = new Set<string>(["active", "paused", "ended"]);

export function toRecurrenceRule(row: RecurringExpenseRow): RecurrenceRule {
  if (!FREQUENCIES.has(row.frequency)) throw new Error(`unknown frequency: ${row.frequency}`);
  if (!STATUSES.has(row.status)) throw new Error(`unknown status: ${row.status}`);
  return {
    id: row.id,
    version: row.version,
    userId: row.userId,
    name: row.name,
    categoryId: row.categoryId,
    amountCents: row.amountCents,
    currency: row.currency,
    account: row.account,
    frequency: row.frequency as RecurrenceFrequency,
    interval: row.interval,
    dayOfMonth: row.dayOfMonth,
    monthOfYear: row.monthOfYear,
    weekday: row.weekday,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status as RecurringExpenseStatus,
    endedAt: row.endedAt,
    note: row.note,
  };
}

export interface ExpenseCategory {
  version: number;
  id: string;
  userId: string;
  name: string;
  colorToken: string;
  sortOrder: number;
}

export const toCategory = (r: CategoryRow): ExpenseCategory => ({
  id: r.id,
  version: r.version,
  userId: r.userId,
  name: r.name,
  colorToken: r.colorToken,
  sortOrder: r.sortOrder,
});

export interface RecurrenceRuleView extends RecurrenceRule {
  categoryName: string | null;
  colorToken: string | null;
}

export const toRecurrenceRuleView = (row: RecurringExpenseRow): RecurrenceRuleView => ({
  ...toRecurrenceRule(row),
  categoryName: row.categoryName ?? null,
  colorToken: row.colorToken ?? null,
});
