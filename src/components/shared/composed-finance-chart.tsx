import { Button } from "@nocoo/basalt";
import {
  chartAxis,
  ChartFrame,
  ChartTooltip,
  ChartTooltipDivider,
  ChartTooltipRow,
  ChartTooltipSummary,
} from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { alignDualAxisDomains, computeAxisDomain } from "@/lib/chart-axes";
import { formatCompactMoney, formatMoney } from "@/lib/chart-config";
import { cn } from "@/lib/utils";

export type ChartHeightTier = "primary" | "secondary" | "mini";

const HEIGHT_CLASS: Record<ChartHeightTier, string> = {
  primary: "h-basalt-96 w-full",
  secondary: "h-basalt-64 w-full",
  mini: "h-basalt-36 w-full",
};

export interface ComposedSeries<T extends Record<string, unknown> = Record<string, unknown>> {
  key: string;
  label: string;
  kind: "bar" | "line" | "area";
  color: string;
  axis?: "left" | "right";
  stackId?: string;
  opacity?: number;
  dashed?: boolean;
  strokeWidth?: number;
  barSize?: number;
  format?: "money" | "percent" | "number";
  cellColor?: (row: T) => string;
  defaultHidden?: boolean;
}

export interface ComposedReference {
  axis?: "left" | "right";
  y: number;
  label?: string;
  color: string;
  dashed?: boolean;
  position?: "insideTopRight" | "insideBottomRight" | "insideTopLeft" | "top" | "right";
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

const formatSeriesVal = (
  value: number,
  format: "money" | "percent" | "number",
  currency: string,
) => {
  if (format === "percent") return `${value.toFixed(1)}%`;
  if (format === "number") return value.toLocaleString("zh-CN");
  return formatMoney(value, currency);
};

export function ComposedFinanceChart<T extends Record<string, unknown>>({
  ariaLabel,
  summary,
  data,
  xKey,
  series,
  references = [],
  shadedRange,
  currency = "CNY",
  leftFormat = "money",
  rightFormat = "percent",
  height = "primary",
  xAngle,
  tooltipFooter,
  emptyTitle = "暂无图表数据",
  emptyDescription,
  onPointClick,
}: {
  ariaLabel: string;
  summary?: ReactNode;
  data: T[];
  xKey: string;
  series: ComposedSeries<T>[];
  references?: ComposedReference[];
  shadedRange?: { start: string; end: string; label?: string } | null;
  currency?: string;
  leftFormat?: "money" | "percent" | "number";
  rightFormat?: "money" | "percent" | "number";
  height?: ChartHeightTier;
  xAngle?: number;
  tooltipFooter?: (row: T) => ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  onPointClick?: (row: T, index: number) => void;
}) {
  const gradPrefix = useId().replace(/:/g, "");
  const reducedMotion = useReducedMotion();
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set(series.filter((s) => s.defaultHidden).map((s) => s.key)),
  );

  const visibleSeries = useMemo(() => series.filter((s) => !hidden.has(s.key)), [series, hidden]);
  const hasRight =
    visibleSeries.some((s) => s.axis === "right") || references.some((r) => r.axis === "right");

  const { leftDomain, rightDomain } = useMemo(() => {
    const collectAxis = (axis: "left" | "right") => {
      const vals: Array<number | null> = [];
      const stackSums = new Map<string, number[]>();
      for (const s of visibleSeries) {
        if ((s.axis ?? "left") !== axis) continue;
        if (s.kind === "bar" && s.stackId) {
          const acc = stackSums.get(s.stackId) ?? Array.from({ length: data.length }, () => 0);
          data.forEach((row, i) => {
            const v = row[s.key];
            if (typeof v === "number" && Number.isFinite(v)) acc[i] = (acc[i] ?? 0) + v;
          });
          stackSums.set(s.stackId, acc);
        } else {
          for (const row of data) {
            const v = row[s.key];
            if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
          }
        }
      }
      for (const acc of stackSums.values()) vals.push(...acc);
      for (const ref of references) if ((ref.axis ?? "left") === axis) vals.push(ref.y);
      return vals;
    };

    const leftVals = collectAxis("left");
    if (!hasRight) {
      return {
        leftDomain: computeAxisDomain(leftVals, { includeZero: true }),
        rightDomain: undefined,
      };
    }
    const rightVals = collectAxis("right");
    const aligned = alignDualAxisDomains(leftVals, rightVals, {
      leftIncludeZero: true,
      rightIncludeZero: true,
    });
    return { leftDomain: aligned.left, rightDomain: aligned.right };
  }, [data, visibleSeries, references, hasRight]);

