import { LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import { PiggyBank, Target, TrendingDown, TrendingUp, Wallet } from "@nocoo/basalt/icons";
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
import type { SavingsRateChartPoint, SavingsRateSummary } from "@/domain/dashboard/savings-rate";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";

interface SavingsRateClientProps {
  chartData: SavingsRateChartPoint[];
  summary: SavingsRateSummary;
  targetSavingsRate: number;
}

const INCOME_HEX = "var(--color-income)";
const EXPENSE_HEX = "var(--color-expense)";

export function SavingsRateClient({
  chartData,
  summary,
  targetSavingsRate,
}: SavingsRateClientProps) {
  const rateVariant =
    summary.annualSavingsRate >= targetSavingsRate + 5
      ? "income"
      : summary.annualSavingsRate >= targetSavingsRate
        ? "primary"
        : "expense";

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <PiggyBank className="text-basalt-primary size-6" />
            储蓄率分析
          </span>
        }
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

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-lg font-semibold leading-none tracking-tight">
            月度储蓄率趋势
          </h3>
          <p className="text-basalt-muted-foreground text-sm">柱状图为储蓄额，折线为储蓄率</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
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
                  tickFormatter={(value: number) => `${value}%`}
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
                    if (!active || !payload?.length) return null;
                    return (
                      <ChartTooltip
                        className="text-basalt-sm tabular-nums"
                        style={{ maxWidth: "none" }}
                      >
                        <p className="mb-1 font-medium">{label}</p>
                        {payload.map((entry) => {
                          const key = String(entry.dataKey ?? "");
                          const val = Number(entry.value ?? 0);
                          if (key === "savingsRate") {
                            return (
                              <p key={key} style={{ color: val >= 0 ? INCOME_HEX : EXPENSE_HEX }}>
                                储蓄率: {val.toFixed(1)}%
                              </p>
                            );
                          }
                          if (key === "savings") {
                            return (
                              <p key={key} className="text-basalt-muted-foreground">
                                储蓄额: {formatCurrencyFull(val)}
                              </p>
                            );
                          }
                          return null;
                        })}
                      </ChartTooltip>
                    );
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
                  {chartData.map((entry, index) => (
                    <Cell
                      // biome-ignore lint/suspicious/noArrayIndexKey: recharts Cell binds to data position
                      key={`cell-${index}`}
                      fill={entry.savings >= 0 ? INCOME_HEX : EXPENSE_HEX}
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
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
