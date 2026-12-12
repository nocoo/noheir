export const JSON_CHUNK_BYTES = 512 * 1024;
export const D1_MAX_VALUE_BYTES = 2_000_000;
export const MAX_IMPORT_BODY_BYTES = 8 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 20_000;

export interface SqlStatement {
  sql: string;
  params: unknown[];
}

export type ImportValidationFailure =
  | "invalid_year"
  | "invalid_rows"
  | "excessive"
  | "row_invalid"
  | "year_mismatch";

export type ImportValidation<T> =
  | { ok: true; rows: T[] }
  | { ok: false; reason: ImportValidationFailure; message: string };

export const utf8ByteLength = (value: string) => new TextEncoder().encode(value).length;
export const isImportYear = (year: unknown): year is number =>
  typeof year === "number" && Number.isInteger(year) && year >= 1900 && year <= 2100;

export function validateRowList<T>(
  rows: unknown,
  parseRow: (row: unknown, index: number) => { ok: true; row: T } | { ok: false; message: string },
): ImportValidation<T> {
  if (!Array.isArray(rows))
    return { ok: false, reason: "invalid_rows", message: "rows must be an array" };
  if (rows.length > MAX_IMPORT_ROWS) {
    return { ok: false, reason: "excessive", message: `rows exceed maximum of ${MAX_IMPORT_ROWS}` };
  }
  const parsed: T[] = [];
  for (let i = 0; i < rows.length; i++) {
    const result = parseRow(rows[i], i);
    if (!result.ok) return { ok: false, reason: "row_invalid", message: result.message };
    parsed.push(result.row);
  }
  return { ok: true, rows: parsed };
}

export function validateImportEnvelope<T>(
  year: unknown,
  rows: unknown,
  parseRow: (row: unknown, index: number) => { ok: true; row: T } | { ok: false; message: string },
  rowYear: (row: T) => number,
): ImportValidation<T> {
  if (!isImportYear(year))
    return { ok: false, reason: "invalid_year", message: "year must be an integer" };
  const list = validateRowList(rows, parseRow);
  if (!list.ok) return list;
  if (list.rows.length === 0)
    return { ok: false, reason: "invalid_rows", message: "rows must not be empty" };
  for (let i = 0; i < list.rows.length; i++) {
    if (rowYear(list.rows[i] as T) !== year) {
      return {
        ok: false,
        reason: "year_mismatch",
        message: `row ${i} year does not match import year`,
      };
    }
  }
  return list;
}

export function payloadExceedsBodyMax(jsonParts: string[]): boolean {
  let total = 0;
  for (const part of jsonParts) {
    total += utf8ByteLength(part);
    if (total > MAX_IMPORT_BODY_BYTES) return true;
  }
  return false;
}

export function chunkJsonArrays(rows: unknown[]): { ok: true; chunks: string[] } | { ok: false } {
  const chunks: string[] = [];
  let bucket: unknown[] = [];
  let bucketBytes = 2;
  const flush = () => {
    if (!bucket.length) return;
    chunks.push(JSON.stringify(bucket));
    bucket = [];
    bucketBytes = 2;
  };
  for (const row of rows) {
    const piece = JSON.stringify(row);
    const pieceBytes = utf8ByteLength(piece);
    if (pieceBytes > D1_MAX_VALUE_BYTES - 2) return { ok: false };
    const extra = bucket.length === 0 ? pieceBytes : pieceBytes + 1;
    if (bucket.length > 0 && bucketBytes + extra > JSON_CHUNK_BYTES) flush();
    if (bucket.length === 0 && pieceBytes + 2 > JSON_CHUNK_BYTES) {
      chunks.push(`[${piece}]`);
      continue;
    }
    bucket.push(row);
    bucketBytes += extra;
  }
  flush();
  return { ok: true, chunks };
}

export interface NormalizedTransactionRow {
  id: string;
  date: string;
  year: number;
  month: number;
  day: number;
  primaryCategory: string;
  secondaryCategory: string | null;
  tertiaryCategory: string;
  amountCents: number;
  type: string;
  account: string;
  currency: string;
  tags: string;
  note: string | null;
  rawIndex: number | null;
  hasSecondaryMapping: number;
}

