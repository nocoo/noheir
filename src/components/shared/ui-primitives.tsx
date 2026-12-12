import { Label, LayerCard } from "@nocoo/basalt";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  headerClassName,
  bodyClassName,
}: {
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
      <Label className="text-basalt-xs text-basalt-muted-foreground">{label}</Label>
      {select}
    </div>
  );
}
