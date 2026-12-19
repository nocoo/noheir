import { describe, expect, test } from "bun:test";

import {
  buildCockpitSeries,
  buildNext30DaysPlanSummary,
  buildTopExpenseCategories,
  buildUpcomingCapitalSummary,
  buildYoYDelta,
} from "@/domain/dashboard/cockpit";
import type { MonthlyData, UnitDisplayInfo } from "@/domain/types";
import type { RecurrenceRuleView } from "@/lib/recurring-expense";

const mkMonth = (month: string, income: number, expense: number, count?: number): MonthlyData => ({
  month,
  income,
  expense,
  balance: income - expense,
  ...(count !== undefined ? { count } : {}),
});

const mkUnit = (over: Partial<UnitDisplayInfo> = {}): UnitDisplayInfo => ({
  id: "u1",
  version: 1,
  unitCode: "U-01",
  amount: 50000,
  currency: "CNY",
  status: "已成立",
  strategy: "远期理财",
  tactics: "稳健理财",
  productId: "p1",
  startDate: "2026-01-01",
  endDate: null,
  note: null,
  product: {
    id: "p1",
    version: 1,
    name: "月月宝",
    code: "P1",
    channel: "招商银行",
    category: "定期理财",
    currency: "CNY",
    lockPeriodDays: 90,
    openDays: null,
    cycleDays: null,
    annualReturnRate: 0.035,
    isArchived: false,
  },
  latestInvestDate: "2026-01-01",
  availableDate: "2026-04-01",
  availableDateOverride: null,
  daysUntilAvailable: 12,
  daysUntilLocked: null,
  isAvailable: false,
  ...over,
});

const mkRule = (over: Partial<RecurrenceRuleView> = {}): RecurrenceRuleView => ({
  id: "r1",
  version: 1,
  userId: "u1",
  name: "房租",
  categoryId: "c1",
  amountCents: 600000,
  currency: "CNY",
  account: "招行",
  frequency: "monthly",
  interval: 1,
  dayOfMonth: 15,
  monthOfYear: null,
  weekday: null,
  startDate: "2026-01-01",
  endDate: null,
  status: "active",
  endedAt: null,
  note: null,
  categoryName: "居住",
  colorToken: "chart-1",
  ...over,
});

