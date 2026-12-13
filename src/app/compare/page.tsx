import { LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { GitCompare } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { useLoaderData } from "react-router";
import { Bar, Line, ReferenceLine } from "recharts";
import { SavingsComposedChart } from "@/components/shared/transaction-charts";
import { PageTitle, SectionCard, SelectField } from "@/components/shared/ui-primitives";
import {
  buildActiveMonthlyData,
  buildAverageMonthly,
  buildMonthVsMonthData,
  buildYearVsYearData,
} from "@/domain/dashboard/metrics";
import { formatCurrencyK } from "@/lib/chart-config";
import { MONTH_NAMES } from "@/lib/constants";
import { financeApi } from "@/lib/finance-api";
import { FINANCE_SERIES } from "@/lib/palette";
import { workerDbClient } from "@/lib/worker-db-client";
import { summaryToMonthlyData } from "../loader-helpers";

export async function compareLoader() {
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

const SAVINGS_COLOR = FINANCE_SERIES.savingsRate;
const SAVINGS_B_COLOR = FINANCE_SERIES.savingsRateMuted;

export default function ComparePage() {
  const { yearlyMonthlyData, availableYears, targetSavingsRate } =
    useLoaderData<typeof compareLoader>();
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
    const active = buildActiveMonthlyData(yearlyMonthlyData[yearA] ?? []);
    return {
      avgIncomeA: buildAverageMonthly(active, "income"),
      avgExpenseA: buildAverageMonthly(active, "expense"),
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
            <SavingsComposedChart
              data={yearCompData}
              xKey="month"
              height="h-[440px]"
              targetSavingsRate={targetSavingsRate}
              yearA={yearA}
              yearB={yearB}
            >
              {(
                [
                  [
                    avgIncomeA,
                    "var(--color-income)",
                    `${yearA} 平均收入 ${formatCurrencyK(avgIncomeA)}`,
                    "insideTopLeft",
                  ],
                  [
                    avgExpenseA,
                    "var(--color-expense)",
                    `${yearA} 平均支出 ${formatCurrencyK(avgExpenseA)}`,
                    "insideBottomLeft",
                  ],
                ] as const
              ).map(([y, stroke, value, position]) => (
                <ReferenceLine
                  key={position}
                  yAxisId="left"
                  y={y}
                  stroke={stroke}
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                  label={{ value, fill: stroke, fontSize: 10, position }}
                />
              ))}
              {(
                [
                  ["incomeA", `${yearA} 收入`, "var(--color-income)", 1],
                  ["expenseA", `${yearA} 支出`, "var(--color-expense)", 1],
                  ["incomeB", `${yearB} 收入`, "var(--color-income)", 0.5],
                  ["expenseB", `${yearB} 支出`, "var(--color-expense)", 0.5],
                ] as const
              ).map(([dataKey, name, fill, fillOpacity]) => (
                <Bar
                  key={dataKey}
                  yAxisId="left"
                  dataKey={dataKey}
                  name={name}
                  fill={fill}
                  fillOpacity={fillOpacity}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
              {(
                [
                  ["savingsRateA", `${yearA} 储蓄率`, SAVINGS_COLOR, undefined],
                  ["savingsRateB", `${yearB} 储蓄率`, SAVINGS_B_COLOR, "5 5"],
                ] as const
              ).map(([dataKey, name, stroke, dash]) => (
                <Line
                  key={dataKey}
                  yAxisId="right"
                  type="monotone"
                  dataKey={dataKey}
                  name={name}
                  stroke={stroke}
                  strokeWidth={2.5}
                  {...(dash ? { strokeDasharray: dash } : {})}
                  dot={{ fill: stroke, r: 3, strokeWidth: 0 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </SavingsComposedChart>
          </SectionCard>
        </TabsContent>

        <TabsContent value="month">
          <SectionCard
            title="月度收支对比"
            description="选择两个月份，对比收支与储蓄率"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    [monthA, setMonthA, "a"],
                    [monthB, setMonthB, "b"],
                  ] as const
                ).map(([m, setM, key], idx) => (
                  <div key={key} className="contents">
                    {idx === 1 && (
                      <span className="text-basalt-sm font-medium text-basalt-muted-foreground">
                        vs
                      </span>
                    )}
                    <SelectField
                      value={String(m.y)}
                      onChange={(v) => setM((s) => ({ ...s, y: Number(v) }))}
                      options={yearOptions}
                      placeholder="年份"
                      triggerClassName="w-[100px]"
                    />
                    <SelectField
                      value={String(m.i)}
                      onChange={(v) => setM((s) => ({ ...s, i: Number(v) }))}
                      options={monthOptions}
                      placeholder="月份"
                      triggerClassName="w-[90px]"
                    />
                  </div>
                ))}
              </div>
            }
          >
            <SavingsComposedChart
              data={monthCompData}
              xKey="label"
              height="h-[400px]"
              barCategoryGap="25%"
              targetSavingsRate={targetSavingsRate}
            >
              {(
                [
                  ["income", "收入", "var(--color-income)"],
                  ["expense", "支出", "var(--color-expense)"],
                ] as const
              ).map(([dataKey, name, fill]) => (
                <Bar
                  key={dataKey}
                  yAxisId="left"
                  dataKey={dataKey}
                  name={name}
                  fill={fill}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="savingsRate"
                name="储蓄率"
                stroke={SAVINGS_COLOR}
                strokeWidth={2.5}
                dot={{ fill: SAVINGS_COLOR, r: 5, strokeWidth: 0 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </SavingsComposedChart>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
