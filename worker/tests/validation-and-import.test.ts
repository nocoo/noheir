import { describe, expect, test } from "vitest";
import {
  commitUnitSchema,
  createContributionLogSchema,
  createProductSchema,
  createRecurringExpenseSchema,
  createUnitSchema,
  dateParts,
  importTransactionRowSchema,
  importTransferRowSchema,
  updateUnitSchema,
} from "../db/validation";
import { parseTransactionImportRow, parseTransferImportRow } from "../lib/import-parse";
import {
  ALLOWED_FROM,
  isRecurringStatus,
  isRecurringTransition,
  patchForTransition,
  utcTodayIso,
} from "../lib/recurring-state";
import {
  buildUserReplaceStatements,
  buildYearReplaceStatements,
  chunkJsonArrays,
  D1_MAX_VALUE_BYTES,
  isImportYear,
  JSON_CHUNK_BYTES,
  MAX_IMPORT_BODY_BYTES,
  MAX_IMPORT_ROWS,
  payloadExceedsBodyMax,
  transactionInsertFromJsonSql,
  transactionJsonRow,
  transferInsertFromJsonSql,
  transferJsonRow,
  utf8ByteLength,
  validateImportEnvelope,
  validateRowList,
} from "../lib/year-import";
import { toIso, wire } from "../src/financial-service";

const UUID1 = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";
const tx = {
  date: "2026-03-15",
  year: 2026,
  month: 3,
  day: 15,
  primaryCategory: "餐饮",
  tertiaryCategory: "午餐",
  amountCents: 100,
  type: "expense" as const,
  account: "招行",
};
const tr = {
  date: "2026-03-15",
  year: 2026,
  month: 3,
  day: 15,
  account: "招行",
  inflowAmountCents: 5,
};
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

describe("validation & recurring state", () => {
  test("product, unit, commit, log & import schemas", () => {
    for (const bad of [
      { openDays: 2 },
      { cycleDays: 30 },
      { openDays: null, cycleDays: 30 },
      { openDays: 2, cycleDays: null },
      { openDays: 3, cycleDays: 3 },
      { openDays: 4, cycleDays: 3 },
      { channel: "无效" },
      { category: "无效" },
      { currency: "JPY" },
      { lockPeriodDays: -1 },
    ])
      expect(createProductSchema.safeParse({ name: "P", ...bad }).success).toBe(false);
    expect(createProductSchema.safeParse({ channel: "招商银行" }).success).toBe(false);
    for (const ok of [
      { name: "P", channel: "招商银行", category: "货币基金" },
      { name: "P", openDays: 2, cycleDays: 30 },
      { name: "P", openDays: null, cycleDays: null },
      { name: "P", currency: "USD", annualReturnRate: 4.5, lockPeriodDays: 90, isArchived: true },
    ])
      expect(createProductSchema.safeParse(ok).success).toBe(true);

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

    for (const bad of [
      { expected: expectedUnit, operations: [] },
      { expected: expectedUnit, metadata: {} },
      {
        expected: expectedUnit,
        operations: [
          { kind: "set_available_date", availableDate: "2026-05-01" },
          { kind: "set_available_date", availableDate: "2026-06-01" },
        ],
      },
      {
        expected: expectedUnit,
        metadata: { unitCode: "NEW" },
        operations: [{ kind: "swap_unit_code", targetUnitId: UUID2 }],
      },
      {
        expected: expectedUnit,
        metadata: { amountCents: 500 },
        operations: [{ kind: "switch_product", toProductId: UUID2 }],
      },
    ])
      expect(commitUnitSchema.safeParse(bad).success).toBe(false);
    expect(
      commitUnitSchema.safeParse({ expected: expectedUnit, commitNote: "only note" }).success,
    ).toBe(true);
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
    expect(importTransactionRowSchema.safeParse(tx).success).toBe(true);
    expect(importTransactionRowSchema.safeParse({ ...tx, year: 2025 }).success).toBe(false);
    expect(importTransferRowSchema.safeParse({ ...tr, currency: "人民币" }).success).toBe(true);
  });

  test("recurring schedule validation & state machine", () => {
    const base = { name: "Rule", amountCents: 100, startDate: "2026-09-01" };
    for (const ok of [
      { frequency: "daily" },
      { frequency: "weekly", weekday: 0 },
      { frequency: "monthly", dayOfMonth: 31 },
      { frequency: "yearly", monthOfYear: 2, dayOfMonth: 29 },
      { frequency: "daily", endDate: "2026-09-01" },
    ])
      expect(createRecurringExpenseSchema.safeParse({ ...base, ...ok }).success).toBe(true);
    for (const bad of [
      { frequency: "weekly" },
      { frequency: "monthly" },
      { frequency: "yearly", dayOfMonth: 1 },
      { frequency: "yearly", monthOfYear: 1 },
      { frequency: "daily", endDate: "2026-08-31" },
      { frequency: "daily", startDate: "2026-02-30" },
      { frequency: "daily", endDate: "2026-09-31" },
    ])
      expect(createRecurringExpenseSchema.safeParse({ ...base, ...bad }).success).toBe(false);

    expect(utcTodayIso(new Date("2026-09-20T15:04:05.000Z"))).toBe("2026-09-20");
    expect([
      isRecurringStatus("active"),
      isRecurringStatus("paused"),
      isRecurringStatus("ended"),
      isRecurringStatus("other"),
      isRecurringTransition("pause"),
      isRecurringTransition("resume"),
      isRecurringTransition("end"),
      isRecurringTransition("start"),
    ]).toEqual([true, true, true, false, true, true, true, false]);
    expect(ALLOWED_FROM).toEqual({
      pause: ["active"],
      resume: ["paused"],
      end: ["active", "paused"],
    });
    expect(patchForTransition("pause", "active")).toEqual({
      ok: true,
      status: "paused",
      endedAt: null,
    });
    expect(patchForTransition("resume", "paused")).toEqual({
      ok: true,
      status: "active",
      endedAt: null,
    });
    expect(patchForTransition("end", "active", new Date("2026-01-02T00:00:00Z"))).toEqual({
      ok: true,
      status: "ended",
      endedAt: "2026-01-02",
    });
    expect(patchForTransition("end", "paused", new Date("2026-01-02T00:00:00Z")).ok).toBe(true);
    for (const [t, s] of [
      ["pause", "paused"],
      ["resume", "active"],
      ["pause", "ended"],
      ["resume", "ended"],
      ["end", "ended"],
    ] as const)
      expect(patchForTransition(t, s)).toEqual({ ok: false, reason: "illegal" });
  });
});

