import { useLoaderData } from "react-router";
import { buildSavingsRate } from "@/domain/dashboard/overview";
import type { DomainTransaction, MonthlyData } from "@/domain/types";
import { financeApi } from "@/lib/finance-api";
import { toDomainTransaction } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear, summaryToMonthlyData } from "./loader-helpers";
import { OverviewClient } from "./overview-client";

export interface OverviewLoaderData {
  transactions: DomainTransaction[];
  monthlyData: MonthlyData[];
  totalIncome: number;
  totalExpense: number;
  balance: number;
  savingsRate: number;
  targetSavingsRate: number;
  selectedYear: number;
}

export async function overviewLoader({
  request,
}: {
  request: Request;
}): Promise<OverviewLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const [summary, recentResult, settingsResult] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    workerDbClient.searchTransactions({ year: selectedYear, limit: 10, currency: "CNY" }),
    financeApi.getFinancialPreferences(),
  ]);
  const totalIncome = summary.totals.income / 100;
  const totalExpense = summary.totals.expense / 100;
  return {
    transactions: recentResult.transactions
      .map((raw) => toDomainTransaction(raw as Record<string, unknown>))
      .filter((row) => row.currency === "CNY"),
    monthlyData: summaryToMonthlyData(summary.months),
    totalIncome,
    totalExpense,
    balance: totalIncome - totalExpense,
    savingsRate: buildSavingsRate(totalIncome, totalExpense),
    targetSavingsRate: settingsResult.data.savingsRateTarget,
    selectedYear,
  };
}

export default function OverviewPage() {
  const data = useLoaderData<OverviewLoaderData>();
  return <OverviewClient {...data} />;
}
