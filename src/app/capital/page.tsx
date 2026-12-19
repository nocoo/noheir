import { Button, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@nocoo/basalt/components/collapsible";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import {
  ArrowRight,
  BarChart3,
  Calendar,
  ChevronDown,
  Clock,
  Droplets,
  Layers,
  Percent,
  PiggyBank,
  TrendingUp,
} from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { Link, useLoaderData, useNavigate, useSearchParams } from "react-router";

import {
  AvailabilityText,
  CurrencyBadge,
  ProductBadge,
  StrategyBadge,
  TacticsBadge,
  UnitCodeBadge,
} from "@/components/shared/colored-badge";
import {
  ComposedFinanceChart,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { PortfolioTreemap, RankedBarPanel } from "@/components/shared/finance-charts";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { SectionCard, SectionRule } from "@/components/shared/ui-primitives";
import {
  buildChannelAndProductConcentration,
  buildDeploymentRate,
  buildIdleUnits,
  buildLiquidityLadderChartData,
  buildStrategyAvailabilityMatrix,
  buildTotalAssetsByCurrency,
  buildWeightedExpectedYield,
  type LiquidityLadderPoint,
  type StrategyAvailabilityRow,
} from "@/domain/assets/capital-dashboard";
import { buildUpcomingUnits, type UpcomingUnit } from "@/domain/assets/liquidity-ladder";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { formatCurrencyFull, formatCurrencyK, formatMoney } from "@/lib/chart-config";
import { buildPortfolioTreemapData } from "@/lib/chart-transforms";
import { chart, strategyColor } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";

export async function capitalLoader() {
  const result = await workerDbClient.listUnits({ with_products: true });
  const units = result.units.map((raw) => toUnitDisplayInfo(raw as Record<string, unknown>));
  return { units };
}

const UPCOMING_COLUMNS: DataTableColumn<UpcomingUnit>[] = [
  {
    id: "unitCode",
    header: "编号",
    sortValue: (u) => u.unitCode,
    accessor: (u) => (
      <Link to={`/capital/units?q=${encodeURIComponent(u.unitCode)}`}>
        <UnitCodeBadge unitCode={u.unitCode} />
      </Link>
    ),
  },
  {
    id: "strategy",
    header: "策略 / 战术",
    sortValue: (u) => u.strategy,
    accessor: (u) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <StrategyBadge strategy={u.strategy} />
        <TacticsBadge tactics={u.tactics} />
      </div>
    ),
  },
  {
    id: "product",
    header: "产品",
    sortValue: (u) => u.productName ?? "",
    accessor: (u) =>
      u.productName ? (
        <Link to={`/capital/products?q=${encodeURIComponent(u.productName)}`}>
          <ProductBadge productName={u.productName} category={u.productCategory} />
        </Link>
      ) : (
        <span className="text-basalt-muted-foreground">—</span>
      ),
  },
  {
    id: "amount",
    header: "金额",
    textAlign: "end",
    sortValue: (u) => u.amount,
    accessor: (u) => (
      <span className="font-medium tabular-nums">
        {formatMoney(u.amount, u.currency)}
        {u.currency !== "CNY" && (
          <CurrencyBadge currency={u.currency} className="ml-1 text-basalt-xs font-normal" />
        )}
      </span>
    ),
  },
  {
    id: "availableDate",
    header: "解禁日",
    sortValue: (u) => u.availableDate,
    accessor: (u) => (
      <span className="tabular-nums text-basalt-muted-foreground">{u.availableDate}</span>
    ),
  },
  {
    id: "countdown",
    header: "倒计时",
    textAlign: "end",
    sortValue: (u) => u.daysUntilAvailable,
    accessor: (u) => <AvailabilityText days={u.daysUntilAvailable} dateOnly />,
  },
];

