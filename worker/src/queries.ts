import { computeAvailability } from "../lib/availability";
import {
  compareLogsForTimeline,
  normalizeLogTimestamp,
  sortLogsForTimeline,
} from "../lib/contribution-log-time";
import type { ExistingUser } from "../lib/identity";
import type { Row } from "./financial-service";
import { wire } from "./financial-service";

function mapRow(row: Row): Row {
  return {
    ...wire(row),
    ...(row.user_id !== undefined ? { userId: row.user_id } : {}),
    ...(row.owner_id !== undefined ? { ownerId: row.owner_id } : {}),
    ...(row.raw_index !== undefined ? { rawIndex: row.raw_index } : {}),
    ...(row.has_secondary_mapping !== undefined
      ? { hasSecondaryMapping: Boolean(row.has_secondary_mapping) }
      : {}),
  };
}

function mapPrefixed(row: Row, prefix: string): Row | null {
  if (row[`${prefix}id`] == null) return null;
  const sub: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith(prefix)) sub[k.slice(prefix.length)] = v;
  }
  return mapRow(sub);
}

function inPlaceholders(values: readonly unknown[]): string {
  return values.map(() => "?").join(",");
}

function clampLimit(limit: number | undefined, fallback = 100, max = 5000): number {
  if (limit === undefined) return fallback;
  return Math.min(Math.max(limit, 1), max);
}

// ── Users ──

export async function findUsersByNormalizedEmail(
  d1: D1Database,
  email: string,
): Promise<ExistingUser[]> {
  const { results } = await d1
    .prepare("SELECT id,email,name,image,provider_account_id FROM users WHERE lower(trim(email))=?")
    .bind(email.trim().toLowerCase())
    .all<Row>();
  return results.map((r) => ({
    id: String(r.id),
    email: String(r.email),
    name: (r.name ?? null) as string | null,
    image: (r.image ?? null) as string | null,
    providerAccountId: String(r.provider_account_id),
  }));
}

// ── Settings ──

export async function getSettings(d1: D1Database, ownerId: string) {
  const row = await d1
    .prepare("SELECT id,owner_id,site_name,settings,created_at FROM settings WHERE owner_id=?")
    .bind(ownerId)
    .first<Row>();
  return row ? mapRow(row) : null;
}

export async function upsertSettings(
  d1: D1Database,
  ownerId: string,
  data: { siteName?: string; settings?: string },
) {
  const existing = await d1
    .prepare("SELECT id FROM settings WHERE owner_id=?")
    .bind(ownerId)
    .first<Row>();
  if (existing) {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (data.siteName !== undefined) {
      sets.push("site_name=?");
      params.push(data.siteName);
    }
    if (data.settings !== undefined) {
      sets.push("settings=?");
      params.push(data.settings);
    }
    if (sets.length) {
      await d1
        .prepare(`UPDATE settings SET ${sets.join(",")} WHERE id=? AND owner_id=?`)
        .bind(...params, existing.id, ownerId)
        .run();
    }
  } else {
    await d1
      .prepare("INSERT INTO settings(owner_id,site_name,settings,created_at) VALUES(?,?,?,?)")
      .bind(ownerId, data.siteName ?? "", data.settings ?? "{}", Math.floor(Date.now() / 1000))
      .run();
  }
  return getSettings(d1, ownerId);
}

export async function deleteSettings(d1: D1Database, ownerId: string): Promise<boolean> {
  const { results } = await d1
    .prepare("DELETE FROM settings WHERE owner_id=? RETURNING id")
    .bind(ownerId)
    .all<Row>();
  return results.length > 0;
}

// ── Metadata & Reports ──

