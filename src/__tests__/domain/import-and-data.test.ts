import { describe, expect, test } from "vitest";
import {
  buildAnalysisFilters,
  buildAnalysisInput,
  createAnalysisDraft,
  reportRevisionState,
  safeReportUrl,
} from "@/domain/analyses";
import { type Analysis, financialPreferencesSchema } from "@/domain/api-contract";
import {
  buildDataHealthMetrics,
  buildDataSummary,
  buildYearlyStats,
  formatCurrency,
  getHealthLabel,
  getHealthScore,
} from "@/domain/data-management";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  findSecondaryCategory,
} from "@/domain/import/category-mapping";
import { parseChineseCSV } from "@/domain/import/parse-chinese-csv";
import { parseChineseTransferCSV } from "@/domain/import/parse-chinese-transfer-csv";
import type { DomainTransaction, DomainTransfer } from "@/domain/types";

const makeTx = (over: Partial<DomainTransaction> = {}): DomainTransaction => ({
  id: "1",
  date: "2026-03-15",
  year: 2026,
  month: 3,
  primaryCategory: "餐饮",
  secondaryCategory: "外卖",
  tertiaryCategory: "午餐",
  amount: 35,
  account: "招商银行",
  type: "expense",
  currency: "CNY",
  tags: [],
  note: null,
  ...over,
});

const makeTr = (over: Partial<DomainTransfer> = {}): DomainTransfer => ({
  id: "1",
  date: "2026-03-15",
  year: 2026,
  month: 3,
  day: 15,
  primaryCategory: "转账",
  secondaryCategory: null,
  transactionType: "transfer-out",
  inflowAmount: 0,
  outflowAmount: 1000,
  account: "招商银行",
  currency: "CNY",
  tags: [],
  note: null,
  ...over,
});

