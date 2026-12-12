import { LayerCard } from "@nocoo/basalt";
import * as React from "react";
import { formatAmountYuan } from "@/lib/recurring-expense/format";
import { sumMonth, sumNextDays } from "@/lib/recurring-expense/occurrences-aggregate";
import type { RecurrenceRule } from "@/lib/recurring-expense/rule-types";
import { cn } from "@/lib/utils";

export interface PlanSummaryCardsProps {
  rules: RecurrenceRule[];
  viewMonth: string;
  todayIso: string;
  className?: string;
}

interface SummaryItem {
  key: string;
  label: string;
  amount: number;
}

export function buildSummaries(
  rules: RecurrenceRule[],
  viewMonth: string,
  todayIso: string,
): SummaryItem[] {
  const cnyRules = rules.filter((rule) => rule.currency === "CNY");
  return [
    { key: "month", label: "当月", amount: sumMonth(cnyRules, viewMonth) },
    { key: "next30", label: "自今日起 30 天", amount: sumNextDays(cnyRules, todayIso, 30) },
    { key: "next365", label: "自今日起 12 个月", amount: sumNextDays(cnyRules, todayIso, 365) },
  ];
}

export function PlanSummaryCards({
  rules,
  viewMonth,
  todayIso,
  className,
}: PlanSummaryCardsProps): React.ReactElement {
  const items = React.useMemo(
    () => buildSummaries(rules, viewMonth, todayIso),
    [rules, viewMonth, todayIso],
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: purely visual group, not a form fieldset
    <div
      className={cn("grid grid-cols-1 gap-4 sm:grid-cols-3", className)}
      role="group"
      aria-label="周期支出汇总"
    >
      {items.map((item) => (
        <LayerCard key={item.key} data-summary-key={item.key}>
          <LayerCard.Body className="min-h-0 flex-1">
            <p className="text-basalt-muted-foreground text-sm">{item.label}</p>
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: intentional screen-reader label combining number and unit */}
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
