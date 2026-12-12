import { describe, expect, test } from "vitest";
import { API_SCOPES, type ApiKeyInfo } from "@/domain/api-contract";
import {
  buildAccountTypesUpdate,
  buildKeyInput,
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
    expect(toggleScope(["analyses:read"], "analyses:write")).toEqual([
      "analyses:read",
      "analyses:write",
    ]);
    expect(toggleScope(["analyses:read"], "analyses:read")).toEqual([]);
    const key = {
      expiresAt: "2026-10-21T00:00:00Z",
      pausedAt: null,
      revokedAt: null,
    } as ApiKeyInfo;
    expect([
      getKeyStatus(key, Date.parse("2026-10-20T00:00:00Z")),
      getKeyStatus(
        { ...key, pausedAt: "2026-10-19T00:00:00Z" },
        Date.parse("2026-10-20T00:00:00Z"),
      ),
      getKeyStatus(key, Date.parse(key.expiresAt)),
      getKeyStatus(
        { ...key, pausedAt: "2026-10-19T00:00:00Z", revokedAt: "2026-10-19T00:00:00Z" },
        Date.parse("2026-10-20T00:00:00Z"),
      ),
    ]).toEqual(["active", "paused", "expired", "revoked"]);
    expect(KEY_PRESETS.operator).toContain("data:export");
    expect(KEY_PRESETS.operator).toContain("units:commit");

    expect(toggleFixedExpenseCategory([], "房贷")).toEqual(["房贷"]);
    expect(toggleFixedExpenseCategory(["房贷", "保险"], "房贷")).toEqual(["保险"]);
    expect(getExpenseTypeDescription(true)).toContain("必须");
    expect(getExpenseTypeDescription(false)).toContain("控制");
    expect(toggleActiveIncomeCategory([], "工资")).toEqual(["工资"]);
    expect(toggleActiveIncomeCategory(["工资", "奖金"], "工资")).toEqual(["奖金"]);
    expect(Boolean(getIncomeTypeDescription(true) && getIncomeTypeDescription(false))).toBe(true);
    expect([
      clampMinReturnRate(-1),
      clampMinReturnRate(20),
      clampMinReturnRate(Number.NaN),
      clampMaxReturnRate(-1),
      clampMaxReturnRate(20),
    ]).toEqual([0, 10, 0, 0, 15]);
    expect([
      getReturnRateStatus(0.5, 1, 5),
      getReturnRateStatus(3, 1, 5),
      getReturnRateStatus(8, 1, 5),
    ]).toEqual(["low", "normal", "high"]);
    expect((["low", "normal", "high"] as const).map(getReturnRateTextClass).every(Boolean)).toBe(
      true,
    );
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
  });
});
