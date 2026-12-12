import { LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { GitCompare } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SectionCard, SelectField } from "@/components/shared/ui-primitives";
import { buildMonthVsMonthData, buildYearVsYearData } from "@/domain/dashboard/year-comparison";
import type { MonthlyData } from "@/domain/types";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { MONTH_NAMES } from "@/lib/constants";
import { chart, withAlpha } from "@/lib/palette";

const SAVINGS_COLOR = chart.purple;
const SAVINGS_B_COLOR = withAlpha("chart-13", 0.55);
const TARGET_COLOR = chart.amber;

function ComparisonTooltip({
  active,
  payload,
  label,
  targetSavingsRate,
  yearA,
  yearB,
}: {
  active?: boolean | undefined;
  payload?:
    | ReadonlyArray<{
        dataKey?: unknown;
        name?: unknown;
        value?: unknown;
        color?: string | undefined;
      }>
    | undefined;
  label?: string | number | undefined;
  targetSavingsRate: number;
  yearA?: number | undefined;
  yearB?: number | undefined;
}) {
  if (!active || !payload?.length) return null;
  return (
    <ChartTooltip className="text-basalt-sm" style={{ maxWidth: "none" }}>
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((entry) => {
        const key = String(entry.dataKey ?? "");
        const val = Number(entry.value ?? 0);
        const isRate = key.startsWith("savingsRate");
        const color = isRate
          ? key === "savingsRateB"
            ? SAVINGS_B_COLOR
            : SAVINGS_COLOR
          : String(entry.color ?? "");
        const text = isRate
          ? `${key === "savingsRateA" && yearA ? `${yearA} ` : key === "savingsRateB" && yearB ? `${yearB} ` : ""}储蓄率: ${val.toFixed(1)}%`
          : `${entry.name}: ${formatCurrencyFull(val)}`;
        return (
          <p key={key} className="tabular-nums" style={{ color }}>
            {text}
          </p>
        );
      })}
      <p
        className="mt-1 border-t border-basalt-border/50 pt-1 tabular-nums"
        style={{ color: TARGET_COLOR }}
      >
        目标储蓄率: {targetSavingsRate}%
      </p>
    </ChartTooltip>
  );
}

