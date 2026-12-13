import { Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { Badge, type BadgeTone, type BadgeVariant } from "@nocoo/basalt/components/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@nocoo/basalt/components/dropdown-menu";
import { Empty } from "@nocoo/basalt/components/empty";
import { toast } from "@nocoo/basalt/components/toast";
import { MoreHorizontal } from "@nocoo/basalt/icons";
import * as React from "react";
import {
  deleteRecurringExpense,
  endRecurringExpense,
  pauseRecurringExpense,
  resumeRecurringExpense,
} from "@/app/actions";
import { chartTokenColor } from "@/components/shared/ui-primitives";
import { CHART_TOKENS } from "@/lib/palette";
import {
  computeOccurrences,
  deriveDisplayStatus,
  describeFrequency,
  formatAmountCompact,
  formatAmountYuan,
  formatIso,
  fromDayNumber,
  parseIso,
  type RecurrenceRule,
  type RecurringExpenseDisplayStatus,
  sumMonth,
  sumNextDays,
  toDayNumber,
} from "@/lib/recurring-expense";
import { cn } from "@/lib/utils";

export interface PlanCategoryRef {
  id: string;
  name: string;
  colorToken?: string;
}

const WEEKDAY_HEADERS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const MAX_BANNERS = 3;

export function buildMonthGrid(viewMonth: string) {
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

export function PlanSummaryCards({
  rules,
  viewMonth,
  todayIso,
}: {
  rules: RecurrenceRule[];
  viewMonth: string;
  todayIso: string;
}) {
  const items = React.useMemo(() => {
    const cny = rules.filter((r) => r.currency === "CNY");
    return [
      { key: "month", label: "当月", amount: sumMonth(cny, viewMonth) },
      { key: "next30", label: "自今日起 30 天", amount: sumNextDays(cny, todayIso, 30) },
      { key: "next365", label: "自今日起 12 个月", amount: sumNextDays(cny, todayIso, 365) },
    ];
  }, [rules, viewMonth, todayIso]);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" role="group" aria-label="周期支出汇总">
      {items.map((item) => (
        <LayerCard key={item.key} data-summary-key={item.key}>
          <LayerCard.Body className="min-h-0 flex-1">
            <p className="text-basalt-sm text-basalt-muted-foreground">{item.label}</p>
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: screen-reader label with unit */}
            <p
              className="mt-1 text-2xl font-semibold tabular-nums"
              data-amount-cents={item.amount}
              aria-label={`${item.label} ${formatAmountYuan(item.amount)}`}
            >
              {formatAmountYuan(item.amount)}
            </p>
          </LayerCard.Body>
        </LayerCard>
      ))}
    </div>
  );
}

