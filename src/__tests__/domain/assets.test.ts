import { addMonths, format, startOfMonth } from "date-fns";
import { describe, expect, test } from "vitest";
import {
  buildAvailabilityDistribution,
  buildCurrencyDistribution,
  buildDeploymentRate,
  buildIdleUnits,
  buildStatusDistribution,
  buildTotalAssetsAll,
  buildTotalAssetsByCurrency,
} from "@/domain/assets/capital-dashboard";
import {
  buildDecisionStats,
  buildFilterCounts,
  classifyDecisions,
} from "@/domain/assets/capital-decisions";
import {
  buildMonthlyAvailability,
  buildSeries,
  buildSummaryStats,
  buildUpcomingUnits,
} from "@/domain/assets/liquidity-ladder";
import { buildStrategyHierarchy, buildTotalAmount } from "@/domain/assets/strategy-sunburst";
import type { DomainProduct, UnitDisplayInfo } from "@/domain/types";

const makeProduct = (over: Partial<DomainProduct> = {}): DomainProduct => ({
  version: 1,
  id: "p1",
  name: "招行季季宝",
  code: null,
  channel: null,
  category: "固定收益",
  currency: null,
  lockPeriodDays: 90,
  openDays: null,
  cycleDays: null,
  annualReturnRate: 0.03,
  isArchived: false,
  ...over,
});
const makeUnit = (over: Partial<UnitDisplayInfo> = {}): UnitDisplayInfo => ({
  version: 1,
  id: "1",
  unitCode: "A01",
  amount: 10000,
  currency: "CNY",
  status: "已成立",
  strategy: "长期理财",
  tactics: "稳健理财",
  productId: null,
  startDate: "2024-01-01",
  endDate: null,
  note: null,
  availableDate: null,
  availableDateOverride: null,
  isAvailable: false,
  daysUntilAvailable: null,
  daysUntilLocked: null,
  latestInvestDate: null,
  ...over,
});

