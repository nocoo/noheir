import { describe, expect, test } from "bun:test";

import { buildProductMetrics } from "@/domain/assets/product-metrics";
import type { DomainProduct, DomainUnit } from "@/domain/types";

const mkProduct = (over: Partial<DomainProduct> & { id: string; name: string }): DomainProduct => ({
  version: 1,
  code: null,
  channel: "招商银行",
  category: "理财产品",
  currency: "CNY",
  lockPeriodDays: 30,
  openDays: null,
  cycleDays: null,
  annualReturnRate: 0.03,
  isArchived: false,
  ...over,
});

const mkUnit = (over: Partial<DomainUnit> & { id: string; unitCode: string }): DomainUnit => ({
  version: 1,
  amount: 10000,
  currency: "CNY",
  status: "已成立",
  strategy: "短期理财",
  tactics: "理财产品",
  productId: null,
  startDate: "2026-01-01",
  endDate: null,
  note: null,
  product: null,
  ...over,
});

describe("buildProductMetrics", () => {
  test("computes AUM, CNY portfolio share, weighted yield, and risk flags without mixing currencies", () => {
    const products: DomainProduct[] = [
      mkProduct({ id: "p1", name: "稳健宝", annualReturnRate: 0.03 }),
      mkProduct({ id: "p2", name: "低息活期", annualReturnRate: 0.01 }),
      mkProduct({ id: "p3", name: "高息进攻", annualReturnRate: 0.08 }),
      mkProduct({ id: "p4", name: "美元定存", currency: "USD", annualReturnRate: 0.045 }),
      mkProduct({ id: "p5", name: "无收益产品", annualReturnRate: null }),
      mkProduct({ id: "p6", name: "已存档产品", annualReturnRate: 0.12, isArchived: true }),
    ];
    const units: DomainUnit[] = [
      mkUnit({ id: "u1", unitCode: "U1", amount: 30000, productId: "p1" }),
      mkUnit({ id: "u2", unitCode: "U2", amount: 10000, productId: "p1" }),
      mkUnit({ id: "u3", unitCode: "U3", amount: 10000, productId: "p2" }),
      mkUnit({ id: "u4", unitCode: "U4", amount: 5000, currency: "USD", productId: "p4" }),
      // Archived unit must be excluded from AUM and counts
      mkUnit({ id: "u5", unitCode: "U5", amount: 99999, status: "已归档", productId: "p1" }),
      // Idle unit with no productId must be excluded
      mkUnit({ id: "u6", unitCode: "U6", amount: 20000, productId: null }),
    ];

    const { rows, summary } = buildProductMetrics(products, units, {
      minReturnRate: 1.5,
      maxReturnRate: 6,
    });

    const byId = new Map(rows.map((r) => [r.product.id, r]));
    expect(byId.get("p1")).toMatchObject({
      aum: 40000,
      unitCount: 2,
      portfolioShare: 80,
      yieldPct: 3,
      riskFlag: "normal",
    });
    expect(byId.get("p2")).toMatchObject({
      aum: 10000,
      unitCount: 1,
      portfolioShare: 20,
      yieldPct: 1,
      riskFlag: "low",
    });
    expect(byId.get("p3")).toMatchObject({
      aum: 0,
      unitCount: 0,
      portfolioShare: 0,
      yieldPct: 8,
      riskFlag: "high",
    });
    // Non-CNY product has null portfolio share (no implicit FX)
    expect(byId.get("p4")).toMatchObject({
      currency: "USD",
      aum: 5000,
      unitCount: 1,
      portfolioShare: null,
      yieldPct: 4.5,
      riskFlag: "normal",
    });
    expect(byId.get("p5")?.riskFlag).toBe("none");

    expect(summary.activeProductCount).toBe(5);
    expect(summary.totalProductCount).toBe(6);
    expect(summary.totalCnyAum).toBe(50000);
    expect(summary.nonCnyTotals).toEqual([{ currency: "USD", amount: 5000 }]);
    // Weighted yield: (40000*3 + 10000*1) / 50000 = 2.6%
    expect(summary.weightedYieldPct).toBeCloseTo(2.6, 6);
    // Archived high-yield product p6 is not counted in active out-of-range metrics
    expect(summary.lowYieldCount).toBe(1);
    expect(summary.highYieldCount).toBe(1);
    expect(summary.outOfRangeCount).toBe(2);
  });

  test("handles empty portfolio cleanly", () => {
    const { rows, summary } = buildProductMetrics(
      [mkProduct({ id: "p1", name: "空产品", currency: null })],
      [],
      { minReturnRate: 1.25, maxReturnRate: 4.0 },
    );
    expect(rows[0]?.currency).toBe("CNY");
    expect(rows[0]?.portfolioShare).toBe(0);
    expect(summary.totalCnyAum).toBe(0);
    expect(summary.weightedYieldPct).toBeNull();
    expect(summary.nonCnyTotals).toEqual([]);
  });
});
