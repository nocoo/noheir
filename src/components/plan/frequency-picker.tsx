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

const FREQ_META: Record<Frequency, { label: string; unit: string }> = {
  daily: { label: "每天", unit: "天" },
  weekly: { label: "每周", unit: "周" },
  monthly: { label: "每月", unit: "月" },
  yearly: { label: "每年", unit: "年" },
};
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

const arrowToIndex = (cur: number, key: string, count: number): number | null =>
  key === "ArrowRight" || key === "ArrowDown"
    ? (cur + 1) % count
    : key === "ArrowLeft" || key === "ArrowUp"
      ? (cur - 1 + count) % count
      : key === "Home"
        ? 0
        : key === "End"
          ? count - 1
          : null;

const parseIntInRange = (raw: string, min: number, max: number): number | null => {
  if (!raw.trim()) return null;
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

const parseInterval = (raw: string) => {
  const n = Math.trunc(Number(raw));
  return raw.trim() && Number.isFinite(n) ? Math.max(n, 1) : 1;
};

export function FrequencyPicker({
  value,
  onChange,
  disabled = false,
  errors,
  idPrefix = "freq",
  className,
}: {
  value: FrequencyValue;
  onChange: (next: FrequencyValue) => void;
  disabled?: boolean;
  errors?: FrequencyPickerErrors;
  idPrefix?: string;
  className?: string;
}) {
  const [intervalText, setIntervalText] = React.useState(String(value.interval));
  React.useEffect(() => setIntervalText(String(value.interval)), [value.interval]);

  const setFrequency = (next: Frequency) => {
    if (next !== value.frequency) {
      onChange({
        frequency: next,
        interval: value.interval,
        dayOfMonth: next === "monthly" || next === "yearly" ? value.dayOfMonth : null,
        monthOfYear: next === "yearly" ? value.monthOfYear : null,
        weekday: next === "weekly" ? value.weekday : null,
      });
    }
  };

  return (
    <div className={cn("space-y-4", className)}>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-radiogroup`}>频率</Label>
        <RadioButtons
          id={`${idPrefix}-radiogroup`}
          ariaLabel="频率"
          items={FREQUENCIES.map((f) => ({
            key: f,
            label: FREQ_META[f].label,
            dataAttr: { "data-frequency": f },
          }))}
          selectedIdx={FREQUENCIES.indexOf(value.frequency)}
          disabled={disabled}
          onSelect={(idx) => {
            const f = FREQUENCIES[idx];
            if (f) setFrequency(f);
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-interval`}>每隔</Label>
        <div className="flex items-center gap-2">
          <Input
            id={`${idPrefix}-interval`}
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={intervalText}
            disabled={disabled}
            aria-invalid={errors?.interval ? true : undefined}
            onChange={(e) => {
              setIntervalText(e.target.value);
              onChange({ ...value, interval: parseInterval(e.target.value) });
            }}
            className="w-24"
          />
          <span className="text-basalt-sm text-basalt-muted-foreground">
            {FREQ_META[value.frequency].unit}
          </span>
        </div>
        {errors?.interval && (
          <p role="alert" className="text-basalt-xs text-basalt-destructive">
            {errors.interval}
          </p>
        )}
      </div>
      {value.frequency === "weekly" && (
        <div className="space-y-2">
          <Label id={`${idPrefix}-weekday-label`}>周几</Label>
          <RadioButtons
            ariaLabelledBy={`${idPrefix}-weekday-label`}
            items={WEEKDAYS.map((label, w) => ({
              key: label,
              label,
              dataAttr: { "data-weekday": w },
            }))}
            selectedIdx={value.weekday ?? -1}
            disabled={disabled}
            onSelect={(weekday) => onChange({ ...value, weekday })}
          />
          {errors?.weekday && (
            <p role="alert" className="text-basalt-xs text-basalt-destructive">
              {errors.weekday}
            </p>
          )}
        </div>
      )}
      {value.frequency === "yearly" && (
        <NumberField
          id={`${idPrefix}-month`}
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
          id={`${idPrefix}-day`}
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
  items,
  selectedIdx,
  disabled,
  onSelect,
}: {
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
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
              if (!disabled) {
                setTabIdx(idx);
                onSelect(idx);
              }
            }}
            onKeyDown={(e) => {
              const target = disabled ? null : arrowToIndex(idx, e.key, items.length);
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
        placeholder={placeholder}
        onChange={(e) => onChange(parseIntInRange(e.target.value, min, max))}
        className="w-24"
      />
      {error && (
        <p role="alert" className="text-basalt-xs text-basalt-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
