import type { DomainProduct, UnitDisplayInfo } from "@/domain/types";

export interface SankeyNode {
  name: string;
  label: string;
  layer: 0 | 1 | 2;
}

export interface SankeyLink {
  source: number;
  target: number;
  value: number;
}

export interface FlowEdgeRow {
  type: string;
  account?: string;
  primary_category: string;
  secondary_category?: string | null;
  total: number;
}

export function buildFlowSankeyData(
  accountToCategory: FlowEdgeRow[],
  categoryToSubcategory: FlowEdgeRow[],
  type: "income" | "expense",
  maxPerLayer = 18,
): { nodes: SankeyNode[]; links: SankeyLink[]; total: number } {
  const a2c = accountToCategory
    .filter((r) => r.type === type && r.total > 0 && r.account && r.primary_category)
    .sort((a, b) => b.total - a.total)
    .slice(0, maxPerLayer);
  const c2s = categoryToSubcategory
    .filter((r) => r.type === type && r.total > 0 && r.primary_category && r.secondary_category)
    .sort((a, b) => b.total - a.total)
    .slice(0, maxPerLayer);

  if (a2c.length === 0) return { nodes: [], links: [], total: 0 };

  const nodeIdx = new Map<string, number>();
  const nodes: SankeyNode[] = [];
  const getIdx = (key: string, label: string, layer: 0 | 1 | 2) => {
    const existing = nodeIdx.get(key);
    if (existing !== undefined) return existing;
    const idx = nodes.length;
    nodeIdx.set(key, idx);
    nodes.push({ name: key, label, layer });
    return idx;
  };

  const links: SankeyLink[] = [];
  const activePrimaries = new Set<string>();
  let total = 0;

  for (const row of a2c) {
    const amount = row.total / 100;
    total += amount;
    activePrimaries.add(row.primary_category);
    const src = getIdx(`acct:${row.account}`, row.account ?? "", 0);
    const dst = getIdx(`cat:${row.primary_category}`, row.primary_category, 1);
    links.push({ source: src, target: dst, value: amount });
  }

  for (const row of c2s) {
    if (!activePrimaries.has(row.primary_category)) continue;
    const sub = row.secondary_category ?? "";
    const src = getIdx(`cat:${row.primary_category}`, row.primary_category, 1);
    const dst = getIdx(`sub:${row.primary_category}/${sub}`, sub, 2);
    links.push({ source: src, target: dst, value: row.total / 100 });
  }

  return { nodes, links, total };
}

export interface TreemapLeaf {
  name: string;
  strategy: string;
  size: number;
  share: number;
  unitCount: number;
  annualReturnRate: number | null;
  currency: string;
  [key: string]: unknown;
}

export interface TreemapGroup {
  name: string;
  size: number;
  share: number;
  children: TreemapLeaf[];
  [key: string]: unknown;
}

export function buildPortfolioTreemapData(
  units: UnitDisplayInfo[],
  currency = "CNY",
): { groups: TreemapGroup[]; total: number } {
  const established = units.filter(
    (u) => u.status === "已成立" && u.currency === currency && u.amount > 0,
  );
  const total = established.reduce((s, u) => s + u.amount, 0);
  if (total <= 0) return { groups: [], total: 0 };

  const byStrategy = new Map<
    string,
    Map<string, { amount: number; count: number; rate: number | null }>
  >();

  for (const u of established) {
    const strategy = u.strategy || "未分类";
    const prodName = u.product?.name ?? "未配置产品";
    let prodMap = byStrategy.get(strategy);
    if (!prodMap) {
      prodMap = new Map();
      byStrategy.set(strategy, prodMap);
    }
    const cur = prodMap.get(prodName) ?? {
      amount: 0,
      count: 0,
      rate: u.product?.annualReturnRate ?? null,
    };
    cur.amount += u.amount;
    cur.count += 1;
    if (cur.rate == null && u.product?.annualReturnRate != null) {
      cur.rate = u.product.annualReturnRate;
    }
    prodMap.set(prodName, cur);
  }

  const groups: TreemapGroup[] = [...byStrategy.entries()]
    .map(([strategy, prodMap]) => {
      const children: TreemapLeaf[] = [...prodMap.entries()]
        .map(([name, info]) => ({
          name,
          strategy,
          size: info.amount,
          share: (info.amount / total) * 100,
          unitCount: info.count,
          annualReturnRate: info.rate,
          currency,
        }))
        .sort((a, b) => b.size - a.size);
      const groupSize = children.reduce((s, c) => s + c.size, 0);
      return {
        name: strategy,
        size: groupSize,
        share: (groupSize / total) * 100,
        children,
      };
    })
    .sort((a, b) => b.size - a.size);

  return { groups, total };
}

export function buildConcentrationHHI(items: Array<{ name: string; amount: number }>) {
  const positive = items.filter((i) => i.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = positive.reduce((s, i) => s + i.amount, 0);
  if (total <= 0) return { hhi: 0, top1Share: 0, top3Share: 0, level: "分散" as const };
  let hhi = 0;
  for (const item of positive) {
    const share = item.amount / total;
    hhi += share * share;
  }
  const top1Share = ((positive[0]?.amount ?? 0) / total) * 100;
  const top3Share = (positive.slice(0, 3).reduce((s, i) => s + i.amount, 0) / total) * 100;
  const level = hhi > 0.35 ? ("集中" as const) : hhi > 0.2 ? ("适中" as const) : ("分散" as const);
  return { hhi, top1Share, top3Share, level };
}

export interface YieldLockBubble {
  id: string;
  name: string;
  category: string;
  channel: string;
  currency: string;
  lockDays: number;
  yieldPct: number;
  aum: number;
  unitCount: number;
}

export function buildYieldLockBubbles(
  products: DomainProduct[],
  units: Array<{ productId: string | null; amount: number; status: string }>,
): YieldLockBubble[] {
  const aumMap = new Map<string, { aum: number; count: number }>();
  for (const u of units) {
    if (!u.productId || u.status === "已归档") continue;
    const cur = aumMap.get(u.productId) ?? { aum: 0, count: 0 };
    cur.aum += u.amount;
    cur.count += 1;
    aumMap.set(u.productId, cur);
  }
  return products
    .filter((p) => !p.isArchived && p.annualReturnRate != null)
    .map((p) => {
      const stats = aumMap.get(p.id) ?? { aum: 0, count: 0 };
      return {
        id: p.id,
        name: p.name,
        category: p.category ?? "其他",
        channel: p.channel ?? "未设置",
        currency: p.currency ?? "CNY",
        lockDays: p.lockPeriodDays ?? 0,
        yieldPct: Number(((p.annualReturnRate ?? 0) * 100).toFixed(2)),
        aum: stats.aum,
        unitCount: stats.count,
      };
    });
}
