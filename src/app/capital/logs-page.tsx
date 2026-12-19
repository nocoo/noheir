import { Button, ConfirmDialog } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  TrendingUp,
} from "@nocoo/basalt/icons";
import { useCallback, useMemo, useState } from "react";
import {
  Link,
  type LoaderFunctionArgs,
  useLoaderData,
  useRevalidator,
  useSearchParams,
} from "react-router";

import { deleteContributionLog, restoreContributionLog } from "@/app/actions";
import { ContributionLogForm } from "@/components/capital/contribution-log-form";
import { LOG_OP_META, LOG_SOURCES } from "@/components/capital/unit-log-timeline";
import { ProductBadge, UnitCodeBadge } from "@/components/shared/colored-badge";
import {
  ComposedFinanceChart,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { KpiStrip } from "@/components/shared/kpi-strip";
import {
  IconBtn,
  PageTitle,
  SectionCard,
  SelectField,
  useRunAction,
} from "@/components/shared/ui-primitives";
import { FilterChip, UrlFilterBar } from "@/components/shared/url-filter-bar";
import type { DomainContributionLog } from "@/domain/types";
import { toDomainContributionLog, toDomainProduct, toDomainUnit } from "@/lib/capital-mappers";
import { formatCurrencyFull, formatMoney } from "@/lib/chart-config";
import { formatOperationDate } from "@/lib/local-date";
import { chart, chartMuted, FINANCE_SERIES } from "@/lib/palette";
import {
  clearFilterParams,
  countActiveFilters,
  readFilterParams,
  writeFilterParams,
} from "@/lib/url-filters";
import { workerDbClient } from "@/lib/worker-db-client";

const PAGE_SIZE = 25;

const FILTER_DEFAULTS = {
  unit: "all",
  product: "all",
  type: "all",
  source: "all",
  deleted: "",
};

type LogFilterValues = typeof FILTER_DEFAULTS;

interface MonthlyTrendRow extends Record<string, unknown> {
  month: string;
  invested: number;
  withdrawnNeg: number;
  withdrawn: number;
  net: number;
  pnl: number;
  cumNet: number;
  cumPnl: number;
  count: number;
}

export async function capitalLogsLoader({ request }: LoaderFunctionArgs) {
  const sp = new URL(request.url).searchParams;
  const filters = readFilterParams(sp, FILTER_DEFAULTS);
  const rawPage = Number.parseInt(sp.get("page") ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const queryParams: Record<string, unknown> = {
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };
  if (filters.unit !== "all") queryParams.unitId = filters.unit;
  if (filters.product !== "all") queryParams.productId = filters.product;
  if (filters.type !== "all") queryParams.operationType = filters.type;
  if (filters.source !== "all") queryParams.source = filters.source;
  if (filters.deleted === "1") queryParams.includeDeleted = true;

  const [logsRes, unitsRes, productsRes] = await Promise.all([
    workerDbClient.searchContributionLogs(queryParams),
    workerDbClient.listUnits({}),
    workerDbClient.listProducts({ includeArchived: true }),
  ]);

  let runningNet = 0;
  let runningPnl = 0;
  const monthly: MonthlyTrendRow[] = logsRes.monthly.map((m) => {
    const invested = m.investedCents / 100;
    const withdrawn = m.withdrawnCents / 100;
    const net = m.netCents / 100;
    const pnl = m.pnlCents / 100;
    runningNet += net;
    runningPnl += pnl;
    return {
      month: m.month,
      invested,
      withdrawnNeg: -withdrawn,
      withdrawn,
      net,
      pnl,
      cumNet: runningNet,
      cumPnl: runningPnl,
      count: m.count,
    };
  });

  return {
    logs: logsRes.logs.map((r) => toDomainContributionLog(r as Record<string, unknown>)),
    total: logsRes.total,
    page,
    pageSize: PAGE_SIZE,
    summary: {
      totalInvested: logsRes.summary.totalInvestedCents / 100,
      totalWithdrawn: logsRes.summary.totalWithdrawnCents / 100,
      netAmount: logsRes.summary.netAmountCents / 100,
      totalPnl: logsRes.summary.totalPnlCents / 100,
      cnyLogCount: logsRes.summary.cnyLogCount,
    },
    monthly,
    units: unitsRes.units.map((r) => toDomainUnit(r as Record<string, unknown>)),
    products: productsRes.products.map((r) => toDomainProduct(r as Record<string, unknown>)),
    filters,
  };
}

const TREND_SERIES: ComposedSeries<MonthlyTrendRow>[] = [
  {
    key: "invested",
    label: "月度投入",
    kind: "bar",
    color: FINANCE_SERIES.income,
    stackId: "flow",
    opacity: 0.85,
    format: "money",
  },
  {
    key: "withdrawnNeg",
    label: "月度取出",
    kind: "bar",
    color: FINANCE_SERIES.expense,
    stackId: "flow",
    opacity: 0.8,
    format: "money",
  },
  {
    key: "cumNet",
    label: "累计净投入",
    kind: "line",
    color: chart.primary,
    axis: "right",
    strokeWidth: 2.2,
    format: "money",
  },
  {
    key: "cumPnl",
    label: "累计损益",
    kind: "line",
    color: FINANCE_SERIES.target,
    axis: "right",
    dashed: true,
    strokeWidth: 2,
    format: "money",
  },
];

export default function CapitalLogsPage() {
  const { logs, total, page, pageSize, summary, monthly, units, products, filters } =
    useLoaderData<typeof capitalLogsLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const { isPending, run } = useRunAction(() => revalidator.revalidate());
  const [formOpen, setFormOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<DomainContributionLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DomainContributionLog | null>(null);

  const activeFilterCount = countActiveFilters(filters, FILTER_DEFAULTS);

  const unitCur = useMemo(() => new Map(units.map((u) => [u.id, u.currency])), [units]);
  const unitNameMap = useMemo(() => new Map(units.map((u) => [u.id, u.unitCode])), [units]);
  const productNameMap = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);

  const updateFilter = useCallback(
    (patch: Partial<LogFilterValues>) => {
      const next = writeFilterParams(searchParams, patch, FILTER_DEFAULTS);
      next.delete("page");
      setSearchParams(next, { preventScrollReset: true });
    },
    [searchParams, setSearchParams],
  );

  const clearAllFilters = useCallback(() => {
    const next = clearFilterParams(searchParams, FILTER_DEFAULTS);
    next.delete("page");
    setSearchParams(next, { preventScrollReset: true });
  }, [searchParams, setSearchParams]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const next = new URLSearchParams(searchParams.toString());
      if (nextPage <= 1) next.delete("page");
      else next.set("page", String(nextPage));
      setSearchParams(next, { preventScrollReset: true });
    },
    [searchParams, setSearchParams],
  );

  const handleRestore = useCallback(
    (log: DomainContributionLog) => {
      run(() => restoreContributionLog(log.id, log.version), "已恢复");
    },
    [run],
  );

  const filterSelects = useMemo(
    () => [
      {
        key: "unit" as const,
        placeholder: "资金单元",
        allLabel: "全部单元",
        width: "w-[136px]",
        options: units.map((u) => ({ value: u.id, label: u.unitCode })),
      },
      {
        key: "product" as const,
        placeholder: "产品",
        allLabel: "全部产品",
        width: "w-[156px]",
        options: products.map((p) => ({ value: p.id, label: p.name })),
      },
      {
        key: "type" as const,
        placeholder: "类型",
        allLabel: "全部类型",
        width: "w-[110px]",
        options: Object.entries(LOG_OP_META).map(([value, m]) => ({ value, label: m.label })),
      },
      {
        key: "source" as const,
        placeholder: "来源",
        allLabel: "全部来源",
        width: "w-[116px]",
        options: LOG_SOURCES.map(([value, , label]) => ({ value, label })),
      },
    ],
    [units, products],
  );

  const columns = useMemo<DataTableColumn<DomainContributionLog>[]>(
    () => [
      {
        id: "date",
        header: "日期",
        width: "106px",
        accessor: (log) => (
          <span
            className={`whitespace-nowrap text-basalt-xs tabular-nums ${log.isDeleted ? "opacity-50" : ""}`}
          >
            {formatOperationDate(log.operationDate)}
          </span>
        ),
      },
      {
        id: "type",
        header: "类型",
        width: "108px",
        accessor: (log) => {
          const op = LOG_OP_META[log.operationType] ?? LOG_OP_META.invest;
          const OpIcon = op.icon;
          return (
            <div
              className={`flex items-center gap-1.5 text-basalt-xs ${log.isDeleted ? "opacity-50" : ""}`}
            >
              <OpIcon className={`size-3.5 shrink-0 ${op.flowColor}`} />
              <span className="whitespace-nowrap">{op.label}</span>
              {log.isDeleted && (
                <Badge variant="outline" className="whitespace-nowrap">
                  已删
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "amount",
        header: "金额",
        textAlign: "end",
        width: "130px",
        accessor: (log) => {
          const currency = log.unit?.currency ?? unitCur.get(log.unitId) ?? "CNY";
          return (
            <span
              className={`whitespace-nowrap font-medium tabular-nums ${log.amount >= 0 ? "text-income" : "text-expense"} ${log.isDeleted ? "line-through opacity-50" : ""}`}
            >
              {formatMoney(log.amount, currency, { signed: true })}
            </span>
          );
        },
      },
      {
        id: "pnl",
        header: "损益",
        textAlign: "end",
        width: "118px",
        accessor: (log) => {
          const currency = log.unit?.currency ?? unitCur.get(log.unitId) ?? "CNY";
          return (
            <span
              className={`whitespace-nowrap font-medium tabular-nums ${log.pnl == null ? "text-basalt-muted-foreground" : log.pnl >= 0 ? "text-income" : "text-expense"} ${log.isDeleted ? "opacity-50" : ""}`}
            >
              {log.pnl == null ? "—" : formatMoney(log.pnl, currency, { signed: true })}
            </span>
          );
        },
      },
      {
        id: "unit",
        header: "资金单元",
        width: "110px",
        accessor: (log) => {
          const code = log.unit?.unitCode ?? unitNameMap.get(log.unitId);
          return code ? (
            <Link
              to={`/capital/units?q=${encodeURIComponent(code)}`}
              className={log.isDeleted ? "opacity-50" : undefined}
            >
              <UnitCodeBadge unitCode={code} />
            </Link>
          ) : (
            <span className="text-basalt-muted-foreground">—</span>
          );
        },
      },
      {
        id: "product",
        header: "产品",
        width: "160px",
        accessor: (log) =>
          log.productName || log.product?.name ? (
            <Link
              to={`/capital/products?q=${encodeURIComponent(log.productName ?? log.product?.name ?? "")}`}
              className={log.isDeleted ? "opacity-50" : undefined}
            >
              <ProductBadge
                productName={log.productName ?? log.product?.name ?? ""}
                category={log.product?.category}
              />
            </Link>
          ) : (
            <span className="text-basalt-xs text-basalt-muted-foreground">—</span>
          ),
      },
      {
        id: "source",
        header: "来源",
        width: "84px",
        accessor: (log) => (
          <Badge variant="outline" className="whitespace-nowrap">
            {LOG_SOURCES.find((s) => s[0] === log.source)?.[2] ?? log.source}
          </Badge>
        ),
      },
      {
        id: "note",
        header: "备注",
        accessor: (log) => (
          <span
            className="block max-w-[180px] truncate text-basalt-xs text-basalt-muted-foreground"
            title={log.note ?? undefined}
          >
            {log.note ?? "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: "操作",
        textAlign: "end",
        width: "84px",
        accessor: (log) => {
          const rowCtx =
            `${formatOperationDate(log.operationDate)} ${unitNameMap.get(log.unitId) ?? ""}`.trim();
          return (
            <div className="flex items-center justify-end gap-1">
              {log.isDeleted ? (
                <IconBtn
                  icon={RotateCcw}
                  label={`恢复 ${rowCtx} 记录`}
                  onClick={() => handleRestore(log)}
                  disabled={isPending}
                />
              ) : (
                <>
                  <IconBtn
                    icon={Pencil}
                    label={`编辑 ${rowCtx} 记录`}
                    onClick={() => {
                      setEditingLog(log);
                      setFormOpen(true);
                    }}
                    disabled={isPending}
                  />
                  <IconBtn
                    icon={Trash2}
                    label={`删除 ${rowCtx} 记录`}
                    destructive
                    onClick={() => setDeleteTarget(log)}
                    disabled={isPending}
                  />
                </>
              )}
            </div>
          );
        },
      },
    ],
    [unitCur, unitNameMap, handleRestore, isPending],
  );

  const filterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; value: string; onRemove: () => void }> = [];
    if (filters.unit !== "all") {
      chips.push({
        key: "unit",
        label: "单元",
        value: unitNameMap.get(filters.unit) ?? filters.unit,
        onRemove: () => updateFilter({ unit: "all" }),
      });
    }
    if (filters.product !== "all") {
      chips.push({
        key: "product",
        label: "产品",
        value: productNameMap.get(filters.product) ?? filters.product,
        onRemove: () => updateFilter({ product: "all" }),
      });
    }
    if (filters.type !== "all") {
      const meta = LOG_OP_META[filters.type as keyof typeof LOG_OP_META];
      chips.push({
        key: "type",
        label: "类型",
        value: meta?.label ?? filters.type,
        onRemove: () => updateFilter({ type: "all" }),
      });
    }
    if (filters.source !== "all") {
      const src = LOG_SOURCES.find((s) => s[0] === filters.source)?.[2] ?? filters.source;
      chips.push({
        key: "source",
        label: "来源",
        value: src,
        onRemove: () => updateFilter({ source: "all" }),
      });
    }
    if (filters.deleted === "1") {
      chips.push({
        key: "deleted",
        label: "状态",
        value: "含已删除记录",
        onRemove: () => updateFilter({ deleted: "" }),
      });
    }
    return chips;
  }, [filters, unitNameMap, productNameMap, updateFilter]);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={History}>投放流水</PageTitle>}
        description={`资金投入与取出全量流水 · 共 ${total} 条匹配记录`}
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditingLog(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1 size-4" />
            新增记录
          </Button>
        }
      />

      <KpiStrip
        columns={4}
        items={[
          {
            title: "CNY 累计投入",
            value: formatCurrencyFull(summary.totalInvested),
            subtitle: `筛选口径全量 ${summary.cnyLogCount} 笔有效 CNY`,
            icon: ArrowDownLeft,
            variant: "income",
          },
          {
            title: "CNY 累计取出",
            value: formatCurrencyFull(summary.totalWithdrawn),
            subtitle: "非已删除 CNY 记录汇总",
            icon: ArrowUpRight,
            variant: "expense",
          },
          {
            title: "CNY 净投入",
            value: formatCurrencyFull(summary.netAmount),
            subtitle: "累计投入 − 累计取出",
            icon: History,
            variant: "primary",
          },
          {
            title: "CNY 累计损益",
            value: formatCurrencyFull(summary.totalPnl),
            subtitle: "已实现收益/亏损合计",
            icon: TrendingUp,
            variant: summary.totalPnl >= 0 ? "income" : "expense",
          },
        ]}
      />

      <SectionCard
        title="月度投放与累计净值趋势（CNY）"
        description="左轴：月度投入（正）与取出（负） · 右轴：累计净投入与累计已实现损益"
      >
        <ComposedFinanceChart
          ariaLabel="资金月度投放与累计净投入趋势图"
          data={monthly}
          xKey="month"
          series={TREND_SERIES}
          references={[{ axis: "left", y: 0, color: chartMuted, dashed: true }]}
          leftFormat="money"
          rightFormat="money"
          height="secondary"
          emptyTitle="暂无 CNY 月度流水"
          emptyDescription="当前筛选条件下尚无有效的 CNY 资金投入或取出记录"
          tooltipFooter={(row) => (
            <div className="flex items-center justify-between gap-4 text-basalt-xs text-basalt-muted-foreground">
              <span>当月笔数：{row.count} 笔</span>
              <span className="tabular-nums">
                月净流入：{formatMoney(row.net, "CNY", { signed: true })}
              </span>
            </div>
          )}
        />
      </SectionCard>

      <UrlFilterBar
        label="筛选投放流水"
        active={activeFilterCount > 0}
        onClear={clearAllFilters}
        chips={
          filterChips.length > 0
            ? filterChips.map((chip) => (
                <FilterChip
                  key={chip.key}
                  label={chip.label}
                  value={chip.value}
                  onRemove={chip.onRemove}
                />
              ))
            : undefined
        }
      >
        {filterSelects.map((f) => (
          <SelectField
            key={f.key}
            ariaLabel={f.placeholder}
            value={filters[f.key]}
            placeholder={f.placeholder}
            allOption={{ label: f.allLabel }}
            options={f.options}
            triggerClassName={f.width}
            onChange={(v) => updateFilter({ [f.key]: v })}
          />
        ))}
        <Button
          type="button"
          variant={filters.deleted === "1" ? "secondary" : "outline"}
          aria-pressed={filters.deleted === "1"}
          size="sm"
          onClick={() => updateFilter({ deleted: filters.deleted === "1" ? "" : "1" })}
        >
          {filters.deleted === "1" ? "隐藏已删除" : "显示已删除"}
        </Button>
      </UrlFilterBar>

      <SectionCard
        title="投入流水明细"
        description={`按操作日期倒序排列 · 服务端分页（每页 ${pageSize} 条，共 ${total} 条）`}
        bodyClassName="p-0"
      >
        <FinanceDataTable
          data={logs}
          columns={columns}
          getRowId={(log) => log.id}
          manualPagination
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          aria-label="资金投放流水表格"
          emptyTitle="暂无投放记录"
          emptyDescription="调整筛选条件或点击右上角新增投入记录"
        />
      </SectionCard>

      <ContributionLogForm
        log={editingLog}
        units={units}
        products={products}
        open={formOpen}
        onOpenChange={setFormOpen}
        onSuccess={() => {
          setFormOpen(false);
          revalidator.revalidate();
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除投入记录"
        description={`确定删除 ${deleteTarget ? formatOperationDate(deleteTarget.operationDate) : ""} 的这条记录吗？删除后可在「显示已删除」中恢复。`}
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (!deleteTarget) return;
          run(
            () => deleteContributionLog(deleteTarget.id, deleteTarget.version),
            "已删除",
            () => setDeleteTarget(null),
          );
        }}
        loading={isPending}
      />
    </div>
  );
}
