import { describe, expect, test } from "vitest";
import { API_SCOPES, type ApiKeyInfo } from "@/domain/api-contract";
import {
  applyBatchAccountTypes,
  buildAccountTypesUpdate,
  getUniqueAccounts,
  groupAccountsByType,
  mergeAccountNames,
  updateAccountConfig,
} from "@/domain/settings/account-types";
import { buildKeyInput, getKeyStatus, KEY_PRESETS, toggleScope } from "@/domain/settings/api-keys";
import {
  calculateAnchorDifferences,
  calculateBalanceAtDate,
  getDifferenceLevel,
  groupAnchorsByAccount,
} from "@/domain/settings/balance-anchors";
import {
  countSelectedInGroup,
  toggleAllInGroup,
  toggleCategory,
} from "@/domain/settings/categories";
import {
  DEFAULT_FIXED_EXPENSE_HINTS,
  getExpenseTypeDescription,
  getExpenseTypeLabel,
  isFixedExpense,
  toggleFixedExpenseCategory,
} from "@/domain/settings/expense-categories";
import {
  DEFAULT_ACTIVE_INCOME_HINTS,
  getIncomeTypeDescription,
  getIncomeTypeLabel,
  isActiveIncome,
  toggleActiveIncomeCategory,
} from "@/domain/settings/income-categories";
import {
  clampMaxReturnRate,
  clampMinReturnRate,
  clampReturnRate,
  DEFAULT_MAX_RETURN_RATE,
  DEFAULT_MIN_RETURN_RATE,
  getReturnRateBgClass,
  getReturnRateDescription,
  getReturnRateStatus,
  getReturnRateTextClass,
} from "@/domain/settings/return-rate";
import { clampSavingsRate, getSavingsRateTone } from "@/domain/settings/savings-rate";
import {
  getSiteNameDisplay,
  normalizeSiteName,
  validateSiteName,
} from "@/domain/settings/site-name";
import {
  COLOR_SCHEME_OPTIONS,
  getExpenseColorHex,
  getExpenseColorHsl,
  getExpenseTextClass,
  getIncomeColorHex,
  getIncomeColorHsl,
  getIncomeTextClass,
  isValidColorScheme,
  isValidTheme,
  normalizeColorScheme,
  normalizeTheme,
  THEME_OPTIONS,
  VALID_COLOR_SCHEMES,
  VALID_THEMES,
} from "@/domain/settings/theme";

