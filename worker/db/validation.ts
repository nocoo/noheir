import { z } from "zod";
import {
  CHANNELS,
  CONTRIBUTION_OPERATION_TYPES,
  CONTRIBUTION_SOURCES,
  CURRENCIES,
  PRODUCT_CATEGORIES,
  STRATEGIES,
  TACTICS,
  UNIT_STATUSES,
} from "./enums";

/** YYYY-MM-DD that exists on the Gregorian calendar (rejects 2026-02-31). */
export function isRealCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

const calendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine(isRealCalendarDay, { message: "must be a real calendar day" });

const isoDateStr = (label?: string) =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, label ? `${label} must be YYYY-MM-DD` : undefined);

const nonEmptyUpdate = (msg = "At least one field must be provided for update") => ({
  check: (data: Record<string, unknown>) => Object.keys(data).length > 0,
  params: { message: msg },
});

export function dateParts(date: string): { year: number; month: number; day: number } {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

export const updateSettingsSchema = z
  .object({ siteName: z.string().optional(), settings: z.string().optional() })
  .refine(
    (d) => Object.keys(d).length > 0,
    nonEmptyUpdate("At least one settings field must be provided").params,
  );

// ── Products ──

const productBaseShape = {
  name: z.string().min(1, "name is required"),
  code: z.string().optional().nullable(),
  channel: z
    .enum(CHANNELS, { message: `channel must be one of: ${CHANNELS.join(", ")}` })
    .optional()
    .nullable(),
  category: z
    .enum(PRODUCT_CATEGORIES, {
      message: `category must be one of: ${PRODUCT_CATEGORIES.join(", ")}`,
    })
    .optional()
    .nullable(),
  currency: z.enum(CURRENCIES),
  lockPeriodDays: z.number().int().min(0).optional().nullable(),
  openDays: z.number().int().min(1).optional().nullable(),
  cycleDays: z.number().int().min(1).optional().nullable(),
  annualReturnRate: z.number().optional().nullable(),
  isArchived: z.boolean(),
};

const cyclePairError = {
  message: "openDays and cycleDays must both be set, and cycleDays must be greater than openDays",
};

export const createProductSchema = z
  .object({
    ...productBaseShape,
    currency: productBaseShape.currency.default("CNY"),
    isArchived: productBaseShape.isArchived.default(false),
  })
  .refine(({ openDays, cycleDays }) => {
    const hasOpen = openDays != null;
    const hasCycle = cycleDays != null;
    return hasOpen === hasCycle && (!hasOpen || (cycleDays as number) > (openDays as number));
  }, cyclePairError);

export const updateProductSchema = z
  .object(productBaseShape)
  .partial()
  .refine(nonEmptyUpdate().check, nonEmptyUpdate().params)
  .refine(({ openDays, cycleDays }) => {
    const hasOpen = openDays !== undefined;
    const hasCycle = cycleDays !== undefined;
    if (hasOpen !== hasCycle) return false;
    if (!hasOpen) return true;
    if ((openDays === null) !== (cycleDays === null)) return false;
    return openDays == null || cycleDays == null || cycleDays > openDays;
  }, cyclePairError);

// ── Units ──

const unitBaseShape = {
  unitCode: z.string().min(1, "unitCode is required"),
  amountCents: z.number().int().min(0, "amountCents must be non-negative"),
  currency: z.enum(CURRENCIES),
  status: z.enum(UNIT_STATUSES),
  strategy: z.enum(STRATEGIES, { message: `strategy must be one of: ${STRATEGIES.join(", ")}` }),
  tactics: z.enum(TACTICS, { message: `tactics must be one of: ${TACTICS.join(", ")}` }),
  productId: z.string().uuid().optional().nullable(),
  startDate: isoDateStr("startDate").optional().nullable(),
  endDate: isoDateStr("endDate").optional().nullable(),
  note: z.string().optional().nullable(),
};

export const createUnitSchema = z.object({
  ...unitBaseShape,
  currency: unitBaseShape.currency.default("CNY"),
  status: unitBaseShape.status.default("已成立"),
});

export const updateUnitSchema = z
  .object(unitBaseShape)
  .partial()
  .refine(nonEmptyUpdate().check, nonEmptyUpdate().params)
  .refine(
    (data) => data.productId === undefined || Object.keys(data).every((key) => key === "productId"),
    { message: "productId must be updated alone; cannot combine with other fields" },
  );

// ── Unit Commit ──

export const expectedUnitSchema = z.object({
  unitCode: z.string(),
  amountCents: z.number().int(),
  productId: z.string().uuid().nullable(),
  currency: z.string().nullable(),
  status: z.string().nullable(),
  strategy: z.string().nullable(),
  tactics: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  note: z.string().nullable(),
  availableDateOverride: z.string().nullable(),
});

const commitOperationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("swap_unit_code"), targetUnitId: z.string().uuid() }),
  z.object({
    kind: z.literal("switch_product"),
    toProductId: z.string().uuid().nullable(),
    pnlCents: z.number().int().optional().nullable(),
  }),
  z.object({ kind: z.literal("set_available_date"), availableDate: calendarDay.nullable() }),
]);

