import { describe, expect, test } from "bun:test";

import { addMonths, format, startOfMonth } from "date-fns";

import {
  buildAvailabilityDistribution,
  buildChannelAndProductConcentration,
  buildCurrencyDistribution,
  buildDeploymentRate,
  buildIdleUnits,
  buildLiquidityLadderChartData,
  buildStatusDistribution,
  buildStrategyAvailabilityMatrix,
  buildTotalAssetsAll,
  buildTotalAssetsByCurrency,
  buildWeightedExpectedYield,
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
import type { DomainProduct, UnitDisplayInfo } from "@/domain/types";

const makeP = (over: Partial<DomainProduct> = {}): DomainProduct => ({
  version: 1,
  id: "p1",
  name: "招行季季宝",
  code: null,
  channel: "招商银行",
  category: "固定收益",
  currency: null,
  lockPeriodDays: 90,
  openDays: null,
  cycleDays: null,
  annualReturnRate: 0.03,
  isArchived: false,
  ...over,
});
const makeU = (over: Partial<UnitDisplayInfo> = {}): UnitDisplayInfo => ({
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
  test("dashboard, decisions & liquidity-ladder", () => {
    const totals = buildTotalAssetsByCurrency([
      makeU({ amount: 100 }),
      makeU({ currency: "USD", amount: 50 }),
    ]);
    const pair = [makeU({ amount: 100 }), makeU({ amount: 50 })];
    expect([
      totals.CNY,
      buildTotalAssetsAll(totals),
      buildDeploymentRate({ total_assets: 100, invested_amount: 20 }),
      buildDeploymentRate({ total_assets: 0, invested_amount: 0 }),
      buildIdleUnits([
        makeU(),
        makeU({ product: makeP() }),
        makeU({ product: makeP({ category: "现金+" }) }),
      ]).length,
      buildCurrencyDistribution(pair, 150)[0]?.percentage,
      buildCurrencyDistribution(pair, 0)[0]?.percentage,
      buildStatusDistribution(pair, 150)[0]?.amount,
    ]).toEqual([100, 150, 20, 0, 2, 100, 0, 150]);
    expect(
      buildAvailabilityDistribution(
        [
          makeU({ availableDate: "2026-01-01", isAvailable: true, amount: 5 }),
          makeU({ availableDate: "2026-01-01", daysUntilAvailable: 3, amount: 10 }),
          makeU({ availableDate: "2026-01-01", daysUntilAvailable: 15, amount: 20 }),
          makeU({ availableDate: "2026-01-01", daysUntilAvailable: 60, amount: 30 }),
          makeU({ availableDate: "2026-01-01", daysUntilAvailable: 120, amount: 40 }),
          makeU({ availableDate: null, daysUntilAvailable: 5, amount: 99 }),
          makeU({
            availableDate: "2026-01-01",
            status: "计划中",
            daysUntilAvailable: 5,
            amount: 99,
          }),
        ],
        105,
      ).map((r) => [r.period, r.amount]),
    ).toEqual([
      ["已可用", 5],
      ["7天内", 10],
      ["30天内", 20],
      ["90天内", 30],
      ["90天以上", 40],
    ]);

    for (const [over, urgency, reason, sub] of [
      [{ status: "计划中" as const }, "low", "待成立", ""],
      [{}, "high", "待投放", ""],
      [{ product: makeP({ category: "现金+" }) }, "medium", "待再配置", ""],
      [{ product: makeP(), isAvailable: true, daysUntilAvailable: -10 }, "medium", "刚解锁", ""],
      [{ product: makeP(), isAvailable: true, daysUntilAvailable: -60 }, "low", "已可用", ""],
      [{ product: makeP(), daysUntilAvailable: 0 }, "high", "即将解锁", "今日"],
      [{ product: makeP(), daysUntilAvailable: 1 }, "high", "即将解锁", "明日"],
      [{ product: makeP(), daysUntilAvailable: 5 }, "high", "即将解锁", "5天后"],
      [{ product: makeP(), daysUntilAvailable: 20 }, "medium", "即将解锁", ""],
    ] as [Partial<UnitDisplayInfo>, string, string, string][]) {
      const [d] = classifyDecisions([makeU({ availableDate: "2024-06-01", ...over })]);
      expect([d?.urgency, d?.reason]).toEqual([urgency, reason]);
      if (sub) expect(d?.details).toContain(sub);
    }
    expect(classifyDecisions([makeU({ status: "已归档" })])).toEqual([]);
    const decs = classifyDecisions([
      makeU({ unitCode: "B01", status: "计划中", amount: 500 }),
      makeU({ id: "2", unitCode: "A01", amount: 1000 }),
      makeU({ id: "3", unitCode: "C01", amount: 2000, product: makeP({ category: "现金+" }) }),
    ]);
    expect(buildDecisionStats(decs)).toMatchObject({
      total: 3,
      high: 1,
      medium: 1,
      low: 1,
      totalAmount: 3500,
    });
    expect(buildFilterCounts(decs).all).toBe(3);

    expect(buildMonthlyAvailability([])).toEqual({
      months: [],
      strategies: [],
      monthlyAvailability: [],
    });
    const d1 = format(startOfMonth(addMonths(new Date(), 2)), "yyyy-MM-dd");
    const d2 = format(addMonths(new Date(), 4), "yyyy-MM-dd");
    const far = format(addMonths(new Date(), 30), "yyyy-MM-dd");
    const lUnits = [
      makeU({ id: "1", availableDate: d1, product: makeP(), strategy: "长期理财" }),
      makeU({ id: "2", availableDate: d2, product: makeP(), strategy: "短期理财", amount: 5000 }),
      makeU({ id: "3", availableDate: d1, product: null }),
      makeU({ id: "4", availableDate: "2020-01-01", product: makeP() }),
      makeU({ id: "5", availableDate: far, product: makeP() }),
      makeU({ id: "6", status: "已归档", availableDate: d1, product: makeP() }),
    ];
    const ladder = buildMonthlyAvailability(lUnits);
    expect([
      ladder.months.length,
      buildSeries(ladder).length,
      buildSummaryStats(ladder).total,
      buildUpcomingUnits(lUnits, 6).map((u) => u.id),
    ]).toEqual([24, 2, 15000, ["1", "3", "2"]]);

    // Asia/Shanghai midnight boundary: 2026-09-28T18:00:00Z is 2026-09-29 in Shanghai
    const shanghaiAnchor = new Date("2026-09-28T18:00:00Z");
    const tzUpcoming = buildUpcomingUnits(
      [
        makeU({ id: "past", availableDate: "2026-09-28", product: makeP() }),
        makeU({ id: "today", availableDate: "2026-09-29", product: makeP() }),
        makeU({ id: "next", availableDate: "2026-10-01", product: makeP() }),
      ],
      6,
      shanghaiAnchor,
    );
    expect(tzUpcoming.map((u) => [u.id, u.daysUntilAvailable])).toEqual([
      ["today", 0],
      ["next", 2],
    ]);
  });

  test("weighted yield, strategy-availability matrix, concentration HHI, and cumulative ladder", () => {
    const units = [
      makeU({
        id: "1",
        amount: 100000,
        strategy: "远期理财",
        product: makeP({ name: "年金A", channel: "平安", annualReturnRate: 0.04 }),
        daysUntilAvailable: 200,
        availableDate: "2026-12-01",
      }),
      makeU({
        id: "2",
        amount: 50000,
        strategy: "短期理财",
        product: makeP({ name: "季季宝", channel: "招行", annualReturnRate: 0.02 }),
        daysUntilAvailable: 20,
        availableDate: "2026-06-20",
      }),
      makeU({
        id: "3",
        amount: 50000,
        strategy: "短期理财",
        product: makeP({ name: "活期", channel: "招行", annualReturnRate: null }),
        isAvailable: true,
        availableDate: "2026-05-01",
      }),
      makeU({
        id: "4",
        amount: 20000,
        strategy: "远期理财",
        product: makeP({ name: "中期债", channel: "招行", annualReturnRate: 0.03 }),
        daysUntilAvailable: 60,
        availableDate: "2026-07-30",
      }),
      makeU({ id: "5", amount: 10000, strategy: "短期理财", product: null }),
      makeU({ id: "6", amount: 5000, currency: "USD", strategy: "美元资产", product: makeP() }),
    ];

    const y = buildWeightedExpectedYield(units);
    expect(y.coveredAmount).toBe(170000);
    expect(y.annualizedYieldYuan).toBeCloseTo(100000 * 0.04 + 50000 * 0.02 + 20000 * 0.03, 5);
    expect(y.weightedYieldPct).toBeCloseTo((5600 / 170000) * 100, 4);
    expect(buildWeightedExpectedYield([]).weightedYieldPct).toBeNull();

    const matrix = buildStrategyAvailabilityMatrix(units);
    expect(matrix).toHaveLength(2);
    expect(matrix[0]).toMatchObject({
      strategy: "远期理财",
      over90: 100000,
      within90: 20000,
      total: 120000,
    });
    expect(matrix[1]).toMatchObject({
      strategy: "短期理财",
      available: 60000,
      within30: 50000,
      total: 110000,
    });

    const conc = buildChannelAndProductConcentration(units);
    expect(conc.total).toBe(230000);
    expect(conc.channels[0]).toMatchObject({ name: "招行", value: 120000 });
    expect(conc.channelHhi.hhi).toBeGreaterThan(0.35);

    const anchor = new Date("2026-06-01T08:00:00Z");
    const ladder = buildLiquidityLadderChartData(units, 12, anchor);
    expect(ladder.baseAvailable).toBe(60000);
    expect(ladder.points).toHaveLength(12);
    expect(ladder.points[0]?.cumulativeAvailable).toBe(110000);
    expect(ladder.total12m).toBe(170000);
  });
});
