import { Button, ConfirmDialog, DialogClose, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@nocoo/basalt/components/dialog";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@nocoo/basalt/components/tooltip";
import {
  Archive,
  ArchiveRestore,
  Filter,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Warehouse,
  X,
  XIcon,
} from "@nocoo/basalt/icons";
import { useMemo, useState, useTransition } from "react";
import { Link, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { createProduct, deleteProduct, updateProduct } from "@/app/actions/product-actions";
import { CategoryBadge, ChannelBadge, CurrencyBadge } from "@/components/shared/colored-badge";
import {
  DEFAULT_MAX_RETURN_RATE,
  DEFAULT_MIN_RETURN_RATE,
  getReturnRateStatus,
  getReturnRateTextClass,
} from "@/domain/settings";
import type { DomainProduct } from "@/domain/types";
import { CHANNELS, PRODUCT_CATEGORIES } from "@/lib/capital-enums";

interface SerializedUnit {
  id: string;
  unitCode: string;
  amount: number;
  currency: string;
  status: string;
  strategy: string;
  tactics: string;
  productId: string | null;
  productName: string | null;
}

type SortColumn = "name" | "channel" | "category" | "lockPeriodDays" | "annualReturnRate";

const CURRENCIES = [
  { value: "CNY", label: "人民币 CNY" },
  { value: "USD", label: "美元 USD" },
  { value: "HKD", label: "港币 HKD" },
];

export function ProductsClient({
  products,
  units,
}: {
  products: DomainProduct[];
  units: SerializedUnit[];
}) {
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editFromParam = useMemo(() => {
    const id = searchParams.get("edit");
    return id ? (products.find((p) => p.id === id) ?? null) : null;
  }, [searchParams, products]);

  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(() => editFromParam !== null);
  const [editing, setEditing] = useState<DomainProduct | null>(editFromParam);
  const [deleteTarget, setDeleteTarget] = useState<DomainProduct | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({
    channel: "all",
    category: "all",
    currency: "all",
    showArchived: false,
  });
  const [sort, setSort] = useState<{ col: SortColumn; dir: "asc" | "desc" }>({
    col: "name",
    dir: "asc",
  });
  const [isPending, startTransition] = useTransition();

  const unitCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of units) if (u.productId) map.set(u.productId, (map.get(u.productId) ?? 0) + 1);
    return map;
  }, [units]);

  const activeFilterCount =
    [filters.channel, filters.category, filters.currency].filter((v) => v !== "all").length +
    (filters.showArchived ? 1 : 0);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const list = products.filter((p) => {
      if (!filters.showArchived && p.isArchived) return false;
      if (
        q &&
        !(
          p.name.toLowerCase().includes(q) ||
          (p.code ?? "").toLowerCase().includes(q) ||
          (p.channel ?? "").includes(search) ||
          (p.category ?? "").includes(search)
        )
      )
        return false;
      if (filters.channel !== "all" && p.channel !== filters.channel) return false;
      if (filters.category !== "all" && p.category !== filters.category) return false;
      if (filters.currency !== "all" && (p.currency ?? "CNY") !== filters.currency) return false;
      return true;
    });
    return list.sort((a, b) => {
      let cmp = 0;
      if (sort.col === "name") cmp = a.name.localeCompare(b.name, "zh-CN");
      else if (sort.col === "channel")
        cmp = (a.channel ?? "").localeCompare(b.channel ?? "", "zh-CN");
      else if (sort.col === "category")
        cmp = (a.category ?? "").localeCompare(b.category ?? "", "zh-CN");
      else if (sort.col === "lockPeriodDays")
        cmp = (a.lockPeriodDays ?? 0) - (b.lockPeriodDays ?? 0);
      else cmp = (a.annualReturnRate ?? 0) - (b.annualReturnRate ?? 0);
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [products, search, filters, sort]);

  const toggleSort = (col: SortColumn) =>
    setSort((s) =>
      s.col === col ? { col, dir: s.dir === "asc" ? "desc" : "asc" } : { col, dir: "asc" },
    );

  const ariaSort = (col: SortColumn): "ascending" | "descending" | "none" =>
    sort.col !== col ? "none" : sort.dir === "asc" ? "ascending" : "descending";

  const runMutation = (op: () => Promise<{ success: boolean; error?: string }>, okMsg: string) =>
    startTransition(async () => {
      const res = await op();
      if (res.success) {
        toast.success(okMsg);
        revalidator.revalidate();
      } else {
        toast.danger(res.error ?? "操作失败");
      }
    });

  const activeCount = products.filter((p) => !p.isArchived).length;
  const sortHead = (col: SortColumn, label: string) => (
    <TableHead aria-sort={ariaSort(col)}>
      <TableSortableHeader
        {...(sort.col === col ? { sorted: sort.dir } : {})}
        onClick={() => toggleSort(col)}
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
            <Package className="size-5 text-basalt-primary" />
            产品管理
          </span>
        }
        description={
          <>
            金融产品目录 · {filtered.length} / {activeCount} 个产品
            {filters.showArchived && (
              <Badge tone="warning" className="ml-2">
                含已存档
              </Badge>
            )}
          </>
        }
        actions={
          <>
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-basalt-muted-foreground" />
              <Input
                placeholder="搜索产品..."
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
            <Dialog
              open={dialogOpen}
              onOpenChange={(open) => {
                setDialogOpen(open);
                if (searchParams.has("edit")) navigate("/products", { replace: true });
              }}
            >
              <DialogTrigger asChild>
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    setEditing(null);
                    setDialogOpen(true);
                  }}
                >
                  <Plus className="mr-1 size-4" />
                  新增
                </Button>
              </DialogTrigger>
              <DialogContent size="lg" className="grid gap-4">
                <DialogHeader>
                  <DialogTitle className="pr-8">{editing ? "编辑产品" : "新增产品"}</DialogTitle>
                  <DialogDescription>
                    {editing ? "修改理财产品信息" : "添加新的理财产品到产品库"}
                  </DialogDescription>
                </DialogHeader>
                <ProductForm
                  key={editing?.id ?? "new"}
                  product={editing}
                  onClose={() => setDialogOpen(false)}
                  onSuccess={() => {
                    setDialogOpen(false);
                    revalidator.revalidate();
                  }}
                />
                <DialogClose asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-2 top-2"
                    aria-label="Close"
                  >
                    <XIcon aria-hidden="true" />
                  </Button>
                </DialogClose>
              </DialogContent>
            </Dialog>
          </>
        }
      />

      {showFilters && (
        <LayerCard>
          <LayerCard.Body className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-basalt-sm font-medium text-basalt-foreground">筛选条件</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setFilters({
                    channel: "all",
                    category: "all",
                    currency: "all",
                    showArchived: false,
                  })
                }
              >
                <X className="mr-1 size-3.5" />
                重置
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <FilterSelect
                label="销售渠道"
                value={filters.channel}
                allLabel="全部渠道"
                options={CHANNELS.map((v) => ({ value: v, label: v }))}
                onChange={(channel) => setFilters((f) => ({ ...f, channel }))}
              />
              <FilterSelect
                label="产品类别"
                value={filters.category}
                allLabel="全部类别"
                options={PRODUCT_CATEGORIES.map((v) => ({ value: v, label: v }))}
                onChange={(category) => setFilters((f) => ({ ...f, category }))}
              />
              <FilterSelect
                label="币种"
                value={filters.currency}
                allLabel="全部币种"
                options={CURRENCIES}
                onChange={(currency) => setFilters((f) => ({ ...f, currency }))}
              />
              <div className="flex items-end">
                <Button
                  variant={filters.showArchived ? "secondary" : "outline"}
                  aria-pressed={filters.showArchived}
                  size="sm"
                  className="w-full"
                  onClick={() => setFilters((f) => ({ ...f, showArchived: !f.showArchived }))}
                >
                  <Archive className="mr-1 size-4" />
                  {filters.showArchived ? "隐藏已存档" : "显示已存档"}
                </Button>
              </div>
            </div>
          </LayerCard.Body>
        </LayerCard>
      )}

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            产品列表
          </h3>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          {filtered.length === 0 ? (
            <Empty
              title={search || activeFilterCount > 0 ? "未找到匹配的产品" : "暂无产品数据"}
              description="调整筛选条件或点击右上角新增理财产品"
            />
          ) : (
            <div className="relative w-full overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {sortHead("name", "名称")}
                    <TableHead>代码</TableHead>
                    {sortHead("channel", "渠道")}
                    {sortHead("category", "类别")}
                    <TableHead>币种</TableHead>
                    {sortHead("lockPeriodDays", "锁定期")}
                    {sortHead("annualReturnRate", "预期收益")}
                    <TableHead className="w-24 text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((p) => {
                    const count = unitCounts.get(p.id) ?? 0;
                    return (
                      <TableRow key={p.id} className={p.isArchived ? "opacity-60" : ""}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            {p.name}
                            {p.isArchived && <Badge tone="warning">已存档</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-basalt-xs text-basalt-muted-foreground">
                          {p.code ?? "—"}
                        </TableCell>
                        <TableCell>
                          {p.channel ? <ChannelBadge channel={p.channel} /> : "—"}
                        </TableCell>
                        <TableCell>
                          {p.category ? <CategoryBadge category={p.category} /> : "—"}
                        </TableCell>
                        <TableCell>
                          <CurrencyBadge currency={p.currency ?? "CNY"} />
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {p.lockPeriodDays != null ? (
                            <>
                              {p.lockPeriodDays}天
                              {p.openDays != null && p.cycleDays != null && (
                                <span className="ml-1 text-basalt-xs text-basalt-muted-foreground">
                                  ({p.openDays}/{p.cycleDays})
                                </span>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {p.annualReturnRate != null ? (
                            <ReturnRateCell rate={p.annualReturnRate} />
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {count > 0 && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`查看 ${p.name} 的关联资本单位`}
                                    asChild
                                  >
                                    <Link to={`/warehouse?q=${encodeURIComponent(p.name)}`}>
                                      <Warehouse className="size-3.5" />
                                    </Link>
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>查看关联的 {count} 个资本单位</TooltipContent>
                              </Tooltip>
                            )}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`${p.isArchived ? "取消存档" : "存档"} ${p.name}`}
                                  onClick={() =>
                                    runMutation(
                                      () =>
                                        updateProduct(
                                          p.id,
                                          { isArchived: !p.isArchived },
                                          p.version,
                                        ),
                                      p.isArchived ? "已取消存档" : "已存档",
                                    )
                                  }
                                  disabled={isPending}
                                >
                                  {p.isArchived ? (
                                    <ArchiveRestore className="size-3.5" />
                                  ) : (
                                    <Archive className="size-3.5" />
                                  )}
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{p.isArchived ? "取消存档" : "存档"}</TooltipContent>
                            </Tooltip>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`编辑 ${p.name}`}
                              onClick={() => {
                                setEditing(p);
                                setDialogOpen(true);
                              }}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-basalt-destructive"
                              aria-label={`删除 ${p.name}`}
                              onClick={() => setDeleteTarget(p)}
                              disabled={isPending}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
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
          runMutation(() => deleteProduct(deleteTarget.id, deleteTarget.version), "产品已删除");
          setDeleteTarget(null);
        }}
        loading={isPending}
      />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  allLabel,
  options,
  onChange,
}: {
  label: string;
  value: string;
  allLabel: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-basalt-xs text-basalt-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const payload = {
        name: form.name,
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
            ...(payload.code ? { code: payload.code } : {}),
            ...(payload.channel ? { channel: payload.channel } : {}),
            ...(payload.category ? { category: payload.category } : {}),
            ...(payload.currency ? { currency: payload.currency } : {}),
            ...(payload.lockPeriodDays != null ? { lockPeriodDays: payload.lockPeriodDays } : {}),
            ...(payload.openDays != null ? { openDays: payload.openDays } : {}),
            ...(payload.cycleDays != null ? { cycleDays: payload.cycleDays } : {}),
            ...(payload.annualReturnRate != null
              ? { annualReturnRate: payload.annualReturnRate }
              : {}),
          });
      if (res.success) {
        toast.success(product ? "产品已更新" : "产品已创建");
        onSuccess();
      } else {
        toast.danger(res.error);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">
          名称 <span className="text-basalt-destructive">*</span>
        </Label>
        <Input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} required />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="code">代码</Label>
          <Input id="code" value={form.code} onChange={(e) => set("code", e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>币种</Label>
          <Select value={form.currency} onValueChange={(v) => set("currency", v)}>
            <SelectTrigger>
              <SelectValue placeholder="选择币种" />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>渠道</Label>
          <Select value={form.channel} onValueChange={(v) => set("channel", v)}>
            <SelectTrigger>
              <SelectValue placeholder="选择渠道" />
            </SelectTrigger>
            <SelectContent>
              {CHANNELS.map((ch) => (
                <SelectItem key={ch} value={ch}>
                  {ch}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>类别</Label>
          <Select value={form.category} onValueChange={(v) => set("category", v)}>
            <SelectTrigger>
              <SelectValue placeholder="选择类别" />
            </SelectTrigger>
            <SelectContent>
              {PRODUCT_CATEGORIES.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="lockDays">锁定期 (天)</Label>
          <Input
            id="lockDays"
            type="number"
            value={form.lockDays}
            onChange={(e) => set("lockDays", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="rate">预期年化收益 (%)</Label>
          <Input
            id="rate"
            type="number"
            step="0.01"
            value={form.rate}
            onChange={(e) => set("rate", e.target.value)}
          />
        </div>
      </div>
      {Number(form.lockDays) > 0 && (
        <LayerCard.Well className="grid grid-cols-2 gap-4">
          <div className="col-span-2 text-basalt-xs text-basalt-muted-foreground">
            周期性锁定（可选）：初始锁定到期后，循环开放/锁定
          </div>
          <div className="space-y-2">
            <Label htmlFor="openDays">开放天数</Label>
            <Input
              id="openDays"
              type="number"
              min="1"
              placeholder="如 3"
              value={form.openDays}
              onChange={(e) => set("openDays", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cycleDays">周期天数</Label>
            <Input
              id="cycleDays"
              type="number"
              min="1"
              placeholder="如 30"
              value={form.cycleDays}
              onChange={(e) => set("cycleDays", e.target.value)}
            />
          </div>
        </LayerCard.Well>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          取消
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? "保存中..." : product ? "保存" : "创建"}
        </Button>
      </div>
    </form>
  );
}

function ReturnRateCell({ rate }: { rate: number }) {
  const pct = rate * 100;
  const status = getReturnRateStatus(pct, DEFAULT_MIN_RETURN_RATE, DEFAULT_MAX_RETURN_RATE);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={`cursor-help font-medium ${getReturnRateTextClass(status)}`}>
          {pct.toFixed(2)}%
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <p>日收益率约 {(pct / 365).toFixed(4)}%</p>
        <p className="text-basalt-xs text-basalt-muted-foreground">
          即每万元日收益约 ¥{((10000 * rate) / 365).toFixed(2)}
        </p>
      </TooltipContent>
    </Tooltip>
  );
}
