import {
  Button,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPalette,
  CommandPaletteTrigger,
  DialogClose,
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
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { Check, ChevronsUpDown, XIcon } from "@nocoo/basalt/icons";
import { useState, useTransition } from "react";
import {
  createContributionLog,
  updateContributionLog,
} from "@/app/actions/contribution-log-actions";
import type {
  ContributionOperationType,
  DomainContributionLog,
  DomainProduct,
  DomainUnit,
} from "@/domain/types";
import { getLocalDateString } from "@/lib/local-date";
import { cn } from "@/lib/utils";

const OPERATION_TYPES = [
  { value: "invest" as const, label: "投入" },
  { value: "withdraw" as const, label: "取出" },
  { value: "adjust" as const, label: "调整" },
];

export function ContributionLogForm({
  log,
  units,
  products,
  open,
  onOpenChange,
  onSuccess,
}: {
  log: DomainContributionLog | null;
  units: DomainUnit[];
  products: DomainProduct[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="grid max-h-[90vh] max-w-md gap-4">
        <LogFormInner
          key={log?.id ?? "new"}
          log={log}
          units={units}
          products={products}
          onOpenChange={onOpenChange}
          onSuccess={onSuccess}
        />
        <DialogClose asChild>
          <Button variant="ghost" size="icon" className="absolute right-2 top-2" aria-label="Close">
            <XIcon aria-hidden="true" />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function LogFormInner({
  log,
  units,
  products,
  onOpenChange,
  onSuccess,
}: {
  log: DomainContributionLog | null;
  units: DomainUnit[];
  products: DomainProduct[];
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
  const isEditing = log !== null;
  const [isPending, startTransition] = useTransition();
  const [form, setForm] = useState({
    unitId: log?.unitId ?? "",
    productId: log?.productId ?? "",
    operationType: (log?.operationType ?? "invest") as ContributionOperationType,
    amount: log?.amount != null ? String(Math.abs(log.amount)) : "",
    operationDate: log?.operationDate ?? getLocalDateString(),
    pnl: log?.pnl != null ? String(log.pnl) : "",
    note: log?.note ?? "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const selectedProduct = products.find((p) => p.id === form.productId);

  const handleSubmit = () => {
    if (!form.unitId) return void toast.danger("请选择资金单元");
    if (!form.amount || Number.isNaN(parseFloat(form.amount)))
      return void toast.danger("请输入有效金额");
    if (!form.operationDate) return void toast.danger("请选择日期");

    const signedAmount =
      form.operationType === "withdraw"
        ? -Math.abs(parseFloat(form.amount))
        : Math.abs(parseFloat(form.amount));
    const pnlVal = form.pnl.trim() === "" ? null : Number(form.pnl);

    startTransition(async () => {
      const res = isEditing
        ? await updateContributionLog(
            log.id,
            {
              operationType: form.operationType,
              amount: signedAmount,
              pnl: pnlVal,
              operationDate: form.operationDate,
              note: form.note || null,
            },
            log.version,
          )
        : await createContributionLog({
            unitId: form.unitId,
            productId: form.productId || null,
            productName: selectedProduct?.name ?? null,
            operationType: form.operationType,
            amount: signedAmount,
            pnl: pnlVal,
            operationDate: form.operationDate,
            note: form.note || null,
          });
      if (res.success) {
        toast.success(isEditing ? "更新成功" : "创建成功");
        onSuccess();
      } else {
        toast.danger(res.error);
      }
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">{isEditing ? "编辑投入记录" : "新增投入记录"}</DialogTitle>
        <DialogDescription>
          {isEditing ? "修改投入记录信息" : "记录资金的投入或取出操作"}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-2">
        <EntityPicker
          label="资金单元"
          required
          disabled={isEditing}
          placeholder="选择资金单元..."
          searchPlaceholder="搜索单元代码..."
          emptyText="未找到匹配的单元"
          value={form.unitId}
          items={units.map((u) => ({
            id: u.id,
            label: u.unitCode,
            sub: `${u.strategy} · ${u.tactics}`,
          }))}
          onChange={(v) => set("unitId", v)}
        />
        <EntityPicker
          label="关联产品（可选）"
          disabled={isEditing}
          placeholder="选择产品..."
          searchPlaceholder="搜索产品..."
          emptyText="未找到匹配的产品"
          clearLabel="不关联产品"
          value={form.productId}
          items={products.map((p) => ({
            id: p.id,
            label: p.name,
            sub: [p.channel, p.category].filter(Boolean).join(" · "),
          }))}
          onChange={(v) => set("productId", v)}
        />

        <div className="space-y-1.5">
          <Label>
            操作类型 <span className="text-basalt-destructive">*</span>
          </Label>
          <Select
            value={form.operationType}
            onValueChange={(v) => set("operationType", v as ContributionOperationType)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OPERATION_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>
            金额（元） <span className="text-basalt-destructive">*</span>
          </Label>
          <Input
            type="number"
            step="0.01"
            min="0"
            value={form.amount}
            onChange={(e) => set("amount", e.target.value)}
            placeholder="0.00"
          />
          <p className="text-basalt-xs text-basalt-muted-foreground">
            {form.operationType === "withdraw" ? "取出金额将自动记为负数" : "投入金额记为正数"}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="log-pnl">损益（元，可选）</Label>
          <Input
            id="log-pnl"
            type="number"
            step="0.01"
            value={form.pnl}
            onChange={(e) => set("pnl", e.target.value)}
            placeholder="如 500 或 -200"
          />
          <p className="text-basalt-xs text-basalt-muted-foreground">
            本金流动记在金额，已实现收益记在这里
          </p>
        </div>

        <div className="space-y-1.5">
          <Label>
            操作日期 <span className="text-basalt-destructive">*</span>
          </Label>
          <Input
            type="date"
            value={form.operationDate}
            onChange={(e) => set("operationDate", e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label>备注</Label>
          <Textarea
            value={form.note}
            onChange={(e) => set("note", e.target.value)}
            placeholder="可选备注..."
            rows={2}
          />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          取消
        </Button>
        <Button onClick={handleSubmit} disabled={isPending}>
          {isPending ? "保存中..." : isEditing ? "更新" : "创建"}
        </Button>
      </div>
    </>
  );
}

function EntityPicker({
  label,
  required,
  disabled,
  placeholder,
  searchPlaceholder,
  emptyText,
  clearLabel,
  value,
  items,
  onChange,
}: {
  label: string;
  required?: boolean;
  disabled: boolean;
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  clearLabel?: string;
  value: string;
  items: { id: string; label: string; sub: string }[];
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = items.find((i) => i.id === value);
  return (
    <div className="space-y-1.5">
      <Label>
        {label} {required && <span className="text-basalt-destructive">*</span>}
      </Label>
      <CommandPalette open={open} onOpenChange={setOpen}>
        <CommandPaletteTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between"
            disabled={disabled}
          >
            {selected ? selected.label : placeholder}
            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </CommandPaletteTrigger>
        <CommandInput placeholder={searchPlaceholder} />
        <CommandList>
          <CommandEmpty>{emptyText}</CommandEmpty>
          <CommandGroup>
            {clearLabel && (
              <CommandItem
                value=""
                onSelect={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                <Check className={cn("mr-2 size-4", !value ? "opacity-100" : "opacity-0")} />
                <span className="text-basalt-muted-foreground">{clearLabel}</span>
              </CommandItem>
            )}
            {items.map((item) => (
              <CommandItem
                key={item.id}
                value={item.label}
                onSelect={() => {
                  onChange(item.id);
                  setOpen(false);
                }}
              >
                <Check
                  className={cn("mr-2 size-4", value === item.id ? "opacity-100" : "opacity-0")}
                />
                <div className="flex flex-col">
                  <span>{item.label}</span>
                  {item.sub && (
                    <span className="text-basalt-xs text-basalt-muted-foreground">{item.sub}</span>
                  )}
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandPalette>
    </div>
  );
}
