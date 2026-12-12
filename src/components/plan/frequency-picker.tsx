import { Button } from "@nocoo/basalt/components/button";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import * as React from "react";
import { cn } from "@/lib/utils";

export const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export interface FrequencyValue {
  frequency: Frequency;
  interval: number;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  weekday: number | null;
}

export interface FrequencyPickerErrors {
  interval?: string;
  dayOfMonth?: string;
  monthOfYear?: string;
  weekday?: string;
}

export interface FrequencyPickerProps {
  value: FrequencyValue;
  onChange: (next: FrequencyValue) => void;
  disabled?: boolean;
  errors?: FrequencyPickerErrors;
  idPrefix?: string;
  className?: string;
}

const FREQ_LABEL: Record<Frequency, string> = {
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
  yearly: "每年",
};
const FREQ_UNIT: Record<Frequency, string> = {
  daily: "天",
  weekly: "周",
  monthly: "月",
  yearly: "年",
};
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function applyFrequencyChange(prev: FrequencyValue, next: Frequency): FrequencyValue {
  if (prev.frequency === next) return prev;
  return {
    frequency: next,
    interval: prev.interval,
    dayOfMonth: next === "monthly" || next === "yearly" ? prev.dayOfMonth : null,
    monthOfYear: next === "yearly" ? prev.monthOfYear : null,
    weekday: next === "weekly" ? prev.weekday : null,
  };
}

function arrowToIndex(current: number, key: string, count: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

function parseIntInRange(raw: string, min: number, max: number): number | null {
  if (!raw.trim()) return null;
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

function parseIntervalOrOne(raw: string): number {
  const n = Math.trunc(Number(raw));
  return raw.trim() && Number.isFinite(n) ? Math.max(n, 1) : 1;
}

export function FrequencyPicker({
  value,
  onChange,
  disabled = false,
  errors,
  idPrefix = "freq",
  className,
}: FrequencyPickerProps): React.ReactElement {
  const [intervalText, setIntervalText] = React.useState(value.interval.toString());
  React.useEffect(() => setIntervalText(value.interval.toString()), [value.interval]);

  const intervalId = `${idPrefix}-interval`;
  const dayId = `${idPrefix}-day`;
  const monthId = `${idPrefix}-month`;
  const weekdayGroupId = `${idPrefix}-weekday-group`;

  return (
    <div className={cn("space-y-4", className)}>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-radiogroup`}>频率</Label>
        <RadioButtons
          id={`${idPrefix}-radiogroup`}
          ariaLabel="频率"
          items={FREQUENCIES.map((f) => ({
            key: f,
            label: FREQ_LABEL[f],
            dataAttr: { "data-frequency": f },
          }))}
          selectedIdx={FREQUENCIES.indexOf(value.frequency)}
          disabled={disabled}
          onSelect={(idx) => {
            const f = FREQUENCIES[idx];
            if (f) onChange(applyFrequencyChange(value, f));
          }}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor={intervalId}>每隔</Label>
        <div className="flex items-center gap-2">
          <Input
            id={intervalId}
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={intervalText}
            disabled={disabled}
            aria-invalid={errors?.interval ? true : undefined}
            aria-describedby={errors?.interval ? `${intervalId}-error` : undefined}
            onChange={(e) => {
              setIntervalText(e.target.value);
              onChange({ ...value, interval: parseIntervalOrOne(e.target.value) });
            }}
            className="w-24"
          />
          <span className="text-basalt-sm text-basalt-muted-foreground">
            {FREQ_UNIT[value.frequency]}
          </span>
        </div>
        {errors?.interval && (
          <p
            id={`${intervalId}-error`}
            role="alert"
            className="text-basalt-sm text-basalt-destructive"
          >
            {errors.interval}
          </p>
        )}
      </div>

      {value.frequency === "weekly" && (
        <div className="space-y-2">
          <Label id={`${weekdayGroupId}-label`}>周几</Label>
          <RadioButtons
            ariaLabelledBy={`${weekdayGroupId}-label`}
            ariaInvalid={Boolean(errors?.weekday)}
            ariaDescribedBy={errors?.weekday ? `${weekdayGroupId}-error` : undefined}
            items={WEEKDAYS.map((label, w) => ({
              key: label,
              label,
              dataAttr: { "data-weekday": w },
            }))}
            selectedIdx={value.weekday ?? -1}
            disabled={disabled}
            onSelect={(w) => onChange({ ...value, weekday: w })}
          />
          {errors?.weekday && (
            <p
              id={`${weekdayGroupId}-error`}
              role="alert"
              className="text-basalt-sm text-basalt-destructive"
            >
              {errors.weekday}
            </p>
          )}
        </div>
      )}

      {value.frequency === "yearly" && (
        <NumberField
          id={monthId}
          label="月份"
          min={1}
          max={12}
          placeholder="1-12"
          value={value.monthOfYear}
          disabled={disabled}
          error={errors?.monthOfYear}
          onChange={(monthOfYear) => onChange({ ...value, monthOfYear })}
        />
      )}

      {(value.frequency === "monthly" || value.frequency === "yearly") && (
        <NumberField
          id={dayId}
          label="日"
          min={1}
          max={31}
          placeholder="1-31"
          value={value.dayOfMonth}
          disabled={disabled}
          error={errors?.dayOfMonth}
          onChange={(dayOfMonth) => onChange({ ...value, dayOfMonth })}
        />
      )}
    </div>
  );
}

function RadioButtons({
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaInvalid,
  ariaDescribedBy,
  items,
  selectedIdx,
  disabled,
  onSelect,
}: {
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string | undefined;
  items: { key: string; label: string; dataAttr: Record<string, string | number> }[];
  selectedIdx: number;
  disabled: boolean;
  onSelect: (idx: number) => void;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const [tabIdx, setTabIdx] = React.useState(Math.max(selectedIdx, 0));
  React.useEffect(() => {
    if (selectedIdx >= 0) setTabIdx(selectedIdx);
  }, [selectedIdx]);

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-disabled={disabled || undefined}
      aria-invalid={ariaInvalid || undefined}
      aria-describedby={ariaDescribedBy}
      className="flex flex-wrap gap-2"
    >
      {items.map((item, idx) => {
        const selected = idx === selectedIdx;
        return (
          <Button
            key={item.key}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            variant={selected ? "secondary" : "outline"}
            role="radio"
            aria-checked={selected}
            data-state={selected ? "checked" : "unchecked"}
            aria-label={item.label}
            tabIndex={disabled ? -1 : idx === tabIdx ? 0 : -1}
            disabled={disabled}
            {...item.dataAttr}
            onClick={() => {
              if (disabled) return;
              setTabIdx(idx);
              onSelect(idx);
            }}
            onKeyDown={(e) => {
              if (disabled) return;
              const target = arrowToIndex(idx, e.key, items.length);
              if (target === null) return;
              e.preventDefault();
              setTabIdx(target);
              refs.current[target]?.focus();
              onSelect(target);
            }}
          >
            {item.label}
          </Button>
        );
      })}
    </div>
  );
}

function NumberField({
  id,
  label,
  min,
  max,
  placeholder,
  value,
  disabled,
  error,
  onChange,
}: {
  id: string;
  label: string;
  min: number;
  max: number;
  placeholder: string;
  value: number | null;
  disabled: boolean;
  error?: string | undefined;
  onChange: (n: number | null) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={1}
        inputMode="numeric"
        value={value?.toString() ?? ""}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        onChange={(e) => onChange(parseIntInRange(e.target.value, min, max))}
        className="w-24"
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-basalt-sm text-basalt-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
