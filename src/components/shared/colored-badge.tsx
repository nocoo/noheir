import { Badge } from "@nocoo/basalt/components/badge";
import {
  getCurrencyToken,
  getProductCategoryToken,
  getProductToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  hashToChartToken,
  withAlpha,
} from "@/lib/palette";
import { cn } from "@/lib/utils";

function ColorBadge({
  label,
  token,
  className,
}: {
  label: string;
  token: string;
  className?: string | undefined;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("whitespace-nowrap border-transparent font-normal", className)}
      style={{ backgroundColor: withAlpha(token, 0.15), color: withAlpha(token, 1) }}
    >
      {label}
    </Badge>
  );
}

const makeBadge =
  <K extends string>(key: K, toToken: (v: string) => string, extra?: string) =>
  (p: Record<K, string> & { className?: string }) => (
    <ColorBadge label={p[key]} token={toToken(p[key])} className={cn(extra, p.className)} />
  );

export const LabelBadge = makeBadge("label", hashToChartToken);
export const UnitCodeBadge = makeBadge(
  "unitCode",
  (v) => hashToChartToken(v ? v.charAt(0).toUpperCase() : "Unknown"),
  "font-mono font-medium",
);
export const StrategyBadge = makeBadge("strategy", getStrategyToken);
export const TacticsBadge = makeBadge("tactics", getTacticsToken);
export const StatusBadge = makeBadge("status", getStatusToken);
export const CurrencyBadge = makeBadge("currency", getCurrencyToken);
export const ChannelBadge = makeBadge("channel", hashToChartToken);
export const CategoryBadge = makeBadge("category", getProductCategoryToken);
export const ProductBadge = ({
  productName,
  category,
  className,
}: {
  productName: string;
  category?: string | null | undefined;
  className?: string;
}) => (
  <ColorBadge
    label={productName}
    token={getProductToken(productName, category)}
    className={className}
  />
);

export function AvailabilityText({
  date,
  days,
  isAvailable,
  dateOnly,
}: {
  date?: string | null | undefined;
  days: number | null | undefined;
  isAvailable?: boolean | undefined;
  dateOnly?: boolean;
}) {
  const ready = isAvailable ?? (days != null && days <= 0);
  const cls = ready
    ? "text-basalt-success"
    : days != null && days <= 30
      ? "text-basalt-warning"
      : days != null
        ? "text-basalt-destructive"
        : "text-basalt-muted-foreground";
  if (dateOnly)
    return (
      <span className={cn("text-basalt-sm font-medium", cls)}>
        {ready ? "已可用" : `${days}天`}
      </span>
    );
  const tag = ready ? "可用" : days != null && days <= 30 ? `${days}天` : "锁定中";
  return (
    <span className={cn("text-basalt-sm font-medium", cls)}>
      {date ?? "—"}
      {days != null && <span className="ml-1 text-basalt-xs">({tag})</span>}
    </span>
  );
}