describe("import-parse, year-import & financial-service wire", () => {
  test("parseTransactionImportRow & parseTransferImportRow normalize & isolate", () => {
    const t1 = parseTransactionImportRow(
      { ...tx, id: "client-id", userId: "u", hasSecondaryMapping: false },
      0,
    );
    expect(t1.ok && t1.row.id !== "client-id" && t1.row.hasSecondaryMapping === 0).toBe(true);
    const t2 = parseTransactionImportRow(tx, 0);
    expect(t2.ok && t2.row).toMatchObject({
      secondaryCategory: null,
      currency: "CNY",
      tags: "[]",
      note: null,
      rawIndex: null,
      hasSecondaryMapping: 1,
    });
    expect(parseTransactionImportRow({ ...tx, amountCents: 1.2 }, 3).ok).toBe(false);
    expect(parseTransactionImportRow({ ...tx, date: "2026-02-31", day: 31, month: 2 }, 1).ok).toBe(
      false,
    );
    const badTx = parseTransactionImportRow({ ...tx, month: 4 }, 2);
    expect(!badTx.ok && badTx.message.includes("row 2")).toBe(true);

    const r1 = parseTransferImportRow(
      { date: "2026-03-15", year: 2026, month: 3, day: 15, account: "招行" },
      0,
    );
    expect(r1.ok && r1.row).toMatchObject({
      primaryCategory: null,
      inflowAmountCents: 0,
      outflowAmountCents: 0,
      currency: "CNY",
    });
    const r2 = parseTransferImportRow({ ...tr, id: "keep", currency: "美元" }, 0);
    expect(
      r2.ok &&
        r2.row.id !== "keep" &&
        r2.row.currency === "USD" &&
        r2.row.secondaryCategory === "转账",
    ).toBe(true);
    const badTr = parseTransferImportRow({ ...tr, inflowAmountCents: 0.4 }, 9);
    expect(!badTr.ok && badTr.message.includes("row 9")).toBe(true);
    for (const [currency, want] of [
      ["人民币", "CNY"],
      ["美元", "USD"],
      ["港币", "HKD"],
      ["CNY", "CNY"],
    ]) {
      const r = parseTransactionImportRow({ ...tx, currency }, 0);
      expect(r.ok && r.row.currency).toBe(want);
    }
    expect(parseTransactionImportRow({ ...tx, currency: "unknown" }, 0).ok).toBe(false);
  });

  test("year-import validation, chunking & statement builders", () => {
    const parseOk = (row: unknown) => ({
      ok: true as const,
      row: {
        year:
          row && typeof row === "object" && "year" in row && typeof row.year === "number"
            ? row.year
            : 0,
      },
    });
    expect([1900, 2100, 1899, 2101, 2026.5, "2026"].map(isImportYear)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(validateImportEnvelope(2026, [], parseOk, (r) => r.year)).toMatchObject({
      ok: false,
      reason: "invalid_rows",
    });
    expect(validateImportEnvelope("2026", [{ year: 2026 }], parseOk, (r) => r.year).ok).toBe(false);
    expect(validateImportEnvelope(2026, [{ year: 2025 }], parseOk, (r) => r.year)).toMatchObject({
      ok: false,
      reason: "year_mismatch",
    });
    expect(validateImportEnvelope(2026, null, parseOk, (r) => r.year).ok).toBe(false);
    expect(
      validateImportEnvelope(
        2026,
        [{ year: 2026 }],
        () => ({ ok: false as const, message: "bad" }),
        (r) => r.year,
      ),
    ).toMatchObject({ ok: false, reason: "row_invalid" });
    expect(validateRowList({}, parseOk).ok).toBe(false);
    expect(validateRowList([1], () => ({ ok: false as const, message: "bad" }))).toMatchObject({
      ok: false,
      reason: "row_invalid",
    });
    expect(MAX_IMPORT_ROWS).toBe(20_000);
    expect(
      validateImportEnvelope(
        2026,
        Array.from({ length: 100 }, () => ({ year: 2026 })),
        parseOk,
        (r) => r.year,
      ).ok,
    ).toBe(true);
    expect(
      validateImportEnvelope(
        2026,
        Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => ({ year: 2026 })),
        parseOk,
        (r) => r.year,
      ),
    ).toMatchObject({ ok: false, reason: "excessive" });
    expect(
      validateRowList(
        Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => ({ year: 1 })),
        parseOk,
      ).ok,
    ).toBe(false);

    expect(chunkJsonArrays([])).toEqual({ ok: true, chunks: [] });
    const chunked = chunkJsonArrays(
      Array.from({ length: 7000 }, (_, i) => ({ i, pad: "x".repeat(80) })),
    );
    expect(
      chunked.ok &&
        chunked.chunks.length > 1 &&
        chunked.chunks.every((c) => utf8ByteLength(c) <= JSON_CHUNK_BYTES),
    ).toBe(true);
    expect(chunkJsonArrays([{ huge: "a".repeat(D1_MAX_VALUE_BYTES) }]).ok).toBe(false);
    expect([
      payloadExceedsBodyMax(["x".repeat(MAX_IMPORT_BODY_BYTES + 1)]),
      payloadExceedsBodyMax(["[]"]),
    ]).toEqual([true, false]);

    expect(
      transactionJsonRow({
        ...tx,
        id: "id-1",
        secondaryCategory: null,
        currency: "CNY",
        tags: "[]",
        note: null,
        rawIndex: null,
        hasSecondaryMapping: 1,
      }),
    ).toMatchObject({ id: "id-1", amount_cents: 100 });
    expect(
      transferJsonRow({
        ...tr,
        id: "tr-1",
        primaryCategory: "转账",
        secondaryCategory: null,
        transactionType: "转出",
        outflowAmountCents: 500,
        currency: "CNY",
        tags: "[]",
        note: null,
        rawIndex: null,
      }),
    ).toMatchObject({ id: "tr-1", outflow_amount_cents: 500 });

    const yTx = buildYearReplaceStatements({
      table: "transactions",
      userId: "u1",
      year: 2026,
      chunks: ["[{}]"],
      createdAt: 1,
    });
    expect(yTx[0]?.sql).toBe("DELETE FROM transactions WHERE user_id = ? AND year = ?");
    expect(yTx[1]?.sql).toBe(transactionInsertFromJsonSql());
    expect(
      buildYearReplaceStatements({
        table: "transfers",
        userId: "u1",
        year: 2026,
        chunks: ["[{}]"],
        createdAt: 1,
      })[1]?.sql,
    ).toBe(transferInsertFromJsonSql());
    expect(
      buildUserReplaceStatements({ table: "transactions", userId: "u1", chunks: [], createdAt: 1 }),
    ).toHaveLength(1);
    expect(
      buildUserReplaceStatements({
        table: "transfers",
        userId: "u1",
        chunks: ["[{}]"],
        createdAt: 9,
      })[1]?.sql,
    ).toBe(transferInsertFromJsonSql());
  });

  test("toIso & wire timestamp and JSON handling", () => {
    const iso = "2026-04-07T08:00:00.000Z";
    expect([
      toIso(null),
      toIso(undefined),
      toIso("bad"),
      toIso(0),
      toIso(""),
      toIso(Number.NaN),
      toIso(8640000000000001),
    ]).toEqual(Array(7).fill(null));
    expect(toIso(1751435509)).toBe(new Date(1751435509 * 1000).toISOString());
    expect(toIso(1784956591451)).toBe(new Date(1784956591451).toISOString());
    expect(toIso("1751435509")).toBe(new Date(1751435509 * 1000).toISOString());
    expect(toIso(iso)).toBe(iso);
    expect(toIso("2026-04-07 08:00:00")).toBe(iso);
    expect(toIso("2026-04-07 08:00:00.000")).toBe(iso);
    expect(
      wire({
        id: "p1",
        user_id: "o",
        created_at: iso,
        updated_at: iso,
        deleted_at: null,
        tags: "{bad",
      }),
    ).toMatchObject({
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
      tags: [],
    });
  });
});
