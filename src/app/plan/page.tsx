import { Button } from "@nocoo/basalt";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  BarChart3,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  Tags,
} from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { data, useLoaderData, useRevalidator } from "react-router";

import {
  CategoryManagerDialog,
  type PlanCategoryItem,
} from "@/components/plan/category-manager-dialog";
import {
  aggregateOccurrences,
  DayDetailPopover,
  PlanCalendar,
  PlanSummaryCards,
  RuleList,
} from "@/components/plan/plan-calendar";
import { RecurringExpenseForm } from "@/components/plan/recurring-expense-form";
import {
  ComposedFinanceChart,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { FormDialog, SectionCard, SectionRule } from "@/components/shared/ui-primitives";
import {
  addMonthsIso,
  buildPlan12MonthForecast,
  type PlanForecastPoint,
} from "@/domain/plan/forecast";
import { formatCurrencyFull } from "@/lib/chart-config";
import { getLocalDateString } from "@/lib/local-date";
import { FEATURE_PLAN_CALENDAR } from "@/lib/navigation";
import { chart, chartVar, getChartColor } from "@/lib/palette";
import {
  addDaysIso,
  formatIso,
  parseIso,
  type RecurrenceRule,
  type RecurringExpenseRow,
  toRecurrenceRule,
} from "@/lib/recurring-expense";
import { workerDbClient } from "@/lib/worker-db-client";

export async function planLoader() {
  if (!FEATURE_PLAN_CALENDAR)
    throw data({ message: "Page not found" }, { status: 404, statusText: "Not Found" });
  const [catRes, ruleRes, meta] = await Promise.all([
    workerDbClient.listExpenseCategories(),
    workerDbClient.listRecurringExpenses(),
    workerDbClient.getMetadata(),
  ]);
  return {
    categories: catRes.categories.map<PlanCategoryItem>(
      ({ id, version, name, colorToken, sortOrder }) => ({
        id,
        version,
        name,
        colorToken,
        sortOrder,
      }),
    ),
    rules: ruleRes.rules.map((r) => toRecurrenceRule(r as RecurringExpenseRow)),
    knownAccounts: meta.accounts,
    today: getLocalDateString(),
  };
}

const monthStartFromIso = (iso: string) => {
  const { year, month } = parseIso(iso);
  return formatIso({ year, month, day: 1 });
};
const ruleToFormInitial = ({ amountCents, ...rest }: RecurrenceRule) => ({
  ...rest,
  amount: amountCents / 100,
});

export default function PlanPage() {
  const { rules, categories, knownAccounts, today: todayIso } = useLoaderData<typeof planLoader>();
  const revalidator = useRevalidator();
  const [viewMonth, setViewMonth] = useState(() => monthStartFromIso(todayIso));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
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
  const usage = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of rules) if (r.categoryId) counts[r.categoryId] = (counts[r.categoryId] ?? 0) + 1;
    return counts;
  }, [rules]);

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
    () => [...rules].sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
    [rules],
  );

  const forecast = useMemo(
    () => buildPlan12MonthForecast(rules, categories, monthStartFromIso(todayIso), 12),
    [rules, categories, todayIso],
  );

  const forecastSeries = useMemo<ComposedSeries<PlanForecastPoint>[]>(
    () => [
      ...forecast.categories.map((cat, idx) => ({
        key: cat.key,
        label: cat.label,
        kind: "bar" as const,
        color: cat.colorToken ? chartVar(cat.colorToken) : getChartColor(idx),
        axis: "left" as const,
        stackId: "plan",
      })),
      {
        key: "cumulative",
        label: "累计预计支出",
        kind: "line",
        color: chart.primary,
        axis: "right",
        format: "money",
        strokeWidth: 2.25,
      },
    ],
    [forecast.categories],
  );

  const { year: viewYear, month: viewMonthNum } = parseIso(viewMonth);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="资金计划"
        description="管理家庭周期支出，预测未来 12 个月现金流承诺与日历排期"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setCategoryDialogOpen(true)}>
              <Tags className="mr-1.5 size-4" />
              管理分类
            </Button>
            <Button
              onClick={() => setDialogMode({ type: "create" })}
              data-testid="open-create-rule"
            >
              <Plus className="mr-1.5 size-4" />
              新建周期支出
            </Button>
          </div>
        }
      />

      <PlanSummaryCards rules={rules} viewMonth={viewMonth} todayIso={todayIso} />

      <SectionCard
        icon={BarChart3}
        title="未来 12 个月周期支出预测"
        description={
          forecast.hasNonCny
            ? "左轴按分类堆叠月度 CNY 计划支出（外币规则已独立排除），右轴为 12 个月累计曲线；点击柱条可跳转至对应月份日历"
            : "左轴按分类堆叠月度 CNY 计划支出，右轴为 12 个月累计曲线；点击柱条可跳转至对应月份日历"
        }
      >
        <ComposedFinanceChart<PlanForecastPoint>
          ariaLabel="未来 12 个月周期支出预测组合图"
          summary={`未来 12 个月预计 CNY 周期支出总计 ${formatCurrencyFull(forecast.total12mCny)}。`}
          data={forecast.total12mCny > 0 ? forecast.points : []}
          xKey="month"
          series={forecastSeries}
          leftFormat="money"
          rightFormat="money"
          height="secondary"
          emptyTitle="暂无未来 12 个月 CNY 周期支出"
          emptyDescription="创建周期支出规则后自动生成 12 个月现金流预测"
          onPointClick={(row) => setViewMonth(row.monthIso)}
          tooltipFooter={(row) => (
            <div className="flex items-center justify-between gap-4">
              <span>
                当月合计:{" "}
                <strong className="tabular-nums text-basalt-foreground">
                  {formatCurrencyFull(row.total)}
                </strong>
              </span>
              <span className="tabular-nums">{row.count} 笔扣款</span>
            </div>
          )}
        />
      </SectionCard>

      <SectionCard
        icon={CalendarClock}
        title="周期扣款日历"
        description="点击日期查看当日明细，点击色条直接编辑对应规则"
        actions={
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="上一月"
              onClick={() => setViewMonth((v) => addMonthsIso(v, -1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="min-w-[104px] text-center text-basalt-base font-semibold tabular-nums text-basalt-foreground">
              {viewYear} 年 {viewMonthNum} 月
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setViewMonth(monthStartFromIso(todayIso))}
            >
              今天
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="下一月"
              onClick={() => setViewMonth((v) => addMonthsIso(v, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      >
        <PlanCalendar
          viewMonth={viewMonth}
          rules={rules}
          categoryMap={categoryMap}
          todayIso={todayIso}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          onOpenRule={openEdit}
        />
      </SectionCard>

      <SectionRule title="周期规则清单" />

      <SectionCard
        icon={List}
        title="所有周期支出规则"
        description={`共 ${rules.length} 条规则，支持按名称、状态、周期或金额排序`}
        bodyClassName="p-0"
      >
        <RuleList
          rules={rulesByName}
          categoryMap={categoryMap}
          todayIso={todayIso}
          onEditRule={openEdit}
          onActionSuccess={() => revalidator.revalidate()}
        />
      </SectionCard>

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

      <CategoryManagerDialog
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        categories={categories}
        usage={usage}
        onMutated={() => revalidator.revalidate()}
      />

      <FormDialog
        open={dialogMode !== null}
        onOpenChange={(open) => !open && setDialogMode(null)}
        title={dialogMode?.type === "edit" ? "编辑周期支出" : "新建周期支出"}
        className="max-h-[90vh] sm:w-full sm:max-w-2xl"
      >
        {dialogMode && (
          <RecurringExpenseForm
            key={dialogMode.type === "edit" ? dialogMode.rule.id : "create"}
            {...(dialogMode.type === "edit" ? { initial: ruleToFormInitial(dialogMode.rule) } : {})}
            categories={categories.map((c) => ({ id: c.id, name: c.name }))}
            knownAccounts={knownAccounts}
            onSuccess={() => {
              setDialogMode(null);
              revalidator.revalidate();
            }}
            onCancel={() => setDialogMode(null)}
          />
        )}
      </FormDialog>
    </div>
  );
}
