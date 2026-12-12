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
  if (rows.length > MAX_IMPORT_ROWS)
    return { ok: false, reason: "excessive", message: `rows exceed maximum of ${MAX_IMPORT_ROWS}` };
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
    if (rowYear(list.rows[i] as T) !== year)
      return {
        ok: false,
        reason: "year_mismatch",
        message: `row ${i} year does not match import year`,
      };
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

const toSnake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const toJsonRow = (r: object) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [toSnake(k), v]));

export const transactionJsonRow = (r: NormalizedTransactionRow): Record<string, unknown> =>
  toJsonRow(r);
export const transferJsonRow = (r: NormalizedTransferRow): Record<string, unknown> => toJsonRow(r);

const TX_COLS =
  "date,year,month,day,primary_category,secondary_category,tertiary_category,amount_cents,type,account,currency,tags,note,raw_index,has_secondary_mapping";
const TR_COLS =
  "date,year,month,day,primary_category,secondary_category,transaction_type,inflow_amount_cents,outflow_amount_cents,currency,account,tags,note,raw_index";
const insertFromJsonSql = (table: string, cols: string) =>
  `INSERT INTO ${table} (id, user_id, ${cols.split(",").join(", ")}, created_at) SELECT json_extract(value, '$.id'), ?, ${cols
    .split(",")
    .map((c) => `json_extract(value, '$.${c}')`)
    .join(", ")}, ? FROM json_each(?)`;

export const transactionInsertFromJsonSql = () => insertFromJsonSql("transactions", TX_COLS);
export const transferInsertFromJsonSql = () => insertFromJsonSql("transfers", TR_COLS);

const buildReplace = (
  table: "transactions" | "transfers",
  deleteStmt: SqlStatement,
  userId: string,
  chunks: string[],
  createdAt: number,
): SqlStatement[] => {
  const sql =
    table === "transactions" ? transactionInsertFromJsonSql() : transferInsertFromJsonSql();
  return [deleteStmt, ...chunks.map((chunk) => ({ sql, params: [userId, createdAt, chunk] }))];
};

export const buildYearReplaceStatements = (i: {
  table: "transactions" | "transfers";
  userId: string;
  year: number;
  chunks: string[];
  createdAt: number;
}): SqlStatement[] =>
  buildReplace(
    i.table,
    { sql: `DELETE FROM ${i.table} WHERE user_id = ? AND year = ?`, params: [i.userId, i.year] },
    i.userId,
    i.chunks,
    i.createdAt,
  );

export const buildUserReplaceStatements = (i: {
  table: "transactions" | "transfers";
  userId: string;
  chunks: string[];
  createdAt: number;
}): SqlStatement[] =>
  buildReplace(
    i.table,
    { sql: `DELETE FROM ${i.table} WHERE user_id = ?`, params: [i.userId] },
    i.userId,
    i.chunks,
    i.createdAt,
  );
