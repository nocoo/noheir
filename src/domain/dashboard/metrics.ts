import { MONTH_NAMES } from "@/lib/constants";
import { calculateFinancialHealth } from "@/lib/financial-health-algorithm";

import type { DomainTransaction, MonthlyData } from "../types";

export const buildSavingsRate = (totalIncome: number, totalExpense: number) =>
  totalIncome > 0 ? ((totalIncome - totalExpense) / totalIncome) * 100 : 0;
export const hasMonthlyActivity = (
  m: Pick<MonthlyData, "income" | "expense" | "count">,
): boolean => (m.count !== undefined ? m.count > 0 : m.income > 0 || m.expense > 0);
export const buildMonthlySavingsRate = (
  income: number,
  expense: number,
  hasData = true,
): number | null => (hasData && income > 0 ? ((income - expense) / income) * 100 : null);
export const buildActiveMonthlyData = (monthlyData: MonthlyData[]): MonthlyData[] =>
  monthlyData.filter(hasMonthlyActivity);
export const buildSafeMonthlyData = (monthlyData: MonthlyData[]): MonthlyData[] =>
  Array.isArray(monthlyData) ? monthlyData : [];
export const buildSafeTotalIncome = (totalIncome: number): number =>
  Number.isFinite(totalIncome) ? totalIncome : 0;
export const buildFinancialHealthResult = (
  transactions: DomainTransaction[] | undefined,
  monthlyData: MonthlyData[],
  totalIncome: number,
  fixedExpenseCategories: string[],
) => calculateFinancialHealth(transactions, monthlyData, totalIncome, fixedExpenseCategories);

type TransactionType = "income" | "expense";

export const buildFilteredTransactions = (txs: DomainTransaction[], type: TransactionType) =>
  txs.filter((t) => t.type === type);
export const buildTotalAmount = (txs: DomainTransaction[]) => txs.reduce((s, t) => s + t.amount, 0);
export const buildTopTransactions = (txs: DomainTransaction[], limit = 50) =>
  [...txs].sort((a, b) => b.amount - a.amount).slice(0, limit);
export const buildMonthlyFiltered = (data: MonthlyData[], type: TransactionType) =>
  data.filter((d) => (type === "income" ? d.income > 0 : d.expense > 0));
export const buildAverageMonthly = (data: MonthlyData[], type: TransactionType) =>
  data.length
    ? data.reduce((s, d) => s + (type === "income" ? d.income : d.expense), 0) / data.length
    : 0;

export const buildTransactionLabels = (type: TransactionType) => {
  const inc = type === "income";
  const w = inc ? "收入" : "支出";
  return {
    total: `总${w}`,
    monthly: `月均${w}`,
    count: `${w}笔数`,
    trend: `月度${w}趋势`,
    category: `${w}类别分布`,
    categoryDesc: "横向条形图，配合筛选器查看不同层级",
    account: inc ? "收款账户分布" : "支付账户分布",
    accountDesc: "Top 10 账户分布",
    detail: `${w}明细`,
    detailDesc: inc ? "各类别收入详情（点击展开/折叠）" : "各类别支出详情",
    top: `单次${w} Top 50`,
  };
};

export const buildSavingsRateChartData = (data: MonthlyData[]) => {
  const chartData = data.map((item) => {
    const hasData = hasMonthlyActivity(item);
    return {
      ...item,
      savingsRate: buildMonthlySavingsRate(item.income, item.expense, hasData),
      savings: hasData ? item.income - item.expense : null,
    };
  });
  const totalIncome = data.reduce((s, d) => s + d.income, 0);
  const totalExpense = data.reduce((s, d) => s + d.expense, 0);
  const totalSavings = totalIncome - totalExpense;
  const rated = chartData.filter(
    (d): d is (typeof chartData)[number] & { savingsRate: number } => d.savingsRate !== null,
  );
  const firstRated = rated[0] ?? null;
  return {
    chartData,
    totals: {
      totalIncome,
      totalExpense,
      totalSavings,
      annualSavingsRate: buildSavingsRate(totalIncome, totalExpense),
      bestMonth: firstRated
        ? rated.reduce((b, c) => (c.savingsRate > b.savingsRate ? c : b), firstRated)
        : null,
      worstMonth: firstRated
        ? rated.reduce((w, c) => (c.savingsRate < w.savingsRate ? c : w), firstRated)
        : null,
    },
  };
};