export async function getMetadata(d1: D1Database, userId: string) {
  const [
    yearsRes,
    accountsRes,
    catsRes,
    secCatsRes,
    tertCatsRes,
    curRes,
    tagsRes,
    txCount,
    trCount,
  ] = await d1.batch<Row>([
    d1
      .prepare(
        "SELECT DISTINCT year v FROM transactions WHERE user_id=? UNION SELECT DISTINCT year v FROM transfers WHERE user_id=? ORDER BY v DESC",
      )
      .bind(userId, userId),
    d1
      .prepare(
        "SELECT DISTINCT account v FROM transactions WHERE user_id=? UNION SELECT DISTINCT account v FROM transfers WHERE user_id=? ORDER BY v",
      )
      .bind(userId, userId),
    d1
      .prepare("SELECT DISTINCT primary_category v FROM transactions WHERE user_id=? ORDER BY v")
      .bind(userId),
    d1
      .prepare(
        "SELECT DISTINCT secondary_category v FROM transactions WHERE user_id=? AND secondary_category IS NOT NULL AND secondary_category!='' ORDER BY v",
      )
      .bind(userId),
    d1
      .prepare(
        "SELECT DISTINCT tertiary_category v FROM transactions WHERE user_id=? AND tertiary_category!='' ORDER BY v",
      )
      .bind(userId),
    d1
      .prepare(
        "SELECT DISTINCT currency v FROM transactions WHERE user_id=? UNION SELECT DISTINCT currency v FROM transfers WHERE user_id=? ORDER BY v",
      )
      .bind(userId, userId),
    d1
      .prepare(
        "SELECT DISTINCT j.value v FROM transactions JOIN json_each(tags) j WHERE user_id=? AND j.value!='' UNION SELECT DISTINCT j.value v FROM transfers JOIN json_each(tags) j WHERE user_id=? AND j.value!='' ORDER BY v",
      )
      .bind(userId, userId),
    d1.prepare("SELECT count(*) c FROM transactions WHERE user_id=?").bind(userId),
    d1.prepare("SELECT count(*) c FROM transfers WHERE user_id=?").bind(userId),
  ]);

  return {
    years: (yearsRes?.results ?? []).map((r) => Number(r.v)),
    accounts: (accountsRes?.results ?? []).map((r) => String(r.v)),
    categories: (catsRes?.results ?? []).map((r) => String(r.v)),
    secondary_categories: (secCatsRes?.results ?? []).map((r) => String(r.v)),
    tertiary_categories: (tertCatsRes?.results ?? []).map((r) => String(r.v)),
    currencies: (curRes?.results ?? []).map((r) => String(r.v)),
    tags: (tagsRes?.results ?? []).map((r) => String(r.v)),
    transaction_count: Number(txCount?.results[0]?.c ?? 0),
    transfer_count: Number(trCount?.results[0]?.c ?? 0),
  };
}

export async function getYearlySummary(
  d1: D1Database,
  userId: string,
  year: number,
  currency = "CNY",
) {
  const { results } = await d1
    .prepare(
      `SELECT month,
        coalesce(sum(CASE WHEN type='income' THEN amount_cents ELSE 0 END),0) income,
        coalesce(sum(CASE WHEN type='expense' THEN amount_cents ELSE 0 END),0) expense,
        count(*) count
      FROM transactions WHERE user_id=? AND year=? AND currency=?
      GROUP BY month ORDER BY month`,
    )
    .bind(userId, year, currency)
    .all<Row>();
  const map = new Map<number, { month: number; income: number; expense: number; count: number }>();
  for (const r of results) {
    map.set(Number(r.month), {
      month: Number(r.month),
      income: Number(r.income),
      expense: Number(r.expense),
      count: Number(r.count),
    });
  }
  const months = [];
  let income = 0;
  let expense = 0;
  let count = 0;
  for (let m = 1; m <= 12; m++) {
    const entry = map.get(m) ?? { month: m, income: 0, expense: 0, count: 0 };
    months.push(entry);
    income += entry.income;
    expense += entry.expense;
    count += entry.count;
  }
  return { months, totals: { income, expense, count } };
}

export async function getCategorySummary(
  d1: D1Database,
  userId: string,
  year: number,
  month?: number,
  type?: string,
  currency = "CNY",
) {
  const conds = ["user_id=?", "year=?", "currency=?"];
  const params: unknown[] = [userId, year, currency];
  if (month !== undefined) {
    conds.push("month=?");
    params.push(month);
  }
  if (type) {
    conds.push("type=?");
    params.push(type);
  }
  const { results } = await d1
    .prepare(
      `SELECT primary_category,secondary_category,tertiary_category,sum(amount_cents) total,count(*) count
      FROM transactions WHERE ${conds.join(" AND ")}
      GROUP BY primary_category,secondary_category,tertiary_category
      ORDER BY total DESC`,
    )
    .bind(...params)
    .all<Row>();
  return {
    categories: results.map((r) => ({
      primary_category: String(r.primary_category),
      secondary_category: (r.secondary_category ?? null) as string | null,
      tertiary_category: String(r.tertiary_category),
      total: Number(r.total),
      count: Number(r.count),
    })),
  };
}

