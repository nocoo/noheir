import {
  Button,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPalette,
  CommandPaletteTrigger,
  CommandSeparator,
  DialogClose,
  LayerCard,
} from "@nocoo/basalt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { Separator } from "@nocoo/basalt/components/separator";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { Check, ChevronsUpDown, ExternalLink, Package, Plus, X, XIcon } from "@nocoo/basalt/icons";
import { useMemo, useState, useTransition } from "react";
import { Link } from "react-router";
import { createProduct } from "@/app/actions/product-actions";
import { createUnit } from "@/app/actions/unit-actions";
import { UnitCommitDialog } from "@/components/capital/unit-commit-dialog";
import type { DomainProduct, SerializedUnit } from "@/domain/types";
import {
  CHANNELS,
  CURRENCIES,
  PRODUCT_CATEGORIES,
  STRATEGIES,
  TACTICS,
  UNIT_STATUSES,
} from "@/lib/capital-enums";
import { cn } from "@/lib/utils";

export type { SerializedUnit } from "@/domain/types";

interface UnitEditorProps {
  unit: SerializedUnit | null;
  products: DomainProduct[];
  units?: SerializedUnit[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function UnitEditor({
  unit,
  products,
  units = [],
  open,
  onOpenChange,
  onSuccess,
}: UnitEditorProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        className={cn("grid max-h-[90vh] gap-4", unit ? "sm:w-full sm:max-w-6xl" : "max-w-lg")}
      >
        {unit ? (
          <UnitCommitDialog
            key={unit.id}
            unit={unit}
            products={products}
            units={units}
            onOpenChange={onOpenChange}
            onSuccess={onSuccess}
          />
        ) : (
          <CreateUnitForm
            key="new"
            products={products}
            onOpenChange={onOpenChange}
            onSuccess={onSuccess}
          />
        )}
        <DialogClose asChild>
          <Button variant="ghost" size="icon" className="absolute right-2 top-2" aria-label="Close">
            <XIcon aria-hidden="true" />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function CreateUnitForm({
  products,
  onOpenChange,
  onSuccess,
}: {
  products: DomainProduct[];
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
  const [form, setForm] = useState({
    unitCode: "",
    amount: "",
    currency: "CNY",
    strategy: "",
    tactics: "",
    status: "已成立",
    startDate: "",
    note: "",
    productId: null as string | null,
  });
  const [productSearchOpen, setProductSearchOpen] = useState(false);
  const [quickProduct, setQuickProduct] = useState<{
    open: boolean;
    name: string;
    channel: string;
    category: string;
  }>({
    open: false,
    name: "",
    channel: "",
    category: "",
  });
  const [isPending, startTransition] = useTransition();
  const [isCreatingProduct, startProductTransition] = useTransition();

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const selectedProduct = useMemo(
    () => (form.productId ? (products.find((p) => p.id === form.productId) ?? null) : null),
    [form.productId, products],
  );

  const handleQuickCreate = () => {
    if (!quickProduct.name.trim()) return void toast.danger("请输入产品名称");
    startProductTransition(async () => {
      const res = await createProduct({
        name: quickProduct.name.trim(),
        ...(quickProduct.channel ? { channel: quickProduct.channel } : {}),
        ...(quickProduct.category ? { category: quickProduct.category } : {}),
      });
      if (res.success) {
        toast.success("产品已创建");
        set("productId", res.data.id);
        setQuickProduct({ open: false, name: "", channel: "", category: "" });
      } else {
        toast.danger(res.error);
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.unitCode.trim()) return void toast.danger("请输入单位编号");
    if (!form.amount || Number(form.amount) <= 0) return void toast.danger("请输入有效金额");
    if (!form.strategy) return void toast.danger("请选择策略");
    if (!form.tactics) return void toast.danger("请选择战术");

    startTransition(async () => {
      const res = await createUnit({
        unitCode: form.unitCode.trim(),
        amount: Number(form.amount),
        currency: form.currency,
        status: form.status,
        strategy: form.strategy,
        tactics: form.tactics,
        ...(form.productId ? { productId: form.productId } : {}),
        ...(form.startDate ? { startDate: form.startDate } : {}),
        ...(form.note.trim() ? { note: form.note.trim() } : {}),
      });
      if (res.success) {
        toast.success("单位已创建");
        onSuccess();
        onOpenChange(false);
      } else {
        toast.danger(res.error);
      }
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">新增资本单位</DialogTitle>
        <DialogDescription>创建新的资本单位并关联投资产品</DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="unitCode" className="text-basalt-xs">
              编号 <span className="text-basalt-destructive">*</span>
            </Label>
            <Input
              id="unitCode"
              value={form.unitCode}
              onChange={(e) => set("unitCode", e.target.value)}
              placeholder="如 CU01-001"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="amount" className="text-basalt-xs">
              金额 <span className="text-basalt-destructive">*</span>
            </Label>
            <Input
              id="amount"
              type="number"
              step="0.01"
              min="0"
              value={form.amount}
              onChange={(e) => set("amount", e.target.value)}
              placeholder="10000"
              required
            />
          </div>
          <EnumField
            label="币种"
            value={form.currency}
            options={CURRENCIES}
            onChange={(v) => set("currency", v)}
          />
          <EnumField
            label="状态"
            value={form.status}
            options={UNIT_STATUSES}
            onChange={(v) => set("status", v)}
          />
          <EnumField
            label="策略"
            required
            placeholder="选择策略"
            value={form.strategy}
            options={STRATEGIES}
            onChange={(v) => set("strategy", v)}
          />
          <EnumField
            label="战术"
            required
            placeholder="选择战术"
            value={form.tactics}
            options={TACTICS}
            onChange={(v) => set("tactics", v)}
          />
        </div>

        <Separator />

        <div className="space-y-2">
          <Label className="text-basalt-xs">关联产品</Label>
          <CommandPalette open={productSearchOpen} onOpenChange={setProductSearchOpen}>
            <CommandPaletteTrigger asChild>
              <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={productSearchOpen}
                className="w-full justify-between font-normal"
              >
                {selectedProduct ? (
                  <span className="flex items-center gap-2">
                    <Package className="size-3.5 text-basalt-muted-foreground" />
                    <span>{selectedProduct.name}</span>
                    {selectedProduct.channel && (
                      <span className="text-basalt-xs text-basalt-muted-foreground">
                        ({selectedProduct.channel})
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-basalt-muted-foreground">
                    {form.productId ? "新建产品 (刷新后显示)" : "选择产品..."}
                  </span>
                )}
                <ChevronsUpDown className="ml-2 size-4 shrink-0 text-basalt-muted-foreground opacity-50" />
              </Button>
            </CommandPaletteTrigger>
            <CommandInput placeholder="搜索产品..." />
            <CommandList>
              <CommandEmpty>
                <div className="py-2 text-center text-basalt-sm">未找到产品</div>
              </CommandEmpty>
              <CommandGroup>
                {products.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`${p.name} ${p.channel ?? ""} ${p.category ?? ""}`}
                    onSelect={() => {
                      set("productId", p.id);
                      setProductSearchOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        "mr-2 size-4",
                        form.productId === p.id ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <div className="flex flex-col">
                      <span>{p.name}</span>
                      {(p.channel || p.category) && (
                        <span className="text-basalt-xs text-basalt-muted-foreground">
                          {[p.channel, p.category].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  onSelect={() => {
                    setQuickProduct((q) => ({ ...q, open: true }));
                    setProductSearchOpen(false);
                  }}
                >
                  <Plus className="mr-2 size-4" />
                  快速创建产品
                </CommandItem>
                {form.productId && (
                  <CommandItem
                    onSelect={() => {
                      set("productId", null);
                      setProductSearchOpen(false);
                    }}
                    className="text-basalt-muted-foreground"
                  >
                    <X className="mr-2 size-4" />
                    取消关联
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          </CommandPalette>

          {selectedProduct && (
            <Link
              to={`/products?edit=${selectedProduct.id}`}
              className="inline-flex items-center gap-1 text-basalt-xs text-basalt-muted-foreground transition-colors hover:text-basalt-foreground"
              target="_blank"
            >
              <ExternalLink className="size-3" />
              查看产品详情
            </Link>
          )}

          {quickProduct.open && (
            <LayerCard.Well className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-basalt-xs font-medium">快速创建产品</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="关闭快速创建产品"
                  onClick={() => setQuickProduct((q) => ({ ...q, open: false }))}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
              <Input
                placeholder="产品名称 *"
                value={quickProduct.name}
                onChange={(e) => setQuickProduct((q) => ({ ...q, name: e.target.value }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={quickProduct.channel}
                  onValueChange={(channel) => setQuickProduct((q) => ({ ...q, channel }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="渠道" />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANNELS.map((ch) => (
                      <SelectItem key={ch} value={ch}>
                        {ch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={quickProduct.category}
                  onValueChange={(category) => setQuickProduct((q) => ({ ...q, category }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="类别" />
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
              <Button
                type="button"
                size="sm"
                className="w-full"
                onClick={handleQuickCreate}
                disabled={isCreatingProduct}
              >
                {isCreatingProduct ? "创建中..." : "创建并选择"}
              </Button>
            </LayerCard.Well>
          )}
        </div>

        <Separator />

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="startDate" className="text-basalt-xs">
              开始日期
            </Label>
            <Input
              id="startDate"
              type="date"
              value={form.startDate}
              onChange={(e) => set("startDate", e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="note" className="text-basalt-xs">
              备注
            </Label>
            <Textarea
              id="note"
              value={form.note}
              onChange={(e) => set("note", e.target.value)}
              placeholder="可选备注信息..."
              rows={2}
              className="resize-none text-basalt-sm"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            取消
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? "创建中..." : "创建"}
          </Button>
        </div>
      </form>
    </>
  );
}

function EnumField({
  label,
  value,
  options,
  placeholder,
  required,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  placeholder?: string;
  required?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-basalt-xs">
        {label} {required && <span className="text-basalt-destructive">*</span>}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt} value={opt}>
              {opt}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
