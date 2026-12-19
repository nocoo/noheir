import { describe, expect, test } from "bun:test";

import { sumCurrency } from "@/domain/currency-summary";
import {
  buildAccountData,
  buildAccountGroups,
  buildChartData,
  buildPieData,
} from "@/domain/dashboard/account-analysis";
import {
  buildAccountDetailData,
  buildBalanceEntries,
  buildUniqueAccounts,
} from "@/domain/dashboard/account-detail";
import {
  buildActiveMonthlyData,
  buildAverageMonthly,
  buildFilteredTransactions,
  buildFinancialHealthResult,
  buildFreedomSummary,
  buildIncomeBreakdown,
  buildIncreaseIncomeScenario,
  buildMonthlyFiltered,
  buildMonthlySavingsRate,
  buildMonthVsMonthData,
  buildReduceExpenseScenario,
  buildSafeMonthlyData,
  buildSafeTotalIncome,
  buildSavingsRate,
  buildSavingsRateChartData,
  buildSavingsRateSummary,
  buildTopTransactions,
  buildTotalAmount,
  buildTransactionLabels,
  buildYearVsYearData,
  hasMonthlyActivity,
} from "@/domain/dashboard/metrics";
import type { DomainTransaction, DomainTransfer } from "@/domain/types";

const makeTx = (over: Partial<DomainTransaction> = {}): DomainTransaction => ({
  id: "t1",
  date: "2024-01-02",
  year: 2024,
  month: 1,
  primaryCategory: "工资",
  secondaryCategory: "本职",
  tertiaryCategory: "月薪",
  amount: 1000,
  account: "平安-主卡",
  type: "income",
  currency: "CNY",
  tags: [],
  note: "n",
  ...over,
});
const makeTr = (over: Partial<DomainTransfer> = {}): DomainTransfer => ({
  id: "tr1",
  date: "2024-01-04",
  year: 2024,
  month: 1,
  day: 4,
  primaryCategory: null,
  secondaryCategory: "转账",
  transactionType: "转账",
  inflowAmount: 300,
  outflowAmount: 300,
  currency: "CNY",
  account: "平安-主卡 → 支付宝-基金",
  tags: [],
  note: "转账",
  ...over,
});
const sampleTx = [
  makeTx(),
  makeTx({
    id: "t2",
    date: "2024-01-03",
    primaryCategory: "餐饮",
    secondaryCategory: "午餐",
    tertiaryCategory: "快餐",
    amount: 200,
    type: "expense",
  }),
  makeTx({
    id: "t3",
    date: "2024-01-04",
    primaryCategory: "投资",
    secondaryCategory: null,
    tertiaryCategory: "股息",
    amount: 500,
    account: "支付宝-基金",
  }),
];