export async function getAccountSummary(
  d1: D1Database,
  userId: string,
  year: number,
  currency = "CNY",
) {
  const { results } = await d1
    .prepare(
      `SELECT account,type,sum(amount_cents) total,count(*) count
      FROM transactions WHERE user_id=? AND year=? AND currency=?
      GROUP BY account,type ORDER BY total DESC`,
    )
    .bind(userId, year, currency)
    .all<Row>();
  return {
    accounts: results.map((r) => ({
      account: String(r.account),
      type: String(r.type),
      total: Number(r.total),
      count: Number(r.count),
    })),
  };
}

export async function getFlowSummary(
  d1: D1Database,
  userId: string,
  year: number,
  currency = "CNY",
) {
  const [a2c, c2s] = await d1.batch<Row>([
    d1
      .prepare(
        `SELECT type,account,primary_category,sum(amount_cents) total
        FROM transactions WHERE user_id=? AND year=? AND currency=?
        GROUP BY type,account,primary_category ORDER BY total DESC`,
      )
      .bind(userId, year, currency),
    d1
      .prepare(
        `SELECT type,primary_category,secondary_category,sum(amount_cents) total
        FROM transactions WHERE user_id=? AND year=? AND currency=?
        GROUP BY type,primary_category,secondary_category ORDER BY total DESC`,
      )
      .bind(userId, year, currency),
  ]);
  return {
    account_to_category: (a2c?.results ?? []).map((r) => ({
      type: String(r.type),
      account: String(r.account),
      primary_category: String(r.primary_category),
      total: Number(r.total),
    })),
    category_to_subcategory: (c2s?.results ?? []).map((r) => ({
      type: String(r.type),
      primary_category: String(r.primary_category),
      secondary_category: (r.secondary_category ?? null) as string | null,
      total: Number(r.total),
    })),
  };
}

export async function getMonthlyReport(
  d1: D1Database,
  userId: string,
  year: number,
  month: number,
  currency = "CNY",
) {
  const txCond = currency
    ? "user_id=? AND year=? AND month=? AND currency=?"
    : "user_id=? AND year=? AND month=?";
  const txParams = currency ? [userId, year, month, currency] : [userId, year, month];
  const [totalsRes, trRes, expCats, incCats, curRes] = await d1.batch<Row>([
    d1
      .prepare(
        `SELECT
          coalesce(sum(CASE WHEN type='income' THEN amount_cents ELSE 0 END),0) total_income,
          coalesce(sum(CASE WHEN type='expense' THEN amount_cents ELSE 0 END),0) total_expense,
          count(*) transaction_count
        FROM transactions WHERE ${txCond}`,
      )
      .bind(...txParams),
    d1
      .prepare(
        `SELECT count(*) transfer_count,
          coalesce(sum(inflow_amount_cents),0) total_in,
          coalesce(sum(outflow_amount_cents),0) total_out
        FROM transfers WHERE ${txCond}`,
      )
      .bind(...txParams),
    d1
      .prepare(
        `SELECT primary_category category,sum(amount_cents) total,count(*) count
        FROM transactions WHERE ${txCond} AND type='expense'
        GROUP BY primary_category ORDER BY total DESC`,
      )
      .bind(...txParams),
    d1
      .prepare(
        `SELECT primary_category category,sum(amount_cents) total,count(*) count
        FROM transactions WHERE ${txCond} AND type='income'
        GROUP BY primary_category ORDER BY total DESC`,
      )
      .bind(...txParams),
    d1
      .prepare(
        "SELECT DISTINCT currency v FROM transactions WHERE user_id=? AND year=? AND month=? UNION SELECT DISTINCT currency v FROM transfers WHERE user_id=? AND year=? AND month=? ORDER BY v",
      )
      .bind(userId, year, month, userId, year, month),
  ]);
  const t = totalsRes?.results[0];
  const tr = trRes?.results[0];
  const totalIncome = Number(t?.total_income ?? 0);
  const totalExpense = Number(t?.total_expense ?? 0);
  const mapBreak = (rows: Row[] = []) =>
    rows.map((r) => ({
      category: String(r.category),
      total: Number(r.total),
      count: Number(r.count),
    }));
  return {
    total_income: totalIncome,
    total_expense: totalExpense,
    net_amount: totalIncome - totalExpense,
    transaction_count: Number(t?.transaction_count ?? 0),
    transfer_count: Number(tr?.transfer_count ?? 0),
    total_transfer_in: Number(tr?.total_in ?? 0),
    total_transfer_out: Number(tr?.total_out ?? 0),
    expense_by_category: mapBreak(expCats?.results),
    income_by_category: mapBreak(incCats?.results),
    currencies: (curRes?.results ?? []).map((r) => String(r.v)),
  };
}

