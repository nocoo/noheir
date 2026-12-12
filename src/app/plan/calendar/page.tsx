import { Button, DialogClose, LayerCard } from "@nocoo/basalt";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@nocoo/basalt/components/dialog";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { ChevronLeft, ChevronRight, Plus, XIcon } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { data, useLoaderData, useRevalidator } from "react-router";
import { DayDetailPopover } from "@/components/plan/day-detail-popover";
import { aggregateOccurrences, PlanCalendar } from "@/components/plan/plan-calendar";
import { PlanSummaryCards } from "@/components/plan/plan-summary-cards";
import {
  RecurringExpenseForm,
  type RecurringExpenseFormInitial,
} from "@/components/plan/recurring-expense-form";
import { RuleList } from "@/components/plan/rule-list";
import { FEATURE_PLAN_CALENDAR } from "@/lib/navigation";
import { type RecurringExpenseRow, toRecurrenceRule } from "@/lib/recurring-expense/mappers";
import { formatIso, parseIso } from "@/lib/recurring-expense/occurrences";
import { addDaysIso } from "@/lib/recurring-expense/occurrences-aggregate";
import type { RecurrenceRule } from "@/lib/recurring-expense/rule-types";
import { workerDbClient } from "@/lib/worker-db-client";

export interface PlanCalendarLoaderData {
  categories: Array<{
    id: string;
    version: number;
    name: string;
    colorToken: string;
    sortOrder: number;
  }>;
  rules: RecurrenceRule[];
  today: string;
}

export async function planCalendarLoader(): Promise<PlanCalendarLoaderData> {
  if (!FEATURE_PLAN_CALENDAR)
    throw data({ message: "Page not found" }, { status: 404, statusText: "Not Found" });
  const [catRes, ruleRes] = await Promise.all([
    workerDbClient.listExpenseCategories(),
    workerDbClient.listRecurringExpenses(),
  ]);
  return {
    categories: catRes.categories.map(({ id, version, name, colorToken, sortOrder }) => ({
      id,
      version,
      name,
      colorToken,
      sortOrder,
    })),
    rules: ruleRes.rules.map((r) => toRecurrenceRule(r as RecurringExpenseRow)),
    today: new Date().toISOString().slice(0, 10),
  };
}

const monthStartFromIso = (iso: string) => {
  const { year, month } = parseIso(iso);
  return formatIso({ year, month, day: 1 });
};
const addMonthsToIso = (iso: string, delta: number) => {
  const { year, month } = parseIso(iso);
  const total = year * 12 + (month - 1) + delta;
  return formatIso({ year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1, day: 1 });
};
const ruleToFormInitial = (r: RecurrenceRule): RecurringExpenseFormInitial => ({
  id: r.id,
  version: r.version,
  name: r.name,
  amount: r.amountCents / 100,
  categoryId: r.categoryId,
  account: r.account,
  frequency: r.frequency,
  interval: r.interval,
  dayOfMonth: r.dayOfMonth,
  monthOfYear: r.monthOfYear,
  weekday: r.weekday,
  startDate: r.startDate,
  endDate: r.endDate,
  note: r.note,
});

export default function PlanCalendarPage() {
  const { rules, categories, today: todayIso } = useLoaderData<PlanCalendarLoaderData>();
  const revalidator = useRevalidator();
  const [viewMonth, setViewMonth] = useState(() => monthStartFromIso(todayIso));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dialogMode, setDialogMode] = useState<
    { type: "create" } | { type: "edit"; rule: RecurrenceRule } | null
  >(null);

  const openEdit = (id: string) => {
    const rule = rules.find((r) => r.id === id);
    if (rule) setDialogMode({ type: "edit", rule });
  };

  const categoryMap = useMemo(
    () =>
      new Map(categories.map((c) => [c.id, { id: c.id, name: c.name, colorToken: c.colorToken }])),
    [categories],
  );
  const occurrenceMap = useMemo(() => {
    const s = parseIso(viewMonth);
    const dow = new Date(Date.UTC(s.year, s.month - 1, 1)).getUTCDay();
    return aggregateOccurrences(
      rules,
      addDaysIso(viewMonth, -dow),
      addDaysIso(viewMonth, 41 - dow),
    );
  }, [rules, viewMonth]);
  const rulesByName = useMemo(
    () => [...rules].sort((a, b) => a.name.localeCompare(b.name, "zh")),
    [rules],
  );

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="资金计划日历"
        description="管理家庭周期支出，可视化未来现金流"
        actions={
          <Button onClick={() => setDialogMode({ type: "create" })} data-testid="open-create-rule">
            <Plus className="size-4" />
            新建周期支出
          </Button>
        }
      />

      <PlanSummaryCards rules={rules} viewMonth={viewMonth} todayIso={todayIso} />

      <LayerCard>
        <LayerCard.Body className="space-y-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="上一月"
              onClick={() => setViewMonth((v) => addMonthsToIso(v, -1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setViewMonth(monthStartFromIso(todayIso))}
            >
              今天
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="下一月"
              onClick={() => setViewMonth((v) => addMonthsToIso(v, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <PlanCalendar
            viewMonth={viewMonth}
            rules={rules}
            categoryMap={categoryMap}
            todayIso={todayIso}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onOpenRule={openEdit}
          />
        </LayerCard.Body>
      </LayerCard>

      <div className="space-y-3">
        <h2 className="text-basalt-base font-semibold">所有规则</h2>
        <RuleList
          rules={rulesByName}
          categoryMap={categoryMap}
          todayIso={todayIso}
          onEditRule={openEdit}
          onActionSuccess={() => revalidator.revalidate()}
        />
      </div>

      <DayDetailPopover
        open={selectedDay !== null}
        isoDate={selectedDay}
        occurrencesByDay={occurrenceMap}
        categoryMap={categoryMap}
        onClose={() => setSelectedDay(null)}
        onOpenRule={(id) => {
          setSelectedDay(null);
          openEdit(id);
        }}
      />

      <Dialog open={dialogMode !== null} onOpenChange={(open) => !open && setDialogMode(null)}>
        <DialogContent size="lg" className="grid max-h-[90vh] gap-4 sm:w-full sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="pr-8">
              {dialogMode?.type === "edit" ? "编辑周期支出" : "新建周期支出"}
            </DialogTitle>
          </DialogHeader>
          {dialogMode && (
            <RecurringExpenseForm
              key={dialogMode.type === "edit" ? dialogMode.rule.id : "create"}
              {...(dialogMode.type === "edit"
                ? { initial: ruleToFormInitial(dialogMode.rule) }
                : {})}
              categories={categories.map((c) => ({ id: c.id, name: c.name }))}
              onSuccess={() => {
                setDialogMode(null);
                revalidator.revalidate();
              }}
              onCancel={() => setDialogMode(null)}
            />
          )}
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 top-2"
              aria-label="Close"
            >
              <XIcon aria-hidden="true" />
            </Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
    </div>
  );
}
