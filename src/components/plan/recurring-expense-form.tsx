import { Field, Label, SegmentControl } from "@nocoo/basalt";
import { Input } from "@nocoo/basalt/components/input";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import * as React from "react";

import { createRecurringExpense, updateRecurringExpense } from "@/app/actions";
import {
  focusFirstInvalid,
  FormActions,
  InputField,
  SelectField,
} from "@/components/shared/ui-primitives";
import { FinanceDateField } from "@/components/shared/url-filter-bar";
import { getLocalDateString } from "@/lib/local-date";
import { RECURRENCE_FREQUENCIES, type RecurrenceFrequency } from "@/lib/recurring-expense";

export interface RecurringExpenseFormInitial {
  version?: number;
  id?: string;
  name?: string;
  amount?: number;
  currency?: string;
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
const CURRENCIES = ["CNY", "USD", "HKD"] as const;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const parseIntInRange = (raw: string, min: number, max: number) => {
  if (!raw.trim()) return null;
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export function RecurringExpenseForm({
  initial,
  categories,
  knownAccounts = [],
  onSuccess,
  onCancel,
}: {
  initial?: RecurringExpenseFormInitial;
  categories: { id: string; name: string }[];
  knownAccounts?: string[];
  onSuccess?: (result: { id?: string }) => void;
  onCancel?: () => void;
}) {
  const isEdit = Boolean(initial?.id);
  const [form, setForm] = React.useState({
    name: initial?.name ?? "",
    amountText: initial?.amount != null ? initial.amount.toString() : "",
    currency: initial?.currency ?? "CNY",
    categoryId: initial?.categoryId ?? "",
    account: initial?.account ?? "",
    startDate: initial?.startDate ?? getLocalDateString(),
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
  const formRef = React.useRef<HTMLFormElement>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const accountOptions = React.useMemo(() => {
    const uniq = new Set(knownAccounts);
    if (form.account && !uniq.has(form.account)) uniq.add(form.account);
    return [...uniq].sort((a, b) => a.localeCompare(b, "zh-CN"));
  }, [knownAccounts, form.account]);
  const [customAccount, setCustomAccount] = React.useState(
    Boolean(initial?.account && !knownAccounts.includes(initial.account)),
  );

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = "请填写名称";
    else if (form.name.trim().length > 200) next.name = "名称不能超过 200 字";
    const amt = Number(form.amountText);
    const amount = form.amountText.trim() && Number.isFinite(amt) && amt > 0 ? amt : null;
    if (amount == null) next.amount = "请填写有效金额";
    if (!ISO_DATE_RE.test(form.startDate)) next.startDate = "请选择开始日期";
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
    if (Object.keys(next).length) {
      setErrors(next);
      focusFirstInvalid(
        formRef.current,
        (
          [
            ["name", "rx-name"],
            ["amount", "rx-amount"],
            ["interval", "rx-freq-interval"],
            ["monthOfYear", "rx-freq-month"],
            ["dayOfMonth", "rx-freq-day"],
            ["weekday", "rx-weekday"],
            ["startDate", "rx-start"],
            ["endDate", "rx-end"],
          ] as const
        )
          .filter(([k]) => Boolean(next[k]))
          .map(([, id]) => id),
      );
      return;
    }
    setErrors({});
    if (amount == null) return;

    startTransition(async () => {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        amount,
        currency: form.currency,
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
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4"
      aria-label={isEdit ? "编辑周期支出" : "新建周期支出"}
    >
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          id="rx-name"
          label="名称"
          error={errors.name ?? null}
          maxLength={200}
          value={form.name}
          disabled={isPending}
          onChange={(v) => set("name", v)}
          placeholder="例如：Netflix、房租"
          autoFocus
        />
        <div className="grid grid-cols-[1fr_92px] gap-2">
          <InputField
            id="rx-amount"
            label="金额 (元)"
            error={errors.amount ?? null}
            type="number"
            min={0.01}
            step={0.01}
            inputMode="decimal"
            value={form.amountText}
            disabled={isPending}
            onChange={(v) => set("amountText", v)}
            placeholder="0.00"
          />
          <SelectField
            label="币种"
            value={form.currency}
            disabled={isPending}
            options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            onChange={(v) => set("currency", v)}
          />
        </div>
        <SelectField
          label="分类"
          value={form.categoryId || "uncategorized"}
          disabled={isPending}
          allOption={{ value: "uncategorized", label: "未分类" }}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(v) => set("categoryId", v === "uncategorized" ? "" : v)}
        />
        {accountOptions.length > 0 && !customAccount ? (
          <SelectField
            label="扣款账户"
            value={form.account || "__none__"}
            disabled={isPending}
            allOption={{ value: "__none__", label: "不指定账户" }}
            options={[
              ...accountOptions.map((a) => ({ value: a, label: a })),
              { value: "__custom__", label: "自定义输入..." },
            ]}
            onChange={(v) => {
              if (v === "__custom__") {
                setCustomAccount(true);
                set("account", "");
              } else {
                set("account", v === "__none__" ? "" : v);
              }
            }}
          />
        ) : (
          <InputField
            id="rx-account"
            label="扣款账户"
            maxLength={100}
            value={form.account}
            disabled={isPending}
            onChange={(v) => set("account", v)}
            placeholder="可选，输入账户名称"
          />
        )}
      </div>

      <div className="space-y-3">
        <SegmentControl
          appearance="surface"
          fullWidth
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
          <div className="flex flex-col gap-basalt-field-gap">
            <Label htmlFor="rx-freq-interval">每隔</Label>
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
                aria-describedby={errors.interval ? "rx-freq-interval-error" : undefined}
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
            {errors.interval && (
              <p
                id="rx-freq-interval-error"
                role="alert"
                className="text-basalt-sm text-basalt-danger"
              >
                {errors.interval}
              </p>
            )}
          </div>
          {form.frequency === "yearly" && (
            <InputField
              id="rx-freq-month"
              label="月份"
              error={errors.monthOfYear ?? null}
              type="number"
              min={1}
              max={12}
              step={1}
              inputMode="numeric"
              placeholder="1-12"
              value={form.monthOfYear?.toString() ?? ""}
              disabled={isPending}
              onChange={(v) => set("monthOfYear", parseIntInRange(v, 1, 12))}
              inputClassName="w-24"
            />
          )}
          {(form.frequency === "monthly" || form.frequency === "yearly") && (
            <InputField
              id="rx-freq-day"
              label="日"
              error={errors.dayOfMonth ?? null}
              type="number"
              min={1}
              max={31}
              step={1}
              inputMode="numeric"
              placeholder="1-31"
              value={form.dayOfMonth?.toString() ?? ""}
              disabled={isPending}
              onChange={(v) => set("dayOfMonth", parseIntInRange(v, 1, 31))}
              inputClassName="w-24"
            />
          )}
        </div>
        {form.frequency === "weekly" && (
          <div className="flex flex-col gap-basalt-field-gap">
            <span id="rx-weekday-label" className="text-basalt-sm leading-none font-medium">
              周几
            </span>
            <div id="rx-weekday">
              <SegmentControl
                appearance="surface"
                aria-labelledby="rx-weekday-label"
                value={form.weekday != null ? String(form.weekday) : ""}
                disabled={isPending}
                options={WEEKDAYS.map((label, w) => ({ value: String(w), label }))}
                onValueChange={(v) => set("weekday", Number(v))}
              />
            </div>
            {errors.weekday && (
              <p role="alert" className="text-basalt-sm text-basalt-danger">
                {errors.weekday}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <FinanceDateField
          id="rx-start"
          label="开始日期"
          required
          error={errors.startDate ?? null}
          value={form.startDate}
          disabled={isPending}
          onChange={(v) => set("startDate", v)}
        />
        <FinanceDateField
          id="rx-end"
          label="结束日期"
          hint="留空表示长期有效"
          error={errors.endDate ?? null}
          value={form.endDate}
          min={form.startDate}
          disabled={isPending}
          onChange={(v) => set("endDate", v)}
        />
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
        <p role="alert" className="text-basalt-sm text-basalt-danger">
          {errors.form}
        </p>
      )}
      <FormActions
        align="start"
        {...(onCancel ? { onCancel } : {})}
        pending={isPending}
        submitLabel={isEdit ? "保存" : "创建"}
      />
    </form>
  );
}
