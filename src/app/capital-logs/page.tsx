import { Button, ConfirmDialog } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { TableBody, TableCell, TableRow } from "@nocoo/basalt/components/table";
import {
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  TrendingUp,
  X,
} from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import { deleteContributionLog, restoreContributionLog } from "@/app/actions";
import { ContributionLogForm } from "@/components/capital/contribution-log-form";
import { LOG_OP_META, LOG_SOURCES } from "@/components/capital/unit-log-timeline";
import { ProductBadge, UnitCodeBadge } from "@/components/shared/colored-badge";
import {
  IconBtn,
  PageTitle,
  SectionCard,
  SelectField,
  StatRow,
  TableHeads,
  TableScroll,
  useRunAction,
} from "@/components/shared/ui-primitives";
import type { DomainContributionLog } from "@/domain/types";
import { toDomainContributionLog, toDomainProduct, toDomainUnit } from "@/lib/capital-mappers";
import { formatCurrencyFull, formatMoney } from "@/lib/chart-config";
import { formatOperationDate } from "@/lib/local-date";
import { CAPITAL_TABLE_COLUMNS } from "@/lib/table-columns";
import { workerDbClient } from "@/lib/worker-db-client";

export async function capitalLogsLoader() {
  const [logsRes, unitsRes, productsRes] = await Promise.all([
    workerDbClient.searchContributionLogs({ limit: 100 }),
    workerDbClient.listUnits({}),
    workerDbClient.listProducts({}),
  ]);
  return {
    logs: logsRes.logs.map((r) => toDomainContributionLog(r as Record<string, unknown>)),
    units: unitsRes.units.map((r) => toDomainUnit(r as Record<string, unknown>)),
    products: productsRes.products.map((r) => toDomainProduct(r as Record<string, unknown>)),
  };
}

const EMPTY_FILTERS = {
  unit: "all",
  product: "all",
  type: "all",
  source: "all",
  showDeleted: false,
};

