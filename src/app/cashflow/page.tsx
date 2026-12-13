import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { ResponsiveMasterDetail } from "@nocoo/basalt/components/responsive-master-detail";
import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import {
  ArrowRightLeft,
  Calendar,
  List,
  Percent,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { useLoaderData, useSearchParams } from "react-router";
import {
  ComposedFinanceChart,
  type ComposedReference,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { FlowSankeyChart, RankedBarPanel } from "@/components/shared/finance-charts";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { SectionCard, SectionRule } from "@/components/shared/ui-primitives";
import { UrlFilterBar } from "@/components/shared/url-filter-bar";
import {
  buildCashflowMonthlySeries,
  buildCategoryMonthlyMiniSeries,
  type CashflowMonthPoint,
  type CashflowType,
  type CategoryMiniPoint,
} from "@/domain/dashboard/cashflow";
import { buildYoYDelta } from "@/domain/dashboard/cockpit";
import { buildFilteredTransactions, buildTopTransactions } from "@/domain/dashboard/metrics";
import type { DomainTransaction } from "@/domain/types";
import { buildAccountData, buildCategoryData } from "@/lib/category-builders";
import { formatCurrencyFull, formatCurrencyK, formatMoney } from "@/lib/chart-config";
import { buildFlowSankeyData } from "@/lib/chart-transforms";
import { chart, getChartColor } from "@/lib/palette";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";

export async function cashflowLoader({ request }: { request: Request }) {
  const { selectedYear, availableYears } = await resolveSelectedYear(request);
  const priorYear = availableYears.includes(selectedYear - 1) ? selectedYear - 1 : null;

  const [summary, priorSummary, transactions, flowData] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    priorYear !== null ? workerDbClient.getYearlySummary(priorYear, "CNY") : Promise.resolve(null),
    loadCnyTransactions(selectedYear),
    workerDbClient.getFlowSummary(selectedYear, "CNY"),
  ]);

  return {
    selectedYear,
    priorYear,
    transactions,
    monthlyData: summaryToMonthlyData(summary.months),
    priorTotals: priorSummary
      ? { income: priorSummary.totals.income / 100, expense: priorSummary.totals.expense / 100 }
      : null,
    flowData,
  };
}

