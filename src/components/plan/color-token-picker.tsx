import { Check } from "@nocoo/basalt/icons";
import * as React from "react";
import { CHART_TOKENS } from "@/lib/palette";
import { cn } from "@/lib/utils";

const ALLOWED = new Set<string>(CHART_TOKENS);
const COLS = 6;

function nextIndex(cur: number, key: string, count: number): number | null {
  if (key === "ArrowRight") return (cur + 1) % count;
  if (key === "ArrowLeft") return (cur - 1 + count) % count;
  if (key === "ArrowDown") return cur + COLS < count ? cur + COLS : cur % COLS;
  if (key === "ArrowUp")
    return cur >= COLS
      ? cur - COLS
      : Math.min(Math.floor((count - 1) / COLS) * COLS + (cur % COLS), count - 1);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function ColorTokenPicker({
  value,
  onChange,
  disabled = false,
  label = "选择颜色",
  tokens = CHART_TOKENS,
  className,
  id,
}: {
  value: string | null;
  onChange: (token: string) => void;
  disabled?: boolean;
  label?: string;
  tokens?: readonly string[];
  className?: string;
  id?: string;
}) {
  const items = React.useMemo(() => tokens.filter((t) => ALLOWED.has(t)), [tokens]);
  const selectedIdx = value ? items.indexOf(value) : -1;
  const [tabIdx, setTabIdx] = React.useState(Math.max(selectedIdx, 0));
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  React.useEffect(() => {
    if (selectedIdx >= 0) setTabIdx(selectedIdx);
  }, [selectedIdx]);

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
        return (
          // biome-ignore lint/a11y/useSemanticElements: styled swatch, not a native input radio
          <button
            key={token}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={token}
            data-token={token}
            tabIndex={disabled ? -1 : idx === tabIdx ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              if (!disabled) {
                setTabIdx(idx);
                onChange(token);
              }
            }}
            onKeyDown={(e) => {
              const next = disabled ? null : nextIndex(idx, e.key, items.length);
              if (next === null) return;
              e.preventDefault();
              setTabIdx(next);
              refs.current[next]?.focus();
              const target = items[next];
              if (target) onChange(target);
            }}
            style={{ backgroundColor: `hsl(var(--${token}))` }}
            className={cn(
              "size-8 rounded-basalt-md outline-none transition-transform hover:scale-110",
              "focus-visible:ring-2 focus-visible:ring-basalt-ring focus-visible:ring-offset-2 focus-visible:ring-offset-basalt-background",
              selected &&
                "ring-2 ring-basalt-foreground ring-offset-2 ring-offset-basalt-background",
            )}
          >
            {selected && <Check aria-hidden="true" className="mx-auto size-4 text-white" />}
          </button>
        );
      })}
    </div>
  );
}
