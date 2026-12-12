import { Button, LayerCard } from "@nocoo/basalt";
import { Badge, type BadgeTone } from "@nocoo/basalt/components/badge";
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
import { AlertTriangle, CheckCircle, Clock, Lightbulb } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { useLoaderData } from "react-router";
import { CurrencyBadge, StrategyBadge, UnitCodeBadge } from "@/components/shared/colored-badge";
import { StatCard } from "@/components/shared/stat-card";
import { PageTitle, SectionCard, SortHead } from "@/components/shared/ui-primitives";
import {
  buildDecisionStats,
  buildFilterCounts,
  classifyDecisions,
} from "@/domain/assets/capital-decisions";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { formatCurrencyFull } from "@/lib/chart-config";
import { CAPITAL_TABLE_COLUMNS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";

interface SerializedDecision {
  unitCode: string;
  amount: number;
  currency: string;
  strategy: string;
  availableDate: string | null;
  daysUntilAvailable?: number | null;
  urgency: string;
  reason: string;
  action: string;
}

export interface CapitalDecisionsLoaderData {
  decisions: SerializedDecision[];
  stats: {
    totalDecisions: number;
    urgentCount: number;
    soonCount: number;
    normalCount: number;
    totalAmount: number;
    urgentAmount: number;
    soonAmount: number;
    normalAmount: number;
  };
  filterCounts: ReturnType<typeof buildFilterCounts>;
}

export async function capitalDecisionsLoader(): Promise<CapitalDecisionsLoaderData> {
  const { units } = await workerDbClient.listUnits({ with_products: true });
  const decisions = classifyDecisions(
    units.map((r) => toUnitDisplayInfo(r as Record<string, unknown>)),
  );
  const stats = buildDecisionStats(decisions);
  const cny = buildDecisionStats(decisions.filter((d) => d.unit.currency === "CNY"));
  return {
    decisions: decisions.map((d) => ({
      unitCode: d.unit.unitCode,
      amount: d.unit.amount,
      currency: d.unit.currency,
      strategy: d.unit.strategy,
      availableDate: d.unit.availableDate,
      daysUntilAvailable: d.unit.daysUntilAvailable,
      urgency: d.urgency,
      reason: d.reason,
      action: d.details,
    })),
    stats: {
      totalDecisions: stats.total,
      urgentCount: stats.high,
      soonCount: stats.medium,
      normalCount: stats.low,
      totalAmount: cny.totalAmount,
      urgentAmount: cny.highAmount,
      soonAmount: cny.mediumAmount,
      normalAmount: cny.lowAmount,
    },
    filterCounts: buildFilterCounts(decisions),
  };
}

type SortCol = "unitCode" | "strategy" | "urgency" | "amount";
const URGENCY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };
const URGENCY_CONFIG: Record<string, { label: string; tone: BadgeTone }> = {
  high: { label: "紧急", tone: "danger" },
  medium: { label: "即将", tone: "warning" },
  low: { label: "正常", tone: "neutral" },
};

