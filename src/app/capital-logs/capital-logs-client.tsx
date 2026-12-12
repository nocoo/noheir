import { Button, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { toast } from "@nocoo/basalt/components/toast";
import {
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  TrendingUp,
  X,
} from "@nocoo/basalt/icons";
import { useMemo, useState, useTransition } from "react";
import { useRevalidator } from "react-router";
import {
  deleteContributionLog,
  restoreContributionLog,
} from "@/app/actions/contribution-log-actions";
import { ContributionLogForm } from "@/components/capital/contribution-log-form";
import { ProductBadge, UnitCodeBadge } from "@/components/shared/colored-badge";
import { StatCard } from "@/components/shared/stat-card";
import type {
  ContributionOperationType,
  DomainContributionLog,
  DomainProduct,
  DomainUnit,
} from "@/domain/types";
import { formatCurrencyFull } from "@/lib/chart-config";
import { formatOperationDate } from "@/lib/local-date";
import { CAPITAL_TABLE_COLUMNS } from "@/lib/table-columns";

const OPERATION_TYPES = [
  { value: "invest", label: "投入", icon: ArrowDownLeft, color: "text-income" },
  { value: "withdraw", label: "取出", icon: ArrowUpRight, color: "text-expense" },
  { value: "adjust", label: "调整", icon: Settings2, color: "text-basalt-primary" },
] as const;

const SOURCES = [
  { value: "manual", label: "手动录入" },
  { value: "auto", label: "自动记录" },
  { value: "import", label: "数据迁移" },
  { value: "mcp", label: "历史外部记录" },
  { value: "api", label: "外部 API" },
] as const;

const getOp = (type: ContributionOperationType) =>
  OPERATION_TYPES.find((t) => t.value === type) ?? OPERATION_TYPES[0];
const getSourceLabel = (source: string) => SOURCES.find((s) => s.value === source)?.label ?? source;

export function CapitalLogsClient({
  logs,
  units,
  products,
}: {
  logs: DomainContributionLog[];
  units: DomainUnit[];
  products: DomainProduct[];
}) {
  const revalidator = useRevalidator();
  const [isPending, startTransition] = useTransition();
  const [filters, setFilters] = useState({
    unit: "all",
    product: "all",
    type: "all",
    source: "all",
    showDeleted: false,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<DomainContributionLog | null>(null);

  const activeFilterCount =
    [filters.unit, filters.product, filters.type, filters.source].filter((v) => v !== "all")
      .length + (filters.showDeleted ? 1 : 0);

  const { filteredLogs, stats } = useMemo(() => {
    const unitCur = new Map(units.map((u) => [u.id, u.currency]));
    const filtered = logs.filter((l) => {
      if (!filters.showDeleted && l.isDeleted) return false;
      if (filters.unit !== "all" && l.unitId !== filters.unit) return false;
      if (filters.product !== "all" && l.productId !== filters.product) return false;
      if (filters.type !== "all" && l.operationType !== filters.type) return false;
      if (filters.source !== "all" && l.source !== filters.source) return false;
      return true;
    });
    const cnyActive = filtered.filter(
      (l) => !l.isDeleted && (l.unit?.currency ?? unitCur.get(l.unitId)) === "CNY",
    );
    const totalInvested = cnyActive.reduce((s, l) => s + Math.max(l.amount, 0), 0);
    const totalWithdrawn = cnyActive.reduce(
      (s, l) => s + (l.amount < 0 ? Math.abs(l.amount) : 0),
      0,
    );
    const totalPnl = cnyActive.reduce((s, l) => s + (l.pnl ?? 0), 0);
    return {
      filteredLogs: filtered,
      stats: { totalInvested, totalWithdrawn, netAmount: totalInvested - totalWithdrawn, totalPnl },
    };
  }, [logs, units, filters]);

  const runLogAction = (
    op: (id: string, version: number | undefined) => Promise<{ success: boolean; error?: string }>,
    id: string,
    okMsg: string,
  ) =>
    startTransition(async () => {
      const res = await op(id, logs.find((l) => l.id === id)?.version);
      if (res.success) {
        await revalidator.revalidate();
        toast.success(okMsg);
      } else {
        toast.danger(res.error ?? "操作失败");
      }
    });

  const filterSelects: {
    key: "unit" | "product" | "type" | "source";
    placeholder: string;
    allLabel: string;
    width: string;
    options: { value: string; label: string }[];
  }[] = [
    {
      key: "unit",
      placeholder: "资金单元",
      allLabel: "全部单元",
      width: "w-[130px]",
      options: units.map((u) => ({ value: u.id, label: u.unitCode })),
    },
    {
      key: "product",
      placeholder: "产品",
      allLabel: "全部产品",
      width: "w-[140px]",
      options: products.map((p) => ({ value: p.id, label: p.name })),
    },
    {
      key: "type",
      placeholder: "类型",
      allLabel: "全部类型",
      width: "w-[100px]",
      options: OPERATION_TYPES.map((t) => ({ value: t.value, label: t.label })),
    },
    {
      key: "source",
      placeholder: "来源",
      allLabel: "全部来源",
      width: "w-[110px]",
      options: SOURCES.map((s) => ({ value: s.value, label: s.label })),
    },
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <History className="size-5 text-basalt-primary" />
            时间视图
          </span>
        }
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
              <Select
                key={f.key}
                value={filters[f.key]}
                onValueChange={(v) => setFilters((prev) => ({ ...prev, [f.key]: v }))}
              >
                <SelectTrigger className={f.width}>
                  <SelectValue placeholder={f.placeholder} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{f.allLabel}</SelectItem>
                  {f.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setFilters({
                    unit: "all",
                    product: "all",
                    type: "all",
                    source: "all",
                    showDeleted: false,
                  })
                }
              >
                <X className="mr-1 size-3" />
                清除 ({activeFilterCount})
              </Button>
            )}
          </div>
        }
      />

      <StatGrid columns={4}>
        <StatCard
          title="累计投入"
          value={formatCurrencyFull(stats.totalInvested)}
          icon={ArrowDownLeft}
          variant="income"
        />
        <StatCard
          title="累计取出"
          value={formatCurrencyFull(stats.totalWithdrawn)}
          icon={ArrowUpRight}
          variant="expense"
        />
        <StatCard
          title="净投入"
          value={formatCurrencyFull(stats.netAmount)}
          icon={History}
          variant="primary"
        />
        <StatCard
          title="累计收益"
          value={formatCurrencyFull(stats.totalPnl)}
          icon={TrendingUp}
          variant={stats.totalPnl >= 0 ? "income" : "expense"}
        />
      </StatGrid>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            投入记录
          </h3>
          <p className="text-basalt-xs text-basalt-muted-foreground">按操作日期倒序排列</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          {filteredLogs.length === 0 ? (
            <Empty title="暂无记录" description="调整筛选条件或点击右上角新增投入记录" />
          ) : (
            <div className="relative w-full overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.date}>日期</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.operationType}>类型</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.amount}>金额</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.pnl}>收益</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.unitCode}>资金单元</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.product}>产品</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.source}>来源</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.note}>备注</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.actions}>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.map((log) => {
                    const op = getOp(log.operationType);
                    const OpIcon = op.icon;
                    return (
                      <TableRow key={log.id} className={log.isDeleted ? "opacity-50" : ""}>
                        <TableCell className="whitespace-nowrap text-basalt-xs tabular-nums">
                          {formatOperationDate(log.operationDate)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 text-basalt-xs">
                            <OpIcon className={`size-3.5 ${op.color}`} />
                            <span>{op.label}</span>
                          </div>
                        </TableCell>
                        <TableCell
                          className={`text-right font-medium tabular-nums ${log.amount >= 0 ? "text-income" : "text-expense"}`}
                        >
                          {log.amount >= 0 ? "+" : ""}
                          {formatCurrencyFull(log.amount)}
                        </TableCell>
                        <TableCell
                          className={`text-right font-medium tabular-nums ${
                            log.pnl == null
                              ? "text-basalt-muted-foreground"
                              : log.pnl >= 0
                                ? "text-income"
                                : "text-expense"
                          }`}
                        >
                          {log.pnl == null
                            ? "-"
                            : `${log.pnl > 0 ? "+" : ""}${formatCurrencyFull(log.pnl)}`}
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
                          <Badge variant="outline">{getSourceLabel(log.source)}</Badge>
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate text-basalt-xs text-basalt-muted-foreground">
                          {log.note ?? "-"}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            {log.isDeleted ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="恢复记录"
                                onClick={() =>
                                  runLogAction(restoreContributionLog, log.id, "已恢复")
                                }
                                disabled={isPending}
                              >
                                <RotateCcw className="size-3.5" />
                              </Button>
                            ) : (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label="编辑记录"
                                  onClick={() => {
                                    setEditingLog(log);
                                    setFormOpen(true);
                                  }}
                                  disabled={isPending}
                                >
                                  <Pencil className="size-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="text-basalt-destructive"
                                  aria-label="删除记录"
                                  onClick={() =>
                                    runLogAction(deleteContributionLog, log.id, "已删除")
                                  }
                                  disabled={isPending}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </LayerCard.Body>
      </LayerCard>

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
    </div>
  );
}
