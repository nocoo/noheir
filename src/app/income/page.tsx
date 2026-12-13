import { LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Calendar, TrendingDown, TrendingUp, Wallet } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import {
  AccountDistributionChart,
  CategoryDetailList,
  CategoryDistributionChart,
  MonthlyTrendChart,
  TopTransactionsTable,
} from "@/components/shared/transaction-charts";
import { StatRow } from "@/components/shared/ui-primitives";
import {
  buildActiveMonthlyData,
  buildAverageMonthly,
  buildFilteredTransactions,
  buildTopTransactions,
  buildTotalAmount,
  buildTransactionLabels,
  hasMonthlyActivity,
} from "@/domain/dashboard/metrics";
import type { DomainTransaction } from "@/domain/types";
import { buildAccountData, buildCategoryData } from "@/lib/category-builders";
import { formatCurrencyFull } from "@/lib/chart-config";
import { CHART_COLORS } from "@/lib/palette";
import { buildMonthlyData } from "@/lib/transaction-mappers";
import { loadCnyTransactions, resolveSelectedYear } from "../loader-helpers";

export async function incomeLoader({ request }: { request: Request }) {
  const { selectedYear } = await resolveSelectedYear(request);
  return { transactions: await loadCnyTransactions(selectedYear), selectedYear };
}

export function TransactionAnalysisView({
  type,
  transactions,
}: {
  type: "income" | "expense";
  transactions: DomainTransaction[];
}) {
  const isIncome = type === "income";
  const colorHex = isIncome ? "var(--color-income)" : "var(--color-expense)";
  const colorClass = isIncome ? "text-income" : "text-expense";
  const variant = isIncome ? "income" : "expense";
  const icon = isIncome ? TrendingUp : TrendingDown;

  const filtered = buildFilteredTransactions(transactions, type);
  const totalAmount = buildTotalAmount(filtered);
  const monthlyData = buildMonthlyData(transactions);
  const activeMonths = buildActiveMonthlyData(monthlyData);
  const avgMonthly = buildAverageMonthly(activeMonths, type);
  const trendData = monthlyData.map((m) => {
    const active = hasMonthlyActivity(m);
    return {
      month: m.month,
      income: active ? m.income : null,
      expense: active ? m.expense : null,
    };
  });
  const { chartData, detailList } = buildCategoryData(filtered, totalAmount);
  const labels = buildTransactionLabels(type);

  if (filtered.length === 0) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader title={isIncome ? "收入分析" : "支出分析"} />
        <LayerCard>
          <LayerCard.Body className="py-10">
            <Empty title={`暂无${isIncome ? "收入" : "支出"}数据`} />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={isIncome ? "收入分析" : "支出分析"}
        description={isIncome ? "收入来源与趋势分析" : "支出结构与趋势分析"}
      />

      <StatRow
        columns={3}
        items={[
          { title: labels.total, value: formatCurrencyFull(totalAmount), icon, variant },
          {
            title: labels.monthly,
            value: formatCurrencyFull(Math.round(avgMonthly)),
            icon: Calendar,
            variant,
          },
          { title: labels.count, value: String(filtered.length), icon: Wallet, variant },
        ]}
      />

      <MonthlyTrendChart
        title={labels.trend}
        monthlyData={trendData}
        averageValue={avgMonthly}
        colorHex={colorHex}
        dataKey={type}
        icon={icon}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CategoryDistributionChart
          title={labels.category}
          description={labels.categoryDesc}
          detailList={chartData}
          colors={CHART_COLORS}
          tooltipColor={colorHex}
        />
        <AccountDistributionChart
          title={labels.account}
          description={labels.accountDesc}
          accountData={buildAccountData(filtered, totalAmount, 10)}
          colorHex={colorHex}
        />
      </div>

      <CategoryDetailList
        title={labels.detail}
        description={labels.detailDesc}
        detailList={detailList}
        colorHex={colorHex}
        colorClass={colorClass}
        colors={CHART_COLORS}
      />
      <TopTransactionsTable
        title={labels.top}
        transactions={buildTopTransactions(filtered, 50)}
        colorClass={colorClass}
      />
    </div>
  );
}

export const expenseLoader = incomeLoader;

export default function IncomePage() {
  return (
    <TransactionAnalysisView
      type="income"
      transactions={useLoaderData<typeof incomeLoader>().transactions}
    />
  );
}

export function ExpensePage() {
  return (
    <TransactionAnalysisView
      type="expense"
      transactions={useLoaderData<typeof expenseLoader>().transactions}
    />
  );
}