describe("settings domain", () => {
  test("account-types deduplication, merge, updates & grouping", () => {
    expect(getUniqueAccounts([{ account: "B" }, { account: "A" }, { account: "A" }])).toEqual([
      "A",
      "B",
    ]);
    expect(
      mergeAccountNames(
        ["B", "A"],
        [{ accountName: "C" }, { accountName: "A" }],
        [{ accountName: "D" }],
      ),
    ).toEqual(["A", "B", "C", "D"]);
    const updated = buildAccountTypesUpdate([], "A", "debit");
    expect(updated[0]).toMatchObject({
      accountName: "A",
      type: "debit",
      status: "active",
      includeInNetWorth: true,
      isUnitMirrored: false,
    });
    expect(
      updateAccountConfig(updated, "A", {
        status: "archived",
        includeInNetWorth: false,
        isUnitMirrored: true,
        note: "x",
      })[0],
    ).toMatchObject({
      status: "archived",
      note: "x",
    });
    expect(applyBatchAccountTypes([], ["A", "B"], "credit")).toHaveLength(2);
    expect(
      groupAccountsByType(
        ["A", "B", "Closed"],
        [
          { accountName: "A", type: "debit", status: "active" },
          { accountName: "Closed", type: "credit", status: "archived" },
        ],
      ),
    ).toMatchObject({ debit: ["A"], unclassified: ["B"], credit: [] });
  });

  test("api-keys presets, validation & status precedence", () => {
    for (const preset of Object.values(KEY_PRESETS)) {
      expect(preset.length).toBeGreaterThan(0);
      expect(new Set(preset).size).toBe(preset.length);
      expect(preset.every((s) => API_SCOPES.includes(s))).toBe(true);
      expect(preset.some((s) => s.endsWith(":delete") || s === "data:replace")).toBe(false);
    }
    expect(KEY_PRESETS.reports).toContain("analyses:write");
    expect(KEY_PRESETS.analyst.every((s) => s.endsWith(":read"))).toBe(true);
    expect(buildKeyInput("  Reports ", ["analyses:write"], "90")).toEqual({
      label: "Reports",
      scopes: ["analyses:write"],
      expiresInDays: 90,
    });
    for (const d of ["", "0", "366", "1.5", "NaN"])
      expect(() => buildKeyInput("R", ["analyses:read"], d)).toThrow();
    expect(() => buildKeyInput("", ["analyses:read"], "90")).toThrow();
    expect(() => buildKeyInput("R", [], "90")).toThrow();
    expect(() => buildKeyInput("R", ["analyses:read", "analyses:read"], "90")).toThrow();
    expect(toggleScope(["analyses:read"], "analyses:write")).toEqual([
      "analyses:read",
      "analyses:write",
    ]);
    expect(toggleScope(["analyses:read"], "analyses:read")).toEqual([]);
    const key = { expiresAt: "2026-10-21T00:00:00Z", revokedAt: null } as ApiKeyInfo;
    expect(getKeyStatus(key, Date.parse("2026-10-20T00:00:00Z"))).toBe("active");
    expect(getKeyStatus(key, Date.parse(key.expiresAt))).toBe("expired");
    expect(
      getKeyStatus(
        { ...key, revokedAt: "2026-10-19T00:00:00Z" },
        Date.parse("2026-10-20T00:00:00Z"),
      ),
    ).toBe("revoked");
  });

  test("balance-anchors calculations & levels", () => {
    const anchors = [
      { accountName: "A", date: "2024-01-01", balance: 100 },
      { accountName: "A", date: "2024-01-10", balance: 150 },
    ];
    const grouped = groupAnchorsByAccount(anchors);
    expect(grouped.A?.[0]?.date).toBe("2024-01-10");
    expect(
      calculateBalanceAtDate({
        account: "A",
        date: "2024-01-31",
        anchors: [anchors[0]!],
        transactions: [
          { account: "A", date: "2024-01-10", income: 50 },
          { account: "A", date: "2024-01-12", expense: 20 },
        ],
        inputBalance: 120,
      }),
    ).toMatchObject({ calculatedBalance: 130, balanceDifference: 10 });
    expect(
      calculateBalanceAtDate({
        account: "B",
        date: "2024-01-31",
        anchors: [],
        transactions: [],
        inputBalance: null,
      }),
    ).toMatchObject({ calculatedBalance: 0, balanceDifference: null });
    expect(
      calculateAnchorDifferences({
        anchorsByAccount: grouped,
        anchors,
        transactions: [{ account: "A", date: "2024-01-05", income: 50 }],
      })["A-2024-01-10"],
    ).toBe(0);
    expect([null, 0.5, 50, 500, 5000].map(getDifferenceLevel)).toEqual([
      null,
      "none",
      "info",
      "warning",
      "error",
    ]);
  });

  test("categories, income-categories, expense-categories, return-rate, savings-rate & site-name", () => {
    expect(toggleCategory(["a"], "a")).toEqual([]);
    expect(toggleCategory(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleAllInGroup(["a"], ["a", "b"])).toEqual(["a", "b"]);
    expect(toggleAllInGroup(["a", "b"], ["a", "b"])).toEqual([]);
    expect(countSelectedInGroup(["a", "c"], ["a", "b", "c"])).toBe(2);

    expect(toggleFixedExpenseCategory([], "房贷")).toEqual(["房贷"]);
    expect(toggleFixedExpenseCategory(["房贷", "保险"], "房贷")).toEqual(["保险"]);
    expect(isFixedExpense(["房贷"], "房贷")).toBe(true);
    expect(isFixedExpense(["房贷"], "娱乐")).toBe(false);
    expect([getExpenseTypeLabel(true), getExpenseTypeLabel(false)]).toEqual([
      "固定支出",
      "弹性支出",
    ]);
    expect(getExpenseTypeDescription(true)).toContain("必须");
    expect(getExpenseTypeDescription(false)).toContain("控制");
    expect(DEFAULT_FIXED_EXPENSE_HINTS).toContain("房贷");

    expect(toggleActiveIncomeCategory([], "工资")).toEqual(["工资"]);
    expect(toggleActiveIncomeCategory(["工资", "奖金"], "工资")).toEqual(["奖金"]);
    expect(isActiveIncome(["工资"], "工资")).toBe(true);
    expect(isActiveIncome([], "工资")).toBe(false);
    expect([getIncomeTypeLabel(true), getIncomeTypeLabel(false)]).toEqual(["主动收入", "被动收入"]);
    expect(getIncomeTypeDescription(true).length).toBeGreaterThan(0);
    expect(getIncomeTypeDescription(false).length).toBeGreaterThan(0);
    expect(DEFAULT_ACTIVE_INCOME_HINTS).toContain("工资");

    expect([
      clampReturnRate(-1, 0, 10),
      clampReturnRate(20, 0, 10),
      clampReturnRate(Number.NaN, 0, 10),
    ]).toEqual([0, 10, 0]);
    expect([
      clampMinReturnRate(-1),
      clampMinReturnRate(20),
      clampMaxReturnRate(-1),
      clampMaxReturnRate(20),
    ]).toEqual([0, 10, 0, 15]);
    expect([
      getReturnRateStatus(0.5, 1, 5),
      getReturnRateStatus(3, 1, 5),
      getReturnRateStatus(8, 1, 5),
    ]).toEqual(["low", "normal", "high"]);
    expect(getReturnRateTextClass("low")).toBeTruthy();
    expect(getReturnRateTextClass("normal")).toBeTruthy();
    expect(getReturnRateTextClass("high")).toBeTruthy();
    expect(getReturnRateBgClass("low")).toBeTruthy();
    expect(getReturnRateBgClass("normal")).toBeTruthy();
    expect(getReturnRateBgClass("high")).toBeTruthy();
    expect(
      [
        getReturnRateDescription("low"),
        getReturnRateDescription("normal"),
        getReturnRateDescription("high"),
      ].every(Boolean),
    ).toBe(true);
    expect(DEFAULT_MIN_RETURN_RATE).toBeLessThan(DEFAULT_MAX_RETURN_RATE);

    expect([
      clampSavingsRate(-10),
      clampSavingsRate(150),
      clampSavingsRate(33.7),
      clampSavingsRate(Number.NaN),
    ]).toEqual([0, 100, 34, 0]);
    expect([getSavingsRateTone(80), getSavingsRateTone(50), getSavingsRateTone(10)]).toEqual([
      "high",
      "ok",
      "low",
    ]);

    expect(normalizeSiteName("  hello  ")).toBe("hello");
    expect(validateSiteName("ok").valid).toBe(true);
    expect(validateSiteName("   ").valid).toBe(false);
    expect(getSiteNameDisplay("")).toBe("未设置");
    expect(getSiteNameDisplay(undefined)).toBe("未设置");
  });

  test("theme validation, normalization & color helpers", () => {
    expect([
      isValidTheme("light"),
      isValidTheme("dark"),
      isValidTheme("system"),
      isValidTheme("x"),
      isValidTheme(null),
    ]).toEqual([true, true, true, false, false]);
    expect([
      isValidColorScheme("default"),
      isValidColorScheme("swapped"),
      isValidColorScheme("x"),
    ]).toEqual([true, true, false]);
    expect([
      normalizeTheme("dark"),
      normalizeTheme("bad"),
      normalizeColorScheme("swapped"),
      normalizeColorScheme(null),
    ]).toEqual(["dark", "system", "swapped", "default"]);
    expect([
      getIncomeTextClass("default"),
      getIncomeTextClass("swapped"),
      getExpenseTextClass("default"),
      getExpenseTextClass("swapped"),
    ]).toEqual(["text-income", "text-expense", "text-expense", "text-income"]);
    expect([
      getIncomeColorHsl("default"),
      getIncomeColorHsl("swapped"),
      getExpenseColorHsl("default"),
      getExpenseColorHsl("swapped"),
    ]).toEqual([
      "hsl(var(--income))",
      "hsl(var(--expense))",
      "hsl(var(--expense))",
      "hsl(var(--income))",
    ]);
    expect([
      getIncomeColorHex("default"),
      getIncomeColorHex("swapped"),
      getExpenseColorHex("default"),
      getExpenseColorHex("swapped"),
    ]).toEqual(["#10b981", "#f43f5e", "#f43f5e", "#10b981"]);
    expect(VALID_THEMES).toHaveLength(3);
    expect(VALID_COLOR_SCHEMES).toHaveLength(2);
    expect(THEME_OPTIONS).toHaveLength(3);
    expect(COLOR_SCHEME_OPTIONS).toHaveLength(2);
  });
});
