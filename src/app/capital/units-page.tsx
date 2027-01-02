import { Badge, Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import { Tooltip, TooltipContent, TooltipTrigger } from "@nocoo/basalt/components/tooltip";
import {
  AlertTriangle,
  Clock,
  Coins,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
  Zap,
} from "@nocoo/basalt/icons";
import { useMemo, useRef, useState } from "react";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";

import { deleteUnit } from "@/app/actions";
import { UnitDetailSheet } from "@/components/capital/unit-detail-sheet";
import { type SerializedUnit, UnitEditor } from "@/components/capital/unit-editor";
import { UnitTooltip } from "@/components/capital/unit-tooltip";
import {
  AvailabilityText,
  CurrencyBadge,
  ProductBadge,
  StatusBadge,
  StrategyBadge,
  TacticsBadge,
  UnitCodeBadge,
} from "@/components/shared/colored-badge";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { IconBtn, SectionCard, SelectField, useRunAction } from "@/components/shared/ui-primitives";
import { FilterChip, UrlFilterBar } from "@/components/shared/url-filter-bar";
import {
  buildUnitGroupStats,
  DEFAULT_UNIT_FILTERS,
  type EnrichedUnitRow,
  enrichUnitsWithDecisions,
  filterUnits,
  isUnitIdle,
  isUnitSoon,
  parseUnitFilters,
  serializeUnitFilters,
  type UnitAvailabilityFilter,
  type UnitFilterState,
  type UnitGroupBy,
  type UnitPreset,
  type UnitViewMode,
} from "@/domain/assets/unit-filters";
import { sumCurrency } from "@/domain/currency-summary";
import { STRATEGIES, TACTICS, UNIT_STATUSES } from "@/lib/capital-enums";
import { formatCurrencyFull, formatCurrencyK, formatMoney } from "@/lib/chart-config";
import {
  chart,
  chartInk,
  getAvailabilityToken,
  getProductCategoryToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  withAlpha,
} from "@/lib/palette";

import { loadUnitsAndProducts } from "../loader-helpers";

export const capitalUnitsLoader = loadUnitsAndProducts;

const FLAGGED_CATEGORY = "现金+";
const FLAGGED_TOKEN = getProductCategoryToken(FLAGGED_CATEGORY);
const getSeriesPrefix = (code: string) => code.match(/^([A-Z]+\d+)/)?.[1] ?? code;
const getGroupToken = (name: string, by: UnitGroupBy) =>
  by === "strategy"
    ? getStrategyToken(name)
    : by === "tactics"
      ? getTacticsToken(name)
      : getStatusToken(name);

const URGENCY_META = {
  high: { label: "紧急", tone: "danger" as const, order: 0 },
  medium: { label: "即将", tone: "warning" as const, order: 1 },
  low: { label: "常规", tone: "neutral" as const, order: 2 },
};

export default function CapitalUnitsPage() {
  const { serialized: units, products } = useLoaderData<typeof capitalUnitsLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const { isPending, run } = useRunAction(() => revalidator.revalidate());

  const filters = useMemo(() => parseUnitFilters(searchParams), [searchParams]);
  const updateFilters = (patch: Partial<UnitFilterState>) => {
    const next = { ...filters, ...patch };
    setSearchParams(serializeUnitFilters(next), { replace: true, preventScrollReset: true });
  };

  const [detailUnit, setDetailUnit] = useState<EnrichedUnitRow | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const [editorUnit, setEditorUnit] = useState<SerializedUnit | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SerializedUnit | null>(null);

  const openDetail = (unit: EnrichedUnitRow, trigger: HTMLElement | null) => {
    detailTriggerRef.current = trigger;
    setDetailUnit(unit);
  };

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const enriched = useMemo(() => enrichUnitsWithDecisions(units, products), [units, products]);
  const filtered = useMemo(() => filterUnits(enriched, filters), [enriched, filters]);

  const { channels, productNames } = useMemo(() => {
    const ch = new Set<string>();
    const pn = new Set<string>();
    for (const u of units) {
      if (u.productChannel) ch.add(u.productChannel);
      if (u.productName) pn.add(u.productName);
    }
    return { channels: [...ch].sort(), productNames: [...pn].sort() };
  }, [units]);

  // Preset counts computed on full dataset for badges
  const presetCounts = useMemo(() => {
    let attention = 0;
    let high = 0;
    let highCny = 0;
    let soon = 0;
    let soonCny = 0;
    let idle = 0;
    let idleCny = 0;
    for (const u of enriched) {
      if (u.decision) {
        attention += 1;
        if (u.decision.urgency === "high") {
          high += 1;
          if (u.currency === "CNY") highCny += u.amount;
        }
      }
      if (isUnitSoon(u)) {
        soon += 1;
        if (u.currency === "CNY") soonCny += u.amount;
      }
      if (isUnitIdle(u)) {
        idle += 1;
        if (u.currency === "CNY") idleCny += u.amount;
      }
    }
    return { attention, high, highCny, soon, soonCny, idle, idleCny };
  }, [enriched]);

  const groupedUnits = useMemo(() => {
    const map = new Map<string, EnrichedUnitRow[]>();
    for (const u of [...filtered].sort((a, b) => a.unitCode.localeCompare(b.unitCode))) {
      const key = u[filters.groupBy];
      const bucket = map.get(key) ?? [];
      bucket.push(u);
      map.set(key, bucket);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, "zh-CN"));
  }, [filtered, filters.groupBy]);

  const activeDimCount = [
    filters.status !== "all",
    filters.strategy !== "all",
    filters.tactics !== "all",
    filters.channel !== "all",
    filters.product !== "all",
    filters.availability !== "all",
    Boolean(filters.availabilityMonth),
    Boolean(filters.q.trim()),
  ].filter(Boolean).length;

  const kpis: KpiItem[] = [
    {
      title: "当前筛选规模",
      value: formatCurrencyFull(sumCurrency(filtered)),
      icon: Coins,
      variant: "primary",
      subtitle: `${filtered.length} / ${enriched.length} 个单元 (CNY 口径)`,
    },
    {
      title: "紧急需处理",
      value: `${presetCounts.high} 个`,
      icon: AlertTriangle,
      variant: presetCounts.high > 0 ? "expense" : "neutral",
      subtitle: `CNY ${formatCurrencyK(presetCounts.highCny)} · 共 ${presetCounts.attention} 项关注`,
    },
    {
      title: "30 天内解锁",
      value: `${presetCounts.soon} 个`,
      icon: Clock,
      variant: presetCounts.soon > 0 ? "warning" : "neutral",
      subtitle: `CNY ${formatCurrencyK(presetCounts.soonCny)}`,
    },
    {
      title: "待配置 / 现金+",
      value: `${presetCounts.idle} 个`,
      icon: PiggyBank,
      variant: presetCounts.idle > 0 ? "warning" : "income",
      subtitle: `CNY ${formatCurrencyK(presetCounts.idleCny)}`,
    },
  ];

  const openEditor = (u: SerializedUnit | null) => {
    setEditorUnit(u);
    setEditorOpen(true);
  };

  const columns = useMemo<DataTableColumn<EnrichedUnitRow>[]>(() => {
    const decisionCol: DataTableColumn<EnrichedUnitRow> = {
      id: "decision",
      header: "决策提示",
      sortValue: (u) => (u.decision ? URGENCY_META[u.decision.urgency].order : 99),
      accessor: (u) =>
        u.decision ? (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge tone={URGENCY_META[u.decision.urgency].tone} variant="soft">
                {URGENCY_META[u.decision.urgency].label}
              </Badge>
              <span className="text-basalt-xs font-medium text-basalt-foreground">
                {u.decision.reason}
              </span>
            </div>
            {filters.preset === "attention" && (
              <p className="max-w-60 truncate text-basalt-xs text-basalt-muted-foreground">
                {u.decision.details}
              </p>
            )}
          </div>
        ) : (
          <span className="text-basalt-xs text-basalt-muted-foreground">—</span>
        ),
    };

    const baseCols: DataTableColumn<EnrichedUnitRow>[] = [
      {
        id: "unitCode",
        header: "编号",
        sortValue: (u) => u.unitCode,
        accessor: (u) => (
          <button
            type="button"
            onClick={(e) => openDetail(u, e.currentTarget)}
            className="basalt-focus rounded-basalt-xs text-left focus-visible:underline"
          >
            <UnitCodeBadge unitCode={u.unitCode} />
          </button>
        ),
      },
      ...(filters.preset === "attention" ? [decisionCol] : []),
      {
        id: "amount",
        header: "金额",
        textAlign: "end",
        sortValue: (u) => u.amount,
        accessor: (u) => (
          <span className="font-semibold tabular-nums">
            {formatMoney(u.amount, u.currency)}
            {u.currency !== "CNY" && (
              <CurrencyBadge currency={u.currency} className="ml-1 text-basalt-xs font-normal" />
            )}
          </span>
        ),
      },
      {
        id: "strategy",
        header: "策略 / 战术",
        sortValue: (u) => u.strategy,
        accessor: (u) => (
          <div className="flex flex-wrap items-center gap-1">
            <StrategyBadge strategy={u.strategy} />
            <TacticsBadge tactics={u.tactics} />
          </div>
        ),
      },
      {
        id: "product",
        header: "产品 / 年化",
        sortValue: (u) => u.productName ?? "",
        accessor: (u) => (
          <div className="space-y-1">
            {u.productName ? (
              <ProductBadge productName={u.productName} category={u.productCategory} />
            ) : (
              <span className="text-basalt-xs text-basalt-muted-foreground">未投放</span>
            )}
            {u.annualReturnRate != null && (
              <p className="font-mono text-basalt-xs tabular-nums text-basalt-muted-foreground">
                年化 {(u.annualReturnRate * 100).toFixed(2)}%
              </p>
            )}
          </div>
        ),
      },
      {
        id: "status",
        header: "状态",
        sortValue: (u) => u.status,
        accessor: (u) => <StatusBadge status={u.status} />,
      },
      {
        id: "availableDate",
        header: "解禁日",
        sortValue: (u) => u.availableDate ?? "9999-99-99",
        accessor: (u) => (
          <AvailabilityText
            date={u.availableDate}
            days={u.daysUntilAvailable}
            isAvailable={u.isAvailable}
          />
        ),
      },
      ...(filters.preset !== "attention" ? [decisionCol] : []),
      {
        id: "note",
        header: "备注",
        sortable: false,
        accessor: (u) => (
          <span className="block max-w-44 truncate text-basalt-xs text-basalt-muted-foreground">
            {u.note || "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: "操作",
        textAlign: "end",
        sortable: false,
        width: 84,
        accessor: (u) => (
          <div className="flex justify-end gap-1">
            <IconBtn
              icon={Pencil}
              label={`编辑 ${u.unitCode}`}
              onClick={() => {
                setEditorUnit(u);
                setEditorOpen(true);
              }}
            />
            <IconBtn
              icon={Trash2}
              label={`删除 ${u.unitCode}`}
              destructive
              disabled={isPending}
              onClick={() => setDeleteTarget(u)}
            />
          </div>
        ),
      },
    ];
    return baseCols;
  }, [filters.preset, isPending]);

  const sortedForTable = useMemo(() => {
    if (filters.preset !== "attention") return filtered;
    return [...filtered].sort(
      (a, b) =>
        (a.decision ? URGENCY_META[a.decision.urgency].order : 99) -
          (b.decision ? URGENCY_META[b.decision.urgency].order : 99) ||
        a.unitCode.localeCompare(b.unitCode, "zh-CN"),
    );
  }, [filtered, filters.preset]);

  return (
    <div className="space-y-basalt-layout md:space-y-basalt-layout-lg">
      <PageHeader
        title="资金单元"
        description="按网格或表格检索存量资金单元、聚焦待处理决策并查看投放时间线"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentControl
              value={filters.view}
              aria-label="视图切换"
              onValueChange={(v) => updateFilters({ view: v as UnitViewMode })}
              options={[
                { value: "grid", label: "网格" },
                { value: "table", label: "表格" },
              ]}
            />
            <Button onClick={() => openEditor(null)}>
              <Plus />
              新增单元
            </Button>
          </div>
        }
      />

      <KpiStrip items={kpis} columns={4} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentControl
          value={filters.preset}
          aria-label="快捷筛选预设"
          onValueChange={(v) => updateFilters({ preset: v as UnitPreset })}
          options={[
            { value: "all", label: `全部 (${enriched.length})` },
            { value: "attention", label: `需处理 (${presetCounts.attention})` },
            { value: "soon", label: `30天解锁 (${presetCounts.soon})` },
            { value: "idle", label: `待配置 (${presetCounts.idle})` },
          ]}
        />
        {filters.view === "grid" && (
          <SegmentControl
            value={filters.groupBy}
            aria-label="网格分组方式"
            onValueChange={(v) => updateFilters({ groupBy: v as UnitGroupBy })}
            options={[
              { value: "strategy", label: "按策略" },
              { value: "status", label: "按状态" },
              { value: "tactics", label: "按战术" },
            ]}
          />
        )}
      </div>

      <UrlFilterBar
        label="筛选资金单元"
        search={filters.q}
        onSearchChange={(q) => updateFilters({ q })}
        searchPlaceholder="搜索编号、产品、策略或备注 (按 /)"
        enableSlashShortcut
        active={activeDimCount > 0}
        onClear={() =>
          updateFilters({
            ...DEFAULT_UNIT_FILTERS,
            view: filters.view,
            preset: filters.preset,
            groupBy: filters.groupBy,
          })
        }
        chips={
          activeDimCount > 0 ? (
            <>
              {filters.availabilityMonth && (
                <FilterChip
                  label="解禁月"
                  value={filters.availabilityMonth}
                  onRemove={() => updateFilters({ availabilityMonth: "" })}
                />
              )}
              {filters.availability !== "all" && (
                <FilterChip
                  label="可用性"
                  value={
                    { available: "已可用", soon: "30天内", locked: "锁定中" }[filters.availability]
                  }
                  onRemove={() => updateFilters({ availability: "all" })}
                />
              )}
              {filters.status !== "all" && (
                <FilterChip
                  label="状态"
                  value={filters.status}
                  onRemove={() => updateFilters({ status: "all" })}
                />
              )}
              {filters.strategy !== "all" && (
                <FilterChip
                  label="策略"
                  value={filters.strategy}
                  onRemove={() => updateFilters({ strategy: "all" })}
                />
              )}
              {filters.tactics !== "all" && (
                <FilterChip
                  label="战术"
                  value={filters.tactics}
                  onRemove={() => updateFilters({ tactics: "all" })}
                />
              )}
              {filters.channel !== "all" && (
                <FilterChip
                  label="渠道"
                  value={filters.channel}
                  onRemove={() => updateFilters({ channel: "all" })}
                />
              )}
              {filters.product !== "all" && (
                <FilterChip
                  label="产品"
                  value={filters.product}
                  onRemove={() => updateFilters({ product: "all" })}
                />
              )}
            </>
          ) : undefined
        }
      >
        <SelectField
          ariaLabel="按可用性筛选"
          value={filters.availability}
          allOption={{ label: "全部可用性" }}
          options={[
            { value: "available", label: "已可用" },
            { value: "soon", label: "30天内" },
            { value: "locked", label: "锁定中" },
          ]}
          triggerClassName="w-32 whitespace-nowrap"
          onChange={(v) => updateFilters({ availability: v as UnitAvailabilityFilter })}
        />
        <SelectField
          ariaLabel="按状态筛选"
          value={filters.status}
          allOption={{ label: "全部状态" }}
          options={UNIT_STATUSES}
          triggerClassName="w-26"
          onChange={(v) => updateFilters({ status: v })}
        />
        <SelectField
          ariaLabel="按策略筛选"
          value={filters.strategy}
          allOption={{ label: "全部策略" }}
          options={STRATEGIES}
          triggerClassName="w-32 whitespace-nowrap"
          onChange={(v) => updateFilters({ strategy: v })}
        />
        <SelectField
          ariaLabel="按战术筛选"
          value={filters.tactics}
          allOption={{ label: "全部战术" }}
          options={TACTICS}
          triggerClassName="w-32 whitespace-nowrap"
          onChange={(v) => updateFilters({ tactics: v })}
        />
        {channels.length > 0 && (
          <SelectField
            ariaLabel="按渠道筛选"
            value={filters.channel}
            allOption={{ label: "全部渠道" }}
            options={channels}
            triggerClassName="w-32 whitespace-nowrap"
            onChange={(v) => updateFilters({ channel: v })}
          />
        )}
        {productNames.length > 0 && (
          <SelectField
            ariaLabel="按产品筛选"
            value={filters.product}
            allOption={{ label: "全部产品" }}
            options={productNames}
            triggerClassName="w-32"
            onChange={(v) => updateFilters({ product: v })}
          />
        )}
      </UrlFilterBar>

      {filters.view === "table" ? (
        <SectionCard
          title={`资金单元列表 (${sortedForTable.length})`}
          description="点击编号打开右侧详情与投放时间线，点击行内操作直接编辑或删除"
          attached
        >
          <FinanceDataTable
            aria-label="资金单元表格"
            data={sortedForTable}
            columns={columns}
            getRowId={(u) => u.id}
            pageSize={25}
            emptyTitle="未找到匹配的资金单元"
            emptyDescription="调整筛选条件或点击右上角「新增单元」"
          />
        </SectionCard>
      ) : groupedUnits.length === 0 ? (
        <LayerCard>
          <LayerCard.Empty
            title="未找到匹配的资金单元"
            description="尝试重置筛选条件或点击右上角新增资金单元"
          />
        </LayerCard>
      ) : (
        <div className="space-y-basalt-layout-lg">
          {groupedUnits.map(([groupName, groupUnits]) => {
            const stats = buildUnitGroupStats(groupUnits);
            return (
              <section key={groupName} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-basalt-xs"
                      style={{
                        backgroundColor: withAlpha(getGroupToken(groupName, filters.groupBy), 1),
                      }}
                    />
                    <h2 className="text-basalt-sm font-semibold text-basalt-foreground">
                      {groupName}
                    </h2>
                    <span className="text-basalt-xs tabular-nums text-basalt-muted-foreground">
                      {stats.count} 个 · CNY {formatCurrencyFull(stats.cnyTotal)}
                    </span>
                  </div>
                  <div
                    className="flex h-1.5 w-36 overflow-hidden rounded-full bg-basalt-muted"
                    title={`可用 ${stats.availablePct.toFixed(0)}% · 即将 ${stats.soonPct.toFixed(0)}% · 锁定 ${stats.lockedPct.toFixed(0)}%`}
                    aria-hidden="true"
                  >
                    {stats.availablePct > 0 && (
                      <span
                        style={{ width: `${stats.availablePct}%`, backgroundColor: chart.green }}
                      />
                    )}
                    {stats.soonPct > 0 && (
                      <span style={{ width: `${stats.soonPct}%`, backgroundColor: chart.amber }} />
                    )}
                    {stats.lockedPct > 0 && (
                      <span
                        style={{ width: `${stats.lockedPct}%`, backgroundColor: chart.indigo }}
                      />
                    )}
                    {stats.plannedPct > 0 && (
                      <span
                        style={{ width: `${stats.plannedPct}%`, backgroundColor: chart.gray }}
                      />
                    )}
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-2 gap-2 xs:grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-8">
                  {groupUnits.map((unit) => {
                    const strategyToken = getStrategyToken(unit.strategy);
                    const availToken = getAvailabilityToken(unit.daysUntilAvailable, unit.status);
                    const product = unit.productId
                      ? (productById.get(unit.productId) ?? null)
                      : null;
                    const isFlagged =
                      (unit.productCategory ?? product?.category) === FLAGGED_CATEGORY;
                    const isUrgent = unit.decision?.urgency === "high";
                    const availText =
                      unit.daysUntilAvailable != null
                        ? unit.daysUntilAvailable <= 0
                          ? unit.daysUntilLocked != null
                            ? `已可用 · 剩${unit.daysUntilLocked}天`
                            : "已可用"
                          : unit.daysUntilAvailable <= 30
                            ? `${unit.daysUntilAvailable}天后`
                            : "锁定中"
                        : unit.status === "计划中"
                          ? "计划中"
                          : null;

                    return (
                      <Tooltip key={unit.id}>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={`资金单元 ${unit.unitCode}${isFlagged ? ` · ${FLAGGED_CATEGORY}` : ""}`}
                            className="basalt-focus relative flex w-full cursor-pointer flex-col overflow-hidden rounded-basalt-lg border text-left text-basalt-foreground transition-[filter,transform] duration-150 hover:brightness-[0.97] active:scale-[0.99] dark:hover:brightness-110"
                            style={{
                              backgroundColor: withAlpha(availToken, 0.1),
                              borderColor: withAlpha(availToken, 0.24),
                            }}
                            onClick={(e) => openDetail(unit, e.currentTarget)}
                          >
                            {isFlagged && (
                              <div
                                className="pointer-events-none absolute top-0 right-0 size-5"
                                style={{
                                  backgroundColor: withAlpha(FLAGGED_TOKEN, 1),
                                  clipPath: "polygon(100% 0, 0 0, 100% 100%)",
                                }}
                                aria-hidden="true"
                              >
                                <Zap className="absolute top-1 right-1 size-2.5 fill-white/85 text-white/85" />
                              </div>
                            )}
                            <div className="relative flex min-h-0 flex-1 flex-col gap-1 p-3">
                              <div className="flex items-center justify-between gap-1">
                                <span className="flex items-center gap-2 font-mono text-basalt-xs font-semibold text-basalt-muted-foreground">
                                  <span
                                    className="size-2 shrink-0 rounded-basalt-full"
                                    style={{ backgroundColor: withAlpha(strategyToken, 1) }}
                                    aria-hidden="true"
                                  />
                                  {getSeriesPrefix(unit.unitCode)}
                                </span>
                                {isUrgent && (
                                  <span
                                    className="size-2 rounded-basalt-full bg-basalt-danger"
                                    title={unit.decision?.reason}
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                              <p className="text-basalt-sm font-bold tabular-nums text-basalt-foreground">
                                {formatMoney(unit.amount, unit.currency)}
                              </p>
                              <p className="truncate text-basalt-xs text-basalt-muted-foreground">
                                {filters.groupBy === "tactics" ? unit.strategy : unit.tactics}
                              </p>
                              {availText && (
                                <p
                                  className="text-basalt-xs font-medium tabular-nums"
                                  style={{ color: chartInk(availToken) }}
                                >
                                  {availText}
                                </p>
                              )}
                            </div>
                          </button>
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          align="start"
                          sideOffset={6}
                          collisionPadding={8}
                          className="max-w-[calc(100vw-2rem)] p-0"
                        >
                          <UnitTooltip unit={unit} product={product} />
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <UnitDetailSheet
        unit={detailUnit}
        product={detailUnit?.productId ? (productById.get(detailUnit.productId) ?? null) : null}
        open={detailUnit !== null}
        onOpenChange={(open) => {
          if (!open) setDetailUnit(null);
        }}
        returnFocusRef={detailTriggerRef}
        onEdit={(u) => openEditor(u)}
        onDelete={(u) => setDeleteTarget(u)}
        onMutated={() => revalidator.revalidate()}
      />

      <UnitEditor
        unit={editorUnit}
        products={products}
        units={units}
        open={editorOpen}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setEditorUnit(null);
        }}
        onSuccess={() => revalidator.revalidate()}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除资金单元"
        description={`确定要删除单元「${deleteTarget?.unitCode ?? ""}」吗？此操作不可撤销。`}
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (!deleteTarget) return;
          run(
            () => deleteUnit(deleteTarget.id, deleteTarget.version),
            "资金单元已删除",
            () => setDeleteTarget(null),
          );
        }}
        loading={isPending}
      />
    </div>
  );
}
