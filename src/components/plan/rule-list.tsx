import { Button, Separator } from "@nocoo/basalt";
import { Badge, type BadgeTone, type BadgeVariant } from "@nocoo/basalt/components/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@nocoo/basalt/components/dropdown-menu";
import { Empty } from "@nocoo/basalt/components/empty";
import { toast } from "@nocoo/basalt/components/toast";
import { MoreHorizontal } from "@nocoo/basalt/icons";
import * as React from "react";
import { deleteRecurringExpense } from "@/app/actions/recurring-expense-actions";
import {
  endRecurringExpense,
  pauseRecurringExpense,
  resumeRecurringExpense,
} from "@/app/actions/recurring-expense-state-actions";
import { CHART_TOKENS } from "@/lib/palette";
import {
  deriveDisplayStatus,
  describeFrequency,
  formatAmountYuan,
} from "@/lib/recurring-expense/format";
import type {
  RecurrenceRule,
  RecurringExpenseDisplayStatus,
} from "@/lib/recurring-expense/rule-types";
import { cn } from "@/lib/utils";

export interface RuleListCategory {
  id: string;
  name: string;
  colorToken?: string;
}

export interface RuleListProps {
  rules: RecurrenceRule[];
  categoryMap: Map<string, RuleListCategory>;
  todayIso: string;
  onEditRule?: (ruleId: string) => void;
  onActionSuccess?: () => void;
  className?: string;
}

const FALLBACK_COLOR = "hsl(var(--basalt-muted-foreground))";
const tokenColor = (token?: string) =>
  token && CHART_TOKENS.includes(token) ? `hsl(var(--${token}))` : FALLBACK_COLOR;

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

export function menuItemsFor(
  status: RecurringExpenseDisplayStatus,
): Array<"edit" | "pause" | "resume" | "end" | "delete"> {
  if (status === "active") return ["edit", "pause", "end", "delete"];
  if (status === "paused") return ["edit", "resume", "end", "delete"];
  if (status === "ended") return ["edit", "delete"];
  return ["edit", "end", "delete"];
}

export function RuleList({
  rules,
  categoryMap,
  todayIso,
  onEditRule,
  onActionSuccess,
  className,
}: RuleListProps): React.ReactElement {
  const [pendingId, setPendingId] = React.useState<string | null>(null);

  if (rules.length === 0) {
    return (
      <div
        data-testid="rule-list-empty"
        className={cn("rounded-basalt-lg border border-dashed border-basalt-border p-6", className)}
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
      } else {
        toast.danger(res.error ?? "操作失败");
      }
    } finally {
      setPendingId(null);
    }
  };

  return (
    <ul
      aria-label="周期支出"
      className={cn(
        "divide-y divide-basalt-border rounded-basalt-lg border border-basalt-border",
        className,
      )}
    >
      {rules.map((rule) => {
        const status = deriveDisplayStatus(rule, todayIso);
        const meta = STATUS_META[status];
        const suffix =
          status === "ended" && rule.endedAt
            ? ` · ${rule.endedAt}`
            : status === "expired" && rule.endDate
              ? ` · ${rule.endDate}`
              : "";
        const cat = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined;
        const isPending = pendingId === rule.id;
        const items = menuItemsFor(status);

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
              style={{ backgroundColor: tokenColor(cat?.colorToken) }}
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
                {items.map((item, idx) =>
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
                      {idx > 0 && <Separator />}
                      <DropdownMenuItem
                        className="text-basalt-destructive focus:text-basalt-destructive"
                        onSelect={() => void runAction(rule, "delete")}
                      >
                        删除
                      </DropdownMenuItem>
                    </React.Fragment>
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
  );
}
