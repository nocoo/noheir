import { Field } from "@nocoo/basalt";
import { DatePicker } from "@nocoo/basalt/components/date-picker";
import { FilterBar, FilterChip } from "@nocoo/basalt/components/filter-bar";
import { InputGroup } from "@nocoo/basalt/components/input-group";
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
    <InputGroup className={cn("min-w-0", className)}>
      <InputGroup.Addon align="start">
        <Search aria-hidden="true" />
      </InputGroup.Addon>
      <InputGroup.Input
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
      />
      {value && (
        <InputGroup.Button aria-label="清空搜索" onClick={() => onChange("")}>
          <X aria-hidden="true" />
        </InputGroup.Button>
      )}
    </InputGroup>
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
        <InputGroup className="min-w-0 flex-1 sm:w-56 sm:flex-none">
          <InputGroup.Addon align="start">
            <Search aria-hidden="true" />
          </InputGroup.Addon>
          <InputGroup.Input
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
          />
        </InputGroup>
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
