import { describe, expect, test } from "vitest";
import {
  commitUnitSchema,
  createContributionLogSchema,
  createProductSchema,
  createUnitSchema,
  dateParts,
  importTransactionRowSchema,
  importTransferRowSchema,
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
  year: 2026,
  month: 3,
  day: 15,
  primaryCategory: "餐饮",
  tertiaryCategory: "午餐",
  amountCents: 3200,
  type: "expense" as const,
  account: "招行",
};

describe("validation schemas", () => {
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
  });

  test("createProductSchema valid & invalid inputs", () => {
    for (const ok of [
      { name: "P", channel: "招商银行", category: "货币基金" },
      { name: "P", openDays: 2, cycleDays: 30 },
      { name: "P", openDays: null, cycleDays: null },
      { name: "P", currency: "USD", annualReturnRate: 4.5, lockPeriodDays: 90, isArchived: true },
    ])
      expect(createProductSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { channel: "招商银行" },
      { name: "P", channel: "无效渠道" },
      { name: "P", category: "无效分类" },
      { name: "P", currency: "JPY" },
      { name: "P", lockPeriodDays: -1 },
    ])
      expect(createProductSchema.safeParse(bad).success).toBe(false);
  });

  test("unit, commit, log & import schemas", () => {
    expect(
      createUnitSchema.safeParse({
        unitCode: "U1",
        amountCents: 100,
        strategy: "短期理财",
        tactics: "理财产品",
      }).success,
    ).toBe(true);
    for (const bad of [
      { unitCode: "", amountCents: 100 },
      { unitCode: "U1", amountCents: -1 },
      { unitCode: "U1", amountCents: 100, startDate: "2026-02-31" },
    ])
      expect(createUnitSchema.safeParse(bad).success).toBe(false);

    expect(updateUnitSchema.safeParse({}).success).toBe(false);
    expect(updateUnitSchema.safeParse({ note: "ok" }).success).toBe(true);
    expect(updateUnitSchema.safeParse({ productId: UUID1, note: "bad" }).success).toBe(false);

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

    expect(dateParts("2026-03-15")).toEqual({ year: 2026, month: 3, day: 15 });
    expect(importTransactionRowSchema.safeParse(txBase).success).toBe(true);
    expect(importTransactionRowSchema.safeParse({ ...txBase, year: 2025 }).success).toBe(false);
    expect(
      importTransferRowSchema.safeParse({
        date: "2026-03-15",
        year: 2026,
        month: 3,
        day: 15,
        account: "招行",
        currency: "人民币",
      }).success,
    ).toBe(true);
  });
});
