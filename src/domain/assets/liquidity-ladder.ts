import { diffCalendarDays, getLocalDateString } from "@/lib/local-date";

import type { UnitDisplayInfo } from "../types";

export type MonthlyAvailability = {
  month: string;
  monthLabel: string;
  strategy: string;
  amount: number;
};

const monthLabelOf = (month: string) => {
  const [y, m] = month.split("-");
  return `${y}年${Number(m)}月`;
};

const addUtcMonths = (ymd: string, delta: number): string => {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + delta, d ?? 1));
  return dt.toISOString().slice(0, 10);
};

const shiftMonthKey = (monthKey: string, delta: number): string => {
  const [y, m] = monthKey.split("-").map(Number);
  const total = (y ?? 2000) * 12 + ((m ?? 1) - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

export const buildMonthlyAvailability = (
  units: UnitDisplayInfo[],
  monthsAhead = 24,
  today: Date = new Date(),
) => {
  if (!units?.length) {
    return {
      monthlyAvailability: [] as MonthlyAvailability[],
      strategies: [] as string[],
      months: [] as string[],
    };
  }

  const thisMonth = getLocalDateString(today).slice(0, 7);
  const months = Array.from({ length: monthsAhead }, (_, i) => shiftMonthKey(thisMonth, i));
  const strategySet = new Set<string>();
  const monthlyMap = new Map<string, Map<string, number>>();

  for (const unit of units) {
    if (unit.status !== "已成立" || !unit.availableDate || !unit.product || !unit.strategy)
      continue;
    const key = unit.availableDate.slice(0, 7);
    if (key < thisMonth) continue;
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

export const buildUpcomingUnits = (
  units: UnitDisplayInfo[],
  monthsAhead = 24,
  today: Date = new Date(),
): UpcomingUnit[] => {
  const todayYmd = getLocalDateString(today);
  const cutoffYmd = addUtcMonths(todayYmd, monthsAhead);

  return units
    .flatMap((u): UpcomingUnit[] => {
      if (u.status !== "已成立" || !u.availableDate) return [];
      const availYmd = u.availableDate.slice(0, 10);
      if (availYmd < todayYmd || availYmd > cutoffYmd) return [];
      const monthKey = availYmd.slice(0, 7);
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
          monthKey,
          monthLabel: monthLabelOf(monthKey),
          daysUntilAvailable: diffCalendarDays(availYmd, todayYmd),
        },
      ];
    })
    .sort((a, b) => a.availableDate.localeCompare(b.availableDate));
};
