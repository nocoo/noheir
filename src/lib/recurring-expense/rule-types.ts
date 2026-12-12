import { z } from "zod";
import { CHART_TOKENS } from "@/lib/palette";

const chartTokenLiterals = CHART_TOKENS as readonly [string, ...string[]];

export const RECURRENCE_FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export const RECURRING_EXPENSE_STATUSES = ["active", "paused", "ended"] as const;
export type RecurringExpenseStatus = (typeof RECURRING_EXPENSE_STATUSES)[number];
export type RecurringExpenseDisplayStatus = RecurringExpenseStatus | "expired";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface RecurrenceRule {
  version: number;
  id: string;
  userId: string;
  name: string;
  categoryId: string | null;
  amountCents: number;
  currency: string;
  account: string | null;
  frequency: RecurrenceFrequency;
  interval: number;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  weekday: number | null;
  startDate: string;
  endDate: string | null;
  status: RecurringExpenseStatus;
  endedAt: string | null;
  note: string | null;
}

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(50),
  colorToken: z.enum(chartTokenLiterals),
  sortOrder: z.number().int().optional(),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

const recurringExpenseFields = {
  name: z.string().trim().min(1).max(200),
  categoryId: z.string().uuid().nullable().optional(),
  amount: z.number().positive("amount must be > 0"),
  currency: z.string().min(1).max(8),
  account: z.string().trim().max(100).nullable().optional(),
  frequency: z.enum(RECURRENCE_FREQUENCIES),
  interval: z.number().int().min(1),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  monthOfYear: z.number().int().min(1).max(12).nullable().optional(),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  startDate: z.string().regex(ISO_DATE_RE, "startDate must be YYYY-MM-DD"),
  endDate: z.string().regex(ISO_DATE_RE).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
};

export const recurringExpenseInputSchema = z
  .object({
    ...recurringExpenseFields,
    currency: recurringExpenseFields.currency.default("CNY"),
    interval: recurringExpenseFields.interval.default(1),
  })
  .superRefine((d, ctx) => {
    const add = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (d.frequency === "weekly" && d.weekday == null)
      add("weekday", "weekday is required for weekly rules");
    if (d.frequency === "monthly" && d.dayOfMonth == null)
      add("dayOfMonth", "dayOfMonth is required for monthly rules");
    if (d.frequency === "yearly" && (d.monthOfYear == null || d.dayOfMonth == null))
      add("monthOfYear", "monthOfYear and dayOfMonth are required for yearly rules");
    if (d.endDate && d.endDate < d.startDate) add("endDate", "endDate must be ≥ startDate");
  });

export type RecurringExpenseInput = z.infer<typeof recurringExpenseInputSchema>;
export const recurringExpenseUpdateSchema = z.object(recurringExpenseFields).partial();
export type RecurringExpenseUpdateInput = z.infer<typeof recurringExpenseUpdateSchema>;