export function YearComparisonClient({
  yearlyMonthlyData,
  availableYears,
  targetSavingsRate,
}: {
  yearlyMonthlyData: Record<number, MonthlyData[]>;
  availableYears: number[];
  targetSavingsRate: number;
}) {
  const descYears = useMemo(() => [...availableYears].sort((a, b) => b - a), [availableYears]);
  const [yearA, setYearA] = useState(descYears[1] ?? descYears[0] ?? 2024);
  const [yearB, setYearB] = useState(descYears[0] ?? 2025);
  const [monthYearA, setMonthYearA] = useState(descYears[1] ?? descYears[0] ?? 2024);
  const [monthIdxA, setMonthIdxA] = useState(0);
  const [monthYearB, setMonthYearB] = useState(descYears[0] ?? 2025);
  const [monthIdxB, setMonthIdxB] = useState(0);

  const yearOptions = availableYears.map((y) => ({ value: String(y), label: String(y) }));
  const monthOptions = MONTH_NAMES.map((n, i) => ({ value: String(i), label: n }));

  const yearCompData = useMemo(
    () => buildYearVsYearData(yearlyMonthlyData[yearA] ?? [], yearlyMonthlyData[yearB] ?? []),
    [yearlyMonthlyData, yearA, yearB],
  );
  const { avgIncomeA, avgExpenseA } = useMemo(() => {
    const months = yearlyMonthlyData[yearA] ?? [];
    if (!months.length) return { avgIncomeA: 0, avgExpenseA: 0 };
    return {
      avgIncomeA: months.reduce((s, m) => s + m.income, 0) / months.length,
      avgExpenseA: months.reduce((s, m) => s + m.expense, 0) / months.length,
    };
  }, [yearlyMonthlyData, yearA]);

  const monthCompData = useMemo(() => {
    const dataA = yearlyMonthlyData[monthYearA]?.find((m) => m.month === MONTH_NAMES[monthIdxA]);
    const dataB = yearlyMonthlyData[monthYearB]?.find((m) => m.month === MONTH_NAMES[monthIdxB]);
    const fmt = (y: number, i: number) => `${y}-${String(i + 1).padStart(2, "0")}`;
    return buildMonthVsMonthData(
      fmt(monthYearA, monthIdxA),
      dataA,
      fmt(monthYearB, monthIdxB),
      dataB,
    );
  }, [yearlyMonthlyData, monthYearA, monthIdxA, monthYearB, monthIdxB]);

  const header = (
    <PageHeader
      title={
        <span className="flex items-center gap-2">
          <GitCompare className="size-5 text-basalt-primary" />
          年度对比分析
        </span>
      }
      description="多维度收支趋势与储蓄率对比"
    />
  );

  if (availableYears.length === 0) {
    return (
      <div className="space-y-basalt-layout">
        {header}
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty title="暂无数据" description="导入多年账单后即可按年或按月对比趋势" />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  return (
    <div className="space-y-basalt-layout">
      {header}
      <Tabs defaultValue="year">
        <TabsList>
          <TabsTrigger value="year">年对比</TabsTrigger>
          <TabsTrigger value="month">月对比</TabsTrigger>
        </TabsList>

        <TabsContent value="year">
          <SectionCard
            title="年度收支对比"
            description="选择两个年份，按月对比收支与储蓄率"
            actions={
              <div className="flex items-center gap-2">
                <SelectField
                  value={String(yearA)}
                  onChange={(v) => setYearA(Number(v))}
                  options={yearOptions}
                  placeholder="年份 A"
                  triggerClassName="w-[100px]"
                />
                <span className="text-basalt-sm font-medium text-basalt-muted-foreground">vs</span>
                <SelectField
                  value={String(yearB)}
                  onChange={(v) => setYearB(Number(v))}
                  options={yearOptions}
                  placeholder="年份 B"
                  triggerClassName="w-[100px]"
                />
              </div>
            }
          >
            <div className="h-[440px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={yearCompData}
                  margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 12 }}
                    className="text-basalt-muted-foreground"
                  />
                  <YAxis yAxisId="left" tick={{ fontSize: 12 }} tickFormatter={formatCurrencyK} />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    width={50}
                    tick={{ fontSize: 12 }}
                    tickFormatter={(v: number) => `${v}%`}
                    domain={[-50, 100]}
                  />
                  <Tooltip
                    content={(p) => (
                      <ComparisonTooltip
                        {...p}
                        targetSavingsRate={targetSavingsRate}
                        yearA={yearA}
                        yearB={yearB}
                      />
                    )}
                  />
                  <Legend />
                  <ReferenceLine
                    yAxisId="left"
                    y={avgIncomeA}
                    stroke="var(--color-income)"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{
                      value: `${yearA} 平均收入 ${formatCurrencyK(avgIncomeA)}`,
                      fill: "var(--color-income)",
                      fontSize: 10,
                      position: "insideTopLeft",
                    }}
                  />
                  <ReferenceLine
                    yAxisId="left"
                    y={avgExpenseA}
                    stroke="var(--color-expense)"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{
                      value: `${yearA} 平均支出 ${formatCurrencyK(avgExpenseA)}`,
                      fill: "var(--color-expense)",
                      fontSize: 10,
                      position: "insideBottomLeft",
                    }}
                  />
                  <ReferenceLine
                    yAxisId="right"
                    y={targetSavingsRate}
                    stroke={TARGET_COLOR}
                    strokeDasharray="5 5"
                    strokeWidth={2}
                    label={{
                      value: `目标 ${targetSavingsRate}%`,
                      fill: TARGET_COLOR,
                      fontSize: 11,
                      position: "insideTopRight",
                    }}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="incomeA"
                    name={`${yearA} 收入`}
                    fill="var(--color-income)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="expenseA"
                    name={`${yearA} 支出`}
                    fill="var(--color-expense)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="incomeB"
                    name={`${yearB} 收入`}
                    fill="var(--color-income)"
                    fillOpacity={0.5}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="expenseB"
                    name={`${yearB} 支出`}
                    fill="var(--color-expense)"
                    fillOpacity={0.5}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="savingsRateA"
                    name={`${yearA} 储蓄率`}
                    stroke={SAVINGS_COLOR}
                    strokeWidth={2.5}
                    dot={{ fill: SAVINGS_COLOR, r: 3, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="savingsRateB"
                    name={`${yearB} 储蓄率`}
                    stroke={SAVINGS_B_COLOR}
                    strokeWidth={2.5}
                    strokeDasharray="5 5"
                    dot={{ fill: SAVINGS_B_COLOR, r: 3, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>
        </TabsContent>

        <TabsContent value="month">
          <SectionCard
            title="月度收支对比"
            description="选择两个月份，对比收支与储蓄率"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <SelectField
                  value={String(monthYearA)}
                  onChange={(v) => setMonthYearA(Number(v))}
                  options={yearOptions}
                  placeholder="年份"
                  triggerClassName="w-[100px]"
                />
                <SelectField
                  value={String(monthIdxA)}
                  onChange={(v) => setMonthIdxA(Number(v))}
                  options={monthOptions}
                  placeholder="月份"
                  triggerClassName="w-[90px]"
                />
                <span className="text-basalt-sm font-medium text-basalt-muted-foreground">vs</span>
                <SelectField
                  value={String(monthYearB)}
                  onChange={(v) => setMonthYearB(Number(v))}
                  options={yearOptions}
                  placeholder="年份"
                  triggerClassName="w-[100px]"
                />
                <SelectField
                  value={String(monthIdxB)}
                  onChange={(v) => setMonthIdxB(Number(v))}
                  options={monthOptions}
                  placeholder="月份"
                  triggerClassName="w-[90px]"
                />
              </div>
            }
          >
            <div className="h-[400px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={monthCompData}
                  margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
                  barCategoryGap="25%"
                >
                  <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
                  <XAxis dataKey="label" tick={{ fontSize: 13 }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 12 }} tickFormatter={formatCurrencyK} />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    width={50}
                    tick={{ fontSize: 12 }}
                    tickFormatter={(v: number) => `${v}%`}
                    domain={[-50, 100]}
                  />
                  <Tooltip
                    content={(p) => (
                      <ComparisonTooltip {...p} targetSavingsRate={targetSavingsRate} />
                    )}
                  />
                  <Legend />
                  <ReferenceLine
                    yAxisId="right"
                    y={targetSavingsRate}
                    stroke={TARGET_COLOR}
                    strokeDasharray="5 5"
                    strokeWidth={2}
                    label={{
                      value: `目标 ${targetSavingsRate}%`,
                      fill: TARGET_COLOR,
                      fontSize: 11,
                      position: "insideTopRight",
                    }}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="income"
                    name="收入"
                    fill="var(--color-income)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="expense"
                    name="支出"
                    fill="var(--color-expense)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="savingsRate"
                    name="储蓄率"
                    stroke={SAVINGS_COLOR}
                    strokeWidth={2.5}
                    dot={{ fill: SAVINGS_COLOR, r: 5, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