// ── Transactions & Transfers ──

export interface TransactionSearchParams {
  keyword?: string;
  categories?: string[];
  secondary_categories?: string[];
  tertiary_categories?: string[];
  type?: string;
  accounts?: string[];
  tags?: string[];
  start_date?: string;
  end_date?: string;
  min_amount_cents?: number;
  max_amount_cents?: number;
  limit?: number;
  offset?: number;
  year?: number;
  month?: number;
  currency?: string;
}

export async function searchTransactions(
  d1: D1Database,
  userId: string,
  params: TransactionSearchParams = {},
) {
  const conds = ["user_id=?"];
  const binds: unknown[] = [userId];
  if (params.keyword) {
    const p = `%${params.keyword}%`;
    conds.push(
      "(note LIKE ? OR primary_category LIKE ? OR secondary_category LIKE ? OR tertiary_category LIKE ? OR account LIKE ?)",
    );
    binds.push(p, p, p, p, p);
  }
  if (params.categories?.length) {
    conds.push(`primary_category IN (${inPlaceholders(params.categories)})`);
    binds.push(...params.categories);
  }
  if (params.secondary_categories?.length) {
    conds.push(`secondary_category IN (${inPlaceholders(params.secondary_categories)})`);
    binds.push(...params.secondary_categories);
  }
  if (params.tertiary_categories?.length) {
    conds.push(`tertiary_category IN (${inPlaceholders(params.tertiary_categories)})`);
    binds.push(...params.tertiary_categories);
  }
  if (params.type) {
    conds.push("type=?");
    binds.push(params.type);
  }
  if (params.accounts?.length) {
    conds.push(`account IN (${inPlaceholders(params.accounts)})`);
    binds.push(...params.accounts);
  }
  if (params.tags?.length) {
    conds.push(
      `EXISTS(SELECT 1 FROM json_each(tags) WHERE value IN (${inPlaceholders(params.tags)}))`,
    );
    binds.push(...params.tags);
  }
  if (params.start_date) {
    conds.push("date>=?");
    binds.push(params.start_date);
  }
  if (params.end_date) {
    conds.push("date<=?");
    binds.push(params.end_date);
  }
  if (params.min_amount_cents !== undefined) {
    conds.push("amount_cents>=?");
    binds.push(params.min_amount_cents);
  }
  if (params.max_amount_cents !== undefined) {
    conds.push("amount_cents<=?");
    binds.push(params.max_amount_cents);
  }
  if (params.year !== undefined) {
    conds.push("year=?");
    binds.push(params.year);
  }
  if (params.month !== undefined) {
    conds.push("month=?");
    binds.push(params.month);
  }
  if (params.currency) {
    conds.push("currency=?");
    binds.push(params.currency);
  }

  const limit = clampLimit(params.limit);
  const offset = Math.max(params.offset ?? 0, 0);
  const { results } = await d1
    .prepare(
      `SELECT * FROM transactions WHERE ${conds.join(" AND ")} ORDER BY date DESC,id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, limit, offset)
    .all<Row>();

  const kw = params.keyword?.toLowerCase();
  const rows = results.map((r) => {
    const mapped = mapRow(r);
    let matched: string | null = null;
    if (kw) {
      if (
        String(mapped.note ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "note";
      else if (
        String(mapped.primaryCategory ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "category";
      else if (
        String(mapped.secondaryCategory ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "secondary_category";
      else if (
        String(mapped.tertiaryCategory ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "tertiary_category";
      else if (
        String(mapped.account ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "account";
    }
    return { ...mapped, matched_field: matched };
  });
  return { transactions: rows, total_returned: rows.length };
}

export interface TransferSearchParams {
  keyword?: string;
  accounts?: string[];
  transaction_type?: string;
  tags?: string[];
  start_date?: string;
  end_date?: string;
  min_amount_cents?: number;
  max_amount_cents?: number;
  limit?: number;
  offset?: number;
  year?: number;
  month?: number;
  currency?: string;
}

export async function searchTransfers(
  d1: D1Database,
  userId: string,
  params: TransferSearchParams = {},
) {
  const conds = ["user_id=?"];
  const binds: unknown[] = [userId];
  if (params.keyword) {
    const p = `%${params.keyword}%`;
    conds.push(
      "(note LIKE ? OR primary_category LIKE ? OR secondary_category LIKE ? OR account LIKE ?)",
    );
    binds.push(p, p, p, p);
  }
  if (params.accounts?.length) {
    conds.push(`account IN (${inPlaceholders(params.accounts)})`);
    binds.push(...params.accounts);
  }
  if (params.transaction_type) {
    conds.push("transaction_type=?");
    binds.push(params.transaction_type);
  }
  if (params.tags?.length) {
    conds.push(
      `EXISTS(SELECT 1 FROM json_each(tags) WHERE value IN (${inPlaceholders(params.tags)}))`,
    );
    binds.push(...params.tags);
  }
  if (params.start_date) {
    conds.push("date>=?");
    binds.push(params.start_date);
  }
  if (params.end_date) {
    conds.push("date<=?");
    binds.push(params.end_date);
  }
  if (params.min_amount_cents !== undefined) {
    conds.push("MAX(inflow_amount_cents,outflow_amount_cents)>=?");
    binds.push(params.min_amount_cents);
  }
  if (params.max_amount_cents !== undefined) {
    conds.push("MAX(inflow_amount_cents,outflow_amount_cents)<=?");
    binds.push(params.max_amount_cents);
  }
  if (params.year !== undefined) {
    conds.push("year=?");
    binds.push(params.year);
  }
  if (params.month !== undefined) {
    conds.push("month=?");
    binds.push(params.month);
  }
  if (params.currency) {
    conds.push("currency=?");
    binds.push(params.currency);
  }

  const limit = clampLimit(params.limit);
  const offset = Math.max(params.offset ?? 0, 0);
  const { results } = await d1
    .prepare(
      `SELECT * FROM transfers WHERE ${conds.join(" AND ")} ORDER BY date DESC,id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, limit, offset)
    .all<Row>();

  const kw = params.keyword?.toLowerCase();
  const rows = results.map((r) => {
    const mapped = mapRow(r);
    let matched: string | null = null;
    if (kw) {
      if (
        String(mapped.note ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "note";
      else if (
        String(mapped.primaryCategory ?? "")
          .toLowerCase()
          .includes(kw) ||
        String(mapped.secondaryCategory ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "category";
      else if (
        String(mapped.account ?? "")
          .toLowerCase()
          .includes(kw)
      )
        matched = "account";
    }
    return { ...mapped, matched_field: matched };
  });
  return { transfers: rows, total_returned: rows.length };
}

export async function listByYear(
  d1: D1Database,
  table: "transactions" | "transfers",
  userId: string,
  year: number,
) {
  const { results } = await d1
    .prepare(`SELECT * FROM ${table} WHERE user_id=? AND year=? ORDER BY date DESC,id DESC`)
    .bind(userId, year)
    .all<Row>();
  return results.map(mapRow);
}

export async function countByYear(
  d1: D1Database,
  table: "transactions" | "transfers",
  userId: string,
  year: number,
): Promise<number> {
  const row = await d1
    .prepare(`SELECT count(*) c FROM ${table} WHERE user_id=? AND year=?`)
    .bind(userId, year)
    .first<Row>();
  return Number(row?.c ?? 0);
}

export async function deleteByYear(
  d1: D1Database,
  table: "transactions" | "transfers",
  userId: string,
  year: number,
): Promise<number> {
  const { results } = await d1
    .prepare(`DELETE FROM ${table} WHERE user_id=? AND year=? RETURNING id`)
    .bind(userId, year)
    .all<Row>();
  return results.length;
}

export async function findById(
  d1: D1Database,
  table:
    | "transactions"
    | "transfers"
    | "financial_products"
    | "capital_units"
    | "contribution_logs",
  userId: string,
  id: string,
) {
  const row = await d1
    .prepare(`SELECT * FROM ${table} WHERE user_id=? AND id=?`)
    .bind(userId, id)
    .first<Row>();
  return row ? mapRow(row) : null;
}

// ── Products ──

export async function listProducts(
  d1: D1Database,
  userId: string,
  filters: {
    channel?: string;
    category?: string;
    currency?: string;
    includeArchived?: boolean;
  } = {},
) {
  const conds = ["user_id=?"];
  const binds: unknown[] = [userId];
  if (!filters.includeArchived) conds.push("coalesce(is_archived,0)=0");
  if (filters.channel) {
    conds.push("channel=?");
    binds.push(filters.channel);
  }
  if (filters.category) {
    conds.push("category=?");
    binds.push(filters.category);
  }
  if (filters.currency) {
    conds.push("currency=?");
    binds.push(filters.currency);
  }
  const { results } = await d1
    .prepare(
      `SELECT * FROM financial_products WHERE ${conds.join(" AND ")} ORDER BY created_at DESC`,
    )
    .bind(...binds)
    .all<Row>();
  return results.map(mapRow);
}

export async function countArchivedProducts(d1: D1Database, userId: string): Promise<number> {
  const row = await d1
    .prepare("SELECT count(*) c FROM financial_products WHERE user_id=? AND is_archived=1")
    .bind(userId)
    .first<Row>();
  return Number(row?.c ?? 0);
}

// ── Units & Availability ──

const PRODUCT_JOIN_COLS = `
  p.id p__id, p.version p__version, p.user_id p__user_id, p.name p__name, p.code p__code,
  p.channel p__channel, p.category p__category, p.currency p__currency,
  p.lock_period_days p__lock_period_days, p.open_days p__open_days, p.cycle_days p__cycle_days,
  p.annual_return_rate p__annual_return_rate, p.is_archived p__is_archived,
  p.created_at p__created_at, p.updated_at p__updated_at`;

function splitJoinedUnit(row: Row): Row {
  const unitRaw: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (!k.startsWith("p__")) unitRaw[k] = v;
  }
  return { ...mapRow(unitRaw), product: mapPrefixed(row, "p__") };
}

export async function listUnits(
  d1: D1Database,
  userId: string,
  filters: { status?: string; strategy?: string; tactics?: string; currency?: string } = {},
  withProducts = false,
) {
  const conds = ["u.user_id=?"];
  const binds: unknown[] = [userId];
  for (const [col, val] of [
    ["u.status", filters.status],
    ["u.strategy", filters.strategy],
    ["u.tactics", filters.tactics],
    ["u.currency", filters.currency],
  ] as const) {
    if (val) {
      conds.push(`${col}=?`);
      binds.push(val);
    }
  }
  if (!withProducts) {
    const { results } = await d1
      .prepare(
        `SELECT u.* FROM capital_units u WHERE ${conds.join(" AND ")} ORDER BY u.created_at DESC`,
      )
      .bind(...binds)
      .all<Row>();
    return results.map(mapRow);
  }
  const { results } = await d1
    .prepare(
      `SELECT u.*, ${PRODUCT_JOIN_COLS}
      FROM capital_units u
      LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id
      WHERE ${conds.join(" AND ")} ORDER BY u.created_at DESC`,
    )
    .bind(...binds)
    .all<Row>();
  return results.map(splitJoinedUnit);
}

export async function getUnitWithProduct(d1: D1Database, userId: string, id: string) {
  const row = await d1
    .prepare(
      `SELECT u.*, ${PRODUCT_JOIN_COLS}
      FROM capital_units u
      LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id
      WHERE u.user_id=? AND u.id=?`,
    )
    .bind(userId, id)
    .first<Row>();
  return row ? splitJoinedUnit(row) : null;
}

export async function getLatestInvestLogs(
  d1: D1Database,
  userId: string,
  unitIds: string[],
): Promise<Map<string, { operationDate: string }>> {
  const result = new Map<string, { operationDate: string }>();
  if (!unitIds.length) return result;
  for (let i = 0; i < unitIds.length; i += 50) {
    const batch = unitIds.slice(i, i + 50);
    const { results } = await d1
      .prepare(
        `SELECT id,unit_id,operation_date,created_at raw_created_at
        FROM contribution_logs
        WHERE user_id=? AND unit_id IN (${inPlaceholders(batch)}) AND operation_type='invest' AND deleted_at IS NULL
        ORDER BY operation_date DESC`,
      )
      .bind(userId, ...batch)
      .all<Row>();
    const sorted = [...results].sort((a, b) =>
      compareLogsForTimeline(
        {
          operationDate: String(a.operation_date),
          createdAtMs: normalizeLogTimestamp(a.raw_created_at),
          id: String(a.id),
        },
        {
          operationDate: String(b.operation_date),
          createdAtMs: normalizeLogTimestamp(b.raw_created_at),
          id: String(b.id),
        },
      ),
    );
    for (const row of sorted) {
      const uid = String(row.unit_id);
      if (!result.has(uid)) result.set(uid, { operationDate: String(row.operation_date) });
    }
  }
  return result;
}

export function enrichUnitsWithAvailability(
  units: Row[],
  latestInvestLogs: Map<string, { operationDate: string }>,
): Array<Row & ReturnType<typeof computeAvailability>> {
  return units.map((unit) => {
    const product = unit.product as Row | null | undefined;
    const latestInvest = latestInvestLogs.get(String(unit.id)) ?? null;
    const availability = computeAvailability(
      latestInvest,
      product
        ? {
            lockPeriodDays: (product.lockPeriodDays ?? null) as number | null,
            openDays: (product.openDays ?? null) as number | null,
            cycleDays: (product.cycleDays ?? null) as number | null,
          }
        : null,
      undefined,
      (unit.availableDateOverride ?? null) as string | null,
    );
    return { ...unit, ...availability };
  });
}

// ── Contribution Logs ──

export async function listLogsByUnit(d1: D1Database, userId: string, unitId: string, limit = 500) {
  const { results } = await d1
    .prepare(
      `SELECT *, created_at raw_created_at FROM contribution_logs
      WHERE user_id=? AND unit_id=? AND deleted_at IS NULL
      ORDER BY substr(operation_date,1,10) DESC LIMIT ?`,
    )
    .bind(userId, unitId, limit)
    .all<Row>();
  const mapped = results.map((r) => {
    const { raw_created_at, ...rest } = r;
    const wired = mapRow(rest);
    return {
      ...wired,
      id: String(wired.id),
      operationDate: String(wired.operationDate),
      createdAtMs: normalizeLogTimestamp(raw_created_at),
    };
  });
  return sortLogsForTimeline(mapped);
}

const UNIT_JOIN_COLS = `
  u.id u__id, u.version u__version, u.user_id u__user_id, u.unit_code u__unit_code,
  u.amount_cents u__amount_cents, u.currency u__currency, u.status u__status,
  u.strategy u__strategy, u.tactics u__tactics, u.product_id u__product_id,
  u.start_date u__start_date, u.end_date u__end_date, u.note u__note,
  u.available_date_override u__available_date_override, u.created_at u__created_at, u.updated_at u__updated_at`;

export async function searchContributionLogs(
  d1: D1Database,
  userId: string,
  params: {
    unitId?: string;
    productId?: string;
    operationType?: string;
    source?: string;
    startDate?: string;
    endDate?: string;
    includeDeleted?: boolean;
    limit?: number;
    offset?: number;
  } = {},
) {
  const conds = ["l.user_id=?"];
  const binds: unknown[] = [userId];
  if (!params.includeDeleted) conds.push("l.deleted_at IS NULL");
  if (params.unitId) {
    conds.push("l.unit_id=?");
    binds.push(params.unitId);
  }
  if (params.productId) {
    conds.push("l.product_id=?");
    binds.push(params.productId);
  }
  if (params.operationType) {
    conds.push("l.operation_type=?");
    binds.push(params.operationType);
  }
  if (params.source) {
    conds.push("l.source=?");
    binds.push(params.source);
  }
  if (params.startDate) {
    conds.push("substr(l.operation_date,1,10)>=?");
    binds.push(params.startDate);
  }
  if (params.endDate) {
    conds.push("substr(l.operation_date,1,10)<=?");
    binds.push(params.endDate);
  }

  const limit = clampLimit(params.limit, 100, 1000);
  const offset = Math.max(params.offset ?? 0, 0);
  const { results } = await d1
    .prepare(
      `SELECT l.*, l.created_at raw_created_at, ${UNIT_JOIN_COLS}, ${PRODUCT_JOIN_COLS}
      FROM contribution_logs l
      LEFT JOIN capital_units u ON u.id=l.unit_id AND u.user_id=l.user_id
      LEFT JOIN financial_products p ON p.id=l.product_id AND p.user_id=l.user_id
      WHERE ${conds.join(" AND ")}
      ORDER BY substr(l.operation_date,1,10) DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, limit, offset)
    .all<Row>();

  const mapped = results.map((r) => {
    const logRaw: Row = {};
    for (const [k, v] of Object.entries(r)) {
      if (!k.startsWith("u__") && !k.startsWith("p__") && k !== "raw_created_at") logRaw[k] = v;
    }
    const wired = mapRow(logRaw);
    return {
      ...wired,
      id: String(wired.id),
      operationDate: String(wired.operationDate),
      createdAtMs: normalizeLogTimestamp(r.raw_created_at),
      unit: mapPrefixed(r, "u__"),
      product: mapPrefixed(r, "p__"),
    };
  });
  const logs = sortLogsForTimeline(mapped);
  return { logs, total: logs.length };
}

export async function summarizeContributionLogs(
  d1: D1Database,
  userId: string,
  filter: { unitId?: string; productId?: string },
) {
  const col = filter.unitId ? "unit_id" : "product_id";
  const val = filter.unitId ?? filter.productId;
  const { results } = await d1
    .prepare(
      `SELECT unit_id,amount_cents,pnl_cents FROM contribution_logs WHERE user_id=? AND ${col}=? AND deleted_at IS NULL`,
    )
    .bind(userId, val)
    .all<Row>();
  let totalInvested = 0;
  let totalWithdrawn = 0;
  let totalPnl = 0;
  const unitIds = new Set<string>();
  for (const r of results) {
    unitIds.add(String(r.unit_id));
    totalPnl += Number(r.pnl_cents ?? 0);
    const amt = Number(r.amount_cents);
    if (amt > 0) totalInvested += amt;
    else totalWithdrawn += Math.abs(amt);
  }
  return {
    totalInvested,
    totalWithdrawn,
    netAmount: totalInvested - totalWithdrawn,
    totalPnl,
    logCount: results.length,
    ...(filter.productId ? { unitCount: unitIds.size } : {}),
  };
}

// ── Expense Categories & Recurring Expenses ──

export async function listExpenseCategories(d1: D1Database, userId: string) {
  const { results } = await d1
    .prepare("SELECT * FROM expense_categories WHERE user_id=? ORDER BY sort_order ASC, name ASC")
    .bind(userId)
    .all<Row>();
  return results.map(mapRow);
}

export async function listRecurringExpenses(d1: D1Database, userId: string) {
  const { results } = await d1
    .prepare(
      `SELECT r.*, c.name category_name, c.color_token
      FROM recurring_expenses r
      LEFT JOIN expense_categories c ON c.id=r.category_id AND c.user_id=r.user_id
      WHERE r.user_id=? ORDER BY r.name ASC, r.created_at DESC`,
    )
    .bind(userId)
    .all<Row>();
  return results.map((r) => {
    const { category_name, color_token, ...rest } = r;
    return {
      ...mapRow(rest),
      categoryName: (category_name ?? null) as string | null,
      colorToken: (color_token ?? null) as string | null,
    };
  });
}

// ── Data Export ──

export async function exportUserData(d1: D1Database, userId: string) {
  const [txs, trs, prods, units] = await d1.batch<Row>([
    d1
      .prepare("SELECT * FROM transactions WHERE user_id=? ORDER BY date DESC,id DESC")
      .bind(userId),
    d1.prepare("SELECT * FROM transfers WHERE user_id=? ORDER BY date DESC,id DESC").bind(userId),
    d1
      .prepare("SELECT * FROM financial_products WHERE user_id=? ORDER BY created_at DESC")
      .bind(userId),
    d1.prepare("SELECT * FROM capital_units WHERE user_id=? ORDER BY created_at DESC").bind(userId),
  ]);
  const serializeTags = (row: Row) => ({
    ...mapRow(row),
    tags: typeof row.tags === "string" ? row.tags : JSON.stringify(row.tags ?? []),
  });
  return {
    transactions: (txs?.results ?? []).map(serializeTags),
    transfers: (trs?.results ?? []).map(serializeTags),
    products: (prods?.results ?? []).map(mapRow),
    units: (units?.results ?? []).map(mapRow),
    exported_at: new Date().toISOString(),
  };
}
