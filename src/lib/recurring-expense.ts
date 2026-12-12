import { z } from "zod";
import { CHART_TOKENS } from "./palette";

const chartTokenLiterals = CHART_TOKENS as readonly [string, ...string[]];
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export const RECURRENCE_FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];
export const RECURRING_EXPENSE_STATUSES = ["active", "paused", "ended"] as const;
export type RecurringExpenseStatus = (typeof RECURRING_EXPENSE_STATUSES)[number];
export type RecurringExpenseDisplayStatus = RecurringExpenseStatus | "expired";

export interface RecurringExpenseRow {
  version: number;
  id: string;
  userId: string;
  name: string;
  categoryId: string | null;
  amountCents: number;
  currency: string;
  account: string | null;
  frequency: string;
  interval: number;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  weekday: number | null;
  startDate: string;
  endDate: string | null;
  status: string;
  endedAt: string | null;
  note: string | null;
  categoryName?: string | null;
  colorToken?: string | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface CategoryRow {
  version: number;
  id: string;
  userId: string;
  name: string;
  colorToken: string;
  sortOrder: number;
  createdAt?: number;
  updatedAt?: number;
}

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

export interface ExpenseCategory {
  version: number;
  id: string;
  userId: string;
  name: string;
  colorToken: string;
  sortOrder: number;
}

export interface RecurrenceRuleView extends RecurrenceRule {
  categoryName: string | null;
  colorToken: string | null;
}

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(50),
  colorToken: z.enum(chartTokenLiterals),
  sortOrder: z.number().int().optional(),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

const ruleFields = {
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
  startDate: z.string().regex(ISO_RE, "startDate must be YYYY-MM-DD"),
  endDate: z.string().regex(ISO_RE).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
};

export const recurringExpenseInputSchema = z
  .object({
    ...ruleFields,
    currency: ruleFields.currency.default("CNY"),
    interval: ruleFields.interval.default(1),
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
export const recurringExpenseUpdateSchema = z.object(ruleFields).partial();
export type RecurringExpenseUpdateInput = z.infer<typeof recurringExpenseUpdateSchema>;

const FREQ_SET = new Set<string>(RECURRENCE_FREQUENCIES);
const STATUS_SET = new Set<string>(RECURRING_EXPENSE_STATUSES);

export function toRecurrenceRule(r: RecurringExpenseRow): RecurrenceRule {
  if (!FREQ_SET.has(r.frequency)) throw new Error(`unknown frequency: ${r.frequency}`);
  if (!STATUS_SET.has(r.status)) throw new Error(`unknown status: ${r.status}`);
  return {
    id: r.id,
    version: r.version,
    userId: r.userId,
    name: r.name,
    categoryId: r.categoryId,
    amountCents: r.amountCents,
    currency: r.currency,
    account: r.account,
    frequency: r.frequency as RecurrenceFrequency,
    interval: r.interval,
    dayOfMonth: r.dayOfMonth,
    monthOfYear: r.monthOfYear,
    weekday: r.weekday,
    startDate: r.startDate,
    endDate: r.endDate,
    status: r.status as RecurringExpenseStatus,
    endedAt: r.endedAt,
    note: r.note,
  };
}

export const toCategory = (r: CategoryRow): ExpenseCategory => ({
  id: r.id,
  version: r.version,
  userId: r.userId,
  name: r.name,
  colorToken: r.colorToken,
  sortOrder: r.sortOrder,
});

export const toRecurrenceRuleView = (row: RecurringExpenseRow): RecurrenceRuleView => ({
  ...toRecurrenceRule(row),
  categoryName: row.categoryName ?? null,
  colorToken: row.colorToken ?? null,
});

export interface YmdParts {
  year: number;
  month: number;
  day: number;
}

export function parseIso(iso: string): YmdParts {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`invalid ISO date: ${iso}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));
export const formatIso = (p: YmdParts) => `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
export const daysInMonth = (year: number, month: number) =>
  month === 2 && ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)
    ? 29
    : (DAYS_IN_MONTH[month - 1] ?? 30);

// Howard Hinnant's timezone-free civil-date algorithms
export function toDayNumber(p: YmdParts): number {
  const y = p.month <= 2 ? p.year - 1 : p.year;
  const era = ((y >= 0 ? y : y - 399) / 400) | 0;
  const yoe = y - era * 400;
  const doy = (((153 * (p.month > 2 ? p.month - 3 : p.month + 9) + 2) / 5) | 0) + p.day - 1;
  return era * 146097 + yoe * 365 + ((yoe / 4) | 0) - ((yoe / 100) | 0) + doy - 719468;
}

export function fromDayNumber(n: number): YmdParts {
  const z = n + 719468;
  const era = ((z >= 0 ? z : z - 146096) / 146097) | 0;
  const doe = z - era * 146097;
  const yoe = ((doe - ((doe / 1460) | 0) + ((doe / 36524) | 0) - ((doe / 146096) | 0)) / 365) | 0;
  const doy = doe - (365 * yoe + ((yoe / 4) | 0) - ((yoe / 100) | 0));
  const mp = ((5 * doy + 2) / 153) | 0;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return {
    year: yoe + era * 400 + (m <= 2 ? 1 : 0),
    month: m,
    day: doy - (((153 * mp + 2) / 5) | 0) + 1,
  };
}

function walkDays(firstN: number, stepDays: number, fromIso: string, toIso: string): string[] {
  const k = Math.ceil(Math.max(0, toDayNumber(parseIso(fromIso)) - firstN) / stepDays);
  const out: string[] = [];
  for (let cur = firstN + k * stepDays; ; cur += stepDays) {
    const iso = formatIso(fromDayNumber(cur));
    if (iso > toIso) break;
    if (iso >= fromIso) out.push(iso);
  }
  return out;
}

function walkCalendar(
  startN: number,
  nextPart: (k: number) => YmdParts,
  fromIso: string,
  toIso: string,
  cap: number,
): string[] {
  const out: string[] = [];
  for (let k = 0; k <= cap; k++) {
    const candidate = nextPart(k);
    if (toDayNumber(candidate) < startN) continue;
    const iso = formatIso(candidate);
    if (iso > toIso) break;
    if (iso >= fromIso) out.push(iso);
  }
  return out;
}

export function computeOccurrences(
  rule: RecurrenceRule,
  fromDate: string,
  toDate: string,
): string[] {
  if (rule.status === "paused") return [];
  parseIso(fromDate);
  parseIso(toDate);
  if (rule.interval < 1) throw new Error(`interval must be ≥ 1 (got ${rule.interval})`);
  let effectiveTo = toDate;
  if (rule.endDate && rule.endDate < effectiveTo) effectiveTo = rule.endDate;
  if (rule.endedAt && rule.endedAt < effectiveTo) effectiveTo = rule.endedAt;
  const effectiveFrom = fromDate >= rule.startDate ? fromDate : rule.startDate;
  if (effectiveFrom > effectiveTo) return [];

  const start = parseIso(rule.startDate);
  const startN = toDayNumber(start);
  switch (rule.frequency) {
    case "daily":
      return walkDays(startN, rule.interval, effectiveFrom, effectiveTo);
    case "weekly": {
      if (rule.weekday == null) throw new Error("weekday is required for weekly rules");
      return walkDays(
        startN + ((rule.weekday - ((startN + 4) % 7) + 7) % 7),
        rule.interval * 7,
        effectiveFrom,
        effectiveTo,
      );
    }
    case "monthly": {
      if (rule.dayOfMonth == null) throw new Error("dayOfMonth is required for monthly rules");
      const anchor = rule.dayOfMonth;
      return walkCalendar(
        startN,
        (k) => {
          const total = start.year * 12 + (start.month - 1) + k * rule.interval;
          const year = Math.floor(total / 12);
          const month = (((total % 12) + 12) % 12) + 1;
          return { year, month, day: Math.min(anchor, daysInMonth(year, month)) };
        },
        effectiveFrom,
        effectiveTo,
        10_000,
      );
    }
    case "yearly": {
      if (rule.monthOfYear == null || rule.dayOfMonth == null)
        throw new Error("monthOfYear and dayOfMonth are required for yearly rules");
      const { monthOfYear: m, dayOfMonth: d } = rule;
      return walkCalendar(
        startN,
        (k) => {
          const year = start.year + k * rule.interval;
          return { year, month: m, day: Math.min(d, daysInMonth(year, m)) };
        },
        effectiveFrom,
        effectiveTo,
        1000,
      );
    }
    default:
      throw new Error(`unknown frequency: ${String(rule.frequency satisfies never)}`);
  }
}

export const sumWindow = (
  rules: RecurrenceRule[],
  window: { fromDate: string; toDate: string },
): number =>
  rules.reduce(
    (sum, r) => sum + computeOccurrences(r, window.fromDate, window.toDate).length * r.amountCents,
    0,
  );

export function sumMonth(rules: RecurrenceRule[], viewMonth: string): number {
  const { year, month } = parseIso(viewMonth);
  return sumWindow(rules, {
    fromDate: formatIso({ year, month, day: 1 }),
    toDate: formatIso({ year, month, day: daysInMonth(year, month) }),
  });
}

export const addDaysIso = (iso: string, days: number): string =>
  formatIso(fromDayNumber(toDayNumber(parseIso(iso)) + days));

export const sumNextDays = (rules: RecurrenceRule[], today: string, days: number): number =>
  sumWindow(rules, { fromDate: today, toDate: addDaysIso(today, days) });

const every = (n: number, unit: string) => (n === 1 ? `每${unit}` : `每 ${n} ${unit}`);

export function describeFrequency(
  rule: Pick<RecurrenceRule, "frequency" | "interval" | "dayOfMonth" | "monthOfYear" | "weekday">,
): string {
  const { frequency, interval, dayOfMonth, monthOfYear, weekday } = rule;
  if (frequency === "daily") return every(interval, "天");
  if (frequency === "weekly") {
    const day = weekday != null ? (WEEKDAYS[weekday] ?? "") : "";
    return `${every(interval, "周")}${day ? ` · ${day}` : ""}`;
  }
  if (frequency === "monthly")
    return `${every(interval, "个月")}${dayOfMonth != null ? ` · ${dayOfMonth} 日` : ""}`;
  const date =
    monthOfYear != null && dayOfMonth != null ? `${monthOfYear} 月 ${dayOfMonth} 日` : "";
  return `${every(interval, "年")}${date ? ` · ${date}` : ""}`;
}

export function formatAmountYuan(cents: number): string {
  const yuan = cents / 100;
  return `¥${new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: yuan % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(yuan)}`;
}

export function formatAmountCompact(cents: number): string {
  const yuan = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";
  if (yuan >= 10000) {
    const wan = yuan / 10000;
    return `${sign}¥${wan >= 100 ? wan.toFixed(0) : wan.toFixed(1).replace(/\.0$/, "")}万`;
  }
  return `${sign}¥${new Intl.NumberFormat("zh-CN").format(Math.round(yuan))}`;
}

export const deriveDisplayStatus = (
  rule: Pick<RecurrenceRule, "status" | "endDate">,
  today: string,
): RecurringExpenseDisplayStatus =>
  rule.status !== "active"
    ? rule.status
    : rule.endDate && rule.endDate < today
      ? "expired"
      : "active";
