import { useLoaderData } from "react-router";
import {
  buildMonthlyAvailability,
  buildSeries,
  buildSummaryStats,
  buildUpcomingUnits,
} from "@/domain/assets/liquidity-ladder";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { LiquidityClient } from "./liquidity-client";

export interface LiquidityLoaderData {
  chartData: Array<Record<string, string | number>>;
  strategies: string[];
  total12m: number;
  avgMonth: number;
  peakMonth: string;
  peakAmount: number;
  upcomingUnits: ReturnType<typeof buildUpcomingUnits>;
}

export async function liquidityLoader(): Promise<LiquidityLoaderData> {
  const result = await workerDbClient.listUnits({ with_products: true });
  const units = result.units.map((r) => toUnitDisplayInfo(r as Record<string, unknown>));
  const monthlyData = buildMonthlyAvailability(units.filter((u) => u.currency === "CNY"));
  const series = buildSeries(monthlyData);
  const summaryStats = buildSummaryStats(monthlyData);

  const chartData = monthlyData.months.map((month, i) => {
    const label =
      monthlyData.monthlyAvailability.find((m) => m.month === month)?.monthLabel ?? month;
    const row: Record<string, string | number> = { month: label };
    for (const s of series) row[s.name] = s.data[i] ?? 0;
    return row;
  });

  return {
    chartData,
    strategies: monthlyData.strategies,
    total12m: summaryStats.total,
    avgMonth: summaryStats.avgMonth,
    peakMonth: summaryStats.peakMonth.month,
    peakAmount: summaryStats.peakMonth.amount,
    upcomingUnits: buildUpcomingUnits(units),
  };
}

export default function LiquidityPage() {
  return <LiquidityClient {...useLoaderData<LiquidityLoaderData>()} />;
}
