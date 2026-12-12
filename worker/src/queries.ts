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

const ph = (values: readonly unknown[]) => values.map(() => "?").join(",");
const clampLimit = (limit: number | undefined, fallback = 100, max = 5000) =>
  limit === undefined ? fallback : Math.min(Math.max(limit, 1), max);

function whereBuilder(initSql: string, ...initParams: unknown[]) {
  const conds = [initSql];
  const binds: unknown[] = [...initParams];
  return {
    raw(sql: string, ...params: unknown[]) {
      conds.push(sql);
      binds.push(...params);
    },
    eq(col: string, val: unknown) {
      if (val !== undefined && val !== "") {
        conds.push(`${col}=?`);
        binds.push(val);
      }
    },
    cmp(col: string, op: ">=" | "<=", val: unknown) {
      if (val !== undefined && val !== "") {
        conds.push(`${col}${op}?`);
        binds.push(val);
      }
    },
    inList(col: string, vals?: readonly string[]) {
      if (vals?.length) {
        conds.push(`${col} IN (${ph(vals)})`);
        binds.push(...vals);
      }
    },
    tags(vals?: readonly string[]) {
      if (vals?.length) {
        conds.push(`EXISTS(SELECT 1 FROM json_each(tags) WHERE value IN (${ph(vals)}))`);
        binds.push(...vals);
      }
    },
    sql: () => conds.join(" AND "),
    binds: () => binds,
  };
}

function matchKeyword(
  mapped: Row,
  kw: string | undefined,
  fields: readonly (readonly [string, readonly string[]])[],
): string | null {
  if (!kw) return null;
  for (const [label, keys] of fields) {
    if (
      keys.some((k) =>
        String(mapped[k] ?? "")
          .toLowerCase()
          .includes(kw),
      )
    )
      return label;
  }
  return null;
}

