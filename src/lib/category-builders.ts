import type {
  AccountChartData,
  CategoryGroup,
  PrimaryCategoryGroup,
  SecondaryCategory,
  TertiaryCategory,
} from "@/components/shared/transaction-charts";
import type { DomainTransaction } from "@/domain/types";

const THRESHOLD = 5;
const pct = (v: number, total: number) => (total > 0 ? (v / total) * 100 : 0);

export function buildCategoryData(
  transactions: DomainTransaction[],
  totalAmount: number,
): { chartData: CategoryGroup[]; detailList: PrimaryCategoryGroup[] } {
  type TerNode = { total: number; txs: Array<{ date: string; amount: number }> };
  type SecNode = { total: number; tertiaryMap: Map<string, TerNode> };
  const primaryMap = new Map<string, { total: number; secondaryMap: Map<string, SecNode> }>();

  for (const t of transactions) {
    let p = primaryMap.get(t.primaryCategory);
    if (!p) {
      p = { total: 0, secondaryMap: new Map() };
      primaryMap.set(t.primaryCategory, p);
    }
    p.total += t.amount;

    const secKey = t.secondaryCategory ?? "";
    let s = p.secondaryMap.get(secKey);
    if (!s) {
      s = { total: 0, tertiaryMap: new Map() };
      p.secondaryMap.set(secKey, s);
    }
    s.total += t.amount;

    let ter = s.tertiaryMap.get(t.tertiaryCategory);
    if (!ter) {
      ter = { total: 0, txs: [] };
      s.tertiaryMap.set(t.tertiaryCategory, ter);
    }
    ter.total += t.amount;
    ter.txs.push({ date: t.date, amount: t.amount });
  }

  const detailList: PrimaryCategoryGroup[] = Array.from(primaryMap.entries())
    .map(([primary, pData]) => ({
      primary,
      total: pData.total,
      percentage: pct(pData.total, totalAmount),
      secondaryCategories: Array.from(pData.secondaryMap.entries())
        .map(
          ([name, sData]): SecondaryCategory => ({
            name,
            total: sData.total,
            tertiaryList: Array.from(sData.tertiaryMap.entries())
              .map(
                ([tName, td]): TertiaryCategory => ({
                  name: tName,
                  total: td.total,
                  transactions: td.txs.sort((a, b) => b.date.localeCompare(a.date)),
                }),
              )
              .sort((a, b) => b.total - a.total),
          }),
        )
        .sort((a, b) => b.total - a.total),
    }))
    .sort((a, b) => b.total - a.total);

  const chartData: CategoryGroup[] = [];
  let othersTotal = 0;
  for (const p of detailList) {
    if (p.percentage >= THRESHOLD) {
      chartData.push({
        primary: p.primary,
        total: p.total,
        percentage: p.percentage,
        secondaryCategories: p.secondaryCategories.map(({ name, total }) => ({ name, total })),
      });
    } else {
      othersTotal += p.total;
    }
  }
  if (othersTotal > 0) {
    chartData.push({
      primary: "其他",
      total: othersTotal,
      percentage: pct(othersTotal, totalAmount),
      secondaryCategories: [],
    });
  }

  return { chartData, detailList };
}

export function buildAccountData(
  transactions: DomainTransaction[],
  totalAmount: number,
  limit = 10,
): AccountChartData[] {
  const map = new Map<string, number>();
  for (const t of transactions) map.set(t.account, (map.get(t.account) ?? 0) + t.amount);
  const sorted = Array.from(map.entries())
    .map(([name, value]) => ({ name, value, percentage: pct(value, totalAmount) }))
    .sort((a, b) => b.value - a.value);

  const top = sorted.slice(0, limit);
  const others = sorted.slice(limit).reduce((s, a) => s + a.value, 0);
  if (others > 0) top.push({ name: "其他", value: others, percentage: pct(others, totalAmount) });
  return top;
}
