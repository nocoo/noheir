import { ResponsiveSunburst } from "@nivo/sunburst";
import { LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Compass, Layers, Lightbulb } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import {
  buildStrategyHierarchy,
  buildTotalAmount,
  type SunburstData,
} from "@/domain/assets/strategy-sunburst";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { formatCurrencyFull } from "@/lib/chart-config";
import {
  chartVar,
  getCurrencyToken,
  shadeChartColor,
  stableHash,
  VIVID_COLOR_INDICES,
} from "@/lib/palette";
import { workerDbClient } from "@/lib/worker-db-client";

export interface StrategyLoaderData {
  hierarchy: SunburstData;
  totalAmount: number;
}

export async function strategyLoader(): Promise<StrategyLoaderData> {
  const result = await workerDbClient.listUnits({ with_products: true });
  const units = result.units
    .map((raw) => toUnitDisplayInfo(raw as Record<string, unknown>))
    .filter((unit) => unit.currency === "CNY");
  return {
    hierarchy: buildStrategyHierarchy(units, "全部资产"),
    totalAmount: buildTotalAmount(units),
  };
}

const strategyToken = (i: number) => `chart-${VIVID_COLOR_INDICES[i % VIVID_COLOR_INDICES.length]}`;
const colorForNode = (node: {
  depth: number;
  data: SunburstData;
  parent?: { data: SunburstData };
}) => {
  if (node.depth === 1) return chartVar(getCurrencyToken(node.data.currencyCode ?? node.data.name));
  if (node.depth === 2) return chartVar(strategyToken(node.data.paletteIndex ?? 0));
  const h = stableHash(node.data.name);
  return shadeChartColor(
    strategyToken(node.parent?.data.paletteIndex ?? 0),
    ((h >> 4) & 1 ? 1 : -1) * (3 + (h % 10)),
  );
};

const GUIDE_CARDS = [
  {
    title: "透视价值",
    icon: Lightbulb,
    items: [
      "识别单一渠道或产品过度集中",
      "评估外币资产配置占比",
      "检查各策略资金分布均衡性",
      "发现“产品名称不同但实际同类”的情况",
    ],
  },
  {
    title: "使用指南",
    icon: Compass,
    items: [
      "内圈：币种分类（人民币 / 美元 / 港币）",
      "中圈：投资策略",
      "外圈：具体产品",
      "面积：代表资金量大小，悬停查看金额和占比",
    ],
  },
];

export default function StrategyPage() {
  const { hierarchy, totalAmount } = useLoaderData<StrategyLoaderData>();

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Layers}>策略透视</PageTitle>}
        description={
          <>
            从币种 → 策略 → 产品的层级视角，识别集中度风险
            {totalAmount > 0 && ` · 总计 ${formatCurrencyFull(totalAmount)}`}
          </>
        }
      />

      <SectionCard title="资产配置结构" description="内圈币种 → 中圈策略 → 外圈产品">
        <div className="h-[580px]">
          {(hierarchy.children?.length ?? 0) > 0 ? (
            <ResponsiveSunburst<SunburstData>
              data={hierarchy}
              id="id"
              value="value"
              cornerRadius={2}
              borderColor="hsl(var(--basalt-card))"
              borderWidth={2}
              colors={colorForNode}
              inheritColorFromParent={false}
              enableArcLabels
              arcLabel={(d) => d.data.name}
              arcLabelsSkipAngle={12}
              arcLabelsTextColor="hsl(var(--basalt-foreground))"
              animate={false}
              tooltip={({ data, value }) => (
                <ChartTooltip className="text-basalt-sm tabular-nums" style={{ maxWidth: "none" }}>
                  <p className="mb-1 font-medium">{data.name}</p>
                  <p className="text-basalt-muted-foreground">金额: {formatCurrencyFull(value)}</p>
                  <p className="text-basalt-muted-foreground">
                    占比: {totalAmount > 0 ? ((value / totalAmount) * 100).toFixed(2) : "0.00"}%
                  </p>
                </ChartTooltip>
              )}
            />
          ) : (
            <Empty icon={<Layers className="size-8" />} title="暂无策略配置数据" />
          )}
        </div>
      </SectionCard>

      <div className="grid gap-4 md:grid-cols-2">
        {GUIDE_CARDS.map(({ title, icon: Icon, items }) => (
          <LayerCard key={title}>
            <LayerCard.Body className="min-h-0 flex-1 space-y-2">
              <h3 className="flex items-center gap-2 font-semibold">
                <Icon className="size-4 text-basalt-primary" />
                {title}
              </h3>
              <ul className="list-disc space-y-1 pl-5 text-basalt-sm text-basalt-muted-foreground">
                {items.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </LayerCard.Body>
          </LayerCard>
        ))}
      </div>
    </div>
  );
}
