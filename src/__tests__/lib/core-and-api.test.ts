import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PRODUCT_CATEGORIES, STRATEGIES, TACTICS } from "@/lib/capital-enums";
import {
  createYAxisCurrencyFormatter,
  formatCurrency,
  formatCurrencyFull,
  formatCurrencyK,
  formatDate,
  getChartMargin,
} from "@/lib/chart-config";
import { formatOperationDate, getLocalDateString } from "@/lib/local-date";
import { FEATURE_PLAN_CALENDAR, isNavItemActive, NAV_GROUPS } from "@/lib/navigation";
import {
  CHART_COLORS,
  CHART_TOKENS,
  chartVar,
  currencyColor,
  getAvailabilityToken,
  getCurrencyToken,
  getMaturityToken,
  getProductCategoryToken,
  getProductToken,
  getStatusToken,
  getStrategyToken,
  getTacticsToken,
  hashToChartToken,
  maturityColor,
  PRODUCT_CATEGORY_TOKEN_MAP,
  STRATEGY_TOKEN_MAP,
  shadeChartColor,
  stableHash,
  statusColor,
  strategyColor,
  TACTICS_TOKEN_MAP,
  tacticsColor,
  withAlpha,
} from "@/lib/palette";
import {
  buildMonthlyData,
  parseTags,
  toDomainTransaction,
  toDomainTransfer,
} from "@/lib/transaction-mappers";
import { WorkerDbClient } from "@/lib/worker-db-client";

afterEach(() => vi.unstubAllGlobals());

describe("palette, chart-config, local-date & navigation", () => {
  test("palette tokens, color helpers, hashing & enum coverage", () => {
    expect(CHART_TOKENS).toHaveLength(24);
    expect(CHART_COLORS).toHaveLength(24);
    expect(withAlpha("chart-1", 0.5)).toBe("hsl(var(--chart-1) / 0.5)");
    expect(shadeChartColor("chart-1", 5)).toContain("calc(l + 5)");
    expect(shadeChartColor("chart-1", -5)).toContain("calc(l + -5)");
    expect(chartVar("chart-1")).toBe("hsl(var(--chart-1))");
    expect(stableHash("abc")).toBe(stableHash("abc"));
    expect(hashToChartToken("x")).toMatch(/^chart-\d+$/);

    for (const s of STRATEGIES) expect(STRATEGY_TOKEN_MAP[s]).toBeDefined();
    for (const t of TACTICS) expect(TACTICS_TOKEN_MAP[t]).toBeDefined();
    for (const c of PRODUCT_CATEGORIES) expect(PRODUCT_CATEGORY_TOKEN_MAP[c]).toBeDefined();

    expect(getStrategyToken("未知")).toMatch(/^chart-/);
    expect(getTacticsToken("未知")).toMatch(/^chart-/);
    expect(getStatusToken("已成立")).toBeTruthy();
    expect(getStatusToken("未知")).toMatch(/^chart-/);
    expect(getCurrencyToken("CNY")).toBeTruthy();
    expect(getCurrencyToken("EUR")).toMatch(/^chart-/);
    expect(getMaturityToken("已可用")).toBeTruthy();
    expect(getMaturityToken("未知")).toMatch(/^chart-/);
    expect(getProductCategoryToken("理财产品")).toBeTruthy();
    expect(getProductCategoryToken("未知")).toMatch(/^chart-/);
    expect(getProductToken("P1", "理财产品")).toBe(getProductCategoryToken("理财产品"));
    expect(getProductToken("P1", null)).toBe(hashToChartToken("P1"));
    expect(
      [
        getAvailabilityToken(null, "计划中"),
        getAvailabilityToken(0, "已成立"),
        getAvailabilityToken(5, "已成立"),
        getAvailabilityToken(20, "已成立"),
        getAvailabilityToken(60, "已成立"),
        getAvailabilityToken(120, "已成立"),
      ].every(Boolean),
    ).toBe(true);
    expect(
      [
        strategyColor("长期理财"),
        tacticsColor("理财产品"),
        currencyColor("CNY"),
        statusColor("已成立"),
        maturityColor("已可用"),
      ].every((v) => v.includes("var(--")),
    ).toBe(true);
  });

  test("chart-config, local-date, navigation & basalt theme bootstrap", () => {
    expect(formatCurrency(1234.56)).toBe("¥1,234.56");
    expect(formatCurrencyFull(1234.56)).toBe("¥1,234.56");
    expect(formatCurrencyK(15000)).toBe("¥15.00k");
    expect(formatCurrencyK(500)).toBe("¥0.50k");
    expect(formatDate("2026-03-15")).toContain("2026");
    expect(getChartMargin("small").left).toBeLessThan(getChartMargin("large").left);
    expect(createYAxisCurrencyFormatter("k")(10000)).toBe("¥10.00k");
    expect(createYAxisCurrencyFormatter("standard")(1000)).toBe("¥1,000.00");

    expect(getLocalDateString(new Date("2026-04-10T18:00:00Z"))).toBe("2026-04-11");
    expect(formatOperationDate("2026-04-10T12:00:00Z")).toBe("2026-04-10");
    expect(formatOperationDate("2026-04-10")).toBe("2026-04-10");
    expect(formatOperationDate("")).toBe("");

    expect(FEATURE_PLAN_CALENDAR).toBe(true);
    expect(NAV_GROUPS.some((g) => g.label === "资金计划")).toBe(true);
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/funds", "/")).toBe(false);
    expect(isNavItemActive("/analyses/123", "/analyses")).toBe(true);
    expect(isNavItemActive("/funds", "/funds")).toBe(true);
    expect(isNavItemActive("/funds-other", "/funds")).toBe(false);

    const script = readFileSync("index.html", "utf8").match(/<script>(.*?)<\/script>/s)?.[1] ?? "";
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
  });
});

describe("transaction-mappers & WorkerDbClient boundary", () => {
  test("parseTags, toDomainTransaction, toDomainTransfer & buildMonthlyData", () => {
    expect(parseTags(["a", 1, "b"])).toEqual(["a", "b"]);
    expect(parseTags('["a","b"]')).toEqual(["a", "b"]);
    expect(parseTags("{}")).toEqual([]);
    expect(parseTags("bad-json")).toEqual([]);
    expect(parseTags(null)).toEqual([]);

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
    const tr = toDomainTransfer({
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
    });
    expect(tr).toMatchObject({ inflowAmount: 10, outflowAmount: 5 });
    expect(toDomainTransfer({ id: "tr2", date: "2026-03-10" })).toMatchObject({
      inflowAmount: 0,
      outflowAmount: 0,
    });

    const monthly = buildMonthlyData([tx, { ...tx, id: "t2", type: "income", amount: 100 }]);
    expect(monthly[2]).toMatchObject({ income: 100, expense: 35.5, balance: 64.5 });
  });

  test("WorkerDbClient enforces numeric If-Match and recurring endpoints", async () => {
    const mockFetch = vi.fn().mockImplementation(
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