describe("CSV import & category mapping", () => {
  const header = "日期,交易分类,交易类型,流入金额,流出金额,币种,资金账户,标签,备注";

  test("category mapping defaults & lookups", () => {
    expect(Object.keys(DEFAULT_EXPENSE_CATEGORIES)).toHaveLength(12);
    expect(Object.keys(DEFAULT_INCOME_CATEGORIES)).toHaveLength(4);
    expect(findSecondaryCategory("支出", "吃饭", "expense")).toBe("日常吃喝");
    expect(findSecondaryCategory("收入", "工资", "income")).toBe("薪资收入");
    expect(findSecondaryCategory("支出", "日常吃喝", "expense")).toBe("日常吃喝");
    expect(findSecondaryCategory("收入", "薪资收入", "income")).toBe("薪资收入");
    expect(findSecondaryCategory("支出", "不存在", "expense")).toBeNull();
  });

  test("parseChineseCSV parses income/expense, balance adjust, slash categories, tags, quotes & errors", () => {
    const csv = [
      `\uFEFF${header}`,
      '2025-03-15,支出,吃饭,0.00,35.50,人民币,支付宝,"餐饮,加班","午餐,外卖"',
      "2025-01-10,收入,工资,25000.00,0.00,人民币,招商银行,,一月薪资",
      "2025-01-01,收入,余额调整,100.00,0.00,人民币,支付宝,,",
      "2025-01-02,支出,余额调整,0.00,50.00,人民币,支付宝,,",
      "2025-02-01,支出,生活/未知三级,0.00,12.34,人民币,微信,,",
      "2025-02-02,转账,内部转账,100.00,0.00,人民币,微信,,ignored",
      "bad-date,支出,吃饭,0,10,人民币,微信,,",
      "2025-02-03,支出,吃饭,0,0,人民币,微信,,zero",
      "2025-02-04,支出,吃饭,abc,def,人民币,微信,,nan",
      "2025-02-05,未知,吃饭,10,0,人民币,微信,,unknown-type",
      "2025-02-06,支出,吃饭,0,10,人民币,,,no-account",
    ].join("\n");
    const r = parseChineseCSV(csv);
    expect(r.transactions.length).toBeGreaterThanOrEqual(6);
    expect(r.errors.length).toBeGreaterThanOrEqual(1);
    expect(r.transactions[0]).toMatchObject({
      type: "expense",
      amountCents: 3550,
      secondaryCategory: "日常吃喝",
      tags: '["餐饮","加班"]',
      note: "午餐,外卖",
      hasSecondaryMapping: true,
    });
    expect(r.transactions[1]).toMatchObject({
      type: "income",
      amountCents: 2500000,
      secondaryCategory: "薪资收入",
    });
    expect(r.transactions[2]?.tertiaryCategory).toBe("对账收入");
    expect(r.transactions[3]?.tertiaryCategory).toBe("对账支出");
    expect(r.transactions[4]).toMatchObject({
      tertiaryCategory: "生活",
      hasSecondaryMapping: false,
    });
    expect(parseChineseCSV("").errors.length).toBeGreaterThan(0);
    expect(parseChineseCSV("bad,header").errors.length).toBeGreaterThan(0);
    expect(parseChineseCSV(header).errors.length).toBeGreaterThan(0);
  });

  test("parseChineseTransferCSV parses transfers and reports invalid input", () => {
    const trHeader = "日期,收支大类,交易分类,交易类型,流入金额,流出金额,币种,资金账户,标签,备注";
    const csv = [
      `\uFEFF${trHeader}`,
      '2025-03-15,转账,内部,转账,0.00,1000.50,人民币,招行,"理财,长期","转入,基金"',
      "2025-03-16,转账,内部,转账,1000.50,0.00,美元,招行,,",
      "2025-03-17,支出,餐饮,吃饭,0.00,20.00,人民币,微信,,skip",
      "bad-date,转账,内部,转账,0,10,人民币,招行,,",
      "2025-03-18,转账,内部,转账,0,0,人民币,招行,,zero",
      "2025-03-19,转账,内部,转账,0,10,人民币,,,no-account",
    ].join("\n");
    const r = parseChineseTransferCSV(csv);
    expect(r.transfers.length).toBeGreaterThanOrEqual(2);
    expect(r.transfers[0]).toMatchObject({
      outflowAmountCents: 100050,
      inflowAmountCents: 0,
      account: "招行",
    });
    expect(r.transfers[1]).toMatchObject({ inflowAmountCents: 100050, currency: "美元" });
    expect(r.errors.length).toBeGreaterThanOrEqual(1);
    expect(parseChineseTransferCSV("").errors.length).toBeGreaterThan(0);
    expect(parseChineseTransferCSV("bad,header").errors.length).toBeGreaterThan(0);
    expect(parseChineseTransferCSV(trHeader).errors.length).toBeGreaterThan(0);
  });
});

