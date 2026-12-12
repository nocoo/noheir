import type { Currency, UnitDisplayInfo } from "../types";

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
  units.filter((u) => u.status === "已成立" && !u.product);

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
