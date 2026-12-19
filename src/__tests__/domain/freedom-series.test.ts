import { describe, expect, test } from "bun:test";

import {
  buildMonthlyFreedomSeries,
  buildNormalizedHealthRadar,
  estimateFireCapital,
} from "@/domain/dashboard/freedom-series";
import type { DomainTransaction, MonthlyData } from "@/domain/types";
import { calculateFinancialHealth } from "@/lib/financial-health-algorithm";

const mkTx = (over: Partial<DomainTransaction>): DomainTransaction => ({
  id: "t1",
  date: "2026-01-10",
  year: 2026,
  month: 1,
  primaryCategory: "工资",
  secondaryCategory: "月度薪酬",
  tertiaryCategory: "基本工资",
  amount: 10000,
  account: "招行",
  type: "income",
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

describe("freedom-series domain helpers", () => {
  test("buildMonthlyFreedomSeries separates active vs passive using secondary/tertiary only", () => {
    const txs: DomainTransaction[] = [
      mkTx({
        id: "1",
        month: 1,
        primaryCategory: "工资",
        secondaryCategory: "月度薪酬",
        tertiaryCategory: "底薪",
        amount: 20000,
      }),
      mkTx({
        id: "2",
        month: 1,
        primaryCategory: "理财",
        secondaryCategory: "利息",
        tertiaryCategory: "银行理财",
        amount: 4000,
      }),
      // Coarse primaryCategory "月度薪酬" must NOT match when secondary/tertiary don't match
      mkTx({
        id: "3",
        month: 2,
        primaryCategory: "月度薪酬",
        secondaryCategory: "股息",
        tertiaryCategory: "ETF分红",
        amount: 5000,
      }),
      mkTx({ id: "4", month: 1, type: "expense", amount: 8000 }),
    ];
    const monthly = [
      mkMonth("一月", 24000, 8000, 3),
      mkMonth("二月", 5000, 5000, 2),
      mkMonth("三月", 0, 0, 0),
    ];

    const res = buildMonthlyFreedomSeries(txs, monthly, ["月度薪酬"]);
    expect(res.points[0]).toMatchObject({
      month: "一月",
      activeIncome: 20000,
      passiveIncome: 4000,
      expense: 8000,
      coverageRate: 50,
    });
    expect(res.points[1]).toMatchObject({
      month: "二月",
      activeIncome: 0,
      passiveIncome: 5000,
      expense: 5000,
      coverageRate: 100,
    });
    expect(res.points[2]).toMatchObject({
      month: "三月",
      activeIncome: null,
      passiveIncome: null,
      expense: null,
      coverageRate: null,
    });
    expect(res.shadedRange).toEqual({ start: "三月", end: "三月" });
  });

  test("estimateFireCapital handles valid and invalid inputs", () => {
    expect(estimateFireCapital(120000, 4)).toBe(3000000);
    expect(estimateFireCapital(0, 4)).toBeNull();
    expect(estimateFireCapital(120000, 0)).toBeNull();
    expect(estimateFireCapital(120000, -2)).toBeNull();
    expect(estimateFireCapital(Number.NaN, 4)).toBeNull();
  });

  test("buildNormalizedHealthRadar normalizes 5 dimensions to 0-100% with optional prior", () => {
    const months = Array.from({ length: 6 }, (_, i) => ({
      income: 20000 + i * 500,
      expense: 8000,
    }));
    const txs = [
      mkTx({ type: "income", primaryCategory: "工资", amount: 120000 }),
      mkTx({
        type: "expense",
        primaryCategory: "居住",
        secondaryCategory: "房租",
        tertiaryCategory: "房租",
        amount: 24000,
      }),
    ];
    const cur = calculateFinancialHealth(txs, months, 120000, ["房租"]);
    const prev = calculateFinancialHealth(txs, months.slice(0, 3), 60000, ["房租"]);

    const withoutPrior = buildNormalizedHealthRadar(cur);
    expect(withoutPrior).toHaveLength(5);
    expect(withoutPrior.every((p) => p.fullMark === 100 && p.priorPct === null)).toBe(true);
    expect(withoutPrior.find((p) => p.key === "rigidity")).toMatchObject({
      score: 25,
      maxScore: 25,
      pct: 100,
    });

    const withPrior = buildNormalizedHealthRadar(cur, prev);
    expect(withPrior.every((p) => p.priorPct !== null && p.priorScore !== null)).toBe(true);
  });
});