  const seriesByKey = useMemo(() => new Map(series.map((s) => [s.key, s])), [series]);

  const formatTick = (fmt: "money" | "percent" | "number") => (v: number) =>
    fmt === "percent"
      ? `${Math.round(v)}%`
      : fmt === "money"
        ? formatCompactMoney(v, currency)
        : String(Math.round(v));

  const toggleSeries = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (series.length - next.size > 1) next.add(key);
      return next;
    });

  if (data.length === 0) {
    return (
      <div className={cn("flex items-center justify-center", HEIGHT_CLASS[height])}>
        <Empty
          title={emptyTitle}
          {...(emptyDescription ? { description: emptyDescription } : {})}
        />
      </div>
    );
  }

  const legend = (
    <fieldset className="m-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-0 p-0 pt-2">
      <legend className="sr-only">图例筛选</legend>
      {series.map((s) => {
        const isHidden = hidden.has(s.key);
        return (
          <Button
            key={s.key}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={!isHidden}
            onClick={() => toggleSeries(s.key)}
            className={cn(
              "h-6 gap-1.5 px-2 text-basalt-sm font-normal",
              isHidden ? "opacity-40 line-through" : "text-basalt-foreground",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "inline-block shrink-0",
                s.kind === "bar" ? "size-2.5 rounded-[2px]" : "h-[2px] w-3.5 rounded-full",
              )}
              style={{
                backgroundColor: s.color,
                opacity: s.opacity ?? 1,
              }}
            />
            <span>{s.label}</span>
          </Button>
        );
      })}
    </fieldset>
  );

  return (
    <div>
      <ChartFrame
        ariaLabel={ariaLabel}
        size={HEIGHT_CLASS[height]}
        {...(summary ? { summary } : {})}
        legend={series.length > 1 ? legend : undefined}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{
              top: 16,
              right: hasRight ? 12 : 20,
              left: 4,
              bottom: xAngle ? 36 : 4,
            }}
            {...(onPointClick
              ? {
                  onClick: (state: { activeTooltipIndex?: number | string | null | undefined }) => {
                    const idx = Number(state?.activeTooltipIndex);
                    const row = Number.isInteger(idx) ? data[idx] : undefined;
                    if (row) onPointClick(row, idx);
                  },
                }
              : {})}
          >
            <defs>
              {visibleSeries
                .filter((s) => s.kind === "area")
                .map((s) => (
                  <linearGradient
                    key={s.key}
                    id={`${gradPrefix}-${s.key}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={s.color} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={s.color} stopOpacity={0.02} />
                  </linearGradient>
                ))}
            </defs>
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              className="stroke-basalt-border/50"
            />
            {shadedRange && (
              <ReferenceArea
                yAxisId="left"
                x1={shadedRange.start}
                x2={shadedRange.end}
                fill="hsl(var(--basalt-muted))"
                fillOpacity={0.45}
                ifOverflow="extendDomain"
                {...(shadedRange.label
                  ? {
                      label: {
                        value: shadedRange.label,
                        position: "insideTop",
                        fontSize: 11,
                        fill: chartAxis,
                      },
                    }
                  : {})}
              />
            )}
            <XAxis
              dataKey={xKey}
              tick={{ fontSize: 12, fill: chartAxis }}
              axisLine={{ stroke: "hsl(var(--basalt-border))" }}
              tickLine={false}
              {...(xAngle ? { angle: xAngle, textAnchor: "end", height: 60 } : {})}
            />
            <YAxis
              yAxisId="left"
              width={64}
              domain={leftDomain}
              tick={{ fontSize: 12, fill: chartAxis }}
              axisLine={false}
              tickLine={false}
              tickFormatter={formatTick(leftFormat)}
            />
            {hasRight && rightDomain && (
              <YAxis
                yAxisId="right"
                orientation="right"
                width={48}
                domain={rightDomain}
                tick={{ fontSize: 12, fill: chartAxis }}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatTick(rightFormat)}
              />
            )}
            <Tooltip
              cursor={{ fill: "hsl(var(--basalt-muted) / 0.35)" }}
              content={({ active, payload, label }) => {
                const items = active ? (payload ?? []).filter((e) => e.value != null) : [];
                if (!items.length) return null;
                const row = items[0]?.payload as T | undefined;
                return (
                  <ChartTooltip style={{ maxWidth: "18rem" }}>
                    <p className="mb-1.5 text-basalt-sm font-semibold text-basalt-popover-foreground">
                      {String(label ?? "")}
                    </p>
                    <div className="space-y-1">
                      {items.map((entry) => {
                        const key = String(entry.dataKey ?? "");
                        const meta = seriesByKey.get(key);
                        const fmt =
                          meta?.format ??
                          ((meta?.axis ?? "left") === "right" ? rightFormat : leftFormat);
                        const num = Number(entry.value ?? 0);
                        return (
                          <ChartTooltipRow
                            key={key}
                            label={meta?.label ?? String(entry.name ?? key)}
                            color={meta?.color ?? String(entry.color ?? "")}
                            value={formatSeriesVal(num, fmt, currency)}
                          />
                        );
                      })}
                    </div>
                    {references.length > 0 && (
                      <>
                        <ChartTooltipDivider />
                        <div className="space-y-0.5">
                          {references
                            .filter((r) => r.label)
                            .map((r) => (
                              <ChartTooltipSummary
                                key={r.label}
                                label={r.label}
                                value={formatSeriesVal(
                                  r.y,
                                  (r.axis ?? "left") === "right" ? rightFormat : leftFormat,
                                  currency,
                                )}
                              />
                            ))}
                        </div>
                      </>
                    )}
                    {row && tooltipFooter && (
                      <>
                        <ChartTooltipDivider />
                        <div className="text-basalt-xs text-basalt-muted-foreground">
                          {tooltipFooter(row)}
                        </div>
                      </>
                    )}
                  </ChartTooltip>
                );
              }}
            />
            {references.map((ref, idx) => (
              <ReferenceLine
                key={`${ref.axis ?? "left"}-${ref.label ?? idx}`}
                yAxisId={ref.axis ?? "left"}
                y={ref.y}
                stroke={ref.color}
                strokeDasharray={ref.dashed === false ? undefined : "4 4"}
                strokeWidth={1.5}
                {...(ref.label
                  ? {
                      label: {
                        value: ref.label,
                        fill: ref.color,
                        fontSize: 11,
                        position: ref.position ?? "insideTopRight",
                      },
                    }
                  : {})}
              />
            ))}
            {visibleSeries.map((s) => {
              const axis = s.axis ?? "left";
              if (s.kind === "bar") {
                return (
                  <Bar
                    key={s.key}
                    yAxisId={axis}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    fillOpacity={s.opacity ?? 0.9}
                    radius={s.stackId ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    {...(s.stackId ? { stackId: s.stackId } : {})}
                    {...(s.barSize ? { barSize: s.barSize } : {})}
                    isAnimationActive={!reducedMotion}
                    animationDuration={280}
                  >
                    {s.cellColor &&
                      data.map((row, i) => (
                        <Cell
                          key={`${s.key}-${String(row[xKey] ?? i)}`}
                          fill={s.cellColor?.(row) ?? s.color}
                        />
                      ))}
                  </Bar>
                );
              }
              if (s.kind === "area") {
                return (
                  <Area
                    key={s.key}
                    yAxisId={axis}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={s.strokeWidth ?? 2}
                    strokeOpacity={s.opacity ?? 1}
                    {...(s.dashed ? { strokeDasharray: "5 4" } : {})}
                    fill={`url(#${gradPrefix}-${s.key})`}
                    {...(s.stackId ? { stackId: s.stackId } : {})}
                    connectNulls={false}
                    isAnimationActive={!reducedMotion}
                    animationDuration={280}
                  />
                );
              }
              return (
                <Line
                  key={s.key}
                  yAxisId={axis}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={s.strokeWidth ?? 2.25}
                  strokeOpacity={s.opacity ?? 1}
                  {...(s.dashed ? { strokeDasharray: "5 4" } : {})}
                  dot={{ fill: s.color, r: 3, strokeWidth: 0 }}
                  activeDot={{ r: 5, stroke: s.color, strokeWidth: 2 }}
                  connectNulls={false}
                  isAnimationActive={!reducedMotion}
                  animationDuration={280}
                />
              );
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </ChartFrame>
      {onPointClick && (
        <fieldset className="sr-only focus-within:not-sr-only focus-within:m-0 focus-within:mt-2 focus-within:flex focus-within:flex-wrap focus-within:gap-1.5 focus-within:rounded-basalt-md focus-within:border focus-within:border-basalt-border focus-within:bg-basalt-secondary/60 focus-within:p-2">
          <legend className="sr-only">{ariaLabel} 数据点键盘操作</legend>
          {data.map((row, idx) => {
            const label = String(row[xKey] ?? idx + 1);
            return (
              <Button
                key={label}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onPointClick(row, idx)}
                className="h-7 px-2 text-basalt-xs tabular-nums"
              >
                {label}
              </Button>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}
