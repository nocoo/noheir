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
  Field,
  Label,
  LayerCard,
} from "@nocoo/basalt";
import { Banner } from "@nocoo/basalt/components/banner";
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
import { Check, ChevronsUpDown, XIcon } from "@nocoo/basalt/icons";
import {
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  useId,
  useState,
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

export function ModalClose() {
  return (
    <DialogClose asChild>
      <Button variant="ghost" size="icon" className="absolute right-2 top-2" aria-label="Close">
        <XIcon aria-hidden="true" />
      </Button>
    </DialogClose>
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
      <DialogContent size="lg" className={cn("grid gap-4", className)}>
        {title && (
          <DialogHeader>
            <DialogTitle className="pr-8">{title}</DialogTitle>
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

export function PageTitle({
  icon: Icon,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  children: ReactNode;
}) {
  return (
    <span className="flex items-center gap-2">
      <Icon className="size-5 text-basalt-primary" />
      {children}
    </span>
  );
}

export const chartTokenColor = (token?: string) =>
  token && CHART_TOKENS.includes(token) ? chartVar(token) : "hsl(var(--basalt-muted-foreground))";

export function SectionTitle({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-1.5 text-basalt-xs font-medium text-basalt-muted-foreground">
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
}: {
  icon?: ComponentType<{ className?: string }>;
  iconClassName?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
}) {
  return (
    <LayerCard {...(className ? { className } : {})}>
      <LayerCard.Header
        className={cn(
          actions
            ? "flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between"
            : "flex-col items-stretch gap-1",
          headerClassName,
        )}
      >
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-2 text-basalt-lg font-semibold tracking-tight text-basalt-foreground">
            {Icon && <Icon className={cn("size-basalt-icon text-basalt-primary", iconClassName)} />}
            {title}
          </h3>
          {description && (
            <p className="text-basalt-sm text-basalt-muted-foreground">{description}</p>
          )}
        </div>
        {actions}
      </LayerCard.Header>
      <LayerCard.Body className={cn("min-h-0 flex-1", bodyClassName)}>{children}</LayerCard.Body>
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

const wrapLabel = ({
  label,
  labelId,
  controlId,
  required,
  error,
  errorId,
  node,
  muted,
}: {
  label: ReactNode | undefined;
  labelId: string;
  controlId: string;
  required: boolean | undefined;
  error?: string | null | undefined;
  errorId: string;
  node: ReactNode;
  muted?: boolean;
}) => (
  <div className="space-y-1.5">
    {label && (
      <Label
        id={labelId}
        htmlFor={controlId}
        className={cn("text-basalt-xs", muted && "text-basalt-muted-foreground")}
      >
        {label} {required && <span className="text-basalt-danger">*</span>}
      </Label>
    )}
    {node}
    {error && (
      <p id={errorId} role="alert" className="text-basalt-sm text-basalt-danger-solid">
        {error}
      </p>
    )}
  </div>
);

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
  const labelId = `${controlId}-label`;
  const errorId = `${controlId}-error`;
  return wrapLabel({
    label,
    labelId,
    controlId,
    required,
    error,
    errorId,
    muted: true,
    node: (
      <Select value={value} onValueChange={onChange} {...(disabled ? { disabled } : {})}>
        <SelectTrigger
          id={controlId}
          {...(error ? { "aria-invalid": true, "aria-describedby": errorId } : {})}
          className={cn(error && "border-basalt-danger-solid", triggerClassName)}
          {...(ariaLabel
            ? { "aria-label": ariaLabel }
            : label
              ? { "aria-labelledby": labelId }
              : {})}
        >
          <SelectValue {...(placeholder ? { placeholder } : {})} />
        </SelectTrigger>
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
    ),
  });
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
  triggerContent,
  items,
  onChange,
  extraActions,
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
  triggerContent?: ReactNode;
  items: SearchPickerItem[];
  onChange: (id: string) => void;
  extraActions?: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const autoId = useId();
  const controlId = id ?? autoId;
  const labelId = `${controlId}-label`;
  const errorId = `${controlId}-error`;
  const selected = items.find((i) => i.id === value);
  return wrapLabel({
    label,
    labelId,
    controlId,
    required,
    error,
    errorId,
    muted: true,
    node: (
      <CommandPalette open={open} onOpenChange={setOpen}>
        <CommandPaletteTrigger asChild>
          <Button
            id={controlId}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            {...(error ? { "aria-invalid": true, "aria-describedby": errorId } : {})}
            {...(ariaLabel
              ? { "aria-label": ariaLabel }
              : label
                ? { "aria-labelledby": labelId }
                : {})}
            className={cn(
              "w-full justify-between font-normal",
              error && "border-basalt-danger-solid",
            )}
            disabled={disabled}
          >
            <span className="truncate">{triggerContent ?? selected?.label ?? placeholder}</span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 text-basalt-muted-foreground opacity-50" />
          </Button>
        </CommandPaletteTrigger>
        <CommandInput placeholder={searchPlaceholder} />
        <CommandList>
          <CommandEmpty>{emptyText}</CommandEmpty>
          <CommandGroup>
            {clearLabel && (
              <CommandItem
                value="__none__"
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
                value={item.search ?? `${item.label} ${item.sub ?? ""}`}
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
          {extraActions && (
            <>
              <CommandSeparator />
              <CommandGroup>{extraActions(() => setOpen(false))}</CommandGroup>
            </>
          )}
        </CommandList>
      </CommandPalette>
    ),
  });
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