describe("cockpit domain helpers", () => {
  test("buildYoYDelta computes tone, inversion, neutral, and missing prior", () => {
    expect(buildYoYDelta(100, null)).toBeUndefined();
    expect(buildYoYDelta(100, 0)).toBeUndefined();
    expect(buildYoYDelta(120, 100)).toEqual({ value: "+20.0% 同比", tone: "positive" });
    expect(buildYoYDelta(80, 100)).toEqual({ value: "-20.0% 同比", tone: "negative" });
    expect(buildYoYDelta(120, 100, { invertTone: true })).toEqual({
      value: "+20.0% 同比",
      tone: "negative",
    });
    expect(buildYoYDelta(80, 100, { invertTone: true })).toEqual({
      value: "-20.0% 同比",
      tone: "positive",
    });
    expect(buildYoYDelta(100.01, 100)).toEqual({ value: "0.0% 同比", tone: "neutral" });
  });

  test("buildCockpitSeries accumulates YTD savings, pairs prior year, and detects trailing range", () => {
    const current = [
      mkMonth("1月", 10000, 4000, 5),
      mkMonth("2月", 12000, 9000, 6),
      mkMonth("3月", 0, 0, 0),
      mkMonth("4月", 0, 0, 0),
    ];
    const prior = [
      mkMonth("1月", 9000, 5000, 4),
      mkMonth("2月", 0, 0, 0),
      mkMonth("3月", 8000, 4000, 3),
    ];
    const res = buildCockpitSeries(current, prior);

    expect(res.activeMonths).toHaveLength(2);
    expect(res.totalIncome).toBe(22000);
    expect(res.totalExpense).toBe(13000);
    expect(res.totalSavings).toBe(9000);
    expect(res.avgIncome).toBe(11000);
    expect(res.avgExpense).toBe(6500);
    expect(res.bestMonth).toEqual({ month: "1月", savingsRate: 60 });
    expect(res.worstMonth).toEqual({ month: "2月", savingsRate: 25 });
    expect(res.points[0]).toMatchObject({
      ytdSavings: 6000,
      priorIncome: 9000,
      priorExpense: 5000,
    });
    expect(res.points[1]).toMatchObject({
      ytdSavings: 9000,
      priorIncome: null,
      priorExpense: null,
    });
    expect(res.points[2]).toMatchObject({
      income: null,
      expense: null,
      ytdSavings: null,
      savingsRate: null,
      priorIncome: 8000,
    });
    expect(res.shadedRange).toEqual({ start: "3月", end: "4月" });
    expect(res.sparklineIncome).toEqual([10000, 12000]);
    expect(res.sparklineSavings).toEqual([6000, 3000]);
  });

  test("buildCockpitSeries handles all-empty year safely", () => {
    const empty = [mkMonth("1月", 0, 0, 0), mkMonth("2月", 0, 0, 0)];
    const res = buildCockpitSeries(empty);
    expect(res.activeMonths).toHaveLength(0);
    expect(res.bestMonth).toBeNull();
    expect(res.worstMonth).toBeNull();
    expect(res.shadedRange).toBeNull();
    expect(res.annualSavingsRate).toBe(0);
  });

  test("buildTopExpenseCategories aggregates primary categories and folds tail into 其他", () => {
    expect(buildTopExpenseCategories([])).toEqual([]);
    const rows = [
      { primary_category: "居住", total: 500000, count: 2 },
      { primary_category: "居住", total: 100000, count: 1 },
      { primary_category: "餐饮", total: 300000, count: 20 },
      { primary_category: "交通", total: 100000, count: 10 },
      { primary_category: "零元项", total: 0, count: 1 },
    ];
    const all = buildTopExpenseCategories(rows, 5);
    expect(all.map((x) => [x.name, x.value, x.count])).toEqual([
      ["居住", 6000, 3],
      ["餐饮", 3000, 20],
      ["交通", 1000, 10],
    ]);
    expect(all[0]?.percentage).toBeCloseTo(60, 5);

    const folded = buildTopExpenseCategories(rows, 2);
    expect(folded.map((x) => [x.name, x.value])).toEqual([
      ["居住", 6000],
      ["餐饮", 3000],
      ["其他", 1000],
    ]);
  });

  test("buildUpcomingCapitalSummary separates maturing and idle without cross-currency mixing", () => {
    const units = [
      mkUnit({ id: "u1", unitCode: "U-01", amount: 50000, daysUntilAvailable: 10 }),
      mkUnit({
        id: "u2",
        unitCode: "U-02",
        amount: 2000,
        currency: "USD",
        daysUntilAvailable: 5,
      }),
      mkUnit({ id: "u3", unitCode: "U-03", amount: 80000, daysUntilAvailable: 45 }),
      mkUnit({ id: "u4", unitCode: "U-04", amount: 30000, product: null, productId: null }),
      mkUnit({
        id: "u5",
        unitCode: "U-05",
        amount: 20000,
        product: { ...mkUnit().product!, category: "现金+" },
      }),
      mkUnit({ id: "u6", unitCode: "U-06", status: "计划中", amount: 100000 }),
    ];
    const summary = buildUpcomingCapitalSummary(units, 30);
    expect(summary.maturing.map((x) => x.id)).toEqual(["u2", "u1"]);
    expect(summary.maturingCnyTotal).toBe(50000);
    expect(summary.idle.map((x) => [x.id, x.reason])).toEqual([
      ["u4", "待投放"],
      ["u5", "待再配置"],
    ]);
    expect(summary.idleCnyTotal).toBe(50000);
  });

  test("buildNext30DaysPlanSummary lists upcoming occurrences and tracks non-CNY separately", () => {
    const rules = [
      mkRule({ id: "r1", name: "房租", amountCents: 600000, dayOfMonth: 15 }),
      mkRule({ id: "r2", name: "iCloud", amountCents: 1000, currency: "USD", dayOfMonth: 10 }),
      mkRule({ id: "r3", name: "暂停规则", status: "paused", dayOfMonth: 12 }),
    ];
    const summary = buildNext30DaysPlanSummary(rules, "2026-04-01", 30);
    expect(summary.count).toBe(2);
    expect(summary.cnyTotalYuan).toBe(6000);
    expect(summary.hasNonCny).toBe(true);
    expect(summary.items.map((i) => [i.name, i.date])).toEqual([
      ["iCloud", "2026-04-10"],
      ["房租", "2026-04-15"],
    ]);
  });
});
