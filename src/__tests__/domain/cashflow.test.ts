import { describe, expect, test } from "bun:test";

import {
  buildCashflowMonthlySeries,
  buildCategoryMonthlyMiniSeries,
} from "@/domain/dashboard/cashflow";
import type { DomainTransaction, MonthlyData } from "@/domain/types";

const mkTx = (over: Partial<DomainTransaction>): DomainTransaction => ({
  id: "t1",
  date: "2026-01-10",
  year: 2026,
  month: 1,
  primaryCategory: "餐饮",
  secondaryCategory: "外卖",
  tertiaryCategory: "午餐",
  amount: 100,
  account: "招行",
  type: "expense",
  currency: "CNY",
  tags: [],
  note: null,
  ...over,
});

const mkMonth = (month: string, income: number, expense: number, count: number): MonthlyData => ({
  month,
  income,
  expense,
  balance: income - expense,
  count,
});

describe("cashflow domain helpers", () => {
  test("buildCashflowMonthlySeries builds stacked top categories, YTD, opposite flow, and tail fold", () => {
    const txs: DomainTransaction[] = [
      mkTx({ id: "1", month: 1, primaryCategory: "居住", amount: 5000 }),
      mkTx({ id: "2", month: 1, primaryCategory: "餐饮", amount: 2000 }),
      mkTx({ id: "3", month: 1, primaryCategory: "交通", amount: 500 }),
      mkTx({ id: "4", month: 2, primaryCategory: "居住", amount: 5000 }),
      mkTx({ id: "5", month: 2, primaryCategory: "娱乐", amount: 300 }),
      mkTx({ id: "6", month: 1, type: "income", primaryCategory: "工资", amount: 20000 }),
    ];
    const monthly = [
      mkMonth("一月", 20000, 7500, 4),
      mkMonth("二月", 20000, 5300, 2),
      mkMonth("三月", 0, 0, 0),
    ];

    const exp = buildCashflowMonthlySeries(txs, monthly, "expense", 2);
    expect(exp.categories.map((c) => [c.label, c.total])).toEqual([
      ["居住", 10000],
      ["餐饮", 2000],
      ["其他", 800],
    ]);
    expect(exp.totalAmount).toBe(12800);
    expect(exp.avgMonthly).toBe(6400);
    expect(exp.topCategory).toMatchObject({ name: "居住", amount: 10000 });
    expect(exp.topCategory?.share).toBeCloseTo((10000 / 12800) * 100, 4);
    expect(exp.points[0]).toMatchObject({
      month: "一月",
      total: 7500,
      opposite: 20000,
      ytd: 7500,
      cat_0: 5000,
      cat_1: 2000,
      cat_2: 500,
    });
    expect(exp.points[1]).toMatchObject({
      month: "二月",
      total: 5300,
      opposite: 20000,
      ytd: 12800,
      cat_0: 5000,
      cat_1: 0,
      cat_2: 300,
    });
    expect(exp.points[2]).toMatchObject({
      month: "三月",
      total: null,
      opposite: null,
      ytd: null,
      cat_0: null,
    });
    expect(exp.shadedRange).toEqual({ start: "三月", end: "三月" });

    const inc = buildCashflowMonthlySeries(txs, monthly, "income", 5);
    expect(inc.categories).toHaveLength(1);
    expect(inc.totalAmount).toBe(20000);
    expect(inc.points[0]).toMatchObject({ total: 20000, opposite: 7500, ytd: 20000 });
  });

  test("buildCashflowMonthlySeries handles empty transactions cleanly", () => {
    const empty = buildCashflowMonthlySeries([], [mkMonth("一月", 0, 0, 0)], "expense");
    expect(empty.categories).toEqual([]);
    expect(empty.topCategory).toBeNull();
    expect(empty.totalAmount).toBe(0);
    expect(empty.shadedRange).toBeNull();
  });

  test("buildCategoryMonthlyMiniSeries filters single primary category and nulls empty months", () => {
    const txs = [
      mkTx({ id: "1", month: 1, primaryCategory: "餐饮", amount: 1200 }),
      mkTx({ id: "2", month: 1, primaryCategory: "餐饮", amount: 300 }),
      mkTx({ id: "3", month: 2, primaryCategory: "居住", amount: 5000 }),
    ];
    const monthly = [
      mkMonth("一月", 10000, 1500, 2),
      mkMonth("二月", 10000, 5000, 1),
      mkMonth("三月", 0, 0, 0),
    ];
    const mini = buildCategoryMonthlyMiniSeries(txs, monthly, "餐饮", "expense");
    expect(mini).toEqual([
      { month: "一月", amount: 1500 },
      { month: "二月", amount: 0 },
      { month: "三月", amount: null },
    ]);
  });
});
