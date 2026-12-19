import { Button, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  ArrowRight,
  CalendarClock,
  HeartPulse,
  List,
  Percent,
  PiggyBank,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "@nocoo/basalt/icons";
import { Link, useLoaderData } from "react-router";

import {
  ComposedFinanceChart,
  type ComposedReference,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { RankedBarPanel } from "@/components/shared/finance-charts";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { SectionCard } from "@/components/shared/ui-primitives";
import {
  buildCockpitSeries,
  buildNext30DaysPlanSummary,
  buildTopExpenseCategories,
  buildUpcomingCapitalSummary,
  buildYoYDelta,
  type CockpitMonthPoint,
} from "@/domain/dashboard/cockpit";
import { buildActiveMonthlyData, buildFinancialHealthResult } from "@/domain/dashboard/metrics";
import type { DomainTransaction } from "@/domain/types";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { formatCurrencyFull, formatCurrencyK, formatMoney } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { chart, FINANCE_SERIES } from "@/lib/palette";
import { toRecurrenceRuleView } from "@/lib/recurring-expense";
import { toDomainTransaction } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";

import { resolveSelectedYear, summaryToMonthlyData } from "./loader-helpers";

export async function overviewLoader({ request }: { request: Request }) {
  const { selectedYear, availableYears } = await resolveSelectedYear(request);
  const priorYear = availableYears.includes(selectedYear - 1) ? selectedYear - 1 : null;
  const today = getLocalDateString();
  const currentYear = Number(today.slice(0, 4));
  const asOf = selectedYear < currentYear ? `${selectedYear}-12-31` : today;

  const [
    summary,
    priorSummary,
    txResult,
    expenseCatResult,
    settingsResult,
    balanceSheetResult,
    unitsResult,
    recurringResult,
  ] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    priorYear !== null ? workerDbClient.getYearlySummary(priorYear, "CNY") : Promise.resolve(null),
    workerDbClient.getAllTransactionsByYear(selectedYear),
    workerDbClient.getCategorySummary(selectedYear, undefined, "expense", "CNY"),
    financeApi.getFinancialPreferences(),
    financeApi.getBalanceSheet(asOf, "CNY"),
    workerDbClient.listUnits({ with_products: true }),
    workerDbClient.listRecurringExpenses(),
  ]);

  const cnyTransactions = txResult.transactions
    .map((raw) => toDomainTransaction(raw as Record<string, unknown>))
    .filter((row) => row.currency === "CNY");
  const recentTransactions = [...cnyTransactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  const monthlyData = summaryToMonthlyData(summary.months);
  const priorMonthlyData = priorSummary ? summaryToMonthlyData(priorSummary.months) : null;
  const activeMonths = buildActiveMonthlyData(monthlyData);
  const totalIncome = summary.totals.income / 100;
  const health = buildFinancialHealthResult(
    cnyTransactions,
    activeMonths,
    totalIncome,
    settingsResult.data.fixedExpenseCategories,
  );
  const units = unitsResult.units.map((r) => toUnitDisplayInfo(r as Record<string, unknown>));
  const rules = recurringResult.rules.map(toRecurrenceRuleView);

  return {
    transactions: recentTransactions,
    monthlyData,
    priorMonthlyData,
    priorYear,
    selectedYear,
    targetSavingsRate: settingsResult.data.savingsRateTarget,
    topExpenseCategories: buildTopExpenseCategories(expenseCatResult.categories, 6),
    cnyBalanceSheet: balanceSheetResult.data.find((b) => b.currency === "CNY") ?? null,
    health,
    upcomingCapital: buildUpcomingCapitalSummary(units, 30),
    upcomingPlan: buildNext30DaysPlanSummary(rules, today, 30),
  };
}

const RECENT_COLUMNS: DataTableColumn<DomainTransaction>[] = [
  {
    id: "date",
    header: "日期",
    accessor: (row) => (
      <span className="tabular-nums text-basalt-muted-foreground">{row.date}</span>
    ),
    sortValue: (row) => row.date,
    width: 112,
  },
  {
    id: "category",
    header: "分类",
    accessor: (row) => (
      <span className="font-medium text-basalt-foreground">
        {row.primaryCategory}
        {row.secondaryCategory ? (
          <span className="text-basalt-muted-foreground"> / {row.secondaryCategory}</span>
        ) : null}
      </span>
    ),
    sortValue: (row) => row.primaryCategory,
  },
  {
    id: "account",
    header: "账户",
    accessor: (row) => <span className="text-basalt-muted-foreground">{row.account}</span>,
    sortValue: (row) => row.account,
  },
  {
    id: "note",
    header: "备注",
    accessor: (row) => (
      <span className="block max-w-[240px] truncate text-basalt-muted-foreground">
        {row.note || row.tertiaryCategory || "—"}
      </span>
    ),
    sortable: false,
  },
  {
    id: "amount",
    header: "金额",
    textAlign: "end",
    sortValue: (row) => (row.type === "income" ? row.amount : -row.amount),
    accessor: (row) => (
      <span
        className={`font-medium tabular-nums ${row.type === "income" ? "text-income" : "text-expense"}`}
      >
        {row.type === "income" ? "+" : "-"}
        {formatMoney(row.amount, row.currency)}
      </span>
    ),
  },
];

export default function OverviewPage() {
  const {
    transactions,
    monthlyData,
    priorMonthlyData,
    priorYear,
    selectedYear,
    targetSavingsRate,
    topExpenseCategories,
    cnyBalanceSheet,
    health,
    upcomingCapital,
    upcomingPlan,
  } = useLoaderData<typeof overviewLoader>();

  const series = buildCockpitSeries(monthlyData, priorMonthlyData);
  const priorSeries = priorMonthlyData ? buildCockpitSeries(priorMonthlyData) : null;
  const hasData = series.activeMonths.length > 0;
  const savingsRateDiff = series.annualSavingsRate - targetSavingsRate;
  const savingsGap = series.totalSavings - (series.totalIncome * targetSavingsRate) / 100;

  const incomeDelta = buildYoYDelta(series.totalIncome, priorSeries?.totalIncome ?? null);
  const expenseDelta = buildYoYDelta(series.totalExpense, priorSeries?.totalExpense ?? null, {
    invertTone: true,
  });
  const savingsDelta = buildYoYDelta(series.totalSavings, priorSeries?.totalSavings ?? null);

  const rateVariant =
    series.annualSavingsRate >= targetSavingsRate
      ? "income"
      : series.annualSavingsRate >= targetSavingsRate - 10
        ? "warning"
        : "expense";

  const healthVariant = !hasData
    ? "neutral"
    : health.totalScore >= 80
      ? "income"
      : health.totalScore >= 60
        ? "warning"
        : "expense";

  const kpiItems: KpiItem[] = [
    {
      title: "总收入",
      value: formatCurrencyFull(series.totalIncome),
      icon: TrendingUp,
      variant: "income",
      subtitle: hasData ? `月均 ${formatCurrencyK(series.avgIncome)}` : "暂无收入记录",
      ...(incomeDelta ? { delta: incomeDelta } : {}),
      sparkline: series.sparklineIncome,
    },
    {
      title: "总支出",
      value: formatCurrencyFull(series.totalExpense),
      icon: TrendingDown,
      variant: "expense",
      subtitle: hasData ? `月均 ${formatCurrencyK(series.avgExpense)}` : "暂无支出记录",
      ...(expenseDelta ? { delta: expenseDelta } : {}),
      sparkline: series.sparklineExpense,
    },
    {
      title: "累计结余",
      value: formatCurrencyFull(series.totalSavings),
      icon: PiggyBank,
      variant: series.totalSavings >= 0 ? "income" : "expense",
      subtitle: hasData
        ? `较 ${targetSavingsRate}% 目标${savingsGap >= 0 ? "超额" : "还差"} ${formatCurrencyK(Math.abs(savingsGap))}`
        : `目标储蓄率 ${targetSavingsRate}%`,
      ...(savingsDelta ? { delta: savingsDelta } : {}),
      sparkline: series.sparklineSavings,
    },
    {
      title: "年度储蓄率",
      value: hasData ? `${series.annualSavingsRate.toFixed(1)}%` : "—",
      icon: Percent,
      variant: hasData ? rateVariant : "neutral",
      subtitle:
        series.bestMonth && series.worstMonth
          ? `最佳 ${series.bestMonth.month}(${series.bestMonth.savingsRate.toFixed(0)}%) · 待改 ${series.worstMonth.month}(${series.worstMonth.savingsRate.toFixed(0)}%)`
          : `目标 ${targetSavingsRate}%`,
      ...(hasData
        ? {
            delta: {
              value: `${savingsRateDiff >= 0 ? "+" : ""}${savingsRateDiff.toFixed(1)}pp 目标`,
              tone: savingsRateDiff >= 0 ? ("positive" as const) : ("negative" as const),
            },
          }
        : {}),
    },
    {
      title: "CNY 净资产",
      value: cnyBalanceSheet ? formatCurrencyFull(cnyBalanceSheet.netWorthCents / 100) : "未校准",
      icon: Wallet,
      variant: cnyBalanceSheet ? "primary" : "neutral",
      subtitle: cnyBalanceSheet
        ? `资产 ${formatCurrencyK(cnyBalanceSheet.totalAssetsCents / 100)} · 负债 ${formatCurrencyK(cnyBalanceSheet.totalLiabilitiesCents / 100)}`
        : "前往余额校准设置账户锚点",
    },
    {
      title: "财务健康",
      value: hasData ? `${health.totalScore} / 100` : "暂无评分",
      icon: HeartPulse,
      variant: healthVariant,
      subtitle: hasData
        ? `${series.activeMonths.length} 个活跃月综合诊断`
        : "导入收支记录后自动生成",
      ...(hasData
        ? {
            delta: {
              value: `${health.grade} 级`,
              tone:
                health.totalScore >= 80
                  ? ("positive" as const)
                  : health.totalScore >= 60
                    ? ("neutral" as const)
                    : ("negative" as const),
            },
          }
        : {}),
    },
  ];

  const chartSeries: ComposedSeries<CockpitMonthPoint>[] = [
    { key: "income", label: "月收入", kind: "bar", color: "var(--color-income)", axis: "left" },
    { key: "expense", label: "月支出", kind: "bar", color: "var(--color-expense)", axis: "left" },
    {
      key: "ytdSavings",
      label: "累计结余",
      kind: "line",
      color: chart.primary,
      axis: "left",
      strokeWidth: 2,
    },
    {
      key: "savingsRate",
      label: "月储蓄率",
      kind: "line",
      color: FINANCE_SERIES.savingsRate,
      axis: "right",
      format: "percent",
      strokeWidth: 2.5,
    },
    ...(priorYear !== null
      ? [
          {
            key: "priorIncome",
            label: `${priorYear} 收入`,
            kind: "line" as const,
            color: "var(--color-income)",
            axis: "left" as const,
            dashed: true,
            opacity: 0.55,
            strokeWidth: 1.5,
            defaultHidden: true,
          },
          {
            key: "priorExpense",
            label: `${priorYear} 支出`,
            kind: "line" as const,
            color: "var(--color-expense)",
            axis: "left" as const,
            dashed: true,
            opacity: 0.55,
            strokeWidth: 1.5,
            defaultHidden: true,
          },
        ]
      : []),
  ];

  const references: ComposedReference[] = [
    {
      axis: "right",
      y: targetSavingsRate,
      label: `目标 ${targetSavingsRate}%`,
      color: FINANCE_SERIES.target,
      position: "insideTopRight",
    },
    ...(hasData
      ? [
          {
            axis: "left" as const,
            y: series.avgExpense,
            label: `均支 ${formatCurrencyK(series.avgExpense)}`,
            color: "var(--color-expense)",
            position: "insideBottomRight" as const,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="财务概览"
        description={`${selectedYear} 年度收支趋势、储蓄率达成、净资产与近期资金待办`}
        actions={
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={`/health?year=${selectedYear}`}>
                健康诊断
                <ArrowRight className="ml-1 size-3.5" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to={`/cashflow?type=expense&year=${selectedYear}`}>
                收支分析
                <ArrowRight className="ml-1 size-3.5" />
              </Link>
            </Button>
          </div>
        }
      />

      <KpiStrip items={kpiItems} columns={3} />

      <SectionCard
        icon={TrendingUp}
        title="年度收支、累计结余与储蓄率"
        description={
          priorYear !== null
            ? `左轴为月收入/支出柱与 YTD 累计结余曲线，右轴为月储蓄率；点击图例可叠加 ${priorYear} 年同期对比`
            : "左轴为月收入/支出柱与 YTD 累计结余曲线，右轴为月储蓄率（双轴零点对齐）"
        }
      >
        <ComposedFinanceChart<CockpitMonthPoint>
          ariaLabel={`${selectedYear} 年月度收支、累计结余与储蓄率组合图`}
          summary={`${selectedYear} 年总收入 ${formatCurrencyFull(series.totalIncome)}，总支出 ${formatCurrencyFull(series.totalExpense)}，年度储蓄率 ${series.annualSavingsRate.toFixed(1)}%。`}
          data={hasData ? series.points : []}
          xKey="month"
          series={chartSeries}
          references={references}
          shadedRange={series.shadedRange ? { ...series.shadedRange, label: "未发生" } : null}
          emptyTitle="暂无年度收支数据"
          emptyDescription="导入该年份的账单记录后，即可查看月度趋势与储蓄率分析"
          tooltipFooter={(row) => (
            <div className="flex items-center justify-between gap-4">
              <span>
                当月净结余:{" "}
                <strong className="tabular-nums text-basalt-foreground">
                  {row.savings != null ? formatCurrencyFull(row.savings) : "—"}
                </strong>
              </span>
              <span className="tabular-nums">{row.count} 笔</span>
            </div>
          )}
        />
      </SectionCard>

      <div className="grid grid-cols-1 gap-basalt-layout lg:grid-cols-2">
        <SectionCard
          icon={TrendingDown}
          title="支出分类 Top 6"
          description={`${selectedYear} 年一级支出分类金额与占比`}
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link to={`/cashflow?type=expense&year=${selectedYear}`}>
                查看全部
                <ArrowRight className="ml-1 size-3.5" />
              </Link>
            </Button>
          }
        >
          <RankedBarPanel
            ariaLabel={`${selectedYear} 年支出分类前六名横向条形图`}
            summary={`共 ${topExpenseCategories.length} 个支出大类，首位为 ${topExpenseCategories[0]?.name ?? "无"}。`}
            data={topExpenseCategories}
            singleColor="var(--color-expense)"
            height="h-basalt-64 w-full"
          />
        </SectionCard>

        <SectionCard
          icon={CalendarClock}
          title="未来 30 天资金与计划"
          description="近期解锁/待配置资金单元与周期计划扣款提醒"
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-basalt-sm font-medium text-basalt-foreground">
                  到期与待配置资金
                </span>
                <div className="flex items-center gap-2">
                  {upcomingCapital.idle.length > 0 && (
                    <Badge tone="warning" variant="soft" className="tabular-nums">
                      待配置 {upcomingCapital.idle.length} 笔
                    </Badge>
                  )}
                  <Link
                    to="/capital/units?preset=attention"
                    className="text-basalt-xs font-medium text-basalt-primary hover:underline"
                  >
                    资金决策 →
                  </Link>
                </div>
              </div>
              {upcomingCapital.maturing.length === 0 && upcomingCapital.idle.length === 0 ? (
                <p className="rounded-basalt-md bg-basalt-muted/40 px-3 py-2.5 text-basalt-sm text-basalt-muted-foreground">
                  未来 30 天内无到期解锁或待投放资金单元
                </p>
              ) : (
                <ul className="divide-y divide-basalt-border/60 rounded-basalt-md border border-basalt-border/60">
                  {[...upcomingCapital.maturing, ...upcomingCapital.idle]
                    .slice(0, 4)
                    .map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-basalt-sm"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-basalt-xs text-basalt-muted-foreground">
                            {item.unitCode}
                          </span>
                          <span className="ml-2 truncate font-medium text-basalt-foreground">
                            {item.productName ?? "未投放产品"}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge
                            tone={item.reason === "即将解锁" ? "info" : "warning"}
                            variant="soft"
                            className="tabular-nums"
                          >
                            {item.reason === "即将解锁" && item.daysUntilAvailable != null
                              ? item.daysUntilAvailable === 0
                                ? "今日解锁"
                                : `${item.daysUntilAvailable}天后`
                              : item.reason}
                          </Badge>
                          <span className="font-medium tabular-nums text-basalt-foreground">
                            {formatMoney(item.amount, item.currency)}
                          </span>
                        </div>
                      </li>
                    ))}
                </ul>
              )}
            </div>

            <div className="border-t border-basalt-border/60 pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-basalt-sm font-medium text-basalt-foreground">
                  周期计划扣款
                </span>
                <div className="flex items-center gap-2">
                  {upcomingPlan.count > 0 && (
                    <Badge tone="neutral" variant="soft" className="tabular-nums">
                      CNY {formatCurrencyFull(upcomingPlan.cnyTotalYuan)}
                      {upcomingPlan.hasNonCny ? " + 外币" : ""}
                    </Badge>
                  )}
                  <Link
                    to="/plan"
                    className="text-basalt-xs font-medium text-basalt-primary hover:underline"
                  >
                    资金计划 →
                  </Link>
                </div>
              </div>
              {upcomingPlan.items.length === 0 ? (
                <p className="rounded-basalt-md bg-basalt-muted/40 px-3 py-2.5 text-basalt-sm text-basalt-muted-foreground">
                  未来 30 天内无周期性计划支出
                </p>
              ) : (
                <ul className="divide-y divide-basalt-border/60 rounded-basalt-md border border-basalt-border/60">
                  {upcomingPlan.items.slice(0, 4).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-basalt-sm"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-basalt-xs tabular-nums text-basalt-muted-foreground">
                          {item.date.slice(5)}
                        </span>
                        <span className="ml-2 font-medium text-basalt-foreground">{item.name}</span>
                        {item.categoryName && (
                          <span className="ml-1.5 text-basalt-xs text-basalt-muted-foreground">
                            · {item.categoryName}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-medium tabular-nums text-expense">
                        {formatMoney(item.amountYuan, item.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </SectionCard>
      </div>

      {transactions.length === 0 ? (
        <LayerCard>
          <LayerCard.Body className="py-10">
            <Empty title="暂无交易记录" description="请先导入账单数据以查看交易明细" />
          </LayerCard.Body>
        </LayerCard>
      ) : (
        <SectionCard
          icon={List}
          title="最近交易记录"
          description={`展示 ${selectedYear} 年最新 ${transactions.length} 笔 CNY 流水`}
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link to={`/cashflow?type=expense&year=${selectedYear}`}>
                完整收支
                <ArrowRight className="ml-1 size-3.5" />
              </Link>
            </Button>
          }
          bodyClassName="p-0"
        >
          <FinanceDataTable
            aria-label="最近交易记录表"
            data={transactions}
            columns={RECENT_COLUMNS}
            getRowId={(row) => row.id}
            pageSize={8}
            emptyTitle="暂无交易记录"
          />
        </SectionCard>
      )}
    </div>
  );
}