// ── Users & Settings ──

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
    const pairs: [string, string][] = [];
    if (data.siteName !== undefined) pairs.push(["site_name=?", data.siteName]);
    if (data.settings !== undefined) pairs.push(["settings=?", data.settings]);
    if (pairs.length) {
      await d1
        .prepare(
          `UPDATE settings SET ${pairs.map((p) => p[0]).join(",")} WHERE id=? AND owner_id=?`,
        )
        .bind(...pairs.map((p) => p[1]), existing.id, ownerId)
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
  const queries: readonly [string, unknown[]][] = [
    [
      "SELECT DISTINCT year v FROM transactions WHERE user_id=? UNION SELECT DISTINCT year v FROM transfers WHERE user_id=? ORDER BY v DESC",
      [userId, userId],
    ],
    [
      "SELECT DISTINCT account v FROM transactions WHERE user_id=? UNION SELECT DISTINCT account v FROM transfers WHERE user_id=? ORDER BY v",
      [userId, userId],
    ],
    ["SELECT DISTINCT primary_category v FROM transactions WHERE user_id=? ORDER BY v", [userId]],
    [
      "SELECT DISTINCT secondary_category v FROM transactions WHERE user_id=? AND secondary_category IS NOT NULL AND secondary_category!='' ORDER BY v",
      [userId],
    ],
    [
      "SELECT DISTINCT tertiary_category v FROM transactions WHERE user_id=? AND tertiary_category!='' ORDER BY v",
      [userId],
    ],
    [
      "SELECT DISTINCT currency v FROM transactions WHERE user_id=? UNION SELECT DISTINCT currency v FROM transfers WHERE user_id=? ORDER BY v",
      [userId, userId],
    ],
    [
      "SELECT DISTINCT j.value v FROM transactions JOIN json_each(tags) j WHERE user_id=? AND j.value!='' UNION SELECT DISTINCT j.value v FROM transfers JOIN json_each(tags) j WHERE user_id=? AND j.value!='' ORDER BY v",
      [userId, userId],
    ],
    ["SELECT count(*) c FROM transactions WHERE user_id=?", [userId]],
    ["SELECT count(*) c FROM transfers WHERE user_id=?", [userId]],
  ];
  const res = await d1.batch<Row>(queries.map(([sql, p]) => d1.prepare(sql).bind(...p)));
  const strs = (i: number) => (res[i]?.results ?? []).map((r) => String(r.v));
  return {
    years: (res[0]?.results ?? []).map((r) => Number(r.v)),
    accounts: strs(1),
    categories: strs(2),
    secondary_categories: strs(3),
    tertiary_categories: strs(4),
    currencies: strs(5),
    tags: strs(6),
    transaction_count: Number(res[7]?.results[0]?.c ?? 0),
    transfer_count: Number(res[8]?.results[0]?.c ?? 0),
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
  const map = new Map(
    results.map((r) => [
      Number(r.month),
      {
        month: Number(r.month),
        income: Number(r.income),
        expense: Number(r.expense),
        count: Number(r.count),
      },
    ]),
  );
  const months = Array.from(
    { length: 12 },
    (_, i) => map.get(i + 1) ?? { month: i + 1, income: 0, expense: 0, count: 0 },
  );
  const totals = months.reduce(
    (acc, m) => ({
      income: acc.income + m.income,
      expense: acc.expense + m.expense,
      count: acc.count + m.count,
    }),
    { income: 0, expense: 0, count: 0 },
  );
  return { months, totals };
}

export async function getCategorySummary(
  d1: D1Database,
  userId: string,
  year: number,
  month?: number,
  type?: string,
  currency = "CNY",
) {
  const w = whereBuilder("user_id=? AND year=? AND currency=?", userId, year, currency);
  w.eq("month", month);
  w.eq("type", type);
  const { results } = await d1
    .prepare(
      `SELECT primary_category,secondary_category,tertiary_category,sum(amount_cents) total,count(*) count
      FROM transactions WHERE ${w.sql()}
      GROUP BY primary_category,secondary_category,tertiary_category ORDER BY total DESC`,
    )
    .bind(...w.binds())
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
        "SELECT type,account,primary_category,sum(amount_cents) total FROM transactions WHERE user_id=? AND year=? AND currency=? GROUP BY type,account,primary_category ORDER BY total DESC",
      )
      .bind(userId, year, currency),
    d1
      .prepare(
        "SELECT type,primary_category,secondary_category,sum(amount_cents) total FROM transactions WHERE user_id=? AND year=? AND currency=? GROUP BY type,primary_category,secondary_category ORDER BY total DESC",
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
        `SELECT coalesce(sum(CASE WHEN type='income' THEN amount_cents ELSE 0 END),0) total_income,
          coalesce(sum(CASE WHEN type='expense' THEN amount_cents ELSE 0 END),0) total_expense,
          count(*) transaction_count FROM transactions WHERE ${txCond}`,
      )
      .bind(...txParams),
    d1
      .prepare(
        `SELECT count(*) transfer_count, coalesce(sum(inflow_amount_cents),0) total_in,
          coalesce(sum(outflow_amount_cents),0) total_out FROM transfers WHERE ${txCond}`,
      )
      .bind(...txParams),
    d1
      .prepare(
        `SELECT primary_category category,sum(amount_cents) total,count(*) count FROM transactions WHERE ${txCond} AND type='expense' GROUP BY primary_category ORDER BY total DESC`,
      )
      .bind(...txParams),
    d1
      .prepare(
        `SELECT primary_category category,sum(amount_cents) total,count(*) count FROM transactions WHERE ${txCond} AND type='income' GROUP BY primary_category ORDER BY total DESC`,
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
  const w = whereBuilder("user_id=?", userId);
  if (params.keyword) {
    const p = `%${params.keyword}%`;
    w.raw(
      "(note LIKE ? OR primary_category LIKE ? OR secondary_category LIKE ? OR tertiary_category LIKE ? OR account LIKE ?)",
      p,
      p,
      p,
      p,
      p,
    );
  }
  w.inList("primary_category", params.categories);
  w.inList("secondary_category", params.secondary_categories);
  w.inList("tertiary_category", params.tertiary_categories);
  w.eq("type", params.type);
  w.inList("account", params.accounts);
  w.tags(params.tags);
  w.cmp("date", ">=", params.start_date);
  w.cmp("date", "<=", params.end_date);
  w.cmp("amount_cents", ">=", params.min_amount_cents);
  w.cmp("amount_cents", "<=", params.max_amount_cents);
  w.eq("year", params.year);
  w.eq("month", params.month);
  w.eq("currency", params.currency);

  const { results } = await d1
    .prepare(
      `SELECT * FROM transactions WHERE ${w.sql()} ORDER BY date DESC,id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...w.binds(), clampLimit(params.limit), Math.max(params.offset ?? 0, 0))
    .all<Row>();
  const kw = params.keyword?.toLowerCase();
  const rows = results.map((r) => {
    const mapped = mapRow(r);
    return {
      ...mapped,
      matched_field: matchKeyword(mapped, kw, [
        ["note", ["note"]],
        ["category", ["primaryCategory"]],
        ["secondary_category", ["secondaryCategory"]],
        ["tertiary_category", ["tertiaryCategory"]],
        ["account", ["account"]],
      ]),
    };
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
  const w = whereBuilder("user_id=?", userId);
  if (params.keyword) {
    const p = `%${params.keyword}%`;
    w.raw(
      "(note LIKE ? OR primary_category LIKE ? OR secondary_category LIKE ? OR account LIKE ?)",
      p,
      p,
      p,
      p,
    );
  }
  w.inList("account", params.accounts);
  w.eq("transaction_type", params.transaction_type);
  w.tags(params.tags);
  w.cmp("date", ">=", params.start_date);
  w.cmp("date", "<=", params.end_date);
  w.cmp("MAX(inflow_amount_cents,outflow_amount_cents)", ">=", params.min_amount_cents);
  w.cmp("MAX(inflow_amount_cents,outflow_amount_cents)", "<=", params.max_amount_cents);
  w.eq("year", params.year);
  w.eq("month", params.month);
  w.eq("currency", params.currency);

  const { results } = await d1
    .prepare(`SELECT * FROM transfers WHERE ${w.sql()} ORDER BY date DESC,id DESC LIMIT ? OFFSET ?`)
    .bind(...w.binds(), clampLimit(params.limit), Math.max(params.offset ?? 0, 0))
    .all<Row>();
  const kw = params.keyword?.toLowerCase();
  const rows = results.map((r) => {
    const mapped = mapRow(r);
    return {
      ...mapped,
      matched_field: matchKeyword(mapped, kw, [
        ["note", ["note"]],
        ["category", ["primaryCategory", "secondaryCategory"]],
        ["account", ["account"]],
      ]),
    };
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
  const w = whereBuilder("user_id=?", userId);
  if (!filters.includeArchived) w.raw("coalesce(is_archived,0)=0");
  w.eq("channel", filters.channel);
  w.eq("category", filters.category);
  w.eq("currency", filters.currency);
  const { results } = await d1
    .prepare(`SELECT * FROM financial_products WHERE ${w.sql()} ORDER BY created_at DESC`)
    .bind(...w.binds())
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

const PRODUCT_JOIN_COLS =
  "p.id p__id, p.version p__version, p.user_id p__user_id, p.name p__name, p.code p__code, p.channel p__channel, p.category p__category, p.currency p__currency, p.lock_period_days p__lock_period_days, p.open_days p__open_days, p.cycle_days p__cycle_days, p.annual_return_rate p__annual_return_rate, p.is_archived p__is_archived, p.created_at p__created_at, p.updated_at p__updated_at";

const UNIT_JOIN_COLS =
  "u.id u__id, u.version u__version, u.user_id u__user_id, u.unit_code u__unit_code, u.amount_cents u__amount_cents, u.currency u__currency, u.status u__status, u.strategy u__strategy, u.tactics u__tactics, u.product_id u__product_id, u.start_date u__start_date, u.end_date u__end_date, u.note u__note, u.available_date_override u__available_date_override, u.created_at u__created_at, u.updated_at u__updated_at";

function splitJoinedUnit(row: Row): Row {
  const unitRaw = Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith("p__")));
  return { ...mapRow(unitRaw), product: mapPrefixed(row, "p__") };
}

export async function listUnits(
  d1: D1Database,
  userId: string,
  filters: { status?: string; strategy?: string; tactics?: string; currency?: string } = {},
  withProducts = false,
) {
  const w = whereBuilder("u.user_id=?", userId);
  w.eq("u.status", filters.status);
  w.eq("u.strategy", filters.strategy);
  w.eq("u.tactics", filters.tactics);
  w.eq("u.currency", filters.currency);
  const sql = withProducts
    ? `SELECT u.*, ${PRODUCT_JOIN_COLS} FROM capital_units u LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id WHERE ${w.sql()} ORDER BY u.created_at DESC`
    : `SELECT u.* FROM capital_units u WHERE ${w.sql()} ORDER BY u.created_at DESC`;
  const { results } = await d1
    .prepare(sql)
    .bind(...w.binds())
    .all<Row>();
  return results.map(withProducts ? splitJoinedUnit : mapRow);
}

export async function getUnitWithProduct(d1: D1Database, userId: string, id: string) {
  const row = await d1
    .prepare(
      `SELECT u.*, ${PRODUCT_JOIN_COLS} FROM capital_units u LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id WHERE u.user_id=? AND u.id=?`,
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
  for (let i = 0; i < unitIds.length; i += 50) {
    const batch = unitIds.slice(i, i + 50);
    const { results } = await d1
      .prepare(
        `SELECT id,unit_id,operation_date,created_at raw_created_at FROM contribution_logs WHERE user_id=? AND unit_id IN (${ph(batch)}) AND operation_type='invest' AND deleted_at IS NULL ORDER BY operation_date DESC`,
      )
      .bind(userId, ...batch)
      .all<Row>();
    const toKey = (r: Row) => ({
      operationDate: String(r.operation_date),
      createdAtMs: normalizeLogTimestamp(r.raw_created_at),
      id: String(r.id),
    });
    for (const row of [...results].sort((a, b) => compareLogsForTimeline(toKey(a), toKey(b)))) {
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
    return {
      ...unit,
      ...computeAvailability(
        latestInvestLogs.get(String(unit.id)) ?? null,
        product
          ? {
              lockPeriodDays: (product.lockPeriodDays ?? null) as number | null,
              openDays: (product.openDays ?? null) as number | null,
              cycleDays: (product.cycleDays ?? null) as number | null,
            }
          : null,
        undefined,
        (unit.availableDateOverride ?? null) as string | null,
      ),
    };
  });
}

// ── Contribution Logs ──

export async function listLogsByUnit(d1: D1Database, userId: string, unitId: string, limit = 500) {
  const { results } = await d1
    .prepare(
      "SELECT *, created_at raw_created_at FROM contribution_logs WHERE user_id=? AND unit_id=? AND deleted_at IS NULL ORDER BY substr(operation_date,1,10) DESC LIMIT ?",
    )
    .bind(userId, unitId, limit)
    .all<Row>();
  return sortLogsForTimeline(
    results.map(({ raw_created_at, ...rest }) => {
      const wired = mapRow(rest);
      return {
        ...wired,
        id: String(wired.id),
        operationDate: String(wired.operationDate),
        createdAtMs: normalizeLogTimestamp(raw_created_at),
      };
    }),
  );
}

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
  const w = whereBuilder("l.user_id=?", userId);
  if (!params.includeDeleted) w.raw("l.deleted_at IS NULL");
  w.eq("l.unit_id", params.unitId);
  w.eq("l.product_id", params.productId);
  w.eq("l.operation_type", params.operationType);
  w.eq("l.source", params.source);
  w.cmp("substr(l.operation_date,1,10)", ">=", params.startDate);
  w.cmp("substr(l.operation_date,1,10)", "<=", params.endDate);

  const { results } = await d1
    .prepare(
      `SELECT l.*, l.created_at raw_created_at, ${UNIT_JOIN_COLS}, ${PRODUCT_JOIN_COLS}
      FROM contribution_logs l
      LEFT JOIN capital_units u ON u.id=l.unit_id AND u.user_id=l.user_id
      LEFT JOIN financial_products p ON p.id=l.product_id AND p.user_id=l.user_id
      WHERE ${w.sql()} ORDER BY substr(l.operation_date,1,10) DESC LIMIT ? OFFSET ?`,
    )
    .bind(...w.binds(), clampLimit(params.limit, 100, 1000), Math.max(params.offset ?? 0, 0))
    .all<Row>();

  const logs = sortLogsForTimeline(
    results.map((r) => {
      const logRaw = Object.fromEntries(
        Object.entries(r).filter(
          ([k]) => !k.startsWith("u__") && !k.startsWith("p__") && k !== "raw_created_at",
        ),
      );
      const wired = mapRow(logRaw);
      return {
        ...wired,
        id: String(wired.id),
        operationDate: String(wired.operationDate),
        createdAtMs: normalizeLogTimestamp(r.raw_created_at),
        unit: mapPrefixed(r, "u__"),
        product: mapPrefixed(r, "p__"),
      };
    }),
  );
  return { logs, total: logs.length };
}

export async function summarizeContributionLogs(
  d1: D1Database,
  userId: string,
  filter: { unitId?: string; productId?: string },
) {
  const w = whereBuilder("user_id=? AND deleted_at IS NULL", userId);
  w.eq("unit_id", filter.unitId);
  w.eq("product_id", filter.productId);
  const { results } = await d1
    .prepare(`SELECT unit_id,amount_cents,pnl_cents FROM contribution_logs WHERE ${w.sql()}`)
    .bind(...w.binds())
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

// ── Expense Categories, Recurring Expenses & Data Export ──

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
      "SELECT r.*, c.name category_name, c.color_token FROM recurring_expenses r LEFT JOIN expense_categories c ON c.id=r.category_id AND c.user_id=r.user_id WHERE r.user_id=? ORDER BY r.name ASC, r.created_at DESC",
    )
    .bind(userId)
    .all<Row>();
  return results.map(({ category_name, color_token, ...rest }) => ({
    ...mapRow(rest),
    categoryName: (category_name ?? null) as string | null,
    colorToken: (color_token ?? null) as string | null,
  }));
}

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
