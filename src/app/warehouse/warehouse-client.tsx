import { Badge, Button, LayerCard } from "@nocoo/basalt";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@nocoo/basalt/components/collapsible";
import { Empty } from "@nocoo/basalt/components/empty";
import { Input } from "@nocoo/basalt/components/input";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tooltip, TooltipContent, TooltipTrigger } from "@nocoo/basalt/components/tooltip";
import {
  Building2,
  ChevronDown,
  Clock,
  Compass,
  Flag,
  Layers,
  Package,
  RotateCcw,
  Search,
  Target,
  Warehouse,
  X,
  Zap,
} from "@nocoo/basalt/icons";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRevalidator, useSearchParams } from "react-router";
import { type SerializedUnit, UnitEditor } from "@/components/capital/unit-editor";
import { UnitTooltip } from "@/components/capital/unit-tooltip";
import {
  ChannelBadge,
  ProductBadge,
  StatusBadge,
  StrategyBadge,
  TacticsBadge,
} from "@/components/shared/colored-badge";
import { sumCurrency } from "@/domain/currency-summary";
import type { DomainProduct } from "@/domain/types";
import { STRATEGIES, TACTICS, UNIT_STATUSES } from "@/lib/capital-enums";
import { formatCurrencyFull } from "@/lib/chart-config";
import {
  getAvailabilityToken,
  getProductCategoryToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  withAlpha,
} from "@/lib/palette";
import { cn } from "@/lib/utils";

const AVAILABILITY_OPTIONS = [
  { value: "available", label: "已可用", tone: "success" as const },
  { value: "soon", label: "即将可用", tone: "warning" as const },
  { value: "locked", label: "锁定中", tone: "danger" as const },
];
type AvailabilityFilter = "all" | "available" | "soon" | "locked";
type GroupByOption = "strategy" | "status" | "tactics";

const GROUP_BY_OPTIONS: { value: GroupByOption; label: string }[] = [
  { value: "strategy", label: "按策略" },
  { value: "status", label: "按状态" },
  { value: "tactics", label: "按战术" },
];

const FLAGGED_CATEGORY = "现金+";
const FLAGGED_TOKEN = getProductCategoryToken(FLAGGED_CATEGORY);
const STORAGE_KEY = "warehouse-filters";

interface FilterState {
  groupBy: GroupByOption;
  status: string;
  strategy: string;
  tactics: string;
  channel: string;
  product: string;
  availability: AvailabilityFilter;
  filtersCollapsed: boolean;
}

const DEFAULT_FILTERS: FilterState = {
  groupBy: "strategy",
  status: "all",
  strategy: "all",
  tactics: "all",
  channel: "all",
  product: "all",
  availability: "all",
  filtersCollapsed: false,
};

function loadFilters(): FilterState {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    return raw
      ? { ...DEFAULT_FILTERS, ...(JSON.parse(raw) as Partial<FilterState>) }
      : DEFAULT_FILTERS;
  } catch {
    return DEFAULT_FILTERS;
  }
}

const getSeriesPrefix = (code: string) => code.match(/^([A-Z]+\d+)/)?.[1] ?? code;
const getGroupToken = (name: string, by: GroupByOption) =>
  by === "strategy"
    ? getStrategyToken(name)
    : by === "tactics"
      ? getTacticsToken(name)
      : getStatusToken(name);

