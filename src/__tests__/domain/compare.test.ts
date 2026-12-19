import { describe, expect, test } from "bun:test";

import { buildMultiYearTrend, buildYearComparison } from "@/domain/dashboard/compare";
import type { MonthlyData } from "@/domain/types";

const mkMonth = (month: string, income: number, expense: number, count = 1): MonthlyData => ({
  month,
  income,
  expense,
  balance: income - expense,
  count,
});

describe("compare domain helpers", () => {
  test("buildYearComparison computes YTD curves, monthly deltas, and totals", () => {
    const a = [
      mkMonth("一月", 10000, 4000, 3),
      mkMonth("二月", 10000, 5000, 3),
      mkMonth("三月", 0, 0, 0),
    ];
    const b = [
      mkMonth("一月", 12000, 4000, 4),
      mkMonth("二月", 11000, 7000, 4),
      mkMonth("三月", 15000, 5000, 2),
    ];

    const res = buildYearComparison(a, b);
    expect(res.totalsA).toMatchObject({
      income: 20000,
      expense: 9000,
      savings: 11000,
      activeMonths: 2,
    });
    expect(res.totalsA.savingsRate).toBeCloseTo(55, 6);
    expect(res.totalsB).toMatchObject({
      income: 38000,
      expense: 16000,
      savings: 22000,
      activeMonths: 3,
    });
    expect(res.deltas.incomeDiff).toBe(18000);
    expect(res.deltas.expenseDiff).toBe(7000);
    expect(res.deltas.savingsDiff).toBe(11000);

    expect(res.points[0]).toMatchObject({
      month: "一月",
      ytdSavingsA: 6000,
      ytdSavingsB: 8000,
      savingsDelta: 2000,
      incomeDelta: 2000,
      expenseDelta: 0,
    });
    expect(res.points[1]).toMatchObject({
      month: "二月",
      ytdSavingsA: 11000,
      ytdSavingsB: 12000,
      savingsDelta: -1000,
    });
    // March has no A data, so delta is null
    expect(res.points[2]).toMatchObject({
      month: "三月",
      ytdSavingsA: null,
      ytdSavingsB: 22000,
      savingsDelta: null,
    });
  });

  test("buildMultiYearTrend orders years ascending and computes annual savings rate", () => {
    const data: Record<number, MonthlyData[]> = {
      2025: [mkMonth("一月", 20000, 8000, 2)],
      2023: [mkMonth("一月", 10000, 6000, 2)],
      2024: [],
    };
    const trend = buildMultiYearTrend(data, [2025, 2023, 2024]);
    expect(trend).toEqual([
      {
        year: "2023年",
        income: 10000,
        expense: 6000,
        savings: 4000,
        savingsRate: 40,
        activeMonths: 1,
      },
      { year: "2024年", income: 0, expense: 0, savings: 0, savingsRate: 0, activeMonths: 0 },
      {
        year: "2025年",
        income: 20000,
        expense: 8000,
        savings: 12000,
        savingsRate: 60,
        activeMonths: 1,
      },
    ]);
  });
});
