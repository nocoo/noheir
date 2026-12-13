import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { ChartFrame, ChartTooltip, ChartTooltipRow } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Slider } from "@nocoo/basalt/components/slider";
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Coins,
  HeartPulse,
  PiggyBank,
  Shield,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  XCircle,
  Zap,
} from "@nocoo/basalt/icons";
import { useState } from "react";
import { useLoaderData } from "react-router";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import {
  ComposedFinanceChart,
  type ComposedReference,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { SectionCard, SectionRule } from "@/components/shared/ui-primitives";
import {
  buildMonthlyFreedomSeries,
  buildNormalizedHealthRadar,
  estimateFireCapital,
  type MonthlyFreedomPoint,
  type NormalizedRadarPoint,
} from "@/domain/dashboard/freedom-series";
import {
  buildActiveMonthlyData,
  buildFinancialHealthResult,
  buildFreedomSummary,
  buildIncomeBreakdown,
  buildIncreaseIncomeScenario,
  buildReduceExpenseScenario,
  buildSafeMonthlyData,
  buildSafeTotalIncome,
} from "@/domain/dashboard/metrics";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { chart, FINANCE_SERIES } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";

export async function healthLoader({ request }: { request: Request }) {
  const { selectedYear, availableYears } = await resolveSelectedYear(request);
  const priorYear = availableYears.includes(selectedYear - 1) ? selectedYear - 1 : null;

  const [summary, transactions, preferences, priorSummary, priorTransactions] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    loadCnyTransactions(selectedYear),
    financeApi.getFinancialPreferences(),
    priorYear !== null ? workerDbClient.getYearlySummary(priorYear, "CNY") : Promise.resolve(null),
    priorYear !== null ? loadCnyTransactions(priorYear) : Promise.resolve(null),
  ]);

  const monthlyData = buildSafeMonthlyData(summaryToMonthlyData(summary.months));
  const activeMonths = buildActiveMonthlyData(monthlyData);
  const healthResult = buildFinancialHealthResult(
    transactions,
    activeMonths,
    buildSafeTotalIncome(summary.totals.income / 100),
    preferences.data.fixedExpenseCategories,
  );

  const priorActiveMonths = priorSummary
    ? buildActiveMonthlyData(buildSafeMonthlyData(summaryToMonthlyData(priorSummary.months)))
    : [];
  const priorHealthResult =
    priorSummary && priorTransactions && priorActiveMonths.length > 0
      ? buildFinancialHealthResult(
          priorTransactions,
          priorActiveMonths,
          buildSafeTotalIncome(priorSummary.totals.income / 100),
          preferences.data.fixedExpenseCategories,
        )
      : null;

  return {
    selectedYear,
    priorYear: priorHealthResult ? priorYear : null,
    transactions,
    monthlyData,
    activeMonthCount: activeMonths.length,
    totalExpenseFromSummary: summary.totals.expense / 100,
    activeIncomeCategories: preferences.data.activeIncomeCategories,
    expectedReturnRate: preferences.data.expectedReturnRate,
    healthResult,
    priorHealthResult,
    hasData: transactions.length > 0 && activeMonths.length > 0,
  };
}

const GRADE_STYLE: Record<
  string,
  { text: string; tone: "success" | "info" | "warning" | "danger" }
> = {
  "A+": { text: "text-basalt-success", tone: "success" },
  A: { text: "text-basalt-primary", tone: "info" },
  B: { text: "text-basalt-primary", tone: "info" },
  C: { text: "text-basalt-warning", tone: "warning" },
  D: { text: "text-basalt-destructive", tone: "danger" },
};

const LEVELS = [
  ["需改善", "danger", "text-basalt-destructive"],
  ["一般", "warning", "text-basalt-warning"],
  ["优秀", "success", "text-basalt-success"],
] as const;

const fmtSlope = (v: number) => `${v >= 0 ? "+" : "-"}${formatCurrencyK(Math.abs(v))}/月`;

