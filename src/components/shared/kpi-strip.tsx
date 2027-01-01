import { Badge } from "@nocoo/basalt/components/badge";
import { StatCard, StatGrid } from "@nocoo/basalt/components/stat-card";
import type { ElementType, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type KpiVariant = "income" | "expense" | "warning" | "primary" | "neutral";

export interface KpiDelta {
  value: string;
  tone: "positive" | "negative" | "neutral";
}

export interface KpiItem {
  title: string;
  value: string;
  icon?: ElementType;
  variant?: KpiVariant;
  subtitle?: string;
  delta?: KpiDelta;
  sparkline?: number[];
  footer?: ReactNode;
  loading?: boolean;
}

const KPI_VALUE_CLASSES: Record<KpiVariant, string> = {
  income: "text-income",
  expense: "text-expense",
  warning: "text-basalt-warning",
  primary: "text-basalt-foreground",
  neutral: "text-basalt-foreground",
};

const KPI_ICON_CLASSES: Record<KpiVariant, string> = {
  income: "text-income",
  expense: "text-expense",
  warning: "text-basalt-warning",
  primary: "text-basalt-primary",
  neutral: "text-basalt-muted-foreground",
};

function MiniSparkline({ points, variant }: { points: number[]; variant: KpiVariant }) {
  const valid = points.filter((n) => Number.isFinite(n));
  if (valid.length < 2) return null;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = max - min || 1;
  const width = 56;
  const height = 18;
  const coords = valid
    .map((v, i) => {
      const x = (i / (valid.length - 1)) * width;
      const y = height - 2 - ((v - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const strokeClass =
    variant === "income"
      ? "stroke-income"
      : variant === "expense"
        ? "stroke-expense"
        : variant === "warning"
          ? "stroke-basalt-warning"
          : "stroke-basalt-primary";
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={strokeClass}
        points={coords}
      />
    </svg>
  );
}

export function KpiStrip({
  items,
  columns = 4,
  className,
}: {
  items: KpiItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  return (
    <StatGrid columns={columns} {...(className ? { className } : {})}>
      {items.map((item) => {
        const variant = item.variant ?? "primary";
        const Icon = item.icon;
        const deltaTone =
          item.delta?.tone === "positive"
            ? "success"
            : item.delta?.tone === "negative"
              ? "danger"
              : "neutral";
        const trendContent =
          item.delta || (item.sparkline && item.sparkline.length >= 2) ? (
            <div className="flex flex-wrap items-center gap-2">
              {item.delta && (
                <Badge
                  tone={deltaTone}
                  variant="soft"
                  className="shrink-0 whitespace-nowrap tabular-nums"
                >
                  {item.delta.value}
                </Badge>
              )}
              {item.sparkline && <MiniSparkline points={item.sparkline} variant={variant} />}
            </div>
          ) : undefined;

        const hasSemanticValueColor =
          variant === "income" || variant === "expense" || variant === "warning";

        return (
          <StatCard
            key={item.title}
            title={item.title}
            {...(Icon ? { icon: <Icon />, iconColor: KPI_ICON_CLASSES[variant] } : {})}
            {...(item.subtitle ? { subtitle: item.subtitle } : {})}
            {...(item.loading ? { loading: true } : {})}
            {...(trendContent ? { trendContent } : {})}
            ariaLabel={`${item.title} ${item.value}`}
            {...(hasSemanticValueColor
              ? {
                  status: (
                    <p
                      data-slot="stat-card-value"
                      className={cn(
                        "font-basalt-display text-basalt-3xl leading-basalt-tight font-semibold tabular-nums",
                        KPI_VALUE_CLASSES[variant],
                      )}
                    >
                      {item.value}
                    </p>
                  ),
                }
              : { value: item.value })}
          >
            {item.footer}
          </StatCard>
        );
      })}
    </StatGrid>
  );
}
