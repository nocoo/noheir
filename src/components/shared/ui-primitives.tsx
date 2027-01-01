import { Button, Field, LayerCard } from "@nocoo/basalt";
import { Banner } from "@nocoo/basalt/components/banner";
import { Combobox, type ComboboxOption } from "@nocoo/basalt/components/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import { Input } from "@nocoo/basalt/components/input";
import { SectionRule } from "@nocoo/basalt/components/section-rule";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { toast } from "@nocoo/basalt/components/toast";
import {
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  useId,
  useMemo,
  useTransition,
} from "react";

import { CHART_TOKENS, chartVar } from "@/lib/palette";
import { cn } from "@/lib/utils";

export { Field, SectionRule };

export function InputField({
  label,
  id,
  value,
  onChange,
  hint,
  error,
  required,
  className,
  inputClassName,
  ...rest
}: {
  label: string;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string | undefined;
  error?: string | null | undefined;
  required?: boolean;
  className?: string;
  inputClassName?: string;
} & Omit<ComponentProps<typeof Input>, "id" | "value" | "onChange" | "required" | "className">) {
  return (
    <Field
      label={label}
      {...(id ? { htmlFor: id } : {})}
      {...(hint ? { hint } : {})}
      {...(error !== undefined ? { error: error ?? null } : {})}
      {...(required ? { required } : {})}
      {...(className ? { className } : {})}
    >
      <Input
        {...(id ? { id } : {})}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...(required ? { required } : {})}
        {...(inputClassName ? { className: inputClassName } : {})}
        {...rest}
      />
    </Field>
  );
}

export function useRunAction(revalidate: () => void) {
  const [isPending, startTransition] = useTransition();
  const run = <T = unknown,>(
    op: () => Promise<{ success: boolean; data?: T; error?: string }>,
    okMsg?: string | ((data: T) => string),
    onSuccess?: () => void,
  ) =>
    startTransition(async () => {
      const res = await op();
      if (res.success) {
        const msg = typeof okMsg === "function" ? okMsg(res.data as T) : okMsg;
        if (msg) toast.success(msg);
        revalidate();
        onSuccess?.();
      } else toast.danger(res.error ?? "操作失败");
    });
  return { isPending, run };
}

export function IconBtn({
  icon: Icon,
  label,
  onClick,
  disabled,
  destructive,
  iconClassName = "size-3.5",
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  iconClassName?: string;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={onClick}
      {...(disabled ? { disabled } : {})}
      {...(destructive ? { className: "text-basalt-danger hover:text-basalt-danger" } : {})}
    >
      <Icon className={iconClassName} />
    </Button>
  );
}

export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  trigger,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: ReactNode;
  description?: ReactNode;
  trigger?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <DialogContent size="lg" {...(className ? { className } : {})}>
        {title && (
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
        )}
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function FormActions({
  onCancel,
  onSubmit,
  pending,
  submitLabel,
  pendingLabel = "保存中...",
  disabled,
  align = "end",
}: {
  onCancel?: () => void;
  onSubmit?: () => void;
  pending?: boolean;
  submitLabel: string;
  pendingLabel?: string;
  disabled?: boolean;
  align?: "start" | "end";
}) {
  const cancel = onCancel && (
    <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
      取消
    </Button>
  );
  return (
    <div className={cn("flex gap-2", align === "end" ? "justify-end" : "items-center pt-1")}>
      {align === "end" && cancel}
      <Button
        type={onSubmit ? "button" : "submit"}
        {...(onSubmit ? { onClick: onSubmit } : {})}
        loading={Boolean(pending)}
        disabled={pending || disabled}
      >
        {pending ? pendingLabel : submitLabel}
      </Button>
      {align === "start" && cancel}
    </div>
  );
}

export const chartTokenColor = (token?: string) =>
  token && CHART_TOKENS.includes(token) ? chartVar(token) : "hsl(var(--basalt-muted-foreground))";

export function SectionTitle({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 text-basalt-xs font-medium text-basalt-muted-foreground">
      <span className="opacity-70">{icon}</span>
      {label}
    </div>
  );
}

export function SectionCard({
  icon: Icon,
  iconClassName,
  title,
  description,
  actions,
  children,
  className,
  headerClassName,
  bodyClassName,
  attached = false,
  empty,
}: {
  icon?: ComponentType<{ className?: string }>;
  iconClassName?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  attached?: boolean;
  empty?: ComponentProps<typeof LayerCard.Empty>;
}) {
  return (
    <LayerCard {...(className ? { className } : {})}>
      <LayerCard.Header
        className={cn(
          actions
            ? "flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between"
            : "flex-col items-start gap-1",
          headerClassName,
        )}
      >
        <div className="min-w-0 space-y-1">
          <LayerCard.Title className="flex items-center gap-2">
            {Icon && (
              <Icon
                className={cn(
                  "size-basalt-icon shrink-0 text-basalt-muted-foreground",
                  iconClassName,
                )}
              />
            )}
            <span>{title}</span>
          </LayerCard.Title>
          {description && <LayerCard.Description>{description}</LayerCard.Description>}
        </div>
        {actions}
      </LayerCard.Header>
      {empty ? (
        <LayerCard.Empty {...empty} />
      ) : attached ? (
        children
      ) : (
        <LayerCard.Body {...(bodyClassName ? { className: bodyClassName } : {})}>
          {children}
        </LayerCard.Body>
      )}
    </LayerCard>
  );
}

