import { describe, expect, test } from "bun:test";

import { API_SCOPES, type ApiKeyInfo } from "@/domain/api-contract";
import {
  buildAccountTypesUpdate,
  buildKeyInput,
  buildKeyScopesUpdate,
  clampMaxReturnRate,
  clampMinReturnRate,
  clampSavingsRate,
  DEFAULT_MAX_RETURN_RATE,
  DEFAULT_MIN_RETURN_RATE,
  getExpenseTypeDescription,
  getIncomeTypeDescription,
  getKeyStatus,
  getReturnRateStatus,
  getReturnRateTextClass,
  getSavingsRateTone,
  groupAccountsByType,
  groupAnchorsByAccount,
  KEY_PRESETS,
  mergeAccountNames,
  toggleActiveIncomeCategory,
  toggleFixedExpenseCategory,
  toggleScope,
  updateAccountConfig,
} from "@/domain/settings";

describe("settings domain", () => {
  test("account types, anchors, api keys & financial helpers", () => {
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
    ).toMatchObject({ status: "archived", note: "x" });
    expect(
      groupAccountsByType(
        ["A", "B", "Closed"],
        [
          { accountName: "A", type: "debit", status: "active" },
          { accountName: "Closed", type: "credit", status: "archived" },
        ],
      ),
    ).toMatchObject({ debit: ["A"], unclassified: ["B"], credit: [] });
    expect(
      groupAnchorsByAccount([
        { accountName: "A", date: "2024-01-01", balance: 100 },
        { accountName: "A", date: "2024-01-10", balance: 150 },
      ]).A?.[0]?.date,
    ).toBe("2024-01-10");

    for (const preset of Object.values(KEY_PRESETS)) {
      expect(preset.length > 0 && new Set(preset).size === preset.length).toBe(true);
      expect(preset.every((s) => API_SCOPES.includes(s))).toBe(true);
      expect(preset.some((s) => s.endsWith(":delete") || s === "data:replace")).toBe(false);
    }
    expect([
      KEY_PRESETS.reports.includes("analyses:write"),
      KEY_PRESETS.analyst.every((s) => s.endsWith(":read")),
      KEY_PRESETS.operator.includes("data:export"),
      KEY_PRESETS.operator.includes("units:commit"),
    ]).toEqual([true, true, true, true]);
    expect(buildKeyInput("  Reports ", ["analyses:write"], "90")).toEqual({
      label: "Reports",
      scopes: ["analyses:write"],
      expiresInDays: 90,
    });
    for (const d of ["", "0", "366", "1.5", "NaN"])
      expect(() => buildKeyInput("R", ["analyses:read"], d)).toThrow();
    expect(() => buildKeyInput("", ["analyses:read"], "90")).toThrow();
    expect(() => buildKeyInput("R", [], "90")).toThrow();
    expect(buildKeyScopesUpdate(["analyses:read", "transactions:read"])).toEqual({
      scopes: ["analyses:read", "transactions:read"],
    });
    expect(() => buildKeyScopesUpdate([])).toThrow();
    expect([
      toggleScope(["analyses:read"], "analyses:write"),
      toggleScope(["analyses:read"], "analyses:read"),
    ]).toEqual([["analyses:read", "analyses:write"], []]);
    const key = {
      expiresAt: "2026-10-21T00:00:00Z",
      pausedAt: null,
      revokedAt: null,
    } as ApiKeyInfo;
    const now = Date.parse("2026-10-20T00:00:00Z");
    expect([
      getKeyStatus(key, now),
      getKeyStatus({ ...key, pausedAt: "2026-10-19T00:00:00Z" }, now),
      getKeyStatus(key, Date.parse(key.expiresAt)),
      getKeyStatus(
        { ...key, pausedAt: "2026-10-19T00:00:00Z", revokedAt: "2026-10-19T00:00:00Z" },
        now,
      ),
    ]).toEqual(["active", "paused", "expired", "revoked"]);

    expect([
      toggleFixedExpenseCategory([], "房贷"),
      toggleFixedExpenseCategory(["房贷", "保险"], "房贷"),
      toggleActiveIncomeCategory([], "工资"),
      toggleActiveIncomeCategory(["工资", "奖金"], "工资"),
      getExpenseTypeDescription(true).includes("必须"),
      getExpenseTypeDescription(false).includes("控制"),
      Boolean(getIncomeTypeDescription(true) && getIncomeTypeDescription(false)),
    ]).toEqual([["房贷"], ["保险"], ["工资"], ["奖金"], true, true, true]);
    expect([
      clampMinReturnRate(-1),
      clampMinReturnRate(20),
      clampMinReturnRate(Number.NaN),
      clampMaxReturnRate(-1),
      clampMaxReturnRate(20),
      getReturnRateStatus(0.5, 1, 5),
      getReturnRateStatus(3, 1, 5),
      getReturnRateStatus(8, 1, 5),
      (["low", "normal", "high"] as const).map(getReturnRateTextClass).every(Boolean),
      DEFAULT_MIN_RETURN_RATE < DEFAULT_MAX_RETURN_RATE,
      clampSavingsRate(-10),
      clampSavingsRate(150),
      clampSavingsRate(33.7),
      clampSavingsRate(Number.NaN),
      getSavingsRateTone(80),
      getSavingsRateTone(50),
      getSavingsRateTone(10),
    ]).toEqual([
      0,
      10,
      0,
      0,
      15,
      "low",
      "normal",
      "high",
      true,
      true,
      0,
      100,
      34,
      0,
      "high",
      "ok",
      "low",
    ]);
  });
});
