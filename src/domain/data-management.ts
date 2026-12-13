import { getLocalDateString } from "@/lib/local-date";
import type { DomainTransaction, DomainTransfer } from "./types";

export const formatCurrency = (cents: number): string =>
  new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(cents / 100);

export function buildYearlyStats(
  transactions: DomainTransaction[],
  transfers: DomainTransfer[],
  year: number,
) {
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
    accounts: [...accounts].sort(),
    categories: [...categories].sort(),
    dateRange: minDate && maxDate ? { start: minDate, end: maxDate } : null,
    monthsCovered: [...months].sort((a, b) => a - b),
  };
}

export function buildDataHealthMetrics(transactions: DomainTransaction[]) {
  const total = transactions.length;
  if (total === 0)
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
      unmappedTertiaryCategories: [] as string[],
      dateRange: null as { start: string; end: string } | null,
      accounts: [] as string[],
      primaryCategories: [] as string[],
    };

  const today = getLocalDateString();
  let missingDates = 0,
    futureDates = 0,
    zeroAmounts = 0,
    negativeAmounts = 0,
    missingSecondaryMappings = 0;
  let validDates = 0,
    validCategories = 0,
    validAmounts = 0,
    validAccounts = 0;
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
    unmappedTertiaryCategories: [...unmapped].sort(),
    dateRange: minDate && maxDate ? { start: minDate, end: maxDate } : null,
    accounts: [...accounts].sort(),
    primaryCategories: [...primaryCategories].sort(),
  };
}

export function buildDataSummary(transactions: DomainTransaction[], transfers: DomainTransfer[]) {
  const years = [
    ...new Set([...transactions.map((t) => t.year), ...transfers.map((t) => t.year)]),
  ].sort((a, b) => b - a);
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
    totalAccounts: [...new Set(yearlyStats.flatMap((r) => r.accounts))].sort(),
    totalCategories: [...new Set(yearlyStats.flatMap((r) => r.categories))].sort(),
  };
}

export interface HealthScoreInput {
  totalRecords: number;
  dateCompleteness: number;
  categoryCompleteness: number;
  amountCompleteness: number;
  accountCompleteness: number;
  missingDates: number;
  futureDates: number;
  zeroAmounts: number;
  negativeAmounts: number;
}

export function getHealthScore(m: HealthScoreInput): number {
  if (m.totalRecords === 0) return 100;
  const completeness =
    (m.dateCompleteness + m.categoryCompleteness + m.amountCompleteness + m.accountCompleteness) /
    4;
  const issues = m.missingDates + m.futureDates + m.zeroAmounts + m.negativeAmounts;
  return completeness * 0.6 + ((m.totalRecords - issues) / m.totalRecords) * 40;
}

export const getHealthLabel = (score: number) =>
  score >= 90 ? "优秀" : score >= 70 ? "良好" : score >= 50 ? "一般" : "较差";
export const getHealthColorClass = (score: number) =>
  score >= 90
    ? "text-basalt-success"
    : score >= 70
      ? "text-basalt-warning"
      : "text-basalt-destructive";