const commitMetadataSchema = z
  .object({
    unitCode: z.string().min(1).optional(),
    amountCents: z.number().int().min(0).optional(),
    currency: z.enum(CURRENCIES).optional(),
    status: z.enum(UNIT_STATUSES).optional(),
    strategy: z.enum(STRATEGIES).optional(),
    tactics: z.enum(TACTICS).optional(),
    startDate: calendarDay.optional().nullable(),
    endDate: calendarDay.optional().nullable(),
    unitNote: z.string().optional().nullable(),
  })
  .refine((m) => Object.keys(m).length > 0, { message: "metadata must not be empty" });

export const commitUnitSchema = z
  .object({
    metadata: commitMetadataSchema.optional(),
    operations: z.array(commitOperationSchema).max(3).default([]),
    operationDate: calendarDay.optional(),
    commitNote: z.string().max(1000).optional().nullable(),
    expected: expectedUnitSchema,
  })
  .refine(
    (d) =>
      d.metadata !== undefined || d.operations.length > 0 || (d.commitNote ?? "").trim().length > 0,
    { message: "commit must contain metadata, operations, or a note" },
  )
  .refine((d) => new Set(d.operations.map((o) => o.kind)).size === d.operations.length, {
    message: "at most one operation of each kind per commit",
  })
  .refine(
    (d) =>
      !(
        d.metadata?.unitCode !== undefined && d.operations.some((o) => o.kind === "swap_unit_code")
      ),
    { message: "unitCode cannot be edited while a code swap is staged" },
  )
  .refine(
    (d) =>
      !(
        d.metadata?.amountCents !== undefined &&
        d.operations.some((o) => o.kind === "switch_product")
      ),
    { message: "amount cannot be edited while a product switch is staged" },
  );

// ── Contribution Logs ──

const contributionLogEditableShape = {
  operationType: z.enum(CONTRIBUTION_OPERATION_TYPES, {
    message: `operationType must be one of: ${CONTRIBUTION_OPERATION_TYPES.join(", ")}`,
  }),
  amountCents: z.number().int("amountCents must be an integer"),
  balanceAfterCents: z.number().int().optional().nullable(),
  pnlCents: z.number().int().optional().nullable(),
  operationDate: isoDateStr("operationDate"),
  note: z.string().max(1000).optional().nullable(),
};

export const createContributionLogSchema = z.object({
  unitId: z.string().uuid("unitId must be a valid UUID"),
  productId: z.string().uuid().optional().nullable(),
  productName: z.string().optional().nullable(),
  ...contributionLogEditableShape,
  source: z.enum(CONTRIBUTION_SOURCES).default("manual"),
});

export const updateContributionLogSchema = z
  .object(contributionLogEditableShape)
  .partial()
  .refine(nonEmptyUpdate().check, nonEmptyUpdate().params);

export const searchContributionLogsSchema = z.object({
  unitId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  operationType: z.enum(CONTRIBUTION_OPERATION_TYPES).optional(),
  source: z.enum(CONTRIBUTION_SOURCES).optional(),
  startDate: isoDateStr().optional(),
  endDate: isoDateStr().optional(),
  includeDeleted: z.boolean().default(false),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
});

// ── Expense Categories & Recurring Expenses ──

const COLOR_TOKEN_RE = /^chart-(?:[1-9]|1\d|2[0-4])$/;
const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;

export const createExpenseCategorySchema = z.object({
  name: z.string().min(1, "name is required").max(50),
  colorToken: z.string().regex(COLOR_TOKEN_RE, "colorToken must match chart-1 .. chart-24"),
  sortOrder: z.number().int().optional(),
});

export const updateExpenseCategorySchema = createExpenseCategorySchema.partial();