describe("data-management, analyses & api-contract", () => {
  test("data-management yearly stats, health metrics, summary & labels", () => {
    expect([formatCurrency(350000), formatCurrency(0)]).toEqual(["¥3,500.00", "¥0.00"]);
    expect(buildYearlyStats([], [], 2025).dateRange).toBeNull();
    const txs = [
      makeTx({ type: "income", amount: 10000, date: "2026-01-15" }),
      makeTx({ id: "2", type: "expense", amount: 3500, month: 4, date: "2026-06-20" }),
      makeTx({ id: "3", amount: 0, secondaryCategory: "其他", tertiaryCategory: "未知分类" }),
      makeTx({ id: "4", year: 2025, type: "income", amount: 3000, date: "2025-06-15" }),
    ];
    const stats = buildYearlyStats(txs.slice(0, 2), [makeTr({ account: "支付宝" })], 2026);
    expect(stats).toMatchObject({
      totalIncome: 1000000,
      totalExpense: 350000,
      netAmount: 650000,
      monthsCovered: [3, 4],
    });
    expect(buildDataSummary(txs, [makeTr()]).years).toEqual([2026, 2025]);

    expect(getHealthScore(buildDataHealthMetrics([]))).toBe(100);
    const metrics = buildDataHealthMetrics(txs.slice(0, 3));
    expect(metrics).toMatchObject({
      zeroAmounts: 1,
      missingSecondaryMappings: 1,
      dateRange: { start: "2026-01-15", end: "2026-06-20" },
    });
    expect(getHealthScore(metrics)).toBeLessThan(100);
    expect([95, 85, 60, 40].map(getHealthLabel)).toEqual(["优秀", "良好", "一般", "较差"]);
  });

  test("analyses drafts, filters, revision state & URL sanitization", () => {
    const draft = createAnalysisDraft(undefined, 4, "2026-10-20");
    expect(
      buildAnalysisInput({ ...draft, title: "Report", author: " ", model: " ", externalId: " " }),
    ).toMatchObject({
      title: "Report",
      author: null,
      model: null,
      externalId: null,
    });
    const report = {
      title: "Annual",
      markdown: "# ok",
      externalId: "ext1",
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
      currencies: ["USD"],
      dataRevision: 3,
      author: "Writer",
      model: "Model",
      evidence: [{ resource: "transactions", ids: ["t1"], dataRevision: 3 }],
    } as Analysis;
    expect(buildAnalysisInput(createAnalysisDraft(report, 4, "2026-10-20"))).toMatchObject(report);

    expect(
      Object.fromEntries(
        buildAnalysisFilters(
          new URLSearchParams(
            "q=+Cash+&currency=USD&startDate=2026-01-01&endDate=2026-12-31&cursor=abc&admin=true",
          ),
        ),
      ),
    ).toEqual({
      q: "Cash",
      currency: "USD",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      cursor: "abc",
      limit: "50",
    });
    expect(
      buildAnalysisFilters(new URLSearchParams(), {
        q: "New",
        currency: "",
        startDate: "",
        endDate: "",
      }).has("cursor"),
    ).toBe(false);
    expect(() => buildAnalysisFilters(new URLSearchParams("currency=BOGUS"))).toThrow();
    expect(() =>
      buildAnalysisFilters(new URLSearchParams("startDate=2026-12-31&endDate=2026-01-01")),
    ).toThrow();

    expect([
      reportRevisionState(3, 3),
      reportRevisionState(2, 3),
      reportRevisionState(4, 3),
      reportRevisionState(2, undefined),
    ]).toEqual(["current", "changed", "unverified", "unverified"]);
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "//evil",
      "vbscript:x",
      "file:///a",
      "https://u:p@e.test",
      "relative",
      "https://e.test/a b",
    ]) {
      expect(safeReportUrl(bad)).toBe("");
    }
    for (const ok of [
      "https://example.test/p",
      "http://example.test",
      "mailto:a@b.test",
      "/analyses/id",
      "#sec",
    ]) {
      expect(safeReportUrl(ok)).toBe(ok);
    }
  });

  test("financialPreferencesSchema defaults, bounds, intervals & strictness", () => {
    expect(financialPreferencesSchema.parse({})).toEqual({
      savingsRateTarget: 30,
      expectedReturnRate: 4,
      minReturnRate: 2,
      maxReturnRate: 8,
      activeIncomeCategories: [],
      fixedExpenseCategories: [],
    });
    expect(
      financialPreferencesSchema.parse({
        minReturnRate: -10,
        maxReturnRate: -5,
        activeIncomeCategories: [" Salary "],
      }),
    ).toMatchObject({
      minReturnRate: -10,
      activeIncomeCategories: ["Salary"],
    });
    for (const bad of [
      { minReturnRate: 9, maxReturnRate: 8 },
      { minReturnRate: 9 },
      { maxReturnRate: 1 },
      { savingsRateTarget: -1 },
      { savingsRateTarget: 101 },
      { expectedReturnRate: 101 },
      { activeIncomeCategories: [" "] },
      { ownerId: "x" },
      { siteName: "x" },
    ]) {
      expect(financialPreferencesSchema.safeParse(bad).success).toBe(false);
    }
  });
});
