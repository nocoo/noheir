import { useLoaderData } from "react-router";
import { buildFreedomSummary, buildIncomeBreakdown } from "@/domain/dashboard/financial-freedom";
import type { DomainTransaction } from "@/domain/types";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear } from "../loader-helpers";
import { FinancialFreedomClient } from "./financial-freedom-client";

export interface FreedomLoaderData {
  transactions: DomainTransaction[];
  totalExpenseFromSummary: number;
  activeIncomeCategories: string[];
}

export async function freedomLoader({ request }: { request: Request }): Promise<FreedomLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const [summary, transactions, preferences] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    loadCnyTransactions(selectedYear),
    financeApi.getFinancialPreferences(),
  ]);
  return {
    transactions,
    totalExpenseFromSummary: summary.totals.expense / 100,
    activeIncomeCategories: preferences.data.activeIncomeCategories,
  };
}

export default function FreedomPage() {
  const { transactions, totalExpenseFromSummary, activeIncomeCategories } =
    useLoaderData<FreedomLoaderData>();
  const breakdown = buildIncomeBreakdown(transactions, activeIncomeCategories);
  return (
    <FinancialFreedomClient
      totalIncome={breakdown.totalIncome}
      activeIncome={breakdown.activeIncome}
      passiveIncome={breakdown.passiveIncome}
      totalExpense={totalExpenseFromSummary}
      summary={buildFreedomSummary(totalExpenseFromSummary, breakdown.passiveIncome)}
      activeByCategoryList={Array.from(breakdown.activeByCategory, ([name, amount]) => ({
        name,
        amount,
      }))}
      passiveByCategoryList={Array.from(breakdown.passiveByCategory, ([name, amount]) => ({
        name,
        amount,
      }))}
    />
  );
}
