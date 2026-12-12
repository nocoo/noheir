import * as React from "react";
import { CHART_TOKENS } from "@/lib/palette";
import { formatAmountCompact } from "@/lib/recurring-expense/format";
import {
  computeOccurrences,
  formatIso,
  fromDayNumber,
  parseIso,
  toDayNumber,
} from "@/lib/recurring-expense/occurrences";
import type { RecurrenceRule } from "@/lib/recurring-expense/rule-types";
import { cn } from "@/lib/utils";

export interface PlanCalendarCategory {
  id: string;
  name: string;
  colorToken?: string;
}

export interface PlanCalendarProps {
  viewMonth: string;
  rules: RecurrenceRule[];
  categoryMap: Map<string, PlanCalendarCategory>;
  todayIso?: string;
  selectedDay?: string | null;
  onSelectDay?: (iso: string) => void;
  onOpenRule?: (ruleId: string) => void;
  className?: string;
}

const WEEKDAY_HEADERS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const FALLBACK_COLOR = "hsl(var(--basalt-muted-foreground))";
const MAX_BANNERS = 3;

const tokenColor = (token?: string) =>
  token && CHART_TOKENS.includes(token) ? `hsl(var(--${token}))` : FALLBACK_COLOR;

export interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

export function buildMonthGrid(viewMonth: string): CalendarCell[] {
  const start = parseIso(viewMonth);
  if (start.day !== 1) throw new Error(`viewMonth must be the 1st of a month: ${viewMonth}`);
  const startNum = toDayNumber(start);
  const startWeekday = new Date(Date.UTC(start.year, start.month - 1, 1)).getUTCDay();
  return Array.from({ length: 42 }, (_, i) => {
    const ymd = fromDayNumber(startNum - startWeekday + i);
    return {
      iso: formatIso(ymd),
      day: ymd.day,
      inMonth: ymd.year === start.year && ymd.month === start.month,
    };
  });
}

export function aggregateOccurrences(
  rules: RecurrenceRule[],
  fromIso: string,
  toIso: string,
): Map<string, RecurrenceRule[]> {
  const map = new Map<string, RecurrenceRule[]>();
  for (const rule of rules) {
    for (const iso of computeOccurrences(rule, fromIso, toIso)) {
      const list = map.get(iso);
      if (list) list.push(rule);
      else map.set(iso, [rule]);
    }
  }
  return map;
}

export function PlanCalendar({
  viewMonth,
  rules,
  categoryMap,
  todayIso,
  selectedDay,
  onSelectDay,
  onOpenRule,
  className,
}: PlanCalendarProps): React.ReactElement {
  const cells = React.useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);
  const fromIso = cells[0]?.iso ?? viewMonth;
  const toIso = cells[cells.length - 1]?.iso ?? viewMonth;
  const occurrenceMap = React.useMemo(
    () => aggregateOccurrences(rules, fromIso, toIso),
    [rules, fromIso, toIso],
  );
  const { year, month } = parseIso(viewMonth);
  const monthHeading = `${year} 年 ${month} 月`;

  return (
    <div className={cn("w-full select-none", className)} data-view-month={viewMonth}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{monthHeading}</h2>
      </div>

      <div
        role="row"
        className="grid grid-cols-7 border-b border-basalt-border pb-2 text-center text-xs text-basalt-muted-foreground"
      >
        {WEEKDAY_HEADERS.map((label) => (
          <div key={label} role="columnheader" aria-label={`星期${label}`}>
            {label}
          </div>
        ))}
      </div>

      <div role="grid" aria-label={monthHeading} className="grid grid-cols-7">
        {cells.map((cell) => {
          const occs = occurrenceMap.get(cell.iso) ?? [];
          const isToday = todayIso != null && cell.iso === todayIso;
          const isSelected = selectedDay != null && cell.iso === selectedDay;
          const visibleBanners = occs.slice(0, MAX_BANNERS);
          const overflow = Math.max(0, occs.length - MAX_BANNERS);

          return (
            <div
              key={cell.iso}
              role="gridcell"
              tabIndex={0}
              data-iso={cell.iso}
              data-in-month={cell.inMonth ? "true" : "false"}
              aria-label={`${cell.iso}${occs.length > 0 ? ` ${occs.length} 项` : ""}`}
              aria-current={isToday ? "date" : undefined}
              aria-selected={isSelected || undefined}
              onClick={() => onSelectDay?.(cell.iso)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelectDay?.(cell.iso);
                }
              }}
              className={cn(
                "relative flex min-h-[7rem] cursor-pointer flex-col gap-1 border-b border-r border-basalt-border p-1.5 text-left outline-none transition-colors focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-basalt-ring",
                cell.inMonth
                  ? "bg-basalt-background hover:bg-basalt-accent/30"
                  : "bg-basalt-muted/30 text-basalt-muted-foreground hover:bg-basalt-muted/50",
                isSelected && "ring-2 ring-basalt-foreground ring-inset",
              )}
            >
              <span
                className={cn(
                  "inline-flex w-fit items-center gap-1 rounded-full px-1.5 text-xs font-medium",
                  isToday && "bg-basalt-primary text-basalt-primary-foreground",
                )}
              >
                {cell.day}
              </span>

              {visibleBanners.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {visibleBanners.map((rule) => {
                    const colorToken = rule.categoryId
                      ? categoryMap.get(rule.categoryId)?.colorToken
                      : undefined;
                    const isPaletteToken =
                      typeof colorToken === "string" && CHART_TOKENS.includes(colorToken);
                    return (
                      <button
                        key={`${cell.iso}-${rule.id}`}
                        type="button"
                        data-rule-id={rule.id}
                        data-color={isPaletteToken ? colorToken : "fallback"}
                        data-testid={`banner-${cell.iso}-${rule.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenRule) onOpenRule(rule.id);
                          else onSelectDay?.(cell.iso);
                        }}
                        title={`${rule.name} · ${formatAmountCompact(rule.amountCents)}`}
                        aria-label={`${rule.name} ${formatAmountCompact(rule.amountCents)}`}
                        style={{ borderLeftColor: tokenColor(colorToken) }}
                        className={cn(
                          "flex w-full items-center justify-between gap-1 rounded-sm border-l-[3px] bg-basalt-muted/70 px-1.5 py-0.5 text-basalt-sm font-medium leading-tight text-basalt-foreground outline-none ring-offset-basalt-background transition-colors hover:bg-basalt-muted focus-visible:ring-2 focus-visible:ring-basalt-ring",
                          !cell.inMonth && "opacity-60",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate text-left">{rule.name}</span>
                        <span className="shrink-0 tabular-nums text-basalt-foreground">
                          {formatAmountCompact(rule.amountCents)}
                        </span>
                      </button>
                    );
                  })}
                  {overflow > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDay?.(cell.iso);
                      }}
                      data-testid={`overflow-${cell.iso}`}
                      className="rounded-sm px-1.5 py-0.5 text-left text-basalt-sm font-medium text-basalt-muted-foreground outline-none hover:bg-basalt-accent focus-visible:ring-2 focus-visible:ring-basalt-ring"
                      aria-label={`查看 ${cell.iso} 全部 ${occs.length} 项周期支出`}
                    >
                      +{overflow}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
