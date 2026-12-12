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

export function isRealCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const calendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine(isRealCalendarDay, { message: "must be a real calendar day" });

const isoDateStr = (label?: string) =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, label ? `${label} must be YYYY-MM-DD` : undefined);

const nonEmpty = (message = "At least one field must be provided for update") =>
  [(d: Record<string, unknown>) => Object.keys(d).length > 0, { message }] as const;

export const dateParts = (date: string) => ({
  year: Number(date.slice(0, 4)),
  month: Number(date.slice(5, 7)),
  day: Number(date.slice(8, 10)),
});

export const updateSettingsSchema = z
  .object({ siteName: z.string().optional(), settings: z.string().optional() })
  .refine(...nonEmpty("At least one settings field must be provided"));

const productShape = {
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
    ...productShape,
    currency: productShape.currency.default("CNY"),
    isArchived: productShape.isArchived.default(false),
  })
  .refine(
    ({ openDays, cycleDays }) =>
      (openDays != null) === (cycleDays != null) &&
      (openDays == null || (cycleDays as number) > openDays),
    cyclePairError,
  );

export const updateProductSchema = z
  .object(productShape)
  .partial()
  .refine(...nonEmpty())
  .refine(({ openDays, cycleDays }) => {
    if ((openDays !== undefined) !== (cycleDays !== undefined)) return false;
    if (openDays === undefined) return true;
    return (
      (openDays === null) === (cycleDays === null) &&
      (openDays == null || (cycleDays as number) > openDays)
    );
  }, cyclePairError);

const unitShape = {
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
  ...unitShape,
  currency: unitShape.currency.default("CNY"),
  status: unitShape.status.default("已成立"),
});

export const updateUnitSchema = z
  .object(unitShape)
  .partial()
  .refine(...nonEmpty())
  .refine((d) => d.productId === undefined || Object.keys(d).every((k) => k === "productId"), {
    message: "productId must be updated alone; cannot combine with other fields",
  });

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

