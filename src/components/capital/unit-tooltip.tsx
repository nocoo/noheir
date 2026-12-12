import { Separator } from "@nocoo/basalt/components/separator";
import { Activity, CalendarClock, Package2, Sparkles } from "@nocoo/basalt/icons";
import type { SerializedUnit } from "@/components/capital/unit-editor";
import {
  CategoryBadge,
  ChannelBadge,
  CurrencyBadge,
  ProductBadge,
  StatusBadge,
  StrategyBadge,
  TacticsBadge,
  UnitCodeBadge,
} from "@/components/shared/colored-badge";
import { SectionTitle } from "@/components/shared/ui-primitives";
import type { DomainProduct } from "@/domain/types";
import { formatCurrencyFull, formatDate } from "@/lib/chart-config";
import {
  getAvailabilityToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  withAlpha,
} from "@/lib/palette";
import { computeUnlockPhase } from "@/lib/unit-tooltip-phase";

export function UnitTooltip({
  unit,
  product,
}: {
  unit: SerializedUnit;
  product: DomainProduct | null;
}) {
  const strategyToken = getStrategyToken(unit.strategy);
  const availabilityToken = getAvailabilityToken(unit.daysUntilAvailable, unit.status);
  const phase = computeUnlockPhase(unit, product);
  const availabilityColor = withAlpha(availabilityToken, 1);

  const productName = unit.productName ?? product?.name ?? null;
  const channel = unit.productChannel ?? product?.channel ?? null;
  const category = product?.category ?? null;
  const annual =
    product?.annualReturnRate != null ? `${(product.annualReturnRate * 100).toFixed(2)}%` : null;
  const meta = [
    product?.lockPeriodDays != null ? `锁定 ${product.lockPeriodDays}d` : null,
    product?.openDays != null ? `开放 ${product.openDays}d` : null,
    product?.cycleDays != null ? `周期 ${product.cycleDays}d` : null,
  ].filter(Boolean);

  const unlockLabel =
    phase.kind === "locked"
      ? `锁定中 · 距解禁 ${phase.daysLeft} 天`
      : phase.kind === "openWindow"
        ? phase.daysLeft === 0
          ? "已可用 · 开放窗今日关闭"
          : `已可用 · 开放窗剩 ${phase.daysLeft} 天`
        : { available: "已可用", planned: "计划中", archived: "已归档", unknown: "状态未知" }[
            phase.kind
          ];

  const rows: [string, string, string][] = [
    ["起始", unit.startDate ? formatDate(unit.startDate) : "—", withAlpha(strategyToken, 0.9)],
    [
      "最近投入",
      unit.latestInvestDate ? formatDate(unit.latestInvestDate) : "—",
      withAlpha(getTacticsToken(unit.tactics), 0.9),
    ],
    [
      "解禁日",
      unit.availableDate ? formatDate(unit.availableDate) : "—",
      withAlpha(availabilityToken, 0.9),
    ],
    [
      "归档日",
      unit.endDate ? formatDate(unit.endDate) : "—",
      withAlpha(getStatusToken(unit.status), 0.9),
    ],
  ];

  return (
    <div className="relative w-80 max-w-full overflow-hidden">
      <div className="h-[2px] w-full" style={{ backgroundColor: withAlpha(strategyToken, 0.9) }} />
      <div className="space-y-1.5 px-3.5 pb-2.5 pt-3">
        <div className="flex items-center justify-between gap-2">
          <UnitCodeBadge unitCode={unit.unitCode} className="text-basalt-xs" />
          <StatusBadge status={unit.status} className="text-basalt-xs" />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-lg font-semibold leading-none text-basalt-foreground tabular-nums">
            {formatCurrencyFull(unit.amount)}
          </span>
          <CurrencyBadge currency={unit.currency} className="text-basalt-xs" />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <StrategyBadge strategy={unit.strategy} className="text-basalt-xs" />
          <TacticsBadge tactics={unit.tactics} className="text-basalt-xs" />
        </div>
      </div>
      <Separator className="opacity-40" />
      <div className="space-y-1.5 px-3.5 py-2.5">
        <SectionTitle icon={<Package2 className="size-3" />} label="产品" />
        {productName ? (
          <>
            <ProductBadge
              productName={productName}
              category={category}
              className="text-basalt-xs"
            />
            <div className="flex flex-wrap items-center gap-1">
              {channel && <ChannelBadge channel={channel} className="px-1.5 py-0 text-basalt-xs" />}
              {category && (
                <CategoryBadge category={category} className="px-1.5 py-0 text-basalt-xs" />
              )}
              {annual && (
                <span className="font-mono text-basalt-xs text-basalt-muted-foreground tabular-nums">
                  年化 <span className="font-semibold text-basalt-foreground">{annual}</span>
                </span>
              )}
            </div>
            {meta.length > 0 && (
              <div className="font-mono text-basalt-xs text-basalt-muted-foreground tabular-nums">
                {meta.join(" · ")}
              </div>
            )}
          </>
        ) : (
          <div className="text-basalt-xs italic text-basalt-muted-foreground/60">未绑定产品</div>
        )}
      </div>
      <Separator className="opacity-40" />
      <div className="space-y-1 px-3.5 py-2.5">
        <SectionTitle icon={<CalendarClock className="size-3" />} label="时间线" />
        <div className="space-y-1 pt-0.5">
          {rows.map(([label, value, dot]) => (
            <div key={label} className="flex items-center justify-between gap-3 text-basalt-xs">
              <div className="flex items-center gap-1.5 text-basalt-muted-foreground">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: dot }} />
                <span>{label}</span>
              </div>
              <div className="text-right font-mono text-basalt-foreground tabular-nums">
                {value}
              </div>
            </div>
          ))}
        </div>
      </div>
      <Separator className="opacity-40" />
      <div className="space-y-2 px-3.5 py-2.5">
        <SectionTitle icon={<Activity className="size-3" />} label="解禁状态" />
        <div className="flex items-center justify-between gap-2 text-basalt-xs">
          <div className="flex items-center gap-1.5">
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: availabilityColor }}
            />
            <span className="font-medium" style={{ color: availabilityColor }}>
              {unlockLabel}
            </span>
          </div>
          {phase.ratio != null && (
            <span className="font-mono tabular-nums" style={{ color: availabilityColor }}>
              {Math.round(phase.ratio * 100)}%
            </span>
          )}
        </div>
        {phase.ratio != null && (
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-basalt-muted/60">
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${phase.ratio * 100}%`, backgroundColor: availabilityColor }}
            />
          </div>
        )}
      </div>
      {unit.note && (
        <>
          <Separator className="opacity-40" />
          <div className="space-y-1 px-3.5 py-2.5">
            <SectionTitle icon={<Sparkles className="size-3" />} label="备注" />
            <p className="line-clamp-3 text-basalt-xs leading-relaxed text-basalt-foreground/80">
              {unit.note}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