export function WarehouseClient({
  units,
  products,
}: {
  units: SerializedUnit[];
  products: DomainProduct[];
}) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [filters, setFilters] = useState<FilterState>(loadFilters);
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [selectedUnit, setSelectedUnit] = useState<SerializedUnit | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const patch = (next: Partial<FilterState>) =>
    setFilters((prev) => {
      const merged = { ...prev, ...next };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }
      return merged;
    });

  const toggle = <K extends "status" | "strategy" | "tactics" | "channel" | "product">(
    key: K,
    val: string,
  ) => patch({ [key]: filters[key] === val ? "all" : val });

  const { channels, productNames, productById, categoryByName } = useMemo(() => {
    const ch = new Set<string>();
    const pn = new Set<string>();
    for (const u of units) {
      if (u.productChannel) ch.add(u.productChannel);
      if (u.productName) pn.add(u.productName);
    }
    return {
      channels: [...ch].sort(),
      productNames: [...pn].sort(),
      productById: new Map(products.map((p) => [p.id, p])),
      categoryByName: new Map(products.map((p) => [p.name, p.category])),
    };
  }, [units, products]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "/" && !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && document.activeElement === searchInputRef.current) {
        setSearch("");
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: sync URL only when search text changes
  useEffect(() => {
    if (search === (searchParams.get("q") ?? "")) return;
    const params = new URLSearchParams(searchParams.toString());
    if (search) params.set("q", search);
    else params.delete("q");
    navigate(params.toString() ? `?${params}` : window.location.pathname, {
      replace: true,
      preventScrollReset: true,
    });
  }, [search]);

  const activeFilterCount = [
    filters.status,
    filters.strategy,
    filters.tactics,
    filters.channel,
    filters.product,
    filters.availability,
  ].filter((v) => v !== "all").length;
  const hasActiveFilters =
    activeFilterCount > 0 || Boolean(search) || filters.groupBy !== "strategy";

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return units.filter((u) => {
      if (
        q &&
        ![
          u.unitCode,
          u.strategy,
          u.tactics,
          u.productName,
          u.productChannel,
          u.status,
          u.currency,
        ].some((v) => (v ?? "").toLowerCase().includes(q))
      )
        return false;
      if (filters.status !== "all" && u.status !== filters.status) return false;
      if (filters.strategy !== "all" && u.strategy !== filters.strategy) return false;
      if (filters.tactics !== "all" && u.tactics !== filters.tactics) return false;
      if (filters.channel !== "all" && u.productChannel !== filters.channel) return false;
      if (filters.product !== "all" && u.productName !== filters.product) return false;
      if (filters.availability !== "all") {
        const d = u.daysUntilAvailable;
        if (filters.availability === "available" && (d == null || d > 0)) return false;
        if (filters.availability === "soon" && (d == null || d <= 0 || d > 30)) return false;
        if (filters.availability === "locked" && (d == null || d <= 30)) return false;
      }
      return true;
    });
  }, [units, search, filters]);

  const groupedUnits = useMemo(() => {
    const map = new Map<string, SerializedUnit[]>();
    for (const u of [...filtered].sort((a, b) => a.unitCode.localeCompare(b.unitCode))) {
      const key = u[filters.groupBy];
      const bucket = map.get(key) ?? [];
      bucket.push(u);
      map.set(key, bucket);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filtered, filters.groupBy]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Warehouse className="size-5 text-basalt-primary" />
            资本仓库
          </span>
        }
        description={
          <span className="tabular-nums">
            {groupedUnits.length}个分组 · {filtered.length}个单位 · CNY{" "}
            {formatCurrencyFull(sumCurrency(filtered))}
          </span>
        }
        actions={
          <div className="relative shrink-0">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-basalt-muted-foreground" />
            <Input
              ref={searchInputRef}
              placeholder="筛选 /"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-[140px] pl-8 pr-8 sm:w-[180px]"
            />
            {search && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="清除搜索"
                className="absolute right-0 top-1/2 -translate-y-1/2"
                type="button"
                onClick={() => {
                  setSearch("");
                  searchInputRef.current?.focus();
                }}
              >
                <X className="size-3.5" />
              </Button>
            )}
          </div>
        }
      />

      <Collapsible
        open={!filters.filtersCollapsed}
        onOpenChange={(open) => patch({ filtersCollapsed: !open })}
      >
        <div className="flex items-center gap-2">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm">
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform duration-150",
                  filters.filtersCollapsed && "-rotate-90",
                )}
              />
              <span>筛选</span>
              {activeFilterCount > 0 && <Badge tone="info">{activeFilterCount}</Badge>}
            </Button>
          </CollapsibleTrigger>
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="重置所有筛选"
              className="ml-auto"
              type="button"
              onClick={() => {
                patch({ ...DEFAULT_FILTERS, filtersCollapsed: filters.filtersCollapsed });
                setSearch("");
              }}
            >
              <RotateCcw className="mr-1 size-3.5" />
              重置
            </Button>
          )}
        </div>

        <CollapsibleContent unstyled className="pt-2">
          <LayerCard.Well className="space-y-2">
            <FilterRow icon={<Layers className="size-3.5" />} label="分组">
              {GROUP_BY_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  variant={filters.groupBy === opt.value ? "secondary" : "ghost"}
                  size="sm"
                  aria-pressed={filters.groupBy === opt.value}
                  type="button"
                  onClick={() => patch({ groupBy: opt.value })}
                >
                  {opt.label}
                </Button>
              ))}
            </FilterRow>
            <FilterRow
              icon={<Clock className="size-3.5" />}
              label="可用"
              clearable={filters.availability !== "all"}
              onClear={() => patch({ availability: "all" })}
            >
              {AVAILABILITY_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  variant="ghost"
                  size="sm"
                  aria-pressed={filters.availability === opt.value}
                  type="button"
                  onClick={() =>
                    patch({
                      availability:
                        filters.availability === opt.value
                          ? "all"
                          : (opt.value as AvailabilityFilter),
                    })
                  }
                >
                  <Badge tone={opt.tone}>{opt.label}</Badge>
                </Button>
              ))}
            </FilterRow>
            <FilterRow
              icon={<Flag className="size-3.5" />}
              label="状态"
              clearable={filters.status !== "all"}
              onClear={() => patch({ status: "all" })}
            >
              {UNIT_STATUSES.map((s) => (
                <Button
                  key={s}
                  variant="ghost"
                  size="sm"
                  aria-pressed={filters.status === s}
                  type="button"
                  onClick={() => toggle("status", s)}
                >
                  <StatusBadge status={s} />
                </Button>
              ))}
            </FilterRow>
            <FilterRow
              icon={<Compass className="size-3.5" />}
              label="策略"
              clearable={filters.strategy !== "all"}
              onClear={() => patch({ strategy: "all" })}
            >
              {STRATEGIES.map((s) => (
                <Button
                  key={s}
                  variant="ghost"
                  size="sm"
                  aria-pressed={filters.strategy === s}
                  type="button"
                  onClick={() => toggle("strategy", s)}
                >
                  <StrategyBadge strategy={s} />
                </Button>
              ))}
            </FilterRow>
            <FilterRow
              icon={<Target className="size-3.5" />}
              label="战术"
              clearable={filters.tactics !== "all"}
              onClear={() => patch({ tactics: "all" })}
            >
              {TACTICS.map((t) => (
                <Button
                  key={t}
                  variant="ghost"
                  size="sm"
                  aria-pressed={filters.tactics === t}
                  type="button"
                  onClick={() => toggle("tactics", t)}
                >
                  <TacticsBadge tactics={t} />
                </Button>
              ))}
            </FilterRow>
            {channels.length > 0 && (
              <FilterRow
                icon={<Building2 className="size-3.5" />}
                label="渠道"
                clearable={filters.channel !== "all"}
                onClear={() => patch({ channel: "all" })}
              >
                {channels.map((c) => (
                  <Button
                    key={c}
                    variant="ghost"
                    size="sm"
                    aria-pressed={filters.channel === c}
                    type="button"
                    onClick={() => toggle("channel", c)}
                  >
                    <ChannelBadge channel={c} />
                  </Button>
                ))}
              </FilterRow>
            )}
            {productNames.length > 0 && (
              <FilterRow
                icon={<Package className="size-3.5" />}
                label="产品"
                clearable={filters.product !== "all"}
                onClear={() => patch({ product: "all" })}
              >
                {productNames.map((p) => (
                  <Button
                    key={p}
                    variant="ghost"
                    size="sm"
                    aria-pressed={filters.product === p}
                    type="button"
                    onClick={() => toggle("product", p)}
                  >
                    <ProductBadge productName={p} category={categoryByName.get(p)} />
                  </Button>
                ))}
              </FilterRow>
            )}
          </LayerCard.Well>
        </CollapsibleContent>
      </Collapsible>

      {groupedUnits.map(([groupName, groupUnits]) => {
        const colorToken = getGroupToken(groupName, filters.groupBy);
        return (
          <section key={groupName} className="space-y-2.5">
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 rounded-sm"
                style={{ backgroundColor: withAlpha(colorToken, 1) }}
              />
              <h2 className="text-basalt-sm font-semibold text-basalt-foreground">{groupName}</h2>
              <span className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                {groupUnits.length}个 · CNY {formatCurrencyFull(sumCurrency(groupUnits))}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 xs:grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-8 3xl:grid-cols-9 4xl:grid-cols-10">
              {groupUnits.map((unit) => {
                const strategyToken = getStrategyToken(unit.strategy);
                const availToken = getAvailabilityToken(unit.daysUntilAvailable, unit.status);
                const product = unit.productId ? (productById.get(unit.productId) ?? null) : null;
                const isFlagged = (unit.productCategory ?? product?.category) === FLAGGED_CATEGORY;
                const availText =
                  unit.daysUntilAvailable != null
                    ? unit.daysUntilAvailable <= 0
                      ? unit.daysUntilLocked != null
                        ? `已可用 · 剩${unit.daysUntilLocked}天`
                        : "已可用"
                      : unit.daysUntilAvailable <= 30
                        ? `${unit.daysUntilAvailable}天`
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
                        className="relative flex w-full cursor-pointer flex-col overflow-hidden rounded-basalt-lg border text-left text-basalt-foreground transition-[filter,transform] duration-150 hover:brightness-[0.97] active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-basalt-ring focus-visible:ring-offset-1 dark:hover:brightness-110"
                        style={{
                          backgroundColor: withAlpha(availToken, 0.1),
                          borderColor: withAlpha(availToken, 0.22),
                        }}
                        onClick={() => {
                          setSelectedUnit(unit);
                          setEditorOpen(true);
                        }}
                      >
                        <div
                          className="absolute left-0 top-0 h-full w-1"
                          style={{ backgroundColor: withAlpha(strategyToken, 1) }}
                        />
                        {isFlagged && (
                          <div
                            className="pointer-events-none absolute right-0 top-0 size-5 sm:size-6"
                            style={{
                              backgroundColor: withAlpha(FLAGGED_TOKEN, 1),
                              clipPath: "polygon(100% 0, 0 0, 100% 100%)",
                            }}
                            aria-hidden="true"
                          >
                            <Zap className="absolute right-1 top-1 size-2.5 fill-white/80 text-white/80" />
                          </div>
                        )}
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-end overflow-hidden pr-2">
                          <span
                            className="font-display text-2xl font-black leading-none"
                            style={{ color: withAlpha(strategyToken, 0.28) }}
                          >
                            {getSeriesPrefix(unit.unitCode)}
                          </span>
                        </div>
                        <div className="relative min-h-0 flex-1 space-y-0.5 p-2 pl-3">
                          <p className="text-basalt-xs font-bold text-basalt-foreground tabular-nums">
                            {formatCurrencyFull(unit.amount)}
                          </p>
                          <p className="truncate text-basalt-xs text-basalt-muted-foreground">
                            {filters.groupBy === "tactics" ? unit.strategy : unit.tactics}
                          </p>
                          {availText && (
                            <p
                              className="text-basalt-xs font-medium tabular-nums"
                              style={{ color: withAlpha(availToken, 1) }}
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

      {filtered.length === 0 && (
        <Empty
          title={search || activeFilterCount > 0 ? "未找到匹配的单位" : "暂无资本单位"}
          description="尝试调整筛选条件或前往资金管理新增资本单位"
        />
      )}

      <UnitEditor
        unit={selectedUnit}
        products={products}
        units={units}
        open={editorOpen}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setSelectedUnit(null);
        }}
        onSuccess={() => revalidator.revalidate()}
      />
    </div>
  );
}

function FilterRow({
  icon,
  label,
  clearable,
  onClear,
  children,
}: {
  icon: ReactNode;
  label: string;
  clearable?: boolean;
  onClear?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className="flex w-14 shrink-0 items-center gap-1 pt-1.5 text-basalt-xs text-basalt-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {children}
        {clearable && onClear && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`清除${label}筛选`}
            type="button"
            onClick={onClear}
          >
            <X className="size-3" />
          </Button>
        )}
      </div>
    </div>
  );
}
