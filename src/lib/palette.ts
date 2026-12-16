import {
  CHART_COLORS as BASALT_CHART_COLORS,
  chart as basaltChart,
  withAlpha as basaltWithAlpha,
  chartAxis,
  chartMuted,
} from "@nocoo/basalt/components/chart";

export { chartAxis, chartMuted };

export const withAlpha = (token: string, alpha: number) => basaltWithAlpha(token, alpha);
export const chartInk = (token: string) =>
  `color-mix(in srgb, hsl(var(--basalt-${token})) var(--badge-chart-mix, 42%), hsl(var(--basalt-foreground)))`;
export const shadeChartColor = (token: string, deltaL: number) =>
  `hsl(from hsl(var(--basalt-${token})) h s clamp(0, calc(l + ${deltaL}), 100))`;
export const chartVar = (token: string) => `hsl(var(--basalt-${token}))`;

export const chart = {
  ...basaltChart,
  blue: basaltChart.cobalt,
} as const;

export const CHART_COLORS = [...BASALT_CHART_COLORS];
export const getChartColor = (index: number): string =>
  BASALT_CHART_COLORS[
    ((index % BASALT_CHART_COLORS.length) + BASALT_CHART_COLORS.length) % BASALT_CHART_COLORS.length
  ] ?? basaltChart.primary;

export const FINANCE_SERIES = {
  income: "var(--color-income)",
  expense: "var(--color-expense)",
  savingsRate: basaltChart.primary,
  savingsRateMuted: basaltWithAlpha("chart-1", 0.45),
  target: basaltChart.amber,
  cumulative: basaltChart.teal,
  balance: basaltChart.indigo,
  priorYear: basaltChart.gray,
  passive: basaltChart.green,
} as const;

export const CHART_TOKENS = Array.from(
  { length: 24 },
  (_, i) => `chart-${i + 1}`,
) as readonly string[];

export const PLAN_COLOR_TOKENS = [
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "chart-6",
  "chart-8",
  "chart-10",
  "chart-13",
  "chart-16",
] as const;

export const VIVID_COLOR_INDICES = [
  1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 15, 16, 19, 23,
] as const;

const STRATEGY_TOKENS: Record<string, string> = {
  远期理财: "chart-16",
  美元资产: "chart-4",
  "36存单": "chart-3",
  长期理财: "chart-10",
  短期理财: "chart-6",
  中期理财: "chart-22",
  进攻计划: "chart-13",
  麻麻理财: "chart-2",
};
const TACTICS_TOKENS: Record<string, string> = {
  养老年金: "chart-16",
  个人养老金: "chart-8",
  定期存款: "chart-3",
  理财产品: "chart-10",
  现金产品: "chart-5",
  债券基金: "chart-1",
  偏股基金: "chart-13",
  稳健理财: "chart-19",
  增额寿险: "chart-4",
  货币基金: "chart-9",
  混债基金: "chart-17",
  现金管理: "chart-11",
};
const CURRENCY_TOKENS: Record<string, string> = { CNY: "chart-1", USD: "chart-4", HKD: "chart-6" };
const STATUS_TOKENS: Record<string, string> = {
  已成立: "chart-5",
  计划中: "chart-13",
  筹集中: "chart-6",
  已归档: "chart-24",
};
const PRODUCT_CATEGORY_TOKENS: Record<string, string> = {
  "现金+": "chart-1",
  货币基金: "chart-9",
  定期存款: "chart-16",
  债券基金: "chart-3",
  混债基金: "chart-18",
  理财产品: "chart-10",
  股票基金: "chart-13",
  指数基金: "chart-6",
  宽基指数: "chart-22",
  私募基金: "chart-2",
  养老年金: "chart-4",
  储蓄保险: "chart-15",
};

export function stableHash(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  return hash;
}

export const hashToChartToken = (value: string) =>
  `chart-${VIVID_COLOR_INDICES[stableHash(value) % VIVID_COLOR_INDICES.length]}`;

export const getStrategyToken = (s: string) => STRATEGY_TOKENS[s] ?? hashToChartToken(s);
export const getTacticsToken = (t: string) => TACTICS_TOKENS[t] ?? hashToChartToken(t);
export const getStatusToken = (s: string) => STATUS_TOKENS[s] ?? hashToChartToken(s);
export const getCurrencyToken = (c: string) => CURRENCY_TOKENS[c] ?? hashToChartToken(c);
export const getProductCategoryToken = (c: string) =>
  PRODUCT_CATEGORY_TOKENS[c] ?? hashToChartToken(c);
export const getProductToken = (name: string, category?: string | null) =>
  category ? getProductCategoryToken(category) : hashToChartToken(name);
export const getAvailabilityToken = (
  daysUntilAvailable: number | null | undefined,
  status: string,
) =>
  status === "计划中"
    ? "chart-6"
    : daysUntilAvailable == null || daysUntilAvailable <= 0
      ? "chart-5"
      : "chart-13";
export const strategyColor = (s: string) => chartVar(getStrategyToken(s));
