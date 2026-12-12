import { Button, LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import { BarChart3, Clock, Percent, PiggyBank, X } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { StatCard } from "@/components/shared/stat-card";
import {
  buildAvailabilityDistribution,
  buildCurrencyDistribution,
  buildIdleUnits,
  buildStatusDistribution,
  buildTotalAssetsAll,
  buildTotalAssetsByCurrency,
} from "@/domain/assets/capital-dashboard";
import type { UnitDisplayInfo } from "@/domain/types";
import { CURRENCIES, STRATEGIES, TACTICS, UNIT_STATUSES } from "@/lib/capital-enums";
import { formatCurrencyFull } from "@/lib/chart-config";
import { CHART_COLORS, chart } from "@/lib/palette";

interface DistributionItem {
  name: string;
  value: number;
  percentage: number;
}

const PIE_COLORS = [...CHART_COLORS.slice(0, 5), chart.steel];

function DistributionPie({
  title,
  description,
  data,
}: {
  title: string;
  description: string;
  data: DistributionItem[];
}) {
  return (
    <LayerCard>
      <LayerCard.Header className="flex-col items-stretch gap-1 pb-2">
        <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
          {title}
        </h3>
        <p className="text-basalt-xs text-basalt-muted-foreground">{description}</p>
      </LayerCard.Header>
      <LayerCard.Body className="min-h-0 flex-1 space-y-2 pb-3">
        <div className="h-[180px]">
          {data.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={70}
                  innerRadius={38}
                  paddingAngle={2}
                  isAnimationActive={false}
                >
                  {data.map((entry, i) => (
                    <Cell
                      key={entry.name}
                      fill={PIE_COLORS[i % PIE_COLORS.length] ?? chart.steel}
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    const d = active
                      ? (payload?.[0]?.payload as DistributionItem | undefined)
                      : undefined;
                    if (!d) return null;
                    return (
                      <ChartTooltip className="text-basalt-sm" style={{ maxWidth: "none" }}>
                        <p className="font-medium">{d.name}</p>
                        <p className="text-basalt-muted-foreground tabular-nums">
                          {formatCurrencyFull(d.value)} ({d.percentage.toFixed(1)}%)
                        </p>
                      </ChartTooltip>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-basalt-sm text-basalt-muted-foreground">
              暂无数据
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {data.map((item, i) => (
            <div key={item.name} className="flex items-center gap-1.5 text-basalt-xs">
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] ?? chart.steel }}
              />
              <span className="text-basalt-muted-foreground">{item.name}</span>
              <span className="font-medium tabular-nums">{item.percentage.toFixed(0)}%</span>
            </div>
          ))}
        </div>
      </LayerCard.Body>
    </LayerCard>
  );
}

export function CapitalDashboardClient({
  units,
  deploymentRate,
}: {
  units: UnitDisplayInfo[];
  deploymentRate: number;
}) {
  const [filters, setFilters] = useState({
    status: "all",
    strategy: "all",
    tactics: "all",
    currency: "all",
  });
  const activeFilterCount = Object.values(filters).filter((v) => v !== "all").length;

  const { filteredUnits, totalsByCurrency, totalAll, idleUnits, distributions } = useMemo(() => {
    const filtered = units.filter(
      (u) =>
        (filters.status === "all" || u.status === filters.status) &&
        (filters.strategy === "all" || u.strategy === filters.strategy) &&
        (filters.tactics === "all" || u.tactics === filters.tactics) &&
        (filters.currency === "all" || u.currency === filters.currency),
    );
    const cnyUnits = filtered.filter((u) => u.currency === "CNY");
    const totals = buildTotalAssetsByCurrency(filtered);
    const total = buildTotalAssetsAll(buildTotalAssetsByCurrency(cnyUnits));
    return {
      filteredUnits: filtered,
      totalsByCurrency: totals,
      totalAll: total,
      idleUnits: buildIdleUnits(cnyUnits),
      distributions: [
        {
          title: "币种分布",
          description: "CNY 资产配置；其他币种金额单独列示",
          data: buildCurrencyDistribution(cnyUnits, total).map((d) => ({
            name: d.currency,
            value: d.amount,
            percentage: d.percentage,
          })),
        },
        {
          title: "状态分布",
          description: "CNY 按单位状态的配置",
          data: buildStatusDistribution(cnyUnits, total).map((d) => ({
            name: d.status,
            value: d.amount,
            percentage: d.percentage,
          })),
        },
        {
          title: "可用性分布",
          description: "CNY 按可用时间的配置",
          data: buildAvailabilityDistribution(cnyUnits, total).map((d) => ({
            name: d.period,
            value: d.amount,
            percentage: d.percentage,
          })),
        },
      ],
    };
  }, [units, filters]);

  const idleFunds = idleUnits.reduce((sum, u) => sum + u.amount, 0);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <BarChart3 className="size-5 text-basalt-primary" />
            资本仪表盘
          </span>
        }
        description={
          <>
            资本配置总览与分布分析
            {activeFilterCount > 0 && (
              <span className="ml-2">
                ({filteredUnits.length} / {units.length} 个单位)
              </span>
            )}
          </>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["status", "状态", "全部状态", "w-[110px]", UNIT_STATUSES],
                ["strategy", "策略", "全部策略", "w-[110px]", STRATEGIES],
                ["tactics", "战术", "全部战术", "w-[110px]", TACTICS],
                ["currency", "币种", "全部币种", "w-[96px]", CURRENCIES],
              ] as const
            ).map(([key, placeholder, allLabel, width, options]) => (
              <Select
                key={key}
                value={filters[key]}
                onValueChange={(v) => setFilters((f) => ({ ...f, [key]: v }))}
              >
                <SelectTrigger className={width}>
                  <SelectValue placeholder={placeholder} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{allLabel}</SelectItem>
                  {options.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
            {activeFilterCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setFilters({ status: "all", strategy: "all", tactics: "all", currency: "all" })
                }
              >
                <X className="mr-1 size-3" />
                清除 ({activeFilterCount})
              </Button>
            )}
          </div>
        }
      />

      <StatGrid columns={4}>
        <StatCard
          title="CNY 总资产"
          value={formatCurrencyFull(totalAll)}
          icon={BarChart3}
          variant="primary"
        />
        <StatCard
          title="配置率"
          value={`${deploymentRate.toFixed(1)}%`}
          icon={Percent}
          variant="income"
        />
        <StatCard
          title="CNY 闲置资金"
          value={formatCurrencyFull(idleFunds)}
          icon={PiggyBank}
          variant="expense"
        />
        <StatCard title="闲置单位" value={`${idleUnits.length}个`} icon={Clock} variant="warning" />
      </StatGrid>

      {Object.keys(totalsByCurrency).length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {Object.entries(totalsByCurrency).map(([currency, amount]) => (
            <LayerCard key={currency}>
              <LayerCard.Body className="flex items-center justify-between py-3">
                <span className="font-mono text-basalt-sm text-basalt-muted-foreground">
                  {currency}
                </span>
                <span className="font-display text-basalt-base font-semibold text-basalt-foreground tabular-nums">
                  {currency}{" "}
                  {amount.toLocaleString("zh-CN", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </LayerCard.Body>
            </LayerCard>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {distributions.map((dist) => (
          <DistributionPie
            key={dist.title}
            title={dist.title}
            description={dist.description}
            data={dist.data}
          />
        ))}
      </div>
    </div>
  );
}
