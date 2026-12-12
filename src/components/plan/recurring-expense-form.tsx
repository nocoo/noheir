import { Button } from "@nocoo/basalt";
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
import * as React from "react";
import {
  createRecurringExpense,
  updateRecurringExpense,
} from "@/app/actions/recurring-expense-actions";
import {
  FrequencyPicker,
  type FrequencyPickerErrors,
  type FrequencyValue,
} from "@/components/plan/frequency-picker";

export interface CategoryOption {
  id: string;
  name: string;
}

export interface RecurringExpenseFormInitial {
  version?: number;
  id?: string;
  name?: string;
  amount?: number;
  categoryId?: string | null;
  account?: string | null;
  frequency?: FrequencyValue["frequency"];
  interval?: number;
  dayOfMonth?: number | null;
  monthOfYear?: number | null;
  weekday?: number | null;
  startDate?: string;
  endDate?: string | null;
  note?: string | null;
}

export interface RecurringExpenseFormProps {
  initial?: RecurringExpenseFormInitial;
  categories: CategoryOption[];
  onSuccess?: (result: { id?: string }) => void;
  onCancel?: () => void;
}

interface FieldErrors {
  name?: string;
  amount?: string;
  startDate?: string;
  endDate?: string;
  frequency?: FrequencyPickerErrors;
  form?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const parseYuan = (raw: string) => {
  const n = Number(raw);
  return raw.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

export function RecurringExpenseForm({
  initial,
  categories,
  onSuccess,
  onCancel,
}: RecurringExpenseFormProps): React.ReactElement {
  const isEdit = Boolean(initial?.id);
  const [form, setForm] = React.useState({
    name: initial?.name ?? "",
    amountText: initial?.amount != null ? initial.amount.toString() : "",
    categoryId: initial?.categoryId ?? "",
    account: initial?.account ?? "",
    startDate: initial?.startDate ?? "",
    endDate: initial?.endDate ?? "",
    note: initial?.note ?? "",
  });
  const [freq, setFreq] = React.useState<FrequencyValue>({
    frequency: initial?.frequency ?? "monthly",
    interval: initial?.interval ?? 1,
    dayOfMonth: initial?.dayOfMonth ?? null,
    monthOfYear: initial?.monthOfYear ?? null,
    weekday: initial?.weekday ?? null,
  });
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [isPending, startTransition] = React.useTransition();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next: FieldErrors = {};
    if (!form.name.trim()) next.name = "请填写名称";
    else if (form.name.trim().length > 200) next.name = "名称不能超过 200 字";
    const amount = parseYuan(form.amountText);
    if (amount == null) next.amount = "请填写有效金额";
    if (!ISO_DATE_RE.test(form.startDate)) next.startDate = "请填写开始日期";
    if (form.endDate) {
      if (!ISO_DATE_RE.test(form.endDate)) next.endDate = "结束日期格式无效";
      else if (ISO_DATE_RE.test(form.startDate) && form.endDate < form.startDate)
        next.endDate = "结束日期不能早于开始日期";
    }
    const fe: FrequencyPickerErrors = {};
    if (freq.interval < 1) fe.interval = "至少为 1";
    if (freq.frequency === "weekly" && freq.weekday == null) fe.weekday = "请选择周几";
    if (freq.frequency === "monthly" && freq.dayOfMonth == null) fe.dayOfMonth = "请填写日";
    if (freq.frequency === "yearly") {
      if (freq.monthOfYear == null) fe.monthOfYear = "请填写月份";
      if (freq.dayOfMonth == null) fe.dayOfMonth = "请填写日";
    }
    if (Object.keys(fe).length) next.frequency = fe;
    if (Object.keys(next).length) return void setErrors(next);
    setErrors({});
    if (amount == null) return;

    startTransition(async () => {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        amount,
        frequency: freq.frequency,
        interval: freq.interval,
        startDate: form.startDate,
        categoryId: form.categoryId || null,
        account: form.account.trim() || null,
        endDate: form.endDate || null,
        note: form.note.trim() || null,
        ...(freq.frequency === "weekly" ? { weekday: freq.weekday } : {}),
        ...(freq.frequency === "monthly" ? { dayOfMonth: freq.dayOfMonth } : {}),
        ...(freq.frequency === "yearly"
          ? { monthOfYear: freq.monthOfYear, dayOfMonth: freq.dayOfMonth }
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
        <div className="space-y-1.5">
          <Label htmlFor="rx-name">名称</Label>
          <Input
            id="rx-name"
            maxLength={200}
            value={form.name}
            disabled={isPending}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "rx-name-error" : undefined}
            onChange={(e) => set("name", e.target.value)}
            placeholder="例如：Netflix"
            autoFocus
          />
          {errors.name && (
            <p id="rx-name-error" role="alert" className="text-basalt-xs text-basalt-destructive">
              {errors.name}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rx-amount">金额 (元)</Label>
          <Input
            id="rx-amount"
            type="number"
            min={0.01}
            step={0.01}
            inputMode="decimal"
            value={form.amountText}
            disabled={isPending}
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={errors.amount ? "rx-amount-error" : undefined}
            onChange={(e) => set("amountText", e.target.value)}
            placeholder="0.00"
          />
          {errors.amount && (
            <p id="rx-amount-error" role="alert" className="text-basalt-xs text-basalt-destructive">
              {errors.amount}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rx-category">分类</Label>
          <Select
            name="categoryId"
            value={form.categoryId || "uncategorized"}
            disabled={isPending}
            onValueChange={(v) => set("categoryId", v === "uncategorized" ? "" : v)}
          >
            <SelectTrigger id="rx-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="uncategorized">未分类</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rx-account">账户</Label>
          <Input
            id="rx-account"
            maxLength={100}
            value={form.account}
            disabled={isPending}
            onChange={(e) => set("account", e.target.value)}
            placeholder="可选"
          />
        </div>
      </div>

      <FrequencyPicker
        value={freq}
        onChange={setFreq}
        disabled={isPending}
        {...(errors.frequency ? { errors: errors.frequency } : {})}
        idPrefix="rx-freq"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rx-start">开始日期</Label>
          <Input
            id="rx-start"
            type="date"
            value={form.startDate}
            disabled={isPending}
            aria-invalid={errors.startDate ? true : undefined}
            aria-describedby={errors.startDate ? "rx-start-error" : undefined}
            onChange={(e) => set("startDate", e.target.value)}
          />
          {errors.startDate && (
            <p id="rx-start-error" role="alert" className="text-basalt-xs text-basalt-destructive">
              {errors.startDate}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rx-end">结束日期</Label>
          <Input
            id="rx-end"
            type="date"
            value={form.endDate}
            disabled={isPending}
            aria-invalid={errors.endDate ? true : undefined}
            aria-describedby={errors.endDate ? "rx-end-error" : undefined}
            onChange={(e) => set("endDate", e.target.value)}
          />
          {errors.endDate && (
            <p id="rx-end-error" role="alert" className="text-basalt-xs text-basalt-destructive">
              {errors.endDate}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="rx-note">备注</Label>
        <Textarea
          id="rx-note"
          maxLength={1000}
          value={form.note}
          disabled={isPending}
          rows={2}
          onChange={(e) => set("note", e.target.value)}
          placeholder="可选"
        />
      </div>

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
