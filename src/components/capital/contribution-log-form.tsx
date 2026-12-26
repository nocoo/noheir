import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { useRef, useState, useTransition } from "react";

import { createContributionLog, updateContributionLog } from "@/app/actions";
import {
  Field,
  focusFirstInvalid,
  FormActions,
  FormDialog,
  InputField,
  SearchPicker,
} from "@/components/shared/ui-primitives";
import { FinanceDateField } from "@/components/shared/url-filter-bar";
import type {
  ContributionOperationType,
  DomainContributionLog,
  DomainProduct,
  DomainUnit,
} from "@/domain/types";
import { getLocalDateString } from "@/lib/local-date";

const OPERATION_TYPES = [
  { value: "invest", label: "投入" },
  { value: "withdraw", label: "取出" },
  { value: "adjust", label: "调整" },
] as const;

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
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={log ? "编辑投入记录" : "新增投入记录"}
      description={log ? "修改投入记录信息" : "记录资金的投入或取出操作"}
      className="max-w-md"
    >
      <LogFormInner
        key={log?.id ?? "new"}
        log={log}
        units={units}
        products={products}
        onOpenChange={onOpenChange}
        onSuccess={onSuccess}
      />
    </FormDialog>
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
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

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.unitId) next.unitId = "请选择资金单元";
    const parsedAmount = Number.parseFloat(form.amount);
    if (!form.amount.trim() || !Number.isFinite(parsedAmount) || parsedAmount < 0)
      next.amount = "请输入有效金额";
    if (!form.operationDate) next.operationDate = "请选择日期";
    if (Object.keys(next).length > 0) {
      setErrors(next);
      focusFirstInvalid(
        formRef.current,
        (
          [
            ["unitId", "log-unit"],
            ["amount", "log-amount"],
            ["operationDate", "log-operation-date"],
          ] as const
        )
          .filter(([k]) => Boolean(next[k]))
          .map(([, id]) => id),
      );
      return;
    }
    setErrors({});
    const signedAmount =
      form.operationType === "withdraw" ? -Math.abs(parsedAmount) : Math.abs(parsedAmount);
    const pnlVal = form.pnl.trim() === "" ? null : Number(form.pnl);

    startTransition(async () => {
      const common = {
        operationType: form.operationType,
        amount: signedAmount,
        pnl: pnlVal,
        operationDate: form.operationDate,
        note: form.note || null,
      };
      const res = isEditing
        ? await updateContributionLog(log.id, common, log.version)
        : await createContributionLog({
            ...common,
            unitId: form.unitId,
            productId: form.productId || null,
            productName: products.find((p) => p.id === form.productId)?.name ?? null,
          });
      if (res.success) {
        toast.success(isEditing ? "更新成功" : "创建成功");
        onSuccess();
      } else {
        setErrors({ form: res.error });
      }
    });
  };

  return (
    <form
      ref={formRef}
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
    >
      <div className="space-y-4 py-2">
        <SearchPicker
          id="log-unit"
          label="资金单元"
          ariaLabel="资金单元"
          error={errors.unitId ?? null}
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
        <SearchPicker
          label="关联产品（可选）"
          ariaLabel="关联产品"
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
        <SegmentControl
          appearance="surface"
          fullWidth
          legend="操作类型"
          value={form.operationType}
          disabled={isPending}
          options={OPERATION_TYPES}
          onValueChange={(v) => set("operationType", v as ContributionOperationType)}
        />
        <InputField
          id="log-amount"
          label="金额（元）"
          error={errors.amount ?? null}
          required
          hint={form.operationType === "withdraw" ? "取出金额将自动记为负数" : "投入金额记为正数"}
          type="number"
          step="0.01"
          min="0"
          value={form.amount}
          onChange={(v) => set("amount", v)}
          placeholder="0.00"
        />
        <InputField
          id="log-pnl"
          label="损益（元，可选）"
          hint="本金流动记在金额，已实现收益记在这里"
          type="number"
          step="0.01"
          value={form.pnl}
          onChange={(v) => set("pnl", v)}
          placeholder="如 500 或 -200"
        />
        <FinanceDateField
          id="log-operation-date"
          label="操作日期"
          error={errors.operationDate ?? null}
          required
          value={form.operationDate}
          onChange={(v) => set("operationDate", v)}
        />
        <Field label="备注" htmlFor="log-note">
          <Textarea
            id="log-note"
            value={form.note}
            onChange={(e) => set("note", e.target.value)}
            placeholder="可选备注..."
            rows={2}
          />
        </Field>
      </div>
      {errors.form && (
        <p role="alert" className="text-basalt-sm text-basalt-danger">
          {errors.form}
        </p>
      )}
      <FormActions
        onCancel={() => onOpenChange(false)}
        pending={isPending}
        submitLabel={isEditing ? "更新" : "创建"}
      />
    </form>
  );
}
