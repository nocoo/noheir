const v = (token: string) => `hsl(var(--${token}))`;

export const withAlpha = (token: string, alpha: number) => `hsl(var(--${token}) / ${alpha})`;
export const shadeChartColor = (token: string, deltaL: number) =>
  `hsl(from hsl(var(--${token})) h s clamp(0, calc(l + ${deltaL}), 100))`;
export const chartVar = (token: string) => `hsl(var(--${token}))`;

export const chart = {
  sky: v("chart-1"),
  teal: v("chart-2"),
  jade: v("chart-3"),
  green: v("chart-4"),
  lime: v("chart-5"),
  amber: v("chart-6"),
  orange: v("chart-7"),
  vermilion: v("chart-8"),
  red: v("chart-9"),
  rose: v("chart-10"),
  magenta: v("chart-11"),
  orchid: v("chart-12"),
  purple: v("chart-13"),
  indigo: v("chart-14"),
  cobalt: v("chart-15"),
  steel: v("chart-16"),
  cadet: v("chart-17"),
  seafoam: v("chart-18"),
  olive: v("chart-19"),
  gold: v("chart-20"),
  tangerine: v("chart-21"),
  crimson: v("chart-22"),
  gray: v("chart-23"),
  blue: v("chart-24"),
} as const;

export type ChartColorName = keyof typeof chart;
export const CHART_COLORS = Object.values(chart);
export const CHART_TOKENS = Array.from(
  { length: 24 },
  (_, i) => `chart-${i + 1}`,
) as readonly string[];

export const chartAxis = v("chart-axis");
export const chartMuted = v("chart-muted");
export const chartIncome = "hsl(var(--income))";
export const chartExpense = "hsl(var(--expense))";
export const chartPrimary = chart.sky;
export const chartBalance = chart.teal;

export const STRATEGY_TOKEN_MAP: Record<string, string> = {
  远期理财: "chart-24",
  美元资产: "chart-13",
  "36存单": "chart-2",
  长期理财: "chart-3",
  短期理财: "chart-6",
  中期理财: "chart-7",
  进攻计划: "chart-9",
  麻麻理财: "chart-10",
};

export const TACTICS_TOKEN_MAP: Record<string, string> = {
  养老年金: "chart-24",
  个人养老金: "chart-14",
  定期存款: "chart-2",
  理财产品: "chart-3",
  现金产品: "chart-5",
  债券基金: "chart-15",
  偏股基金: "chart-9",
  稳健理财: "chart-4",
  增额寿险: "chart-12",
  货币基金: "chart-18",
  混债基金: "chart-17",
  现金管理: "chart-19",
};

export const CURRENCY_TOKEN_MAP: Record<string, string> = {
  CNY: "chart-9",
  USD: "chart-24",
  HKD: "chart-6",
};

export const STATUS_TOKEN_MAP: Record<string, string> = {
  已成立: "chart-3",
  计划中: "chart-9",
  筹集中: "chart-6",
  已归档: "chart-16",
};

export const MATURITY_TOKEN_MAP: Record<string, string> = {
  已到期: "chart-9",
  "7天内": "chart-7",
  "30天内": "chart-6",
  "90天内": "chart-24",
  "90天以上": "chart-3",
};

export const PRODUCT_CATEGORY_TOKEN_MAP: Record<string, string> = {
  "现金+": "chart-1",
  货币基金: "chart-2",
  定期存款: "chart-15",
  债券基金: "chart-3",
  混债基金: "chart-18",
  理财产品: "chart-4",
  股票基金: "chart-9",
  指数基金: "chart-7",
  宽基指数: "chart-21",
  私募基金: "chart-10",
  养老年金: "chart-13",
  储蓄保险: "chart-12",
};

export const VIVID_COLOR_INDICES = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 24,
] as const;

export function stableHash(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  return hash;
}

export const hashToChartToken = (value: string) =>
  `chart-${VIVID_COLOR_INDICES[stableHash(value) % VIVID_COLOR_INDICES.length]}`;

export const getStrategyToken = (s: string) => STRATEGY_TOKEN_MAP[s] ?? hashToChartToken(s);
export const getTacticsToken = (t: string) => TACTICS_TOKEN_MAP[t] ?? hashToChartToken(t);
export const getStatusToken = (s: string) => STATUS_TOKEN_MAP[s] ?? hashToChartToken(s);
export const getCurrencyToken = (c: string) => CURRENCY_TOKEN_MAP[c] ?? hashToChartToken(c);
export const getMaturityToken = (p: string) => MATURITY_TOKEN_MAP[p] ?? hashToChartToken(p);
export const getProductCategoryToken = (c: string) =>
  PRODUCT_CATEGORY_TOKEN_MAP[c] ?? hashToChartToken(c);
export const getProductToken = (name: string, category?: string | null) =>
  category ? getProductCategoryToken(category) : hashToChartToken(name);
export const getAvailabilityToken = (
  daysUntilAvailable: number | null | undefined,
  status: string,
) =>
  status === "计划中"
    ? "chart-7"
    : daysUntilAvailable == null || daysUntilAvailable <= 0
      ? "chart-4"
      : "chart-9";

export const strategyColor = (s: string) => v(getStrategyToken(s));
export const tacticsColor = (t: string) => v(getTacticsToken(t));
export const currencyColor = (c: string) => v(getCurrencyToken(c));
export const statusColor = (s: string) => v(getStatusToken(s));
export const maturityColor = (p: string) => v(getMaturityToken(p));
