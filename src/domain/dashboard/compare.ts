import { MONTH_NAMES } from "@/lib/constants";

import type { MonthlyData } from "../types";
import { buildMonthlySavingsRate, buildSavingsRate, hasMonthlyActivity } from "./metrics";

export interface YearTotals {
  income: number;
  expense: number;
  savings: number;
  savingsRate: number;
  activeMonths: number;
}

export interface YearComparePoint extends Record<string, unknown> {
  month: string;
  incomeA: number | null;
  expenseA: number | null;
  savingsA: number | null;
  ytdIncomeA: number | null;
  ytdExpenseA: number | null;
  ytdSavingsA: number | null;
  savingsRateA: number | null;
  incomeB: number | null;
  expenseB: number | null;
  savingsB: number | null;
  ytdIncomeB: number | null;
  ytdExpenseB: number | null;
  ytdSavingsB: number | null;
  savingsRateB: number | null;
  savingsDelta: number | null;
  incomeDelta: number | null;
  expenseDelta: number | null;
}

export interface YearComparisonResult {
  totalsA: YearTotals;
  totalsB: YearTotals;
  deltas: {
    incomeDiff: number;
    expenseDiff: number;
    savingsDiff: number;
    savingsRateDiffPp: number;
  };
  points: YearComparePoint[];
}

export interface MultiYearPoint extends Record<string, unknown> {
  year: string;
  income: number;
  expense: number;
  savings: number;
  savingsRate: number;
  activeMonths: number;
}

function summarizeYear(months: ReadonlyArray<MonthlyData>): YearTotals {
  let income = 0;
  let expense = 0;
  let activeMonths = 0;
  for (const m of months) {
    if (!hasMonthlyActivity(m)) continue;
    income += m.income;
    expense += m.expense;
    activeMonths += 1;
  }
  const savings = income - expense;
  return {
    income,
    expense,
    savings,
    savingsRate: buildSavingsRate(income, expense),
    activeMonths,
  };
}

export function buildYearComparison(
  monthsA: ReadonlyArray<MonthlyData>,
  monthsB: ReadonlyArray<MonthlyData>,
): YearComparisonResult {
  const mapA = new Map(monthsA.map((m) => [m.month, m]));
  const mapB = new Map(monthsB.map((m) => [m.month, m]));

  let runIncA = 0;
  let runExpA = 0;
  let runIncB = 0;
  let runExpB = 0;

  const points: YearComparePoint[] = MONTH_NAMES.map((month) => {
    const a = mapA.get(month);
    const b = mapB.get(month);
    const hasA = a ? hasMonthlyActivity(a) : false;
    const hasB = b ? hasMonthlyActivity(b) : false;

    const incomeA = hasA && a ? a.income : null;
    const expenseA = hasA && a ? a.expense : null;
    const savingsA = incomeA !== null && expenseA !== null ? incomeA - expenseA : null;
    if (incomeA !== null && expenseA !== null) {
      runIncA += incomeA;
      runExpA += expenseA;
    }

    const incomeB = hasB && b ? b.income : null;
    const expenseB = hasB && b ? b.expense : null;
    const savingsB = incomeB !== null && expenseB !== null ? incomeB - expenseB : null;
    if (incomeB !== null && expenseB !== null) {
      runIncB += incomeB;
      runExpB += expenseB;
    }

    return {
      month,
      incomeA,
      expenseA,
      savingsA,
      ytdIncomeA: hasA ? runIncA : null,
      ytdExpenseA: hasA ? runExpA : null,
      ytdSavingsA: hasA ? runIncA - runExpA : null,
      savingsRateA: hasA && a ? buildMonthlySavingsRate(a.income, a.expense, true) : null,
      incomeB,
      expenseB,
      savingsB,
      ytdIncomeB: hasB ? runIncB : null,
      ytdExpenseB: hasB ? runExpB : null,
      ytdSavingsB: hasB ? runIncB - runExpB : null,
      savingsRateB: hasB && b ? buildMonthlySavingsRate(b.income, b.expense, true) : null,
      savingsDelta: savingsA !== null && savingsB !== null ? savingsB - savingsA : null,
      incomeDelta: incomeA !== null && incomeB !== null ? incomeB - incomeA : null,
      expenseDelta: expenseA !== null && expenseB !== null ? expenseB - expenseA : null,
    };
  });

  const totalsA = summarizeYear(monthsA);
  const totalsB = summarizeYear(monthsB);

  return {
    totalsA,
    totalsB,
    deltas: {
      incomeDiff: totalsB.income - totalsA.income,
      expenseDiff: totalsB.expense - totalsA.expense,
      savingsDiff: totalsB.savings - totalsA.savings,
      savingsRateDiffPp: totalsB.savingsRate - totalsA.savingsRate,
    },
    points,
  };
}

export function buildMultiYearTrend(
  yearlyMonthlyData: Record<number, MonthlyData[]>,
  years: ReadonlyArray<number>,
): MultiYearPoint[] {
  return [...years]
    .sort((a, b) => a - b)
    .map((year) => {
      const s = summarizeYear(yearlyMonthlyData[year] ?? []);
      return {
        year: `${year}年`,
        income: s.income,
        expense: s.expense,
        savings: s.savings,
        savingsRate: s.savingsRate,
        activeMonths: s.activeMonths,
      };
    });
}
