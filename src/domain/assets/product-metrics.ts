import { getReturnRateStatus, type ReturnRateStatus } from "@/domain/settings";
import type { DomainProduct, DomainUnit } from "@/domain/types";

export type ProductReturnRisk = ReturnRateStatus | "none";

export interface ProductMetricsRow {
  product: DomainProduct;
  currency: string;
  aum: number;
  unitCount: number;
  portfolioShare: number | null;
  yieldPct: number | null;
  riskFlag: ProductReturnRisk;
}

export interface ProductMetricsSummary {
  activeProductCount: number;
  totalProductCount: number;
  totalCnyAum: number;
  nonCnyTotals: Array<{ currency: string; amount: number }>;
  weightedYieldPct: number | null;
  outOfRangeCount: number;
  lowYieldCount: number;
  highYieldCount: number;
}

export function buildProductMetrics(
  products: DomainProduct[],
  units: DomainUnit[],
  thresholds: { minReturnRate: number; maxReturnRate: number },
): { rows: ProductMetricsRow[]; summary: ProductMetricsSummary } {
  const byProduct = new Map<string, { aum: number; cnyAum: number; unitCount: number }>();
  const nonCnyMap = new Map<string, number>();
  let totalCnyAum = 0;

  for (const unit of units) {
    if (unit.status === "已归档" || !unit.productId) continue;
    const cur = byProduct.get(unit.productId) ?? { aum: 0, cnyAum: 0, unitCount: 0 };
    cur.aum += unit.amount;
    cur.unitCount += 1;
    if (unit.currency === "CNY") {
      cur.cnyAum += unit.amount;
      totalCnyAum += unit.amount;
    } else {
      nonCnyMap.set(unit.currency, (nonCnyMap.get(unit.currency) ?? 0) + unit.amount);
    }
    byProduct.set(unit.productId, cur);
  }

  let weightedYieldNum = 0;
  let weightedYieldDen = 0;
  let activeProductCount = 0;
  let lowYieldCount = 0;
  let highYieldCount = 0;

  const rows: ProductMetricsRow[] = products.map((product) => {
    const currency = product.currency ?? "CNY";
    const agg = byProduct.get(product.id) ?? { aum: 0, cnyAum: 0, unitCount: 0 };
    const yieldPct = product.annualReturnRate != null ? product.annualReturnRate * 100 : null;
    const riskFlag: ProductReturnRisk =
      yieldPct != null
        ? getReturnRateStatus(yieldPct, thresholds.minReturnRate, thresholds.maxReturnRate)
        : "none";

    const portfolioShare =
      currency === "CNY" ? (totalCnyAum > 0 ? (agg.cnyAum / totalCnyAum) * 100 : 0) : null;

    if (!product.isArchived) {
      activeProductCount += 1;
      if (riskFlag === "low") lowYieldCount += 1;
      else if (riskFlag === "high") highYieldCount += 1;
      if (currency === "CNY" && yieldPct != null && agg.cnyAum > 0) {
        weightedYieldNum += agg.cnyAum * yieldPct;
        weightedYieldDen += agg.cnyAum;
      }
    }

    return {
      product,
      currency,
      aum: agg.aum,
      unitCount: agg.unitCount,
      portfolioShare,
      yieldPct,
      riskFlag,
    };
  });

  const nonCnyTotals = [...nonCnyMap.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => b.amount - a.amount);

  return {
    rows,
    summary: {
      activeProductCount,
      totalProductCount: products.length,
      totalCnyAum,
      nonCnyTotals,
      weightedYieldPct: weightedYieldDen > 0 ? weightedYieldNum / weightedYieldDen : null,
      outOfRangeCount: lowYieldCount + highYieldCount,
      lowYieldCount,
      highYieldCount,
    },
  };
}
