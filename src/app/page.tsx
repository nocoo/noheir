import { LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { List, Percent, PiggyBank, TrendingDown, TrendingUp } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { LabelBadge } from "@/components/shared/colored-badge";
import { StatCard } from "@/components/shared/stat-card";
import { SectionCard } from "@/components/shared/ui-primitives";
import { buildSavingsRate } from "@/domain/dashboard/metrics";
import type { DomainTransaction, MonthlyData } from "@/domain/types";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { chart } from "@/lib/palette";
import { toDomainTransaction } from "@/lib/transaction-mappers";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear, summaryToMonthlyData } from "./loader-helpers";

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
  const {
    transactions,
    monthlyData,
    totalIncome,
    totalExpense,
    balance,
    savingsRate,
    targetSavingsRate,
  } = useLoaderData<OverviewLoaderData>();
  const recent = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  const avgIncome = monthlyData.reduce((s, d) => s + d.income, 0) / (monthlyData.length || 1);
  const avgExpense = monthlyData.reduce((s, d) => s + d.expense, 0) / (monthlyData.length || 1);
  const displayData = monthlyData.map((d) => ({
    ...d,
    savingsRate: d.income > 0 ? ((d.income - d.expense) / d.income) * 100 : 0,
  }));

  return (
    <div className="space-y-basalt-layout">
      <PageHeader title="财务概览" description="查看您的财务状况和趋势" />

      <StatGrid columns={4}>
        <StatCard
          title="总收入"
          value={formatCurrencyFull(totalIncome)}
          icon={TrendingUp}
          variant="income"
        />
        <StatCard
          title="总支出"
          value={formatCurrencyFull(totalExpense)}
          icon={TrendingDown}
          variant="expense"
        />
        <StatCard
          title="结余"
          value={formatCurrencyFull(balance)}
          icon={PiggyBank}
          variant={balance >= 0 ? "income" : "expense"}
        />
        <StatCard
          title="储蓄率"
          value={`${savingsRate.toFixed(1)}%`}
          icon={Percent}
          variant={savingsRate >= 30 ? "income" : savingsRate >= 10 ? "warning" : "expense"}
        />
      </StatGrid>

      <SectionCard
        title={
          <>
            <TrendingUp className="size-4 text-basalt-primary" />
            收支趋势对比
          </>
        }
        className="col-span-full"
      >
        <div className="h-[400px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={displayData}>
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
                tickFormatter={formatCurrencyK}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                width={50}
                tick={{ fontSize: 12 }}
                className="text-basalt-muted-foreground"
                tickFormatter={(v: number) => `${v}%`}
                domain={[-50, 100]}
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
                        return key === "savingsRate" ? (
                          <p key={key} style={{ color: chart.purple }}>
                            储蓄率: {val.toFixed(1)}%
                          </p>
                        ) : (
                          <p key={key} className="text-basalt-muted-foreground">
                            {entry.name}: {formatCurrencyFull(val)}
                          </p>
                        );
                      })}
                      <p
                        className="mt-1 border-t border-basalt-border/50 pt-1"
                        style={{ color: chart.amber }}
                      >
                        目标储蓄率: {targetSavingsRate}%
                      </p>
                    </ChartTooltip>
                  ) : null
                }
              />
              <Legend
                formatter={(v: string) =>
                  ({ income: "收入", expense: "支出", savingsRate: "储蓄率" })[v] ?? v
                }
              />
              <ReferenceLine
                yAxisId="left"
                y={avgIncome}
                stroke="var(--color-income)"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: `平均收入 ${formatCurrencyK(avgIncome)}`,
                  fill: "var(--color-income)",
                  fontSize: 11,
                  position: "insideTopLeft",
                }}
              />
              <ReferenceLine
                yAxisId="left"
                y={avgExpense}
                stroke="var(--color-expense)"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: `平均支出 ${formatCurrencyK(avgExpense)}`,
                  fill: "var(--color-expense)",
                  fontSize: 11,
                  position: "insideBottomLeft",
                }}
              />
              <ReferenceLine
                yAxisId="right"
                y={targetSavingsRate}
                stroke={chart.amber}
                strokeDasharray="5 5"
                strokeWidth={2}
                label={{
                  value: `目标 ${targetSavingsRate}%`,
                  fill: chart.amber,
                  fontSize: 11,
                  position: "insideTopRight",
                }}
              />
              <Bar
                yAxisId="left"
                dataKey="income"
                name="收入"
                fill="var(--color-income)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                yAxisId="left"
                dataKey="expense"
                name="支出"
                fill="var(--color-expense)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="savingsRate"
                name="储蓄率"
                stroke={chart.purple}
                strokeWidth={2.5}
                dot={{ fill: chart.purple, r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5, stroke: chart.purple, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      {recent.length === 0 ? (
        <LayerCard>
          <LayerCard.Body className="py-10">
            <Empty title="暂无交易记录" description="请先导入账单数据以查看交易明细" />
          </LayerCard.Body>
        </LayerCard>
      ) : (
        <SectionCard
          title={
            <>
              <List className="size-4 text-basalt-primary" />
              最近交易记录
            </>
          }
        >
          <div className="relative w-full overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>日期</TableHead>
                  <TableHead>一级分类</TableHead>
                  <TableHead>二级分类</TableHead>
                  <TableHead>三级分类</TableHead>
                  <TableHead className="hidden xl:table-cell">账户</TableHead>
                  <TableHead>备注</TableHead>
                  <TableHead className="text-right">金额</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((t) => {
                  const isIncome = t.type === "income";
                  return (
                    <TableRow key={t.id}>
                      <TableCell className="text-basalt-sm tabular-nums">{t.date}</TableCell>
                      <TableCell>
                        <LabelBadge label={t.primaryCategory} />
                      </TableCell>
                      <TableCell>
                        {t.secondaryCategory && <LabelBadge label={t.secondaryCategory} />}
                      </TableCell>
                      <TableCell>
                        <LabelBadge label={t.tertiaryCategory} />
                      </TableCell>
                      <TableCell className="hidden text-basalt-muted-foreground xl:table-cell">
                        {t.account}
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate text-basalt-sm text-basalt-muted-foreground">
                        {t.note ?? "-"}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-semibold tabular-nums",
                          isIncome ? "text-income" : "text-expense",
                        )}
                      >
                        {isIncome ? "+" : "-"}
                        {formatCurrencyFull(t.amount)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
