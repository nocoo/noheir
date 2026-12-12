import { describe, expect, test } from "vitest";
import {
  commitUnitSchema,
  createContributionLogSchema,
  createProductSchema,
  createTransactionSchema,
  createTransferSchema,
  createUnitSchema,
  dateParts,
  importTransactionRowSchema,
  updateContributionLogSchema,
  updateProductSchema,
  updateTransactionSchema,
  updateTransferSchema,
  updateUnitSchema,
} from "../db/validation";

const UUID1 = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";

const expectedUnit = {
  unitCode: "U1",
  amountCents: 100000,
  productId: UUID1,
  currency: "CNY",
  status: "已成立",
  strategy: "短期理财",
  tactics: "理财产品",
  startDate: "2026-01-01",
  endDate: null,
  note: null,
  availableDateOverride: null,
};

const txBase = {
  date: "2026-03-15",
  primaryCategory: "餐饮",
  tertiaryCategory: "午餐",
  amountCents: 3200,
  type: "expense" as const,
  account: "招行",
};

const trBase = {
  date: "2026-03-15",
  account: "招行",
  inflowAmountCents: 1000,
  outflowAmountCents: 0,
};

describe("product schemas", () => {
  test.each([
    { openDays: 2 },
    { cycleDays: 30 },
    { openDays: null, cycleDays: 30 },
    { openDays: 2, cycleDays: null },
    { openDays: 3, cycleDays: 3 },
    { openDays: 4, cycleDays: 3 },
  ])("createProductSchema rejects inconsistent cycle %j", (cycle) => {
    const res = createProductSchema.safeParse({ name: "P", ...cycle });
    expect(res.success).toBe(false);
    if (!res.success)
      expect(res.error.issues.some((i) => i.message.includes("openDays"))).toBe(true);
  });

  test.each([
    { name: "P", channel: "招商银行", category: "货币基金" },
    { name: "P", openDays: 2, cycleDays: 30 },
    { name: "P", openDays: null, cycleDays: null },
    { name: "P", currency: "USD", annualReturnRate: 4.5, lockPeriodDays: 90, isArchived: true },
  ])("createProductSchema accepts %j", (input) => {
    expect(createProductSchema.safeParse(input).success).toBe(true);
  });

  test.each([
    { channel: "招商银行" },
    { name: "P", channel: "无效渠道" },
    { name: "P", category: "无效分类" },
    { name: "P", currency: "JPY" },
    { name: "P", lockPeriodDays: -1 },
    { name: "P", annualReturnRate: "not-a-number" },
  ])("createProductSchema rejects %j", (input) => {
    expect(createProductSchema.safeParse(input).success).toBe(false);
  });

  test("updateProductSchema enforces non-empty and cycle rules", () => {
    expect(updateProductSchema.safeParse({}).success).toBe(false);
    expect(updateProductSchema.safeParse({ name: "New" }).success).toBe(true);
    expect(updateProductSchema.safeParse({ openDays: 5, cycleDays: 3 }).success).toBe(false);
    expect(updateProductSchema.safeParse({ openDays: 2, cycleDays: 30 }).success).toBe(true);
  });
});

describe("unit & commit schemas", () => {
  test.each([
    { unitCode: "U1", amountCents: 100, strategy: "短期理财", tactics: "理财产品" },
    {
      unitCode: "U1",
      amountCents: 0,
      currency: "HKD",
      status: "计划中",
      strategy: "短期理财",
      tactics: "理财产品",
      productId: UUID1,
      startDate: "2026-01-01",
    },
  ])("createUnitSchema accepts %j", (input) => {
    expect(createUnitSchema.safeParse(input).success).toBe(true);
  });

  test.each([
    { unitCode: "", amountCents: 100 },
    { unitCode: "U1", amountCents: -1 },
    { unitCode: "U1", amountCents: 1.5 },
    { unitCode: "U1", amountCents: 100, status: "bad" },
    { unitCode: "U1", amountCents: 100, strategy: "bad" },
    { unitCode: "U1", amountCents: 100, tactics: "bad" },
    { unitCode: "U1", amountCents: 100, productId: "not-uuid" },
    { unitCode: "U1", amountCents: 100, startDate: "2026-02-31" },
  ])("createUnitSchema rejects %j", (input) => {
    expect(createUnitSchema.safeParse(input).success).toBe(false);
  });

  test("updateUnitSchema and commitUnitSchema validate cross-field invariants", () => {
    expect(updateUnitSchema.safeParse({}).success).toBe(false);
    expect(updateUnitSchema.safeParse({ note: "ok" }).success).toBe(true);

    expect(commitUnitSchema.safeParse({ expected: expectedUnit, operations: [] }).success).toBe(
      false,
    );
    expect(
      commitUnitSchema.safeParse({ expected: expectedUnit, commitNote: "only note" }).success,
    ).toBe(true);
    expect(commitUnitSchema.safeParse({ expected: expectedUnit, metadata: {} }).success).toBe(
      false,
    );
    expect(
      commitUnitSchema.safeParse({
        expected: expectedUnit,
        operations: [
          { kind: "set_available_date", availableDate: "2026-05-01" },
          { kind: "set_available_date", availableDate: "2026-06-01" },
        ],
      }).success,
    ).toBe(false);
    expect(
      commitUnitSchema.safeParse({
        expected: expectedUnit,
        metadata: { unitCode: "NEW" },
        operations: [{ kind: "swap_unit_code", targetUnitId: UUID2 }],
      }).success,
    ).toBe(false);
    expect(
      commitUnitSchema.safeParse({
        expected: expectedUnit,
        metadata: { amountCents: 500 },
        operations: [{ kind: "switch_product", toProductId: UUID2 }],
      }).success,
    ).toBe(false);
    expect(
      commitUnitSchema.safeParse({
        expected: expectedUnit,
        operations: [
          { kind: "switch_product", toProductId: UUID2, pnlCents: 50 },
          { kind: "set_available_date", availableDate: null },
        ],
        operationDate: "2026-04-01",
      }).success,
    ).toBe(true);
  });
});

