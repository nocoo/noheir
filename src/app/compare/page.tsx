import { LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { GitCompare } from "@nocoo/basalt/icons";
import { type ReactNode, useMemo, useState } from "react";
import { useLoaderData } from "react-router";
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
import { PageTitle, SectionCard, SelectField } from "@/components/shared/ui-primitives";
import { buildMonthVsMonthData, buildYearVsYearData } from "@/domain/dashboard/year-comparison";
import type { MonthlyData } from "@/domain/types";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { MONTH_NAMES } from "@/lib/constants";
import { financeApi } from "@/lib/finance-api";
import { chart, withAlpha } from "@/lib/palette";
import { workerDbClient } from "@/lib/worker-db-client";
import { summaryToMonthlyData } from "../loader-helpers";

export interface CompareLoaderData {
  yearlyMonthlyData: Record<number, MonthlyData[]>;
  availableYears: number[];
  targetSavingsRate: number;
}

export async function compareLoader(): Promise<CompareLoaderData> {
  const [metadata, settingsResult] = await Promise.all([
    workerDbClient.getMetadata(),
    financeApi.getFinancialPreferences(),
  ]);
  const availableYears = [...metadata.years].sort((a, b) => a - b);
  const summaries = await Promise.all(
    availableYears.map(
      async (year) => [year, await workerDbClient.getYearlySummary(year, "CNY")] as const,
    ),
  );
  return {
    yearlyMonthlyData: Object.fromEntries(
      summaries.map(([y, s]) => [y, summaryToMonthlyData(s.months)]),
    ),
    availableYears,
    targetSavingsRate: settingsResult.data.savingsRateTarget,
  };
}

const SAVINGS_COLOR = chart.purple;
const SAVINGS_B_COLOR = withAlpha("chart-13", 0.55);
const TARGET_COLOR = chart.amber;

export default function ComparePage() {
  const { yearlyMonthlyData, availableYears, targetSavingsRate } =
    useLoaderData<CompareLoaderData>();
  const descYears = useMemo(() => [...availableYears].sort((a, b) => b - a), [availableYears]);
  const [yearA, setYearA] = useState(descYears[1] ?? descYears[0] ?? 2024);
  const [yearB, setYearB] = useState(descYears[0] ?? 2025);
  const [monthA, setMonthA] = useState({ y: descYears[1] ?? descYears[0] ?? 2024, i: 0 });
  const [monthB, setMonthB] = useState({ y: descYears[0] ?? 2025, i: 0 });

  const yearOptions = availableYears.map((y) => ({ value: String(y), label: String(y) }));
  const monthOptions = MONTH_NAMES.map((n, i) => ({ value: String(i), label: n }));

  const yearCompData = useMemo(
    () => buildYearVsYearData(yearlyMonthlyData[yearA] ?? [], yearlyMonthlyData[yearB] ?? []),
    [yearlyMonthlyData, yearA, yearB],
  );
  const { avgIncomeA, avgExpenseA } = useMemo(() => {
    const m = yearlyMonthlyData[yearA] ?? [];
    if (!m.length) return { avgIncomeA: 0, avgExpenseA: 0 };
    return {
      avgIncomeA: m.reduce((s, r) => s + r.income, 0) / m.length,
      avgExpenseA: m.reduce((s, r) => s + r.expense, 0) / m.length,
    };
  }, [yearlyMonthlyData, yearA]);

  const monthCompData = useMemo(() => {
    const fmt = (s: { y: number; i: number }) => `${s.y}-${String(s.i + 1).padStart(2, "0")}`;
    return buildMonthVsMonthData(
      fmt(monthA),
      yearlyMonthlyData[monthA.y]?.find((m) => m.month === MONTH_NAMES[monthA.i]),
      fmt(monthB),
      yearlyMonthlyData[monthB.y]?.find((m) => m.month === MONTH_NAMES[monthB.i]),
    );
  }, [yearlyMonthlyData, monthA, monthB]);

  const header = (
    <PageHeader
      title={<PageTitle icon={GitCompare}>年度对比分析</PageTitle>}
      description="多维度收支趋势与储蓄率对比"
    />
  );

  if (!availableYears.length) {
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
            <ComparisonChart
              data={yearCompData}
              xKey="month"
              height="h-[440px]"
              targetSavingsRate={targetSavingsRate}
              yearA={yearA}
              yearB={yearB}
            >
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
            </ComparisonChart>
          </SectionCard>
        </TabsContent>

        <TabsContent value="month">
          <SectionCard
            title="月度收支对比"
            description="选择两个月份，对比收支与储蓄率"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <SelectField
                  value={String(monthA.y)}
                  onChange={(v) => setMonthA((s) => ({ ...s, y: Number(v) }))}
                  options={yearOptions}
                  placeholder="年份"
                  triggerClassName="w-[100px]"
                />
                <SelectField
                  value={String(monthA.i)}
                  onChange={(v) => setMonthA((s) => ({ ...s, i: Number(v) }))}
                  options={monthOptions}
                  placeholder="月份"
                  triggerClassName="w-[90px]"
                />
                <span className="text-basalt-sm font-medium text-basalt-muted-foreground">vs</span>
                <SelectField
                  value={String(monthB.y)}
                  onChange={(v) => setMonthB((s) => ({ ...s, y: Number(v) }))}
                  options={yearOptions}
                  placeholder="年份"
                  triggerClassName="w-[100px]"
                />
                <SelectField
                  value={String(monthB.i)}
                  onChange={(v) => setMonthB((s) => ({ ...s, i: Number(v) }))}
                  options={monthOptions}
                  placeholder="月份"
                  triggerClassName="w-[90px]"
                />
              </div>
            }
          >
            <ComparisonChart
              data={monthCompData}
              xKey="label"
              height="h-[400px]"
              barCategoryGap="25%"
              targetSavingsRate={targetSavingsRate}
            >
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
            </ComparisonChart>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ComparisonChart({
  data,
  xKey,
  height,
  barCategoryGap,
  targetSavingsRate,
  yearA,
  yearB,
  children,
}: {
  data: object[];
  xKey: string;
  height: string;
  barCategoryGap?: string;
  targetSavingsRate: number;
  yearA?: number;
  yearB?: number;
  children: ReactNode;
}) {
  return (
    <div className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
          {...(barCategoryGap ? { barCategoryGap } : {})}
        >
          <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
          <XAxis dataKey={xKey} tick={{ fontSize: 12 }} className="text-basalt-muted-foreground" />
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
            content={({ active, payload, label }) =>
              active && payload?.length ? (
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
                    return (
                      <p key={key} className="tabular-nums" style={{ color }}>
                        {isRate
                          ? `${key === "savingsRateA" && yearA ? `${yearA} ` : key === "savingsRateB" && yearB ? `${yearB} ` : ""}储蓄率: ${val.toFixed(1)}%`
                          : `${entry.name}: ${formatCurrencyFull(val)}`}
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
              ) : null
            }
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
          {children}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
