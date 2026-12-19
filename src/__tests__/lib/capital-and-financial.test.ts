import { afterEach, describe, expect, test, vi } from "bun:test";

import type {
  DomainProduct,
  DomainTransaction,
  ExpectedUnitSnapshot,
  SerializedUnit,
} from "@/domain/types";
import { computeAvailability } from "@/lib/availability";
import {
  toDomainContributionLog,
  toDomainProduct,
  toDomainUnit,
  toUnitDisplayInfo,
} from "@/lib/capital-mappers";
import { calculateFinancialHealth, healthAlgorithm as ha } from "@/lib/financial-health-algorithm";
import {
  buildCommitPayload,
  buildUnitMetadataDiff,
  describeStagedOperation,
  eligibleSwapTargets,
  findStagedOperation,
  formSnapshotFromExpected,
  isAmountLocked,
  isUnitCodeLocked,
  resolveTimelineInvestDate,
  resolveUnlockOverride,
  stageOperation,
  unstageOperation,
} from "@/lib/unit-commit-plan";
import { computeUnlockPhase, isPastInitialUnlock } from "@/lib/unit-tooltip-phase";

afterEach(() => vi.useRealTimers());

const tx = (over: Partial<DomainTransaction> = {}): DomainTransaction => ({
  id: "1",
  date: "2026-01-01",
  year: 2026,
  month: 1,
  primaryCategory: "工资",
  secondaryCategory: "主动",
  tertiaryCategory: "月薪",
  amount: 10000,
  account: "Bank",
  type: "income",
  currency: "CNY",
  tags: [],
  note: null,
  ...over,
});
const mo = (income: number, expense: number, i = 0) => ({
  month: `${i + 1}月`,
  income,
  expense,
  balance: income - expense,
});

describe("financial-health-algorithm", () => {
  test("evaluates growth, rigidity, quality, resilience, savings & grades across scenarios", () => {
    const strong = calculateFinancialHealth(
      [
        tx({ amount: 60000, tertiaryCategory: "月薪" }),
        tx({ id: "2", amount: 40000, tertiaryCategory: "股息" }),
        tx({ id: "3", amount: 20000, tertiaryCategory: "租金" }),
        tx({ id: "4", type: "expense", amount: 10000, tertiaryCategory: "房贷" }),
        tx({ id: "5", type: "expense", amount: 26000, tertiaryCategory: "餐饮" }),
      ],
      Array.from({ length: 12 }, (_, i) => mo(10000 + i * 500, 3000, i)),
      120000,
      ["房贷"],
    );
    expect([strong.maxScore, ["A+", "A"].includes(strong.grade)]).toEqual([100, true]);

    expect(
      calculateFinancialHealth(
        [
          tx({ amount: 30000, tertiaryCategory: "月薪" }),
          tx({ id: "2", amount: 10500, tertiaryCategory: "奖金" }),
          tx({ id: "3", type: "expense", amount: 15000, tertiaryCategory: "房贷" }),
          tx({ id: "4", type: "expense", amount: 17400, tertiaryCategory: "餐饮" }),
        ],
        [mo(10000, 7000, 0), mo(10200, 7200, 1), mo(9800, 10200, 2), mo(10500, 8000, 3)],
        40500,
        ["房贷"],
      ).totalScore,
    ).toBeGreaterThan(20);
    expect(
      ha.calculateGrowthScore([mo(1000, 500), mo(1500, 500), mo(1500, 600), mo(1600, 500)]).score,
    ).toBeGreaterThan(0);
    expect(ha.calculateGrowthScore([mo(2000, 500), mo(1000, 1200)]).score).toBeGreaterThanOrEqual(
      0,
    );
    for (const fixed of [50, 80])
      expect(
        ha.calculateRigidityScore(
          [
            tx({ type: "expense", amount: fixed, tertiaryCategory: "房贷" }),
            tx({ id: "2", type: "expense", amount: 100 - fixed, tertiaryCategory: "餐饮" }),
          ],
          100,
          ["房贷"],
        ).score,
      ).toBeGreaterThanOrEqual(0);
    // Matches secondaryCategory and tertiaryCategory without double-counting, never coarse primaryCategory.
    expect(
      ha.calculateRigidityScore(
        [
          tx({
            id: "r1",
            type: "expense",
            amount: 3000,
            primaryCategory: "日常支出",
            secondaryCategory: "大额支出",
            tertiaryCategory: "房贷房租",
          }),
          tx({
            id: "r2",
            type: "expense",
            amount: 500,
            primaryCategory: "日常支出",
            secondaryCategory: "生活缴费",
            tertiaryCategory: "通信费",
          }),
          tx({
            id: "r3",
            type: "expense",
            amount: 1000,
            primaryCategory: "日常支出",
            secondaryCategory: "日常吃喝",
            tertiaryCategory: "吃饭",
          }),
        ],
        10000,
        ["大额支出", "房贷房租", "生活缴费", "日常支出"],
      ).details,
    ).toMatchObject({ fixedExpenseAmount: 3500, fixedExpenseRatio: 0.35 });
    expect(
      ha.calculateQualityScore([
        tx({ amount: 50, tertiaryCategory: "A" }),
        tx({ id: "2", amount: 50, tertiaryCategory: "B" }),
      ]).score,
    ).toBeGreaterThan(0);
    expect(
      ha.calculateResilienceScore(
        Array.from({ length: 6 }, (_, i) => mo(1000, i === 0 ? 1100 : 800, i)),
      ).score,
    ).toBeGreaterThan(0);
    for (const expense of [850, 650])
      expect(ha.calculateSavingsScore([{ income: 1000, expense }]).score).toBeGreaterThan(0);
    expect(calculateFinancialHealth([], [{ income: 0, expense: 100 }], 0, []).grade).toBe("D");

    const weak = calculateFinancialHealth(
      [
        tx({ amount: 12000, tertiaryCategory: "月薪" }),
        tx({ id: "2", type: "expense", amount: 18000, tertiaryCategory: "房贷" }),
      ],
      [mo(5000, 6000), mo(4000, 6500), mo(3000, 7000)],
      12000,
      ["房贷"],
    );
    expect(["C", "D"]).toContain(weak.grade);
    expect(calculateFinancialHealth([], [], 0, []).totalScore).toBeGreaterThanOrEqual(0);
    expect(
      [
        ha.calculateGrowthScore([]),
        ha.calculateRigidityScore([], 0, []),
        ha.calculateQualityScore([]),
        ha.calculateResilienceScore([]),
        ha.calculateSavingsScore([]),
      ].every((r) => r.score >= 0),
    ).toBe(true);
  });
});