export const buildSavingsRateSummary = (
  totals: ReturnType<typeof buildSavingsRateChartData>["totals"],
  targetSavingsRate: number,
) => ({
  ...totals,
  savingsRateDiff: totals.annualSavingsRate - targetSavingsRate,
  savingsGap: totals.totalSavings - (totals.totalIncome * targetSavingsRate) / 100,
});

export const buildYearVsYearData = (yearA: MonthlyData[], yearB: MonthlyData[]) =>
  MONTH_NAMES.map((month) => {
    const a = yearA.find((m) => m.month === month);
    const b = yearB.find((m) => m.month === month);
    const hasA = a ? hasMonthlyActivity(a) : false;
    const hasB = b ? hasMonthlyActivity(b) : false;
    return {
      month,
      incomeA: hasA && a ? a.income : null,
      expenseA: hasA && a ? a.expense : null,
      savingsRateA: hasA && a ? buildMonthlySavingsRate(a.income, a.expense, true) : null,
      incomeB: hasB && b ? b.income : null,
      expenseB: hasB && b ? b.expense : null,
      savingsRateB: hasB && b ? buildMonthlySavingsRate(b.income, b.expense, true) : null,
    };
  });

export const buildMonthVsMonthData = (
  labelA: string,
  monthA: MonthlyData | undefined,
  labelB: string,
  monthB: MonthlyData | undefined,
) =>
  (
    [
      [labelA, monthA],
      [labelB, monthB],
    ] as const
  ).map(([label, m]) => {
    const has = m ? hasMonthlyActivity(m) : false;
    return {
      label,
      income: has && m ? m.income : null,
      expense: has && m ? m.expense : null,
      savingsRate: has && m ? buildMonthlySavingsRate(m.income, m.expense, true) : null,
    };
  });

export const buildIncomeBreakdown = (
  transactions: DomainTransaction[],
  activeIncomeCategories: string[],
) => {
  let totalIncome = 0;
  let activeIncome = 0;
  let passiveIncome = 0;
  const activeSet = new Set(activeIncomeCategories);
  const activeByCategory = new Map<string, number>();
  const passiveByCategory = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "income") continue;
    totalIncome += t.amount;
    const key = t.secondaryCategory ?? t.tertiaryCategory;
    const active =
      activeSet.has(t.tertiaryCategory) ||
      (t.secondaryCategory != null && activeSet.has(t.secondaryCategory));
    if (active) activeIncome += t.amount;
    else passiveIncome += t.amount;
    const bucket = active ? activeByCategory : passiveByCategory;
    bucket.set(key, (bucket.get(key) ?? 0) + t.amount);
  }
  return { totalIncome, activeIncome, passiveIncome, activeByCategory, passiveByCategory };
};

export const buildFreedomSummary = (totalExpense: number, passiveIncome: number) => ({
  totalExpense,
  isFree: passiveIncome >= totalExpense,
  freedomGap: totalExpense - passiveIncome,
  freedomRatio: totalExpense > 0 ? (passiveIncome / totalExpense) * 100 : 0,
  requiredExpenseReduction:
    totalExpense > 0 ? ((totalExpense - passiveIncome) / totalExpense) * 100 : 0,
  requiredPassiveIncrease:
    passiveIncome > 0 ? ((totalExpense - passiveIncome) / passiveIncome) * 100 : 0,
});

export const buildReduceExpenseScenario = (
  totalExpense: number,
  passiveIncome: number,
  reductionPct: number,
) => {
  const currentValue = totalExpense * (1 - reductionPct / 100);
  return {
    targetValue: passiveIncome,
    currentValue,
    gap: currentValue - passiveIncome,
    percentage: totalExpense > 0 ? (passiveIncome / currentValue) * 100 : 0,
    isAchieved: passiveIncome >= currentValue,
  };
};

export const buildIncreaseIncomeScenario = (
  totalExpense: number,
  passiveIncome: number,
  increasePct: number,
) => {
  const targetValue = passiveIncome * (1 + increasePct / 100);
  return {
    targetValue,
    currentValue: totalExpense,
    gap: totalExpense - targetValue,
    percentage: totalExpense > 0 ? (targetValue / totalExpense) * 100 : 0,
    isAchieved: targetValue >= totalExpense,
  };
};
