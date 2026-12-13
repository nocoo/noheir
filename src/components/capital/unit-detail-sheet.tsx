import { Badge, Button, LayerCard, Meter } from "@nocoo/basalt";
import { Separator } from "@nocoo/basalt/components/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@nocoo/basalt/components/sheet";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Package2,
  Pencil,
  Sparkles,
  Trash2,
} from "@nocoo/basalt/icons";
import { useCallback, useEffect, useState } from "react";
import { UnitLogTimeline } from "@/components/capital/unit-log-timeline";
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
import type { EnrichedUnitRow } from "@/domain/assets/unit-filters";
import type { DomainContributionLog, DomainProduct } from "@/domain/types";
import { toDomainContributionLog } from "@/lib/capital-mappers";
import { formatDate, formatMoney } from "@/lib/chart-config";
import {
  getAvailabilityToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  withAlpha,
} from "@/lib/palette";
import { computeUnlockPhase } from "@/lib/unit-tooltip-phase";
import { workerDbClient } from "@/lib/worker-db-client";

const URGENCY_BADGE = {
  high: { label: "紧急处理", tone: "danger" as const },
  medium: { label: "建议关注", tone: "warning" as const },
  low: { label: "常规提醒", tone: "neutral" as const },
};

export function UnitDetailSheet({
  unit,
  product,
  open,
  onOpenChange,
  onEdit,
  onDelete,
  onMutated,
}: {
  unit: EnrichedUnitRow | null;
  product: DomainProduct | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (unit: EnrichedUnitRow) => void;
  onDelete: (unit: EnrichedUnitRow) => void;
  onMutated: () => void;
}) {
  const [logs, setLogs] = useState<DomainContributionLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadLogs = useCallback(async (unitId: string) => {
    setLoadingLogs(true);
    try {
      const res = await workerDbClient.listUnitLogs(unitId);
      setLogs(res.logs.map((r) => toDomainContributionLog(r as Record<string, unknown>)));
    } catch {
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    if (open && unit) void loadLogs(unit.id);
    else setLogs([]);
  }, [open, unit, loadLogs]);

  if (!unit) return null;

  const strategyToken = getStrategyToken(unit.strategy);
  const availabilityToken = getAvailabilityToken(unit.daysUntilAvailable, unit.status);
  const phase = computeUnlockPhase(unit, product);
  const productName = unit.productName ?? product?.name ?? null;
  const channel = unit.productChannel ?? product?.channel ?? null;
  const category = product?.category ?? unit.productCategory ?? null;
  const annual =
    product?.annualReturnRate != null ? `${(product.annualReturnRate * 100).toFixed(2)}%` : null;
  const meta = [
    product?.lockPeriodDays != null ? `锁定 ${product.lockPeriodDays}天` : null,
    product?.openDays != null ? `开放 ${product.openDays}天` : null,
    product?.cycleDays != null ? `周期 ${product.cycleDays}天` : null,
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

  const meterTone =
    phase.kind === "available" || phase.kind === "openWindow"
      ? "success"
      : phase.kind === "locked" && phase.daysLeft <= 30
        ? "warning"
        : "default";

  const fmt = (d: string | null | undefined) => (d ? formatDate(d) : "—");
  const timelineRows: [string, string, string][] = [
    ["起始日期", fmt(unit.startDate), withAlpha(strategyToken, 0.9)],
    ["最近投入", fmt(unit.latestInvestDate), withAlpha(getTacticsToken(unit.tactics), 0.9)],
    ["预计解禁", fmt(unit.availableDate), withAlpha(availabilityToken, 0.9)],
    ["归档日期", fmt(unit.endDate), withAlpha(getStatusToken(unit.status), 0.9)],
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="space-y-3 text-left">
          <div className="flex items-center justify-between gap-2 pr-8">
            <div className="flex items-center gap-2">
              <UnitCodeBadge unitCode={unit.unitCode} />
              <StatusBadge status={unit.status} />
            </div>
            <CurrencyBadge currency={unit.currency} />
          </div>
          <SheetTitle className="font-display text-basalt-3xl font-semibold tabular-nums">
            {formatMoney(unit.amount, unit.currency)}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-1.5">
            <StrategyBadge strategy={unit.strategy} />
            <TacticsBadge tactics={unit.tactics} />
          </SheetDescription>
        </SheetHeader>

        <div className="flex items-center gap-2">
          <Button
            className="flex-1"
            onClick={() => {
              onOpenChange(false);
              onEdit(unit);
            }}
          >
            <Pencil className="mr-1.5 size-4" />
            编辑 / 提交变更
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={`删除 ${unit.unitCode}`}
            className="text-basalt-destructive hover:text-basalt-destructive"
            onClick={() => {
              onOpenChange(false);
              onDelete(unit);
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>

        {unit.decision && (
          <LayerCard.Well className="space-y-1.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-basalt-warning" />
              <Badge tone={URGENCY_BADGE[unit.decision.urgency].tone} variant="soft">
                {URGENCY_BADGE[unit.decision.urgency].label}
              </Badge>
              <span className="text-basalt-sm font-medium">{unit.decision.reason}</span>
            </div>
            <p className="text-basalt-xs text-basalt-muted-foreground">{unit.decision.details}</p>
          </LayerCard.Well>
        )}

        <div className="space-y-2">
          <SectionTitle icon={<Activity className="size-3" />} label="解禁进度" />
          <div className="flex items-center justify-between text-basalt-xs">
            <span className="font-medium text-basalt-foreground">{unlockLabel}</span>
            {phase.ratio != null && (
              <span className="font-mono tabular-nums text-basalt-muted-foreground">
                {Math.round(phase.ratio * 100)}%
              </span>
            )}
          </div>
          {phase.ratio != null && (
            <Meter
              hideValue
              value={phase.ratio * 100}
              tone={meterTone}
              size="md"
              aria-label="解禁进度"
            />
          )}
        </div>

        <Separator />

        <div className="space-y-2">
          <SectionTitle icon={<Package2 className="size-3" />} label="配置产品" />
          {productName ? (
            <div className="space-y-1.5">
              <ProductBadge productName={productName} category={category} />
              <div className="flex flex-wrap items-center gap-1.5 text-basalt-xs">
                {channel && <ChannelBadge channel={channel} />}
                {category && <CategoryBadge category={category} />}
                {annual && (
                  <span className="font-mono tabular-nums text-basalt-muted-foreground">
                    预期年化 <strong className="text-basalt-foreground">{annual}</strong>
                  </span>
                )}
              </div>
              {meta.length > 0 && (
                <p className="font-mono text-basalt-xs tabular-nums text-basalt-muted-foreground">
                  {meta.join(" · ")}
                </p>
              )}
            </div>
          ) : (
            <p className="text-basalt-xs text-basalt-muted-foreground">尚未绑定投资产品</p>
          )}
        </div>

        <Separator />

        <div className="space-y-2">
          <SectionTitle icon={<CalendarClock className="size-3" />} label="关键日期" />
          <div className="space-y-1.5">
            {timelineRows.map(([label, value, dot]) => (
              <div key={label} className="flex items-center justify-between text-basalt-xs">
                <span className="flex items-center gap-1.5 text-basalt-muted-foreground">
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: dot }} />
                  {label}
                </span>
                <span className="font-mono tabular-nums text-basalt-foreground">{value}</span>
              </div>
            ))}
          </div>
        </div>

        {unit.note && (
          <>
            <Separator />
            <div className="space-y-1.5">
              <SectionTitle icon={<Sparkles className="size-3" />} label="备注" />
              <p className="whitespace-pre-line text-basalt-xs leading-basalt-relaxed text-basalt-muted-foreground">
                {unit.note}
              </p>
            </div>
          </>
        )}

        <Separator />

        <UnitLogTimeline
          logs={logs}
          loading={loadingLogs}
          onRefresh={() => {
            void loadLogs(unit.id);
            onMutated();
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
