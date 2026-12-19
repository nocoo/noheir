import { findEmptyTrailingRange } from "@/lib/chart-axes";
import { MONTH_NAMES } from "@/lib/constants";
import type { calculateFinancialHealth } from "@/lib/financial-health-algorithm";

import type { DomainTransaction, MonthlyData } from "../types";
import { hasMonthlyActivity } from "./metrics";

export type HealthAnalysis = ReturnType<typeof calculateFinancialHealth>;

export interface MonthlyFreedomPoint extends Record<string, unknown> {
  month: string;
  activeIncome: number | null;
  passiveIncome: number | null;
  expense: number | null;
  coverageRate: number | null;
  active: boolean;
}

export interface MonthlyFreedomSeriesResult {
  points: MonthlyFreedomPoint[];
  shadedRange: { start: string; end: string } | null;
}

export interface NormalizedRadarPoint {
  key: "growth" | "rigidity" | "quality" | "resilience" | "savings";
  dimension: string;
  pct: number;
  priorPct: number | null;
  fullMark: number;
  score: number;
  maxScore: number;
  priorScore: number | null;
}

export function buildMonthlyFreedomSeries(
  transactions: ReadonlyArray<DomainTransaction>,
  monthlyData: ReadonlyArray<MonthlyData>,
  activeIncomeCategories: ReadonlyArray<string>,
): MonthlyFreedomSeriesResult {
  const activeSet = new Set(activeIncomeCategories);
  const byMonth = new Map<string, { activeIncome: number; passiveIncome: number }>();

  for (const t of transactions) {
    if (t.type !== "income") continue;
    const monthLabel = MONTH_NAMES[t.month - 1] ?? `${t.month}月`;
    const isActive =
      activeSet.has(t.tertiaryCategory) ||
      (t.secondaryCategory != null && activeSet.has(t.secondaryCategory));
    const bucket = byMonth.get(monthLabel) ?? { activeIncome: 0, passiveIncome: 0 };
    if (isActive) bucket.activeIncome += t.amount;
    else bucket.passiveIncome += t.amount;
    byMonth.set(monthLabel, bucket);
  }

  const points: MonthlyFreedomPoint[] = monthlyData.map((m) => {
    const active = hasMonthlyActivity(m);
    const inc = byMonth.get(m.month) ?? { activeIncome: 0, passiveIncome: 0 };
    const coverageRate = active && m.expense > 0 ? (inc.passiveIncome / m.expense) * 100 : null;
    return {
      month: m.month,
      activeIncome: active ? inc.activeIncome : null,
      passiveIncome: active ? inc.passiveIncome : null,
      expense: active ? m.expense : null,
      coverageRate,
      active,
    };
  });

  return {
    points,
    shadedRange: findEmptyTrailingRange(
      points.map((p) => p.month),
      points.map((p) => p.active),
    ),
  };
}

export function estimateFireCapital(
  annualExpense: number,
  expectedReturnRatePct: number,
): number | null {
  if (
    !Number.isFinite(annualExpense) ||
    !Number.isFinite(expectedReturnRatePct) ||
    annualExpense <= 0 ||
    expectedReturnRatePct <= 0
  ) {
    return null;
  }
  return annualExpense / (expectedReturnRatePct / 100);
}

const RADAR_META: ReadonlyArray<{
  key: NormalizedRadarPoint["key"];
  dimension: string;
}> = [
  { key: "growth", dimension: "成长性" },
  { key: "rigidity", dimension: "刚性" },
  { key: "quality", dimension: "质量" },
  { key: "resilience", dimension: "韧性" },
  { key: "savings", dimension: "储蓄力" },
];

export function buildNormalizedHealthRadar(
  current: HealthAnalysis,
  prior?: HealthAnalysis | null,
): NormalizedRadarPoint[] {
  return RADAR_META.map(({ key, dimension }) => {
    const cur = current.dimensions[key];
    const prev = prior?.dimensions[key] ?? null;
    return {
      key,
      dimension,
      pct: Math.round((cur.score / cur.maxScore) * 100),
      priorPct: prev ? Math.round((prev.score / prev.maxScore) * 100) : null,
      fullMark: 100,
      score: cur.score,
      maxScore: cur.maxScore,
      priorScore: prev ? prev.score : null,
    };
  });
}
