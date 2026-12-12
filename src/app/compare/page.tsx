import { useLoaderData } from "react-router";
import type { MonthlyData } from "@/domain/types";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { summaryToMonthlyData } from "../loader-helpers";
import { YearComparisonClient } from "./year-comparison-client";

export interface CompareLoaderData {
  yearlyMonthlyData: Record<number, MonthlyData[]>;
  availableYears: number[];
  targetSavingsRate: number;
}

export async function compareLoader(): Promise<CompareLoaderData> {
  const [metadata, settingsResult] = await Promise.all([
    workerDbClient.getMetadata(),
    financeApi.getFinancialPreferences(),
  ]);
  const availableYears = [...metadata.years].sort((a, b) => a - b);
  const summaries = await Promise.all(
    availableYears.map(
      async (year) => [year, await workerDbClient.getYearlySummary(year, "CNY")] as const,
    ),
  );
  const yearlyMonthlyData = Object.fromEntries(
    summaries.map(([year, s]) => [year, summaryToMonthlyData(s.months)]),
  );
  return {
    yearlyMonthlyData,
    availableYears,
    targetSavingsRate: settingsResult.data.savingsRateTarget,
  };
}

export default function ComparePage() {
  return <YearComparisonClient {...useLoaderData<CompareLoaderData>()} />;
}
