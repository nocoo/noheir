import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  AlertCircle,
  CheckCircle2,
  HeartPulse,
  Info,
  PiggyBank,
  Shield,
  Target,
  TrendingUp,
  XCircle,
  Zap,
} from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { SectionCard } from "@/components/shared/ui-primitives";
import {
  buildFinancialHealthResult,
  buildSafeMonthlyData,
  buildSafeTotalIncome,
} from "@/domain/dashboard/financial-health";
import { financeApi } from "@/lib/finance-api";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";

export interface FinancialHealthLoaderData {
  healthResult: ReturnType<typeof buildFinancialHealthResult>;
  monthlyData: ReturnType<typeof buildSafeMonthlyData>;
}

export async function financialHealthLoader({
  request,
}: {
  request: Request;
}): Promise<FinancialHealthLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const [summary, transactions, preferences] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    loadCnyTransactions(selectedYear),
    financeApi.getFinancialPreferences(),
  ]);
  const monthlyData = buildSafeMonthlyData(summaryToMonthlyData(summary.months));
  return {
    healthResult: buildFinancialHealthResult(
      transactions,
      monthlyData,
      buildSafeTotalIncome(summary.totals.income / 100),
      preferences.data.fixedExpenseCategories,
    ),
    monthlyData,
  };
}

const GRADE_STYLE: Record<
  string,
  { text: string; tone: "success" | "info" | "warning" | "danger" }
> = {
  "A+": { text: "text-basalt-success", tone: "success" },
  A: { text: "text-basalt-primary", tone: "info" },
  B: { text: "text-basalt-primary", tone: "info" },
  C: { text: "text-basalt-warning", tone: "warning" },
  D: { text: "text-basalt-destructive", tone: "danger" },
};
const DIMENSIONS = [
  {
    key: "growth" as const,
    name: "成长性",
    icon: TrendingUp,
    max: 20,
    tips: [
      "支出增长快于收入，需要调整消费结构。",
      "收入增速尚可，但需关注支出增长趋势。",
      "收入增长势头良好，继续保持！",
    ],
  },
  {
    key: "rigidity" as const,
    name: "刚性",
    icon: Shield,
    max: 25,
    tips: [
      "固定开支占比过高，灵活度不足，建议重新审视必要支出。",
      "固定支出占比偏高，建议优化订阅和固定合同。",
      "固定开支控制优秀，弹性空间充足。",
    ],
  },
  {
    key: "quality" as const,
    name: "质量",
    icon: Target,
    max: 15,
    tips: [
      "收入过于依赖单一来源，风险较大。",
      "收入来源较集中，建议拓展副业或投资收入。",
      "收入来源多元化，抗风险能力强。",
    ],
  },
  {
    key: "resilience" as const,
    name: "韧性",
    icon: Zap,
    max: 20,
    tips: [
      "现金流波动大，多个月份出现赤字。",
      "偶有现金流压力，建议建立应急储备。",
      "现金流稳定，安全边际充足。",
    ],
  },
  {
    key: "savings" as const,
    name: "储蓄力",
    icon: PiggyBank,
    max: 20,
    tips: [
      "储蓄率过低或为负，建议优先保障基本储蓄。",
      "储蓄率一般，建议制定明确的储蓄目标。",
      "储蓄能力突出，财富积累良性循环。",
    ],
  },
] as const;

