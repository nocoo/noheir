import type { DomainTransaction, DomainTransfer } from "./types";

export const formatCurrency = (cents: number): string =>
  new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(cents / 100);

export interface YearlyStats {
  year: number;
  transactionCount: number;
  transferCount: number;
  incomeCount: number;
  expenseCount: number;
  totalIncome: number;
  totalExpense: number;
  netAmount: number;
  accountCount: number;
  categoryCount: number;
  accounts: string[];
  categories: string[];
  dateRange: { start: string; end: string } | null;
  monthsCovered: number[];
}

export interface DataHealthMetrics {
  totalRecords: number;
  dateCompleteness: number;
  categoryCompleteness: number;
  amountCompleteness: number;
  accountCompleteness: number;
  missingDates: number;
  futureDates: number;
  zeroAmounts: number;
  negativeAmounts: number;
  missingSecondaryMappings: number;
  unmappedTertiaryCategories: string[];
  dateRange: { start: string; end: string } | null;
  accounts: string[];
  primaryCategories: string[];
}

export interface DataSummary {
  totalTransactions: number;
  totalTransfers: number;
  years: number[];
  yearlyStats: YearlyStats[];
  totalIncome: number;
  totalExpense: number;
  totalNetAmount: number;
  totalAccounts: string[];
  totalCategories: string[];
}

export function buildYearlyStats(
  transactions: DomainTransaction[],
  transfers: DomainTransfer[],
  year: number,
): YearlyStats {
  const yearTxs = transactions.filter((t) => t.year === year);
  const yearTransfers = transfers.filter((t) => t.year === year);
  const income = yearTxs.filter((t) => t.type === "income");
  const expense = yearTxs.filter((t) => t.type === "expense");
  const sumCny = (rows: DomainTransaction[]) =>
    Math.round(rows.filter((r) => r.currency === "CNY").reduce((s, r) => s + r.amount, 0) * 100);

  const accounts = new Set<string>(yearTransfers.map((tr) => tr.account));
  const categories = new Set<string>();
  const months = new Set<number>();
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const tx of yearTxs) {
    accounts.add(tx.account);
    categories.add(tx.primaryCategory);
    months.add(tx.month);
    if (!minDate || tx.date < minDate) minDate = tx.date;
    if (!maxDate || tx.date > maxDate) maxDate = tx.date;
  }

  const totalIncome = sumCny(income);
  const totalExpense = sumCny(expense);
  return {
    year,
    transactionCount: yearTxs.length,
    transferCount: yearTransfers.length,
    incomeCount: income.length,
    expenseCount: expense.length,
    totalIncome,
    totalExpense,
    netAmount: totalIncome - totalExpense,
    accountCount: accounts.size,
    categoryCount: categories.size,
    accounts: Array.from(accounts).sort(),
    categories: Array.from(categories).sort(),
    dateRange: minDate && maxDate ? { start: minDate, end: maxDate } : null,
    monthsCovered: Array.from(months).sort((a, b) => a - b),
  };
}

export function buildDataHealthMetrics(transactions: DomainTransaction[]): DataHealthMetrics {
  const total = transactions.length;
  if (total === 0) {
    return {
      totalRecords: 0,
      dateCompleteness: 100,
      categoryCompleteness: 100,
      amountCompleteness: 100,
      accountCompleteness: 100,
      missingDates: 0,
      futureDates: 0,
      zeroAmounts: 0,
      negativeAmounts: 0,
      missingSecondaryMappings: 0,
      unmappedTertiaryCategories: [],
      dateRange: null,
      accounts: [],
      primaryCategories: [],
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  let missingDates = 0;
  let futureDates = 0;
  let zeroAmounts = 0;
  let negativeAmounts = 0;
  let missingSecondaryMappings = 0;
  let validDates = 0;
  let validCategories = 0;
  let validAmounts = 0;
  let validAccounts = 0;
  const unmapped = new Set<string>();
  const accounts = new Set<string>();
  const primaryCategories = new Set<string>();
  let minDate: string | null = null;
  let maxDate: string | null = null;

  for (const tx of transactions) {
    if (!tx.date?.trim()) missingDates++;
    else {
      validDates++;
      if (tx.date > today) futureDates++;
      if (!minDate || tx.date < minDate) minDate = tx.date;
      if (!maxDate || tx.date > maxDate) maxDate = tx.date;
    }
    if (tx.primaryCategory?.trim()) {
      validCategories++;
      primaryCategories.add(tx.primaryCategory);
    }
    if (tx.tertiaryCategory && (!tx.secondaryCategory || tx.secondaryCategory === "其他")) {
      missingSecondaryMappings++;
      unmapped.add(tx.tertiaryCategory);
    }
    if (tx.amount === 0) zeroAmounts++;
    else if (tx.amount < 0) negativeAmounts++;
    else validAmounts++;
    if (tx.account?.trim()) {
      validAccounts++;
      accounts.add(tx.account);
    }
  }

  return {
    totalRecords: total,
    dateCompleteness: (validDates / total) * 100,
    categoryCompleteness: (validCategories / total) * 100,
    amountCompleteness: (validAmounts / total) * 100,
    accountCompleteness: (validAccounts / total) * 100,
    missingDates,
    futureDates,
    zeroAmounts,
    negativeAmounts,
    missingSecondaryMappings,
    unmappedTertiaryCategories: Array.from(unmapped).sort(),
    dateRange: minDate && maxDate ? { start: minDate, end: maxDate } : null,
    accounts: Array.from(accounts).sort(),
    primaryCategories: Array.from(primaryCategories).sort(),
  };
}

export function buildDataSummary(
  transactions: DomainTransaction[],
  transfers: DomainTransfer[],
): DataSummary {
  const years = Array.from(
    new Set([...transactions.map((t) => t.year), ...transfers.map((t) => t.year)]),
  ).sort((a, b) => b - a);
  const yearlyStats = years.map((y) => buildYearlyStats(transactions, transfers, y));
  const totalIncome = yearlyStats.reduce((s, r) => s + r.totalIncome, 0);
  const totalExpense = yearlyStats.reduce((s, r) => s + r.totalExpense, 0);
  return {
    totalTransactions: transactions.length,
    totalTransfers: transfers.length,
    years,
    yearlyStats,
    totalIncome,
    totalExpense,
    totalNetAmount: totalIncome - totalExpense,
    totalAccounts: Array.from(new Set(yearlyStats.flatMap((r) => r.accounts))).sort(),
    totalCategories: Array.from(new Set(yearlyStats.flatMap((r) => r.categories))).sort(),
  };
}

export function getHealthScore(m: DataHealthMetrics): number {
  if (m.totalRecords === 0) return 100;
  const completeness =
    (m.dateCompleteness + m.categoryCompleteness + m.amountCompleteness + m.accountCompleteness) /
    4;
  const issues = m.missingDates + m.futureDates + m.zeroAmounts + m.negativeAmounts;
  return completeness * 0.6 + ((m.totalRecords - issues) / m.totalRecords) * 40;
}

export function getHealthLabel(score: number): string {
  return score >= 90 ? "优秀" : score >= 70 ? "良好" : score >= 50 ? "一般" : "较差";
}

export function getHealthColorClass(score: number): string {
  return score >= 90
    ? "text-basalt-success"
    : score >= 70
      ? "text-basalt-warning"
      : "text-basalt-destructive";
}