const recurringExpenseShape = {
  name: z.string().min(1).max(200),
  categoryId: z.string().uuid().optional().nullable(),
  amountCents: z.number().int().positive(),
  currency: z.string().min(1).max(8),
  account: z.string().max(100).optional().nullable(),
  frequency: z.enum(FREQUENCIES),
  interval: z.number().int().min(1),
  dayOfMonth: z.number().int().min(1).max(31).optional().nullable(),
  monthOfYear: z.number().int().min(1).max(12).optional().nullable(),
  weekday: z.number().int().min(0).max(6).optional().nullable(),
  startDate: calendarDay,
  endDate: calendarDay.optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
} as const;

export const createRecurringExpenseSchema = z
  .object({
    ...recurringExpenseShape,
    currency: recurringExpenseShape.currency.default("CNY"),
    interval: recurringExpenseShape.interval.default(1),
  })
  .superRefine((data, ctx) => {
    if (data.frequency === "weekly" && data.weekday == null)
      ctx.addIssue({ code: "custom", message: "weekday is required for weekly rules" });
    if (data.frequency === "monthly" && data.dayOfMonth == null)
      ctx.addIssue({ code: "custom", message: "dayOfMonth is required for monthly rules" });
    if (data.frequency === "yearly" && (data.monthOfYear == null || data.dayOfMonth == null))
      ctx.addIssue({
        code: "custom",
        message: "monthOfYear and dayOfMonth are required for yearly rules",
      });
    if (data.endDate && data.endDate < data.startDate)
      ctx.addIssue({ code: "custom", message: "endDate must be >= startDate" });
  });

export const updateRecurringExpenseSchema = z.object(recurringExpenseShape).partial();

export const recurringStateBodySchema = z.object({
  transition: z.enum(["pause", "resume", "end"]),
});

// ── Imports & Ledger Writes ──

const CURRENCY_ALIASES: Record<string, "CNY" | "USD" | "HKD"> = {
  人民币: "CNY",
  美元: "USD",
  港币: "HKD",
};

const importCurrencySchema = z
  .enum([...CURRENCIES, "人民币", "美元", "港币"])
  .transform((v) => CURRENCY_ALIASES[v] ?? (v as "CNY" | "USD" | "HKD"));

const importCommonShape = {
  date: calendarDay,
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
  account: z.string().min(1),
  currency: importCurrencySchema.optional(),
  tags: z.string().optional(),
  note: z.string().optional().nullable(),
  rawIndex: z.number().int().optional().nullable(),
  id: z.string().optional(),
};

const dateMatchesParts = (d: { date: string; year: number; month: number; day: number }) => {
  const p = dateParts(d.date);
  return p.year === d.year && p.month === d.month && p.day === d.day;
};

export const importTransactionRowSchema = z
  .object({
    ...importCommonShape,
    primaryCategory: z.string().min(1),
    secondaryCategory: z.string().optional().nullable(),
    tertiaryCategory: z.string().min(1),
    amountCents: z.number().int(),
    type: z.enum(["income", "expense"]),
    hasSecondaryMapping: z.boolean().optional(),
  })
  .refine(dateMatchesParts, { message: "date does not match year/month/day" });

export const importTransferRowSchema = z
  .object({
    ...importCommonShape,
    primaryCategory: z.string().optional().nullable(),
    secondaryCategory: z.string().optional().nullable(),
    transactionType: z.string().optional().nullable(),
    inflowAmountCents: z.number().int().optional(),
    outflowAmountCents: z.number().int().optional(),
  })
  .refine(dateMatchesParts, { message: "date does not match year/month/day" });

export const yearImportBodySchema = z.object({
  year: z.number().int(),
  rows: z.array(z.unknown()),
});

type DatePartInput = {
  date?: string | undefined;
  year?: number | undefined;
  month?: number | undefined;
  day?: number | undefined;
};

function checkDateParts(data: DatePartInput, ctx: z.RefinementCtx, requireDate: boolean): void {
  if (!data.date) {
    if (
      !requireDate &&
      (data.year !== undefined || data.month !== undefined || data.day !== undefined)
    )
      ctx.addIssue({
        code: "custom",
        message: "year, month, and day require date",
        path: ["date"],
      });
    return;
  }
  const derived = dateParts(data.date);
  for (const key of ["year", "month", "day"] as const) {
    if (data[key] !== undefined && data[key] !== derived[key]) {
      ctx.addIssue({ code: "custom", message: `${key} does not match date`, path: [key] });
    }
  }
}

