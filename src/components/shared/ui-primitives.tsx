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
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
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
import { StatCard as BasaltStatCard, StatGrid } from "@nocoo/basalt/components/stat-card";
import {
  Table,
  TableHead,
  TableHeader,
  TableRow,
  TableSortableHeader,
} from "@nocoo/basalt/components/table";
import { toast } from "@nocoo/basalt/components/toast";
import { Check, ChevronsUpDown, Filter, Plus, Search, X, XIcon } from "@nocoo/basalt/icons";
import {
  type ComponentProps,
  type ComponentType,
  type ElementType,
  type ReactNode,
  useState,
  useTransition,
} from "react";
import { ResponsiveContainer, Tooltip } from "recharts";
import { formatMoney } from "@/lib/chart-config";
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

export function useSort<T extends string>(col: T, dir: "asc" | "desc" = "asc") {
  const [sort, setSort] = useState<{ col: T; dir: "asc" | "desc" }>({ col, dir });
  const toggleSort = (next: T) =>
    setSort((s) =>
      s.col === next
        ? { col: next, dir: s.dir === "asc" ? "desc" : "asc" }
        : { col: next, dir: "asc" },
    );
  return { sort, toggleSort };
}

export function useRunAction(revalidate: () => void) {
  const [isPending, startTransition] = useTransition();
  const run = <T = unknown>(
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

export function ChartTip({ children }: { children: ReactNode }) {
  return (
    <ChartTooltip className="text-basalt-sm tabular-nums" style={{ maxWidth: "none" }}>
      {children}
    </ChartTooltip>
  );
}

export function CurrencyTooltip({
  dot,
  colored,
  labelPrefix,
  currency = "CNY",
}: {
  dot?: boolean;
  colored?: boolean;
  labelPrefix?: string;
  currency?: string;
} = {}) {
  return (
    <Tooltip
      content={({ active, payload, label }) => {
        const items = active ? (payload ?? []).filter((entry) => entry.value != null) : [];
        return items.length ? (
          <ChartTip>
            <p className="mb-1 font-medium">{String(label ?? "")}</p>
            {items.map((entry) => (
              <p
                key={String(entry.dataKey ?? entry.name ?? "")}
                className={colored ? undefined : "text-basalt-muted-foreground"}
                style={colored ? { color: String(entry.color ?? "") } : undefined}
              >
                {dot && (
                  <span
                    className="mr-1.5 inline-block size-2 rounded-full"
                    style={{ backgroundColor: String(entry.color ?? "") }}
                  />
                )}
                {labelPrefix ?? String(entry.name ?? "")}:{" "}
                {formatMoney(Number(entry.value ?? 0), currency)}
              </p>
            ))}
          </ChartTip>
        ) : null;
      }}
    />
  );
}

export function ChartBox({
  height = "h-[350px]",
  children,
}: {
  height?: string;
  children: ComponentProps<typeof ResponsiveContainer>["children"];
}) {
  return (
    <div className={height}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export function TableScroll({ children }: { children: ReactNode }) {
  return (
    <div className="relative w-full overflow-x-auto">
      <Table>{children}</Table>
    </div>
  );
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
      {...(destructive
        ? { className: "text-basalt-destructive hover:text-basalt-destructive" }
        : {})}
    >
      <Icon className={iconClassName} />
    </Button>
  );
}

export function SearchFilterActions({
  search,
  onSearch,
  placeholder,
  showFilters,
  onToggleFilters,
  filterCount,
  onAdd,
  addSlot,
}: {
  search: string;
  onSearch: (v: string) => void;
  placeholder: string;
  showFilters: boolean;
  onToggleFilters: () => void;
  filterCount: number;
  onAdd?: () => void;
  addSlot?: ReactNode;
}) {
  return (
    <>
      <div className="relative min-w-0 flex-1 sm:flex-none">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-basalt-muted-foreground" />
        <Input
          placeholder={placeholder}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          className="w-full pl-9 sm:w-[200px]"
        />
      </div>
      <Button
        variant="outline"
        size="sm"
        aria-expanded={showFilters}
        className="shrink-0"
        onClick={onToggleFilters}
      >
        <Filter className="mr-1 size-4" />
        筛选
        {filterCount > 0 && <Badge className="ml-1">{filterCount}</Badge>}
      </Button>
      {addSlot ??
        (onAdd && (
          <Button size="sm" className="shrink-0" onClick={onAdd}>
            <Plus className="mr-1 size-4" />
            新增
          </Button>
        ))}
    </>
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

export function FilterCard({
  onReset,
  gridClassName,
  children,
}: {
  onReset: () => void;
  gridClassName: string;
  children: ReactNode;
}) {
  return (
    <LayerCard>
      <LayerCard.Body className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-basalt-sm font-medium text-basalt-foreground">筛选条件</span>
          <Button variant="ghost" size="sm" onClick={onReset}>
            <X className="mr-1 size-3.5" />
            重置
          </Button>
        </div>
        <div className={cn("grid gap-3", gridClassName)}>{children}</div>
      </LayerCard.Body>
    </LayerCard>
  );
}

export type SortColSpec<T extends string> =
  | string
  | readonly [string, string]
  | { col: T; label: string; className?: string; alignEnd?: boolean };

export function TableHeads<T extends string = never>({
  cols,
  sort,
  onToggle,
}: {
  cols: readonly SortColSpec<T>[];
  sort?: { col: T; dir: "asc" | "desc" };
  onToggle?: (col: T) => void;
}) {
  return (
    <TableHeader>
      <TableRow>
        {cols.map((c) => {
          if (typeof c === "object" && !Array.isArray(c) && "col" in c && sort && onToggle) {
            const active = sort.col === c.col;
            return (
              <TableHead
                key={c.col}
                {...(c.className ? { className: c.className } : {})}
                aria-sort={!active ? "none" : sort.dir === "asc" ? "ascending" : "descending"}
              >
                <TableSortableHeader
                  {...(active ? { sorted: sort.dir } : {})}
                  {...(c.alignEnd ? { textAlign: "end" as const } : {})}
                  onClick={() => onToggle(c.col)}
                >
                  {c.label}
                </TableSortableHeader>
              </TableHead>
            );
          }
          const [label, cls] =
            typeof c === "string" ? [c, undefined] : (c as readonly [string, string]);
          return (
            <TableHead key={label} {...(cls ? { className: cls } : {})}>
              {label}
            </TableHead>
          );
        })}
      </TableRow>
    </TableHeader>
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

const wrapLabel = (
  label: ReactNode | undefined,
  required: boolean | undefined,
  node: ReactNode,
  muted?: boolean,
) =>
  !label ? (
    node
  ) : (
    <div className="space-y-1.5">
      <Label className={cn("text-basalt-xs", muted && "text-basalt-muted-foreground")}>
        {label} {required && <span className="text-basalt-destructive">*</span>}
      </Label>
      {node}
    </div>
  );

export type SelectOption = string | { value: string; label: string };

export function SelectField({
  label,
  required,
  value,
  onChange,
  options,
  placeholder,
  allOption,
  triggerClassName,
  ariaLabel,
  disabled,
}: {
  label?: ReactNode;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  allOption?: { value?: string; label: string };
  triggerClassName?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return wrapLabel(
    label,
    required,
    <Select value={value} onValueChange={onChange} {...(disabled ? { disabled } : {})}>
      <SelectTrigger
        {...(triggerClassName ? { className: triggerClassName } : {})}
        {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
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
    </Select>,
    true,
  );
}

export interface SearchPickerItem {
  id: string;
  label: string;
  sub?: string;
  search?: string;
}

export function SearchPicker({
  label,
  required,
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
  label?: ReactNode;
  required?: boolean;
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
  const selected = items.find((i) => i.id === value);
  return wrapLabel(
    label,
    required,
    <CommandPalette open={open} onOpenChange={setOpen}>
      <CommandPaletteTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
          className="w-full justify-between font-normal"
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
    </CommandPalette>,
  );
}

export interface StatCardProps {
  title: string;
  value: string;
  icon: ElementType;
  variant: "income" | "expense" | "warning" | "primary";
  subtitle?: string;
}

const STAT_STYLES: Record<StatCardProps["variant"], [string, string]> = {
  income: ["text-income", "text-income"],
  expense: ["text-expense", "text-expense"],
  warning: ["text-basalt-warning", "text-basalt-warning"],
  primary: ["text-basalt-foreground", "text-basalt-primary"],
};

export function StatRow({ items, columns = 4 }: { items: StatCardProps[]; columns?: 2 | 3 | 4 }) {
  return (
    <StatGrid columns={columns}>
      {items.map(({ title, value, icon: Icon, variant, subtitle }) => {
        const [valCls, iconCls] = STAT_STYLES[variant];
        return (
          <BasaltStatCard
            key={title}
            title={title}
            icon={<Icon />}
            iconColor={iconCls}
            {...(subtitle ? { subtitle } : {})}
            ariaLabel={`${title} ${value}`}
            status={
              <p
                data-slot="stat-card-value"
                className={cn(
                  "truncate font-display text-basalt-3xl leading-tight font-semibold tabular-nums",
                  valCls,
                )}
              >
                {value}
              </p>
            }
          />
        );
      })}
    </StatGrid>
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
