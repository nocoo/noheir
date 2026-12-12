import type { UnitDisplayInfo } from "../types";

export type SunburstData = {
  id: string;
  name: string;
  currencyCode?: string;
  value?: number;
  children?: SunburstData[];
  paletteIndex?: number;
};

const CURRENCY_NAMES: Record<string, string> = { CNY: "人民币", USD: "美元", HKD: "港币" };
const nodeSum = (n: SunburstData): number =>
  n.children ? n.children.reduce((s, c) => s + nodeSum(c), 0) : (n.value ?? 0);

export function buildStrategyHierarchy(units: UnitDisplayInfo[], rootName: string): SunburstData {
  if (!units?.length) return { id: rootName, name: rootName, children: [] };
  const tree: Record<string, Record<string, Record<string, number>>> = {};
  for (const u of units) {
    if (u.status !== "已成立") continue;
    const byCur = tree[u.currency] ?? {};
    tree[u.currency] = byCur;
    const byStrat = byCur[u.strategy] ?? {};
    byCur[u.strategy] = byStrat;
    const prod = u.product?.name ?? "未分配";
    byStrat[prod] = (byStrat[prod] ?? 0) + u.amount;
  }
  const children: SunburstData[] = Object.entries(tree)
    .map(([currency, strategies]) => {
      const label = CURRENCY_NAMES[currency] ?? currency;
      return {
        id: label,
        name: label,
        currencyCode: currency,
        children: Object.entries(strategies)
          .map(([strategy, products]) => ({
            id: `${label}/${strategy}`,
            name: strategy,
            children: Object.entries(products)
              .map(([name, value]) => ({ id: `${label}/${strategy}/${name}`, name, value }))
              .sort((a, b) => b.value - a.value),
          }))
          .sort((a, b) => nodeSum(b) - nodeSum(a)),
      };
    })
    .sort((a, b) => nodeSum(b) - nodeSum(a));
  // Assign palette indices across currencies post-sort so neighboring arcs stay distinct.
  let idx = 0;
  for (const cur of children) for (const strat of cur.children ?? []) strat.paletteIndex = idx++;
  return { id: rootName, name: rootName, children };
}

export const buildTotalAmount = (units: UnitDisplayInfo[]): number =>
  (units ?? []).filter((u) => u.status === "已成立").reduce((s, u) => s + u.amount, 0);
