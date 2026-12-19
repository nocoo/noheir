import { Button } from "@nocoo/basalt";
import {
  chartAxis,
  ChartFrame,
  ChartTooltip,
  ChartTooltipDivider,
  ChartTooltipRow,
  ChartTooltipSummary,
} from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceArea,
  ResponsiveContainer,
  Sankey,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { formatCompactMoney, formatMoney } from "@/lib/chart-config";
import type {
  SankeyLink,
  SankeyNode,
  TreemapGroup,
  TreemapLeaf,
  YieldLockBubble,
} from "@/lib/chart-transforms";
import { chart, getChartColor, strategyColor } from "@/lib/palette";

export interface RankedBarItem {
  name: string;
  value: number;
  percentage: number;
  sublabel?: string;
}

export function RankedBarPanel({
  ariaLabel,
  summary,
  data,
  currency = "CNY",
  selectedName,
  onSelect,
  singleColor,
  height = "h-basalt-72 w-full",
}: {
  ariaLabel: string;
  summary?: ReactNode;
  data: RankedBarItem[];
  currency?: string;
  selectedName?: string | null;
  onSelect?: (name: string) => void;
  singleColor?: string;
  height?: string;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-basalt-64 items-center justify-center">
        <Empty title="暂无分布数据" />
      </div>
    );
  }
  return (
    <div>
      <ChartFrame ariaLabel={ariaLabel} size={height} {...(summary ? { summary } : {})}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 8, right: 20, bottom: 8, left: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              horizontal={false}
              className="stroke-basalt-border/50"
            />
            <XAxis
              type="number"
              tick={{ fontSize: 12, fill: chartAxis }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: number) => formatCompactMoney(v, currency)}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={92}
              tick={{ fontSize: 12, fill: chartAxis }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: "hsl(var(--basalt-muted) / 0.35)" }}
              content={({ active, payload }) => {
                const item = active
                  ? (payload?.[0]?.payload as RankedBarItem | undefined)
                  : undefined;
                if (!item) return null;
                return (
                  <ChartTooltip>
                    <p className="mb-1 text-basalt-sm font-semibold">{item.name}</p>
                    <ChartTooltipRow
                      label="金额"
                      color={singleColor ?? getChartColor(0)}
                      value={formatMoney(item.value, currency)}
                    />
                    <ChartTooltipRow
                      label="占比"
                      hideIndicator
                      value={`${item.percentage.toFixed(1)}%`}
                    />
                  </ChartTooltip>
                );
              }}
            />
            <Bar
              dataKey="value"
              radius={[0, 4, 4, 0]}
              isAnimationActive={false}
              {...(onSelect ? { className: "cursor-pointer" } : {})}
              onClick={(barData: { name?: string | undefined }) => {
                if (onSelect && barData?.name) onSelect(barData.name);
              }}
            >
              {data.map((entry, i) => {
                const baseColor = singleColor ?? getChartColor(i);
                const dimmed = selectedName != null && selectedName !== entry.name;
                return (
                  <Cell key={entry.name} fill={baseColor} fillOpacity={dimmed ? 0.35 : 0.92} />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartFrame>
      {onSelect && (
        <fieldset className="sr-only focus-within:not-sr-only focus-within:m-0 focus-within:mt-2 focus-within:flex focus-within:flex-wrap focus-within:gap-1.5 focus-within:rounded-basalt-md focus-within:border focus-within:border-basalt-border focus-within:bg-basalt-secondary/60 focus-within:p-2">
          <legend className="sr-only">{ariaLabel} 维度筛选键盘操作</legend>
          {data.map((item) => {
            const pressed = selectedName === item.name;
            return (
              <Button
                key={item.name}
                type="button"
                variant={pressed ? "secondary" : "outline"}
                size="sm"
                aria-pressed={pressed}
                onClick={() => onSelect(item.name)}
                className="h-7 px-2 text-basalt-xs tabular-nums"
              >
                {item.name} · {formatCompactMoney(item.value, currency)} (
                {item.percentage.toFixed(1)}%)
              </Button>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

interface SankeyNodeShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: SankeyNode & { value?: number };
}

function SankeyNodeShape({ x = 0, y = 0, width = 10, height = 10, payload }: SankeyNodeShapeProps) {
  const layer = payload?.layer ?? 0;
  const fill = getChartColor(layer);
  const isRight = layer === 2;
  const labelX = isRight ? x - 6 : x + width + 6;
  const anchor = isRight ? "end" : "start";
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={Math.max(height, 4)}
        rx={3}
        fill={fill}
        fillOpacity={0.9}
      />
      {height >= 12 && payload?.label && (
        <text
          x={labelX}
          y={y + height / 2}
          dy="0.35em"
          textAnchor={anchor}
          fontSize={12}
          fill="hsl(var(--basalt-foreground))"
        >
          {payload.label}
        </text>
      )}
    </g>
  );
}

export function FlowSankeyChart({
  ariaLabel,
  summary,
  nodes,
  links,
  total,
  currency = "CNY",
}: {
  ariaLabel: string;
  summary?: ReactNode;
  nodes: SankeyNode[];
  links: SankeyLink[];
  total: number;
  currency?: string;
}) {
  if (nodes.length === 0 || links.length === 0) {
    return (
      <div className="flex h-basalt-64 items-center justify-center">
        <Empty title="暂无资金流向数据" description="当前条件下无可展示的账户至分类流向" />
      </div>
    );
  }
  return (
    <ChartFrame ariaLabel={ariaLabel} size="h-basalt-96 w-full" {...(summary ? { summary } : {})}>
      <ResponsiveContainer width="100%" height="100%">
        <Sankey
          data={{ nodes, links }}
          nodeWidth={10}
          nodePadding={14}
          margin={{ top: 12, right: 108, bottom: 12, left: 108 }}
          node={<SankeyNodeShape />}
          link={{ stroke: chart.primary, strokeOpacity: 0.25 }}
        >
          <Tooltip
            content={({ active, payload }) => {
              const p = active
                ? (payload?.[0]?.payload as
                    | {
                        label?: string;
                        value?: number;
                        source?: SankeyNode;
                        target?: SankeyNode;
                      }
                    | undefined)
                : undefined;
              if (!p || p.value == null) return null;
              const pct = total > 0 ? (p.value / total) * 100 : 0;
              const heading =
                p.source && p.target
                  ? `${p.source.label} → ${p.target.label}`
                  : (p.label ?? "资金节点");
              return (
                <ChartTooltip>
                  <p className="mb-1 text-basalt-sm font-semibold">{heading}</p>
                  <ChartTooltipRow label="金额" value={formatMoney(p.value, currency)} />
                  <ChartTooltipRow label="占比" hideIndicator value={`${pct.toFixed(1)}%`} />
                </ChartTooltip>
              );
            }}
          />
        </Sankey>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

interface TreemapTileProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  depth?: number;
  name?: string;
  strategy?: string;
  size?: number;
  share?: number;
  annualReturnRate?: number | null;
  currency?: string;
}

function TreemapTile(props: TreemapTileProps) {
  const {
    x = 0,
    y = 0,
    width = 0,
    height = 0,
    depth = 0,
    name = "",
    strategy = "",
    size = 0,
    share = 0,
    annualReturnRate = null,
    currency = "CNY",
  } = props;
  if (depth !== 2 || width < 4 || height < 4) return null;
  const fill = strategyColor(strategy || name);
  const showTitle = width >= 72 && height >= 36;
  const showMeta = width >= 104 && height >= 56;
  const yieldText = annualReturnRate != null ? ` · ${(annualReturnRate * 100).toFixed(2)}%` : "";

  return (
    <g>
      <rect
        x={x + 1.5}
        y={y + 1.5}
        width={Math.max(width - 3, 1)}
        height={Math.max(height - 3, 1)}
        rx={6}
        fill={fill}
        fillOpacity={0.84}
        stroke="hsl(var(--basalt-card))"
        strokeWidth={1.5}
      />
      {showTitle && (
        <text
          x={x + 10}
          y={y + 20}
          fill="#111111"
          stroke="none"
          fontSize={12}
          fontWeight={600}
          className="pointer-events-none select-none"
        >
          {name.length > Math.floor(width / 11)
            ? `${name.slice(0, Math.max(3, Math.floor(width / 11) - 1))}…`
            : name}
        </text>
      )}
      {showMeta && (
        <>
          <text
            x={x + 10}
            y={y + 38}
            fill="#141414"
            stroke="none"
            fontSize={11}
            className="pointer-events-none select-none tabular-nums"
          >
            {formatCompactMoney(size, currency)} ({share.toFixed(1)}%)
          </text>
          <text
            x={x + 10}
            y={y + 54}
            fill="#141414"
            stroke="none"
            fontSize={11}
            className="pointer-events-none select-none tabular-nums"
          >
            {strategy}
            {yieldText}
          </text>
        </>
      )}
    </g>
  );
}

export function PortfolioTreemap({
  ariaLabel,
  summary,
  groups,
  currency = "CNY",
}: {
  ariaLabel: string;
  summary?: ReactNode;
  groups: TreemapGroup[];
  currency?: string;
}) {
  if (groups.length === 0) {
    return (
      <div className="flex h-basalt-64 items-center justify-center">
        <Empty title="暂无资产配置数据" description="新增已成立资金单元后即可查看策略与产品结构" />
      </div>
    );
  }
  return (
    <ChartFrame ariaLabel={ariaLabel} size="h-basalt-96 w-full" {...(summary ? { summary } : {})}>
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={groups}
          dataKey="size"
          aspectRatio={4 / 3}
          stroke="hsl(var(--basalt-card))"
          content={<TreemapTile />}
          isAnimationActive={false}
        >
          <Tooltip
            content={({ active, payload }) => {
              const leaf = active ? (payload?.[0]?.payload as TreemapLeaf | undefined) : undefined;
              if (!leaf || typeof leaf.size !== "number") return null;
              return (
                <ChartTooltip>
                  <p className="mb-1 text-basalt-sm font-semibold">{leaf.name}</p>
                  <ChartTooltipRow
                    label="策略"
                    color={strategyColor(leaf.strategy)}
                    value={leaf.strategy}
                  />
                  <ChartTooltipRow
                    label="规模"
                    hideIndicator
                    value={formatMoney(leaf.size, currency)}
                  />
                  <ChartTooltipRow label="占比" hideIndicator value={`${leaf.share.toFixed(1)}%`} />
                  <ChartTooltipRow label="单元数" hideIndicator value={`${leaf.unitCount} 个`} />
                  {leaf.annualReturnRate != null && (
                    <ChartTooltipRow
                      label="预期年化"
                      hideIndicator
                      value={`${(leaf.annualReturnRate * 100).toFixed(2)}%`}
                    />
                  )}
                </ChartTooltip>
              );
            }}
          />
        </Treemap>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function YieldLockBubbleChart({
  ariaLabel,
  summary,
  bubbles,
  minReturnRate,
  maxReturnRate,
}: {
  ariaLabel: string;
  summary?: ReactNode;
  bubbles: YieldLockBubble[];
  minReturnRate?: number;
  maxReturnRate?: number;
}) {
  if (bubbles.length === 0) {
    return (
      <div className="flex h-basalt-64 items-center justify-center">
        <Empty
          title="暂无可分析的产品收益率数据"
          description="为产品配置预期年化收益率后即可展示期限-收益分布"
        />
      </div>
    );
  }
  const categories = [...new Set(bubbles.map((b) => b.category))];
  const catColor = new Map(categories.map((c, i) => [c, getChartColor(i)]));
  const maxYield = Math.max(...bubbles.map((b) => b.yieldPct), maxReturnRate ?? 6) * 1.15;

  return (
    <ChartFrame
      ariaLabel={ariaLabel}
      size="h-basalt-72 w-full"
      {...(summary ? { summary } : {})}
      legend={
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2 text-basalt-sm text-basalt-muted-foreground">
          {categories.map((cat) => (
            <span key={cat} className="inline-flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: catColor.get(cat) }}
                aria-hidden="true"
              />
              {cat}
            </span>
          ))}
        </div>
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 16, right: 20, bottom: 12, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
          <XAxis
            type="number"
            dataKey="lockDays"
            name="锁定期"
            unit="天"
            tick={{ fontSize: 12, fill: chartAxis }}
            axisLine={{ stroke: "hsl(var(--basalt-border))" }}
            tickLine={false}
          />
          <YAxis
            type="number"
            dataKey="yieldPct"
            name="预期年化"
            unit="%"
            domain={[0, Math.ceil(maxYield)]}
            tick={{ fontSize: 12, fill: chartAxis }}
            axisLine={false}
            tickLine={false}
          />
          <ZAxis type="number" dataKey="aum" range={[70, 520]} name="资金规模" />
          {minReturnRate != null && maxReturnRate != null && (
            <ReferenceArea
              y1={minReturnRate}
              y2={maxReturnRate}
              fill={chart.green}
              fillOpacity={0.1}
              label={{
                value: `目标区间 ${minReturnRate}%–${maxReturnRate}%`,
                position: "insideTopRight",
                fontSize: 11,
                fill: chartAxis,
              }}
            />
          )}
          <Tooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const item = active
                ? (payload?.[0]?.payload as YieldLockBubble | undefined)
                : undefined;
              if (!item) return null;
              return (
                <ChartTooltip>
                  <p className="mb-1 text-basalt-sm font-semibold">{item.name}</p>
                  <ChartTooltipRow
                    label="类别"
                    color={catColor.get(item.category) ?? chart.primary}
                    value={`${item.category} · ${item.channel}`}
                  />
                  <ChartTooltipRow label="锁定期" hideIndicator value={`${item.lockDays} 天`} />
                  <ChartTooltipRow
                    label="预期年化"
                    hideIndicator
                    value={`${item.yieldPct.toFixed(2)}%`}
                  />
                  <ChartTooltipDivider />
                  <ChartTooltipSummary
                    label={`在投规模 (${item.unitCount} 单元)`}
                    value={formatMoney(item.aum, item.currency)}
                  />
                </ChartTooltip>
              );
            }}
          />
          <Scatter data={bubbles} isAnimationActive={false}>
            {bubbles.map((b) => (
              <Cell
                key={b.id}
                fill={catColor.get(b.category) ?? chart.primary}
                fillOpacity={0.82}
              />
            ))}
          </Scatter>
        </ScatterChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