export function focusFirstInvalid(form: HTMLFormElement | null, fieldIds: readonly string[]): void {
  queueMicrotask(() => {
    for (const id of fieldIds) {
      const escaped = `#${CSS.escape(id)}`;
      const target = form?.querySelector<HTMLElement>(escaped) ?? document.getElementById(id);
      if (!target) continue;
      if (target.tabIndex >= 0) {
        target.focus();
        return;
      }
      const focusable = target.querySelector<HTMLElement>(
        '[tabindex="0"], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
      );
      if (focusable) {
        focusable.focus();
        return;
      }
      target.focus();
      return;
    }
  });
}

type SelectOption = string | { value: string; label: string };

export function SelectField({
  id,
  label,
  required,
  error,
  value,
  onChange,
  options,
  placeholder,
  allOption,
  triggerClassName,
  ariaLabel,
  disabled,
}: {
  id?: string;
  label?: ReactNode;
  required?: boolean;
  error?: string | null | undefined;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  allOption?: { value?: string; label: string };
  triggerClassName?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const trigger = (
    <SelectTrigger
      id={controlId}
      {...(triggerClassName ? { className: triggerClassName } : {})}
      {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
      {...(!label && error ? { "aria-invalid": true } : {})}
    >
      <SelectValue {...(placeholder ? { placeholder } : {})} />
    </SelectTrigger>
  );

  return (
    <Select value={value} onValueChange={onChange} {...(disabled ? { disabled } : {})}>
      {label ? (
        <Field
          label={label}
          htmlFor={controlId}
          {...(error !== undefined ? { error: error ?? null } : {})}
          {...(required ? { required: true } : {})}
        >
          {trigger}
        </Field>
      ) : (
        trigger
      )}
      <SelectContent>
        {allOption && <SelectItem value={allOption.value ?? "all"}>{allOption.label}</SelectItem>}
        {options.map((opt) => {
          const [v, l] = typeof opt === "string" ? [opt, opt] : [opt.value, opt.label];
          return (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

interface SearchPickerItem {
  id: string;
  label: string;
  sub?: string;
  search?: string;
}

export function SearchPicker({
  id,
  label,
  required,
  error,
  disabled,
  placeholder,
  searchPlaceholder,
  emptyText = "未找到匹配项",
  clearLabel,
  ariaLabel,
  value,
  items,
  onChange,
}: {
  id?: string;
  label?: ReactNode;
  required?: boolean;
  error?: string | null | undefined;
  disabled?: boolean;
  placeholder: string;
  searchPlaceholder: string;
  emptyText?: string;
  clearLabel?: string;
  ariaLabel?: string;
  value: string;
  items: SearchPickerItem[];
  onChange: (id: string) => void;
}) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const options = useMemo<ComboboxOption[]>(
    () =>
      items.map((item) => ({
        value: item.id,
        label: item.label,
        ...(item.sub ? { description: item.sub } : {}),
        ...(item.search ? { keywords: item.search.split(/\s+/).filter(Boolean) } : {}),
      })),
    [items],
  );
  const accessibleLabel = ariaLabel ?? (typeof label === "string" ? label : undefined);
  const control = (
    <Combobox
      id={controlId}
      options={options}
      value={value}
      onValueChange={(next) => onChange(typeof next === "string" ? next : (next[0] ?? ""))}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyLabel={emptyText}
      {...(clearLabel ? { clearable: true, clearLabel } : {})}
      {...(accessibleLabel ? { label: accessibleLabel } : {})}
      {...(disabled ? { disabled } : {})}
    />
  );

  if (!label) return control;
  return (
    <Field
      label={label}
      htmlFor={controlId}
      {...(error !== undefined ? { error: error ?? null } : {})}
      {...(required ? { required: true } : {})}
    >
      {control}
    </Field>
  );
}

export function FinancialSnapshotNotice({
  changed,
  onReset,
}: {
  changed: boolean;
  onReset: () => void;
}) {
  if (!changed) return null;
  return (
    <Banner
      tone="warning"
      role="alert"
      description={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>服务端数据已变化。当前草稿仍使用原始版本；请核对最新数据，不会自动覆盖。</span>
          <Button type="button" variant="outline" size="sm" onClick={onReset}>
            载入最新数据（放弃草稿）
          </Button>
        </div>
      }
    />
  );
}
