import { buildConcentrationHHI } from "@/lib/chart-transforms";

import type { Currency, UnitDisplayInfo } from "../types";
import { buildMonthlyAvailability, buildSeries, buildSummaryStats } from "./liquidity-ladder";

const pct = (amount: number, total: number) => (total > 0 ? (amount / total) * 100 : 0);
const establishedBy = <K extends string>(
  units: UnitDisplayInfo[],
  pick: (u: UnitDisplayInfo) => K,
): Array<[K, number]> => {
  const map = new Map<K, number>();
  for (const u of units)
    if (u.status === "已成立") map.set(pick(u), (map.get(pick(u)) ?? 0) + u.amount);
  return [...map.entries()];
};

export const buildTotalAssetsByCurrency = (units: UnitDisplayInfo[]): Record<Currency, number> => {
  const totals: Record<Currency, number> = { CNY: 0, USD: 0, HKD: 0 };
  for (const [c, amount] of establishedBy(units, (u) => u.currency)) totals[c] = amount;
  return totals;
};
export const buildTotalAssetsAll = (totals: Record<Currency, number>) =>
  Object.values(totals).reduce((s, n) => s + n, 0);
export const buildDeploymentRate = (d?: { total_assets: number; invested_amount: number }) =>
  d && d.total_assets !== 0 ? (d.invested_amount / d.total_assets) * 100 : 0;
export const buildIdleUnits = (units: UnitDisplayInfo[]) =>
  units.filter((u) => u.status === "已成立" && (!u.product || u.product.category === "现金+"));

export const buildCurrencyDistribution = (units: UnitDisplayInfo[], total: number) =>
  establishedBy(units, (u) => u.currency).map(([currency, amount]) => ({
    currency,
    amount,
    percentage: pct(amount, total),
  }));
export const buildStatusDistribution = (units: UnitDisplayInfo[], total: number) =>
  establishedBy(units, (u) => u.status).map(([status, amount]) => ({
    status,
    amount,
    percentage: pct(amount, total),
  }));

export const buildAvailabilityDistribution = (units: UnitDisplayInfo[], total: number) => {
  const buckets = new Map<string, number>([
    ["已可用", 0],
    ["7天内", 0],
    ["30天内", 0],
    ["90天内", 0],
    ["90天以上", 0],
  ]);
  for (const u of units) {
    if (u.availableDate === null || u.status !== "已成立") continue;
    const key = u.isAvailable
      ? "已可用"
      : u.daysUntilAvailable === null
        ? null
        : u.daysUntilAvailable <= 7
          ? "7天内"
          : u.daysUntilAvailable <= 30
            ? "30天内"
            : u.daysUntilAvailable <= 90
              ? "90天内"
              : "90天以上";
    if (key) buckets.set(key, (buckets.get(key) ?? 0) + u.amount);
  }
  return [...buckets.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([period, amount]) => ({ period, amount, percentage: pct(amount, total) }));
};

export interface WeightedYieldSummary {
  weightedYieldPct: number | null;
  coveredAmount: number;
  annualizedYieldYuan: number;
}

export function buildWeightedExpectedYield(
  units: ReadonlyArray<UnitDisplayInfo>,
): WeightedYieldSummary {
  let coveredAmount = 0;
  let annualizedYieldYuan = 0;
  for (const u of units) {
    if (u.status !== "已成立" || u.currency !== "CNY") continue;
    const rate = u.product?.annualReturnRate;
    if (rate == null || !Number.isFinite(rate)) continue;
    coveredAmount += u.amount;
    annualizedYieldYuan += u.amount * rate;
  }
  return {
    weightedYieldPct: coveredAmount > 0 ? (annualizedYieldYuan / coveredAmount) * 100 : null,
    coveredAmount,
    annualizedYieldYuan,
  };
}

export interface StrategyAvailabilityRow extends Record<string, unknown> {
  strategy: string;
  available: number;
  within30: number;
  within90: number;
  over90: number;
  unknown: number;
  total: number;
}

