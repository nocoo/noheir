import { Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { toast } from "@nocoo/basalt/components/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@nocoo/basalt/components/tooltip";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Coins,
  Package,
  Pencil,
  Percent,
  Plus,
  Trash2,
  Warehouse,
} from "@nocoo/basalt/icons";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { Link, useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";

import { createProduct, deleteProduct, updateProduct } from "@/app/actions";
import { CategoryBadge, ChannelBadge, CurrencyBadge } from "@/components/shared/colored-badge";
import { YieldLockBubbleChart } from "@/components/shared/finance-charts";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { KpiStrip } from "@/components/shared/kpi-strip";
import {
  focusFirstInvalid,
  FormActions,
  FormDialog,
  IconBtn,
  InputField,
  PageTitle,
  SectionCard,
  SelectField,
  useRunAction,
} from "@/components/shared/ui-primitives";
import { FilterChip, UrlFilterBar } from "@/components/shared/url-filter-bar";
import {
  buildProductMetrics,
  type ProductMetricsRow,
  type ProductReturnRisk,
} from "@/domain/assets/product-metrics";
import {
  DEFAULT_MAX_RETURN_RATE,
  DEFAULT_MIN_RETURN_RATE,
  getReturnRateTextClass,
} from "@/domain/settings";
import type { DomainProduct } from "@/domain/types";
import { CHANNELS, PRODUCT_CATEGORIES } from "@/lib/capital-enums";
import { toDomainProduct, toDomainUnit } from "@/lib/capital-mappers";
import { formatCurrencyFull, formatMoney } from "@/lib/chart-config";
import { buildYieldLockBubbles } from "@/lib/chart-transforms";
import { financeApi } from "@/lib/finance-api";
import {
  clearFilterParams,
  countActiveFilters,
  readFilterParams,
  writeFilterParams,
} from "@/lib/url-filters";
import { workerDbClient } from "@/lib/worker-db-client";

export async function capitalProductsLoader() {
  const [productsRes, unitsRes, prefsRes] = await Promise.all([
    workerDbClient.listProducts({ includeArchived: true }),
    workerDbClient.listUnits({ with_products: true }),
    financeApi.getFinancialPreferences(),
  ]);
  const products = productsRes.products.map((r) => toDomainProduct(r as Record<string, unknown>));
  const units = unitsRes.units.map((r) => toDomainUnit(r as Record<string, unknown>));
  const minReturnRate = prefsRes.data.minReturnRate ?? DEFAULT_MIN_RETURN_RATE;
  const maxReturnRate = prefsRes.data.maxReturnRate ?? DEFAULT_MAX_RETURN_RATE;
  const { rows, summary } = buildProductMetrics(products, units, { minReturnRate, maxReturnRate });
  return {
    products,
    units,
    rows,
    summary,
    minReturnRate,
    maxReturnRate,
  };
}

const CURRENCY_OPTS = [
  { value: "CNY", label: "人民币 CNY" },
  { value: "USD", label: "美元 USD" },
  { value: "HKD", label: "港币 HKD" },
];

const FILTER_DEFAULTS = {
  q: "",
  channel: "all",
  category: "all",
  currency: "all",
  archived: "",
};

type ProductFilterValues = typeof FILTER_DEFAULTS;

export default function CapitalProductsPage() {
  const { products, units, rows, summary, minReturnRate, maxReturnRate } =
    useLoaderData<typeof capitalProductsLoader>();
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => readFilterParams(searchParams, FILTER_DEFAULTS), [searchParams]);
  const activeFilterCount = countActiveFilters(filters, FILTER_DEFAULTS);

  const editFromParam = useMemo(() => {
    const id = searchParams.get("edit");
    return id ? (products.find((p) => p.id === id) ?? null) : null;
  }, [searchParams, products]);

  const [dialogOpen, setDialogOpen] = useState(() => editFromParam !== null);
  const [editing, setEditing] = useState<DomainProduct | null>(editFromParam);
  const [deleteTarget, setDeleteTarget] = useState<DomainProduct | null>(null);
  const { isPending, run: runMutation } = useRunAction(() => revalidator.revalidate());

  const updateFilter = useCallback(
    (patch: Partial<ProductFilterValues>) => {
      const next = writeFilterParams(searchParams, patch, FILTER_DEFAULTS);
      setSearchParams(next, { replace: true, preventScrollReset: true });
    },
    [searchParams, setSearchParams],
  );

  const clearAllFilters = useCallback(() => {
    const next = clearFilterParams(searchParams, FILTER_DEFAULTS);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }, [searchParams, setSearchParams]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const showArchived = filters.archived === "1";
    return rows.filter(({ product: p, currency }) => {
      if (!showArchived && p.isArchived) return false;
      if (
        q &&
        ![p.name, p.code, p.channel, p.category].some((v) => (v ?? "").toLowerCase().includes(q))
      )
        return false;
      if (filters.channel !== "all" && p.channel !== filters.channel) return false;
      if (filters.category !== "all" && p.category !== filters.category) return false;
      return filters.currency === "all" || currency === filters.currency;
    });
  }, [rows, filters]);

  const bubbles = useMemo(
    () =>
      buildYieldLockBubbles(
        filtered.map((r) => r.product),
        units,
      ),
    [filtered, units],
  );

  const nonCnySubtitle = useMemo(() => {
    if (summary.nonCnyTotals.length === 0) return "已关联在投资金单元总额";
    return `另含 ${summary.nonCnyTotals.map((t) => formatMoney(t.amount, t.currency)).join(" · ")}`;
  }, [summary.nonCnyTotals]);

  const columns = useMemo<DataTableColumn<ProductMetricsRow>[]>(
    () => [
      {
        id: "name",
        header: "产品名称",
        sortable: true,
        sortValue: (r) => r.product.name,
        accessor: (r) => (
          <div className={r.product.isArchived ? "opacity-60" : undefined}>
            <div className="flex items-center gap-1.5 font-medium">
              <span>{r.product.name}</span>
              {r.product.isArchived && (
                <Badge tone="warning" className="whitespace-nowrap">
                  已存档
                </Badge>
              )}
            </div>
            {r.product.code && (
              <p className="font-mono text-basalt-xs text-basalt-muted-foreground">
                {r.product.code}
              </p>
            )}
          </div>
        ),
      },
      {
        id: "channel",
        header: "渠道",
        sortable: true,
        sortValue: (r) => r.product.channel ?? "",
        accessor: (r) =>
          r.product.channel ? (
            <ChannelBadge channel={r.product.channel} />
          ) : (
            <span className="text-basalt-muted-foreground">—</span>
          ),
      },
      {
        id: "category",
        header: "类别",
        sortable: true,
        sortValue: (r) => r.product.category ?? "",
        accessor: (r) =>
          r.product.category ? (
            <CategoryBadge category={r.product.category} />
          ) : (
            <span className="text-basalt-muted-foreground">—</span>
          ),
      },
      {
        id: "lockPeriodDays",
        header: "锁定期",
        sortable: true,
        sortValue: (r) => r.product.lockPeriodDays ?? -1,
        accessor: (r) =>
          r.product.lockPeriodDays != null ? (
            <span className="whitespace-nowrap tabular-nums">
              {r.product.lockPeriodDays}天
              {r.product.openDays != null && r.product.cycleDays != null && (
                <span className="ml-1 text-basalt-xs text-basalt-muted-foreground">
                  ({r.product.openDays}/{r.product.cycleDays})
                </span>
              )}
            </span>
          ) : (
            <span className="text-basalt-muted-foreground">—</span>
          ),
      },
      {
        id: "annualReturnRate",
        header: "预期年化",
        sortable: true,
        sortValue: (r) => r.yieldPct ?? -1,
        accessor: (r) =>
          r.product.annualReturnRate != null ? (
            <ReturnRateCell
              rate={r.product.annualReturnRate}
              riskFlag={r.riskFlag}
              minReturnRate={minReturnRate}
              maxReturnRate={maxReturnRate}
            />
          ) : (
            <span className="text-basalt-muted-foreground">—</span>
          ),
      },
      {
        id: "aum",
        header: "资金规模",
        textAlign: "end",
        sortable: true,
        sortValue: (r) => r.aum,
        accessor: (r) => (
          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap tabular-nums">
            <span className={r.aum > 0 ? "font-medium" : "text-basalt-muted-foreground"}>
              {r.aum > 0 ? formatMoney(r.aum, r.currency) : "—"}
            </span>
            {r.currency !== "CNY" && <CurrencyBadge currency={r.currency} />}
          </div>
        ),
      },
      {
        id: "unitCount",
        header: "单元数",
        textAlign: "end",
        sortable: true,
        sortValue: (r) => r.unitCount,
        accessor: (r) =>
          r.unitCount > 0 ? (
            <Link
              to={`/capital/units?q=${encodeURIComponent(r.product.name)}`}
              className="inline-flex items-center justify-end font-medium tabular-nums text-basalt-primary hover:underline"
            >
              {r.unitCount}
            </Link>
          ) : (
            <span className="tabular-nums text-basalt-muted-foreground">0</span>
          ),
      },
      {
        id: "portfolioShare",
        header: "组合占比",
        textAlign: "end",
        sortable: true,
        sortValue: (r) => r.portfolioShare ?? -1,
        accessor: (r) =>
          r.portfolioShare == null ? (
            <span className="text-basalt-xs text-basalt-muted-foreground">外币</span>
          ) : r.portfolioShare > 0 ? (
            <span className="tabular-nums">{r.portfolioShare.toFixed(1)}%</span>
          ) : (
            <span className="tabular-nums text-basalt-muted-foreground">—</span>
          ),
      },
      {
        id: "actions",
        header: "操作",
        textAlign: "end",
        width: "136px",
        accessor: (r) => {
          const p = r.product;
          return (
            <div className="flex justify-end gap-1">
              {r.unitCount > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`查看 ${p.name} 的关联资金单元`}
                      asChild
                    >
                      <Link to={`/capital/units?q=${encodeURIComponent(p.name)}`}>
                        <Warehouse className="size-3.5" />
                      </Link>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>查看关联的 {r.unitCount} 个资金单元</TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <IconBtn
                    icon={p.isArchived ? ArchiveRestore : Archive}
                    label={`${p.isArchived ? "取消存档" : "存档"} ${p.name}`}
                    onClick={() =>
                      runMutation(
                        () => updateProduct(p.id, { isArchived: !p.isArchived }, p.version),
                        p.isArchived ? "已取消存档" : "已存档",
                      )
                    }
                    disabled={isPending}
                  />
                </TooltipTrigger>
                <TooltipContent>{p.isArchived ? "取消存档" : "存档"}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <IconBtn
                    icon={Pencil}
                    label={`编辑 ${p.name}`}
                    onClick={() => {
                      setEditing(p);
                      setDialogOpen(true);
                    }}
                  />
                </TooltipTrigger>
                <TooltipContent>编辑产品</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <IconBtn
                    icon={Trash2}
                    label={`删除 ${p.name}`}
                    destructive
                    onClick={() => setDeleteTarget(p)}
                    disabled={isPending}
                  />
                </TooltipTrigger>
                <TooltipContent>删除产品</TooltipContent>
              </Tooltip>
            </div>
          );
        },
      },
    ],
    [minReturnRate, maxReturnRate, runMutation, isPending],
  );

  const filterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; value: string; onRemove: () => void }> = [];
    if (filters.q.trim()) {
      chips.push({
        key: "q",
        label: "搜索",
        value: filters.q.trim(),
        onRemove: () => updateFilter({ q: "" }),
      });
    }
    if (filters.channel !== "all") {
      chips.push({
        key: "channel",
        label: "渠道",
        value: filters.channel,
        onRemove: () => updateFilter({ channel: "all" }),
      });
    }
    if (filters.category !== "all") {
      chips.push({
        key: "category",
        label: "类别",
        value: filters.category,
        onRemove: () => updateFilter({ category: "all" }),
      });
    }
    if (filters.currency !== "all") {
      chips.push({
        key: "currency",
        label: "币种",
        value: filters.currency,
        onRemove: () => updateFilter({ currency: "all" }),
      });
    }
    if (filters.archived === "1") {
      chips.push({
        key: "archived",
        label: "状态",
        value: "含已存档",
        onRemove: () => updateFilter({ archived: "" }),
      });
    }
    return chips;
  }, [filters, updateFilter]);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Package}>产品目录</PageTitle>}
        description={`金融产品库 · 当前展示 ${filtered.length} 款（在售 ${summary.activeProductCount} 款）`}
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-1 size-4" />
            新增
          </Button>
        }
      />

      <KpiStrip
        columns={4}
        items={[
          {
            title: "在售产品",
            value: `${summary.activeProductCount} 款`,
            subtitle: `产品库总计 ${summary.totalProductCount} 款`,
            icon: Package,
            variant: "primary",
          },
          {
            title: "在投 CNY 规模",
            value: formatCurrencyFull(summary.totalCnyAum),
            subtitle: nonCnySubtitle,
            icon: Coins,
            variant: "income",
          },
          {
            title: "加权预期年化",
            value:
              summary.weightedYieldPct != null ? `${summary.weightedYieldPct.toFixed(2)}%` : "—",
            subtitle: `目标区间 ${minReturnRate}%–${maxReturnRate}%`,
            icon: Percent,
            variant: "primary",
          },
          {
            title: "收益率预警",
            value: `${summary.outOfRangeCount} 款`,
            subtitle: `${summary.highYieldCount} 款高于上限 · ${summary.lowYieldCount} 款低于下限`,
            icon: AlertTriangle,
            variant: summary.outOfRangeCount > 0 ? "warning" : "neutral",
          },
        ]}
      />

      <SectionCard
        title="锁定期 × 预期年化分布"
        description="横轴：锁定期（天） · 纵轴：预期年化（%） · 气泡面积：在投规模（AUM），绿色区域标示目标收益率区间"
      >
        <YieldLockBubbleChart
          ariaLabel="产品锁定期与预期年化收益率气泡图"
          bubbles={bubbles}
          minReturnRate={minReturnRate}
          maxReturnRate={maxReturnRate}
        />
      </SectionCard>

      <UrlFilterBar
        label="筛选产品目录"
        search={filters.q}
        onSearchChange={(q) => updateFilter({ q })}
        searchPlaceholder="搜索产品名称、代码、渠道..."
        enableSlashShortcut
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
        <SelectField
          ariaLabel="销售渠道"
          value={filters.channel}
          placeholder="渠道"
          allOption={{ label: "全部渠道" }}
          options={CHANNELS}
          triggerClassName="w-[132px]"
          onChange={(v) => updateFilter({ channel: v })}
        />
        <SelectField
          ariaLabel="产品类别"
          value={filters.category}
          placeholder="类别"
          allOption={{ label: "全部类别" }}
          options={PRODUCT_CATEGORIES}
          triggerClassName="w-[132px]"
          onChange={(v) => updateFilter({ category: v })}
        />
        <SelectField
          ariaLabel="币种"
          value={filters.currency}
          placeholder="币种"
          allOption={{ label: "全部币种" }}
          options={CURRENCY_OPTS}
          triggerClassName="w-[132px]"
          onChange={(v) => updateFilter({ currency: v })}
        />
        <Button
          type="button"
          variant={filters.archived === "1" ? "secondary" : "outline"}
          aria-pressed={filters.archived === "1"}
          size="sm"
          onClick={() => updateFilter({ archived: filters.archived === "1" ? "" : "1" })}
        >
          <Archive className="mr-1 size-4" />
          {filters.archived === "1" ? "隐藏已存档" : "显示已存档"}
        </Button>
      </UrlFilterBar>

      <SectionCard
        title="产品列表"
        description="按资金规模、预期年化或锁定期排序，点击单元数直达对应资金单元"
        bodyClassName="p-0"
      >
        <FinanceDataTable
          data={filtered}
          columns={columns}
          getRowId={(r) => r.product.id}
          defaultSort={{ id: "aum", dir: "desc" }}
          pageSize={25}
          aria-label="金融产品目录表格"
          emptyTitle={activeFilterCount > 0 ? "未找到匹配的产品" : "暂无产品数据"}
          emptyDescription="调整筛选条件或点击右上角新增理财产品"
        />
      </SectionCard>

      <FormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open && searchParams.has("edit")) {
            const next = new URLSearchParams(searchParams.toString());
            next.delete("edit");
            const qs = next.toString();
            navigate(qs ? `/capital/products?${qs}` : "/capital/products", { replace: true });
          }
        }}
        title={editing ? "编辑产品" : "新增产品"}
        description={editing ? "修改理财产品信息" : "添加新的理财产品到产品库"}
      >
        <ProductForm
          key={editing?.id ?? "new"}
          product={editing}
          onClose={() => setDialogOpen(false)}
          onSuccess={() => {
            setDialogOpen(false);
            revalidator.revalidate();
          }}
        />
      </FormDialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除产品"
        description={`确定要删除产品「${deleteTarget?.name ?? ""}」吗？此操作不可撤销。`}
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (!deleteTarget) return;
          runMutation(
            () => deleteProduct(deleteTarget.id, deleteTarget.version),
            "产品已删除",
            () => setDeleteTarget(null),
          );
        }}
        loading={isPending}
      />
    </div>
  );
}