export default function FinancialHealthPage() {
  const { healthResult, monthlyData } = useLoaderData<FinancialHealthLoaderData>();
  const { totalScore, maxScore, grade, dimensions } = healthResult;
  const style = GRADE_STYLE[grade] ?? { text: "text-basalt-destructive", tone: "danger" as const };
  const pctTotal = (totalScore / maxScore) * 100;
  const StatusIcon = pctTotal >= 80 ? CheckCircle2 : pctTotal >= 60 ? AlertCircle : XCircle;
  const radarData = DIMENSIONS.map((d) => ({
    dimension: d.name,
    score: dimensions[d.key].score,
    fullMark: d.max,
  }));

  return (
    <div className="space-y-basalt-layout">
      <PageHeader title="财务健康分析" description="5维度反脆弱评估体系" />

      <LayerCard>
        <LayerCard.Body className="flex items-center gap-5">
          <HeartPulse className={cn("size-10 shrink-0", style.text)} />
          <div className="flex-1">
            <h3 className="text-basalt-lg font-semibold">综合评分</h3>
            <p className="mt-1 text-basalt-sm text-basalt-muted-foreground">
              基于 {monthlyData.length} 个月数据评估
            </p>
          </div>
          <div className="flex items-center gap-3">
            <StatusIcon className={cn("size-7", style.text)} />
            <div className="text-right tabular-nums">
              <p className={cn("font-display text-3xl font-bold", style.text)}>
                {totalScore}
                <span className="text-basalt-lg font-normal text-basalt-muted-foreground">
                  /{maxScore}
                </span>
              </p>
              <Badge tone={style.tone}>等级 {grade}</Badge>
            </div>
          </div>
        </LayerCard.Body>
      </LayerCard>

      <SectionCard title="财务健康雷达图" description="5维度综合评估，凹陷处代表短板">
        <div className="h-[380px]">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={radarData}>
              <PolarGrid />
              <PolarAngleAxis dataKey="dimension" tick={{ fontSize: 13, fontWeight: 500 }} />
              <PolarRadiusAxis angle={90} domain={[0, "auto"]} />
              <Tooltip
                content={({ active, payload }) => {
                  const data = active
                    ? (payload?.[0]?.payload as
                        | { dimension: string; score: number; fullMark: number }
                        | undefined)
                    : undefined;
                  return data ? (
                    <ChartTooltip
                      className="text-basalt-sm tabular-nums"
                      style={{ maxWidth: "none" }}
                    >
                      <p className="font-medium">{data.dimension}</p>
                      <p className="text-basalt-muted-foreground">
                        {data.score} / {data.fullMark} 分
                      </p>
                    </ChartTooltip>
                  ) : null;
                }}
              />
              <Radar
                name="得分"
                dataKey="score"
                stroke="hsl(var(--chart-1))"
                fill="hsl(var(--chart-1))"
                fillOpacity={0.3}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {DIMENSIONS.map((dim) => {
          const result = dimensions[dim.key];
          const pct = (result.score / result.maxScore) * 100;
          const level = pct >= 80 ? 2 : pct >= 50 ? 1 : 0;
          const tone = level === 2 ? "success" : level === 1 ? "warning" : "danger";
          const iconClass =
            level === 2
              ? "text-basalt-success"
              : level === 1
                ? "text-basalt-warning"
                : "text-basalt-destructive";
          const Icon = dim.icon;
          return (
            <SectionCard
              key={dim.key}
              title={
                <>
                  <Icon className={cn("size-5", iconClass)} />
                  {dim.name}
                </>
              }
              actions={
                <span className="text-basalt-sm font-medium text-basalt-muted-foreground tabular-nums">
                  {result.score}/{result.maxScore}
                </span>
              }
              headerClassName="pb-2"
              bodyClassName="space-y-3"
            >
              <Meter hideValue value={pct} tone={tone} size="lg" aria-label={`${dim.name}评分`} />
              <div className="flex items-center gap-2">
                <Badge tone={tone}>{level === 2 ? "优秀" : level === 1 ? "一般" : "需改善"}</Badge>
                <span className="text-basalt-sm text-basalt-muted-foreground">
                  {result.details.interpretation}
                </span>
              </div>
              <LayerCard.Well className="flex items-start gap-2 p-3">
                <Info className="mt-0.5 size-4 shrink-0 text-basalt-muted-foreground" />
                <p className="text-basalt-xs text-basalt-muted-foreground">{dim.tips[level]}</p>
              </LayerCard.Well>
            </SectionCard>
          );
        })}
      </div>
    </div>
  );
}
