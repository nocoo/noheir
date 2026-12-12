import { Button } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { TableBody, TableCell, TableRow } from "@nocoo/basalt/components/table";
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
  ComposedChart,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { LabelBadge } from "@/components/shared/colored-badge";
import {
  ChartTip,
  SectionCard,
  SelectField,
  TableHeads,
  TableScroll,
} from "@/components/shared/ui-primitives";
import type { MonthlyData } from "@/domain/types";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { CHART_COLORS, chart, withAlpha } from "@/lib/palette";
import { cn } from "@/lib/utils";

type RankedItem = { name: string; value: number; percentage?: number };
type CategoryGroup = {
  primary: string;
  total: number;
  percentage: number;
  secondaryCategories: Array<{ name: string; total: number }>;
};
type PrimaryGroup = {
  primary: string;
  total: number;
  percentage: number;
  secondaryCategories: Array<{
    name: string;
    total: number;
    tertiaryList: Array<{
      name: string;
      total: number;
      transactions?: Array<{ date: string; amount: number }>;
    }>;
  }>;
};
type TopTx = {
  id: string;
  date: string;
  primaryCategory: string;
  secondaryCategory: string | null;
  tertiaryCategory: string;
  account: string;
  description: string | null;
  amount: number;
};

const AXIS = { tick: { fontSize: 12 }, className: "text-basalt-muted-foreground" };

