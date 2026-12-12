import { useLoaderData } from "react-router";
import {
  buildSavingsRateChartData,
  buildSavingsRateSummary,
} from "@/domain/dashboard/savings-rate";
import type { MonthlyData } from "@/domain/types";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";
import { SavingsRateClient } from "./savings-rate-client";

export interface SavingsLoaderData {
  monthlyData: MonthlyData[];
  targetSavingsRate: number;
}

export async function savingsLoader({ request }: { request: Request }): Promise<SavingsLoaderData> {
  const [{ selectedYear }, settingsResult] = await Promise.all([
    resolveSelectedYear(request),
    financeApi.getFinancialPreferences(),
  ]);
  const summary = await workerDbClient.getYearlySummary(selectedYear, "CNY");
  return {
    monthlyData: summaryToMonthlyData(summary.months),
    targetSavingsRate: settingsResult.data.savingsRateTarget,
  };
}

export default function SavingsPage() {
  const { monthlyData, targetSavingsRate } = useLoaderData<SavingsLoaderData>();
  const { chartData, totals } = buildSavingsRateChartData(monthlyData);
  return (
    <SavingsRateClient
      chartData={chartData}
      summary={buildSavingsRateSummary(totals, targetSavingsRate)}
      targetSavingsRate={targetSavingsRate}
    />
  );
}