describe("assets domain", () => {
  test("capital-dashboard totals, deployment, idle & distributions", () => {
    const totals = buildTotalAssetsByCurrency([
      makeUnit({ amount: 100 }),
      makeUnit({ currency: "USD", amount: 50 }),
    ]);
    expect(totals.CNY).toBe(100);
    expect(buildTotalAssetsAll(totals)).toBe(150);
    expect(buildDeploymentRate({ total_assets: 100, invested_amount: 20 })).toBe(20);
    expect(buildDeploymentRate({ total_assets: 0, invested_amount: 0 })).toBe(0);
    expect(buildIdleUnits([makeUnit(), makeUnit({ product: makeProduct() })])).toHaveLength(1);
    const units = [makeUnit({ amount: 100 }), makeUnit({ amount: 50 })];
    expect(buildCurrencyDistribution(units, 150)[0]?.percentage).toBeCloseTo(100);
    expect(buildCurrencyDistribution(units, 0)[0]?.percentage).toBe(0);
    expect(buildStatusDistribution(units, 150)[0]?.amount).toBe(150);
    const bucketed = buildAvailabilityDistribution(
      [
        makeUnit({ availableDate: "2026-01-01", isAvailable: true, amount: 5 }),
        makeUnit({ availableDate: "2026-01-01", daysUntilAvailable: 3, amount: 10 }),
        makeUnit({ availableDate: "2026-01-01", daysUntilAvailable: 15, amount: 20 }),
        makeUnit({ availableDate: "2026-01-01", daysUntilAvailable: 60, amount: 30 }),
        makeUnit({ availableDate: "2026-01-01", daysUntilAvailable: 120, amount: 40 }),
        makeUnit({ availableDate: null, daysUntilAvailable: 5, amount: 99 }),
        makeUnit({
          availableDate: "2026-01-01",
          status: "计划中",
          daysUntilAvailable: 5,
          amount: 99,
        }),
      ],
      105,
    );
    expect(bucketed.map((r) => [r.period, r.amount])).toEqual([
      ["已可用", 5],
      ["7天内", 10],
      ["30天内", 20],
      ["90天内", 30],
      ["90天以上", 40],
    ]);
  });

  test.each([
    [{ status: "计划中" as const }, "low", "待成立", ""],
    [{}, "high", "待投放", ""],
    [{ product: makeProduct({ category: "现金+" }) }, "medium", "待再配置", ""],
    [
      { product: makeProduct(), isAvailable: true, daysUntilAvailable: -10 },
      "medium",
      "刚解锁",
      "",
    ],
    [{ product: makeProduct(), isAvailable: true, daysUntilAvailable: -60 }, "low", "已可用", ""],
    [{ product: makeProduct(), daysUntilAvailable: 0 }, "high", "即将解锁", "今日"],
    [{ product: makeProduct(), daysUntilAvailable: 1 }, "high", "即将解锁", "明日"],
    [{ product: makeProduct(), daysUntilAvailable: 5 }, "high", "即将解锁", "5天后"],
    [{ product: makeProduct(), daysUntilAvailable: 20 }, "medium", "即将解锁", ""],
  ])("capital-decisions classifies %j -> %s / %s", (over, urgency, reason, sub) => {
    const [d] = classifyDecisions([makeUnit({ availableDate: "2024-06-01", ...over })]);
    expect(d?.urgency).toBe(urgency);
    expect(d?.reason).toBe(reason);
    if (sub) expect(d?.details).toContain(sub);
  });

  test("capital-decisions stats, liquidity-ladder & strategy-sunburst", () => {
    expect(classifyDecisions([makeUnit({ status: "已归档" })])).toEqual([]);
    const decisions = classifyDecisions([
      makeUnit({ unitCode: "B01", status: "计划中", amount: 500 }),
      makeUnit({ id: "2", unitCode: "A01", amount: 1000 }),
      makeUnit({
        id: "3",
        unitCode: "C01",
        amount: 2000,
        product: makeProduct({ category: "现金+" }),
      }),
    ]);
    expect(buildDecisionStats(decisions)).toMatchObject({
      total: 3,
      high: 1,
      medium: 1,
      low: 1,
      totalAmount: 3500,
    });
    expect(buildFilterCounts(decisions).all).toBe(3);

    expect(buildMonthlyAvailability([])).toEqual({
      months: [],
      strategies: [],
      monthlyAvailability: [],
    });
    const d1 = format(startOfMonth(addMonths(new Date(), 2)), "yyyy-MM-dd");
    const d2 = format(addMonths(new Date(), 4), "yyyy-MM-dd");
    const far = format(addMonths(new Date(), 30), "yyyy-MM-dd");
    const units = [
      makeUnit({ id: "1", availableDate: d1, product: makeProduct(), strategy: "长期理财" }),
      makeUnit({
        id: "2",
        availableDate: d2,
        product: makeProduct(),
        strategy: "短期理财",
        amount: 5000,
      }),
      makeUnit({ id: "3", availableDate: d1, product: null }),
      makeUnit({ id: "4", availableDate: "2020-01-01", product: makeProduct() }),
      makeUnit({ id: "5", availableDate: far, product: makeProduct() }),
      makeUnit({ id: "6", status: "已归档", availableDate: d1, product: makeProduct() }),
    ];
    const ladder = buildMonthlyAvailability(units);
    expect(ladder.months).toHaveLength(24);
    expect(buildSeries(ladder)).toHaveLength(2);
    expect(buildSummaryStats(ladder).total).toBe(15000);
    expect(buildUpcomingUnits(units, 6).map((u) => u.id)).toEqual(["1", "3", "2"]);

    expect(buildStrategyHierarchy([], "资产")).toEqual({ id: "资产", name: "资产", children: [] });
    const sUnits = [
      makeUnit({ amount: 5000, product: makeProduct({ name: "P1" }) }),
      makeUnit({ id: "2", amount: 3000, product: null }),
      makeUnit({
        id: "3",
        amount: 9000,
        strategy: "短期理财",
        product: makeProduct({ name: "P2" }),
      }),
      makeUnit({
        id: "4",
        amount: 2000,
        currency: "USD",
        strategy: "美元资产",
        product: makeProduct({ name: "P3" }),
      }),
      makeUnit({ id: "5", status: "计划中", amount: 99999 }),
    ];
    const tree = buildStrategyHierarchy(sUnits, "资产");
    expect(tree.children?.map((c) => c.currencyCode)).toEqual(["CNY", "USD"]);
    expect(buildTotalAmount(sUnits)).toBe(19000);
  });
});
