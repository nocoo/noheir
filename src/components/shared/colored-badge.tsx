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

function ChartColorBadge({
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

export function LabelBadge({ label, className }: { label: string; className?: string }) {
  return <ChartColorBadge label={label} token={hashToChartToken(label)} className={className} />;
}

export function UnitCodeBadge({ unitCode, className }: { unitCode: string; className?: string }) {
  const prefix = unitCode ? unitCode.charAt(0).toUpperCase() : "Unknown";
  return (
    <ChartColorBadge
      label={unitCode}
      token={hashToChartToken(prefix)}
      className={cn("font-mono font-medium", className)}
    />
  );
}

export const StrategyBadge = ({
  strategy,
  className,
}: {
  strategy: string;
  className?: string;
}) => <ChartColorBadge label={strategy} token={getStrategyToken(strategy)} className={className} />;
export const TacticsBadge = ({ tactics, className }: { tactics: string; className?: string }) => (
  <ChartColorBadge label={tactics} token={getTacticsToken(tactics)} className={className} />
);
export const StatusBadge = ({ status, className }: { status: string; className?: string }) => (
  <ChartColorBadge label={status} token={getStatusToken(status)} className={className} />
);
export const CurrencyBadge = ({
  currency,
  className,
}: {
  currency: string;
  className?: string;
}) => <ChartColorBadge label={currency} token={getCurrencyToken(currency)} className={className} />;
export const ChannelBadge = ({ channel, className }: { channel: string; className?: string }) => (
  <ChartColorBadge label={channel} token={hashToChartToken(channel)} className={className} />
);
export const CategoryBadge = ({
  category,
  className,
}: {
  category: string;
  className?: string;
}) => (
  <ChartColorBadge
    label={category}
    token={getProductCategoryToken(category)}
    className={className}
  />
);
export const ProductBadge = ({
  productName,
  category,
  className,
}: {
  productName: string;
  category?: string | null | undefined;
  className?: string;
}) => (
  <ChartColorBadge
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
  const tag = ready ? "可用" : days != null && days <= 30 ? `${days}天` : "锁定中";
  if (dateOnly)
    return (
      <span className={cn("text-basalt-sm font-medium", cls)}>
        {ready ? "已可用" : `${days}天`}
      </span>
    );
  return (
    <span className={cn("text-basalt-sm font-medium", cls)}>
      {date ?? "—"}
      {days != null && <span className="ml-1 text-basalt-xs">({tag})</span>}
    </span>
  );
}
