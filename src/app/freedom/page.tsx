import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Slider } from "@nocoo/basalt/components/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { Briefcase, Coins, Lightbulb, Target } from "@nocoo/basalt/icons";
import { useState } from "react";
import { useLoaderData } from "react-router";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import {
  buildFreedomSummary,
  buildIncomeBreakdown,
  buildIncreaseIncomeScenario,
  buildReduceExpenseScenario,
} from "@/domain/dashboard/financial-freedom";
import type { DomainTransaction } from "@/domain/types";
import { formatCurrencyFull } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear } from "../loader-helpers";

export interface FreedomLoaderData {
  transactions: DomainTransaction[];
  totalExpenseFromSummary: number;
  activeIncomeCategories: string[];
}

export async function freedomLoader({ request }: { request: Request }): Promise<FreedomLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const [summary, transactions, preferences] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    loadCnyTransactions(selectedYear),
    financeApi.getFinancialPreferences(),
  ]);
  return {
    transactions,
    totalExpenseFromSummary: summary.totals.expense / 100,
    activeIncomeCategories: preferences.data.activeIncomeCategories,
  };
}

const TIPS = [
  "财务自由的核心：被动收入 ≥ 生活支出",
  "先积累本金，再追求被动收入的增长",
  "控制支出增长比提高收入更容易实现",
  "多元化被动收入来源，降低单一风险",
  "定期审视主动收入分类配置，确保分析准确",
];