export default function CapitalDecisionsPage() {
  const { decisions, stats, filterCounts } = useLoaderData<CapitalDecisionsLoaderData>();
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<{ col: SortCol; dir: "asc" | "desc" }>({
    col: "urgency",
    dir: "asc",
  });

  const toggleSort = (col: SortCol) =>
    setSort((s) =>
      s.col === col ? { col, dir: s.dir === "asc" ? "desc" : "asc" } : { col, dir: "asc" },
    );

  const rows = useMemo(() => {
    const list = filter === "all" ? [...decisions] : decisions.filter((d) => d.urgency === filter);
    return list.sort((a, b) => {
      const cmp =
        sort.col === "unitCode"
          ? a.unitCode.localeCompare(b.unitCode)
          : sort.col === "strategy"
            ? a.strategy.localeCompare(b.strategy)
            : sort.col === "amount"
              ? a.amount - b.amount
              : (URGENCY_ORDER[a.urgency] ?? 99) - (URGENCY_ORDER[b.urgency] ?? 99);
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [decisions, filter, sort]);

  if (decisions.length === 0) {
    return (
      <div className="space-y-basalt-layout">
        <PageHeader
          title={<PageTitle icon={Lightbulb}>决策中心</PageTitle>}
          description="需要关注和处理的资本单位"
        />
        <LayerCard>
          <LayerCard.Body className="py-12">
            <Empty
              icon={<CheckCircle className="size-8 text-basalt-success" />}
              title="一切正常"
              description="当前没有需要特别关注的资金项目"
            />
          </LayerCard.Body>
        </LayerCard>
      </div>
    );
  }

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Lightbulb}>决策中心</PageTitle>}
        description="需要关注和处理的资本单位"
        filters={
          <div className="flex flex-wrap gap-2">
            {(["all", "high", "medium", "low"] as const).map((key) => (
              <Button
                key={key}
                variant={filter === key ? "secondary" : "outline"}
                aria-pressed={filter === key}
                size="sm"
                onClick={() => setFilter(key)}
                className="gap-1.5"
              >
                {key === "all" ? "全部" : (URGENCY_CONFIG[key]?.label ?? key)}
                <Badge>{key === "all" ? decisions.length : (filterCounts[key] ?? 0)}</Badge>
              </Button>
            ))}
          </div>
        }
      />

      <StatGrid columns={4}>
        <StatCard
          title="需决策项目"
          value={String(stats.totalDecisions)}
          subtitle={`涉及 ${formatCurrencyFull(stats.totalAmount)}`}
          icon={Lightbulb}
          variant="primary"
        />
        <StatCard
          title="紧急"
          value={String(stats.urgentCount)}
          subtitle={formatCurrencyFull(stats.urgentAmount)}
          icon={AlertTriangle}
          variant="expense"
        />
        <StatCard
          title="即将到期"
          value={String(stats.soonCount)}
          subtitle={formatCurrencyFull(stats.soonAmount)}
          icon={Clock}
          variant="warning"
        />
        <StatCard
          title="正常"
          value={String(stats.normalCount)}
          subtitle={formatCurrencyFull(stats.normalAmount)}
          icon={CheckCircle}
          variant="income"
        />
      </StatGrid>

      <SectionCard title="行动清单" description={`${rows.length} 条待处理项`}>
        {rows.length === 0 ? (
          <Empty title="该筛选条件下没有项目" />
        ) : (
          <div className="relative w-full overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead
                    col="urgency"
                    label="紧急度"
                    sort={sort}
                    onToggle={toggleSort}
                    className={CAPITAL_TABLE_COLUMNS.urgency}
                  />
                  <SortHead
                    col="unitCode"
                    label="单位"
                    sort={sort}
                    onToggle={toggleSort}
                    className={CAPITAL_TABLE_COLUMNS.unitCode}
                  />
                  <SortHead
                    col="strategy"
                    label="策略"
                    sort={sort}
                    onToggle={toggleSort}
                    className={CAPITAL_TABLE_COLUMNS.strategy}
                  />
                  <SortHead
                    col="amount"
                    label="金额"
                    sort={sort}
                    onToggle={toggleSort}
                    className={CAPITAL_TABLE_COLUMNS.amount}
                    alignEnd
                  />
                  <TableHead className={CAPITAL_TABLE_COLUMNS.date}>到期</TableHead>
                  <TableHead className={CAPITAL_TABLE_COLUMNS.reason}>原因</TableHead>
                  <TableHead className={CAPITAL_TABLE_COLUMNS.reason}>建议操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((d) => {
                  const cfg = URGENCY_CONFIG[d.urgency];
                  return (
                    <TableRow key={d.unitCode}>
                      <TableCell>
                        <Badge tone={cfg?.tone ?? "neutral"} variant="soft">
                          {cfg?.label ?? d.urgency}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <UnitCodeBadge unitCode={d.unitCode} />
                      </TableCell>
                      <TableCell>
                        <StrategyBadge strategy={d.strategy} />
                      </TableCell>
                      <TableCell className="font-medium tabular-nums">
                        {formatCurrencyFull(d.amount)}{" "}
                        <CurrencyBadge currency={d.currency} className="ml-1 text-basalt-xs" />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {d.availableDate ?? "—"}
                        {d.daysUntilAvailable != null && (
                          <span
                            className={cn(
                              "ml-1 text-basalt-xs",
                              d.daysUntilAvailable <= 0
                                ? "text-basalt-success"
                                : d.daysUntilAvailable <= 30
                                  ? "text-basalt-warning"
                                  : "text-basalt-destructive",
                            )}
                          >
                            (
                            {d.daysUntilAvailable <= 0
                              ? "可用"
                              : d.daysUntilAvailable <= 30
                                ? `${d.daysUntilAvailable}天`
                                : "锁定中"}
                            )
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-basalt-sm text-basalt-muted-foreground">
                        {d.reason}
                      </TableCell>
                      <TableCell className="text-basalt-sm font-medium text-basalt-primary">
                        {d.action}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
