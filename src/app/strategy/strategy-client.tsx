import { ResponsiveSunburst } from "@nivo/sunburst";
import { LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Compass, Layers, Lightbulb } from "@nocoo/basalt/icons";
import type { SunburstData } from "@/domain/assets/strategy-sunburst";
import { formatCurrencyFull } from "@/lib/chart-config";
import {
  chartVar,
  getCurrencyToken,
  shadeChartColor,
  stableHash,
  VIVID_COLOR_INDICES,
} from "@/lib/palette";

interface StrategyClientProps {
  hierarchy: SunburstData;
  totalAmount: number;
}

function strategyToken(paletteIndex: number): string {
  return `chart-${VIVID_COLOR_INDICES[paletteIndex % VIVID_COLOR_INDICES.length]}`;
}

function productShadeDelta(name: string): number {
  const h = stableHash(name);
  return ((h >> 4) & 1 ? 1 : -1) * (3 + (h % 10));
}

function colorForNode(node: {
  depth: number;
  data: SunburstData;
  parent?: { data: SunburstData };
}): string {
  if (node.depth === 1) {
    return chartVar(getCurrencyToken(node.data.currencyCode ?? node.data.name));
  }
  if (node.depth === 2) return chartVar(strategyToken(node.data.paletteIndex ?? 0));
  return shadeChartColor(
    strategyToken(node.parent?.data.paletteIndex ?? 0),
    productShadeDelta(node.data.name),
  );
}

export function StrategyClient({ hierarchy, totalAmount }: StrategyClientProps) {
  const hasData = (hierarchy.children?.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Layers className="text-basalt-primary size-6" />
            策略透视
          </span>
        }
        description={
          <>
            从币种 → 策略 → 产品的层级视角，识别集中度风险
            {totalAmount > 0 && ` · 总计 ${formatCurrencyFull(totalAmount)}`}
          </>
        }
      />

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-lg font-semibold leading-none tracking-tight">
            资产配置结构
          </h3>
          <p className="text-basalt-muted-foreground text-sm">内圈币种 → 中圈策略 → 外圈产品</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="h-[580px]">
            {hasData ? (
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
                tooltip={({ data, value }) => {
                  const pct = totalAmount > 0 ? ((value / totalAmount) * 100).toFixed(2) : "0.00";
                  return (
                    <ChartTooltip
                      className="text-basalt-sm tabular-nums"
                      style={{ maxWidth: "none" }}
                    >
                      <p className="mb-1 font-medium">{data.name}</p>
                      <p className="text-basalt-muted-foreground">
                        金额: {formatCurrencyFull(value)}
                      </p>
                      <p className="text-basalt-muted-foreground">占比: {pct}%</p>
                    </ChartTooltip>
                  );
                }}
              />
            ) : (
              <Empty icon={<Layers className="size-8" />} title="暂无策略配置数据" />
            )}
          </div>
        </LayerCard.Body>
      </LayerCard>

      <div className="grid gap-4 md:grid-cols-2">
        <LayerCard>
          <LayerCard.Body className="min-h-0 flex-1 space-y-2">
            <h3 className="flex items-center gap-2 font-semibold">
              <Lightbulb className="text-basalt-primary size-4" />
              透视价值
            </h3>
            <ul className="text-basalt-muted-foreground list-disc space-y-1 pl-5 text-sm">
              <li>识别单一渠道或产品过度集中</li>
              <li>评估外币资产配置占比</li>
              <li>检查各策略资金分布均衡性</li>
              <li>发现“产品名称不同但实际同类”的情况</li>
            </ul>
          </LayerCard.Body>
        </LayerCard>

        <LayerCard>
          <LayerCard.Body className="min-h-0 flex-1 space-y-2">
            <h3 className="flex items-center gap-2 font-semibold">
              <Compass className="text-basalt-primary size-4" />
              使用指南
            </h3>
            <ul className="text-basalt-muted-foreground list-disc space-y-1 pl-5 text-sm">
              <li>
                <strong>内圈</strong>：币种分类（人民币 / 美元 / 港币）
              </li>
              <li>
                <strong>中圈</strong>：投资策略
              </li>
              <li>
                <strong>外圈</strong>：具体产品
              </li>
              <li>
                <strong>面积</strong>：代表资金量大小，悬停查看金额和占比
              </li>
            </ul>
          </LayerCard.Body>
        </LayerCard>
      </div>
    </div>
  );
}
