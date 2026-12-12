import { describe, expect, test } from "vitest";
import {
  buildUserReplaceStatements,
  buildYearReplaceStatements,
  chunkJsonArrays,
  D1_MAX_VALUE_BYTES,
  isImportYear,
  JSON_CHUNK_BYTES,
  MAX_IMPORT_BODY_BYTES,
  MAX_IMPORT_ROWS,
  type NormalizedTransactionRow,
  payloadExceedsBodyMax,
  transactionInsertFromJsonSql,
  transactionJsonRow,
  transferInsertFromJsonSql,
  transferJsonRow,
  utf8ByteLength,
  validateImportEnvelope,
  validateRowList,
} from "../lib/year-import";

const sampleTx: NormalizedTransactionRow = {
  id: "id-1",
  date: "2026-03-15",
  year: 2026,
  month: 3,
  day: 15,
  primaryCategory: "餐饮",
  secondaryCategory: null,
  tertiaryCategory: "午餐",
  amountCents: 100,
  type: "expense",
  account: "招行",
  currency: "人民币",
  tags: "[]",
  note: null,
  rawIndex: null,
  hasSecondaryMapping: 1,
};

const parseOk = (row: unknown) => ({
  ok: true as const,
  row: {
    year:
      row && typeof row === "object" && "year" in row && typeof row.year === "number"
        ? row.year
        : 0,
  },
});

describe("year-import validation, chunking & statement builders", () => {
  test("validates years, envelopes, row lists & 20k cap", () => {
    expect([
      isImportYear(1900),
      isImportYear(2100),
      isImportYear(1899),
      isImportYear(2101),
      isImportYear(2026.5),
      isImportYear("2026"),
    ]).toEqual([true, true, false, false, false, false]);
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
        Array.from({ length: 10_000 }, () => ({ year: 2026 })),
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
  });

  test("chunks JSON arrays under D1 limits and builds atomic SQL statements", () => {
    expect(chunkJsonArrays([])).toEqual({ ok: true, chunks: [] });
    const chunked = chunkJsonArrays(
      Array.from({ length: 7000 }, (_, i) => ({ i, pad: "x".repeat(80) })),
    );
    expect(chunked.ok).toBe(true);
    if (chunked.ok) {
      expect(chunked.chunks.length).toBeGreaterThan(1);
      for (const c of chunked.chunks)
        expect(utf8ByteLength(c)).toBeLessThanOrEqual(JSON_CHUNK_BYTES);
    }
    expect(chunkJsonArrays([{ huge: "a".repeat(D1_MAX_VALUE_BYTES) }]).ok).toBe(false);
    expect(payloadExceedsBodyMax(["x".repeat(MAX_IMPORT_BODY_BYTES + 1)])).toBe(true);
    expect(payloadExceedsBodyMax(["[]"])).toBe(false);

    expect(transactionJsonRow(sampleTx)).toMatchObject({ id: "id-1", amount_cents: 100 });
    expect(
      transferJsonRow({
        id: "tr-1",
        date: "2026-03-15",
        year: 2026,
        month: 3,
        day: 15,
        primaryCategory: "转账",
        secondaryCategory: null,
        transactionType: "转出",
        inflowAmountCents: 0,
        outflowAmountCents: 500,
        currency: "CNY",
        account: "招行",
        tags: "[]",
        note: null,
        rawIndex: null,
      }),
    ).toMatchObject({ id: "tr-1", outflow_amount_cents: 500 });

    const yearTx = buildYearReplaceStatements({
      table: "transactions",
      userId: "u1",
      year: 2026,
      chunks: ["[{}]"],
      createdAt: 1,
    });
    expect(yearTx).toHaveLength(2);
    expect(yearTx[0]?.sql).toBe("DELETE FROM transactions WHERE user_id = ? AND year = ?");
    expect(yearTx[1]?.sql).toBe(transactionInsertFromJsonSql());

    const yearTr = buildYearReplaceStatements({
      table: "transfers",
      userId: "u1",
      year: 2026,
      chunks: ["[{}]"],
      createdAt: 1,
    });
    expect(yearTr[1]?.sql).toBe(transferInsertFromJsonSql());

    const userEmpty = buildUserReplaceStatements({
      table: "transactions",
      userId: "u1",
      chunks: [],
      createdAt: 1,
    });
    expect(userEmpty).toHaveLength(1);
    expect(userEmpty[0]?.sql).toBe("DELETE FROM transactions WHERE user_id = ?");
    const userTr = buildUserReplaceStatements({
      table: "transfers",
      userId: "u1",
      chunks: ["[{}]"],
      createdAt: 9,
    });
    expect(userTr[1]?.sql).toBe(transferInsertFromJsonSql());
  });
});
