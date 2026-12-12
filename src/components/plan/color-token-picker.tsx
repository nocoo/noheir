import { Check } from "@nocoo/basalt/icons";
import * as React from "react";
import { CHART_TOKENS } from "@/lib/palette";
import { cn } from "@/lib/utils";

const TOKEN_NAMES: Readonly<Record<string, string>> = {
  "chart-1": "Sky",
  "chart-2": "Teal",
  "chart-3": "Jade",
  "chart-4": "Green",
  "chart-5": "Lime",
  "chart-6": "Amber",
  "chart-7": "Orange",
  "chart-8": "Vermilion",
  "chart-9": "Red",
  "chart-10": "Rose",
  "chart-11": "Magenta",
  "chart-12": "Orchid",
  "chart-13": "Purple",
  "chart-14": "Indigo",
  "chart-15": "Cobalt",
  "chart-16": "Steel",
  "chart-17": "Cadet",
  "chart-18": "Seafoam",
  "chart-19": "Olive",
  "chart-20": "Gold",
  "chart-21": "Tangerine",
  "chart-22": "Crimson",
  "chart-23": "Gray",
  "chart-24": "Blue",
};

export interface ColorTokenPickerProps {
  value: string | null;
  onChange: (token: string) => void;
  disabled?: boolean;
  label?: string;
  tokens?: readonly string[];
  className?: string;
  id?: string;
}

const ALLOWED = new Set<string>(CHART_TOKENS);
const COLUMNS = 6;

function nextIndex(current: number, key: string, count: number): number | null {
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "ArrowDown": {
      const target = current + COLUMNS;
      return target < count ? target : current % COLUMNS;
    }
    case "ArrowUp": {
      const target = current - COLUMNS;
      if (target >= 0) return target;
      const lastRowStart = Math.floor((count - 1) / COLUMNS) * COLUMNS;
      return Math.min(lastRowStart + (current % COLUMNS), count - 1);
    }
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function ColorTokenPicker({
  value,
  onChange,
  disabled = false,
  label = "选择颜色",
  tokens = CHART_TOKENS,
  className,
  id,
}: ColorTokenPickerProps): React.ReactElement {
  const items = React.useMemo(() => tokens.filter((t) => ALLOWED.has(t)), [tokens]);
  const selectedIndex = value ? items.indexOf(value) : -1;
  const [tabIndex, setTabIndex] = React.useState<number>(Math.max(selectedIndex, 0));

  React.useEffect(() => {
    if (selectedIndex >= 0) setTabIndex(selectedIndex);
  }, [selectedIndex]);

  const buttonRef = React.useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (disabled) return;
    const next = nextIndex(idx, event.key, items.length);
    if (next === null) return;
    event.preventDefault();
    setTabIndex(next);
    buttonRef.current[next]?.focus();
    const target = items[next];
    if (target) onChange(target);
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      id={id}
      className={cn(
        "grid grid-cols-6 gap-2",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      {items.map((token, idx) => {
        const selected = token === value;
        const name = TOKEN_NAMES[token] ?? token;
        return (
          // biome-ignore lint/a11y/useSemanticElements: styled swatch, not a native input radio
          <button
            key={token}
            ref={(el) => {
              buttonRef.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={name}
            data-token={token}
            tabIndex={disabled ? -1 : idx === tabIndex ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              setTabIndex(idx);
              onChange(token);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            style={{ backgroundColor: `hsl(var(--${token}))` }}
            className={cn(
              "size-8 rounded-md outline-none transition-transform",
              "focus-visible:ring-basalt-ring focus-visible:ring-offset-basalt-background focus-visible:ring-2 focus-visible:ring-offset-2",
              "hover:scale-110",
              selected &&
                "ring-basalt-foreground ring-offset-basalt-background ring-2 ring-offset-2",
            )}
          >
            {selected ? (
              <Check
                aria-hidden="true"
                className="mx-auto size-4 text-white drop-shadow-[0_0_2px_rgba(0,0,0,0.6)]"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
