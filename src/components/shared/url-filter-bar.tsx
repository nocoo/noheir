import { Button, Field } from "@nocoo/basalt";
import { DatePicker } from "@nocoo/basalt/components/date-picker";
import { FilterBar, FilterChip } from "@nocoo/basalt/components/filter-bar";
import { Input } from "@nocoo/basalt/components/input";
import { Search, X } from "@nocoo/basalt/icons";
import { type ReactNode, useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export { FilterChip };

export function CompactSearchInput({
  value,
  onChange,
  placeholder = "搜索...",
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-basalt-icon -translate-y-1/2 text-basalt-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            onChange("");
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className={cn("w-full pl-9", value && "pr-8")}
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="清空搜索"
          onClick={() => onChange("")}
          className="absolute top-1/2 right-1 size-6 -translate-y-1/2 text-basalt-muted-foreground hover:text-basalt-foreground"
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

export function UrlFilterBar({
  label,
  search,
  onSearchChange,
  searchPlaceholder = "搜索...",
  enableSlashShortcut = false,
  chips,
  active,
  onClear,
  clearLabel = "重置筛选",
  children,
  className,
}: {
  label: string;
  search?: string;
  onSearchChange?: (v: string) => void;
  searchPlaceholder?: string;
  enableSlashShortcut?: boolean;
  chips?: ReactNode;
  active?: boolean;
  onClear?: () => void;
  clearLabel?: string;
  children?: ReactNode;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!enableSlashShortcut || !onSearchChange) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        (e.target as HTMLElement | null)?.isContentEditable
      )
        return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enableSlashShortcut, onSearchChange]);

  return (
    <FilterBar
      label={label}
      {...(chips ? { chips } : {})}
      {...(active !== undefined ? { active } : {})}
      {...(onClear ? { onClear } : {})}
      clearLabel={clearLabel}
      {...(className ? { className } : {})}
    >
      {onSearchChange !== undefined && (
        <div className="relative min-w-0 flex-1 sm:w-[220px] sm:flex-none">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-basalt-icon -translate-y-1/2 text-basalt-muted-foreground" />
          <Input
            ref={inputRef}
            value={search ?? ""}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && search) {
                e.preventDefault();
                onSearchChange("");
              }
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full pl-9"
          />
        </div>
      )}
      {children}
    </FilterBar>
  );
}

export function FinanceDateField({
  label,
  id,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  hint,
  error,
  placeholder = "选择日期",
  className,
}: {
  label: string;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  error?: string | null;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Field
      label={label}
      {...(id ? { htmlFor: id } : {})}
      {...(hint ? { hint } : {})}
      {...(error !== undefined ? { error } : {})}
      {...(required ? { required } : {})}
      {...(className ? { className } : {})}
    >
      <DatePicker
        {...(id ? { id } : {})}
        value={value}
        onChange={onChange}
        locale="zh-CN"
        timeZone="Asia/Shanghai"
        weekStartsOn={1}
        labels={{
          calendar: label,
          previousMonth: "上个月",
          nextMonth: "下个月",
          placeholder,
        }}
        {...(min ? { min } : {})}
        {...(max ? { max } : {})}
        {...(required ? { required } : {})}
        {...(disabled ? { disabled } : {})}
      />
    </Field>
  );
}