export default function CapitalLogsPage() {
  const { logs, units, products } = useLoaderData<typeof capitalLogsLoader>();
  const revalidator = useRevalidator();
  const { isPending, run } = useRunAction(() => revalidator.revalidate());
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [formOpen, setFormOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<DomainContributionLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DomainContributionLog | null>(null);

  const activeFilterCount =
    [filters.unit, filters.product, filters.type, filters.source].filter((v) => v !== "all")
      .length + (filters.showDeleted ? 1 : 0);

  const { filteredLogs, stats, unitCur } = useMemo(() => {
    const unitCur = new Map(units.map((u) => [u.id, u.currency]));
    const filtered = logs.filter(
      (l) =>
        (filters.showDeleted || !l.isDeleted) &&
        (filters.unit === "all" || l.unitId === filters.unit) &&
        (filters.product === "all" || l.productId === filters.product) &&
        (filters.type === "all" || l.operationType === filters.type) &&
        (filters.source === "all" || l.source === filters.source),
    );
    const cnyActive = filtered.filter(
      (l) => !l.isDeleted && (l.unit?.currency ?? unitCur.get(l.unitId)) === "CNY",
    );
    const totalInvested = cnyActive.reduce((s, l) => s + Math.max(l.amount, 0), 0);
    const totalWithdrawn = cnyActive.reduce(
      (s, l) => s + (l.amount < 0 ? Math.abs(l.amount) : 0),
      0,
    );
    return {
      unitCur,
      filteredLogs: filtered,
      stats: {
        totalInvested,
        totalWithdrawn,
        netAmount: totalInvested - totalWithdrawn,
        totalPnl: cnyActive.reduce((s, l) => s + (l.pnl ?? 0), 0),
      },
    };
  }, [logs, units, filters]);

  const runLogAction = (
    op: (id: string, version: number | undefined) => Promise<{ success: boolean; error?: string }>,
    id: string,
    okMsg: string,
  ) => run(() => op(id, logs.find((l) => l.id === id)?.version), okMsg);

  const filterSelects = [
    {
      key: "unit" as const,
      placeholder: "资金单元",
      allLabel: "全部单元",
      width: "w-[130px]",
      options: units.map((u) => ({ value: u.id, label: u.unitCode })),
    },
    {
      key: "product" as const,
      placeholder: "产品",
      allLabel: "全部产品",
      width: "w-[140px]",
      options: products.map((p) => ({ value: p.id, label: p.name })),
    },
    {
      key: "type" as const,
      placeholder: "类型",
      allLabel: "全部类型",
      width: "w-[100px]",
      options: Object.entries(LOG_OP_META).map(([value, m]) => ({ value, label: m.label })),
    },
    {
      key: "source" as const,
      placeholder: "来源",
      allLabel: "全部来源",
      width: "w-[110px]",
      options: LOG_SOURCES.map(([value, , label]) => ({ value, label })),
    },
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={History}>时间视图</PageTitle>}
        description={
          <>
            资金投入/取出历史记录
            {activeFilterCount > 0 && <span className="ml-2">({filteredLogs.length} 条记录)</span>}
          </>
        }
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
        filters={
          <div className="flex flex-wrap items-center gap-2">
            {filterSelects.map((f) => (
              <SelectField
                key={f.key}
                value={filters[f.key]}
                placeholder={f.placeholder}
                allOption={{ label: f.allLabel }}
                options={f.options}
                triggerClassName={f.width}
                onChange={(v) => setFilters((prev) => ({ ...prev, [f.key]: v }))}
              />
            ))}
            <Button
              variant={filters.showDeleted ? "secondary" : "ghost"}
              aria-pressed={filters.showDeleted}
              size="sm"
              onClick={() => setFilters((p) => ({ ...p, showDeleted: !p.showDeleted }))}
            >
              {filters.showDeleted ? "隐藏已删除" : "显示已删除"}
            </Button>
            {activeFilterCount > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_FILTERS)}>
                <X className="mr-1 size-3" />
                清除 ({activeFilterCount})
              </Button>
            )}
          </div>
        }
      />

      <StatRow
        items={[
          {
            title: "CNY 投入",
            value: formatCurrencyFull(stats.totalInvested),
            subtitle: `基于最近 ${logs.length} 条记录`,
            icon: ArrowDownLeft,
            variant: "income",
          },
          {
            title: "CNY 取出",
            value: formatCurrencyFull(stats.totalWithdrawn),
            subtitle: `基于最近 ${logs.length} 条记录`,
            icon: ArrowUpRight,
            variant: "expense",
          },
          {
            title: "CNY 净投入",
            value: formatCurrencyFull(stats.netAmount),
            icon: History,
            variant: "primary",
          },
          {
            title: "CNY 收益",
            value: formatCurrencyFull(stats.totalPnl),
            icon: TrendingUp,
            variant: stats.totalPnl >= 0 ? "income" : "expense",
          },
        ]}
      />

      <SectionCard title="投入记录" description="按操作日期倒序排列">
        {filteredLogs.length === 0 ? (
          <Empty title="暂无记录" description="调整筛选条件或点击右上角新增投入记录" />
        ) : (
          <TableScroll>
            <TableHeads
              cols={[
                ["日期", CAPITAL_TABLE_COLUMNS.date],
                ["类型", CAPITAL_TABLE_COLUMNS.operationType],
                ["金额", CAPITAL_TABLE_COLUMNS.amount],
                ["收益", CAPITAL_TABLE_COLUMNS.pnl],
                ["资金单元", CAPITAL_TABLE_COLUMNS.unitCode],
                ["产品", CAPITAL_TABLE_COLUMNS.product],
                ["来源", CAPITAL_TABLE_COLUMNS.source],
                ["备注", CAPITAL_TABLE_COLUMNS.note],
                ["操作", CAPITAL_TABLE_COLUMNS.actions],
              ]}
            />
            <TableBody>
              {filteredLogs.map((log) => {
                const op = LOG_OP_META[log.operationType] ?? LOG_OP_META.invest;
                const OpIcon = op.icon;
                const currency = log.unit?.currency ?? unitCur.get(log.unitId) ?? "CNY";
                return (
                  <TableRow key={log.id} className={log.isDeleted ? "opacity-50" : ""}>
                    <TableCell className="whitespace-nowrap text-basalt-xs tabular-nums">
                      {formatOperationDate(log.operationDate)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 text-basalt-xs">
                        <OpIcon className={`size-3.5 ${op.flowColor}`} />
                        <span>{op.label}</span>
                      </div>
                    </TableCell>
                    <TableCell
                      className={`text-right font-medium tabular-nums ${log.amount >= 0 ? "text-income" : "text-expense"}`}
                    >
                      {formatMoney(log.amount, currency, { signed: true })}
                    </TableCell>
                    <TableCell
                      className={`text-right font-medium tabular-nums ${log.pnl == null ? "text-basalt-muted-foreground" : log.pnl >= 0 ? "text-income" : "text-expense"}`}
                    >
                      {log.pnl == null ? "-" : formatMoney(log.pnl, currency, { signed: true })}
                    </TableCell>
                    <TableCell>
                      {log.unit?.unitCode ? (
                        <UnitCodeBadge unitCode={log.unit.unitCode} />
                      ) : (
                        <span className="text-basalt-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {log.productName || log.product?.name ? (
                        <ProductBadge
                          productName={log.productName ?? log.product?.name ?? ""}
                          category={log.product?.category}
                        />
                      ) : (
                        <span className="text-basalt-xs text-basalt-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {LOG_SOURCES.find((s) => s[0] === log.source)?.[2] ?? log.source}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[160px] truncate text-basalt-xs text-basalt-muted-foreground">
                      {log.note ?? "-"}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {log.isDeleted ? (
                          <IconBtn
                            icon={RotateCcw}
                            label="恢复记录"
                            onClick={() => runLogAction(restoreContributionLog, log.id, "已恢复")}
                            disabled={isPending}
                          />
                        ) : (
                          <>
                            <IconBtn
                              icon={Pencil}
                              label="编辑记录"
                              onClick={() => {
                                setEditingLog(log);
                                setFormOpen(true);
                              }}
                              disabled={isPending}
                            />
                            <IconBtn
                              icon={Trash2}
                              label="删除记录"
                              destructive
                              onClick={() => setDeleteTarget(log)}
                              disabled={isPending}
                            />
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </TableScroll>
        )}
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
