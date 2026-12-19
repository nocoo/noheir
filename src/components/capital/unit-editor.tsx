import { Button, CommandItem, LayerCard } from "@nocoo/basalt";
import { Input } from "@nocoo/basalt/components/input";
import { Separator } from "@nocoo/basalt/components/separator";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { ExternalLink, Package, Plus, X } from "@nocoo/basalt/icons";
import { useMemo, useRef, useState, useTransition } from "react";
import { Link } from "react-router";

import { createProduct, createUnit } from "@/app/actions";
import { UnitCommitDialog } from "@/components/capital/unit-commit-dialog";
import {
  Field,
  focusFirstInvalid,
  FormActions,
  FormDialog,
  InputField,
  SearchPicker,
  SelectField,
} from "@/components/shared/ui-primitives";
import { FinanceDateField } from "@/components/shared/url-filter-bar";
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
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      {...(unit ? {} : { title: "新增资本单位", description: "创建新的资本单位并关联投资产品" })}
      className={cn("max-h-[90vh]", unit ? "sm:w-full sm:max-w-6xl" : "max-w-lg")}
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
    </FormDialog>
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [quickError, setQuickError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const quickNameRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();
  const [isCreatingProduct, startProductTransition] = useTransition();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const selectedProduct = useMemo(
    () => (form.productId ? (products.find((p) => p.id === form.productId) ?? null) : null),
    [form.productId, products],
  );

  const handleQuickCreate = () => {
    if (!quick.name.trim()) {
      setQuickError("请输入产品名称");
      quickNameRef.current?.focus();
      return;
    }
    setQuickError(null);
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
        setQuickError(null);
      } else {
        setQuickError(res.error);
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!form.unitCode.trim()) next.unitCode = "请输入单位编号";
    const amt = Number(form.amount);
    if (!form.amount.trim() || !Number.isFinite(amt) || amt <= 0) next.amount = "请输入有效金额";
    if (!form.strategy) next.strategy = "请选择策略";
    if (!form.tactics) next.tactics = "请选择战术";
    if (Object.keys(next).length > 0) {
      setErrors(next);
      focusFirstInvalid(
        formRef.current,
        (["unitCode", "amount", "strategy", "tactics"] as const).filter((k) => Boolean(next[k])),
      );
      return;
    }
    setErrors({});
    startTransition(async () => {
      const res = await createUnit({
        unitCode: form.unitCode.trim(),
        amount: amt,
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
        setErrors({ form: res.error });
      }
    });
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <InputField
          id="unitCode"
          label="编号"
          error={errors.unitCode ?? null}
          value={form.unitCode}
          onChange={(v) => set("unitCode", v)}
          placeholder="如 CU01-001"
          required
        />
        <InputField
          id="amount"
          label="金额"
          error={errors.amount ?? null}
          type="number"
          step="0.01"
          min="0"
          value={form.amount}
          onChange={(v) => set("amount", v)}
          placeholder="10000"
          required
        />
        {(
          [
            ["currency", "币种", undefined, CURRENCIES, false],
            ["status", "状态", undefined, UNIT_STATUSES, false],
            ["strategy", "策略", "选择策略", STRATEGIES, true],
            ["tactics", "战术", "选择战术", TACTICS, true],
          ] as const
        ).map(([k, label, placeholder, options, required]) => (
          <SelectField
            key={k}
            id={k}
            label={label}
            required={required}
            error={errors[k] ?? null}
            {...(placeholder ? { placeholder } : {})}
            value={form[k]}
            options={options}
            onChange={(v) => set(k, v)}
          />
        ))}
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
            to={`/capital/products?edit=${selectedProduct.id}`}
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
              ref={quickNameRef}
              id="quick-product-name"
              aria-label="快速创建产品名称"
              aria-invalid={quickError ? true : undefined}
              placeholder="产品名称 *"
              value={quick.name}
              onChange={(e) => setQuick((q) => ({ ...q, name: e.target.value }))}
            />
            {quickError && (
              <p role="alert" className="text-basalt-xs text-basalt-danger-solid">
                {quickError}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                ariaLabel="快速创建产品渠道"
                value={quick.channel}
                placeholder="渠道"
                options={CHANNELS}
                onChange={(channel) => setQuick((q) => ({ ...q, channel }))}
              />
              <SelectField
                ariaLabel="快速创建产品类别"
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
        <FinanceDateField
          id="startDate"
          label="开始日期"
          value={form.startDate}
          onChange={(v) => set("startDate", v)}
        />
        <Field label="备注" htmlFor="note">
          <Textarea
            id="note"
            value={form.note}
            onChange={(e) => set("note", e.target.value)}
            placeholder="可选备注信息..."
            rows={2}
            className="resize-none text-basalt-sm"
          />
        </Field>
      </div>
      {errors.form && (
        <p role="alert" className="text-basalt-sm text-basalt-danger-solid">
          {errors.form}
        </p>
      )}
      <FormActions
        onCancel={() => onOpenChange(false)}
        pending={isPending}
        submitLabel="创建"
        pendingLabel="创建中..."
      />
    </form>
  );
}
