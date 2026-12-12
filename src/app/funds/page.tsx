import { Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { Landmark, Pencil, Trash2, X } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import { deleteUnit } from "@/app/actions";
import { type SerializedUnit, UnitEditor } from "@/components/capital/unit-editor";
import {
  CurrencyBadge,
  StatusBadge,
  StrategyBadge,
  TacticsBadge,
  UnitCodeBadge,
} from "@/components/shared/colored-badge";
import {
  IconBtn,
  PageTitle,
  SearchFilterActions,
  SectionCard,
  SelectField,
  SortHead,
  TableScroll,
  useRunAction,
  useSort,
} from "@/components/shared/ui-primitives";
import { sumCurrency } from "@/domain/currency-summary";
import { STRATEGIES, TACTICS, UNIT_STATUSES } from "@/lib/capital-enums";
import { formatCurrencyFull } from "@/lib/chart-config";
import { CAPITAL_TABLE_COLUMNS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { loadUnitsAndProducts } from "../loader-helpers";

export const fundsLoader = loadUnitsAndProducts;

type SortCol = "unitCode" | "amount" | "availableDate" | "status" | "strategy";
const EMPTY_FILTERS = { status: "all", strategy: "all", tactics: "all" };

export default function FundsPage() {
  const { serialized: units, products } = useLoaderData<typeof fundsLoader>();
  const revalidator = useRevalidator();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<SerializedUnit | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SerializedUnit | null>(null);
  const { sort, toggleSort } = useSort<SortCol>("unitCode");
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const { isPending, run } = useRunAction(() => revalidator.revalidate());

  const activeFilterCount = Object.values(filters).filter((v) => v !== "all").length;

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const dir = sort.dir === "asc" ? 1 : -1;
    return units
      .filter(
        (u) =>
          (!q ||
            [u.unitCode, u.strategy, u.tactics, u.productName, u.note].some((v) =>
              (v ?? "").toLowerCase().includes(q),
            )) &&
          (filters.status === "all" || u.status === filters.status) &&
          (filters.strategy === "all" || u.strategy === filters.strategy) &&
          (filters.tactics === "all" || u.tactics === filters.tactics),
      )
      .sort((a, b) => {
        if (sort.col === "amount") return (a.amount - b.amount) * dir;
        if (sort.col === "availableDate")
          return ((a.availableDate ?? "9999") > (b.availableDate ?? "9999") ? 1 : -1) * dir;
        if (sort.col === "status") return a.status.localeCompare(b.status) * dir;
        if (sort.col === "strategy") return a.strategy.localeCompare(b.strategy, "zh-CN") * dir;
        return a.unitCode.localeCompare(b.unitCode) * dir;
      });
  }, [units, search, filters, sort]);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Landmark}>资本单位管理</PageTitle>}
        description={
          <span className="tabular-nums">
            {filtered.length} / {units.length} 个单位 · CNY 总计{" "}
            {formatCurrencyFull(sumCurrency(filtered))}
          </span>
        }
        actions={
          <SearchFilterActions
            search={search}
            onSearch={setSearch}
            placeholder="搜索单位..."
            showFilters={showFilters}
            onToggleFilters={() => setShowFilters((v) => !v)}
            filterCount={activeFilterCount}
            onAdd={() => {
              setEditingUnit(null);
              setDialogOpen(true);
            }}
          />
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
              <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_FILTERS)}>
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
                <SelectField
                  key={key}
                  label={label}
                  value={filters[key]}
                  allOption={{ label: allLabel }}
                  options={options}
                  onChange={(v) => setFilters((f) => ({ ...f, [key]: v }))}
                />
              ))}
            </div>
          </LayerCard.Body>
        </LayerCard>
      )}

      <SectionCard title="单位列表">
        {filtered.length === 0 ? (
          <Empty
            title={search || activeFilterCount > 0 ? "未找到匹配的单位" : "暂无资本单位"}
            description="调整筛选条件或点击右上角新增资本单位"
          />
        ) : (
          <TableScroll>
            <TableHeader>
              <TableRow>
                <SortHead
                  col="unitCode"
                  label="编号"
                  sort={sort}
                  onToggle={toggleSort}
                  className={CAPITAL_TABLE_COLUMNS.unitCode}
                />
                <SortHead
                  col="amount"
                  label="金额"
                  sort={sort}
                  onToggle={toggleSort}
                  className={CAPITAL_TABLE_COLUMNS.amount}
                  alignEnd
                />
                <SortHead
                  col="strategy"
                  label="策略"
                  sort={sort}
                  onToggle={toggleSort}
                  className={CAPITAL_TABLE_COLUMNS.strategy}
                />
                <TableHead className={CAPITAL_TABLE_COLUMNS.tactics}>战术</TableHead>
                <TableHead className={CAPITAL_TABLE_COLUMNS.product}>产品</TableHead>
                <SortHead
                  col="status"
                  label="状态"
                  sort={sort}
                  onToggle={toggleSort}
                  className={CAPITAL_TABLE_COLUMNS.status}
                />
                <SortHead
                  col="availableDate"
                  label="可用日期"
                  sort={sort}
                  onToggle={toggleSort}
                  className={CAPITAL_TABLE_COLUMNS.date}
                />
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
                      <IconBtn
                        icon={Pencil}
                        label={`编辑 ${unit.unitCode}`}
                        onClick={() => {
                          setEditingUnit(unit);
                          setDialogOpen(true);
                        }}
                      />
                      <IconBtn
                        icon={Trash2}
                        label={`删除 ${unit.unitCode}`}
                        destructive
                        onClick={() => setDeleteTarget(unit)}
                        disabled={isPending}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableScroll>
        )}
      </SectionCard>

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
          run(
            () => deleteUnit(deleteTarget.id, deleteTarget.version),
            "资本单位已删除",
            () => setDeleteTarget(null),
          );
        }}
        loading={isPending}
      />
    </div>
  );
}
