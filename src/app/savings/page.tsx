import { LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { PiggyBank, Target, TrendingDown, TrendingUp, Wallet } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartBox,
  ChartTip,
  PageTitle,
  SectionCard,
  StatRow,
} from "@/components/shared/ui-primitives";
import {
  buildActiveMonthlyData,
  buildSavingsRateChartData,
  buildSavingsRateSummary,
} from "@/domain/dashboard/metrics";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { FINANCE_SERIES } from "@/lib/palette";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";

export async function savingsLoader({ request }: { request: Request }) {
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
  const { monthlyData, targetSavingsRate } = useLoaderData<typeof savingsLoader>();
  const activeMonths = buildActiveMonthlyData(monthlyData);
  const { chartData, totals } = buildSavingsRateChartData(monthlyData);
  const summary = buildSavingsRateSummary(totals, targetSavingsRate);
  const rateVariant =
    summary.annualSavingsRate >= targetSavingsRate + 5
      ? "income"
      : summary.annualSavingsRate >= targetSavingsRate
        ? "primary"
        : "expense";

  if (activeMonths.length === 0) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader
          title={<PageTitle icon={PiggyBank}>储蓄率分析</PageTitle>}
          description="月度储蓄率趋势和累计储蓄"
        />
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty title="暂无储蓄率数据" description="导入该年份的收支记录后即可查看储蓄率趋势" />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={PiggyBank}>储蓄率分析</PageTitle>}
        description="月度储蓄率趋势和累计储蓄"
      />

      <StatRow
        items={[
          {
            title: "年度储蓄率",
            value: `${summary.annualSavingsRate.toFixed(1)}%`,
            subtitle: `目标 ${targetSavingsRate}% · ${summary.savingsRateDiff >= 0 ? "+" : ""}${summary.savingsRateDiff.toFixed(1)}%`,
            icon: Target,
            variant: rateVariant,
          },
          {
            title: "累计储蓄",
            value: formatCurrencyFull(summary.totalSavings),
            subtitle: `${summary.savingsGap >= 0 ? "超额" : "还差"} ${formatCurrencyFull(Math.abs(summary.savingsGap))}`,
            icon: Wallet,
            variant: summary.savingsGap >= 0 ? "primary" : "expense",
          },
          {
            title: "最佳月份",
            value: summary.bestMonth?.month ?? "—",
            subtitle: `${summary.bestMonth?.savingsRate.toFixed(1) ?? "0.0"}%`,
            icon: TrendingUp,
            variant: "income",
          },
          {
            title: "待改善月份",
            value: summary.worstMonth?.month ?? "—",
            subtitle: `${summary.worstMonth?.savingsRate.toFixed(1) ?? "0.0"}%`,
            icon: TrendingDown,
            variant: "expense",
          },
        ]}
      />

      <SectionCard title="月度储蓄率趋势" description="柱状图为储蓄额，折线为储蓄率">
        <ChartBox>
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
              content={({ active, payload, label }) => {
                const items = active ? (payload ?? []).filter((entry) => entry.value != null) : [];
                return items.length ? (
                  <ChartTip>
                    <p className="mb-1 font-medium">{label}</p>
                    {items.map((entry) => {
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
                  </ChartTip>
                ) : null;
              }}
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
              stroke={FINANCE_SERIES.savingsRate}
              strokeDasharray="5 5"
              label={{
                value: `年度 ${summary.annualSavingsRate.toFixed(1)}%`,
                fill: FINANCE_SERIES.savingsRate,
                fontSize: 11,
              }}
            />
            <ReferenceLine
              yAxisId="left"
              y={targetSavingsRate}
              stroke={FINANCE_SERIES.target}
              strokeDasharray="3 3"
              strokeWidth={2}
              label={{
                value: `目标 ${targetSavingsRate}%`,
                fill: FINANCE_SERIES.target,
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
                  fill={(entry.savings ?? 0) >= 0 ? "var(--color-income)" : "var(--color-expense)"}
                />
              ))}
            </Bar>
            <Line
              yAxisId="left"
              type="monotone"
              dataKey="savingsRate"
              stroke={FINANCE_SERIES.savingsRate}
              strokeWidth={3}
              dot={{ fill: FINANCE_SERIES.savingsRate, strokeWidth: 2, r: 4 }}
              activeDot={{ r: 6, fill: FINANCE_SERIES.savingsRate }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ChartBox>
      </SectionCard>
    </div>
  );
}