function ProductForm({
  product,
  onClose,
  onSuccess,
}: {
  product: DomainProduct | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [form, setForm] = useState({
    name: product?.name ?? "",
    code: product?.code ?? "",
    channel: product?.channel ?? "",
    category: product?.category ?? "",
    currency: product?.currency ?? "CNY",
    lockDays: product?.lockPeriodDays != null ? String(product.lockPeriodDays) : "",
    openDays: product?.openDays != null ? String(product.openDays) : "",
    cycleDays: product?.cycleDays != null ? String(product.cycleDays) : "",
    rate: product?.annualReturnRate != null ? String(product.annualReturnRate * 100) : "",
  });
  const [isPending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setErrors({ name: "请输入产品名称" });
      focusFirstInvalid(formRef.current, ["name"]);
      return;
    }
    setErrors({});
    startTransition(async () => {
      const payload = {
        name: form.name.trim(),
        code: form.code || null,
        channel: form.channel || null,
        category: form.category || null,
        currency: form.currency || "CNY",
        lockPeriodDays: form.lockDays ? Number(form.lockDays) : null,
        openDays: form.openDays ? Number(form.openDays) : null,
        cycleDays: form.cycleDays ? Number(form.cycleDays) : null,
        annualReturnRate: form.rate ? Number(form.rate) / 100 : null,
      };
      const res = product
        ? await updateProduct(product.id, payload, product.version)
        : await createProduct({
            name: payload.name,
            ...(Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== null)) as Record<
              string,
              unknown
            >),
          });
      if (res.success) {
        toast.success(product ? "产品已更新" : "产品已创建");
        onSuccess();
      } else {
        setErrors({ form: res.error });
      }
    });
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
      <InputField
        id="name"
        label="名称"
        error={errors.name ?? null}
        value={form.name}
        onChange={(v) => set("name", v)}
        required
      />
      <div className="grid grid-cols-2 gap-4">
        <InputField id="code" label="代码" value={form.code} onChange={(v) => set("code", v)} />
        {(
          [
            ["currency", "币种", "选择币种", CURRENCY_OPTS.map((c) => c.value)],
            ["channel", "渠道", "选择渠道", CHANNELS],
            ["category", "类别", "选择类别", PRODUCT_CATEGORIES],
          ] as const
        ).map(([k, label, placeholder, options]) => (
          <SelectField
            key={k}
            label={label}
            ariaLabel={label}
            value={form[k]}
            placeholder={placeholder}
            options={options}
            onChange={(v) => set(k, v)}
          />
        ))}
        <InputField
          id="lockDays"
          label="锁定期 (天)"
          type="number"
          value={form.lockDays}
          onChange={(v) => set("lockDays", v)}
        />
        <InputField
          id="rate"
          label="预期年化收益 (%)"
          type="number"
          step="0.01"
          value={form.rate}
          onChange={(v) => set("rate", v)}
        />
      </div>
      {Number(form.lockDays) > 0 && (
        <LayerCard.Well className="grid grid-cols-2 gap-4">
          <div className="col-span-2 text-basalt-xs text-basalt-muted-foreground">
            周期性锁定（可选）：初始锁定到期后，循环开放/锁定
          </div>
          {(
            [
              ["openDays", "开放天数", "如 3"],
              ["cycleDays", "周期天数", "如 30"],
            ] as const
          ).map(([id, label, placeholder]) => (
            <InputField
              key={id}
              id={id}
              label={label}
              type="number"
              min="1"
              placeholder={placeholder}
              value={form[id]}
              onChange={(v) => set(id, v)}
            />
          ))}
        </LayerCard.Well>
      )}
      {errors.form && (
        <p role="alert" className="text-basalt-sm text-basalt-danger-solid">
          {errors.form}
        </p>
      )}
      <FormActions onCancel={onClose} pending={isPending} submitLabel={product ? "保存" : "创建"} />
    </form>
  );
}

function ReturnRateCell({
  rate,
  riskFlag,
  minReturnRate,
  maxReturnRate,
}: {
  rate: number;
  riskFlag: ProductReturnRisk;
  minReturnRate: number;
  maxReturnRate: number;
}) {
  const pct = rate * 100;
  const textClass = riskFlag === "none" ? "" : getReturnRateTextClass(riskFlag);
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className={`basalt-focus cursor-help rounded-basalt-xs font-medium ${textClass}`}
          >
            {pct.toFixed(2)}%
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <p>日收益率约 {(pct / 365).toFixed(4)}%</p>
          <p className="text-basalt-xs text-basalt-muted-foreground">
            每万元日收益约 ¥{((10000 * rate) / 365).toFixed(2)} · 目标区间 {minReturnRate}%–
            {maxReturnRate}%
          </p>
        </TooltipContent>
      </Tooltip>
      {riskFlag === "low" && (
        <Badge tone="warning" variant="soft" className="whitespace-nowrap">
          偏低
        </Badge>
      )}
      {riskFlag === "high" && (
        <Badge tone="danger" variant="soft" className="whitespace-nowrap">
          偏高
        </Badge>
      )}
    </div>
  );
}
