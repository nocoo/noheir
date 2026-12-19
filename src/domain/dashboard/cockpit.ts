import { findEmptyTrailingRange } from "@/lib/chart-axes";
import { addDaysIso, computeOccurrences, type RecurrenceRuleView } from "@/lib/recurring-expense";

import type { MonthlyData, UnitDisplayInfo } from "../types";
import {
  buildActiveMonthlyData,
  buildAverageMonthly,
  buildMonthlySavingsRate,
  buildSavingsRate,
  hasMonthlyActivity,
} from "./metrics";

export interface YoYDelta {
  value: string;
  tone: "positive" | "negative" | "neutral";
}

export interface CockpitMonthPoint extends Record<string, unknown> {
  month: string;
  income: number | null;
  expense: number | null;
  savings: number | null;
  ytdSavings: number | null;
  savingsRate: number | null;
  priorIncome: number | null;
  priorExpense: number | null;
  priorSavingsRate: number | null;
  count: number;
  active: boolean;
}

export interface CockpitSeriesResult {
  points: CockpitMonthPoint[];
  activeMonths: MonthlyData[];
  totalIncome: number;
  totalExpense: number;
  totalSavings: number;
  annualSavingsRate: number;
  avgIncome: number;
  avgExpense: number;
  bestMonth: { month: string; savingsRate: number } | null;
  worstMonth: { month: string; savingsRate: number } | null;
  sparklineIncome: number[];
  sparklineExpense: number[];
  sparklineSavings: number[];
  shadedRange: { start: string; end: string } | null;
}

export interface TopCategoryItem {
  name: string;
  value: number;
  percentage: number;
  count: number;
}

export interface UpcomingUnitItem {
  id: string;
  unitCode: string;
  amount: number;
  currency: string;
  productName: string | null;
  daysUntilAvailable: number | null;
  availableDate: string | null;
  reason: "即将解锁" | "待投放" | "待再配置";
}

export interface UpcomingCapitalSummary {
  maturing: UpcomingUnitItem[];
  idle: UpcomingUnitItem[];
  maturingCnyTotal: number;
  idleCnyTotal: number;
}

export interface UpcomingPlanItem {
  id: string;
  ruleId: string;
  name: string;
  date: string;
  amountYuan: number;
  currency: string;
  categoryName: string | null;
  colorToken: string | null;
}

export interface UpcomingPlanSummary {
  items: UpcomingPlanItem[];
  cnyTotalYuan: number;
  count: number;
  hasNonCny: boolean;
}

export function buildYoYDelta(
  current: number,
  prior: number | null | undefined,
  opts: { invertTone?: boolean } = {},
): YoYDelta | undefined {
  if (prior == null || !Number.isFinite(prior) || prior === 0) return undefined;
  const pct = ((current - prior) / Math.abs(prior)) * 100;
  const abs = Math.abs(pct);
  const sign = pct >= 0 ? "+" : "";
  const value = `${sign}${pct.toFixed(1)}% 同比`;
  if (abs < 0.05) return { value: "0.0% 同比", tone: "neutral" };
  const isGood = opts.invertTone ? pct < 0 : pct > 0;
  return { value, tone: isGood ? "positive" : "negative" };
}

export function buildCockpitSeries(
  current: MonthlyData[],
  prior?: MonthlyData[] | null,
): CockpitSeriesResult {
  const priorByMonth = new Map((prior ?? []).map((m) => [m.month, m]));
  let runningSavings = 0;

  const points: CockpitMonthPoint[] = current.map((m) => {
    const active = hasMonthlyActivity(m);
    const p = priorByMonth.get(m.month);
    const priorActive = p ? hasMonthlyActivity(p) : false;
    const savings = active ? m.income - m.expense : null;
    if (savings !== null) runningSavings += savings;

    return {
      month: m.month,
      income: active ? m.income : null,
      expense: active ? m.expense : null,
      savings,
      ytdSavings: active ? runningSavings : null,
      savingsRate: buildMonthlySavingsRate(m.income, m.expense, active),
      priorIncome: priorActive && p ? p.income : null,
      priorExpense: priorActive && p ? p.expense : null,
      priorSavingsRate:
        priorActive && p ? buildMonthlySavingsRate(p.income, p.expense, true) : null,
      count: m.count ?? (active ? 1 : 0),
      active,
    };
  });

  const activeMonths = buildActiveMonthlyData(current);
  const totalIncome = current.reduce((s, d) => s + d.income, 0);
  const totalExpense = current.reduce((s, d) => s + d.expense, 0);
  const totalSavings = totalIncome - totalExpense;

  const rated = points.filter(
    (p): p is CockpitMonthPoint & { savingsRate: number } => p.savingsRate !== null,
  );
  const firstRated = rated[0] ?? null;
  const bestPoint = firstRated
    ? rated.reduce((b, c) => (c.savingsRate > b.savingsRate ? c : b), firstRated)
    : null;
  const worstPoint = firstRated
    ? rated.reduce((w, c) => (c.savingsRate < w.savingsRate ? c : w), firstRated)
    : null;

  return {
    points,
    activeMonths,
    totalIncome,
    totalExpense,
    totalSavings,
    annualSavingsRate: buildSavingsRate(totalIncome, totalExpense),
    avgIncome: buildAverageMonthly(activeMonths, "income"),
    avgExpense: buildAverageMonthly(activeMonths, "expense"),
    bestMonth: bestPoint ? { month: bestPoint.month, savingsRate: bestPoint.savingsRate } : null,
    worstMonth: worstPoint
      ? { month: worstPoint.month, savingsRate: worstPoint.savingsRate }
      : null,
    sparklineIncome: activeMonths.map((m) => m.income),
    sparklineExpense: activeMonths.map((m) => m.expense),
    sparklineSavings: activeMonths.map((m) => m.income - m.expense),
    shadedRange: findEmptyTrailingRange(
      points.map((p) => p.month),
      points.map((p) => p.active),
    ),
  };
}