describe("availability & unit-tooltip-phase", () => {
  test("computes availability for lock, cyclic open/lock, override, missing log & Shanghai TZ", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-10T18:00:00Z"));
    const today = new Date("2026-04-11T00:00:00Z");
    const fixed = (lockPeriodDays: number) => ({ lockPeriodDays, openDays: null, cycleDays: null });
    const cyclic = { lockPeriodDays: 30, openDays: 5, cycleDays: 30 };

    expect(computeAvailability(null, null, today, "2026-04-20")).toMatchObject({
      availableDate: "2026-04-20",
      isAvailable: false,
      daysUntilAvailable: 9,
    });
    expect(computeAvailability(null, fixed(30), today)).toMatchObject({
      availableDate: null,
      isAvailable: false,
    });
    expect(computeAvailability({ operationDate: "2026-03-01" }, fixed(0), today)).toMatchObject({
      availableDate: "2026-03-01",
      isAvailable: true,
    });
    expect(computeAvailability({ operationDate: "2026-04-01" }, fixed(30), today)).toMatchObject({
      availableDate: "2026-05-01",
      isAvailable: false,
      daysUntilAvailable: 20,
    });
    expect([
      computeAvailability({ operationDate: "2026-03-10" }, cyclic, today).isAvailable,
      computeAvailability({ operationDate: "2026-03-01" }, cyclic, today).isAvailable,
      computeAvailability(null, null, undefined, "2026-04-11").isAvailable,
    ]).toEqual([true, false, true]);
  });

  test("computeUnlockPhase & isPastInitialUnlock handle cyclic, override, locked & unlocked", () => {
    const prod = { lockPeriodDays: 30, openDays: 5, cycleDays: 30 } as DomainProduct;
    const fixedProd = { lockPeriodDays: 30, openDays: null, cycleDays: null } as DomainProduct;
    const dNow = new Date("2026-04-10T12:00:00Z");
    expect([
      isPastInitialUnlock("2026-01-01", 30, new Date("2026-03-01T12:00:00Z")),
      isPastInitialUnlock("2026-03-01", 30, new Date("2026-03-10T12:00:00Z")),
      isPastInitialUnlock(null, 30, new Date("2026-03-01T12:00:00Z")),
    ]).toEqual([true, false, false]);
    const base = {
      status: "已成立",
      latestInvestDate: null as string | null,
      daysUntilAvailable: null as number | null,
      daysUntilLocked: null as number | null,
    };
    for (const [over, p, want] of [
      [{ status: "已归档" }, null, "archived"],
      [{ status: "计划中" }, null, "planned"],
      [{}, null, "unknown"],
      [
        { latestInvestDate: "2026-01-01", daysUntilAvailable: 0, daysUntilLocked: 3 },
        prod,
        "openWindow",
      ],
      [{ latestInvestDate: "2026-01-01", daysUntilAvailable: 10 }, prod, "locked"],
      [{ latestInvestDate: "2026-04-01", daysUntilAvailable: 21 }, prod, "locked"],
      [{ latestInvestDate: "2026-01-01", daysUntilAvailable: -10 }, fixedProd, "available"],
      [{ availableDateOverride: "2026-05-01", daysUntilAvailable: 21 }, null, "locked"],
    ] as const)
      expect(computeUnlockPhase({ ...base, ...over }, p, dNow).kind).toBe(want);
  });
});

