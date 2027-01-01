import { Button, ConfirmDialog } from "@nocoo/basalt";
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
import { toast } from "@nocoo/basalt/components/toast";
import { Calendar, CalendarClock, MoreHorizontal, Wallet } from "@nocoo/basalt/icons";
import * as React from "react";

import {
  deleteRecurringExpense,
  endRecurringExpense,
  pauseRecurringExpense,
  resumeRecurringExpense,
} from "@/app/actions";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { chartTokenColor } from "@/components/shared/ui-primitives";
import { formatCompactMoney, formatMoney } from "@/lib/chart-config";
import { CHART_TOKENS } from "@/lib/palette";
import {
  computeOccurrences,
  deriveDisplayStatus,
  describeFrequency,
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
  const kpis = React.useMemo<KpiItem[]>(() => {
    const { year, month } = parseIso(viewMonth);
    const cny = rules.filter((r) => r.currency === "CNY");
    const nonCnyActive = rules.filter(
      (r) => r.currency !== "CNY" && deriveDisplayStatus(r, todayIso) === "active",
    ).length;
    const activeCount = rules.filter((r) => deriveDisplayStatus(r, todayIso) === "active").length;
    const monthCents = sumMonth(cny, viewMonth);
    const next30Cents = sumNextDays(cny, todayIso, 30);
    const next365Cents = sumNextDays(cny, todayIso, 365);

    return [
      {
        title: `${year}年${month}月预计`,
        value: formatAmountYuan(monthCents),
        icon: Calendar,
        variant: "expense",
        subtitle: nonCnyActive > 0 ? `CNY 口径（另含 ${nonCnyActive} 条外币规则）` : "CNY 口径",
      },
      {
        title: "未来 30 天预计",
        value: formatAmountYuan(next30Cents),
        icon: CalendarClock,
        variant: "warning",
        subtitle: `自 ${todayIso} 起 30 日内`,
      },
      {
        title: "未来 12 个月预计",
        value: formatAmountYuan(next365Cents),
        icon: Wallet,
        variant: "primary",
        subtitle: `进行中 ${activeCount} / 共 ${rules.length} 条规则`,
      },
    ];
  }, [rules, viewMonth, todayIso]);

  return <KpiStrip items={kpis} columns={3} />;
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
  const cellRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const defaultActiveIdx = React.useMemo(() => {
    const selectedIdx = selectedDay ? cells.findIndex((c) => c.iso === selectedDay) : -1;
    if (selectedIdx >= 0) return selectedIdx;
    const todayIdx = todayIso ? cells.findIndex((c) => c.iso === todayIso) : -1;
    if (todayIdx >= 0) return todayIdx;
    const firstInMonth = cells.findIndex((c) => c.inMonth);
    return Math.max(firstInMonth, 0);
  }, [cells, selectedDay, todayIso]);
  const [activeIdx, setActiveIdx] = React.useState(defaultActiveIdx);
  React.useEffect(() => {
    setActiveIdx(defaultActiveIdx);
  }, [defaultActiveIdx]);
  const weeks = React.useMemo(
    () =>
      Array.from({ length: 6 }, (_, w) => ({ weekIdx: w, items: cells.slice(w * 7, w * 7 + 7) })),
    [cells],
  );

  return (
    <div className="w-full select-none" data-view-month={viewMonth}>
      <div
        role="grid"
        aria-label={heading}
        className="overflow-hidden rounded-basalt-md border border-basalt-border"
      >
        <div
          role="row"
          className="grid grid-cols-7 border-b border-basalt-border bg-basalt-card py-2 text-center text-basalt-xs font-medium text-basalt-muted-foreground"
        >
          {WEEKDAY_HEADERS.map((label) => (
            <div key={label} role="columnheader" aria-label={`星期${label}`}>
              {label}
            </div>
          ))}
        </div>
        {weeks.map(({ weekIdx, items }) => (
          <div
            key={items[0]?.iso ?? weekIdx}
            role="row"
            className="grid grid-cols-7 border-b border-basalt-border last:border-b-0"
          >
            {items.map((cell, colIdx) => {
              const idx = weekIdx * 7 + colIdx;
              const occs = occurrenceMap.get(cell.iso) ?? [];
              const isToday = todayIso != null && cell.iso === todayIso;
              const isSelected = selectedDay != null && cell.iso === selectedDay;
              const overflow = Math.max(0, occs.length - MAX_BANNERS);
              return (
                <div
                  key={cell.iso}
                  role="gridcell"
                  data-iso={cell.iso}
                  data-in-month={cell.inMonth ? "true" : "false"}
                  aria-selected={isSelected || undefined}
                  className={cn(
                    "relative flex min-h-26 flex-col gap-1 border-r border-basalt-border p-2 text-left transition-colors last:border-r-0 focus-within:z-10",
                    cell.inMonth
                      ? "bg-basalt-secondary hover:bg-basalt-hover"
                      : "bg-basalt-card text-basalt-muted-foreground hover:bg-basalt-hover",
                    isSelected && "ring-2 ring-basalt-ring ring-inset",
                  )}
                >
                  <button
                    ref={(el) => {
                      cellRefs.current[idx] = el;
                    }}
                    type="button"
                    tabIndex={idx === activeIdx ? 0 : -1}
                    aria-label={`${cell.iso}${occs.length > 0 ? ` ${occs.length} 项` : ""}`}
                    aria-current={isToday ? "date" : undefined}
                    aria-pressed={isSelected || undefined}
                    onFocus={() => setActiveIdx(idx)}
                    onClick={() => {
                      setActiveIdx(idx);
                      onSelectDay?.(cell.iso);
                    }}
                    onKeyDown={(e) => {
                      const nextDelta: Record<string, number> = {
                        ArrowRight: 1,
                        ArrowLeft: -1,
                        ArrowDown: 7,
                        ArrowUp: -7,
                      };
                      let targetIdx: number | null = null;
                      if (e.key in nextDelta) {
                        targetIdx = idx + (nextDelta[e.key] ?? 0);
                      } else if (e.key === "Home") {
                        targetIdx = weekIdx * 7;
                      } else if (e.key === "End") {
                        targetIdx = weekIdx * 7 + 6;
                      }
                      if (targetIdx != null && targetIdx >= 0 && targetIdx < cells.length) {
                        e.preventDefault();
                        setActiveIdx(targetIdx);
                        cellRefs.current[targetIdx]?.focus();
                      }
                    }}
                    className={cn(
                      "basalt-focus inline-flex w-fit cursor-pointer items-center gap-1 rounded-full px-2 text-basalt-xs font-medium tabular-nums after:absolute after:inset-0 after:content-['']",
                      isToday && "bg-basalt-primary text-basalt-primary-foreground",
                    )}
                  >
                    {cell.day}
                  </button>
                  {occs.length > 0 && (
                    <div className="relative z-10 flex flex-col gap-1">
                      {occs.slice(0, MAX_BANNERS).map((rule) => {
                        const colorToken = rule.categoryId
                          ? categoryMap.get(rule.categoryId)?.colorToken
                          : undefined;
                        const compactAmt = formatCompactMoney(
                          rule.amountCents / 100,
                          rule.currency,
                        );
                        return (
                          <button
                            key={`${cell.iso}-${rule.id}`}
                            type="button"
                            data-rule-id={rule.id}
                            data-color={
                              colorToken && CHART_TOKENS.includes(colorToken)
                                ? colorToken
                                : "fallback"
                            }
                            data-testid={`banner-${cell.iso}-${rule.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenRule) onOpenRule(rule.id);
                              else onSelectDay?.(cell.iso);
                            }}
                            title={`${rule.name} · ${formatMoney(rule.amountCents / 100, rule.currency)}`}
                            aria-label={`${rule.name} ${compactAmt}`}
                            className={cn(
                              "basalt-focus flex w-full items-center justify-between gap-1 rounded-basalt-sm bg-basalt-card px-2 py-1 text-basalt-xs leading-tight font-medium text-basalt-foreground transition-colors hover:bg-basalt-hover",
                              !cell.inMonth && "opacity-60",
                            )}
                          >
                            <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-basalt-full"
                                style={{ backgroundColor: chartTokenColor(colorToken) }}
                              />
                              <span className="min-w-0 truncate">{rule.name}</span>
                            </span>
                            <span className="shrink-0 whitespace-nowrap tabular-nums">
                              {compactAmt}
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
                          className="basalt-focus inline-flex min-h-6 min-w-6 items-center rounded-basalt-sm px-2 py-1 text-left text-basalt-xs font-medium text-basalt-muted-foreground hover:bg-basalt-accent"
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
        ))}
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
  const hasNonCny = rules.some((r) => r.currency !== "CNY");
  return (
    <Dialog open={open && isoDate !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle data-testid="day-detail-title">{isoDate ?? ""}</DialogTitle>
          <DialogDescription data-testid="day-detail-description">
            {rules.length === 0
              ? "当天无周期支出"
              : `共 ${rules.length} 项 · CNY ${formatAmountYuan(totalCents)}${hasNonCny ? " + 外币" : ""}`}
          </DialogDescription>
        </DialogHeader>
        {rules.length > 0 && (
          <ul className="max-h-96 divide-y divide-basalt-border overflow-y-auto border-t border-basalt-border">
            {rules.map((rule) => {
              const cat = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined;
              return (
                <li key={rule.id} data-rule-id={rule.id} className="flex items-center gap-3 py-3">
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
                  <p className="shrink-0 text-basalt-sm font-semibold tabular-nums">
                    {formatMoney(rule.amountCents / 100, rule.currency)}
                  </p>
                  {onOpenRule && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`编辑 ${rule.name}`}
                      onClick={() => onOpenRule(rule.id)}
                    >
                      编辑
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

  const columns: DataTableColumn<RecurrenceRule>[] = [
    {
      id: "name",
      header: "规则名称",
      sortValue: (rule) => rule.name,
      accessor: (rule) => {
        const cat = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined;
        return (
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: chartTokenColor(cat?.colorToken) }}
            />
            <div className="min-w-0">
              <p className="truncate font-medium text-basalt-foreground">{rule.name}</p>
              {cat && <p className="text-basalt-xs text-basalt-muted-foreground">{cat.name}</p>}
            </div>
          </div>
        );
      },
    },
    {
      id: "status",
      header: "状态",
      sortValue: (rule) => deriveDisplayStatus(rule, todayIso),
      accessor: (rule) => {
        const status = deriveDisplayStatus(rule, todayIso);
        const meta = STATUS_META[status];
        const suffix =
          status === "ended" && rule.endedAt
            ? ` · ${rule.endedAt.slice(0, 10)}`
            : status === "expired" && rule.endDate
              ? ` · ${rule.endDate.slice(0, 10)}`
              : "";
        return (
          <Badge
            {...(meta.tone ? { tone: meta.tone } : {})}
            {...(meta.variant ? { variant: meta.variant } : {})}
            data-testid={`status-${rule.id}`}
          >
            {meta.label}
            {suffix}
          </Badge>
        );
      },
    },
    {
      id: "frequency",
      header: "周期频率",
      sortValue: (rule) => rule.frequency,
      accessor: (rule) => (
        <span className="text-basalt-muted-foreground">{describeFrequency(rule)}</span>
      ),
    },
    {
      id: "account",
      header: "账户",
      sortValue: (rule) => rule.account ?? "",
      accessor: (rule) => (
        <span className="text-basalt-muted-foreground">{rule.account || "—"}</span>
      ),
    },
    {
      id: "amount",
      header: "金额",
      textAlign: "end",
      sortValue: (rule) => rule.amountCents,
      accessor: (rule) => (
        <span className="font-semibold tabular-nums">
          {formatMoney(rule.amountCents / 100, rule.currency)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "操作",
      textAlign: "end",
      sortable: false,
      width: 64,
      accessor: (rule) => {
        const status = deriveDisplayStatus(rule, todayIso);
        const isPending = pendingId === rule.id;
        return (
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
                      className="text-basalt-danger focus:text-basalt-danger"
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
        );
      },
    },
  ];

  return (
    <>
      <FinanceDataTable
        aria-label="周期支出规则列表"
        data={rules}
        columns={columns}
        getRowId={(r) => r.id}
        pageSize={20}
        emptyTitle="还没有周期支出"
        emptyDescription="点击右上角「新建周期支出」添加第一条计划规则"
      />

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
