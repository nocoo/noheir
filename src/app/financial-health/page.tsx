import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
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
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, Tooltip } from "recharts";
import { ChartBox, ChartTip, SectionCard } from "@/components/shared/ui-primitives";
import {
  buildActiveMonthlyData,
  buildFinancialHealthResult,
  buildSafeMonthlyData,
  buildSafeTotalIncome,
} from "@/domain/dashboard/metrics";
import { financeApi } from "@/lib/finance-api";
import { chart } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { loadCnyTransactions, resolveSelectedYear, summaryToMonthlyData } from "../loader-helpers";

export async function financialHealthLoader({ request }: { request: Request }) {
  const { selectedYear } = await resolveSelectedYear(request);
  const [summary, transactions, preferences] = await Promise.all([
    workerDbClient.getYearlySummary(selectedYear, "CNY"),
    loadCnyTransactions(selectedYear),
    financeApi.getFinancialPreferences(),
  ]);
  const monthlyData = buildSafeMonthlyData(summaryToMonthlyData(summary.months));
  const activeMonths = buildActiveMonthlyData(monthlyData);
  return {
    healthResult: buildFinancialHealthResult(
      transactions,
      activeMonths,
      buildSafeTotalIncome(summary.totals.income / 100),
      preferences.data.fixedExpenseCategories,
    ),
    monthlyData: activeMonths,
    hasData: transactions.length > 0 && activeMonths.length > 0,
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
const LEVELS = [
  ["需改善", "danger", "text-basalt-destructive"],
  ["一般", "warning", "text-basalt-warning"],
  ["优秀", "success", "text-basalt-success"],
] as const;
const DIMENSIONS = [
  [
    "growth",
    "成长性",
    TrendingUp,
    20,
    [
      "支出增长快于收入，需要调整消费结构。",
      "收入增速尚可，但需关注支出增长趋势。",
      "收入增长势头良好，继续保持！",
    ],
  ],
  [
    "rigidity",
    "刚性",
    Shield,
    25,
    [
      "固定开支占比过高，灵活度不足，建议重新审视必要支出。",
      "固定支出占比偏高，建议优化订阅和固定合同。",
      "固定开支控制优秀，弹性空间充足。",
    ],
  ],
  [
    "quality",
    "质量",
    Target,
    15,
    [
      "收入过于依赖单一来源，风险较大。",
      "收入来源较集中，建议拓展副业或投资收入。",
      "收入来源多元化，抗风险能力强。",
    ],
  ],
  [
    "resilience",
    "韧性",
    Zap,
    20,
    [
      "现金流波动大，多个月份出现赤字。",
      "偶有现金流压力，建议建立应急储备。",
      "现金流稳定，安全边际充足。",
    ],
  ],
  [
    "savings",
    "储蓄力",
    PiggyBank,
    20,
    [
      "储蓄率过低或为负，建议优先保障基本储蓄。",
      "储蓄率一般，建议制定明确的储蓄目标。",
      "储蓄能力突出，财富积累良性循环。",
    ],
  ],
] as const;

export default function FinancialHealthPage() {
  const { healthResult, monthlyData, hasData } = useLoaderData<typeof financialHealthLoader>();
  if (!hasData) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader title="财务健康分析" description="5维度反脆弱评估体系" />
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty
              title="暂无财务健康数据"
              description="导入该年份的收支记录后即可生成 5 维度评估"
            />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }
  const { totalScore, maxScore, grade, dimensions } = healthResult;
  const style = GRADE_STYLE[grade] ?? { text: "text-basalt-destructive", tone: "danger" as const };
  const pctTotal = (totalScore / maxScore) * 100;
  const StatusIcon = pctTotal >= 80 ? CheckCircle2 : pctTotal >= 60 ? AlertCircle : XCircle;
  const radarData = DIMENSIONS.map(([key, dimension, , fullMark]) => ({
    dimension,
    score: dimensions[key].score,
    fullMark,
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
              基于 {monthlyData.length} 个有数据月份评估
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
        <ChartBox height="h-[380px]">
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
                  <ChartTip>
                    <p className="font-medium">{data.dimension}</p>
                    <p className="text-basalt-muted-foreground">
                      {data.score} / {data.fullMark} 分
                    </p>
                  </ChartTip>
                ) : null;
              }}
            />
            <Radar
              name="得分"
              dataKey="score"
              stroke={chart.primary}
              fill={chart.primary}
              fillOpacity={0.3}
              strokeWidth={2}
              isAnimationActive={false}
            />
          </RadarChart>
        </ChartBox>
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {DIMENSIONS.map(([key, name, icon, , tips]) => {
          const result = dimensions[key];
          const pct = (result.score / result.maxScore) * 100;
          const level = pct >= 80 ? 2 : pct >= 50 ? 1 : 0;
          const [badgeLabel, tone, iconClass] = LEVELS[level];
          return (
            <SectionCard
              key={key}
              icon={icon}
              iconClassName={cn("size-5", iconClass)}
              title={name}
              actions={
                <span className="text-basalt-sm font-medium text-basalt-muted-foreground tabular-nums">
                  {result.score}/{result.maxScore}
                </span>
              }
              headerClassName="pb-2"
              bodyClassName="space-y-3"
            >
              <Meter hideValue value={pct} tone={tone} size="lg" aria-label={`${name}评分`} />
              <div className="flex items-center gap-2">
                <Badge tone={tone}>{badgeLabel}</Badge>
                <span className="text-basalt-sm text-basalt-muted-foreground">
                  {result.details.interpretation}
                </span>
              </div>
              <LayerCard.Well className="flex items-start gap-2 p-3">
                <Info className="mt-0.5 size-4 shrink-0 text-basalt-muted-foreground" />
                <p className="text-basalt-xs text-basalt-muted-foreground">{tips[level]}</p>
              </LayerCard.Well>
            </SectionCard>
          );
        })}
      </div>
    </div>
  );
}