describe("contribution log schemas", () => {
  test("createContributionLogSchema and updateContributionLogSchema", () => {
    expect(
      createContributionLogSchema.safeParse({
        unitId: UUID1,
        operationType: "invest",
        amountCents: 1000,
        operationDate: "2026-04-01",
      }).success,
    ).toBe(true);
    expect(
      createContributionLogSchema.safeParse({
        unitId: "bad",
        operationType: "invest",
        amountCents: 1000,
        operationDate: "2026-04-01",
      }).success,
    ).toBe(false);
    expect(
      createContributionLogSchema.safeParse({
        unitId: UUID1,
        operationType: "invalid",
        amountCents: 1000,
        operationDate: "2026-04-01",
      }).success,
    ).toBe(false);
    expect(updateContributionLogSchema.safeParse({}).success).toBe(false);
    expect(updateContributionLogSchema.safeParse({ pnlCents: -200 }).success).toBe(true);
  });
});

describe("transaction & transfer schemas", () => {
  test("dateParts & createTransactionSchema derive date fields and strip ownership", () => {
    expect(dateParts("2026-03-15")).toEqual({ year: 2026, month: 3, day: 15 });
    const parsed = createTransactionSchema.safeParse({
      ...txBase,
      id: "x",
      userId: "evil",
      createdAt: 1,
      hasSecondaryMapping: false,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      year: 2026,
      month: 3,
      day: 15,
      currency: "CNY",
      tags: "[]",
      hasSecondaryMapping: false,
    });
    expect(parsed.data).not.toHaveProperty("userId");

    for (const bad of [
      { ...txBase, amountCents: 1.5 },
      { ...txBase, date: "2026-02-31" },
      { ...txBase, year: 2025 },
      { ...txBase, month: 4 },
      { ...txBase, day: 1 },
    ]) {
      expect(createTransactionSchema.safeParse(bad).success).toBe(false);
    }
    expect(
      importTransactionRowSchema.safeParse({ ...txBase, year: 2026, month: 3, day: 15 }).success,
    ).toBe(true);
  });

  test("updateTransactionSchema, createTransferSchema & updateTransferSchema", () => {
    expect(updateTransactionSchema.safeParse({ id: "x", userId: "y" }).success).toBe(false);
    expect(updateTransactionSchema.safeParse({ year: 2025 }).success).toBe(false);
    expect(updateTransactionSchema.safeParse({ date: "2024-01-02", year: 2023 }).success).toBe(
      false,
    );
    const updTx = updateTransactionSchema.safeParse({ date: "2024-01-02", amountCents: 50 });
    expect(updTx.success).toBe(true);
    if (updTx.success) expect(updTx.data).toMatchObject({ year: 2024, month: 1, day: 2 });

    const tr = createTransferSchema.safeParse({
      date: "2026-03-15",
      account: "招行",
      userId: "evil",
    });
    expect(tr.success).toBe(true);
    if (tr.success) {
      expect(tr.data).toMatchObject({
        year: 2026,
        month: 3,
        day: 15,
        currency: "CNY",
        inflowAmountCents: 0,
        outflowAmountCents: 0,
      });
      expect(tr.data).not.toHaveProperty("userId");
    }
    expect(
      createTransferSchema.safeParse({ ...trBase, inflowAmountCents: 0, outflowAmountCents: 0 })
        .success,
    ).toBe(true);
    expect(createTransferSchema.safeParse({ ...trBase, date: "2026-02-30" }).success).toBe(false);
    expect(createTransferSchema.safeParse({ ...trBase, year: 2025 }).success).toBe(false);

    expect(updateTransferSchema.safeParse({ id: "x" }).success).toBe(false);
    expect(updateTransferSchema.safeParse({ month: 2 }).success).toBe(false);
    expect(updateTransferSchema.safeParse({ date: "2026-04-05", note: "ok" }).success).toBe(true);
  });
});
