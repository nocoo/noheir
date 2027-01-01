import { afterEach, describe, expect, test, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import {
  currencySymbol,
  formatCents,
  formatCompactMoney,
  formatCurrency,
  formatCurrencyFull,
  formatCurrencyK,
  formatDate,
  formatMoney,
} from "@/lib/chart-config";
import {
  diffCalendarDays,
  formatLocalDateTime,
  formatOperationDate,
  getLocalDateString,
} from "@/lib/local-date";
import {
  buildBreadcrumbsForPath,
  FEATURE_PLAN_CALENDAR,
  getPageTitleForPath,
  isNavItemActive,
  NAV_GROUPS,
} from "@/lib/navigation";
import {
  CHART_COLORS,
  CHART_TOKENS,
  chartInk,
  chartVar,
  getAvailabilityToken,
  getChartColor,
  getCurrencyToken,
  getProductCategoryToken,
  getProductToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  hashToChartToken,
  PLAN_COLOR_TOKENS,
  shadeChartColor,
  stableHash,
  strategyColor,
  withAlpha,
} from "@/lib/palette";
import {
  buildMonthlyData,
  parseTags,
  toDomainTransaction,
  toDomainTransfer,
} from "@/lib/transaction-mappers";
import { cn } from "@/lib/utils";
import { WorkerDbClient } from "@/lib/worker-db-client";

afterEach(() => vi.unstubAllGlobals());

describe("core utilities, theme bootstrap & WorkerDbClient", () => {
  test("palette, chart-config, local-date, navigation & basalt theme", () => {
    expect([
      CHART_TOKENS.length,
      CHART_COLORS.length,
      PLAN_COLOR_TOKENS.length,
      getChartColor(0) === getChartColor(5),
      getChartColor(-1),
      withAlpha("chart-1", 0.5),
      chartVar("chart-1"),
    ]).toEqual([
      24,
      5,
      10,
      true,
      CHART_COLORS[4]!,
      "hsl(var(--basalt-chart-1) / 0.5)",
      "hsl(var(--basalt-chart-1))",
    ]);
    expect(shadeChartColor("chart-1", 5)).toContain("calc(l + 5)");
    expect(chartInk("chart-1")).toContain("color-mix(in srgb, hsl(var(--basalt-chart-1))");
    expect(stableHash("abc")).toBe(stableHash("abc"));
    expect(hashToChartToken("x")).toMatch(/^chart-\d+$/);
    for (const tok of [
      getStrategyToken("长期理财"),
      getStrategyToken("未知"),
      getTacticsToken("理财产品"),
      getTacticsToken("未知"),
      getStatusToken("已成立"),
      getStatusToken("未知"),
      getCurrencyToken("CNY"),
      getCurrencyToken("EUR"),
      getProductCategoryToken("理财产品"),
      getProductCategoryToken("未知"),
      getProductToken("P1", "理财产品"),
      getProductToken("P1", null),
      getAvailabilityToken(null, "计划中"),
      getAvailabilityToken(0, "已成立"),
      getAvailabilityToken(5, "已成立"),
    ])
      expect(tok).toMatch(/^chart-/);
    expect(strategyColor("长期理财")).toContain("var(--");

    expect([
      currencySymbol("CNY"),
      currencySymbol("USD"),
      currencySymbol("HKD"),
      currencySymbol("EUR"),
      formatCurrency(1234.56),
      formatCurrencyFull(-1234.56, "USD"),
      formatMoney(50, "HKD", { signed: true, decimals: 0 }),
      formatMoney(0, "CNY", { signed: true }),
      formatCurrencyK(15000),
      formatCompactMoney(250_000_000, "CNY"),
      formatCompactMoney(-1500, "USD"),
      formatCompactMoney(500, "HKD"),
      formatCents(12345, "CNY", true),
      formatCents(-500, "USD"),
      formatDate("2026-03-15").includes("2026"),
    ]).toEqual([
      "¥",
      "$",
      "HK$",
      "EUR ",
      "¥1,234.56",
      "-$1,234.56",
      "+HK$50",
      "¥0.00",
      "¥1.5万",
      "¥2.5亿",
      "-$1.5k",
      "HK$500",
      "+CNY 123.45",
      "-USD 5.00",
      true,
    ]);
    expect([
      getLocalDateString(new Date("2026-04-10T18:00:00Z")),
      formatOperationDate("2026-04-10T12:00:00Z"),
      formatOperationDate(""),
      formatLocalDateTime("2026-04-10T18:30:00Z"),
      formatLocalDateTime("not-a-date"),
      diffCalendarDays("2026-04-15", "2026-04-11"),
    ]).toEqual(["2026-04-11", "2026-04-10", "", "2026-04-11 02:30", "not-a-date", 4]);
    expect(FEATURE_PLAN_CALENDAR && NAV_GROUPS.some((g) => g.label === "资金计划")).toBe(true);
    expect([
      buildBreadcrumbsForPath("/"),
      buildBreadcrumbsForPath("/analyses"),
      buildBreadcrumbsForPath("/analyses/r1", "九月复盘"),
      buildBreadcrumbsForPath("/analyses/r1"),
      buildBreadcrumbsForPath("/terms"),
      buildBreadcrumbsForPath("/unknown-xyz"),
    ]).toEqual([
      [{ label: "首页" }],
      [{ label: "首页", href: "/" }, { label: "总览" }, { label: "分析报告" }],
      [
        { label: "首页", href: "/" },
        { label: "总览" },
        { label: "分析报告", href: "/analyses" },
        { label: "九月复盘" },
      ],
      [
        { label: "首页", href: "/" },
        { label: "总览" },
        { label: "分析报告", href: "/analyses" },
        { label: "详情" },
      ],
      [{ label: "首页", href: "/" }, { label: "系统" }, { label: "服务条款" }],
      [{ label: "首页", href: "/" }],
    ]);
    expect([
      isNavItemActive("/", "/"),
      isNavItemActive("/capital/units", "/"),
      isNavItemActive("/capital/units", "/capital"),
      isNavItemActive("/capital/units", "/capital/units"),
      isNavItemActive("/analyses/123", "/analyses"),
      isNavItemActive("/capital", "/capital"),
      isNavItemActive("/capital-other", "/capital"),
    ]).toEqual([true, false, false, true, true, true, false]);

    expect([
      getPageTitleForPath("/login"),
      getPageTitleForPath("/"),
      getPageTitleForPath("/cashflow"),
      getPageTitleForPath("/compare"),
      getPageTitleForPath("/accounts"),
      getPageTitleForPath("/accounts/settings"),
      getPageTitleForPath("/health"),
      getPageTitleForPath("/capital"),
      getPageTitleForPath("/capital/units"),
      getPageTitleForPath("/capital/logs"),
      getPageTitleForPath("/capital/products"),
      getPageTitleForPath("/plan"),
      getPageTitleForPath("/settings"),
      getPageTitleForPath("/api-keys"),
      getPageTitleForPath("/analyses"),
      getPageTitleForPath("/analyses/r1", "九月复盘"),
      getPageTitleForPath("/analyses/r1"),
      getPageTitleForPath("/data"),
      getPageTitleForPath("/terms"),
      getPageTitleForPath("/privacy"),
      getPageTitleForPath("/unknown-xyz"),
    ]).toEqual([
      "登录 - noheir",
      "总览 - noheir",
      "收支分析 - noheir",
      "时段对比 - noheir",
      "账户管理 - noheir",
      "账户配置 - noheir",
      "财务健康 - noheir",
      "资金总览 - noheir",
      "资金单元 - noheir",
      "投放流水 - noheir",
      "产品目录 - noheir",
      "资金计划 - noheir",
      "财务设置 - noheir",
      "API 密钥 - noheir",
      "分析报告 - noheir",
      "九月复盘 - 分析报告 - noheir",
      "分析报告详情 - noheir",
      "数据管理 - noheir",
      "服务条款 - noheir",
      "隐私政策 - noheir",
      "noheir - 个人财务管理",
    ]);

    expect(
      cn("font-basalt-display text-basalt-3xl leading-basalt-tight font-semibold", "text-income"),
    ).toBe("font-basalt-display text-basalt-3xl leading-basalt-tight font-semibold text-income");
    expect(cn("text-basalt-xs", "text-basalt-3xl")).toBe("text-basalt-3xl");

    const html = readFileSync("index.html", "utf8");
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).not.toMatch(/<script>.*?<\/script>/s);
    const script = readFileSync("public/theme-init.js", "utf8");
    for (const [stored, dark, mode] of [
      ["system", true, "dark"],
      ["system", false, "light"],
      [null, true, "dark"],
      ["light", true, "light"],
      ["dark", false, "dark"],
    ] as const) {
      const classes = new Set<string>();
      const root = {
        dataset: {} as Record<string, string>,
        classList: {
          add: (n: string) => classes.add(n),
          toggle: (n: string, on: boolean) => (on ? classes.add(n) : classes.delete(n)),
        },
      };
      runInNewContext(script, {
        localStorage: { getItem: (k: string) => (k === "theme" ? stored : "swapped") },
        matchMedia: () => ({ matches: dark }),
        document: { documentElement: root },
      });
      expect(
        classes.has(mode) && root.dataset.mode === mode && classes.has("color-scheme-swapped"),
      ).toBe(true);
    }
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).not.toMatch(
      /--(?:color-)?(?:primary|background|foreground|card|secondary|muted|accent)(?:-foreground)?:/,
    );
    expect(css).toContain('--basalt-font-sans: "Inter Variable"');
    expect(css).toContain("--income: 160 84% 26%;");
    expect(css).toContain("--expense: 350 80% 44%;");
    expect(css).toContain("--badge-chart-mix: 42%;");
    expect(css).toContain("--badge-chart-mix: 72%;");
  });

  test("transaction-mappers & WorkerDbClient If-Match guard", async () => {
    expect([
      parseTags(["a", 1, "b"]),
      parseTags('["a","b"]'),
      parseTags("{}"),
      parseTags("bad"),
      parseTags(null),
    ]).toEqual([["a", "b"], ["a", "b"], [], [], []]);
    const tx = toDomainTransaction({
      id: "t1",
      date: "2026-03-10",
      year: 2026,
      month: 3,
      primaryCategory: "餐饮",
      secondaryCategory: "日常",
      tertiaryCategory: "午餐",
      amountCents: 3550,
      type: "expense",
      account: "招行",
      currency: "CNY",
      tags: '["food"]',
      note: "n",
    });
    expect(tx).toMatchObject({ amount: 35.5, tags: ["food"] });
    expect(toDomainTransaction({ id: "t2", date: "2026-01-01" })).toMatchObject({
      amount: 0,
      currency: "CNY",
      secondaryCategory: null,
    });
    expect(
      toDomainTransfer({
        id: "tr1",
        date: "2026-03-10",
        year: 2026,
        month: 3,
        day: 10,
        primaryCategory: "转账",
        secondaryCategory: "内部",
        transactionType: "转出",
        inflowAmountCents: 1000,
        outflowAmountCents: 500,
        account: "招行",
        currency: "CNY",
        tags: '["a"]',
        note: "t",
      }),
    ).toMatchObject({ inflowAmount: 10, outflowAmount: 5 });
    expect(toDomainTransfer({ id: "tr2", date: "2026-03-10" })).toMatchObject({
      inflowAmount: 0,
      outflowAmount: 0,
    });
    expect(
      buildMonthlyData([tx, { ...tx, id: "t2", type: "income", amount: 100 }])[2],
    ).toMatchObject({
      income: 100,
      expense: 35.5,
      balance: 64.5,
      count: 2,
    });
    expect(buildMonthlyData([tx])[0]?.count).toBe(0);

    const mockFetch = vi
      .fn<(_url: string, init?: RequestInit) => Promise<Response>>()
      .mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              categories: [],
              rules: [],
              category: { id: "c1" },
              rule: { id: "r1" },
            }),
            { status: 200 },
          ),
      );
    vi.stubGlobal("fetch", mockFetch);
    const client = new WorkerDbClient();
    await client.listExpenseCategories();
    await client.createExpenseCategory({ name: "Home", colorToken: "chart-1" });
    await client.updateExpenseCategory("c1", { name: "Home2" }, 1);
    await client.deleteExpenseCategory("c1", 2);
    await client.listRecurringExpenses();
    await client.createRecurringExpense({
      name: "Rent",
      amountCents: 1000,
      currency: "CNY",
      frequency: "monthly",
      interval: 1,
      dayOfMonth: 1,
      startDate: "2026-01-01",
    });
    await client.updateRecurringExpense("r1", { name: "Rent2" }, 1);
    await client.transitionRecurringExpense("r1", "pause", 2);
    await client.deleteRecurringExpense("r1", 3);
    expect(
      mockFetch.mock.calls.some(
        ([, init]) => (init?.headers as Record<string, string> | undefined)?.["If-Match"] === '"1"',
      ),
    ).toBe(true);
    await expect(
      client.updateProduct("p1", { name: "x" }, undefined as unknown as number),
    ).rejects.toThrow();
    await expect(client.deleteUnit("u1", 1.5)).rejects.toThrow();
  });
});