export interface NormalizedTransferRow {
  id: string;
  date: string;
  year: number;
  month: number;
  day: number;
  primaryCategory: string | null;
  secondaryCategory: string | null;
  transactionType: string | null;
  inflowAmountCents: number;
  outflowAmountCents: number;
  currency: string;
  account: string;
  tags: string;
  note: string | null;
  rawIndex: number | null;
}

export const transactionJsonRow = (r: NormalizedTransactionRow): Record<string, unknown> => ({
  id: r.id,
  date: r.date,
  year: r.year,
  month: r.month,
  day: r.day,
  primary_category: r.primaryCategory,
  secondary_category: r.secondaryCategory,
  tertiary_category: r.tertiaryCategory,
  amount_cents: r.amountCents,
  type: r.type,
  account: r.account,
  currency: r.currency,
  tags: r.tags,
  note: r.note,
  raw_index: r.rawIndex,
  has_secondary_mapping: r.hasSecondaryMapping,
});

export const transferJsonRow = (r: NormalizedTransferRow): Record<string, unknown> => ({
  id: r.id,
  date: r.date,
  year: r.year,
  month: r.month,
  day: r.day,
  primary_category: r.primaryCategory,
  secondary_category: r.secondaryCategory,
  transaction_type: r.transactionType,
  inflow_amount_cents: r.inflowAmountCents,
  outflow_amount_cents: r.outflowAmountCents,
  currency: r.currency,
  account: r.account,
  tags: r.tags,
  note: r.note,
  raw_index: r.rawIndex,
});

const insertFromJsonSql = (table: string, cols: readonly string[]) =>
  `INSERT INTO ${table} (id, user_id, ${cols.join(", ")}, created_at) SELECT json_extract(value, '$.id'), ?, ${cols.map((c) => `json_extract(value, '$.${c}')`).join(", ")}, ? FROM json_each(?)`;

export const transactionInsertFromJsonSql = () =>
  insertFromJsonSql("transactions", [
    "date",
    "year",
    "month",
    "day",
    "primary_category",
    "secondary_category",
    "tertiary_category",
    "amount_cents",
    "type",
    "account",
    "currency",
    "tags",
    "note",
    "raw_index",
    "has_secondary_mapping",
  ]);

export const transferInsertFromJsonSql = () =>
  insertFromJsonSql("transfers", [
    "date",
    "year",
    "month",
    "day",
    "primary_category",
    "secondary_category",
    "transaction_type",
    "inflow_amount_cents",
    "outflow_amount_cents",
    "currency",
    "account",
    "tags",
    "note",
    "raw_index",
  ]);

function buildReplace(
  table: "transactions" | "transfers",
  deleteStmt: SqlStatement,
  userId: string,
  chunks: string[],
  createdAt: number,
): SqlStatement[] {
  const sql =
    table === "transactions" ? transactionInsertFromJsonSql() : transferInsertFromJsonSql();
  return [deleteStmt, ...chunks.map((chunk) => ({ sql, params: [userId, createdAt, chunk] }))];
}

export const buildYearReplaceStatements = (input: {
  table: "transactions" | "transfers";
  userId: string;
  year: number;
  chunks: string[];
  createdAt: number;
}): SqlStatement[] =>
  buildReplace(
    input.table,
    {
      sql: `DELETE FROM ${input.table} WHERE user_id = ? AND year = ?`,
      params: [input.userId, input.year],
    },
    input.userId,
    input.chunks,
    input.createdAt,
  );

export const buildUserReplaceStatements = (input: {
  table: "transactions" | "transfers";
  userId: string;
  chunks: string[];
  createdAt: number;
}): SqlStatement[] =>
  buildReplace(
    input.table,
    { sql: `DELETE FROM ${input.table} WHERE user_id = ?`, params: [input.userId] },
    input.userId,
    input.chunks,
    input.createdAt,
  );
