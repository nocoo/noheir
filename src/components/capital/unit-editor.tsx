import { Button, CommandItem, DialogClose, LayerCard } from "@nocoo/basalt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import { Separator } from "@nocoo/basalt/components/separator";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { ExternalLink, Package, Plus, X, XIcon } from "@nocoo/basalt/icons";
import { useMemo, useState, useTransition } from "react";
import { Link } from "react-router";
import { createProduct } from "@/app/actions/product-actions";
import { createUnit } from "@/app/actions/unit-actions";
import { UnitCommitDialog } from "@/components/capital/unit-commit-dialog";
import { SearchPicker, SelectField } from "@/components/shared/ui-primitives";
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

export function UnitEditor({
  unit,
  products,
  units = [],
  open,
  onOpenChange,
  onSuccess,
}: {
  unit: SerializedUnit | null;
  products: DomainProduct[];
  units?: SerializedUnit[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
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
  const [quick, setQuick] = useState({ open: false, name: "", channel: "", category: "" });
  const [isPending, startTransition] = useTransition();
  const [isCreatingProduct, startProductTransition] = useTransition();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const selectedProduct = useMemo(
    () => (form.productId ? (products.find((p) => p.id === form.productId) ?? null) : null),
    [form.productId, products],
  );

  const handleQuickCreate = () => {
    if (!quick.name.trim()) return void toast.danger("请输入产品名称");
    startProductTransition(async () => {
      const res = await createProduct({
        name: quick.name.trim(),
        ...(quick.channel ? { channel: quick.channel } : {}),
        ...(quick.category ? { category: quick.category } : {}),
      });
      if (res.success) {
        toast.success("产品已创建");
        set("productId", res.data.id);
        setQuick({ open: false, name: "", channel: "", category: "" });
      } else toast.danger(res.error);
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
      } else toast.danger(res.error);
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
          <SelectField
            label="币种"
            value={form.currency}
            options={CURRENCIES}
            onChange={(v) => set("currency", v)}
          />
          <SelectField
            label="状态"
            value={form.status}
            options={UNIT_STATUSES}
            onChange={(v) => set("status", v)}
          />
          <SelectField
            label={
              <>
                策略 <span className="text-basalt-destructive">*</span>
              </>
            }
            placeholder="选择策略"
            value={form.strategy}
            options={STRATEGIES}
            onChange={(v) => set("strategy", v)}
          />
          <SelectField
            label={
              <>
                战术 <span className="text-basalt-destructive">*</span>
              </>
            }
            placeholder="选择战术"
            value={form.tactics}
            options={TACTICS}
            onChange={(v) => set("tactics", v)}
          />
        </div>
        <Separator />
        <div className="space-y-2">
          <SearchPicker
            label="关联产品"
            placeholder={form.productId ? "新建产品 (刷新后显示)" : "选择产品..."}
            searchPlaceholder="搜索产品..."
            emptyText="未找到产品"
            value={form.productId ?? ""}
            triggerContent={
              selectedProduct ? (
                <span className="flex items-center gap-2">
                  <Package className="size-3.5 text-basalt-muted-foreground" />
                  <span>{selectedProduct.name}</span>
                  {selectedProduct.channel && (
                    <span className="text-basalt-xs text-basalt-muted-foreground">
                      ({selectedProduct.channel})
                    </span>
                  )}
                </span>
              ) : undefined
            }
            items={products.map((p) => ({
              id: p.id,
              label: p.name,
              sub: [p.channel, p.category].filter(Boolean).join(" · "),
            }))}
            onChange={(v) => set("productId", v || null)}
            extraActions={(close) => (
              <>
                <CommandItem
                  onSelect={() => {
                    setQuick((q) => ({ ...q, open: true }));
                    close();
                  }}
                >
                  <Plus className="mr-2 size-4" />
                  快速创建产品
                </CommandItem>
                {form.productId && (
                  <CommandItem
                    onSelect={() => {
                      set("productId", null);
                      close();
                    }}
                    className="text-basalt-muted-foreground"
                  >
                    <X className="mr-2 size-4" />
                    取消关联
                  </CommandItem>
                )}
              </>
            )}
          />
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
          {quick.open && (
            <LayerCard.Well className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-basalt-xs font-medium">快速创建产品</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="关闭快速创建产品"
                  onClick={() => setQuick((q) => ({ ...q, open: false }))}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
              <Input
                placeholder="产品名称 *"
                value={quick.name}
                onChange={(e) => setQuick((q) => ({ ...q, name: e.target.value }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <SelectField
                  value={quick.channel}
                  placeholder="渠道"
                  options={CHANNELS}
                  onChange={(channel) => setQuick((q) => ({ ...q, channel }))}
                />
                <SelectField
                  value={quick.category}
                  placeholder="类别"
                  options={PRODUCT_CATEGORIES}
                  onChange={(category) => setQuick((q) => ({ ...q, category }))}
                />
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
