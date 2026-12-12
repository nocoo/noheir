import { LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { List, Percent, PiggyBank, TrendingDown, TrendingUp } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import { Bar, Line, ReferenceLine } from "recharts";
import { StatRow } from "@/components/shared/stat-card";
import { SavingsComposedChart, TopTransactionsTable } from "@/components/shared/transaction-charts";
import { SectionCard } from "@/components/shared/ui-primitives";
import { buildSavingsRate } from "@/domain/dashboard/metrics";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { chart } from "@/lib/palette";
import { toDomainTransaction } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear, summaryToMonthlyData } from "./loader-helpers";

export async function overviewLoader({ request }: { request: Request }) {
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
  } = useLoaderData<typeof overviewLoader>();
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

      <StatRow
        items={[
          {
            title: "总收入",
            value: formatCurrencyFull(totalIncome),
            icon: TrendingUp,
            variant: "income",
          },
          {
            title: "总支出",
            value: formatCurrencyFull(totalExpense),
            icon: TrendingDown,
            variant: "expense",
          },
          {
            title: "结余",
            value: formatCurrencyFull(balance),
            icon: PiggyBank,
            variant: balance >= 0 ? "income" : "expense",
          },
          {
            title: "储蓄率",
            value: `${savingsRate.toFixed(1)}%`,
            icon: Percent,
            variant: savingsRate >= 30 ? "income" : savingsRate >= 10 ? "warning" : "expense",
          },
        ]}
      />

      <SectionCard
        title={
          <>
            <TrendingUp className="size-4 text-basalt-primary" />
            收支趋势对比
          </>
        }
        className="col-span-full"
      >
        <SavingsComposedChart
          data={displayData}
          xKey="month"
          height="h-[400px]"
          targetSavingsRate={targetSavingsRate}
        >
          {(
            [
              [
                avgIncome,
                "var(--color-income)",
                `平均收入 ${formatCurrencyK(avgIncome)}`,
                "insideTopLeft",
              ],
              [
                avgExpense,
                "var(--color-expense)",
                `平均支出 ${formatCurrencyK(avgExpense)}`,
                "insideBottomLeft",
              ],
            ] as const
          ).map(([y, stroke, value, position]) => (
            <ReferenceLine
              key={position}
              yAxisId="left"
              y={y}
              stroke={stroke}
              strokeDasharray="5 5"
              strokeWidth={1.5}
              label={{ value, fill: stroke, fontSize: 11, position }}
            />
          ))}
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
        </SavingsComposedChart>
      </SectionCard>

      {recent.length === 0 ? (
        <LayerCard>
          <LayerCard.Body className="py-10">
            <Empty title="暂无交易记录" description="请先导入账单数据以查看交易明细" />
          </LayerCard.Body>
        </LayerCard>
      ) : (
        <TopTransactionsTable
          title="最近交易记录"
          icon={List}
          showRank={false}
          signed
          transactions={recent.map((t) => ({
            id: t.id,
            date: t.date,
            primaryCategory: t.primaryCategory,
            secondaryCategory: t.secondaryCategory,
            tertiaryCategory: t.tertiaryCategory,
            account: t.account,
            description: t.note,
            amount: t.amount,
            type: t.type,
          }))}
        />
      )}
    </div>
  );
}
