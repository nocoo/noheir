import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import { PiggyBank, Target, TrendingDown, TrendingUp, Wallet } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatCard } from "@/components/shared/stat-card";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import {
  buildSavingsRateChartData,
  buildSavingsRateSummary,
} from "@/domain/dashboard/savings-rate";
import type { MonthlyData } from "@/domain/types";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";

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
  const summary = buildSavingsRateSummary(totals, targetSavingsRate);
  const rateVariant =
    summary.annualSavingsRate >= targetSavingsRate + 5
      ? "income"
      : summary.annualSavingsRate >= targetSavingsRate
        ? "primary"
        : "expense";

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={PiggyBank}>储蓄率分析</PageTitle>}
        description="月度储蓄率趋势和累计储蓄"
      />

      <StatGrid columns={4}>
        <StatCard
          title="年度储蓄率"
          value={`${summary.annualSavingsRate.toFixed(1)}%`}
          subtitle={`目标 ${targetSavingsRate}% · ${summary.savingsRateDiff >= 0 ? "+" : ""}${summary.savingsRateDiff.toFixed(1)}%`}
          icon={Target}
          variant={rateVariant}
        />
        <StatCard
          title="累计储蓄"
          value={formatCurrencyFull(summary.totalSavings)}
          subtitle={`${summary.savingsGap >= 0 ? "超额" : "还差"} ${formatCurrencyFull(Math.abs(summary.savingsGap))}`}
          icon={Wallet}
          variant={summary.savingsGap >= 0 ? "primary" : "expense"}
        />
        <StatCard
          title="最佳月份"
          value={summary.bestMonth?.month ?? "—"}
          subtitle={`${summary.bestMonth?.savingsRate.toFixed(1) ?? "0.0"}%`}
          icon={TrendingUp}
          variant="income"
        />
        <StatCard
          title="待改善月份"
          value={summary.worstMonth?.month ?? "—"}
          subtitle={`${summary.worstMonth?.savingsRate.toFixed(1) ?? "0.0"}%`}
          icon={TrendingDown}
          variant="expense"
        />
      </StatGrid>

      <SectionCard title="月度储蓄率趋势" description="柱状图为储蓄额，折线为储蓄率">
        <div className="h-[350px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 12 }}
                className="text-basalt-muted-foreground"
              />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 12 }}
                className="text-basalt-muted-foreground"
                tickFormatter={(v: number) => `${v}%`}
                domain={[-50, 100]}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 12 }}
                className="text-basalt-muted-foreground"
                tickFormatter={formatCurrencyK}
              />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <ChartTooltip
                      className="text-basalt-sm tabular-nums"
                      style={{ maxWidth: "none" }}
                    >
                      <p className="mb-1 font-medium">{label}</p>
                      {payload.map((entry) => {
                        const key = String(entry.dataKey ?? "");
                        const val = Number(entry.value ?? 0);
                        if (key === "savingsRate")
                          return (
                            <p
                              key={key}
                              style={{
                                color: val >= 0 ? "var(--color-income)" : "var(--color-expense)",
                              }}
                            >
                              储蓄率: {val.toFixed(1)}%
                            </p>
                          );
                        if (key === "savings")
                          return (
                            <p key={key} className="text-basalt-muted-foreground">
                              储蓄额: {formatCurrencyFull(val)}
                            </p>
                          );
                        return null;
                      })}
                    </ChartTooltip>
                  ) : null
                }
              />
              <ReferenceLine
                yAxisId="left"
                y={0}
                stroke="hsl(var(--basalt-destructive))"
                strokeDasharray="3 3"
              />
              <ReferenceLine
                yAxisId="left"
                y={summary.annualSavingsRate}
                stroke="hsl(var(--chart-1))"
                strokeDasharray="5 5"
                label={{
                  value: `年度 ${summary.annualSavingsRate.toFixed(1)}%`,
                  fill: "hsl(var(--chart-1))",
                  fontSize: 11,
                }}
              />
              <ReferenceLine
                yAxisId="left"
                y={targetSavingsRate}
                stroke="hsl(var(--chart-3))"
                strokeDasharray="3 3"
                strokeWidth={2}
                label={{
                  value: `目标 ${targetSavingsRate}%`,
                  fill: "hsl(var(--chart-3))",
                  fontSize: 11,
                  position: "insideTopRight",
                }}
              />
              <Bar
                yAxisId="right"
                dataKey="savings"
                opacity={0.6}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.month}
                    fill={entry.savings >= 0 ? "var(--color-income)" : "var(--color-expense)"}
                  />
                ))}
              </Bar>
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="savingsRate"
                stroke="hsl(var(--chart-1))"
                strokeWidth={3}
                dot={{ fill: "hsl(var(--chart-1))", strokeWidth: 2, r: 4 }}
                activeDot={{ r: 6, fill: "hsl(var(--chart-1))" }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>
    </div>
  );
}