export default function HealthPage() {
  const {
    selectedYear,
    priorYear,
    transactions,
    monthlyData,
    activeMonthCount,
    totalExpenseFromSummary: totalExpense,
    activeIncomeCategories,
    expectedReturnRate,
    healthResult,
    priorHealthResult,
    hasData,
  } = useLoaderData<typeof healthLoader>();

  const [reductionPct, setReductionPct] = useState(20);
  const [increasePct, setIncreasePct] = useState(50);

  if (!hasData) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader
          title="财务健康"
          description={`${selectedYear} 年五维反脆弱评估、被动收入覆盖率与财务自由模拟`}
        />
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty
              title="暂无财务健康数据"
              description="导入该年份的收支记录后即可生成五维评估与财务自由分析"
            />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  const { totalScore, maxScore, grade, dimensions } = healthResult;
  const style = GRADE_STYLE[grade] ?? { text: "text-basalt-destructive", tone: "danger" as const };
  const pctTotal = (totalScore / maxScore) * 100;
  const StatusIcon = pctTotal >= 80 ? CheckCircle2 : pctTotal >= 60 ? AlertCircle : XCircle;
  const scoreDiff = priorHealthResult ? totalScore - priorHealthResult.totalScore : null;
  const radarData = buildNormalizedHealthRadar(healthResult, priorHealthResult);

  const breakdown = buildIncomeBreakdown(transactions, activeIncomeCategories);
  const freedom = buildFreedomSummary(totalExpense, breakdown.passiveIncome);
  const reduce = buildReduceExpenseScenario(totalExpense, breakdown.passiveIncome, reductionPct);
  const increase = buildIncreaseIncomeScenario(totalExpense, breakdown.passiveIncome, increasePct);
  const fireCapital = estimateFireCapital(totalExpense, expectedReturnRate);
  const freedomSeries = buildMonthlyFreedomSeries(
    transactions,
    monthlyData,
    activeIncomeCategories,
  );

  const dimensionCards = [
    {
      key: "growth" as const,
      name: "成长性",
      icon: TrendingUp,
      result: dimensions.growth,
      metrics: [
        { label: "收入斜率", value: fmtSlope(dimensions.growth.details.incomeSlope) },
        { label: "支出斜率", value: fmtSlope(dimensions.growth.details.expenseSlope) },
        { label: "净增速差", value: fmtSlope(dimensions.growth.details.trendDifference) },
      ],
    },
    {
      key: "rigidity" as const,
      name: "刚性",
      icon: Shield,
      result: dimensions.rigidity,
      metrics: [
        {
          label: "固定支出占比",
          value: `${(dimensions.rigidity.details.fixedExpenseRatio * 100).toFixed(1)}%`,
        },
        {
          label: "固定支出额",
          value: formatCurrencyFull(dimensions.rigidity.details.fixedExpenseAmount),
        },
      ],
    },
    {
      key: "quality" as const,
      name: "质量",
      icon: Target,
      result: dimensions.quality,
      metrics: [
        { label: "HHI 集中度", value: dimensions.quality.details.hhi.toFixed(2) },
        { label: "收入来源数", value: `${dimensions.quality.details.incomeSourceCount} 类` },
      ],
    },
    {
      key: "resilience" as const,
      name: "韧性",
      icon: Zap,
      result: dimensions.resilience,
      metrics: [
        {
          label: "赤字月数",
          value: `${dimensions.resilience.details.negativeCashflowMonths} / ${dimensions.resilience.details.totalMonths} 月`,
        },
        { label: "现金流波动 CV", value: dimensions.resilience.details.cashflowCV.toFixed(2) },
      ],
    },
    {
      key: "savings" as const,
      name: "储蓄力",
      icon: PiggyBank,
      result: dimensions.savings,
      metrics: [
        {
          label: "加权储蓄率",
          value: `${(dimensions.savings.details.weightedSavingsRate * 100).toFixed(1)}%`,
        },
      ],
    },
  ];

  const freedomKpis: KpiItem[] = [
    {
      title: "被动收入覆盖率",
      value: `${freedom.freedomRatio.toFixed(1)}%`,
      icon: Target,
      variant: freedom.isFree ? "income" : freedom.freedomRatio >= 50 ? "warning" : "expense",
      subtitle: freedom.isFree
        ? `被动收入超出支出 ${formatCurrencyFull(Math.abs(freedom.freedomGap))}`
        : `收支缺口 ${formatCurrencyFull(freedom.freedomGap)}`,
      delta: {
        value: freedom.isFree ? "已实现自由" : "积累阶段",
        tone: freedom.isFree ? "positive" : "neutral",
      },
    },
    {
      title: "被动收入",
      value: formatCurrencyFull(breakdown.passiveIncome),
      icon: Coins,
      variant: "income",
      subtitle: `主动收入 ${formatCurrencyFull(breakdown.activeIncome)}`,
    },
    {
      title: "达标所需调整",
      value: freedom.isFree ? "已达标" : `降支 ${freedom.requiredExpenseReduction.toFixed(1)}%`,
      icon: TrendingDown,
      variant: freedom.isFree ? "income" : "primary",
      subtitle:
        breakdown.passiveIncome > 0 && !freedom.isFree
          ? `或被动收入增 ${freedom.requiredPassiveIncrease.toFixed(0)}%`
          : "持续积累生息资产",
    },
    {
      title: "FIRE 目标本金",
      value: fireCapital != null ? formatCurrencyFull(fireCapital) : "—",
      icon: Wallet,
      variant: "primary",
      subtitle: `按年化 ${expectedReturnRate}% 覆盖当前年支出估算`,
    },
  ];

  const freedomChartSeries: ComposedSeries<MonthlyFreedomPoint>[] = [
    {
      key: "passiveIncome",
      label: "月被动收入",
      kind: "bar",
      color: "var(--color-income)",
      axis: "left",
    },
    {
      key: "expense",
      label: "月支出",
      kind: "line",
      color: "var(--color-expense)",
      axis: "left",
      strokeWidth: 2,
    },
    {
      key: "coverageRate",
      label: "被动覆盖率",
      kind: "line",
      color: FINANCE_SERIES.savingsRate,
      axis: "right",
      format: "percent",
      strokeWidth: 2.5,
    },
  ];

  const freedomReferences: ComposedReference[] = [
    {
      axis: "right",
      y: 100,
      label: "100% 自由线",
      color: FINANCE_SERIES.target,
      position: "insideTopRight",
    },
  ];

  const incomeGroups = [
    {
      title: "主动收入构成",
      total: breakdown.activeIncome,
      description: "工资、劳务等需投入时间的收入分类",
      emptyText: "暂未命中主动收入分类（可在设置页调整）",
      icon: Briefcase,
      iconClass: "text-basalt-primary",
      tone: "default" as const,
      items: Array.from(breakdown.activeByCategory, ([name, amount]) => ({ name, amount })).sort(
        (a, b) => b.amount - a.amount,
      ),
    },
    {
      title: "被动收入构成",
      total: breakdown.passiveIncome,
      description: "理财收益、股息、利息、租金等资产性收入",
      emptyText: "本年度暂无被动收入记录",
      icon: Coins,
      iconClass: "text-basalt-success",
      tone: "success" as const,
      items: Array.from(breakdown.passiveByCategory, ([name, amount]) => ({ name, amount })).sort(
        (a, b) => b.amount - a.amount,
      ),
    },
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="财务健康"
        description={`${selectedYear} 年五维反脆弱评估、被动收入覆盖率与财务自由模拟`}
      />

      <LayerCard>
        <LayerCard.Body className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <HeartPulse className={cn("size-9 shrink-0", style.text)} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className={cn(
                    "font-display text-basalt-3xl leading-none font-semibold tabular-nums",
                    style.text,
                  )}
                >
                  {totalScore}
                  <span className="text-basalt-lg font-normal text-basalt-muted-foreground">
                    /{maxScore}
                  </span>
                </p>
                <Badge tone={style.tone}>等级 {grade}</Badge>
                {scoreDiff !== null && priorYear !== null && (
                  <Badge
                    tone={scoreDiff > 0 ? "success" : scoreDiff < 0 ? "danger" : "neutral"}
                    variant="soft"
                    className="tabular-nums"
                  >
                    较 {priorYear} {scoreDiff >= 0 ? "+" : ""}
                    {scoreDiff} 分
                  </Badge>
                )}
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-basalt-sm text-basalt-muted-foreground">
                <StatusIcon className={cn("size-4", style.text)} />
                基于 {activeMonthCount} 个活跃月份 · 被动收入覆盖率{" "}
                <span className="font-medium tabular-nums text-basalt-foreground">
                  {freedom.freedomRatio.toFixed(1)}%
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-3 lg:w-[460px]">
            {radarData.map((item) => {
              const tone = item.pct >= 80 ? "success" : item.pct >= 50 ? "warning" : "danger";
              return (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-baseline justify-between text-basalt-xs">
                    <span className="text-basalt-muted-foreground">{item.dimension}</span>
                    <span className="font-medium tabular-nums">{item.pct}%</span>
                  </div>
                  <Meter
                    hideValue
                    value={item.pct}
                    tone={tone}
                    size="sm"
                    aria-label={`${item.dimension}得分率`}
                  />
                </div>
              );
            })}
          </div>
        </LayerCard.Body>
      </LayerCard>

      <div className="grid grid-cols-1 gap-basalt-layout lg:grid-cols-12">
        <SectionCard
          className="lg:col-span-5"
          title="五维归一化雷达图"
          description={
            priorYear !== null
              ? `各维度按满分归一化至 0–100%，虚线叠加 ${priorYear} 年轮廓`
              : "各维度按满分归一化至 0–100%，凹陷处即为短板"
          }
        >
          <ChartFrame
            ariaLabel={`${selectedYear} 年财务健康五维归一化雷达图`}
            summary={`综合得分 ${totalScore}/${maxScore}（${grade} 级）。${radarData.map((r) => `${r.dimension} ${r.pct}%`).join("，")}。`}
            size="h-basalt-80 w-full"
            legend={
              <div className="flex items-center justify-center gap-4 pt-2 text-basalt-xs text-basalt-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{ backgroundColor: chart.primary }}
                  />
                  {selectedYear} 年得分率
                </span>
                {priorYear !== null && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-[2px] w-3.5"
                      style={{ backgroundColor: chart.amber }}
                    />
                    {priorYear} 年对比
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-[2px] w-3.5 border-t border-dashed border-basalt-muted-foreground" />
                  100% 满分轮廓
                </span>
              </div>
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} outerRadius="74%">
                <PolarGrid className="stroke-basalt-border" />
                <PolarAngleAxis
                  dataKey="dimension"
                  tick={{ fontSize: 12, fill: "hsl(var(--basalt-foreground))" }}
                />
                <PolarRadiusAxis
                  angle={90}
                  domain={[0, 100]}
                  tickCount={5}
                  tick={{ fontSize: 10, fill: "hsl(var(--basalt-muted-foreground))" }}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    const row = active
                      ? (payload?.[0]?.payload as NormalizedRadarPoint | undefined)
                      : undefined;
                    if (!row) return null;
                    return (
                      <ChartTooltip>
                        <p className="mb-1 text-basalt-sm font-semibold">{row.dimension}</p>
                        <ChartTooltipRow
                          label={`${selectedYear} 年`}
                          color={chart.primary}
                          value={`${row.pct}% (${row.score}/${row.maxScore})`}
                        />
                        {row.priorPct !== null && row.priorScore !== null && priorYear !== null && (
                          <ChartTooltipRow
                            label={`${priorYear} 年`}
                            color={chart.amber}
                            value={`${row.priorPct}% (${row.priorScore}/${row.maxScore})`}
                          />
                        )}
                      </ChartTooltip>
                    );
                  }}
                />
                <Radar
                  name="满分轮廓"
                  dataKey="fullMark"
                  stroke="hsl(var(--basalt-muted-foreground))"
                  strokeDasharray="4 4"
                  strokeOpacity={0.45}
                  fill="none"
                  isAnimationActive={false}
                />
                {priorYear !== null && (
                  <Radar
                    name={`${priorYear} 年`}
                    dataKey="priorPct"
                    stroke={chart.amber}
                    strokeDasharray="5 3"
                    fill={chart.amber}
                    fillOpacity={0.08}
                    strokeWidth={1.75}
                    isAnimationActive={false}
                  />
                )}
                <Radar
                  name={`${selectedYear} 年`}
                  dataKey="pct"
                  stroke={chart.primary}
                  fill={chart.primary}
                  fillOpacity={0.26}
                  strokeWidth={2.25}
                  isAnimationActive={false}
                />
              </RadarChart>
            </ResponsiveContainer>
          </ChartFrame>
        </SectionCard>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
          {dimensionCards.map((dim, idx) => {
            const pct = Math.round((dim.result.score / dim.result.maxScore) * 100);
            const level = pct >= 80 ? 2 : pct >= 50 ? 1 : 0;
            const [badgeLabel, tone, iconClass] = LEVELS[level];
            return (
              <SectionCard
                key={dim.key}
                className={idx === dimensionCards.length - 1 ? "sm:col-span-2" : ""}
                icon={dim.icon}
                iconClassName={cn("size-4", iconClass)}
                title={dim.name}
                actions={
                  <div className="flex items-center gap-2">
                    <Badge tone={tone} variant="soft">
                      {badgeLabel}
                    </Badge>
                    <span className="text-basalt-sm font-medium tabular-nums text-basalt-muted-foreground">
                      {dim.result.score}/{dim.result.maxScore}
                    </span>
                  </div>
                }
                headerClassName="pb-2"
                bodyClassName="space-y-3"
              >
                <div className="space-y-1.5">
                  <Meter
                    hideValue
                    value={pct}
                    tone={tone}
                    size="md"
                    aria-label={`${dim.name}得分率`}
                  />
                  <p className="text-basalt-xs text-basalt-muted-foreground">
                    {dim.result.details.interpretation}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {dim.metrics.map((m) => (
                    <LayerCard.Well key={m.label} className="px-2.5 py-2">
                      <p className="text-basalt-xs text-basalt-muted-foreground">{m.label}</p>
                      <p className="mt-0.5 text-basalt-sm font-semibold tabular-nums text-basalt-foreground">
                        {m.value}
                      </p>
                    </LayerCard.Well>
                  ))}
                </div>
              </SectionCard>
            );
          })}
        </div>
      </div>

      <SectionRule title="财务自由与情景模拟" />

      <KpiStrip items={freedomKpis} columns={4} />

      <SectionCard
        icon={Target}
        title="月度被动收入 vs 支出与覆盖率"
        description="左轴为月被动收入柱与月支出曲线，右轴为被动覆盖率（100% 为自由线）"
      >
        <ComposedFinanceChart<MonthlyFreedomPoint>
          ariaLabel={`${selectedYear} 年月度被动收入、支出与覆盖率组合图`}
          summary={`全年被动收入 ${formatCurrencyFull(breakdown.passiveIncome)}，全年支出 ${formatCurrencyFull(totalExpense)}，整体覆盖率 ${freedom.freedomRatio.toFixed(1)}%。`}
          data={freedomSeries.points}
          xKey="month"
          series={freedomChartSeries}
          references={freedomReferences}
          shadedRange={
            freedomSeries.shadedRange ? { ...freedomSeries.shadedRange, label: "未发生" } : null
          }
          height="secondary"
        />
      </SectionCard>

      <div className="grid grid-cols-1 gap-basalt-layout lg:grid-cols-2">
        <SectionCard
          icon={TrendingDown}
          title="情景 A：削减支出模拟"
          description="测算降低生活开支对被动收入覆盖率的杠杆效应"
          bodyClassName="space-y-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between text-basalt-sm">
              <span>削减支出比例</span>
              <span className="font-semibold tabular-nums">{reductionPct}%</span>
            </div>
            <Slider
              aria-label="削减支出比例"
              min={0}
              max={80}
              step={5}
              value={[reductionPct]}
              onValueChange={([v]) => setReductionPct(v ?? 0)}
            />
          </div>
          <LayerCard.Well className="space-y-2.5 text-basalt-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-basalt-muted-foreground">调整后年支出</span>
              <span className="font-medium">{formatCurrencyFull(reduce.currentValue)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-basalt-muted-foreground">当前被动收入</span>
              <span className="font-medium text-income">
                {formatCurrencyFull(breakdown.passiveIncome)}
              </span>
            </div>
            <Meter
              hideValue
              value={Math.min(reduce.percentage, 100)}
              tone={reduce.isAchieved ? "success" : "auto"}
              size="lg"
              aria-label="削减支出后的覆盖率"
            />
            <div className="flex items-center justify-between">
              <span className="text-basalt-xs text-basalt-muted-foreground">
                覆盖率 {reduce.percentage.toFixed(1)}%
              </span>
              <Badge tone={reduce.isAchieved ? "success" : "danger"} variant="soft">
                {reduce.isAchieved
                  ? "可实现财务自由"
                  : `仍差 ${formatCurrencyFull(Math.abs(reduce.gap))}`}
              </Badge>
            </div>
          </LayerCard.Well>
        </SectionCard>

        <SectionCard
          icon={Coins}
          title="情景 B：增加被动收入模拟"
          description="测算扩大生息资产或提高收益率对自由进度的推进"
          bodyClassName="space-y-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between text-basalt-sm">
              <span>增加被动收入比例</span>
              <span className="font-semibold tabular-nums">+{increasePct}%</span>
            </div>
            <Slider
              aria-label="增加被动收入比例"
              min={0}
              max={500}
              step={10}
              value={[increasePct]}
              onValueChange={([v]) => setIncreasePct(v ?? 0)}
            />
          </div>
          <LayerCard.Well className="space-y-2.5 text-basalt-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-basalt-muted-foreground">当前年支出</span>
              <span className="font-medium">{formatCurrencyFull(totalExpense)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-basalt-muted-foreground">预计被动收入</span>
              <span className="font-medium text-income">
                {formatCurrencyFull(increase.targetValue)}
              </span>
            </div>
            <Meter
              hideValue
              value={Math.min(increase.percentage, 100)}
              tone={increase.isAchieved ? "success" : "auto"}
              size="lg"
              aria-label="增加被动收入后的覆盖率"
            />
            <div className="flex items-center justify-between">
              <span className="text-basalt-xs text-basalt-muted-foreground">
                覆盖率 {increase.percentage.toFixed(1)}%
              </span>
              <Badge tone={increase.isAchieved ? "success" : "danger"} variant="soft">
                {increase.isAchieved
                  ? "可实现财务自由"
                  : `仍差 ${formatCurrencyFull(Math.abs(increase.gap))}`}
              </Badge>
            </div>
          </LayerCard.Well>
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 gap-basalt-layout lg:grid-cols-2">
        {incomeGroups.map((group) => (
          <SectionCard
            key={group.title}
            icon={group.icon}
            iconClassName={group.iconClass}
            title={group.title}
            description={group.description}
            actions={
              <span className="font-semibold tabular-nums text-basalt-foreground">
                {formatCurrencyFull(group.total)}
              </span>
            }
          >
            {group.items.length === 0 ? (
              <p className="text-basalt-sm text-basalt-muted-foreground">{group.emptyText}</p>
            ) : (
              <div className="space-y-3">
                {group.items.map((item) => {
                  const share = group.total > 0 ? (item.amount / group.total) * 100 : 0;
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between text-basalt-sm">
                        <span className="truncate font-medium text-basalt-foreground">
                          {item.name}
                        </span>
                        <span className="shrink-0 tabular-nums text-basalt-muted-foreground">
                          {formatCurrencyFull(item.amount)} ({share.toFixed(1)}%)
                        </span>
                      </div>
                      <Meter
                        hideValue
                        value={share}
                        tone={group.tone}
                        size="sm"
                        aria-label={`${item.name}占比`}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        ))}
      </div>
    </div>
  );
}
