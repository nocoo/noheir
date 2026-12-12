import { Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortableHeader,
} from "@nocoo/basalt/components/table";
import { toast } from "@nocoo/basalt/components/toast";
import { Filter, Landmark, Pencil, Plus, Search, Trash2, X } from "@nocoo/basalt/icons";
import { useMemo, useState, useTransition } from "react";
import { useRevalidator } from "react-router";
import { deleteUnit } from "@/app/actions/unit-actions";
import { type SerializedUnit, UnitEditor } from "@/components/capital/unit-editor";
import {
  CurrencyBadge,
  StatusBadge,
  StrategyBadge,
  TacticsBadge,
  UnitCodeBadge,
} from "@/components/shared/colored-badge";
import { sumCurrency } from "@/domain/currency-summary";
import type { DomainProduct } from "@/domain/types";
import { STRATEGIES, TACTICS, UNIT_STATUSES } from "@/lib/capital-enums";
import { formatCurrencyFull } from "@/lib/chart-config";
import { CAPITAL_TABLE_COLUMNS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";

type SortField = "unitCode" | "amount" | "availableDate" | "status" | "strategy";

export function FundsClient({
  units,
  products,
}: {
  units: SerializedUnit[];
  products: DomainProduct[];
}) {
  const revalidator = useRevalidator();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<SerializedUnit | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SerializedUnit | null>(null);
  const [sort, setSort] = useState<{ field: SortField; dir: "asc" | "desc" }>({
    field: "unitCode",
    dir: "asc",
  });
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({ status: "all", strategy: "all", tactics: "all" });
  const [isPending, startTransition] = useTransition();

  const activeFilterCount = Object.values(filters).filter((v) => v !== "all").length;

  const toggleSort = (field: SortField) =>
    setSort((s) =>
      s.field === field ? { field, dir: s.dir === "asc" ? "desc" : "asc" } : { field, dir: "asc" },
    );
  const ariaSort = (field: SortField): "ascending" | "descending" | "none" =>
    sort.field !== field ? "none" : sort.dir === "asc" ? "ascending" : "descending";

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const list = units.filter((u) => {
      if (
        q &&
        !(
          u.unitCode.toLowerCase().includes(q) ||
          u.strategy.includes(search) ||
          u.tactics.includes(search) ||
          (u.productName ?? "").includes(search) ||
          (u.note ?? "").includes(search)
        )
      )
        return false;
      if (filters.status !== "all" && u.status !== filters.status) return false;
      if (filters.strategy !== "all" && u.strategy !== filters.strategy) return false;
      if (filters.tactics !== "all" && u.tactics !== filters.tactics) return false;
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      if (sort.field === "amount") return (a.amount - b.amount) * dir;
      if (sort.field === "availableDate")
        return ((a.availableDate ?? "9999") > (b.availableDate ?? "9999") ? 1 : -1) * dir;
      if (sort.field === "status") return a.status.localeCompare(b.status) * dir;
      if (sort.field === "strategy") return a.strategy.localeCompare(b.strategy, "zh-CN") * dir;
      return a.unitCode.localeCompare(b.unitCode) * dir;
    });
  }, [units, search, filters, sort]);

  const sortHead = (field: SortField, label: string, className: string, alignEnd = false) => (
    <TableHead className={className} aria-sort={ariaSort(field)}>
      <TableSortableHeader
        {...(sort.field === field ? { sorted: sort.dir } : {})}
        {...(alignEnd ? { textAlign: "end" as const } : {})}
        onClick={() => toggleSort(field)}
      >
        {label}
      </TableSortableHeader>
    </TableHead>
  );

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Landmark className="size-5 text-basalt-primary" />
            资本单位管理
          </span>
        }
        description={
          <span className="tabular-nums">
            {filtered.length} / {units.length} 个单位 · CNY 总计{" "}
            {formatCurrencyFull(sumCurrency(filtered))}
          </span>
        }
        actions={
          <>
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-basalt-muted-foreground" />
              <Input
                placeholder="搜索单位..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 sm:w-[200px]"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={showFilters}
              className="shrink-0"
              onClick={() => setShowFilters((v) => !v)}
            >
              <Filter className="mr-1 size-4" />
              筛选
              {activeFilterCount > 0 && <Badge className="ml-1">{activeFilterCount}</Badge>}
            </Button>
            <Button
              size="sm"
              className="shrink-0"
              onClick={() => {
                setEditingUnit(null);
                setDialogOpen(true);
              }}
            >
              <Plus className="mr-1 size-4" />
              新增
            </Button>
          </>
        }
      />

      <UnitEditor
        unit={editingUnit}
        products={products}
        units={units}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSuccess={() => revalidator.revalidate()}
      />

      {showFilters && (
        <LayerCard>
          <LayerCard.Body className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-basalt-sm font-medium">筛选条件</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setFilters({ status: "all", strategy: "all", tactics: "all" })}
              >
                <X className="mr-1 size-3.5" />
                重置
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  ["status", "状态", "全部状态", UNIT_STATUSES],
                  ["strategy", "策略", "全部策略", STRATEGIES],
                  ["tactics", "战术", "全部战术", TACTICS],
                ] as const
              ).map(([key, label, allLabel, options]) => (
                <div key={key} className="space-y-1.5">
                  <Label className="text-basalt-xs text-basalt-muted-foreground">{label}</Label>
                  <Select
                    value={filters[key]}
                    onValueChange={(v) => setFilters((f) => ({ ...f, [key]: v }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{allLabel}</SelectItem>
                      {options.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </LayerCard.Body>
        </LayerCard>
      )}

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            单位列表
          </h3>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          {filtered.length === 0 ? (
            <Empty
              title={search || activeFilterCount > 0 ? "未找到匹配的单位" : "暂无资本单位"}
              description="调整筛选条件或点击右上角新增资本单位"
            />
          ) : (
            <div className="relative w-full overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {sortHead("unitCode", "编号", CAPITAL_TABLE_COLUMNS.unitCode)}
                    {sortHead("amount", "金额", CAPITAL_TABLE_COLUMNS.amount, true)}
                    {sortHead("strategy", "策略", CAPITAL_TABLE_COLUMNS.strategy)}
                    <TableHead className={CAPITAL_TABLE_COLUMNS.tactics}>战术</TableHead>
                    <TableHead className={CAPITAL_TABLE_COLUMNS.product}>产品</TableHead>
                    {sortHead("status", "状态", CAPITAL_TABLE_COLUMNS.status)}
                    {sortHead("availableDate", "可用日期", CAPITAL_TABLE_COLUMNS.date)}
                    <TableHead className={CAPITAL_TABLE_COLUMNS.actions}>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((unit) => (
                    <TableRow key={unit.id}>
                      <TableCell>
                        <UnitCodeBadge unitCode={unit.unitCode} />
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums">
                        {formatCurrencyFull(unit.amount)}{" "}
                        <CurrencyBadge
                          currency={unit.currency}
                          className="ml-1 text-basalt-xs font-normal"
                        />
                      </TableCell>
                      <TableCell>
                        <StrategyBadge strategy={unit.strategy} />
                      </TableCell>
                      <TableCell>
                        <TacticsBadge tactics={unit.tactics} />
                      </TableCell>
                      <TableCell className="text-basalt-xs text-basalt-muted-foreground">
                        {unit.productName ?? "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={unit.status} />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <span
                          className={cn(
                            "text-basalt-sm font-medium",
                            unit.isAvailable
                              ? "text-basalt-success"
                              : unit.daysUntilAvailable != null && unit.daysUntilAvailable <= 30
                                ? "text-basalt-warning"
                                : unit.daysUntilAvailable != null
                                  ? "text-basalt-destructive"
                                  : "text-basalt-muted-foreground",
                          )}
                        >
                          {unit.availableDate ?? "—"}
                          {unit.daysUntilAvailable != null && (
                            <span className="ml-1 text-basalt-xs">
                              (
                              {unit.isAvailable
                                ? "可用"
                                : unit.daysUntilAvailable <= 30
                                  ? `${unit.daysUntilAvailable}天`
                                  : "锁定中"}
                              )
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`编辑 ${unit.unitCode}`}
                            onClick={() => {
                              setEditingUnit(unit);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-basalt-destructive"
                            aria-label={`删除 ${unit.unitCode}`}
                            onClick={() => setDeleteTarget(unit)}
                            disabled={isPending}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </LayerCard.Body>
      </LayerCard>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除资本单位"
        description={`确定要删除单位「${deleteTarget?.unitCode ?? ""}」吗？此操作不可撤销。`}
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (!deleteTarget) return;
          startTransition(async () => {
            const res = await deleteUnit(deleteTarget.id, deleteTarget.version);
            if (res.success) {
              toast.success("资本单位已删除");
              revalidator.revalidate();
            } else {
              toast.danger(res.error);
            }
            setDeleteTarget(null);
          });
        }}
        loading={isPending}
      />
    </div>
  );
}