export default function FreedomPage() {
  const {
    transactions,
    totalExpenseFromSummary: totalExpense,
    activeIncomeCategories,
  } = useLoaderData<FreedomLoaderData>();
  const [reductionPct, setReductionPct] = useState(20);
  const [increasePct, setIncreasePct] = useState(50);

  const breakdown = buildIncomeBreakdown(transactions, activeIncomeCategories);
  const summary = buildFreedomSummary(totalExpense, breakdown.passiveIncome);
  const reduce = buildReduceExpenseScenario(totalExpense, breakdown.passiveIncome, reductionPct);
  const increase = buildIncreaseIncomeScenario(totalExpense, breakdown.passiveIncome, increasePct);

  const incomeCards = [
    {
      title: `主动收入 (${formatCurrencyFull(breakdown.activeIncome)})`,
      description: "工资、劳务等需要投入时间的收入",
      emptyText: "暂无主动收入分类配置",
      icon: Briefcase,
      iconClass: "text-basalt-primary",
      items: Array.from(breakdown.activeByCategory, ([name, amount]) => ({ name, amount })),
    },
    {
      title: `被动收入 (${formatCurrencyFull(breakdown.passiveIncome)})`,
      description: "投资理财、股息、租金等不需要主动工作的收入",
      emptyText: "暂无被动收入记录",
      icon: Coins,
      iconClass: "text-basalt-success",
      items: Array.from(breakdown.passiveByCategory, ([name, amount]) => ({ name, amount })),
    },
  ];

  const scenarios = [
    {
      key: "reduce",
      label: "削减支出比例",
      value: reductionPct,
      set: setReductionPct,
      max: 80,
      step: 5,
      row1: ["调整后支出:", reduce.currentValue] as const,
      row2: ["被动收入:", breakdown.passiveIncome] as const,
      meterLabel: "削减支出后的财务自由率",
      result: reduce,
    },
    {
      key: "increase",
      label: "增加被动收入比例",
      value: increasePct,
      set: setIncreasePct,
      max: 500,
      step: 10,
      row1: ["总支出:", totalExpense] as const,
      row2: ["预计被动收入:", increase.targetValue] as const,
      meterLabel: "增加被动收入后的财务自由率",
      result: increase,
    },
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Target}>财务自由分析</PageTitle>}
        description="被动收入 vs 支出，追踪财务自由进度"
      />

      <LayerCard>
        <LayerCard.Body className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-basalt-lg font-semibold">
                {summary.isFree ? "已实现财务自由" : "尚未实现财务自由"}
              </h3>
              <p className="text-basalt-sm text-basalt-muted-foreground tabular-nums">
                被动收入覆盖支出的 {summary.freedomRatio.toFixed(1)}%
              </p>
            </div>
            <Badge
              tone={summary.isFree ? "success" : "warning"}
              className="text-basalt-sm tabular-nums"
            >
              {summary.isFree
                ? `盈余 ${formatCurrencyFull(Math.abs(summary.freedomGap))}`
                : `缺口 ${formatCurrencyFull(summary.freedomGap)}`}
            </Badge>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-basalt-sm tabular-nums">
              <span>被动收入: {formatCurrencyFull(breakdown.passiveIncome)}</span>
              <span>总支出: {formatCurrencyFull(totalExpense)}</span>
            </div>
            <Meter
              hideValue
              value={Math.min(summary.freedomRatio, 100)}
              tone={summary.isFree ? "success" : "auto"}
              size="lg"
              aria-label="财务自由率"
            />
          </div>
        </LayerCard.Body>
      </LayerCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {incomeCards.map(({ title, description, emptyText, icon: Icon, iconClass, items }) => (
          <SectionCard
            key={title}
            title={
              <>
                <Icon className={`size-5 ${iconClass}`} />
                <span className="tabular-nums">{title}</span>
              </>
            }
            description={description}
          >
            {items.length === 0 ? (
              <p className="text-basalt-sm text-basalt-muted-foreground">{emptyText}</p>
            ) : (
              <div className="space-y-2.5">
                {[...items]
                  .sort((a, b) => b.amount - a.amount)
                  .map((item) => (
                    <div
                      key={item.name}
                      className="flex items-center justify-between text-basalt-sm"
                    >
                      <span>{item.name}</span>
                      <span className="font-medium tabular-nums">
                        {formatCurrencyFull(item.amount)}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </SectionCard>
        ))}
      </div>

      <SectionCard
        title={
          <>
            <Lightbulb className="size-4 text-basalt-primary" />
            假设场景分析
          </>
        }
        description="调整滑块探索不同情境下的财务自由可能性"
      >
        <Tabs defaultValue="reduce" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="reduce">削减支出</TabsTrigger>
            <TabsTrigger value="increase">增加被动收入</TabsTrigger>
          </TabsList>
          {scenarios.map((sc) => (
            <TabsContent key={sc.key} value={sc.key} className="space-y-4 pt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-basalt-sm">
                  <span>{sc.label}</span>
                  <span className="font-medium tabular-nums">{sc.value}%</span>
                </div>
                <Slider
                  aria-label={sc.label}
                  min={0}
                  max={sc.max}
                  step={sc.step}
                  value={[sc.value]}
                  onValueChange={([v]) => sc.set(v ?? 0)}
                />
              </div>
              <LayerCard.Well className="space-y-2.5 text-basalt-sm tabular-nums">
                {[sc.row1, sc.row2].map(([lbl, amt]) => (
                  <div key={lbl} className="flex justify-between">
                    <span>{lbl}</span>
                    <span className="font-medium">{formatCurrencyFull(amt)}</span>
                  </div>
                ))}
                <Meter
                  hideValue
                  value={Math.min(sc.result.percentage, 100)}
                  tone={sc.result.isAchieved ? "success" : "auto"}
                  size="lg"
                  aria-label={sc.meterLabel}
                />
                <Badge tone={sc.result.isAchieved ? "success" : "danger"}>
                  {sc.result.isAchieved
                    ? "可实现财务自由"
                    : `还差 ${formatCurrencyFull(Math.abs(sc.result.gap))}`}
                </Badge>
              </LayerCard.Well>
            </TabsContent>
          ))}
        </Tabs>
      </SectionCard>

      <SectionCard title="财务自由小贴士">
        <ul className="list-disc space-y-2 pl-5 text-basalt-sm text-basalt-muted-foreground">
          {TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}
