import { afterEach, describe, expect, test, vi } from "vitest";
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
import { calculateFinancialHealth, healthAlgorithm } from "@/lib/financial-health-algorithm";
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

const makeTx = (over: Partial<DomainTransaction> = {}): DomainTransaction => ({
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

describe("financial-health-algorithm", () => {
  test("evaluates growth, rigidity, quality, resilience, savings & grades across scenarios", () => {
    const healthyMonths = Array.from({ length: 12 }, (_, i) => ({
      month: `${i + 1}月`,
      income: 10000 + i * 500,
      expense: 3000,
      balance: 7000 + i * 500,
    }));
    const healthyTxs = [
      makeTx({ amount: 60000, tertiaryCategory: "月薪" }),
      makeTx({ id: "2", amount: 40000, tertiaryCategory: "股息" }),
      makeTx({ id: "3", amount: 20000, tertiaryCategory: "租金" }),
      makeTx({ id: "4", type: "expense", amount: 10000, tertiaryCategory: "房贷" }),
      makeTx({ id: "5", type: "expense", amount: 26000, tertiaryCategory: "餐饮" }),
    ];
    const strong = calculateFinancialHealth(healthyTxs, healthyMonths, 120000, ["房贷"]);
    expect(strong.maxScore).toBe(100);
    expect(["A+", "A"]).toContain(strong.grade);

    const midMonths = [
      { month: "1月", income: 10000, expense: 7000, balance: 3000 },
      { month: "2月", income: 10200, expense: 7200, balance: 3000 },
      { month: "3月", income: 9800, expense: 10200, balance: -400 },
      { month: "4月", income: 10500, expense: 8000, balance: 2500 },
    ];
    const midTxs = [
      makeTx({ amount: 30000, tertiaryCategory: "月薪" }),
      makeTx({ id: "2", amount: 10500, tertiaryCategory: "奖金" }),
      makeTx({ id: "3", type: "expense", amount: 15000, tertiaryCategory: "房贷" }),
      makeTx({ id: "4", type: "expense", amount: 17400, tertiaryCategory: "餐饮" }),
    ];
    expect(calculateFinancialHealth(midTxs, midMonths, 40500, ["房贷"]).totalScore).toBeGreaterThan(
      20,
    );
    // Cover high/mid/low thresholds for each algorithm dimension
    expect(
      healthAlgorithm.calculateGrowthScore([
        { income: 1000, expense: 500 },
        { income: 1500, expense: 500 },
        { income: 1500, expense: 600 },
        { income: 1600, expense: 500 },
      ]).score,
    ).toBeGreaterThan(0);
    expect(
      healthAlgorithm.calculateGrowthScore([
        { income: 2000, expense: 500 },
        { income: 1000, expense: 1200 },
      ]).score,
    ).toBeGreaterThanOrEqual(0);
    expect(
      healthAlgorithm.calculateRigidityScore(
        [
          makeTx({ type: "expense", amount: 50, tertiaryCategory: "房贷" }),
          makeTx({ id: "2", type: "expense", amount: 50, tertiaryCategory: "餐饮" }),
        ],
        100,
        ["房贷"],
      ).score,
    ).toBeGreaterThan(0);
    expect(
      healthAlgorithm.calculateRigidityScore(
        [
          makeTx({ type: "expense", amount: 80, tertiaryCategory: "房贷" }),
          makeTx({ id: "2", type: "expense", amount: 20, tertiaryCategory: "餐饮" }),
        ],
        100,
        ["房贷"],
      ).score,
    ).toBeGreaterThanOrEqual(0);
    expect(
      healthAlgorithm.calculateQualityScore([
        makeTx({ amount: 50, tertiaryCategory: "A" }),
        makeTx({ id: "2", amount: 50, tertiaryCategory: "B" }),
      ]).score,
    ).toBeGreaterThan(0);
    expect(
      healthAlgorithm.calculateResilienceScore(
        Array.from({ length: 6 }, (_, i) => ({
          month: `${i + 1}月`,
          income: 1000,
          expense: i === 0 ? 1100 : 800,
          balance: i === 0 ? -100 : 200,
        })),
      ).score,
    ).toBeGreaterThan(0);
    expect(
      healthAlgorithm.calculateSavingsScore([{ income: 1000, expense: 850 }]).score,
    ).toBeGreaterThan(0);
    expect(
      healthAlgorithm.calculateSavingsScore([{ income: 1000, expense: 650 }]).score,
    ).toBeGreaterThan(0);
    expect(calculateFinancialHealth([], [{ income: 0, expense: 100 }], 0, []).grade).toBe("D");

    const weakMonths = [
      { month: "1月", income: 5000, expense: 6000, balance: -1000 },
      { month: "2月", income: 4000, expense: 6500, balance: -2500 },
      { month: "3月", income: 3000, expense: 7000, balance: -4000 },
    ];
    const weakTxs = [
      makeTx({ amount: 12000, tertiaryCategory: "月薪" }),
      makeTx({ id: "2", type: "expense", amount: 18000, tertiaryCategory: "房贷" }),
    ];
    const weak = calculateFinancialHealth(weakTxs, weakMonths, 12000, ["房贷"]);
    expect(["C", "D"]).toContain(weak.grade);
    expect(calculateFinancialHealth([], [], 0, []).totalScore).toBeGreaterThanOrEqual(0);
    expect(healthAlgorithm.calculateGrowthScore([]).score).toBeGreaterThanOrEqual(0);
    expect(healthAlgorithm.calculateRigidityScore([], 0, []).score).toBeGreaterThanOrEqual(0);
    expect(healthAlgorithm.calculateQualityScore([]).score).toBeGreaterThanOrEqual(0);
    expect(healthAlgorithm.calculateResilienceScore([]).score).toBeGreaterThanOrEqual(0);
    expect(healthAlgorithm.calculateSavingsScore([]).score).toBeGreaterThanOrEqual(0);
  });
});

describe("availability & unit-tooltip-phase", () => {
  test("computes availability for lock, cyclic open/lock, override, missing log & Shanghai TZ", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-10T18:00:00Z")); // 2026-04-11 in Asia/Shanghai
    const today = new Date("2026-04-11T00:00:00Z");

    expect(computeAvailability(null, null, today, "2026-04-20")).toMatchObject({
      availableDate: "2026-04-20",
      isAvailable: false,
      daysUntilAvailable: 9,
    });
    expect(
      computeAvailability(null, { lockPeriodDays: 30, openDays: null, cycleDays: null }, today),
    ).toMatchObject({ availableDate: null, isAvailable: false });
    expect(
      computeAvailability(
        { operationDate: "2026-03-01" },
        { lockPeriodDays: 0, openDays: null, cycleDays: null },
        today,
      ),
    ).toMatchObject({
      availableDate: "2026-03-01",
      isAvailable: true,
    });
    expect(
      computeAvailability(
        { operationDate: "2026-04-01" },
        { lockPeriodDays: 30, openDays: null, cycleDays: null },
        today,
      ),
    ).toMatchObject({
      availableDate: "2026-05-01",
      isAvailable: false,
      daysUntilAvailable: 20,
    });
    const cyclic = { lockPeriodDays: 30, openDays: 5, cycleDays: 30 };
    expect(computeAvailability({ operationDate: "2026-03-10" }, cyclic, today)).toMatchObject({
      isAvailable: true,
    });
    expect(computeAvailability({ operationDate: "2026-03-01" }, cyclic, today)).toMatchObject({
      isAvailable: false,
    });
    expect(computeAvailability(null, null, undefined, "2026-04-11").isAvailable).toBe(true);
  });

  test("computeUnlockPhase & isPastInitialUnlock handle cyclic, override, locked & unlocked", () => {
    const prod = { lockPeriodDays: 30, openDays: 5, cycleDays: 30 } as DomainProduct;
    const d1 = new Date("2026-03-01T12:00:00Z");
    const d2 = new Date("2026-03-10T12:00:00Z");
    const dNow = new Date("2026-04-10T12:00:00Z");
    expect(isPastInitialUnlock("2026-01-01", 30, d1)).toBe(true);
    expect(isPastInitialUnlock("2026-03-01", 30, d2)).toBe(false);
    expect(isPastInitialUnlock(null, 30, d1)).toBe(false);
    expect(
      computeUnlockPhase(
        {
          status: "已归档",
          latestInvestDate: null,
          daysUntilAvailable: null,
          daysUntilLocked: null,
        },
        null,
        dNow,
      ).kind,
    ).toBe("archived");
    expect(
      computeUnlockPhase(
        {
          status: "计划中",
          latestInvestDate: null,
          daysUntilAvailable: null,
          daysUntilLocked: null,
        },
        null,
        dNow,
      ).kind,
    ).toBe("planned");
    expect(
      computeUnlockPhase(
        {
          status: "已成立",
          latestInvestDate: null,
          daysUntilAvailable: null,
          daysUntilLocked: null,
        },
        null,
        dNow,
      ).kind,
    ).toBe("unknown");
    expect(
      computeUnlockPhase(
        {
          status: "已成立",
          latestInvestDate: "2026-01-01",
          daysUntilAvailable: 0,
          daysUntilLocked: 3,
        },
        prod,
        dNow,
      ).kind,
    ).toBe("openWindow");
    expect(
      computeUnlockPhase(
        {
          status: "已成立",
          latestInvestDate: "2026-01-01",
          daysUntilAvailable: 10,
          daysUntilLocked: null,
        },
        prod,
        dNow,
      ).kind,
    ).toBe("locked");
    expect(
      computeUnlockPhase(
        {
          status: "已成立",
          latestInvestDate: "2026-04-01",
          daysUntilAvailable: 21,
          daysUntilLocked: null,
        },
        prod,
        dNow,
      ).kind,
    ).toBe("locked");
    expect(
      computeUnlockPhase(
        {
          status: "已成立",
          latestInvestDate: "2026-01-01",
          daysUntilAvailable: -10,
          daysUntilLocked: null,
        },
        { lockPeriodDays: 30, openDays: null, cycleDays: null } as DomainProduct,
        dNow,
      ).kind,
    ).toBe("available");
    expect(
      computeUnlockPhase(
        {
          status: "已成立",
          latestInvestDate: null,
          availableDateOverride: "2026-05-01",
          daysUntilAvailable: 21,
          daysUntilLocked: null,
        },
        null,
        dNow,
      ).kind,
    ).toBe("locked");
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
    expect(isUnitCodeLocked(ops)).toBe(true);
    expect(isAmountLocked(ops)).toBe(true);
    expect(findStagedOperation(ops, "switch_product")?.toProductId).toBe("p2");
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

    expect(
      buildCommitPayload({
        expected,
        initial: snap,
        current: snap,
        operations: [],
        operationDate: "2026-04-01",
        commitNote: "",
      }),
    ).toBeNull();
    expect(
      buildCommitPayload({
        expected,
        initial: snap,
        current: snap,
        operations: [],
        operationDate: "2026-04-01",
        commitNote: "only",
      })?.commitNote,
    ).toBe("only");
    const payload = buildCommitPayload({
      expected,
      initial: snap,
      current: { ...snap, note: "hi" },
      operations: ops,
      operationDate: "2026-04-01",
      commitNote: " note ",
    });
    expect(payload?.operations).toHaveLength(3);
    expect(payload?.commitNote).toBe("note");

    expect(
      resolveTimelineInvestDate({
        unlockOverride: "2026-05-01",
        lockPeriodDays: 30,
        stagedSwitch: false,
        operationDate: null,
        latestInvestDate: "2026-01-01",
      }),
    ).toBe("2026-04-01");
    expect(
      resolveTimelineInvestDate({
        unlockOverride: "2026-05-01",
        lockPeriodDays: null,
        stagedSwitch: false,
        operationDate: null,
        latestInvestDate: null,
      }),
    ).toBe("2026-05-01");
    expect(
      resolveTimelineInvestDate({
        unlockOverride: null,
        lockPeriodDays: 30,
        stagedSwitch: true,
        operationDate: null,
        latestInvestDate: null,
        today: "2026-04-05",
      }),
    ).toBe("2026-04-05");
    expect(
      resolveTimelineInvestDate({
        unlockOverride: null,
        lockPeriodDays: 30,
        stagedSwitch: true,
        operationDate: "2026-04-01",
        latestInvestDate: "2026-05-01",
      }),
    ).toBe("2026-05-01");
    expect(
      resolveTimelineInvestDate({
        unlockOverride: null,
        lockPeriodDays: 30,
        stagedSwitch: false,
        operationDate: null,
        latestInvestDate: "2026-01-01",
      }),
    ).toBe("2026-01-01");
    expect(resolveUnlockOverride(undefined, "2026-05-01")).toBe("2026-05-01");
    expect(
      resolveUnlockOverride(
        { kind: "set_available_date", availableDate: "2026-06-01" },
        "2026-05-01",
      ),
    ).toBe("2026-06-01");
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
