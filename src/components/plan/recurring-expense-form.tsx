import { Button, SegmentControl } from "@nocoo/basalt";
import { Input } from "@nocoo/basalt/components/input";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import * as React from "react";
import { createRecurringExpense, updateRecurringExpense } from "@/app/actions";
import { Field, SelectField } from "@/components/shared/ui-primitives";
import { RECURRENCE_FREQUENCIES, type RecurrenceFrequency } from "@/lib/recurring-expense";

export interface RecurringExpenseFormInitial {
  version?: number;
  id?: string;
  name?: string;
  amount?: number;
  categoryId?: string | null;
  account?: string | null;
  frequency?: RecurrenceFrequency;
  interval?: number;
  dayOfMonth?: number | null;
  monthOfYear?: number | null;
  weekday?: number | null;
  startDate?: string;
  endDate?: string | null;
  note?: string | null;
}

const FREQ_META: Record<RecurrenceFrequency, { label: string; unit: string }> = {
  daily: { label: "每天", unit: "天" },
  weekly: { label: "每周", unit: "周" },
  monthly: { label: "每月", unit: "月" },
  yearly: { label: "每年", unit: "年" },
};
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const parseIntInRange = (raw: string, min: number, max: number) => {
  if (!raw.trim()) return null;
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export function RecurringExpenseForm({
  initial,
  categories,
  onSuccess,
  onCancel,
}: {
  initial?: RecurringExpenseFormInitial;
  categories: { id: string; name: string }[];
  onSuccess?: (result: { id?: string }) => void;
  onCancel?: () => void;
}) {
  const isEdit = Boolean(initial?.id);
  const [form, setForm] = React.useState({
    name: initial?.name ?? "",
    amountText: initial?.amount != null ? initial.amount.toString() : "",
    categoryId: initial?.categoryId ?? "",
    account: initial?.account ?? "",
    startDate: initial?.startDate ?? "",
    endDate: initial?.endDate ?? "",
    note: initial?.note ?? "",
    frequency: (initial?.frequency ?? "monthly") as RecurrenceFrequency,
    interval: initial?.interval ?? 1,
    intervalText: String(initial?.interval ?? 1),
    dayOfMonth: initial?.dayOfMonth ?? null,
    monthOfYear: initial?.monthOfYear ?? null,
    weekday: initial?.weekday ?? null,
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [isPending, startTransition] = React.useTransition();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = "请填写名称";
    else if (form.name.trim().length > 200) next.name = "名称不能超过 200 字";
    const amt = Number(form.amountText);
    const amount = form.amountText.trim() && Number.isFinite(amt) && amt > 0 ? amt : null;
    if (amount == null) next.amount = "请填写有效金额";
    if (!ISO_DATE_RE.test(form.startDate)) next.startDate = "请填写开始日期";
    if (form.endDate) {
      if (!ISO_DATE_RE.test(form.endDate)) next.endDate = "结束日期格式无效";
      else if (ISO_DATE_RE.test(form.startDate) && form.endDate < form.startDate)
        next.endDate = "结束日期不能早于开始日期";
    }
    if (form.interval < 1) next.interval = "至少为 1";
    if (form.frequency === "weekly" && form.weekday == null) next.weekday = "请选择周几";
    if (form.frequency === "monthly" && form.dayOfMonth == null) next.dayOfMonth = "请填写日";
    if (form.frequency === "yearly") {
      if (form.monthOfYear == null) next.monthOfYear = "请填写月份";
      if (form.dayOfMonth == null) next.dayOfMonth = "请填写日";
    }
    if (Object.keys(next).length) return void setErrors(next);
    setErrors({});
    if (amount == null) return;

    startTransition(async () => {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        amount,
        frequency: form.frequency,
        interval: form.interval,
        startDate: form.startDate,
        categoryId: form.categoryId || null,
        account: form.account.trim() || null,
        endDate: form.endDate || null,
        note: form.note.trim() || null,
        ...(form.frequency === "weekly" ? { weekday: form.weekday } : {}),
        ...(form.frequency === "monthly" ? { dayOfMonth: form.dayOfMonth } : {}),
        ...(form.frequency === "yearly"
          ? { monthOfYear: form.monthOfYear, dayOfMonth: form.dayOfMonth }
          : {}),
      };
      const res =
        isEdit && initial?.id
          ? await updateRecurringExpense(initial.id, payload, initial.version)
          : await createRecurringExpense(payload);
      if (res.success) {
        toast.success(isEdit ? "已更新" : "已创建");
        const id = isEdit ? initial?.id : (res.data as { id: string }).id;
        onSuccess?.(id ? { id } : {});
      } else {
        toast.danger(res.error);
        setErrors({ form: res.error });
      }
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4"
      aria-label={isEdit ? "编辑周期支出" : "新建周期支出"}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="名称" htmlFor="rx-name" error={errors.name} errorId="rx-name-error">
          <Input
            id="rx-name"
            maxLength={200}
            value={form.name}
            disabled={isPending}
            aria-invalid={errors.name ? true : undefined}
            onChange={(e) => set("name", e.target.value)}
            placeholder="例如：Netflix"
            autoFocus
          />
        </Field>
        <Field
          label="金额 (元)"
          htmlFor="rx-amount"
          error={errors.amount}
          errorId="rx-amount-error"
        >
          <Input
            id="rx-amount"
            type="number"
            min={0.01}
            step={0.01}
            inputMode="decimal"
            value={form.amountText}
            disabled={isPending}
            aria-invalid={errors.amount ? true : undefined}
            onChange={(e) => set("amountText", e.target.value)}
            placeholder="0.00"
          />
        </Field>
        <SelectField
          label="分类"
          value={form.categoryId || "uncategorized"}
          disabled={isPending}
          allOption={{ value: "uncategorized", label: "未分类" }}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(v) => set("categoryId", v === "uncategorized" ? "" : v)}
        />
        <Field label="账户" htmlFor="rx-account">
          <Input
            id="rx-account"
            maxLength={100}
            value={form.account}
            disabled={isPending}
            onChange={(e) => set("account", e.target.value)}
            placeholder="可选"
          />
        </Field>
      </div>

      <div className="space-y-3">
        <SegmentControl
          legend="频率"
          value={form.frequency}
          disabled={isPending}
          options={RECURRENCE_FREQUENCIES.map((f) => ({ value: f, label: FREQ_META[f].label }))}
          onValueChange={(next) => {
            const freq = next as RecurrenceFrequency;
            if (freq !== form.frequency)
              setForm((f) => ({
                ...f,
                frequency: freq,
                dayOfMonth: freq === "monthly" || freq === "yearly" ? f.dayOfMonth : null,
                monthOfYear: freq === "yearly" ? f.monthOfYear : null,
                weekday: freq === "weekly" ? f.weekday : null,
              }));
          }}
        />
        <div className="flex flex-wrap items-start gap-4">
          <Field label="每隔" htmlFor="rx-freq-interval" error={errors.interval}>
            <div className="flex items-center gap-2">
              <Input
                id="rx-freq-interval"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={form.intervalText}
                disabled={isPending}
                aria-invalid={errors.interval ? true : undefined}
                onChange={(e) => {
                  const n = Math.trunc(Number(e.target.value));
                  setForm((f) => ({
                    ...f,
                    intervalText: e.target.value,
                    interval: e.target.value.trim() && Number.isFinite(n) ? Math.max(n, 1) : 1,
                  }));
                }}
                className="w-24"
              />
              <span className="text-basalt-sm text-basalt-muted-foreground">
                {FREQ_META[form.frequency].unit}
              </span>
            </div>
          </Field>
          {form.frequency === "yearly" && (
            <Field label="月份" htmlFor="rx-freq-month" error={errors.monthOfYear}>
              <Input
                id="rx-freq-month"
                type="number"
                min={1}
                max={12}
                step={1}
                inputMode="numeric"
                placeholder="1-12"
                value={form.monthOfYear?.toString() ?? ""}
                disabled={isPending}
                aria-invalid={errors.monthOfYear ? true : undefined}
                onChange={(e) => set("monthOfYear", parseIntInRange(e.target.value, 1, 12))}
                className="w-24"
              />
            </Field>
          )}
          {(form.frequency === "monthly" || form.frequency === "yearly") && (
            <Field label="日" htmlFor="rx-freq-day" error={errors.dayOfMonth}>
              <Input
                id="rx-freq-day"
                type="number"
                min={1}
                max={31}
                step={1}
                inputMode="numeric"
                placeholder="1-31"
                value={form.dayOfMonth?.toString() ?? ""}
                disabled={isPending}
                aria-invalid={errors.dayOfMonth ? true : undefined}
                onChange={(e) => set("dayOfMonth", parseIntInRange(e.target.value, 1, 31))}
                className="w-24"
              />
            </Field>
          )}
        </div>
        {form.frequency === "weekly" && (
          <div className="space-y-1.5">
            <SegmentControl
              legend="周几"
              value={form.weekday != null ? String(form.weekday) : ""}
              disabled={isPending}
              options={WEEKDAYS.map((label, w) => ({ value: String(w), label }))}
              onValueChange={(v) => set("weekday", Number(v))}
            />
            {errors.weekday && (
              <p role="alert" className="text-basalt-xs text-basalt-destructive">
                {errors.weekday}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(
          [
            ["startDate", "开始日期", "rx-start", "rx-start-error"],
            ["endDate", "结束日期", "rx-end", "rx-end-error"],
          ] as const
        ).map(([k, label, id, errorId]) => (
          <Field key={k} label={label} htmlFor={id} error={errors[k]} errorId={errorId}>
            <Input
              id={id}
              type="date"
              value={form[k]}
              disabled={isPending}
              aria-invalid={errors[k] ? true : undefined}
              onChange={(e) => set(k, e.target.value)}
            />
          </Field>
        ))}
      </div>
      <Field label="备注" htmlFor="rx-note">
        <Textarea
          id="rx-note"
          maxLength={1000}
          value={form.note}
          disabled={isPending}
          rows={2}
          onChange={(e) => set("note", e.target.value)}
          placeholder="可选"
        />
      </Field>
      {errors.form && (
        <p role="alert" className="text-basalt-sm text-basalt-destructive">
          {errors.form}
        </p>
      )}
      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" disabled={isPending}>
          {isPending ? "保存中..." : isEdit ? "保存" : "创建"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" disabled={isPending} onClick={onCancel}>
            取消
          </Button>
        )}
      </div>
    </form>
  );
}
