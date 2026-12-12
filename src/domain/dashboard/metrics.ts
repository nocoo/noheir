import { MONTH_NAMES } from "@/lib/constants";
import { calculateFinancialHealth } from "@/lib/financial-health-algorithm";
import type { DomainTransaction, MonthlyData } from "../types";

// ── Overview & Financial Health ──

export const buildSavingsRate = (totalIncome: number, totalExpense: number) =>
  totalIncome > 0 ? ((totalIncome - totalExpense) / totalIncome) * 100 : 0;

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

// ── Transaction Analysis ──

export type TransactionType = "income" | "expense";
export interface TransactionAnalysisLabels {
  total: string;
  monthly: string;
  count: string;
  trend: string;
  category: string;
  categoryDesc: string;
  account: string;
  accountDesc: string;
  detail: string;
  detailDesc: string;
  top: string;
}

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

export const buildTransactionLabels = (type: TransactionType): TransactionAnalysisLabels => {
  const inc = type === "income";
  return {
    total: inc ? "总收入" : "总支出",
    monthly: inc ? "月均收入" : "月均支出",
    count: inc ? "收入笔数" : "支出笔数",
    trend: inc ? "月度收入趋势" : "月度支出趋势",
    category: inc ? "收入类别分布" : "支出类别分布",
    categoryDesc: "横向条形图，配合筛选器查看不同层级",
    account: inc ? "收款账户分布" : "支付账户分布",
    accountDesc: "Top 10 账户分布",
    detail: inc ? "收入明细" : "支出明细",
    detailDesc: inc ? "各类别收入详情（点击展开/折叠）" : "各类别支出详情",
    top: inc ? "单次收入 Top 50" : "单次支出 Top 50",
  };
};

// ── Savings Rate ──

export interface SavingsRateChartPoint extends MonthlyData {
  savingsRate: number;
  savings: number;
}
export interface SavingsRateSummary {
  totalIncome: number;
  totalExpense: number;
  totalSavings: number;
  annualSavingsRate: number;
  savingsRateDiff: number;
  savingsGap: number;
  bestMonth: SavingsRateChartPoint | null;
  worstMonth: SavingsRateChartPoint | null;
}

export const buildSavingsRateChartData = (data: MonthlyData[]) => {
  const chartData: SavingsRateChartPoint[] = data.map((item) => ({
    ...item,
    savingsRate: buildSavingsRate(item.income, item.expense),
    savings: item.income - item.expense,
  }));
  const totalIncome = chartData.reduce((s, d) => s + d.income, 0);
  const totalExpense = chartData.reduce((s, d) => s + d.expense, 0);
  const totalSavings = totalIncome - totalExpense;
  const first = chartData[0] ?? null;
  return {
    chartData,
    totals: {
      totalIncome,
      totalExpense,
      totalSavings,
      annualSavingsRate: buildSavingsRate(totalIncome, totalExpense),
      bestMonth: first
        ? chartData.reduce((b, c) => (c.savingsRate > b.savingsRate ? c : b), first)
        : null,
      worstMonth: first
        ? chartData.reduce(
            (w, c) => (c.income > 0 && c.savingsRate < w.savingsRate ? c : w),
            chartData.find((d) => d.income > 0) ?? first,
          )
        : null,
    },
  };
};

export const buildSavingsRateSummary = (
  totals: ReturnType<typeof buildSavingsRateChartData>["totals"],
  targetSavingsRate: number,
): SavingsRateSummary => ({
  ...totals,
  savingsRateDiff: totals.annualSavingsRate - targetSavingsRate,
  savingsGap: totals.totalSavings - (totals.totalIncome * targetSavingsRate) / 100,
});

// ── Year / Month Comparison ──

export interface YearMonthComparisonPoint {
  month: string;
  incomeA: number;
  expenseA: number;
  savingsRateA: number;
  incomeB: number;
  expenseB: number;
  savingsRateB: number;
}
export interface MonthComparisonPoint {
  label: string;
  income: number;
  expense: number;
  savingsRate: number;
}

export const buildYearVsYearData = (
  yearA: MonthlyData[],
  yearB: MonthlyData[],
): YearMonthComparisonPoint[] =>
  MONTH_NAMES.map((month) => {
    const a = yearA.find((m) => m.month === month) ?? { income: 0, expense: 0 };
    const b = yearB.find((m) => m.month === month) ?? { income: 0, expense: 0 };
    return {
      month,
      incomeA: a.income,
      expenseA: a.expense,
      savingsRateA: buildSavingsRate(a.income, a.expense),
      incomeB: b.income,
      expenseB: b.expense,
      savingsRateB: buildSavingsRate(b.income, b.expense),
    };
  });

export const buildMonthVsMonthData = (
  labelA: string,
  monthA: MonthlyData | undefined,
  labelB: string,
  monthB: MonthlyData | undefined,
): MonthComparisonPoint[] =>
  (
    [
      [labelA, monthA],
      [labelB, monthB],
    ] as const
  ).map(([label, m]) => {
    const { income, expense } = m ?? { income: 0, expense: 0 };
    return { label, income, expense, savingsRate: buildSavingsRate(income, expense) };
  });

// ── Financial Freedom ──

export interface IncomeBreakdownResult {
  totalIncome: number;
  activeIncome: number;
  passiveIncome: number;
  activeByCategory: Map<string, number>;
  passiveByCategory: Map<string, number>;
}
export interface ScenarioResult {
  targetValue: number;
  currentValue: number;
  gap: number;
  percentage: number;
  isAchieved: boolean;
}
export interface FinancialFreedomSummary {
  totalExpense: number;
  isFree: boolean;
  freedomGap: number;
  freedomRatio: number;
  requiredExpenseReduction: number;
  requiredPassiveIncrease: number;
}

export const buildIncomeBreakdown = (
  transactions: DomainTransaction[],
  activeIncomeCategories: string[],
): IncomeBreakdownResult => {
  let totalIncome = 0;
  let activeIncome = 0;
  let passiveIncome = 0;
  const activeByCategory = new Map<string, number>();
  const passiveByCategory = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "income") continue;
    totalIncome += t.amount;
    const key = t.secondaryCategory ?? t.tertiaryCategory;
    if (activeIncomeCategories.includes(t.tertiaryCategory)) {
      activeIncome += t.amount;
      activeByCategory.set(key, (activeByCategory.get(key) ?? 0) + t.amount);
    } else {
      passiveIncome += t.amount;
      passiveByCategory.set(key, (passiveByCategory.get(key) ?? 0) + t.amount);
    }
  }
  return { totalIncome, activeIncome, passiveIncome, activeByCategory, passiveByCategory };
};

export const buildFreedomSummary = (
  totalExpense: number,
  passiveIncome: number,
): FinancialFreedomSummary => ({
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
): ScenarioResult => {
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
): ScenarioResult => {
  const targetValue = passiveIncome * (1 + increasePct / 100);
  return {
    targetValue,
    currentValue: totalExpense,
    gap: totalExpense - targetValue,
    percentage: totalExpense > 0 ? (targetValue / totalExpense) * 100 : 0,
    isAchieved: targetValue >= totalExpense,
  };
};