export function PlanCalendar({
  viewMonth,
  rules,
  categoryMap,
  todayIso,
  selectedDay,
  onSelectDay,
  onOpenRule,
}: {
  viewMonth: string;
  rules: RecurrenceRule[];
  categoryMap: Map<string, PlanCategoryRef>;
  todayIso?: string;
  selectedDay?: string | null;
  onSelectDay?: (iso: string) => void;
  onOpenRule?: (ruleId: string) => void;
}) {
  const cells = React.useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);
  const occurrenceMap = React.useMemo(
    () =>
      aggregateOccurrences(
        rules,
        cells[0]?.iso ?? viewMonth,
        cells[cells.length - 1]?.iso ?? viewMonth,
      ),
    [rules, cells, viewMonth],
  );
  const { year, month } = parseIso(viewMonth);
  const heading = `${year} 年 ${month} 月`;

  return (
    <div className="w-full select-none" data-view-month={viewMonth}>
      <h2 className="mb-3 text-lg font-semibold">{heading}</h2>
      <div
        role="row"
        className="grid grid-cols-7 border-b border-basalt-border pb-2 text-center text-basalt-xs text-basalt-muted-foreground"
      >
        {WEEKDAY_HEADERS.map((label) => (
          <div key={label} role="columnheader" aria-label={`星期${label}`}>
            {label}
          </div>
        ))}
      </div>
      <div role="grid" aria-label={heading} className="grid grid-cols-7">
        {cells.map((cell) => {
          const occs = occurrenceMap.get(cell.iso) ?? [];
          const isToday = todayIso != null && cell.iso === todayIso;
          const isSelected = selectedDay != null && cell.iso === selectedDay;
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
                  "inline-flex w-fit items-center gap-1 rounded-full px-1.5 text-basalt-xs font-medium",
                  isToday && "bg-basalt-primary text-basalt-primary-foreground",
                )}
              >
                {cell.day}
              </span>
              {occs.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {occs.slice(0, MAX_BANNERS).map((rule) => {
                    const colorToken = rule.categoryId
                      ? categoryMap.get(rule.categoryId)?.colorToken
                      : undefined;
                    return (
                      <button
                        key={`${cell.iso}-${rule.id}`}
                        type="button"
                        data-rule-id={rule.id}
                        data-color={
                          colorToken && CHART_TOKENS.includes(colorToken) ? colorToken : "fallback"
                        }
                        data-testid={`banner-${cell.iso}-${rule.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenRule) onOpenRule(rule.id);
                          else onSelectDay?.(cell.iso);
                        }}
                        title={`${rule.name} · ${formatAmountCompact(rule.amountCents)}`}
                        aria-label={`${rule.name} ${formatAmountCompact(rule.amountCents)}`}
                        style={{ borderLeftColor: chartTokenColor(colorToken) }}
                        className={cn(
                          "flex w-full items-center justify-between gap-1 rounded-sm border-l-[3px] bg-basalt-muted/70 px-1.5 py-0.5 text-basalt-sm font-medium leading-tight text-basalt-foreground outline-none transition-colors hover:bg-basalt-muted focus-visible:ring-2 focus-visible:ring-basalt-ring",
                          !cell.inMonth && "opacity-60",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate text-left">{rule.name}</span>
                        <span className="shrink-0 tabular-nums">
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
                      className="rounded-sm px-1.5 py-0.5 text-left text-basalt-sm font-medium text-basalt-muted-foreground outline-none hover:bg-basalt-accent"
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

export function DayDetailPopover({
  open,
  isoDate,
  occurrencesByDay,
  categoryMap,
  onClose,
  onOpenRule,
}: {
  open: boolean;
  isoDate: string | null;
  occurrencesByDay: Map<string, RecurrenceRule[]>;
  categoryMap: Map<string, PlanCategoryRef>;
  onClose: () => void;
  onOpenRule?: (ruleId: string) => void;
}) {
  const rules = isoDate ? (occurrencesByDay.get(isoDate) ?? []) : [];
  const totalCents = rules.reduce((acc, r) => acc + (r.currency === "CNY" ? r.amountCents : 0), 0);
  return (
    <Dialog open={open && isoDate !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="lg" className="max-w-md p-0 sm:p-0">
        <DialogHeader className="border-b border-basalt-border p-4 text-left">
          <DialogTitle className="pr-8" data-testid="day-detail-title">
            {isoDate ?? ""}
          </DialogTitle>
          <DialogDescription data-testid="day-detail-description">
            {rules.length === 0
              ? "当天无周期支出"
              : `共 ${rules.length} 项 · CNY ${formatAmountYuan(totalCents)}`}
          </DialogDescription>
        </DialogHeader>
        {rules.length > 0 && (
          <ul className="max-h-[60vh] divide-y divide-basalt-border overflow-y-auto">
            {rules.map((rule) => {
              const cat = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined;
              const amount =
                rule.currency === "CNY"
                  ? formatAmountYuan(rule.amountCents)
                  : `${rule.currency} ${(rule.amountCents / 100).toLocaleString("zh-CN")}`;
              return (
                <li key={rule.id} data-rule-id={rule.id} className="flex items-center gap-3 p-4">
                  <span
                    aria-hidden="true"
                    data-testid={`color-chip-${rule.id}`}
                    className="size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: chartTokenColor(cat?.colorToken) }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-basalt-sm font-medium">{rule.name}</p>
                    <p className="text-basalt-xs text-basalt-muted-foreground">
                      {describeFrequency(rule)}
                      {cat ? ` · ${cat.name}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-basalt-sm font-semibold tabular-nums">{amount}</p>
                  {onOpenRule && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenRule(rule.id)}
                    >
                      查看
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

const STATUS_META: Record<
  RecurringExpenseDisplayStatus,
  { label: string; tone?: BadgeTone; variant?: BadgeVariant }
> = {
  active: { label: "进行中", tone: "success", variant: "soft" },
  paused: { label: "已暂停", tone: "warning", variant: "soft" },
  ended: { label: "已结束", variant: "outline" },
  expired: { label: "已到期", variant: "outline" },
};

const ACTION_CONFIG = {
  pause: { label: "暂停", ok: "已暂停", run: pauseRecurringExpense },
  resume: { label: "恢复", ok: "已恢复", run: resumeRecurringExpense },
  end: { label: "结束", ok: "已结束", run: endRecurringExpense },
  delete: { label: "删除", ok: "已删除", run: deleteRecurringExpense },
} as const;

const MENU_BY_STATUS: Record<
  RecurringExpenseDisplayStatus,
  Array<"edit" | "pause" | "resume" | "end" | "delete">
> = {
  active: ["edit", "pause", "end", "delete"],
  paused: ["edit", "resume", "end", "delete"],
  ended: ["edit", "delete"],
  expired: ["edit", "end", "delete"],
};

export function RuleList({
  rules,
  categoryMap,
  todayIso,
  onEditRule,
  onActionSuccess,
}: {
  rules: RecurrenceRule[];
  categoryMap: Map<string, PlanCategoryRef>;
  todayIso: string;
  onEditRule?: (ruleId: string) => void;
  onActionSuccess?: () => void;
}) {
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = React.useState<{
    rule: RecurrenceRule;
    kind: "delete" | "end";
  } | null>(null);

  if (rules.length === 0) {
    return (
      <div
        data-testid="rule-list-empty"
        className="rounded-basalt-lg border border-dashed border-basalt-border p-6"
      >
        <Empty size="sm" title="还没有周期支出" description="先创建一条周期支出规则吧" />
      </div>
    );
  }

  const runAction = async (rule: RecurrenceRule, kind: keyof typeof ACTION_CONFIG) => {
    setPendingId(rule.id);
    try {
      const cfg = ACTION_CONFIG[kind];
      const res = await cfg.run(rule.id, rule.version);
      if (res.success) {
        toast.success(cfg.ok);
        onActionSuccess?.();
      } else toast.danger(res.error ?? "操作失败");
    } finally {
      setPendingId(null);
    }
  };

  return (
    <>
      <ul
        aria-label="周期支出"
        className="divide-y divide-basalt-border rounded-basalt-lg border border-basalt-border"
      >
        {rules.map((rule) => {
          const status = deriveDisplayStatus(rule, todayIso);
          const meta = STATUS_META[status];
          const suffix =
            status === "ended" && rule.endedAt
              ? ` · ${rule.endedAt.slice(0, 10)}`
              : status === "expired" && rule.endDate
                ? ` · ${rule.endDate.slice(0, 10)}`
                : "";
          const cat = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined;
          const isPending = pendingId === rule.id;
          return (
            <li
              key={rule.id}
              data-rule-id={rule.id}
              data-status={status}
              className={cn(
                "flex items-center gap-3 p-4 transition-colors hover:bg-basalt-secondary/40",
                isPending && "opacity-50",
              )}
            >
              <span
                aria-hidden="true"
                data-testid={`rule-color-${rule.id}`}
                className="size-3 shrink-0 rounded-full"
                style={{ backgroundColor: chartTokenColor(cat?.colorToken) }}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-basalt-sm font-medium">{rule.name}</p>
                  <Badge
                    {...(meta.tone ? { tone: meta.tone } : {})}
                    {...(meta.variant ? { variant: meta.variant } : {})}
                    data-testid={`status-${rule.id}`}
                  >
                    {meta.label}
                    {suffix}
                  </Badge>
                </div>
                <p className="truncate text-basalt-xs text-basalt-muted-foreground">
                  {describeFrequency(rule)}
                  {cat ? ` · ${cat.name}` : ""}
                </p>
              </div>
              <p className="shrink-0 text-basalt-sm font-semibold tabular-nums">
                {formatAmountYuan(rule.amountCents)}
              </p>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={isPending}
                    aria-label={`${rule.name} 操作菜单`}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {MENU_BY_STATUS[status].map((item, idx) =>
                    item === "edit" ? (
                      <DropdownMenuItem
                        key="edit"
                        onSelect={() => onEditRule?.(rule.id)}
                        disabled={!onEditRule}
                      >
                        编辑
                      </DropdownMenuItem>
                    ) : item === "delete" ? (
                      <React.Fragment key="delete-wrap">
                        {idx > 0 && <DropdownMenuSeparator />}
                        <DropdownMenuItem
                          className="text-basalt-destructive focus:text-basalt-destructive"
                          onSelect={() => setConfirmTarget({ rule, kind: "delete" })}
                        >
                          删除
                        </DropdownMenuItem>
                      </React.Fragment>
                    ) : item === "end" ? (
                      <DropdownMenuItem
                        key="end"
                        onSelect={() => setConfirmTarget({ rule, kind: "end" })}
                      >
                        {ACTION_CONFIG.end.label}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem key={item} onSelect={() => void runAction(rule, item)}>
                        {ACTION_CONFIG[item].label}
                      </DropdownMenuItem>
                    ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={confirmTarget !== null}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
        title={confirmTarget?.kind === "delete" ? "删除周期支出" : "结束周期支出"}
        description={
          confirmTarget?.kind === "delete"
            ? `确定永久删除「${confirmTarget.rule.name}」吗？此操作不可撤销。`
            : `确定结束「${confirmTarget?.rule.name ?? ""}」吗？结束后将不再出现在未来周期计划中。`
        }
        confirmLabel={confirmTarget?.kind === "delete" ? "确认删除" : "确认结束"}
        cancelLabel="取消"
        variant={confirmTarget?.kind === "delete" ? "destructive" : "default"}
        onConfirm={async () => {
          if (!confirmTarget) return;
          const target = confirmTarget;
          await runAction(target.rule, target.kind);
          setConfirmTarget(null);
        }}
        loading={confirmTarget !== null && pendingId === confirmTarget.rule.id}
      />
    </>
  );
}