export function MonthlyTrendChart({
  title,
  monthlyData,
  averageValue,
  colorHex,
  dataKey,
  icon: Icon,
}: {
  title: string;
  monthlyData: MonthlyData[];
  averageValue: number;
  colorHex: string;
  dataKey: "income" | "expense";
  icon: ElementType;
}) {
  const grad = `${dataKey}Gradient`;
  const labelText = dataKey === "income" ? "收入" : "支出";
  return (
    <SectionCard
      title={
        <>
          <Icon className="size-4 text-basalt-primary" />
          {title}
        </>
      }
    >
      <div className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={monthlyData}>
            <defs>
              <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={colorHex} stopOpacity={0.3} />
                <stop offset="95%" stopColor={colorHex} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
            <XAxis dataKey="month" {...AXIS} />
            <YAxis {...AXIS} tickFormatter={formatCurrencyK} />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <ChartTip>
                    <p className="font-medium">{label}</p>
                    <p className="text-basalt-muted-foreground">
                      {labelText}: {formatCurrencyFull(Number(payload[0]?.value ?? 0))}
                    </p>
                  </ChartTip>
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
              fill={`url(#${grad})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  );
}

function RankedBarChart({
  title,
  description,
  icon: Icon,
  data,
  colors,
  tooltipColor,
  actions,
}: {
  title: string;
  description: string;
  icon: ElementType;
  data: RankedItem[];
  colors: string[];
  tooltipColor?: string;
  actions?: ReactNode;
}) {
  const palette = colors.length ? colors : [chart.steel];
  return (
    <SectionCard
      title={
        <>
          <Icon className="size-4 text-basalt-primary" />
          {title}
        </>
      }
      description={description}
      {...(actions ? { actions } : {})}
    >
      <div className="h-[350px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 10, right: 20, bottom: 10, left: 10 }}
          >
            <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
            <XAxis type="number" {...AXIS} tickFormatter={formatCurrencyK} />
            <YAxis type="category" dataKey="name" width={100} {...AXIS} />
            <Tooltip
              content={({ active, payload }) => {
                const d = active ? (payload?.[0]?.payload as RankedItem | undefined) : undefined;
                if (!d) return null;
                return (
                  <ChartTip>
                    <p className="font-medium">{d.name}</p>
                    <p
                      className={tooltipColor ? undefined : "text-basalt-muted-foreground"}
                      style={tooltipColor ? { color: tooltipColor } : undefined}
                    >
                      金额: {formatCurrencyFull(d.value)}
                      {d.percentage ? ` (${d.percentage.toFixed(1)}%)` : ""}
                    </p>
                  </ChartTip>
                );
              }}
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
  const [selected, setSelected] = useState("all");
  const data =
    selected === "all"
      ? detailList.map((c) => ({ name: c.primary, value: c.total }))
      : (detailList
          .find((p) => p.primary === selected)
          ?.secondaryCategories.map((s) => ({ name: s.name, value: s.total })) ?? []);
  return (
    <RankedBarChart
      title={title}
      description={description}
      icon={Layers}
      data={data}
      colors={colors}
      tooltipColor={tooltipColor}
      actions={
        <SelectField
          value={selected}
          placeholder="选择层级"
          allOption={{ label: "按一级分类" }}
          options={detailList.map((c) => c.primary)}
          triggerClassName="w-[180px]"
          onChange={setSelected}
        />
      }
    />
  );
}

export function AccountDistributionChart({
  title,
  description,
  accountData,
  colorHex,
}: {
  title: string;
  description: string;
  accountData: RankedItem[];
  colorHex: string;
}) {
  return (
    <RankedBarChart
      title={title}
      description={description}
      icon={CreditCard}
      data={accountData}
      colors={[colorHex]}
    />
  );
}

function MeterBar({ pct, color, opacity = 1 }: { pct: number; color: string; opacity?: number }) {
  return (
    <div className="h-2 w-32 shrink-0 overflow-hidden rounded-full bg-basalt-muted">
      <div
        className="h-full rounded-full transition-[width]"
        style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, backgroundColor: color, opacity }}
      />
    </div>
  );
}

function FoldRow({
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
          className={cn(
            "flex-1 text-basalt-sm text-basalt-muted-foreground",
            bold && "font-medium",
          )}
        >
          {label}
        </span>
        <MeterBar pct={pct} color={color} opacity={opacity} />
        <span className={cn("w-28 shrink-0 text-right text-basalt-sm tabular-nums", colorClass)}>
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
  detailList: PrimaryGroup[];
  colorHex: string;
  colorClass: string;
  colors: string[];
}) {
  const init = useMemo(() => {
    const keys = new Set<string>();
    for (const c of detailList)
      for (const s of c.secondaryCategories) {
        keys.add(`${c.primary}-${s.name}`);
        for (const t of s.tertiaryList) keys.add(`${c.primary}-${s.name}-${t.name}`);
      }
    return keys;
  }, [detailList]);
  const [collapsed, setCollapsed] = useState(init);
  const toggle = (k: string) =>
    setCollapsed((p) => {
      const n = new Set(p);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  const palette = colors.length ? colors : [chart.steel];
  const share = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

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
              <MeterBar pct={cat.percentage} color={primaryColor} />
              <span
                className={cn("w-28 shrink-0 text-right font-semibold tabular-nums", colorClass)}
              >
                {formatCurrencyFull(cat.total)}
              </span>
            </div>
            {cat.secondaryCategories.length > 0 && (
              <div className="ml-6 mt-2 space-y-1">
                {cat.secondaryCategories.map((sub) => {
                  const sk = `${cat.primary}-${sub.name}`;
                  return (
                    <FoldRow
                      key={sub.name}
                      label={sub.name}
                      total={sub.total}
                      pct={share(sub.total, cat.total)}
                      color={colorHex}
                      colorClass={colorClass}
                      collapsed={collapsed.has(sk)}
                      onToggle={() => toggle(sk)}
                      bold
                    >
                      {sub.tertiaryList.length > 0 && (
                        <div className="ml-8 space-y-1">
                          {sub.tertiaryList.map((t) => {
                            const tk = `${sk}-${t.name}`;
                            return (
                              <FoldRow
                                key={t.name}
                                label={t.name}
                                total={t.total}
                                pct={share(t.total, sub.total)}
                                color={colorHex}
                                colorClass={colorClass}
                                opacity={0.7}
                                collapsed={collapsed.has(tk)}
                                onToggle={() => toggle(tk)}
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
                                    <MeterBar
                                      pct={share(tx.amount, t.total)}
                                      color={colorHex}
                                      opacity={0.4}
                                    />
                                    <span
                                      className={cn(
                                        "w-28 shrink-0 text-right text-basalt-sm tabular-nums",
                                        colorClass,
                                      )}
                                    >
                                      {formatCurrencyFull(tx.amount)}
                                    </span>
                                  </div>
                                ))}
                              </FoldRow>
                            );
                          })}
                        </div>
                      )}
                    </FoldRow>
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
const DONUT_COLORS = [...CHART_COLORS.slice(0, 5), chart.steel];
const SAVINGS_B_COLOR = withAlpha("chart-13", 0.55);

export function DonutChart({
  data,
  height = "h-[180px]",
  outerRadius = 70,
  innerRadius = 38,
  showLabels,
}: {
  data: Array<{ name: string; value: number; percentage: number }>;
  height?: string;
  outerRadius?: number;
  innerRadius?: number;
  showLabels?: boolean;
}) {
  return (
    <div className={height}>
      {data.length > 0 ? (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius={outerRadius}
              innerRadius={innerRadius}
              paddingAngle={2}
              isAnimationActive={false}
              {...(showLabels
                ? {
                    label: ({ name, percent }: { name?: string | number; percent?: number }) =>
                      `${String(name ?? "")} ${((percent ?? 0) * 100).toFixed(1)}%`,
                  }
                : {})}
            >
              {data.map((entry, i) => (
                <Cell
                  key={entry.name}
                  fill={DONUT_COLORS[i % DONUT_COLORS.length] ?? chart.steel}
                />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                const d = active
                  ? (payload?.[0]?.payload as
                      | { name: string; value: number; percentage: number }
                      | undefined)
                  : undefined;
                return d ? (
                  <ChartTip>
                    <p className="font-medium">{d.name}</p>
                    <p className="text-basalt-muted-foreground">
                      {formatCurrencyFull(d.value)} ({d.percentage.toFixed(1)}%)
                    </p>
                  </ChartTip>
                ) : null;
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
  );
}

export function SavingsComposedChart({
  data,
  xKey,
  height,
  barCategoryGap,
  targetSavingsRate,
  yearA,
  yearB,
  children,
}: {
  data: object[];
  xKey: string;
  height: string;
  barCategoryGap?: string;
  targetSavingsRate: number;
  yearA?: number;
  yearB?: number;
  children: ReactNode;
}) {
  return (
    <div className={height}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
          {...(barCategoryGap ? { barCategoryGap } : {})}
        >
          <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
          <XAxis dataKey={xKey} {...AXIS} />
          <YAxis yAxisId="left" {...AXIS} tickFormatter={formatCurrencyK} />
          <YAxis
            yAxisId="right"
            orientation="right"
            width={50}
            {...AXIS}
            tickFormatter={(v: number) => `${v}%`}
            domain={[-50, 100]}
          />
          <Tooltip
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <ChartTip>
                  <p className="mb-1 font-medium">{label}</p>
                  {payload.map((entry) => {
                    const key = String(entry.dataKey ?? "");
                    const val = Number(entry.value ?? 0);
                    const isRate = key.startsWith("savingsRate");
                    const color = isRate
                      ? key === "savingsRateB"
                        ? SAVINGS_B_COLOR
                        : chart.purple
                      : String(entry.color ?? "");
                    return (
                      <p key={key} style={{ color }}>
                        {isRate
                          ? `${key === "savingsRateA" && yearA ? `${yearA} ` : key === "savingsRateB" && yearB ? `${yearB} ` : ""}储蓄率: ${val.toFixed(1)}%`
                          : `${entry.name}: ${formatCurrencyFull(val)}`}
                      </p>
                    );
                  })}
                  <p
                    className="mt-1 border-t border-basalt-border/50 pt-1"
                    style={{ color: chart.amber }}
                  >
                    目标储蓄率: {targetSavingsRate}%
                  </p>
                </ChartTip>
              ) : null
            }
          />
          <Legend />
          <ReferenceLine
            yAxisId="right"
            y={targetSavingsRate}
            stroke={chart.amber}
            strokeDasharray="5 5"
            strokeWidth={2}
            label={{
              value: `目标 ${targetSavingsRate}%`,
              fill: chart.amber,
              fontSize: 11,
              position: "insideTopRight",
            }}
          />
          {children}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TopTransactionsTable({
  title,
  transactions,
  colorClass,
  icon: Icon = Trophy,
  showRank = true,
  signed,
}: {
  title: string;
  transactions: Array<TopTx & { type?: "income" | "expense" }>;
  colorClass?: string;
  icon?: ElementType;
  showRank?: boolean;
  signed?: boolean;
}) {
  return (
    <SectionCard
      title={
        <>
          <Icon className="size-4 text-basalt-primary" />
          {title}
        </>
      }
    >
      <TableScroll>
        <TableHeads
          cols={[
            ...(showRank ? ([["排名", "w-16"]] as const) : []),
            "日期",
            "一级分类",
            "二级分类",
            "三级分类",
            ["账户", "hidden xl:table-cell"],
            "备注",
            ["金额", "text-right"],
          ]}
        />
        <TableBody>
          {transactions.map((t, i) => {
            const inc = t.type === "income";
            const amtClass = signed ? (inc ? "text-income" : "text-expense") : colorClass;
            return (
              <TableRow key={t.id}>
                {showRank && (
                  <TableCell className="font-medium tabular-nums">
                    {i < 3 ? (
                      <Badge tone={RANK_TONES[i] ?? "neutral"}>#{i + 1}</Badge>
                    ) : (
                      <span className="text-basalt-muted-foreground">#{i + 1}</span>
                    )}
                  </TableCell>
                )}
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
                <TableCell className="max-w-[200px] truncate text-basalt-sm text-basalt-muted-foreground">
                  {t.description ?? "-"}
                </TableCell>
                <TableCell className={cn("text-right font-semibold tabular-nums", amtClass)}>
                  {signed ? (inc ? "+" : "-") : ""}
                  {formatCurrencyFull(t.amount)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </TableScroll>
    </SectionCard>
  );
}