export function buildTopExpenseCategories(
  rows: ReadonlyArray<{ primary_category: string; total: number; count: number }>,
  limit = 6,
): TopCategoryItem[] {
  const grouped = new Map<string, { value: number; count: number }>();
  for (const row of rows) {
    if (row.total <= 0) continue;
    const prev = grouped.get(row.primary_category);
    const yuan = row.total / 100;
    if (prev) {
      prev.value += yuan;
      prev.count += row.count;
    } else {
      grouped.set(row.primary_category, { value: yuan, count: row.count });
    }
  }
  const sorted = [...grouped.entries()]
    .map(([name, meta]) => ({ name, value: meta.value, count: meta.count }))
    .sort((a, b) => b.value - a.value);
  const grandTotal = sorted.reduce((s, x) => s + x.value, 0);
  if (grandTotal <= 0) return [];

  if (sorted.length <= limit) {
    return sorted.map((item) => ({
      ...item,
      percentage: (item.value / grandTotal) * 100,
    }));
  }

  const head = sorted.slice(0, limit);
  const tail = sorted.slice(limit);
  const otherValue = tail.reduce((s, x) => s + x.value, 0);
  const otherCount = tail.reduce((s, x) => s + x.count, 0);
  const combined = [...head, { name: "其他", value: otherValue, count: otherCount }];
  return combined.map((item) => ({
    ...item,
    percentage: (item.value / grandTotal) * 100,
  }));
}

export function buildUpcomingCapitalSummary(
  units: ReadonlyArray<UnitDisplayInfo>,
  windowDays = 30,
): UpcomingCapitalSummary {
  const maturing: UpcomingUnitItem[] = [];
  const idle: UpcomingUnitItem[] = [];
  let maturingCnyTotal = 0;
  let idleCnyTotal = 0;

  for (const u of units) {
    if (u.status !== "已成立") continue;
    if (!u.product || u.product.category === "现金+") {
      idle.push({
        id: u.id,
        unitCode: u.unitCode,
        amount: u.amount,
        currency: u.currency,
        productName: u.product?.name ?? null,
        daysUntilAvailable: u.daysUntilAvailable,
        availableDate: u.availableDate,
        reason: u.product ? "待再配置" : "待投放",
      });
      if (u.currency === "CNY") idleCnyTotal += u.amount;
      continue;
    }
    if (
      !u.isAvailable &&
      u.daysUntilAvailable !== null &&
      u.daysUntilAvailable >= 0 &&
      u.daysUntilAvailable <= windowDays
    ) {
      maturing.push({
        id: u.id,
        unitCode: u.unitCode,
        amount: u.amount,
        currency: u.currency,
        productName: u.product.name,
        daysUntilAvailable: u.daysUntilAvailable,
        availableDate: u.availableDate,
        reason: "即将解锁",
      });
      if (u.currency === "CNY") maturingCnyTotal += u.amount;
    }
  }

  maturing.sort(
    (a, b) => (a.daysUntilAvailable ?? 999) - (b.daysUntilAvailable ?? 999) || b.amount - a.amount,
  );
  idle.sort((a, b) => b.amount - a.amount);

  return { maturing, idle, maturingCnyTotal, idleCnyTotal };
}

export function buildNext30DaysPlanSummary(
  rules: ReadonlyArray<RecurrenceRuleView>,
  today: string,
  windowDays = 30,
): UpcomingPlanSummary {
  const toDate = addDaysIso(today, windowDays);
  const items: UpcomingPlanItem[] = [];
  let cnyTotalYuan = 0;
  let hasNonCny = false;

  for (const rule of rules) {
    const dates = computeOccurrences(rule, today, toDate);
    const amountYuan = rule.amountCents / 100;
    for (const date of dates) {
      items.push({
        id: `${rule.id}:${date}`,
        ruleId: rule.id,
        name: rule.name,
        date,
        amountYuan,
        currency: rule.currency,
        categoryName: rule.categoryName,
        colorToken: rule.colorToken,
      });
      if (rule.currency === "CNY") cnyTotalYuan += amountYuan;
      else hasNonCny = true;
    }
  }

  items.sort((a, b) => a.date.localeCompare(b.date) || b.amountYuan - a.amountYuan);

  return {
    items,
    cnyTotalYuan,
    count: items.length,
    hasNonCny,
  };
}
