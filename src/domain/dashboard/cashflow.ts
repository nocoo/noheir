import { findEmptyTrailingRange } from "@/lib/chart-axes";
import { MONTH_NAMES } from "@/lib/constants";

import type { DomainTransaction, MonthlyData } from "../types";
import { buildActiveMonthlyData, buildAverageMonthly, hasMonthlyActivity } from "./metrics";

export type CashflowType = "income" | "expense";

export interface CashflowCategorySlot {
  key: string;
  label: string;
  total: number;
}

export interface CashflowMonthPoint extends Record<string, unknown> {
  month: string;
  total: number | null;
  opposite: number | null;
  ytd: number | null;
  active: boolean;
}

export interface CashflowSeriesResult {
  categories: CashflowCategorySlot[];
  points: CashflowMonthPoint[];
  activeMonths: MonthlyData[];
  totalAmount: number;
  avgMonthly: number;
  sparkline: number[];
  topCategory: { name: string; amount: number; share: number } | null;
  shadedRange: { start: string; end: string } | null;
}

export interface CategoryMiniPoint extends Record<string, unknown> {
  month: string;
  amount: number | null;
}

export function buildCashflowMonthlySeries(
  transactions: ReadonlyArray<DomainTransaction>,
  monthlyData: ReadonlyArray<MonthlyData>,
  type: CashflowType,
  topCount = 5,
): CashflowSeriesResult {
  const filtered = transactions.filter((t) => t.type === type);
  const byCategory = new Map<string, number>();
  for (const t of filtered) {
    byCategory.set(t.primaryCategory, (byCategory.get(t.primaryCategory) ?? 0) + t.amount);
  }
  const sortedCats = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const totalAmount = sortedCats.reduce((s, [, v]) => s + v, 0);

  const head = sortedCats.slice(0, topCount);
  const tail = sortedCats.slice(topCount);
  const topNames = new Set(head.map(([name]) => name));
  const otherTotal = tail.reduce((s, [, v]) => s + v, 0);

  const categories: CashflowCategorySlot[] = head.map(([label, total], idx) => ({
    key: `cat_${idx}`,
    label,
    total,
  }));
  if (otherTotal > 0) {
    categories.push({ key: `cat_${categories.length}`, label: "其他", total: otherTotal });
  }
  const keyByLabel = new Map(categories.map((c) => [c.label, c.key]));

  const perMonthCat = new Map<string, Map<string, number>>();
  for (const t of filtered) {
    const mLabel = MONTH_NAMES[t.month - 1] ?? `${t.month}月`;
    const slotLabel = topNames.has(t.primaryCategory) ? t.primaryCategory : "其他";
    const slotKey = keyByLabel.get(slotLabel);
    if (!slotKey) continue;
    let bucket = perMonthCat.get(mLabel);
    if (!bucket) {
      bucket = new Map();
      perMonthCat.set(mLabel, bucket);
    }
    bucket.set(slotKey, (bucket.get(slotKey) ?? 0) + t.amount);
  }

  let runningYtd = 0;
  const points: CashflowMonthPoint[] = monthlyData.map((m) => {
    const active = hasMonthlyActivity(m);
    const curVal = type === "income" ? m.income : m.expense;
    const oppVal = type === "income" ? m.expense : m.income;
    if (active) runningYtd += curVal;
    const bucket = perMonthCat.get(m.month);

    const point: CashflowMonthPoint = {
      month: m.month,
      total: active ? curVal : null,
      opposite: active ? oppVal : null,
      ytd: active ? runningYtd : null,
      active,
    };
    for (const c of categories) {
      point[c.key] = active ? (bucket?.get(c.key) ?? 0) : null;
    }
    return point;
  });

  const activeMonths = buildActiveMonthlyData([...monthlyData]);
  const avgMonthly = buildAverageMonthly(activeMonths, type);
  const firstCat = sortedCats[0];

  return {
    categories,
    points,
    activeMonths,
    totalAmount,
    avgMonthly,
    sparkline: activeMonths.map((m) => (type === "income" ? m.income : m.expense)),
    topCategory:
      firstCat && totalAmount > 0
        ? { name: firstCat[0], amount: firstCat[1], share: (firstCat[1] / totalAmount) * 100 }
        : null,
    shadedRange: findEmptyTrailingRange(
      points.map((p) => p.month),
      points.map((p) => p.active),
    ),
  };
}

export function buildCategoryMonthlyMiniSeries(
  transactions: ReadonlyArray<DomainTransaction>,
  monthlyData: ReadonlyArray<MonthlyData>,
  primaryCategory: string,
  type: CashflowType,
): CategoryMiniPoint[] {
  const byMonth = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== type || t.primaryCategory !== primaryCategory) continue;
    const mLabel = MONTH_NAMES[t.month - 1] ?? `${t.month}月`;
    byMonth.set(mLabel, (byMonth.get(mLabel) ?? 0) + t.amount);
  }
  return monthlyData.map((m) => {
    const active = hasMonthlyActivity(m);
    return {
      month: m.month,
      amount: active ? (byMonth.get(m.month) ?? 0) : null,
    };
  });
}
