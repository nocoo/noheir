import { LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import {
  BarChart3,
  GitCompare,
  Percent,
  PiggyBank,
  TrendingDown,
  TrendingUp,
} from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { useLoaderData } from "react-router";

import {
  ComposedFinanceChart,
  type ComposedReference,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { SectionCard, SectionRule, SelectField } from "@/components/shared/ui-primitives";
import { buildYoYDelta } from "@/domain/dashboard/cockpit";
import {
  buildMultiYearTrend,
  buildYearComparison,
  type MultiYearPoint,
  type YearComparePoint,
} from "@/domain/dashboard/compare";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { chart, FINANCE_SERIES } from "@/lib/palette";
import { workerDbClient } from "@/lib/worker-db-client";

import { summaryToMonthlyData } from "../loader-helpers";

export async function compareLoader() {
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
  return {
    yearlyMonthlyData: Object.fromEntries(
      summaries.map(([y, s]) => [y, summaryToMonthlyData(s.months)]),
    ),
    availableYears,
    targetSavingsRate: settingsResult.data.savingsRateTarget,
  };
}

type CompareMode = "ytd" | "monthly" | "rate";

export default function ComparePage() {
  const { yearlyMonthlyData, availableYears, targetSavingsRate } =
    useLoaderData<typeof compareLoader>();
  const descYears = useMemo(() => [...availableYears].sort((a, b) => b - a), [availableYears]);
  const [yearA, setYearA] = useState(descYears[1] ?? descYears[0] ?? 2024);
  const [yearB, setYearB] = useState(descYears[0] ?? 2025);
  const [mode, setMode] = useState<CompareMode>("ytd");

  const yearOptions = availableYears.map((y) => ({ value: String(y), label: `${y}年` }));

  const comp = useMemo(
    () => buildYearComparison(yearlyMonthlyData[yearA] ?? [], yearlyMonthlyData[yearB] ?? []),
    [yearlyMonthlyData, yearA, yearB],
  );
  const multiYear = useMemo(
    () => buildMultiYearTrend(yearlyMonthlyData, availableYears),
    [yearlyMonthlyData, availableYears],
  );

  if (!availableYears.length) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader title="时段对比" description="跨年累计走势、月度结余差值与全历史年度演变" />
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty title="暂无可对比数据" description="导入年度账单后即可进行跨年深度对比" />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  const incomeDelta = buildYoYDelta(comp.totalsB.income, comp.totalsA.income);
  const expenseDelta = buildYoYDelta(comp.totalsB.expense, comp.totalsA.expense, {
    invertTone: true,
  });
  const savingsDelta = buildYoYDelta(comp.totalsB.savings, comp.totalsA.savings);
  const ppDiff = comp.deltas.savingsRateDiffPp;

  const kpis: KpiItem[] = [
    {
      title: `${yearB} 总收入`,
      value: formatCurrencyFull(comp.totalsB.income),
      icon: TrendingUp,
      variant: "income",
      subtitle: `${yearA} 年 ${formatCurrencyK(comp.totalsA.income)} · 差额 ${comp.deltas.incomeDiff >= 0 ? "+" : ""}${formatCurrencyK(comp.deltas.incomeDiff)}`,
      ...(incomeDelta ? { delta: incomeDelta } : {}),
    },
    {
      title: `${yearB} 总支出`,
      value: formatCurrencyFull(comp.totalsB.expense),
      icon: TrendingDown,
      variant: "expense",
      subtitle: `${yearA} 年 ${formatCurrencyK(comp.totalsA.expense)} · 差额 ${comp.deltas.expenseDiff >= 0 ? "+" : ""}${formatCurrencyK(comp.deltas.expenseDiff)}`,
      ...(expenseDelta ? { delta: expenseDelta } : {}),
    },
    {
      title: `${yearB} 累计结余`,
      value: formatCurrencyFull(comp.totalsB.savings),
      icon: PiggyBank,
      variant: comp.totalsB.savings >= 0 ? "income" : "expense",
      subtitle: `${yearA} 年 ${formatCurrencyK(comp.totalsA.savings)} · 差额 ${comp.deltas.savingsDiff >= 0 ? "+" : ""}${formatCurrencyK(comp.deltas.savingsDiff)}`,
      ...(savingsDelta ? { delta: savingsDelta } : {}),
    },
    {
      title: `${yearB} 储蓄率`,
      value: `${comp.totalsB.savingsRate.toFixed(1)}%`,
      icon: Percent,
      variant: comp.totalsB.savingsRate >= targetSavingsRate ? "income" : "warning",
      subtitle: `${yearA} 年 ${comp.totalsA.savingsRate.toFixed(1)}% · 目标 ${targetSavingsRate}%`,
      delta: {
        value: `${ppDiff >= 0 ? "+" : ""}${ppDiff.toFixed(1)}pp`,
        tone: Math.abs(ppDiff) < 0.05 ? "neutral" : ppDiff > 0 ? "positive" : "negative",
      },
    },
  ];

  const mainChartConfig: {
    series: ComposedSeries<YearComparePoint>[];
    references: ComposedReference[];
    rightFormat: "money" | "percent";
    description: string;
  } =
    mode === "ytd"
      ? {
          description: `左轴为 ${yearB} 与 ${yearA} 的 YTD 累计结余曲线（点击图例可叠加累计收支），右轴为当月结余差值 (${yearB}−${yearA})`,
          rightFormat: "money",
          references: [{ axis: "right", y: 0, color: chart.gray, dashed: true }],
          series: [
            {
              key: "savingsDelta",
              label: `月结余 Δ (${yearB}−${yearA})`,
              kind: "bar",
              color: "var(--color-income)",
              axis: "right",
              format: "money",
              opacity: 0.72,
              cellColor: (row) =>
                (row.savingsDelta ?? 0) >= 0 ? "var(--color-income)" : "var(--color-expense)",
            },
            {
              key: "ytdSavingsB",
              label: `${yearB} 累计结余`,
              kind: "line",
              color: chart.primary,
              axis: "left",
              strokeWidth: 2.5,
            },
            {
              key: "ytdSavingsA",
              label: `${yearA} 累计结余`,
              kind: "line",
              color: chart.gray,
              axis: "left",
              dashed: true,
              strokeWidth: 2,
            },
            {
              key: "ytdIncomeB",
              label: `${yearB} 累计收入`,
              kind: "line",
              color: "var(--color-income)",
              axis: "left",
              strokeWidth: 1.75,
              defaultHidden: true,
            },
            {
              key: "ytdExpenseB",
              label: `${yearB} 累计支出`,
              kind: "line",
              color: "var(--color-expense)",
              axis: "left",
              strokeWidth: 1.75,
              defaultHidden: true,
            },
          ],
        }
      : mode === "monthly"
        ? {
            description: `左轴按月对比 ${yearB} 与 ${yearA} 的单月结余，右轴展示单月结余变动 Δ`,
            rightFormat: "money",
            references: [{ axis: "left", y: 0, color: chart.gray, dashed: true }],
            series: [
              {
                key: "savingsB",
                label: `${yearB} 月结余`,
                kind: "bar",
                color: chart.primary,
                axis: "left",
              },
              {
                key: "savingsA",
                label: `${yearA} 月结余`,
                kind: "bar",
                color: chart.gray,
                axis: "left",
                opacity: 0.5,
              },
              {
                key: "incomeDelta",
                label: "月收入 Δ",
                kind: "line",
                color: "var(--color-income)",
                axis: "right",
                format: "money",
                dashed: true,
                defaultHidden: true,
              },
              {
                key: "expenseDelta",
                label: "月支出 Δ",
                kind: "line",
                color: "var(--color-expense)",
                axis: "right",
                format: "money",
                dashed: true,
                defaultHidden: true,
              },
              {
                key: "savingsDelta",
                label: `月结余 Δ (${yearB}−${yearA})`,
                kind: "line",
                color: FINANCE_SERIES.savingsRate,
                axis: "right",
                format: "money",
                strokeWidth: 2.25,
              },
            ],
          }
        : {
            description: `左轴为月度结余差值，右轴叠加 ${yearB} 与 ${yearA} 的月度储蓄率走势及目标线`,
            rightFormat: "percent",
            references: [
              {
                axis: "right",
                y: targetSavingsRate,
                label: `目标 ${targetSavingsRate}%`,
                color: FINANCE_SERIES.target,
                position: "insideTopRight",
              },
            ],
            series: [
              {
                key: "savingsDelta",
                label: `月结余 Δ (${yearB}−${yearA})`,
                kind: "bar",
                color: "var(--color-income)",
                axis: "left",
                opacity: 0.55,
                cellColor: (row) =>
                  (row.savingsDelta ?? 0) >= 0 ? "var(--color-income)" : "var(--color-expense)",
              },
              {
                key: "savingsRateB",
                label: `${yearB} 储蓄率`,
                kind: "line",
                color: FINANCE_SERIES.savingsRate,
                axis: "right",
                format: "percent",
                strokeWidth: 2.5,
              },
              {
                key: "savingsRateA",
                label: `${yearA} 储蓄率`,
                kind: "line",
                color: FINANCE_SERIES.savingsRateMuted,
                axis: "right",
                format: "percent",
                dashed: true,
                strokeWidth: 2,
              },
            ],
          };

  const multiYearSeries: ComposedSeries<MultiYearPoint>[] = [
    { key: "income", label: "年度收入", kind: "bar", color: "var(--color-income)", axis: "left" },
    { key: "expense", label: "年度支出", kind: "bar", color: "var(--color-expense)", axis: "left" },
    {
      key: "savings",
      label: "年度结余",
      kind: "line",
      color: chart.primary,
      axis: "left",
      strokeWidth: 2,
    },
    {
      key: "savingsRate",
      label: "年度储蓄率",
      kind: "line",
      color: FINANCE_SERIES.savingsRate,
      axis: "right",
      format: "percent",
      strokeWidth: 2.5,
    },
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="时段对比"
        description="跨年累计走势、月度结余差值与全历史年度演变"
        actions={
          <div className="flex items-center gap-2">
            <SelectField
              ariaLabel="基准年"
              value={String(yearA)}
              onChange={(v) => setYearA(Number(v))}
              options={yearOptions}
              placeholder="基准年"
              triggerClassName="w-[100px]"
            />
            <span className="text-basalt-sm font-medium text-basalt-muted-foreground">vs</span>
            <SelectField
              ariaLabel="对比年"
              value={String(yearB)}
              onChange={(v) => setYearB(Number(v))}
              options={yearOptions}
              placeholder="对比年"
              triggerClassName="w-[100px]"
            />
          </div>
        }
      />

      <KpiStrip items={kpis} columns={4} />

      <SectionCard
        icon={GitCompare}
        title={`${yearA} 年 vs ${yearB} 年深度对比`}
        description={mainChartConfig.description}
        actions={
          <SegmentControl
            value={mode}
            onValueChange={(v) => setMode(v as CompareMode)}
            aria-label="对比视图模式"
            options={[
              { value: "ytd", label: "累计走势" },
              { value: "monthly", label: "月度对比" },
              { value: "rate", label: "储蓄率" },
            ]}
          />
        }
      >
        <ComposedFinanceChart<YearComparePoint>
          ariaLabel={`${yearA} 年与 ${yearB} 年对比组合图`}
          summary={`${yearB} 年累计结余 ${formatCurrencyFull(comp.totalsB.savings)}，较 ${yearA} 年变动 ${formatCurrencyFull(comp.deltas.savingsDiff)}。`}
          data={comp.points}
          xKey="month"
          series={mainChartConfig.series}
          references={mainChartConfig.references}
          leftFormat="money"
          rightFormat={mainChartConfig.rightFormat}
          height="primary"
        />
      </SectionCard>

      <SectionRule title="全历史年度趋势" />

      <SectionCard
        icon={BarChart3}
        title="历年收支规模与储蓄率演变"
        description={`覆盖全部 ${availableYears.length} 个有记录年份（CNY 口径），右轴叠加年度储蓄率与目标线`}
      >
        <ComposedFinanceChart<MultiYearPoint>
          ariaLabel="历年收支规模与储蓄率趋势图"
          summary={`共对比 ${availableYears.length} 个年度的收入、支出与储蓄率。`}
          data={multiYear}
          xKey="year"
          series={multiYearSeries}
          references={[
            {
              axis: "right",
              y: targetSavingsRate,
              label: `目标 ${targetSavingsRate}%`,
              color: FINANCE_SERIES.target,
              position: "insideTopRight",
            },
          ]}
          leftFormat="money"
          rightFormat="percent"
          height="secondary"
          tooltipFooter={(row) => (
            <span className="tabular-nums">活跃月份: {row.activeMonths} / 12 月</span>
          )}
        />
      </SectionCard>
    </div>
  );
}