describe("unit-commit-plan & capital-mappers", () => {
  const expected: ExpectedUnitSnapshot = {
    unitCode: "U1",
    amountCents: 100000,
    productId: "p1",
    currency: "CNY",
    status: "已成立",
    strategy: "短期理财",
    tactics: "理财产品",
    startDate: "2026-01-01",
    endDate: null,
    note: null,
    availableDateOverride: null,
  };

  test("staging, unstaging, locking, diffing, payload building & timeline resolvers", () => {
    const snap = formSnapshotFromExpected(expected);
    expect(snap.amount).toBe(1000);
    let ops = stageOperation([], {
      kind: "swap_unit_code",
      targetUnitId: "u2",
      targetUnitCode: "U2",
    });
    ops = stageOperation(ops, {
      kind: "switch_product",
      fromProductId: "p1",
      fromProductName: "P1",
      toProductId: "p2",
      toProductName: "P2",
      pnl: 5,
    });
    ops = stageOperation(ops, { kind: "set_available_date", availableDate: "2026-06-01" });
    expect([
      isUnitCodeLocked(ops),
      isAmountLocked(ops),
      findStagedOperation(ops, "switch_product")?.toProductId,
    ]).toEqual([true, true, "p2"]);
    for (const op of ops) expect(describeStagedOperation(op).length).toBeGreaterThan(0);
    expect(
      describeStagedOperation({
        kind: "switch_product",
        fromProductId: null,
        fromProductName: null,
        toProductId: null,
        toProductName: null,
        pnl: null,
      }),
    ).toContain("未关联");
    expect(describeStagedOperation({ kind: "set_available_date", availableDate: null })).toContain(
      "自动计算",
    );
    expect(unstageOperation(ops, "swap_unit_code")).toHaveLength(2);

    expect(buildUnitMetadataDiff(snap, snap)).toBeNull();
    expect(
      buildUnitMetadataDiff(snap, {
        unitCode: "U9",
        amount: 2000,
        currency: "USD",
        status: "计划中",
        strategy: "长期理财",
        tactics: "债券基金",
        startDate: "2026-02-02",
        note: "n",
      }),
    ).toMatchObject({
      amountCents: 200000,
      unitCode: "U9",
      currency: "USD",
      status: "计划中",
      strategy: "长期理财",
      tactics: "债券基金",
      startDate: "2026-02-02",
      unitNote: "n",
    });
    const commit = (over = {}) =>
      buildCommitPayload({
        expected,
        initial: snap,
        current: snap,
        operations: [],
        operationDate: "2026-04-01",
        commitNote: "",
        ...over,
      });
    expect([commit(), commit({ commitNote: "only" })?.commitNote]).toEqual([null, "only"]);
    const payload = commit({
      current: { ...snap, note: "hi" },
      operations: ops,
      commitNote: " note ",
    });
    expect([payload?.operations.length, payload?.commitNote]).toEqual([3, "note"]);

    for (const [
      unlockOverride,
      lockPeriodDays,
      stagedSwitch,
      operationDate,
      latestInvestDate,
      today,
      want,
    ] of [
      ["2026-05-01", 30, false, null, "2026-01-01", undefined, "2026-04-01"],
      ["2026-05-01", null, false, null, null, undefined, "2026-05-01"],
      [null, 30, true, null, null, "2026-04-05", "2026-04-05"],
      [null, 30, true, "2026-04-01", "2026-05-01", undefined, "2026-05-01"],
      [null, 30, false, null, "2026-01-01", undefined, "2026-01-01"],
    ] as const)
      expect(
        resolveTimelineInvestDate({
          unlockOverride,
          lockPeriodDays,
          stagedSwitch,
          operationDate,
          latestInvestDate,
          ...(today ? { today } : {}),
        }),
      ).toBe(want);
    expect([
      resolveUnlockOverride(undefined, "2026-05-01"),
      resolveUnlockOverride(
        { kind: "set_available_date", availableDate: "2026-06-01" },
        "2026-05-01",
      ),
    ]).toEqual(["2026-05-01", "2026-06-01"]);
    expect(
      eligibleSwapTargets([{ id: "u1" }, { id: "u2" }] as SerializedUnit[], "u1").map((u) => u.id),
    ).toEqual(["u2"]);
  });

  test("capital-mappers preserve snapshot versions and handle populated + sparse rows", () => {
    expect(
      toDomainProduct({
        id: "p1",
        version: 2,
        name: "P",
        code: "C",
        channel: "招商银行",
        category: "理财产品",
        currency: "CNY",
        lockPeriodDays: 30,
        openDays: 2,
        cycleDays: 30,
        annualReturnRate: 3.5,
        isArchived: 1,
      }),
    ).toMatchObject({ id: "p1", version: 2, isArchived: true, lockPeriodDays: 30 });
    expect(toDomainProduct({ id: "p2", version: 1, name: "P2" })).toMatchObject({
      version: 1,
      isArchived: false,
      lockPeriodDays: null,
    });
    expect(
      toDomainUnit({
        id: "u1",
        version: 3,
        unitCode: "U1",
        amountCents: 12345,
        currency: "USD",
        status: "已成立",
        strategy: "短期理财",
        tactics: "理财产品",
        productId: "p1",
        startDate: "2026-01-01",
        endDate: null,
        note: "n",
      }),
    ).toMatchObject({ id: "u1", version: 3, amount: 123.45 });
    expect(toDomainUnit({ id: "u2", version: 1, unitCode: "U2", amountCents: 0 })).toMatchObject({
      unitCode: "U2",
      amount: 0,
      currency: "CNY",
    });
    expect(
      toUnitDisplayInfo({
        id: "u1",
        version: 1,
        unitCode: "U1",
        amountCents: 10000,
        availableDate: "2026-05-01",
        availableDateOverride: "2026-05-01",
        isAvailable: true,
        daysUntilAvailable: 0,
        daysUntilLocked: 2,
        latestInvestDate: "2026-04-01",
        product: { id: "p1", version: 1, name: "P" },
      }),
    ).toMatchObject({ amount: 100, isAvailable: true });
    expect(
      toUnitDisplayInfo({ id: "u2", version: 1, unitCode: "U2", amountCents: 0 }),
    ).toMatchObject({ amount: 0, isAvailable: false });
    expect(
      toDomainContributionLog({
        id: "l1",
        version: 4,
        unitId: "u1",
        productId: "p1",
        productName: "P",
        operationType: "invest",
        amountCents: 5000,
        balanceAfterCents: 10000,
        pnlCents: 123,
        operationDate: "2026-04-01",
        source: "manual",
        note: "n",
        deletedAt: 1,
        createdAt: 10,
        updatedAt: 20,
        unit: { id: "u1", unitCode: "U1" },
        product: { id: "p1", name: "P", category: "理财产品" },
      }),
    ).toMatchObject({ version: 4, amount: 50, pnl: 1.23, isDeleted: true });
    expect(
      toDomainContributionLog({
        id: "l2",
        version: 1,
        unitId: "u1",
        operationType: "withdraw",
        amountCents: -100,
        operationDate: "2026-04-02",
        source: "auto",
        deletedAt: null,
      }),
    ).toMatchObject({ amount: -1, isDeleted: false, pnl: null });
  });
});
