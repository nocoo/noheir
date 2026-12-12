import { describe, expect, test } from "vitest";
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
  buildAverageMonthly,
  buildFilteredTransactions,
  buildFinancialHealthResult,
  buildFreedomSummary,
  buildIncomeBreakdown,
  buildIncreaseIncomeScenario,
  buildMonthlyFiltered,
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
const sampleTx: DomainTransaction[] = [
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
  test("account analysis summaries, groups, pie & chart data", () => {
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
    expect(buildPieData(data, 1)[0]?.percentage).toBeGreaterThan(0);
    expect(buildPieData(data, 99)[0]?.name).toBe("其他");
    expect(buildPieData([], 1)).toEqual([]);
    expect(buildChartData(data)[0]).toHaveProperty("income");
  });

  test("account detail entries & anchors", () => {
    const entries = buildBalanceEntries(sampleTx.slice(0, 2), [makeTr()]);
    expect(entries).toHaveLength(4);
    expect(buildUniqueAccounts(entries)).toContain("平安-主卡");
    expect(buildAccountDetailData(entries, "", 2024, []).summary).toBeNull();
    expect(buildAccountDetailData(entries, "不存在", 2024, []).summary).toBeNull();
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
    expect(withAnchors.displayAnchors).toHaveLength(2);
    expect(
      withAnchors.displayEntries.some((e) => e.isAnchor && e.primaryCategory === "余额锚点"),
    ).toBe(true);
  });

  test("freedom, health, savings-rate, tx-analysis, comparison & currency", () => {
    expect(buildIncomeBreakdown(sampleTx, ["月薪"])).toMatchObject({
      activeIncome: 1000,
      passiveIncome: 500,
    });
    expect(buildFreedomSummary(200, 500).isFree).toBe(true);
    expect(buildFreedomSummary(0, 0).freedomRatio).toBe(0);
    expect(buildReduceExpenseScenario(1000, 800, 20).isAchieved).toBe(true);
    expect(buildReduceExpenseScenario(0, 0, 20).percentage).toBe(0);
    expect(buildIncreaseIncomeScenario(1000, 500, 100).isAchieved).toBe(true);
    expect(buildIncreaseIncomeScenario(0, 500, 50).percentage).toBe(0);

    expect(buildSafeMonthlyData([])).toEqual([]);
    expect(buildSafeTotalIncome(Number.NaN)).toBe(0);
    expect(buildFinancialHealthResult([], [], 0, []).maxScore).toBe(100);
    expect([buildSavingsRate(0, 100), buildSavingsRate(1000, 200)]).toEqual([0, 80]);

    const sr = buildSavingsRateChartData([
      { month: "1月", income: 1000, expense: 400, balance: 600 },
      { month: "2月", income: 0, expense: 100, balance: -100 },
      { month: "3月", income: 500, expense: 600, balance: -100 },
    ]);
    expect(sr.chartData[0]?.savingsRate).toBeCloseTo(60);
    expect(buildSavingsRateSummary(sr.totals, 30).annualSavingsRate).toBeGreaterThan(0);
    expect(
      buildSavingsRateSummary(buildSavingsRateChartData([]).totals, 30).annualSavingsRate,
    ).toBe(0);

    expect(
      sumCurrency([
        { amount: 10, currency: "CNY" },
        { amount: 200, currency: "USD" },
        { amount: -2, currency: "CNY" },
      ]),
    ).toBe(8);
    expect(sumCurrency([{ amount: 200, currency: "USD" }], "USD")).toBe(200);
    expect(sumCurrency([], "HKD")).toBe(0);

    const inc = buildFilteredTransactions(sampleTx, "income");
    expect(inc).toHaveLength(2);
    expect(buildTotalAmount(inc)).toBe(1500);
    expect(buildTopTransactions(sampleTx, 1)).toHaveLength(1);
    expect(buildTransactionLabels("income").total).toBe("总收入");
    expect(buildTransactionLabels("expense").total).toBe("总支出");
    const m = [{ month: "1月", income: 1000, expense: 200, balance: 800 }];
    expect(buildAverageMonthly(buildMonthlyFiltered(m, "income"), "income")).toBe(1000);
    expect(buildAverageMonthly(buildMonthlyFiltered(m, "expense"), "expense")).toBe(200);
    expect(buildAverageMonthly([], "expense")).toBe(0);

    const yvy = buildYearVsYearData(
      [
        { month: "一月", income: 5000, expense: 3000, balance: 2000 },
        { month: "三月", income: 0, expense: 500, balance: -500 },
      ],
      [{ month: "一月", income: 6000, expense: 2500, balance: 3500 }],
    );
    expect(yvy).toHaveLength(12);
    expect(yvy[0]?.savingsRateA).toBeCloseTo(40);
    expect(yvy[2]?.savingsRateA).toBe(0);
    const mvm = buildMonthVsMonthData(
      "2024-01",
      { month: "一月", income: 5000, expense: 3000, balance: 2000 },
      "2025-01",
      undefined,
    );
    expect(mvm[0]?.savingsRate).toBeCloseTo(40);
    expect(mvm[1]?.savingsRate).toBe(0);
  });
});
