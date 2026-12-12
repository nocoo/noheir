import { Button } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import {
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileText,
  Layers,
  Trophy,
} from "@nocoo/basalt/icons";
import { type ElementType, type ReactNode, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { LabelBadge } from "@/components/shared/colored-badge";
import { SectionCard, SelectField } from "@/components/shared/ui-primitives";
import type { MonthlyData } from "@/domain/types";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { chart } from "@/lib/palette";
import { cn } from "@/lib/utils";

export interface AccountChartData {
  name: string;
  value: number;
  percentage?: number | undefined;
}
export interface CategoryGroup {
  primary: string;
  total: number;
  percentage: number;
  secondaryCategories: Array<{ name: string; total: number }>;
}
export interface CategoryTransaction {
  date: string;
  amount: number;
}
export interface TertiaryCategory {
  name: string;
  total: number;
  transactions?: CategoryTransaction[] | undefined;
}
export interface SecondaryCategory {
  name: string;
  total: number;
  tertiaryList: TertiaryCategory[];
}
export interface PrimaryCategoryGroup {
  primary: string;
  total: number;
  percentage: number;
  secondaryCategories: SecondaryCategory[];
}
export interface TopTransaction {
  id: string;
  date: string;
  primaryCategory: string;
  secondaryCategory: string | null;
  tertiaryCategory: string;
  account: string;
  description: string | null;
  amount: number;
}

export function MonthlyTrendChart({
  title,
  description,
  monthlyData,
  averageValue,
  colorHex,
  dataKey,
  icon: Icon,
}: {
  title: string;
  description?: string;
  monthlyData: MonthlyData[];
  averageValue: number;
  colorHex: string;
  dataKey: "income" | "expense";
  icon: ElementType;
}) {
  const gradientId = `${dataKey}Gradient`;
  const labelText = dataKey === "income" ? "收入" : "支出";
  return (
    <SectionCard
      title={
        <>
          <Icon className="size-4 text-basalt-primary" />
          {title}
        </>
      }
      {...(description ? { description } : {})}
    >
      <div className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={monthlyData}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={colorHex} stopOpacity={0.3} />
                <stop offset="95%" stopColor={colorHex} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
            <XAxis
              dataKey="month"
              tick={{ fontSize: 12 }}
              className="text-basalt-muted-foreground"
            />
            <YAxis
              tick={{ fontSize: 12 }}
              className="text-basalt-muted-foreground"
              tickFormatter={formatCurrencyK}
            />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <ChartTooltip
                    className="text-basalt-sm tabular-nums"
                    style={{ maxWidth: "none" }}
                  >
                    <p className="font-medium">{label}</p>
                    <p className="text-basalt-muted-foreground">
                      {labelText}: {formatCurrencyFull(Number(payload[0]?.value ?? 0))}
                    </p>
                  </ChartTooltip>
                ) : null
              }
            />
            <ReferenceLine
              y={averageValue}
              stroke={colorHex}
              strokeWidth={2}
              strokeDasharray="5 5"
              label={{
                value: `平均 ${formatCurrencyFull(averageValue)}`,
                fill: colorHex,
                fontSize: 11,
                position: "right",
              }}
            />
            <Area
              type="monotone"
              dataKey={dataKey}
              stroke={colorHex}
              strokeWidth={2}
              fill={`url(#${gradientId})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  );
}

export function CategoryDistributionChart({
  title,
  description,
  detailList,
  colors,
  tooltipColor,
}: {
  title: string;
  description: string;
  detailList: CategoryGroup[];
  colors: string[];
  tooltipColor: string;
}) {
  const [selectedPrimary, setSelectedPrimary] = useState("all");
  const data =
    selectedPrimary === "all"
      ? detailList.map((c) => ({ name: c.primary, value: c.total }))
      : (detailList
          .find((p) => p.primary === selectedPrimary)
          ?.secondaryCategories.map((s) => ({ name: s.name, value: s.total })) ?? []);
  const palette = colors.length ? colors : [chart.steel];

  return (
    <SectionCard
      title={
        <>
          <Layers className="size-4 text-basalt-primary" />
          {title}
        </>
      }
      description={description}
      actions={
        <SelectField
          value={selectedPrimary}
          placeholder="选择层级"
          allOption={{ label: "按一级分类" }}
          options={detailList.map((c) => c.primary)}
          triggerClassName="w-[180px]"
          onChange={setSelectedPrimary}
        />
      }
    >
      <div className="h-[350px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 10, right: 20, bottom: 10, left: 10 }}
          >
            <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
            <XAxis
              type="number"
              tick={{ fontSize: 12 }}
              className="text-basalt-muted-foreground"
              tickFormatter={formatCurrencyK}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={100}
              tick={{ fontSize: 12 }}
              className="text-basalt-muted-foreground"
            />
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <ChartTooltip
                    className="text-basalt-sm tabular-nums"
                    style={{ maxWidth: "none" }}
                  >
                    <p className="font-medium">
                      {String((payload[0]?.payload as { name?: string })?.name ?? "")}
                    </p>
                    <p style={{ color: tooltipColor }}>
                      金额: {formatCurrencyFull(Number(payload[0]?.value ?? 0))}
                    </p>
                  </ChartTooltip>
                ) : null
              }
            />
            <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {data.map((entry, i) => (
                <Cell key={entry.name} fill={palette[i % palette.length] ?? chart.steel} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  );
}

export function AccountDistributionChart({
  title,
  description,
  accountData,
  colorHex,
  layout,
}: {
  title: string;
  description: string;
  accountData: AccountChartData[];
  colorHex: string;
  layout: "horizontal" | "vertical";
}) {
  const isV = layout === "vertical";
  return (
    <SectionCard
      title={
        <>
          <CreditCard className="size-4 text-basalt-primary" />
          {title}
        </>
      }
      description={description}
    >
      <div className="h-[350px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={accountData}
            layout={layout}
            margin={{ top: 10, right: 20, bottom: 10, left: 10 }}
          >
            <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
            {isV ? (
              <>
                <XAxis
                  type="number"
                  tick={{ fontSize: 12 }}
                  className="text-basalt-muted-foreground"
                  tickFormatter={formatCurrencyK}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={100}
                  tick={{ fontSize: 12 }}
                  className="text-basalt-muted-foreground"
                />
              </>
            ) : (
              <>
                <XAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 12 }}
                  className="text-basalt-muted-foreground"
                />
                <YAxis
                  type="number"
                  tick={{ fontSize: 12 }}
                  className="text-basalt-muted-foreground"
                  tickFormatter={formatCurrencyK}
                />
              </>
            )}
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0]?.payload as AccountChartData | undefined;
                return (
                  <ChartTooltip
                    className="text-basalt-sm tabular-nums"
                    style={{ maxWidth: "none" }}
                  >
                    <p className="font-medium">{d?.name}</p>
                    <p className="text-basalt-muted-foreground">
                      金额: {formatCurrencyFull(Number(payload[0]?.value ?? 0))}
                      {d?.percentage ? ` (${d.percentage.toFixed(1)}%)` : ""}
                    </p>
                  </ChartTooltip>
                );
              }}
            />
            <Bar
              dataKey="value"
              fill={colorHex}
              radius={isV ? [0, 4, 4, 0] : [4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  );
}

function ProgressBar({
  pct,
  color,
  opacity = 1,
}: {
  pct: number;
  color: string;
  opacity?: number;
}) {
  return (
    <div className="h-2 w-32 shrink-0 overflow-hidden rounded-full bg-basalt-muted">
      <div
        className="h-full rounded-full transition-[width]"
        style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, backgroundColor: color, opacity }}
      />
    </div>
  );
}

function CollapsibleRow({
  label,
  total,
  pct,
  color,
  colorClass,
  opacity = 1,
  collapsed,
  onToggle,
  bold,
  children,
}: {
  label: string;
  total: number;
  pct: number;
  color: string;
  colorClass: string;
  opacity?: number;
  collapsed: boolean;
  onToggle: () => void;
  bold?: boolean;
  children?: ReactNode;
}) {
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <div className="overflow-hidden rounded-basalt-md">
      <Button
        type="button"
        variant="ghost"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="w-full justify-start gap-3 text-left"
      >
        <Chevron className="size-4 shrink-0 text-basalt-muted-foreground" />
        <span
          className={`flex-1 text-basalt-sm text-basalt-muted-foreground ${bold ? "font-medium" : ""}`}
        >
          {label}
        </span>
        <ProgressBar pct={pct} color={color} opacity={opacity} />
        <span className={`w-28 shrink-0 text-right text-basalt-sm tabular-nums ${colorClass}`}>
          {formatCurrencyFull(total)}
        </span>
      </Button>
      {!collapsed && children}
    </div>
  );
}

export function CategoryDetailList({
  title,
  description,
  detailList,
  colorHex,
  colorClass,
  colors,
}: {
  title: string;
  description: string;
  detailList: PrimaryCategoryGroup[];
  colorHex: string;
  colorClass: string;
  totalAmount: number;
  colors: string[];
}) {
  const initialCollapsed = useMemo(() => {
    const keys = new Set<string>();
    for (const cat of detailList)
      for (const sub of cat.secondaryCategories) {
        keys.add(`${cat.primary}-${sub.name}`);
        for (const t of sub.tertiaryList) keys.add(`${cat.primary}-${sub.name}-${t.name}`);
      }
    return keys;
  }, [detailList]);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = (k: string) =>
    setCollapsed((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const palette = colors.length ? colors : [chart.steel];

  return (
    <SectionCard
      title={
        <>
          <FileText className="size-4 text-basalt-primary" />
          {title}
        </>
      }
      description={description}
      bodyClassName="space-y-4"
    >
      {detailList.map((cat, i) => {
        const primaryColor = palette[i % palette.length] ?? chart.steel;
        return (
          <div key={cat.primary} className="overflow-hidden rounded-basalt-md">
            <div className="flex items-center gap-3 bg-basalt-muted/30 px-3 py-2">
              <div
                className="size-3 shrink-0 rounded-sm"
                style={{ backgroundColor: primaryColor }}
              />
              <span className="flex-1 font-medium">{cat.primary}</span>
              <ProgressBar pct={cat.percentage} color={primaryColor} />
              <span className={`w-28 shrink-0 text-right font-semibold tabular-nums ${colorClass}`}>
                {formatCurrencyFull(cat.total)}
              </span>
            </div>
            {cat.secondaryCategories.length > 0 && (
              <div className="ml-6 mt-2 space-y-1">
                {cat.secondaryCategories.map((sub) => {
                  const subKey = `${cat.primary}-${sub.name}`;
                  return (
                    <CollapsibleRow
                      key={sub.name}
                      label={sub.name}
                      total={sub.total}
                      pct={cat.total > 0 ? (sub.total / cat.total) * 100 : 0}
                      color={colorHex}
                      colorClass={colorClass}
                      collapsed={collapsed.has(subKey)}
                      onToggle={() => toggle(subKey)}
                      bold
                    >
                      {sub.tertiaryList.length > 0 && (
                        <div className="ml-8 space-y-1">
                          {sub.tertiaryList.map((t) => {
                            const tKey = `${subKey}-${t.name}`;
                            return (
                              <CollapsibleRow
                                key={t.name}
                                label={t.name}
                                total={t.total}
                                pct={sub.total > 0 ? (t.total / sub.total) * 100 : 0}
                                color={colorHex}
                                colorClass={colorClass}
                                opacity={0.7}
                                collapsed={collapsed.has(tKey)}
                                onToggle={() => toggle(tKey)}
                              >
                                {t.transactions?.map((tx, idx) => (
                                  <div
                                    // biome-ignore lint/suspicious/noArrayIndexKey: CategoryTransaction has no stable id
                                    key={`${tx.date}-${idx}`}
                                    className="flex items-center gap-3 rounded px-3 py-2 transition-colors hover:bg-basalt-muted/10"
                                  >
                                    <span className="w-24 shrink-0 text-basalt-sm text-basalt-muted-foreground tabular-nums">
                                      {tx.date}
                                    </span>
                                    <div className="flex-1" />
                                    <ProgressBar
                                      pct={t.total > 0 ? (tx.amount / t.total) * 100 : 0}
                                      color={colorHex}
                                      opacity={0.4}
                                    />
                                    <span
                                      className={`w-28 shrink-0 text-right text-basalt-sm tabular-nums ${colorClass}`}
                                    >
                                      {formatCurrencyFull(tx.amount)}
                                    </span>
                                  </div>
                                ))}
                              </CollapsibleRow>
                            );
                          })}
                        </div>
                      )}
                    </CollapsibleRow>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </SectionCard>
  );
}

const RANK_TONES = ["warning", "info", "neutral"] as const;

export function TopTransactionsTable({
  title,
  description,
  transactions,
  colorClass,
}: {
  title: string;
  description?: string;
  transactions: TopTransaction[];
  variant: "income" | "expense";
  colorClass: string;
}) {
  return (
    <SectionCard
      title={
        <>
          <Trophy className="size-4 text-basalt-primary" />
          {title}
        </>
      }
      {...(description ? { description } : {})}
    >
      <div className="relative w-full overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">排名</TableHead>
              <TableHead>日期</TableHead>
              <TableHead>一级分类</TableHead>
              <TableHead>二级分类</TableHead>
              <TableHead>三级分类</TableHead>
              <TableHead className="hidden xl:table-cell">账户</TableHead>
              <TableHead>备注</TableHead>
              <TableHead className="text-right">金额</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transactions.map((t, index) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium tabular-nums">
                  {index < 3 ? (
                    <Badge tone={RANK_TONES[index] ?? "neutral"}>#{index + 1}</Badge>
                  ) : (
                    <span className="text-basalt-muted-foreground">#{index + 1}</span>
                  )}
                </TableCell>
                <TableCell className="text-basalt-sm tabular-nums">{t.date}</TableCell>
                <TableCell>
                  <LabelBadge label={t.primaryCategory} />
                </TableCell>
                <TableCell>
                  {t.secondaryCategory && <LabelBadge label={t.secondaryCategory} />}
                </TableCell>
                <TableCell>
                  <LabelBadge label={t.tertiaryCategory} />
                </TableCell>
                <TableCell className="hidden text-basalt-muted-foreground xl:table-cell">
                  {t.account}
                </TableCell>
                <TableCell className="text-basalt-sm text-basalt-muted-foreground">
                  {t.description ?? "-"}
                </TableCell>
                <TableCell className={cn("text-right font-semibold tabular-nums", colorClass)}>
                  {formatCurrencyFull(t.amount)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}