const commonWriteFields = {
  date: calendarDay,
  year: z.number().int().optional(),
  month: z.number().int().min(1).max(12).optional(),
  day: z.number().int().min(1).max(31).optional(),
  account: z.string().min(1),
  currency: z.enum(CURRENCIES).optional(),
  tags: z.string().optional(),
  note: z.string().optional().nullable(),
  rawIndex: z.number().int().optional().nullable(),
};

const transactionWriteFields = {
  ...commonWriteFields,
  primaryCategory: z.string().min(1),
  secondaryCategory: z.string().optional().nullable(),
  tertiaryCategory: z.string().min(1),
  amountCents: z.number().int(),
  type: z.enum(["income", "expense"]),
  hasSecondaryMapping: z.boolean().optional(),
};

const transferWriteFields = {
  ...commonWriteFields,
  primaryCategory: z.string().optional().nullable(),
  secondaryCategory: z.string().optional().nullable(),
  transactionType: z.string().optional().nullable(),
  inflowAmountCents: z.number().int().optional(),
  outflowAmountCents: z.number().int().optional(),
};

const mergeDerivedDateParts = <T extends DatePartInput>(data: T) => {
  if (!data.date) return data;
  const derived = dateParts(data.date);
  return {
    ...data,
    year: data.year ?? derived.year,
    month: data.month ?? derived.month,
    day: data.day ?? derived.day,
  };
};

export const createTransactionSchema = z
  .object(transactionWriteFields)
  .superRefine((d, ctx) => checkDateParts(d, ctx, true))
  .transform((d) => ({
    date: d.date,
    ...dateParts(d.date),
    primaryCategory: d.primaryCategory,
    secondaryCategory: d.secondaryCategory ?? null,
    tertiaryCategory: d.tertiaryCategory,
    amountCents: d.amountCents,
    type: d.type,
    account: d.account,
    currency: d.currency ?? "CNY",
    tags: d.tags ?? "[]",
    note: d.note ?? null,
    rawIndex: d.rawIndex ?? null,
    ...(d.hasSecondaryMapping === undefined ? {} : { hasSecondaryMapping: d.hasSecondaryMapping }),
  }));

export const updateTransactionSchema = z
  .object(transactionWriteFields)
  .partial()
  .superRefine((d, ctx) => checkDateParts(d, ctx, false))
  .refine(nonEmptyUpdate().check, nonEmptyUpdate().params)
  .transform(mergeDerivedDateParts);

export const createTransferSchema = z
  .object(transferWriteFields)
  .superRefine((d, ctx) => checkDateParts(d, ctx, true))
  .transform((d) => ({
    date: d.date,
    ...dateParts(d.date),
    primaryCategory: d.primaryCategory ?? null,
    secondaryCategory: d.secondaryCategory ?? "转账",
    transactionType: d.transactionType ?? null,
    inflowAmountCents: d.inflowAmountCents ?? 0,
    outflowAmountCents: d.outflowAmountCents ?? 0,
    currency: d.currency ?? "CNY",
    account: d.account,
    tags: d.tags ?? "[]",
    note: d.note ?? null,
    rawIndex: d.rawIndex ?? null,
  }));

export const updateTransferSchema = z
  .object(transferWriteFields)
  .partial()
  .superRefine((d, ctx) => checkDateParts(d, ctx, false))
  .refine(nonEmptyUpdate().check, nonEmptyUpdate().params)
  .transform(mergeDerivedDateParts);

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateUnitInput = z.infer<typeof createUnitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
export type CreateContributionLogInput = z.infer<typeof createContributionLogSchema>;
export type UpdateContributionLogInput = z.infer<typeof updateContributionLogSchema>;
export type SearchContributionLogsInput = z.infer<typeof searchContributionLogsSchema>;
export type CommitUnitInput = z.infer<typeof commitUnitSchema>;
export type ExpectedUnitInput = z.infer<typeof expectedUnitSchema>;
export type CreateExpenseCategoryInput = z.infer<typeof createExpenseCategorySchema>;
export type UpdateExpenseCategoryInput = z.infer<typeof updateExpenseCategorySchema>;
export type CreateRecurringExpenseInput = z.infer<typeof createRecurringExpenseSchema>;
export type UpdateRecurringExpenseInput = z.infer<typeof updateRecurringExpenseSchema>;
export type ImportTransactionRowInput = z.infer<typeof importTransactionRowSchema>;
export type ImportTransferRowInput = z.infer<typeof importTransferRowSchema>;
export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;
export type CreateTransferInput = z.infer<typeof createTransferSchema>;
export type UpdateTransferInput = z.infer<typeof updateTransferSchema>;
