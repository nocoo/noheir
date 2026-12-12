import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Slider } from "@nocoo/basalt/components/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { Briefcase, Coins, Lightbulb, Target } from "@nocoo/basalt/icons";
import { useState } from "react";
import type { FinancialFreedomSummary } from "@/domain/dashboard/financial-freedom";
import {
  buildIncreaseIncomeScenario,
  buildReduceExpenseScenario,
} from "@/domain/dashboard/financial-freedom";
import { formatCurrencyFull } from "@/lib/chart-config";

interface CategoryItem {
  name: string;
  amount: number;
}

interface FinancialFreedomClientProps {
  totalIncome: number;
  activeIncome: number;
  passiveIncome: number;
  totalExpense: number;
  summary: FinancialFreedomSummary;
  activeByCategoryList: CategoryItem[];
  passiveByCategoryList: CategoryItem[];
}

function IncomeCategoryCard({
  title,
  description,
  emptyText,
  icon: Icon,
  iconClass,
  items,
}: {
  title: string;
  description: string;
  emptyText: string;
  icon: typeof Briefcase;
  iconClass: string;
  items: CategoryItem[];
}) {
  const sorted = [...items].sort((a, b) => b.amount - a.amount);
  return (
    <LayerCard>
      <LayerCard.Header className="flex-col items-stretch gap-1">
        <h3 className="text-basalt-foreground flex items-center gap-2 text-base font-semibold leading-none tracking-tight tabular-nums">
          <Icon className={`size-5 ${iconClass}`} />
          {title}
        </h3>
        <p className="text-basalt-muted-foreground text-sm">{description}</p>
      </LayerCard.Header>
      <LayerCard.Body className="min-h-0 flex-1">
        {sorted.length === 0 ? (
          <p className="text-basalt-muted-foreground text-sm">{emptyText}</p>
        ) : (
          <div className="space-y-2.5">
            {sorted.map((item) => (
              <div key={item.name} className="flex items-center justify-between text-sm">
                <span>{item.name}</span>
                <span className="font-medium tabular-nums">{formatCurrencyFull(item.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </LayerCard.Body>
    </LayerCard>
  );
}

export function FinancialFreedomClient({
  activeIncome,
  passiveIncome,
  totalExpense,
  summary,
  activeByCategoryList,
  passiveByCategoryList,
}: FinancialFreedomClientProps) {
  const [reductionPct, setReductionPct] = useState(20);
  const [increasePct, setIncreasePct] = useState(50);

  const reduceScenario = buildReduceExpenseScenario(totalExpense, passiveIncome, reductionPct);
  const increaseScenario = buildIncreaseIncomeScenario(totalExpense, passiveIncome, increasePct);

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Target className="text-basalt-primary size-6" />
            财务自由分析
          </span>
        }
        description="被动收入 vs 支出，追踪财务自由进度"
      />

      <LayerCard>
        <LayerCard.Body className="min-h-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold">
                {summary.isFree ? "已实现财务自由" : "尚未实现财务自由"}
              </h3>
              <p className="text-basalt-muted-foreground text-sm tabular-nums">
                被动收入覆盖支出的 {summary.freedomRatio.toFixed(1)}%
              </p>
            </div>
            <Badge tone={summary.isFree ? "success" : "warning"} className="text-sm tabular-nums">
              {summary.isFree
                ? `盈余 ${formatCurrencyFull(Math.abs(summary.freedomGap))}`
                : `缺口 ${formatCurrencyFull(summary.freedomGap)}`}
            </Badge>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm tabular-nums">
              <span>被动收入: {formatCurrencyFull(passiveIncome)}</span>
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <IncomeCategoryCard
          title={`主动收入 (${formatCurrencyFull(activeIncome)})`}
          description="工资、劳务等需要投入时间的收入"
          emptyText="暂无主动收入分类配置"
          icon={Briefcase}
          iconClass="text-basalt-primary"
          items={activeByCategoryList}
        />
        <IncomeCategoryCard
          title={`被动收入 (${formatCurrencyFull(passiveIncome)})`}
          description="投资理财、股息、租金等不需要主动工作的收入"
          emptyText="暂无被动收入记录"
          icon={Coins}
          iconClass="text-basalt-success"
          items={passiveByCategoryList}
        />
      </div>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground flex items-center gap-2 text-base font-semibold leading-none tracking-tight">
            <Lightbulb className="size-5" />
            假设场景分析
          </h3>
          <p className="text-basalt-muted-foreground text-sm">
            调整滑块探索不同情境下的财务自由可能性
          </p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <Tabs defaultValue="reduce" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="reduce">削减支出</TabsTrigger>
              <TabsTrigger value="increase">增加被动收入</TabsTrigger>
            </TabsList>

            <TabsContent value="reduce" className="space-y-4 pt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span>削减支出比例</span>
                  <span className="font-medium tabular-nums">{reductionPct}%</span>
                </div>
                <Slider
                  aria-label="削减支出比例"
                  min={0}
                  max={80}
                  step={5}
                  value={[reductionPct]}
                  onValueChange={([value]) => setReductionPct(value ?? 0)}
                />
              </div>
              <div className="bg-basalt-muted/40 space-y-2.5 rounded-lg p-4 text-sm tabular-nums">
                <div className="flex justify-between">
                  <span>调整后支出:</span>
                  <span className="font-medium">
                    {formatCurrencyFull(reduceScenario.currentValue)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>被动收入:</span>
                  <span className="font-medium">{formatCurrencyFull(passiveIncome)}</span>
                </div>
                <Meter
                  hideValue
                  value={Math.min(reduceScenario.percentage, 100)}
                  tone={reduceScenario.isAchieved ? "success" : "auto"}
                  size="lg"
                  aria-label="削减支出后的财务自由率"
                />
                <Badge tone={reduceScenario.isAchieved ? "success" : "danger"}>
                  {reduceScenario.isAchieved
                    ? "可实现财务自由"
                    : `还差 ${formatCurrencyFull(Math.abs(reduceScenario.gap))}`}
                </Badge>
              </div>
            </TabsContent>

            <TabsContent value="increase" className="space-y-4 pt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span>增加被动收入比例</span>
                  <span className="font-medium tabular-nums">{increasePct}%</span>
                </div>
                <Slider
                  aria-label="增加被动收入比例"
                  min={0}
                  max={500}
                  step={10}
                  value={[increasePct]}
                  onValueChange={([value]) => setIncreasePct(value ?? 0)}
                />
              </div>
              <div className="bg-basalt-muted/40 space-y-2.5 rounded-lg p-4 text-sm tabular-nums">
                <div className="flex justify-between">
                  <span>总支出:</span>
                  <span className="font-medium">{formatCurrencyFull(totalExpense)}</span>
                </div>
                <div className="flex justify-between">
                  <span>预计被动收入:</span>
                  <span className="font-medium">
                    {formatCurrencyFull(increaseScenario.targetValue)}
                  </span>
                </div>
                <Meter
                  hideValue
                  value={Math.min(increaseScenario.percentage, 100)}
                  tone={increaseScenario.isAchieved ? "success" : "auto"}
                  size="lg"
                  aria-label="增加被动收入后的财务自由率"
                />
                <Badge tone={increaseScenario.isAchieved ? "success" : "danger"}>
                  {increaseScenario.isAchieved
                    ? "可实现财务自由"
                    : `还差 ${formatCurrencyFull(Math.abs(increaseScenario.gap))}`}
                </Badge>
              </div>
            </TabsContent>
          </Tabs>
        </LayerCard.Body>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-base font-semibold leading-none tracking-tight">
            财务自由小贴士
          </h3>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <ul className="text-basalt-muted-foreground list-disc space-y-2 pl-5 text-sm">
            <li>财务自由的核心：被动收入 ≥ 生活支出</li>
            <li>先积累本金，再追求被动收入的增长</li>
            <li>控制支出增长比提高收入更容易实现</li>
            <li>多元化被动收入来源，降低单一风险</li>
            <li>定期审视主动收入分类配置，确保分析准确</li>
          </ul>
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
