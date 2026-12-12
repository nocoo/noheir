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
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Input } from "@nocoo/basalt/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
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
  type ReactNode,
  useState,
  useTransition,
} from "react";
import { CHART_TOKENS } from "@/lib/palette";
import { cn } from "@/lib/utils";

export { Field };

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
      } else {
        toast.danger(res.error ?? "操作失败");
      }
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
          if (typeof c === "object" && !Array.isArray(c) && "col" in c && sort && onToggle)
            return (
              <SortHead
                key={c.col}
                col={c.col}
                label={c.label}
                sort={sort}
                onToggle={onToggle}
                {...(c.className ? { className: c.className } : {})}
                {...(c.alignEnd ? { alignEnd: true } : {})}
              />
            );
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

export function SortHead<T extends string>({
  col,
  label,
  sort,
  onToggle,
  className,
  alignEnd,
}: {
  col: T;
  label: string;
  sort: { col: T; dir: "asc" | "desc" };
  onToggle: (col: T) => void;
  className?: string;
  alignEnd?: boolean;
}) {
  const active = sort.col === col;
  return (
    <TableHead
      {...(className ? { className } : {})}
      aria-sort={!active ? "none" : sort.dir === "asc" ? "ascending" : "descending"}
    >
      <TableSortableHeader
        {...(active ? { sorted: sort.dir } : {})}
        {...(alignEnd ? { textAlign: "end" as const } : {})}
        onClick={() => onToggle(col)}
      >
        {label}
      </TableSortableHeader>
    </TableHead>
  );
}

export const chartTokenColor = (token?: string) =>
  token && CHART_TOKENS.includes(token)
    ? `hsl(var(--${token}))`
    : "hsl(var(--basalt-muted-foreground))";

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
          <h3 className="flex items-center gap-2 text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            {Icon && <Icon className={cn("size-4 text-basalt-primary", iconClassName)} />}
            {title}
          </h3>
          {description && (
            <p className="text-basalt-xs text-basalt-muted-foreground">{description}</p>
          )}
        </div>
        {actions}
      </LayerCard.Header>
      <LayerCard.Body className={cn("min-h-0 flex-1", bodyClassName)}>{children}</LayerCard.Body>
    </LayerCard>
  );
}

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
  const select = (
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
          const v = typeof opt === "string" ? opt : opt.value;
          const l = typeof opt === "string" ? opt : opt.label;
          return (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
  if (!label) return select;
  return (
    <div className="space-y-1.5">
      <Label className="text-basalt-xs text-basalt-muted-foreground">
        {label} {required && <span className="text-basalt-destructive">*</span>}
      </Label>
      {select}
    </div>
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
  const picker = (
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
    </CommandPalette>
  );
  if (!label) return picker;
  return (
    <div className="space-y-1.5">
      <Label className="text-basalt-xs">
        {label} {required && <span className="text-basalt-destructive">*</span>}
      </Label>
      {picker}
    </div>
  );
}
