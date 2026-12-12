import { Button, LayerCard } from "@nocoo/basalt";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@nocoo/basalt/components/collapsible";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import {
  BarChart3,
  Calendar,
  ChevronDown,
  Droplets,
  ExternalLink,
  TrendingUp,
  Warehouse,
} from "@nocoo/basalt/icons";
import { useState } from "react";
import { Link } from "react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ProductBadge,
  StrategyBadge,
  TacticsBadge,
  UnitCodeBadge,
} from "@/components/shared/colored-badge";
import { StatCard } from "@/components/shared/stat-card";
import type { UpcomingUnit } from "@/domain/assets/liquidity-ladder";
import { formatCurrencyFull, formatCurrencyK, yAxisWidth } from "@/lib/chart-config";
import { strategyColor } from "@/lib/palette";
import { CAPITAL_TABLE_COLUMNS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";

export function LiquidityClient({
  chartData,
  strategies,
  total12m,
  avgMonth,
  peakMonth,
  peakAmount,
  upcomingUnits,
}: {
  chartData: Record<string, string | number>[];
  strategies: string[];
  total12m: number;
  avgMonth: number;
  peakMonth: string;
  peakAmount: number;
  upcomingUnits: UpcomingUnit[];
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const toggleMonth = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const unitsByMonth = new Map<string, { monthLabel: string; units: UpcomingUnit[] }>();
  for (const unit of upcomingUnits) {
    const entry = unitsByMonth.get(unit.monthKey) ?? { monthLabel: unit.monthLabel, units: [] };
    entry.units.push(unit);
    unitsByMonth.set(unit.monthKey, entry);
  }
  const sortedMonths = [...unitsByMonth.entries()].sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Droplets className="size-5 text-basalt-primary" />
            流动性阶梯
          </span>
        }
        description="未来24个月到期资金分布"
      />

      <StatGrid columns={4}>
        <StatCard
          title="12个月到期总额"
          value={formatCurrencyFull(total12m)}
          icon={TrendingUp}
          variant="income"
        />
        <StatCard
          title="月均到期"
          value={formatCurrencyFull(avgMonth)}
          icon={Calendar}
          variant="warning"
        />
        <StatCard title="峰值月份" value={peakMonth || "—"} icon={BarChart3} variant="primary" />
        <StatCard
          title="峰值金额"
          value={formatCurrencyFull(peakAmount)}
          icon={Droplets}
          variant="expense"
        />
      </StatGrid>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            到期时间分布
          </h3>
          <p className="text-basalt-xs text-basalt-muted-foreground">
            按策略分组的月度到期金额堆叠图
          </p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="h-[380px]">
            {chartData.length > 0 && strategies.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="month" fontSize={11} angle={-45} textAnchor="end" height={72} />
                  <YAxis width={yAxisWidth} tickFormatter={formatCurrencyK} fontSize={11} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      return (
                        <ChartTooltip className="text-basalt-sm" style={{ maxWidth: "none" }}>
                          <p className="mb-1 font-medium">{String(label ?? "")}</p>
                          {payload.map((entry) => (
                            <p
                              key={String(entry.name ?? "")}
                              className="text-basalt-muted-foreground tabular-nums"
                            >
                              <span
                                className="mr-1.5 inline-block size-2 rounded-full"
                                style={{ backgroundColor: String(entry.color ?? "") }}
                              />
                              {String(entry.name ?? "")}:{" "}
                              {formatCurrencyFull(Number(entry.value ?? 0))}
                            </p>
                          ))}
                        </ChartTooltip>
                      );
                    }}
                  />
                  <Legend />
                  {strategies.map((strategy) => (
                    <Bar
                      key={strategy}
                      dataKey={strategy}
                      stackId="total"
                      fill={strategyColor(strategy)}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center">
                <Empty title="暂无到期数据" description="当前没有未来24个月内到期的资金记录" />
              </div>
            )}
          </div>
        </LayerCard.Body>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header className="flex-row items-center justify-between gap-2">
          <div>
            <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
              即将解禁明细
            </h3>
            <p className="text-basalt-xs text-basalt-muted-foreground">
              未来24个月内到期的资金单元，共 {upcomingUnits.length} 个
            </p>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/warehouse?availability=soon">
              <Warehouse className="mr-1 size-4" />
              在仓库查看
              <ExternalLink className="ml-1 size-3" />
            </Link>
          </Button>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          {sortedMonths.length === 0 ? (
            <Empty title="暂无即将解禁的资金单元" />
          ) : (
            <div className="space-y-3">
              {sortedMonths.map(([monthKey, monthData]) => {
                const monthTotal = monthData.units.reduce((sum, u) => sum + u.amount, 0);
                const isCollapsed = collapsed.has(monthKey);
                return (
                  <Collapsible
                    key={monthKey}
                    open={!isCollapsed}
                    onOpenChange={() => toggleMonth(monthKey)}
                  >
                    <CollapsibleTrigger asChild>
                      <Button variant="ghost" className="w-full justify-between">
                        <span className="flex items-center gap-2 font-semibold">
                          <ChevronDown
                            className={cn(
                              "size-4 transition-transform duration-150",
                              isCollapsed && "-rotate-90",
                            )}
                          />
                          {monthData.monthLabel}
                        </span>
                        <span className="text-basalt-sm text-basalt-muted-foreground tabular-nums">
                          {monthData.units.length} 个单元 · {formatCurrencyFull(monthTotal)}
                        </span>
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent unstyled>
                      <div className="relative mt-2 w-full overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.unitCode}>编号</TableHead>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.strategy}>策略</TableHead>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.tactics}>战术</TableHead>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.product}>产品</TableHead>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.amount}>金额</TableHead>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.date}>解禁日</TableHead>
                              <TableHead className={CAPITAL_TABLE_COLUMNS.countdown}>
                                倒计时
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {monthData.units.map((unit) => (
                              <TableRow key={unit.id}>
                                <TableCell>
                                  <Link to={`/warehouse?q=${unit.unitCode}`}>
                                    <UnitCodeBadge unitCode={unit.unitCode} />
                                  </Link>
                                </TableCell>
                                <TableCell>
                                  <StrategyBadge strategy={unit.strategy} />
                                </TableCell>
                                <TableCell>
                                  <TacticsBadge tactics={unit.tactics} />
                                </TableCell>
                                <TableCell>
                                  {unit.productName ? (
                                    <Link
                                      to={`/products?q=${encodeURIComponent(unit.productName)}`}
                                    >
                                      <ProductBadge
                                        productName={unit.productName}
                                        category={unit.productCategory}
                                      />
                                    </Link>
                                  ) : (
                                    <span className="text-basalt-muted-foreground">—</span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right font-medium tabular-nums">
                                  {formatCurrencyFull(unit.amount)}
                                </TableCell>
                                <TableCell className="text-right text-basalt-sm text-basalt-muted-foreground tabular-nums">
                                  {unit.availableDate}
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  <span
                                    className={cn(
                                      "text-basalt-sm font-medium",
                                      unit.daysUntilAvailable <= 0
                                        ? "text-basalt-success"
                                        : unit.daysUntilAvailable <= 30
                                          ? "text-basalt-warning"
                                          : "text-basalt-muted-foreground",
                                    )}
                                  >
                                    {unit.daysUntilAvailable <= 0
                                      ? "已可用"
                                      : `${unit.daysUntilAvailable}天`}
                                  </span>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
            </div>
          )}
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