describe("dashboard domain", () => {
  test("account analysis, detail entries & anchors", () => {
    const data = buildAccountData(sampleTx);
    expect(data.find((i) => i.name === "平安-主卡")).toMatchObject({
      income: 1000,
      expense: 200,
      transactionCount: 2,
    });
    expect(buildAccountGroups(data, "prefix").map((g) => g.prefix)).toContain("平安");
    expect(
      buildAccountGroups(data, "type", [{ accountName: "平安-主卡", type: "debit" }])[0],
    ).toBeDefined();
    expect([
      buildPieData(data, 1)[0]!.percentage > 0,
      buildPieData(data, 99)[0]?.name,
      buildPieData([], 1),
    ]).toEqual([true, "其他", []]);
    expect(buildChartData(data)[0]).toHaveProperty("income");

    const entries = buildBalanceEntries(sampleTx.slice(0, 2), [makeTr()]);
    expect([entries.length, buildUniqueAccounts(entries).includes("平安-主卡")]).toEqual([4, true]);
    expect([
      buildAccountDetailData(entries, "", 2024, []).summary,
      buildAccountDetailData(entries, "不存在", 2024, []).summary,
    ]).toEqual([null, null]);
    expect(buildAccountDetailData(entries, "平安-主卡", 2024, undefined).summary).toMatchObject({
      totalIncome: 1000,
      totalExpense: 200,
      initialBalance: 0,
      hasAnchor: false,
    });
    expect(
      buildAccountDetailData(entries, "平安-主卡", 2024, [
        { accountName: "平安-主卡", date: "2023-12-31", balance: 2000 },
      ]).summary,
    ).toMatchObject({ initialBalance: 2000, hasAnchor: true });
    const withAnchors = buildAccountDetailData(entries, "平安-主卡", 2024, [
      { accountName: "平安-主卡", date: "2024-01-02", balance: 800 },
      { accountName: "平安-主卡", date: "2024-03-01", balance: 5000 },
    ]);
    expect([
      withAnchors.displayAnchors.length,
      withAnchors.displayEntries.some((e) => e.isAnchor && e.primaryCategory === "余额锚点"),
    ]).toEqual([2, true]);
  });

  test("freedom, health, savings-rate, tx-analysis, comparison & currency", () => {
    expect(buildIncomeBreakdown(sampleTx, ["月薪"])).toMatchObject({
      activeIncome: 1000,
      passiveIncome: 500,
    });
    expect(buildIncomeBreakdown(sampleTx, ["本职", "月薪", "投资"])).toMatchObject({
      activeIncome: 1000,
      passiveIncome: 500,
    });
    expect([
      buildFreedomSummary(200, 500).isFree,
      buildFreedomSummary(0, 0).freedomRatio,
      buildReduceExpenseScenario(1000, 800, 20).isAchieved,
      buildReduceExpenseScenario(0, 0, 20).percentage,
      buildIncreaseIncomeScenario(1000, 500, 100).isAchieved,
      buildIncreaseIncomeScenario(0, 500, 50).percentage,
      buildSafeMonthlyData([]),
      buildSafeTotalIncome(Number.NaN),
      buildFinancialHealthResult([], [], 0, []).maxScore,
      buildSavingsRate(0, 100),
      buildSavingsRate(1000, 200),
    ]).toEqual([true, 0, true, 0, true, 0, [], 0, 100, 0, 80]);

    const sr = buildSavingsRateChartData([
      { month: "1月", income: 1000, expense: 400, balance: 600, count: 2 },
      { month: "2月", income: 0, expense: 100, balance: -100, count: 1 },
      { month: "3月", income: 500, expense: 600, balance: -100, count: 2 },
      { month: "4月", income: 0, expense: 0, balance: 0, count: 0 },
    ]);
    expect(sr.chartData[0]?.savingsRate).toBeCloseTo(60);
    expect(sr.chartData[1]?.savingsRate).toBeNull();
    expect(sr.chartData[1]?.savings).toBe(-100);
    expect(sr.chartData[3]?.savings).toBeNull();
    expect(sr.chartData[3]?.savingsRate).toBeNull();
    expect(sr.totals.bestMonth?.month).toBe("1月");
    expect(sr.totals.worstMonth?.month).toBe("3月");
    expect(
      buildActiveMonthlyData([
        { month: "1月", income: 0, expense: 0, balance: 0, count: 0 },
        { month: "2月", income: 100, expense: 0, balance: 100 },
      ]),
    ).toHaveLength(1);
    expect([
      hasMonthlyActivity({ income: 0, expense: 0, count: 0 }),
      hasMonthlyActivity({ income: 0, expense: 0, count: 1 }),
      hasMonthlyActivity({ income: 0, expense: 10 }),
      buildMonthlySavingsRate(100, 40, true),
      buildMonthlySavingsRate(0, 40, true),
      buildMonthlySavingsRate(100, 40, false),
    ]).toEqual([false, true, true, 60, null, null]);
    expect([
      buildSavingsRateSummary(sr.totals, 30).annualSavingsRate > 0,
      buildSavingsRateSummary(buildSavingsRateChartData([]).totals, 30).annualSavingsRate,
      sumCurrency([
        { amount: 10, currency: "CNY" },
        { amount: 200, currency: "USD" },
        { amount: -2, currency: "CNY" },
      ]),
      sumCurrency([{ amount: 200, currency: "USD" }], "USD"),
      sumCurrency([], "HKD"),
    ]).toEqual([true, 0, 8, 200, 0]);

    const inc = buildFilteredTransactions(sampleTx, "income");
    const m = [{ month: "1月", income: 1000, expense: 200, balance: 800 }];
    expect([
      inc.length,
      buildTotalAmount(inc),
      buildTopTransactions(sampleTx, 1).length,
      buildTransactionLabels("income").total,
      buildTransactionLabels("expense").total,
      buildAverageMonthly(buildMonthlyFiltered(m, "income"), "income"),
      buildAverageMonthly(buildMonthlyFiltered(m, "expense"), "expense"),
      buildAverageMonthly([], "expense"),
    ]).toEqual([2, 1500, 1, "总收入", "总支出", 1000, 200, 0]);

    const yvy = buildYearVsYearData(
      [
        { month: "一月", income: 5000, expense: 3000, balance: 2000, count: 3 },
        { month: "三月", income: 0, expense: 500, balance: -500, count: 1 },
        { month: "十月", income: 0, expense: 0, balance: 0, count: 0 },
      ],
      [{ month: "一月", income: 6000, expense: 2500, balance: 3500, count: 2 }],
    );
    expect([yvy.length, yvy[2]?.savingsRateA, yvy[9]?.incomeA, yvy[9]?.savingsRateA]).toEqual([
      12,
      null,
      null,
      null,
    ]);
    expect(yvy[0]?.savingsRateA).toBeCloseTo(40);
    expect(yvy[0]?.savingsRateB).toBeCloseTo((3500 / 6000) * 100);
    const mvm = buildMonthVsMonthData(
      "2024-01",
      { month: "一月", income: 5000, expense: 3000, balance: 2000, count: 2 },
      "2025-01",
      undefined,
    );
    expect(mvm[0]?.savingsRate).toBeCloseTo(40);
    expect(mvm[1]?.savingsRate).toBeNull();
    expect(mvm[1]?.income).toBeNull();
  });
});