export default function CapitalOverviewPage() {
  const { units } = useLoaderData<typeof capitalLoader>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab = rawTab === "ladder" || rawTab === "concentration" ? rawTab : "structure";
  const [collapsedMonths, setCollapsedMonths] = useState<Set<string>>(() => new Set());

  const setTab = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next === "structure") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params, { replace: true });
  };

  const toggleMonth = (key: string) =>
    setCollapsedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const cnyUnits = useMemo(() => units.filter((u) => u.currency === "CNY"), [units]);
  const totalsByCurrency = useMemo(() => buildTotalAssetsByCurrency(units), [units]);
  const totalCny = totalsByCurrency.CNY;
  const idleCnyUnits = useMemo(() => buildIdleUnits(cnyUnits), [cnyUnits]);
  const idleCnyTotal = idleCnyUnits.reduce((s, u) => s + u.amount, 0);
  const deploymentRate = buildDeploymentRate({
    total_assets: totalCny,
    invested_amount: Math.max(0, totalCny - idleCnyTotal),
  });
  const yieldSummary = useMemo(() => buildWeightedExpectedYield(units), [units]);

  const alreadyAvailableCny = useMemo(
    () =>
      cnyUnits
        .filter((u) => u.status === "已成立" && (u.isAvailable || !u.product))
        .reduce((s, u) => s + u.amount, 0),
    [cnyUnits],
  );
  const maturing30dCny = useMemo(
    () =>
      cnyUnits
        .filter(
          (u) =>
            u.status === "已成立" &&
            !u.isAvailable &&
            u.product != null &&
            u.daysUntilAvailable != null &&
            u.daysUntilAvailable >= 0 &&
            u.daysUntilAvailable <= 30,
        )
        .reduce((s, u) => s + u.amount, 0),
    [cnyUnits],
  );

  const strategyMatrix = useMemo(() => buildStrategyAvailabilityMatrix(units), [units]);
  const treemap = useMemo(() => buildPortfolioTreemapData(units, "CNY"), [units]);
  const ladder = useMemo(() => buildLiquidityLadderChartData(units, 24), [units]);
  const upcomingUnits = useMemo(() => buildUpcomingUnits(units, 24), [units]);
  const concentration = useMemo(() => buildChannelAndProductConcentration(units), [units]);

  const sortedUpcomingMonths = useMemo(() => {
    const map = new Map<string, { monthLabel: string; units: UpcomingUnit[] }>();
    for (const u of upcomingUnits) {
      const entry = map.get(u.monthKey) ?? { monthLabel: u.monthLabel, units: [] };
      entry.units.push(u);
      map.set(u.monthKey, entry);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [upcomingUnits]);

  const foreignCurrencies = (["USD", "HKD"] as const).filter((c) => totalsByCurrency[c] > 0);

  const kpis: KpiItem[] = [
    {
      title: "CNY 已成立资金",
      value: formatCurrencyFull(totalCny),
      icon: BarChart3,
      variant: "primary",
      subtitle:
        foreignCurrencies.length > 0
          ? `另含 ${foreignCurrencies.map((c) => formatMoney(totalsByCurrency[c], c)).join(" · ")}`
          : `${cnyUnits.filter((u) => u.status === "已成立").length} 个已成立单元`,
    },
    {
      title: "资金配置率",
      value: `${deploymentRate.toFixed(1)}%`,
      icon: Percent,
      variant: deploymentRate >= 85 ? "income" : deploymentRate >= 70 ? "warning" : "expense",
      subtitle: `待配置/现金+ ${formatCurrencyK(idleCnyTotal)} (${idleCnyUnits.length} 单元)`,
    },
    {
      title: "30 天内可用",
      value: formatCurrencyFull(alreadyAvailableCny + maturing30dCny),
      icon: Clock,
      variant: "neutral",
      subtitle: `已可用 ${formatCurrencyK(alreadyAvailableCny)} · 30d内解锁 ${formatCurrencyK(maturing30dCny)}`,
    },
    {
      title: "加权预期年化",
      value:
        yieldSummary.weightedYieldPct != null
          ? `${yieldSummary.weightedYieldPct.toFixed(2)}%`
          : "—",
      icon: TrendingUp,
      variant: "income",
      subtitle:
        yieldSummary.coveredAmount > 0
          ? `预计年息 ${formatCurrencyK(yieldSummary.annualizedYieldYuan)} (覆盖 ${formatCurrencyK(yieldSummary.coveredAmount)})`
          : "配置产品年化后自动加权",
    },
  ];

  const matrixSeries: ComposedSeries<StrategyAvailabilityRow>[] = [
    { key: "available", label: "已可用/待投", kind: "bar", color: chart.green, stackId: "avail" },
    { key: "within30", label: "30天内", kind: "bar", color: chart.amber, stackId: "avail" },
    { key: "within90", label: "31-90天", kind: "bar", color: chart.sky, stackId: "avail" },
    { key: "over90", label: "90天以上", kind: "bar", color: chart.indigo, stackId: "avail" },
    { key: "unknown", label: "未知期限", kind: "bar", color: chart.gray, stackId: "avail" },
  ];

  const ladderSeries: ComposedSeries<LiquidityLadderPoint>[] = [
    ...ladder.strategies.map((s) => ({
      key: s,
      label: s,
      kind: "bar" as const,
      color: strategyColor(s),
      axis: "left" as const,
      stackId: "ladder",
    })),
    {
      key: "cumulativeAvailable",
      label: "累计可用资金",
      kind: "line",
      color: chart.primary,
      axis: "right",
      format: "money",
      strokeWidth: 2.25,
    },
  ];

  const hhiTone = (level: "分散" | "适中" | "集中") =>
    level === "分散" ? "success" : level === "适中" ? "warning" : "danger";

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="资金总览"
        description="已成立存量资金的策略结构、24 个月到期阶梯与集中度诊断（CNY 口径，外币独立列示）"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/capital/units">
                资金单元
                <ArrowRight className="ml-1 size-3.5" />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/capital/products">
                产品目录
                <ArrowRight className="ml-1 size-3.5" />
              </Link>
            </Button>
          </div>
        }
      />

      <KpiStrip items={kpis} columns={4} />

      {foreignCurrencies.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {foreignCurrencies.map((cur) => (
            <LayerCard key={cur}>
              <LayerCard.Body className="flex items-center justify-between py-2.5">
                <div className="flex items-center gap-2">
                  <CurrencyBadge currency={cur} />
                  <span className="text-basalt-xs text-basalt-muted-foreground">
                    独立外币存量（不折算入 CNY）
                  </span>
                </div>
                <span className="font-display text-basalt-base font-semibold tabular-nums">
                  {formatMoney(totalsByCurrency[cur], cur)}
                </span>
              </LayerCard.Body>
            </LayerCard>
          ))}
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setTab} className="space-y-basalt-layout">
        <TabsList>
          <TabsTrigger value="structure">配置与结构</TabsTrigger>
          <TabsTrigger value="ladder">到期阶梯</TabsTrigger>
          <TabsTrigger value="concentration">集中度分析</TabsTrigger>
        </TabsList>

        <TabsContent value="structure" className="space-y-basalt-layout">
          <div className="grid grid-cols-1 gap-basalt-layout lg:grid-cols-12">
            <SectionCard
              className="lg:col-span-5"
              icon={BarChart3}
              title="策略 × 可用性结构"
              description="各策略按解禁周期堆叠（CNY），直观区分锁定与流动头寸"
            >
              <ComposedFinanceChart<StrategyAvailabilityRow>
                ariaLabel="各策略按可用性周期堆叠图"
                summary={`共 ${strategyMatrix.length} 个策略，最大策略为 ${strategyMatrix[0]?.strategy ?? "无"}。`}
                data={strategyMatrix}
                xKey="strategy"
                series={matrixSeries}
                leftFormat="money"
                height="primary"
                xAngle={-25}
                emptyTitle="暂无已成立 CNY 资金单元"
              />
            </SectionCard>

            <SectionCard
              className="lg:col-span-7"
              icon={Layers}
              title="策略 → 产品矩形树图"
              description="面积表示 CNY 资金规模，块内显示占比与产品预期年化"
            >
              <PortfolioTreemap
                ariaLabel="策略至产品资金配置矩形树图"
                summary={`总计 ${formatCurrencyFull(treemap.total)}，分布在 ${treemap.groups.length} 个策略中。`}
                groups={treemap.groups}
              />
            </SectionCard>
          </div>

          <SectionCard
            icon={PiggyBank}
            title={`待配置与现金+单元 (${idleCnyUnits.length})`}
            description="未配置产品或停留在现金+的已成立 CNY 单元，建议按流动性计划再配置"
            actions={
              <Button variant="ghost" size="sm" asChild>
                <Link to="/capital/units?preset=idle">
                  全部待配置
                  <ArrowRight className="ml-1 size-3.5" />
                </Link>
              </Button>
            }
          >
            {idleCnyUnits.length === 0 ? (
              <p className="text-basalt-sm text-basalt-muted-foreground">
                当前所有已成立 CNY 资金单元均已配置至目标产品。
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {idleCnyUnits.slice(0, 9).map((u) => (
                  <Link
                    key={u.id}
                    to={`/capital/units?q=${encodeURIComponent(u.unitCode)}`}
                    className="flex items-center justify-between gap-2 rounded-basalt-md border border-basalt-border p-3 transition-colors hover:bg-basalt-secondary/50"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <UnitCodeBadge unitCode={u.unitCode} />
                        <Badge tone="warning" variant="soft">
                          {u.product ? "待再配置" : "待投放"}
                        </Badge>
                      </div>
                      <p className="truncate text-basalt-xs text-basalt-muted-foreground">
                        {u.strategy} · {u.product?.name ?? "未投放产品"}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-basalt-foreground">
                      {formatMoney(u.amount, u.currency)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="ladder" className="space-y-basalt-layout">
          <KpiStrip
            columns={3}
            items={[
              {
                title: "未来 12 个月到期",
                value: formatCurrencyFull(ladder.total12m),
                icon: Droplets,
                variant: "income",
                subtitle: "CNY 口径已配置到期单元",
              },
              {
                title: "月均到期资金",
                value: formatCurrencyFull(ladder.avgMonth),
                icon: Calendar,
                variant: "neutral",
                subtitle: `当前已可用基数 ${formatCurrencyK(ladder.baseAvailable)}`,
              },
              {
                title: "到期峰值月份",
                value: ladder.peakMonth ? formatCurrencyFull(ladder.peakAmount) : "—",
                icon: BarChart3,
                variant: "warning",
                subtitle: ladder.peakMonth
                  ? `峰值落在 ${ladder.peakMonth}`
                  : "未来 12 个月无到期峰值",
              },
            ]}
          />

          <SectionCard
            icon={Droplets}
            title="未来 24 个月到期阶梯与累计可用曲线"
            description="左轴按策略堆叠月度到期金额，右轴为叠加当前已可用资金后的累计可用曲线；点击柱条跳转查看对应单元"
          >
            <ComposedFinanceChart<LiquidityLadderPoint>
              ariaLabel="未来 24 个月资金到期阶梯与累计可用曲线"
              summary={`未来 12 个月累计到期 ${formatCurrencyFull(ladder.total12m)}，峰值月为 ${ladder.peakMonth || "无"}。`}
              data={ladder.strategies.length > 0 ? ladder.points : []}
              xKey="month"
              series={ladderSeries}
              leftFormat="money"
              rightFormat="money"
              height="primary"
              xAngle={-35}
              emptyTitle="暂无未来 24 个月到期数据"
              emptyDescription="已成立且处于锁定期的资金单元将自动展示于此"
              onPointClick={(row) =>
                navigate(`/capital/units?availabilityMonth=${encodeURIComponent(row.monthKey)}`)
              }
              tooltipFooter={(row) => (
                <div className="flex items-center justify-between gap-4">
                  <span>
                    当月到期:{" "}
                    <strong className="tabular-nums text-basalt-foreground">
                      {formatCurrencyFull(row.monthTotal)}
                    </strong>
                  </span>
                  <span className="tabular-nums">{row.unitCount} 个单元</span>
                </div>
              )}
            />
          </SectionCard>

          <SectionRule title={`即将解禁单元明细 (${upcomingUnits.length})`} />

          {sortedUpcomingMonths.length === 0 ? (
            <LayerCard>
              <LayerCard.Body className="py-10">
                <Empty title="暂无即将解禁的资金单元" />
              </LayerCard.Body>
            </LayerCard>
          ) : (
            <div className="space-y-3">
              {sortedUpcomingMonths.map(([monthKey, monthData]) => {
                const totalsByCur = new Map<string, number>();
                for (const u of monthData.units) {
                  totalsByCur.set(u.currency, (totalsByCur.get(u.currency) ?? 0) + u.amount);
                }
                const summaryText = [...totalsByCur.entries()]
                  .map(([cur, amt]) => formatMoney(amt, cur))
                  .join(" + ");
                const isCollapsed = collapsedMonths.has(monthKey);
                return (
                  <Collapsible
                    key={monthKey}
                    open={!isCollapsed}
                    onOpenChange={() => toggleMonth(monthKey)}
                  >
                    <LayerCard>
                      <LayerCard.Header className="py-2">
                        <CollapsibleTrigger asChild>
                          <Button variant="ghost" className="w-full justify-between px-1">
                            <span className="flex items-center gap-2 font-semibold">
                              <ChevronDown
                                className={cn(
                                  "size-4 transition-transform duration-150",
                                  isCollapsed && "-rotate-90",
                                )}
                              />
                              {monthData.monthLabel}
                            </span>
                            <span className="text-basalt-sm tabular-nums text-basalt-muted-foreground">
                              {monthData.units.length} 个单元 · {summaryText}
                            </span>
                          </Button>
                        </CollapsibleTrigger>
                      </LayerCard.Header>
                      <CollapsibleContent unstyled>
                        <LayerCard.Body className="p-0">
                          <FinanceDataTable
                            aria-label={`${monthData.monthLabel} 到期资金单元`}
                            data={monthData.units}
                            columns={UPCOMING_COLUMNS}
                            getRowId={(u) => u.id}
                            pageSize={20}
                          />
                        </LayerCard.Body>
                      </CollapsibleContent>
                    </LayerCard>
                  </Collapsible>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="concentration" className="space-y-basalt-layout">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <LayerCard>
              <LayerCard.Body className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-basalt-sm text-basalt-muted-foreground">渠道集中度 (HHI)</p>
                  <p className="mt-1 font-display text-basalt-3xl font-semibold tabular-nums">
                    {concentration.channelHhi.hhi.toFixed(2)}
                  </p>
                  <p className="mt-1 text-basalt-xs tabular-nums text-basalt-muted-foreground">
                    Top1 占 {concentration.channelHhi.top1Share.toFixed(1)}% · Top3 占{" "}
                    {concentration.channelHhi.top3Share.toFixed(1)}%
                  </p>
                </div>
                <Badge tone={hhiTone(concentration.channelHhi.level)} variant="soft">
                  {concentration.channelHhi.level}
                </Badge>
              </LayerCard.Body>
            </LayerCard>

            <LayerCard>
              <LayerCard.Body className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-basalt-sm text-basalt-muted-foreground">产品集中度 (HHI)</p>
                  <p className="mt-1 font-display text-basalt-3xl font-semibold tabular-nums">
                    {concentration.productHhi.hhi.toFixed(2)}
                  </p>
                  <p className="mt-1 text-basalt-xs tabular-nums text-basalt-muted-foreground">
                    Top1 占 {concentration.productHhi.top1Share.toFixed(1)}% · Top3 占{" "}
                    {concentration.productHhi.top3Share.toFixed(1)}%
                  </p>
                </div>
                <Badge tone={hhiTone(concentration.productHhi.level)} variant="soft">
                  {concentration.productHhi.level}
                </Badge>
              </LayerCard.Body>
            </LayerCard>
          </div>

          <div className="grid grid-cols-1 gap-basalt-layout lg:grid-cols-2">
            <SectionCard title="渠道规模排行" description="已成立 CNY 资金按托管渠道聚合">
              <RankedBarPanel
                ariaLabel="资金托管渠道规模排行"
                data={concentration.channels.slice(0, 10)}
                height="h-basalt-80 w-full"
              />
            </SectionCard>

            <SectionCard title="产品规模排行" description="已成立 CNY 资金按具体金融产品聚合">
              <RankedBarPanel
                ariaLabel="金融产品资金规模排行"
                data={concentration.products.slice(0, 10)}
                height="h-basalt-80 w-full"
              />
            </SectionCard>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
