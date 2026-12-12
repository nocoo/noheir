import { addMonths, format, isBefore, startOfMonth } from "date-fns";
import { zhCN } from "date-fns/locale";
import type { UnitDisplayInfo } from "../types";

export type MonthlyAvailability = {
  month: string;
  monthLabel: string;
  strategy: string;
  amount: number;
};

const monthLabelOf = (month: string) =>
  format(new Date(`${month}-01`), "yyyy年M月", { locale: zhCN });

export const buildMonthlyAvailability = (units: UnitDisplayInfo[], monthsAhead = 24) => {
  if (!units?.length) {
    return {
      monthlyAvailability: [] as MonthlyAvailability[],
      strategies: [] as string[],
      months: [] as string[],
    };
  }

  const today = new Date();
  const thisMonth = startOfMonth(today);
  const months = Array.from({ length: monthsAhead }, (_, i) =>
    format(startOfMonth(addMonths(today, i)), "yyyy-MM"),
  );
  const strategySet = new Set<string>();
  const monthlyMap = new Map<string, Map<string, number>>();

  for (const unit of units) {
    if (unit.status !== "已成立" || !unit.availableDate || !unit.product || !unit.strategy)
      continue;
    const avail = new Date(unit.availableDate);
    if (isBefore(startOfMonth(avail), thisMonth)) continue;
    const key = format(avail, "yyyy-MM");
    const byStrategy = monthlyMap.get(key) ?? new Map<string, number>();
    byStrategy.set(unit.strategy, (byStrategy.get(unit.strategy) ?? 0) + unit.amount);
    monthlyMap.set(key, byStrategy);
    strategySet.add(unit.strategy);
  }

  const monthlyAvailability: MonthlyAvailability[] = [];
  for (const [month, byStrategy] of monthlyMap) {
    const label = monthLabelOf(month);
    for (const [strategy, amount] of byStrategy) {
      monthlyAvailability.push({ month, monthLabel: label, strategy, amount });
    }
  }
  for (const month of months) {
    const label = monthLabelOf(month);
    for (const strategy of strategySet) {
      if (!monthlyMap.get(month)?.has(strategy)) {
        monthlyAvailability.push({ month, monthLabel: label, strategy, amount: 0 });
      }
    }
  }

  return { monthlyAvailability, strategies: Array.from(strategySet).sort(), months };
};

export const buildSeries = (data: {
  monthlyAvailability: MonthlyAvailability[];
  strategies: string[];
  months: string[];
}) =>
  data.strategies.map((strategy) => ({
    name: strategy,
    type: "bar" as const,
    stack: "total",
    data: data.months.map(
      (month) =>
        data.monthlyAvailability.find((m) => m.month === month && m.strategy === strategy)
          ?.amount ?? 0,
    ),
  }));

export const buildSummaryStats = (data: {
  monthlyAvailability: MonthlyAvailability[];
  months: string[];
}) => {
  let total = 0;
  let peakMonth = { month: "", amount: 0 };
  for (const month of data.months.slice(0, 12)) {
    const sum = data.monthlyAvailability
      .filter((m) => m.month === month)
      .reduce((s, m) => s + m.amount, 0);
    total += sum;
    if (sum > peakMonth.amount) peakMonth = { month, amount: sum };
  }
  return { total, avgMonth: total / 12, peakMonth };
};

export type UpcomingUnit = {
  id: string;
  unitCode: string;
  amount: number;
  currency: string;
  strategy: string;
  tactics: string;
  productName: string | null;
  productChannel: string | null;
  productCategory: string | null;
  availableDate: string;
  monthKey: string;
  monthLabel: string;
  daysUntilAvailable: number;
};

export const buildUpcomingUnits = (units: UnitDisplayInfo[], monthsAhead = 24): UpcomingUnit[] => {
  const today = new Date();
  const cutoff = addMonths(today, monthsAhead);

  return units
    .flatMap((u): UpcomingUnit[] => {
      if (u.status !== "已成立" || !u.availableDate) return [];
      const avail = new Date(u.availableDate);
      if (avail < today || avail > cutoff) return [];
      return [
        {
          id: u.id,
          unitCode: u.unitCode,
          amount: u.amount,
          currency: u.currency,
          strategy: u.strategy,
          tactics: u.tactics,
          productName: u.product?.name ?? null,
          productChannel: u.product?.channel ?? null,
          productCategory: u.product?.category ?? null,
          availableDate: u.availableDate,
          monthKey: format(avail, "yyyy-MM"),
          monthLabel: format(avail, "yyyy年M月", { locale: zhCN }),
          daysUntilAvailable: Math.ceil((avail.getTime() - today.getTime()) / 86_400_000),
        },
      ];
    })
    .sort((a, b) => a.availableDate.localeCompare(b.availableDate));
};