export function buildStrategyAvailabilityMatrix(
  units: ReadonlyArray<UnitDisplayInfo>,
): StrategyAvailabilityRow[] {
  const map = new Map<string, StrategyAvailabilityRow>();
  for (const u of units) {
    if (u.status !== "已成立" || u.currency !== "CNY" || u.amount <= 0) continue;
    const strategy = u.strategy || "未分类";
    let row = map.get(strategy);
    if (!row) {
      row = { strategy, available: 0, within30: 0, within90: 0, over90: 0, unknown: 0, total: 0 };
      map.set(strategy, row);
    }
    row.total += u.amount;
    if (u.isAvailable || !u.product) row.available += u.amount;
    else if (u.daysUntilAvailable == null) row.unknown += u.amount;
    else if (u.daysUntilAvailable <= 30) row.within30 += u.amount;
    else if (u.daysUntilAvailable <= 90) row.within90 += u.amount;
    else row.over90 += u.amount;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function buildChannelAndProductConcentration(units: ReadonlyArray<UnitDisplayInfo>) {
  const established = units.filter(
    (u) => u.status === "已成立" && u.currency === "CNY" && u.amount > 0,
  );
  const total = established.reduce((s, u) => s + u.amount, 0);
  const byChannel = new Map<string, number>();
  const byProduct = new Map<string, number>();

  for (const u of established) {
    const ch = u.product?.channel ?? "未配置渠道";
    const pr = u.product?.name ?? "未配置产品";
    byChannel.set(ch, (byChannel.get(ch) ?? 0) + u.amount);
    byProduct.set(pr, (byProduct.get(pr) ?? 0) + u.amount);
  }

  const toRanked = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([name, value]) => ({ name, value, amount: value, percentage: pct(value, total) }))
      .sort((a, b) => b.value - a.value);

  const channels = toRanked(byChannel);
  const products = toRanked(byProduct);

  return {
    total,
    channels,
    products,
    channelHhi: buildConcentrationHHI(channels),
    productHhi: buildConcentrationHHI(products),
  };
}

export interface LiquidityLadderPoint extends Record<string, unknown> {
  monthKey: string;
  month: string;
  monthTotal: number;
  cumulativeAvailable: number;
  unitCount: number;
}

export function buildLiquidityLadderChartData(
  units: UnitDisplayInfo[],
  monthsAhead = 24,
  today: Date = new Date(),
) {
  const cnyUnits = units.filter((u) => u.currency === "CNY");
  const baseAvailable = cnyUnits
    .filter((u) => u.status === "已成立" && (u.isAvailable || !u.product))
    .reduce((s, u) => s + u.amount, 0);

  const monthlyData = buildMonthlyAvailability(cnyUnits, monthsAhead, today);
  const series = buildSeries(monthlyData);
  const summaryStats = buildSummaryStats(monthlyData);

  const countByMonth = new Map<string, number>();
  for (const u of cnyUnits) {
    if (u.status !== "已成立" || !u.availableDate || !u.product) continue;
    const key = u.availableDate.slice(0, 7);
    countByMonth.set(key, (countByMonth.get(key) ?? 0) + 1);
  }

  let running = baseAvailable;
  const points: LiquidityLadderPoint[] = monthlyData.months.map((monthKey, i) => {
    const label =
      monthlyData.monthlyAvailability.find((m) => m.month === monthKey)?.monthLabel ?? monthKey;
    let monthTotal = 0;
    const pt: LiquidityLadderPoint = {
      monthKey,
      month: label,
      monthTotal: 0,
      cumulativeAvailable: 0,
      unitCount: countByMonth.get(monthKey) ?? 0,
    };
    for (const s of series) {
      const val = s.data[i] ?? 0;
      pt[s.name] = val;
      monthTotal += val;
    }
    running += monthTotal;
    pt.monthTotal = monthTotal;
    pt.cumulativeAvailable = running;
    return pt;
  });

  return {
    points,
    strategies: monthlyData.strategies,
    baseAvailable,
    total12m: summaryStats.total,
    avgMonth: summaryStats.avgMonth,
    peakMonth: summaryStats.peakMonth.month,
    peakAmount: summaryStats.peakMonth.amount,
  };
}