const commitOpSchema = z.discriminatedUnion("kind", [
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
  .refine(...nonEmpty("metadata must not be empty"));

export const commitUnitSchema = z
  .object({
    metadata: commitMetadataSchema.optional(),
    operations: z.array(commitOpSchema).max(3).default([]),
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

const logEditableShape = {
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
  ...logEditableShape,
  source: z.enum(CONTRIBUTION_SOURCES).default("manual"),
});

export const updateContributionLogSchema = z
  .object(logEditableShape)
  .partial()
  .refine(...nonEmpty());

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

export const createExpenseCategorySchema = z.object({
  name: z.string().min(1, "name is required").max(50),
  colorToken: z
    .string()
    .regex(/^chart-(?:[1-9]|1\d|2[0-4])$/, "colorToken must match chart-1 .. chart-24"),
  sortOrder: z.number().int().optional(),
});

export const updateExpenseCategorySchema = createExpenseCategorySchema.partial();

const recurringShape = {
  name: z.string().min(1).max(200),
  categoryId: z.string().uuid().optional().nullable(),
  amountCents: z.number().int().positive(),
  currency: z.string().min(1).max(8),
  account: z.string().max(100).optional().nullable(),
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"] as const),
  interval: z.number().int().min(1),
  dayOfMonth: z.number().int().min(1).max(31).optional().nullable(),
  monthOfYear: z.number().int().min(1).max(12).optional().nullable(),
  weekday: z.number().int().min(0).max(6).optional().nullable(),
  startDate: calendarDay,
  endDate: calendarDay.optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
};

export const createRecurringExpenseSchema = z
  .object({
    ...recurringShape,
    currency: recurringShape.currency.default("CNY"),
    interval: recurringShape.interval.default(1),
  })
  .superRefine((d, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (d.frequency === "weekly" && d.weekday == null) fail("weekday is required for weekly rules");
    if (d.frequency === "monthly" && d.dayOfMonth == null)
      fail("dayOfMonth is required for monthly rules");
    if (d.frequency === "yearly" && (d.monthOfYear == null || d.dayOfMonth == null))
      fail("monthOfYear and dayOfMonth are required for yearly rules");
    if (d.endDate && d.endDate < d.startDate) fail("endDate must be >= startDate");
  });

export const updateRecurringExpenseSchema = z.object(recurringShape).partial();
export const recurringStateBodySchema = z.object({
  transition: z.enum(["pause", "resume", "end"]),
});

const CURRENCY_ALIASES: Record<string, "CNY" | "USD" | "HKD"> = {
  人民币: "CNY",
  美元: "USD",
  港币: "HKD",
};
const importCurrencySchema = z
  .enum([...CURRENCIES, "人民币", "美元", "港币"])
  .transform((v) => CURRENCY_ALIASES[v] ?? (v as "CNY" | "USD" | "HKD"));

const txSpecific = {
  primaryCategory: z.string().min(1),
  secondaryCategory: z.string().optional().nullable(),
  tertiaryCategory: z.string().min(1),
  amountCents: z.number().int(),
  type: z.enum(["income", "expense"]),
  hasSecondaryMapping: z.boolean().optional(),
};

const transferSpecific = {
  primaryCategory: z.string().optional().nullable(),
  secondaryCategory: z.string().optional().nullable(),
  transactionType: z.string().optional().nullable(),
  inflowAmountCents: z.number().int().optional(),
  outflowAmountCents: z.number().int().optional(),
};

const commonLedger = {
  date: calendarDay,
  account: z.string().min(1),
  tags: z.string().optional(),
  note: z.string().optional().nullable(),
  rawIndex: z.number().int().optional().nullable(),
};

const importCommon = {
  ...commonLedger,
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
  currency: importCurrencySchema.optional(),
  id: z.string().optional(),
};

const dateMatchesParts = (d: { date: string; year: number; month: number; day: number }) => {
  const p = dateParts(d.date);
  return p.year === d.year && p.month === d.month && p.day === d.day;
};

export const importTransactionRowSchema = z
  .object({ ...importCommon, ...txSpecific })
  .refine(dateMatchesParts, { message: "date does not match year/month/day" });

export const importTransferRowSchema = z
  .object({ ...importCommon, ...transferSpecific })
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

function checkDateParts(d: DatePartInput, ctx: z.RefinementCtx, requireDate: boolean): void {
  if (!d.date) {
    if (!requireDate && (d.year !== undefined || d.month !== undefined || d.day !== undefined))
      ctx.addIssue({
        code: "custom",
        message: "year, month, and day require date",
        path: ["date"],
      });
    return;
  }
  const derived = dateParts(d.date);
  for (const key of ["year", "month", "day"] as const) {
    if (d[key] !== undefined && d[key] !== derived[key])
      ctx.addIssue({ code: "custom", message: `${key} does not match date`, path: [key] });
  }
}

const writeCommon = {
  ...commonLedger,
  year: z.number().int().optional(),
  month: z.number().int().min(1).max(12).optional(),
  day: z.number().int().min(1).max(31).optional(),
  currency: z.enum(CURRENCIES).optional(),
};

const mergeDerived = <T extends DatePartInput>(d: T) =>
  d.date
    ? {
        ...d,
        ...dateParts(d.date),
        ...(d.year !== undefined ? { year: d.year } : {}),
        ...(d.month !== undefined ? { month: d.month } : {}),
        ...(d.day !== undefined ? { day: d.day } : {}),
      }
    : d;

export const createTransactionSchema = z
  .object({ ...writeCommon, ...txSpecific })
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
  .object({ ...writeCommon, ...txSpecific })
  .partial()
  .superRefine((d, ctx) => checkDateParts(d, ctx, false))
  .refine(...nonEmpty())
  .transform(mergeDerived);

export const createTransferSchema = z
  .object({ ...writeCommon, ...transferSpecific })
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
  .object({ ...writeCommon, ...transferSpecific })
  .partial()
  .superRefine((d, ctx) => checkDateParts(d, ctx, false))
  .refine(...nonEmpty())
  .transform(mergeDerived);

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