export default function CashflowPage() {
  const { selectedYear, priorTotals, transactions, monthlyData, flowData } =
    useLoaderData<typeof cashflowLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const type: CashflowType = searchParams.get("type") === "income" ? "income" : "expense";
  const isIncome = type === "income";
  const word = isIncome ? "收入" : "支出";
  const accentColor = isIncome ? "var(--color-income)" : "var(--color-expense)";
  const accentVariant = isIncome ? "income" : "expense";
  const TypeIcon = isIncome ? TrendingUp : TrendingDown;

  const [dimension, setDimension] = useState<"category" | "account">("category");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [tableQuery, setTableQuery] = useState("");

  const setType = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next === "income") params.set("type", "income");
    else params.delete("type");
    setSearchParams(params, { replace: true });
    setSelectedName(null);
    setDetailOpen(false);
  };

  const filtered = useMemo(
    () => buildFilteredTransactions(transactions, type),
    [transactions, type],
  );
  const series = useMemo(
    () => buildCashflowMonthlySeries(transactions, monthlyData, type, 5),
    [transactions, monthlyData, type],
  );
  const { detailList } = useMemo(
    () => buildCategoryData(filtered, series.totalAmount),
    [filtered, series.totalAmount],
  );
  const accountData = useMemo(
    () => buildAccountData(filtered, series.totalAmount, 12),
    [filtered, series.totalAmount],
  );
  const sankey = useMemo(
    () =>
      buildFlowSankeyData(flowData.account_to_category, flowData.category_to_subcategory, type, 16),
    [flowData, type],
  );
  const top20 = useMemo(() => buildTopTransactions(filtered, 20), [filtered]);

  const rankedItems = useMemo(
    () =>
      dimension === "category"
        ? detailList.map((d) => ({
            name: d.primary,
            value: d.total,
            percentage: d.percentage,
          }))
        : accountData.map((a) => ({
            name: a.name,
            value: a.value,
            percentage: a.percentage,
          })),
    [dimension, detailList, accountData],
  );

  // Keep a valid desktop default selection when switching type/dimension/year
  const effectiveSelected =
    selectedName && rankedItems.some((item) => item.name === selectedName)
      ? selectedName
      : (rankedItems[0]?.name ?? null);

  const selectedCategoryDetail = useMemo(
    () =>
      dimension === "category" && effectiveSelected
        ? (detailList.find((d) => d.primary === effectiveSelected) ?? null)
        : null,
    [dimension, effectiveSelected, detailList],
  );

  const categoryMiniData = useMemo(
    () =>
      selectedCategoryDetail
        ? buildCategoryMonthlyMiniSeries(
            transactions,
            monthlyData,
            selectedCategoryDetail.primary,
            type,
          )
        : [],
    [selectedCategoryDetail, transactions, monthlyData, type],
  );

  const selectedAccountDetail = useMemo(() => {
    if (dimension !== "account" || !effectiveSelected) return null;
    const txs =
      effectiveSelected === "其他"
        ? filtered.filter((t) => !accountData.slice(0, 12).some((a) => a.name === t.account))
        : filtered.filter((t) => t.account === effectiveSelected);
    const total = txs.reduce((s, t) => s + t.amount, 0);
    const byCat = new Map<string, number>();
    for (const t of txs)
      byCat.set(t.primaryCategory, (byCat.get(t.primaryCategory) ?? 0) + t.amount);
    return {
      name: effectiveSelected,
      total,
      share: series.totalAmount > 0 ? (total / series.totalAmount) * 100 : 0,
      count: txs.length,
      categories: [...byCat.entries()]
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  }, [dimension, effectiveSelected, filtered, accountData, series.totalAmount]);

  const yoyDelta = buildYoYDelta(
    series.totalAmount,
    priorTotals ? (isIncome ? priorTotals.income : priorTotals.expense) : null,
    { invertTone: !isIncome },
  );

  const kpiItems: KpiItem[] = [
    {
      title: `总${word}`,
      value: formatCurrencyFull(series.totalAmount),
      icon: TypeIcon,
      variant: accentVariant,
      ...(yoyDelta ? { delta: yoyDelta } : {}),
      sparkline: series.sparkline,
    },
    {
      title: `月均${word}`,
      value: formatCurrencyFull(Math.round(series.avgMonthly)),
      icon: Calendar,
      variant: accentVariant,
      subtitle: `${series.activeMonths.length} 个活跃月份`,
    },
    {
      title: `${word}笔数`,
      value: `${filtered.length} 笔`,
      icon: Wallet,
      variant: "primary",
      subtitle: `笔均 ${formatCurrencyFull(filtered.length ? series.totalAmount / filtered.length : 0)}`,
    },
    {
      title: "首位分类占比",
      value: series.topCategory ? `${series.topCategory.share.toFixed(1)}%` : "—",
      icon: Percent,
      variant: "neutral",
      subtitle: series.topCategory
        ? `${series.topCategory.name} (${formatCurrencyK(series.topCategory.amount)})`
        : "暂无数据",
    },
  ];

  const mainSeries: ComposedSeries<CashflowMonthPoint>[] = [
    ...series.categories.map((cat, idx) => ({
      key: cat.key,
      label: cat.label,
      kind: "bar" as const,
      color: getChartColor(idx),
      axis: "left" as const,
      stackId: "cat",
    })),
    {
      key: "opposite",
      label: isIncome ? "月支出对照" : "月收入对照",
      kind: "line",
      color: isIncome ? "var(--color-expense)" : "var(--color-income)",
      axis: "left",
      dashed: true,
      opacity: 0.7,
      strokeWidth: 1.75,
    },
    {
      key: "ytd",
      label: `累计${word}`,
      kind: "line",
      color: chart.primary,
      axis: "right",
      format: "money",
      strokeWidth: 2.25,
    },
  ];

  const mainReferences: ComposedReference[] =
    series.activeMonths.length > 0
      ? [
          {
            axis: "left",
            y: series.avgMonthly,
            label: `月均 ${formatCurrencyK(series.avgMonthly)}`,
            color: accentColor,
            position: "insideTopRight",
          },
        ]
      : [];

  const topColumns: DataTableColumn<DomainTransaction>[] = [
    {
      id: "date",
      header: "日期",
      sortValue: (row) => row.date,
      accessor: (row) => (
        <span className="tabular-nums text-basalt-muted-foreground">{row.date}</span>
      ),
      width: 112,
    },
    {
      id: "category",
      header: "分类",
      sortValue: (row) => row.primaryCategory,
      filterValue: (row) =>
        `${row.primaryCategory} ${row.secondaryCategory ?? ""} ${row.tertiaryCategory}`,
      accessor: (row) => (
        <span className="font-medium text-basalt-foreground">
          {row.primaryCategory}
          {row.secondaryCategory ? (
            <span className="text-basalt-muted-foreground"> / {row.secondaryCategory}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "account",
      header: "账户",
      sortValue: (row) => row.account,
      filterValue: (row) => row.account,
      accessor: (row) => <span className="text-basalt-muted-foreground">{row.account}</span>,
    },
    {
      id: "note",
      header: "备注",
      sortable: false,
      filterValue: (row) => row.note ?? row.tertiaryCategory ?? "",
      accessor: (row) => (
        <span className="block max-w-[260px] truncate text-basalt-muted-foreground">
          {row.note || row.tertiaryCategory || "—"}
        </span>
      ),
    },
    {
      id: "amount",
      header: "金额",
      textAlign: "end",
      sortValue: (row) => row.amount,
      accessor: (row) => (
        <span className={`font-semibold tabular-nums ${isIncome ? "text-income" : "text-expense"}`}>
          {formatMoney(row.amount, row.currency)}
        </span>
      ),
    },
  ];

  const headerControl = (
    <SegmentControl
      value={type}
      onValueChange={setType}
      aria-label="收支方向切换"
      options={[
        { value: "expense", label: "支出" },
        { value: "income", label: "收入" },
      ]}
    />
  );

  if (filtered.length === 0) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader
          title="收支分析"
          description={`${selectedYear} 年${word}结构、资金流向与大额流水`}
          actions={headerControl}
        />
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty
              title={`暂无 ${selectedYear} 年${word}数据`}
              description="切换年份或收支方向，或导入账单数据后查看"
            />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="收支分析"
        description={`${selectedYear} 年${word}趋势、分类堆叠、资金流向与大额流水`}
        actions={headerControl}
      />

      <KpiStrip items={kpiItems} columns={4} />

      <SectionCard
        icon={TypeIcon}
        title={`月度${word}分类堆叠与累计趋势`}
        description={`左轴按 Top 5 分类堆叠月度${word}并叠加${isIncome ? "支出" : "收入"}虚线对照，右轴为 YTD 累计${word}`}
      >
        <ComposedFinanceChart<CashflowMonthPoint>
          ariaLabel={`${selectedYear} 年月度${word}分类堆叠与累计趋势图`}
          summary={`${selectedYear} 年总${word} ${formatCurrencyFull(series.totalAmount)}，月均 ${formatCurrencyFull(Math.round(series.avgMonthly))}。`}
          data={series.points}
          xKey="month"
          series={mainSeries}
          references={mainReferences}
          leftFormat="money"
          rightFormat="money"
          shadedRange={series.shadedRange ? { ...series.shadedRange, label: "未发生" } : null}
          tooltipFooter={(row) => (
            <div className="flex items-center justify-between gap-4">
              <span>
                当月总{word}:{" "}
                <strong className="tabular-nums text-basalt-foreground">
                  {row.total != null ? formatCurrencyFull(row.total) : "—"}
                </strong>
              </span>
              {row.opposite != null && (
                <span className="tabular-nums">
                  当月{isIncome ? "支出" : "收入"}: {formatCurrencyFull(row.opposite)}
                </span>
              )}
            </div>
          )}
        />
      </SectionCard>

      <SectionRule title="资金流向" />

      <SectionCard
        icon={ArrowRightLeft}
        title={`${word}三层流向桑基图`}
        description="账户 → 一级分类 → 二级分类资金流向（悬停查看路径金额与占比）"
      >
        <FlowSankeyChart
          ariaLabel={`${selectedYear} 年${word}资金流向桑基图`}
          summary={`共展示 ${sankey.nodes.length} 个节点与 ${sankey.links.length} 条流向路径。`}
          nodes={sankey.nodes}
          links={sankey.links}
          total={sankey.total}
        />
      </SectionCard>

      <SectionRule title="分类与账户明细" />

      <ResponsiveMasterDetail
        label={`${word}分布与明细`}
        listLabel="分类或账户排行"
        detailLabel="选中项明细"
        backLabel="返回排行"
        detailOpen={detailOpen}
        onDetailOpenChange={setDetailOpen}
        selectedId={effectiveSelected}
        list={
          <SectionCard
            title={dimension === "category" ? `${word}分类排行` : `${word}账户排行`}
            description="点击柱条查看右侧子分类与月度趋势"
            actions={
              <SegmentControl
                value={dimension}
                onValueChange={(v) => {
                  setDimension(v === "account" ? "account" : "category");
                  setSelectedName(null);
                  setDetailOpen(false);
                }}
                aria-label="排行维度切换"
                options={[
                  { value: "category", label: "按分类" },
                  { value: "account", label: "按账户" },
                ]}
              />
            }
          >
            <RankedBarPanel
              ariaLabel={`${selectedYear} 年${word}${dimension === "category" ? "分类" : "账户"}排行`}
              data={rankedItems.slice(0, 12)}
              selectedName={effectiveSelected}
              {...(dimension === "account" ? { singleColor: accentColor } : {})}
              onSelect={(name) => {
                setSelectedName(name);
                setDetailOpen(true);
              }}
              height="h-basalt-80 w-full"
            />
          </SectionCard>
        }
        empty={
          <LayerCard>
            <LayerCard.Body className="py-12">
              <Empty title="选择左侧分类或账户" description="点击任一条形柱查看明细构成" />
            </LayerCard.Body>
          </LayerCard>
        }
      >
        {selectedCategoryDetail ? (
          <SectionCard
            title={selectedCategoryDetail.primary}
            description={`占全年总${word} ${selectedCategoryDetail.percentage.toFixed(1)}% · 共 ${selectedCategoryDetail.secondaryCategories.length} 个二级分类`}
            actions={
              <Badge tone={isIncome ? "success" : "danger"} variant="soft" className="tabular-nums">
                {formatCurrencyFull(selectedCategoryDetail.total)}
              </Badge>
            }
            bodyClassName="space-y-4"
          >
            <ComposedFinanceChart<CategoryMiniPoint>
              ariaLabel={`${selectedCategoryDetail.primary} 月度趋势`}
              data={categoryMiniData}
              xKey="month"
              height="mini"
              series={[
                {
                  key: "amount",
                  label: selectedCategoryDetail.primary,
                  kind: "bar",
                  color: accentColor,
                },
              ]}
            />

            <div className="space-y-3">
              {selectedCategoryDetail.secondaryCategories.map((sec) => {
                const secShare =
                  selectedCategoryDetail.total > 0
                    ? (sec.total / selectedCategoryDetail.total) * 100
                    : 0;
                return (
                  <div key={sec.name || "_none"} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-basalt-sm">
                      <span className="truncate font-medium text-basalt-foreground">
                        {sec.name || "未细分"}
                      </span>
                      <span className="shrink-0 tabular-nums text-basalt-muted-foreground">
                        {formatCurrencyFull(sec.total)} ({secShare.toFixed(1)}%)
                      </span>
                    </div>
                    <Meter
                      hideValue
                      value={secShare}
                      tone={isIncome ? "success" : "default"}
                      size="sm"
                      aria-label={`${sec.name || "未细分"}占比`}
                    />
                    {sec.tertiaryList.length > 1 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {sec.tertiaryList.slice(0, 6).map((ter) => (
                          <Badge
                            key={ter.name}
                            tone="neutral"
                            variant="soft"
                            className="tabular-nums"
                          >
                            {ter.name} {formatCurrencyK(ter.total)}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SectionCard>
        ) : selectedAccountDetail ? (
          <SectionCard
            title={selectedAccountDetail.name}
            description={`占全年总${word} ${selectedAccountDetail.share.toFixed(1)}% · 共 ${selectedAccountDetail.count} 笔`}
            actions={
              <Badge tone={isIncome ? "success" : "danger"} variant="soft" className="tabular-nums">
                {formatCurrencyFull(selectedAccountDetail.total)}
              </Badge>
            }
            bodyClassName="space-y-3"
          >
            {selectedAccountDetail.categories.map((cat) => {
              const share =
                selectedAccountDetail.total > 0
                  ? (cat.amount / selectedAccountDetail.total) * 100
                  : 0;
              return (
                <div key={cat.name} className="space-y-1">
                  <div className="flex items-center justify-between text-basalt-sm">
                    <span className="font-medium text-basalt-foreground">{cat.name}</span>
                    <span className="tabular-nums text-basalt-muted-foreground">
                      {formatCurrencyFull(cat.amount)} ({share.toFixed(1)}%)
                    </span>
                  </div>
                  <Meter
                    hideValue
                    value={share}
                    tone={isIncome ? "success" : "default"}
                    size="sm"
                    aria-label={`${cat.name}占比`}
                  />
                </div>
              );
            })}
          </SectionCard>
        ) : null}
      </ResponsiveMasterDetail>

      <SectionRule title={`大额${word} Top 20`} />

      <SectionCard
        icon={List}
        title={`单笔大额${word} Top 20`}
        description="支持按分类、账户或备注快速过滤与列排序"
        actions={
          <UrlFilterBar
            label={`筛选大额${word}`}
            search={tableQuery}
            onSearchChange={setTableQuery}
            searchPlaceholder="筛选分类、账户或备注..."
            active={tableQuery.length > 0}
            onClear={() => setTableQuery("")}
          />
        }
        bodyClassName="p-0"
      >
        <FinanceDataTable
          aria-label={`单笔大额${word}表`}
          data={top20}
          columns={topColumns}
          filter={tableQuery}
          getRowId={(row) => row.id}
          pageSize={10}
          emptyTitle={`暂无匹配的${word}记录`}
        />
      </SectionCard>
    </div>
  );
}
