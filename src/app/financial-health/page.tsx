import { useLoaderData } from "react-router";
import {
  buildFinancialHealthResult,
  buildSafeMonthlyData,
  buildSafeTotalIncome,
} from "@/domain/dashboard/financial-health";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";
import { FinancialHealthClient } from "./financial-health-client";

export interface FinancialHealthLoaderData {
  healthResult: ReturnType<typeof buildFinancialHealthResult>;
  monthlyData: ReturnType<typeof buildSafeMonthlyData>;
}

export async function financialHealthLoader({
  request,
}: {
  request: Request;
}): Promise<FinancialHealthLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const [summary, transactions, preferences] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    loadCnyTransactions(selectedYear),
    financeApi.getFinancialPreferences(),
  ]);
  const monthlyData = buildSafeMonthlyData(summaryToMonthlyData(summary.months));
  const healthResult = buildFinancialHealthResult(
    transactions,
    monthlyData,
    buildSafeTotalIncome(summary.totals.income / 100),
    preferences.data.fixedExpenseCategories,
  );
  return { healthResult, monthlyData };
}

export default function FinancialHealthPage() {
  return <FinancialHealthClient {...useLoaderData<FinancialHealthLoaderData>()} />;
}
