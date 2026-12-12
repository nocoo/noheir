import { Button } from "@nocoo/basalt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import * as React from "react";
import { chartTokenColor } from "@/components/shared/ui-primitives";
import { describeFrequency, formatAmountYuan } from "@/lib/recurring-expense/format";
import type { RecurrenceRule } from "@/lib/recurring-expense/rule-types";
import { cn } from "@/lib/utils";

export function DayDetailPopover({
  open,
  isoDate,
  occurrencesByDay,
  categoryMap,
  onClose,
  onOpenRule,
  className,
}: {
  open: boolean;
  isoDate: string | null;
  occurrencesByDay: Map<string, RecurrenceRule[]>;
  categoryMap: Map<string, { id: string; name: string; colorToken?: string }>;
  onClose: () => void;
  onOpenRule?: (ruleId: string) => void;
  className?: string;
}) {
  const rules = React.useMemo(
    () => (isoDate ? (occurrencesByDay.get(isoDate) ?? []) : []),
    [isoDate, occurrencesByDay],
  );
  const totalCents = rules.reduce((acc, r) => acc + (r.currency === "CNY" ? r.amountCents : 0), 0);

  return (
    <Dialog open={open && isoDate !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="lg" className={cn("max-w-md p-0 sm:p-0", className)}>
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
