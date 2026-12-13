import { computeAvailability } from "../lib/availability";
import {
  compareLogsForTimeline,
  normalizeLogTimestamp,
  sortLogsForTimeline,
} from "../lib/contribution-log-time";
import type { ExistingUser } from "../lib/identity";
import { type Row, todayShanghai, wire } from "./financial-service";

const prep = (d1: D1Database, sql: string, ...p: unknown[]) => d1.prepare(sql).bind(...p);
const allRows = async (d1: D1Database, sql: string, ...p: unknown[]) =>
  (await prep(d1, sql, ...p).all<Row>()).results;
const oneRow = (d1: D1Database, sql: string, ...p: unknown[]) => prep(d1, sql, ...p).first<Row>();

const mapRow = (row: Row): Row => ({
  ...wire(row),
  ...(row.user_id !== undefined ? { userId: row.user_id } : {}),
  ...(row.owner_id !== undefined ? { ownerId: row.owner_id } : {}),
  ...(row.raw_index !== undefined ? { rawIndex: row.raw_index } : {}),
  ...(row.has_secondary_mapping !== undefined
    ? { hasSecondaryMapping: Boolean(row.has_secondary_mapping) }
    : {}),
});

function mapPrefixed(row: Row, prefix: string): Row | null {
  if (row[`${prefix}id`] == null) return null;
  const sub: Row = {};
  for (const [k, v] of Object.entries(row))
    if (k.startsWith(prefix)) sub[k.slice(prefix.length)] = v;
  return mapRow(sub);
}

const ph = (values: readonly unknown[]) => values.map(() => "?").join(",");
const clampLimit = (limit: number | undefined, fallback = 100, max = 5000) =>
  limit === undefined ? fallback : Math.min(Math.max(limit, 1), max);

function whereBuilder(initSql: string, ...initParams: unknown[]) {
  const conds = [initSql];
  const binds: unknown[] = [...initParams];
  const add = (sql: string, ...params: unknown[]) => {
    conds.push(sql);
    binds.push(...params);
  };
  const eq = (col: string, val: unknown) => val !== undefined && val !== "" && add(`${col}=?`, val);
  const cmp = (col: string, op: ">=" | "<=", val: unknown) =>
    val !== undefined && val !== "" && add(`${col}${op}?`, val);
  const inList = (col: string, vals?: readonly string[]) =>
    vals?.length && add(`${col} IN (${ph(vals)})`, ...vals);
  return {
    raw: add,
    eq,
    eqs: (pairs: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(pairs)) eq(k, v);
    },
    inLists: (pairs: Record<string, readonly string[] | undefined>) => {
      for (const [k, v] of Object.entries(pairs)) inList(k, v);
    },
    cmps: (items: readonly (readonly [string, ">=" | "<=", unknown])[]) => {
      for (const [col, op, v] of items) cmp(col, op, v);
    },
    tags: (vals?: readonly string[]) =>
      vals?.length &&
      add(`EXISTS(SELECT 1 FROM json_each(tags) WHERE value IN (${ph(vals)}))`, ...vals),
    sql: () => conds.join(" AND "),
    binds: () => binds,
  };
}

export async function findUsersByNormalizedEmail(
  d1: D1Database,
  email: string,
): Promise<ExistingUser[]> {
  const rows = await allRows(
    d1,
    "SELECT id,email,name,image,provider_account_id FROM users WHERE lower(trim(email))=?",
    email.trim().toLowerCase(),
  );
  return rows.map((r) => ({
    id: String(r.id),
    email: String(r.email),
    name: (r.name ?? null) as string | null,
    image: (r.image ?? null) as string | null,
    providerAccountId: String(r.provider_account_id),
  }));
}

export async function getSettings(d1: D1Database, ownerId: string) {
  const row = await oneRow(
    d1,
    "SELECT id,owner_id,site_name,settings,created_at FROM settings WHERE owner_id=?",
    ownerId,
  );
  return row ? mapRow(row) : null;
}

export async function upsertSettings(
  d1: D1Database,
  ownerId: string,
  data: { siteName?: string; settings?: string },
) {
  const existing = await oneRow(d1, "SELECT id FROM settings WHERE owner_id=?", ownerId);
  if (existing) {
    const sets = [
      ["site_name", data.siteName],
      ["settings", data.settings],
    ].filter((e): e is [string, string] => e[1] !== undefined);
    if (sets.length)
      await prep(
        d1,
        `UPDATE settings SET ${sets.map(([c]) => `${c}=?`).join(",")} WHERE id=? AND owner_id=?`,
        ...sets.map(([, v]) => v),
        existing.id,
        ownerId,
      ).run();
  } else {
    await prep(
      d1,
      "INSERT INTO settings(owner_id,site_name,settings,created_at) VALUES(?,?,?,?)",
      ownerId,
      data.siteName ?? "",
      data.settings ?? "{}",
      Math.floor(Date.now() / 1000),
    ).run();
  }
  return getSettings(d1, ownerId);
}

export async function deleteSettings(d1: D1Database, ownerId: string): Promise<boolean> {
  return (
    (await allRows(d1, "DELETE FROM settings WHERE owner_id=? RETURNING id", ownerId)).length > 0
  );
}

export async function getMetadata(d1: D1Database, userId: string) {
  const u = (sql: string, n = 1) => prep(d1, sql, ...Array(n).fill(userId));
  const res = await d1.batch<Row>([
    u(
      "SELECT DISTINCT year v FROM transactions WHERE user_id=? UNION SELECT DISTINCT year v FROM transfers WHERE user_id=? ORDER BY v DESC",
      2,
    ),
    u(
      "SELECT DISTINCT account v FROM transactions WHERE user_id=? UNION SELECT DISTINCT account v FROM transfers WHERE user_id=? ORDER BY v",
      2,
    ),
    u("SELECT DISTINCT primary_category v FROM transactions WHERE user_id=? ORDER BY v"),
    u(
      "SELECT DISTINCT secondary_category v FROM transactions WHERE user_id=? AND secondary_category IS NOT NULL AND secondary_category!='' ORDER BY v",
    ),
    u(
      "SELECT DISTINCT tertiary_category v FROM transactions WHERE user_id=? AND tertiary_category!='' ORDER BY v",
    ),
    u(
      "SELECT DISTINCT currency v FROM transactions WHERE user_id=? UNION SELECT DISTINCT currency v FROM transfers WHERE user_id=? ORDER BY v",
      2,
    ),
    u(
      "SELECT DISTINCT j.value v FROM transactions JOIN json_each(tags) j WHERE user_id=? AND j.value!='' UNION SELECT DISTINCT j.value v FROM transfers JOIN json_each(tags) j WHERE user_id=? AND j.value!='' ORDER BY v",
      2,
    ),
    u("SELECT count(*) c FROM transactions WHERE user_id=?"),
    u("SELECT count(*) c FROM transfers WHERE user_id=?"),
  ]);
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

export async function getDataHealthSummary(
  d1: D1Database,
  userId: string,
  today = todayShanghai(),
) {
  const [txYearRes, trYearRes, monthsRes, healthRes, unmappedRes] = await d1.batch<Row>([
    prep(
      d1,
      `SELECT year,
        count(*) tx_count,
        sum(CASE WHEN type='income' THEN 1 ELSE 0 END) income_count,
        sum(CASE WHEN type='expense' THEN 1 ELSE 0 END) expense_count,
        coalesce(sum(CASE WHEN type='income' AND currency='CNY' THEN amount_cents ELSE 0 END), 0) income_cny_cents,
        coalesce(sum(CASE WHEN type='expense' AND currency='CNY' THEN amount_cents ELSE 0 END), 0) expense_cny_cents,
        count(DISTINCT account) account_count,
        count(DISTINCT primary_category) category_count,
        min(CASE WHEN trim(date)!='' THEN date END) min_date,
        max(CASE WHEN trim(date)!='' THEN date END) max_date
      FROM transactions WHERE user_id=? GROUP BY year ORDER BY year DESC`,
      userId,
    ),
    prep(
      d1,
      "SELECT year, count(*) transfer_count, count(DISTINCT account) account_count FROM transfers WHERE user_id=? GROUP BY year ORDER BY year DESC",
      userId,
    ),
    prep(
      d1,
      "SELECT DISTINCT year, month FROM transactions WHERE user_id=? ORDER BY year DESC, month ASC",
      userId,
    ),
    prep(
      d1,
      `SELECT
        count(*) total_records,
        sum(CASE WHEN date IS NULL OR trim(date)='' THEN 1 ELSE 0 END) missing_dates,
        sum(CASE WHEN trim(date)!='' AND date > ? THEN 1 ELSE 0 END) future_dates,
        sum(CASE WHEN primary_category IS NOT NULL AND trim(primary_category)!='' THEN 1 ELSE 0 END) valid_categories,
        sum(CASE WHEN amount_cents = 0 THEN 1 ELSE 0 END) zero_amounts,
        sum(CASE WHEN amount_cents < 0 THEN 1 ELSE 0 END) negative_amounts,
        sum(CASE WHEN account IS NOT NULL AND trim(account)!='' THEN 1 ELSE 0 END) valid_accounts,
        sum(CASE WHEN tertiary_category IS NOT NULL AND trim(tertiary_category)!='' AND (secondary_category IS NULL OR secondary_category='' OR secondary_category='其他') THEN 1 ELSE 0 END) missing_secondary_mappings
      FROM transactions WHERE user_id=?`,
      today,
      userId,
    ),
    prep(
      d1,
      `SELECT DISTINCT tertiary_category v FROM transactions
      WHERE user_id=? AND tertiary_category IS NOT NULL AND trim(tertiary_category)!=''
        AND (secondary_category IS NULL OR secondary_category='' OR secondary_category='其他')
      ORDER BY v ASC`,
      userId,
    ),
  ]);

  const monthsByYear = new Map<number, number[]>();
  for (const r of monthsRes?.results ?? []) {
    const y = Number(r.year);
    const list = monthsByYear.get(y) ?? [];
    list.push(Number(r.month));
    monthsByYear.set(y, list);
  }
  const trByYear = new Map<number, { count: number; accounts: number }>();
  for (const r of trYearRes?.results ?? []) {
    trByYear.set(Number(r.year), {
      count: Number(r.transfer_count ?? 0),
      accounts: Number(r.account_count ?? 0),
    });
  }
  const txByYear = new Map<number, Row>();
  for (const r of txYearRes?.results ?? []) txByYear.set(Number(r.year), r);

  const allYears = [...new Set([...txByYear.keys(), ...trByYear.keys()])].sort((a, b) => b - a);
  let totalTransactions = 0;
  let totalTransfers = 0;
  let totalIncomeCnyCents = 0;
  let totalExpenseCnyCents = 0;

  const yearly = allYears.map((year) => {
    const tx = txByYear.get(year);
    const tr = trByYear.get(year);
    const transactionCount = Number(tx?.tx_count ?? 0);
    const transferCount = tr?.count ?? 0;
    const incomeCnyCents = Number(tx?.income_cny_cents ?? 0);
    const expenseCnyCents = Number(tx?.expense_cny_cents ?? 0);
    totalTransactions += transactionCount;
    totalTransfers += transferCount;
    totalIncomeCnyCents += incomeCnyCents;
    totalExpenseCnyCents += expenseCnyCents;
    const minDate = tx?.min_date ? String(tx.min_date) : null;
    const maxDate = tx?.max_date ? String(tx.max_date) : null;
    return {
      year,
      transactionCount,
      transferCount,
      incomeCount: Number(tx?.income_count ?? 0),
      expenseCount: Number(tx?.expense_count ?? 0),
      incomeCnyCents,
      expenseCnyCents,
      netCnyCents: incomeCnyCents - expenseCnyCents,
      accountCount: Math.max(Number(tx?.account_count ?? 0), tr?.accounts ?? 0),
      categoryCount: Number(tx?.category_count ?? 0),
      dateRange: minDate && maxDate ? { start: minDate, end: maxDate } : null,
      monthsCovered: monthsByYear.get(year) ?? [],
    };
  });

  const h = healthRes?.results[0];
  const totalRecords = Number(h?.total_records ?? 0);
  const missingDates = Number(h?.missing_dates ?? 0);
  const futureDates = Number(h?.future_dates ?? 0);
  const validCategories = Number(h?.valid_categories ?? 0);
  const zeroAmounts = Number(h?.zero_amounts ?? 0);
  const negativeAmounts = Number(h?.negative_amounts ?? 0);
  const validAccounts = Number(h?.valid_accounts ?? 0);
  const missingSecondaryMappings = Number(h?.missing_secondary_mappings ?? 0);
  const validDates = Math.max(0, totalRecords - missingDates);
  const validAmounts = Math.max(0, totalRecords - zeroAmounts - negativeAmounts);
  const pct = (n: number) => (totalRecords > 0 ? (n / totalRecords) * 100 : 100);

  return {
    yearly,
    totals: {
      transactionCount: totalTransactions,
      transferCount: totalTransfers,
      incomeCnyCents: totalIncomeCnyCents,
      expenseCnyCents: totalExpenseCnyCents,
      netCnyCents: totalIncomeCnyCents - totalExpenseCnyCents,
    },
    health: {
      totalRecords,
      dateCompleteness: pct(validDates),
      categoryCompleteness: pct(validCategories),
      amountCompleteness: pct(validAmounts),
      accountCompleteness: pct(validAccounts),
      missingDates,
      futureDates,
      zeroAmounts,
      negativeAmounts,
      missingSecondaryMappings,
      unmappedTertiaryCategories: (unmappedRes?.results ?? []).map((r) => String(r.v)),
    },
  };
}

export async function getYearlySummary(
  d1: D1Database,
  userId: string,
  year: number,
  currency = "CNY",
) {
  const rows = await allRows(
    d1,
    "SELECT month,coalesce(sum(CASE WHEN type='income' THEN amount_cents ELSE 0 END),0) income,coalesce(sum(CASE WHEN type='expense' THEN amount_cents ELSE 0 END),0) expense,count(*) count FROM transactions WHERE user_id=? AND year=? AND currency=? GROUP BY month ORDER BY month",
    userId,
    year,
    currency,
  );
  const totals = { income: 0, expense: 0, count: 0 };
  const byMonth = new Map<
    number,
    { month: number; income: number; expense: number; count: number }
  >();
  for (const r of rows) {
    const m = {
      month: Number(r.month),
      income: Number(r.income),
      expense: Number(r.expense),
      count: Number(r.count),
    };
    byMonth.set(m.month, m);
    totals.income += m.income;
    totals.expense += m.expense;
    totals.count += m.count;
  }
  const months = Array.from(
    { length: 12 },
    (_, i) => byMonth.get(i + 1) ?? { month: i + 1, income: 0, expense: 0, count: 0 },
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
  w.eqs({ month, type });
  const rows = await allRows(
    d1,
    `SELECT primary_category,secondary_category,tertiary_category,sum(amount_cents) total,count(*) count FROM transactions WHERE ${w.sql()} GROUP BY primary_category,secondary_category,tertiary_category ORDER BY total DESC`,
    ...w.binds(),
  );
  return {
    categories: rows.map((r) => ({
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
  const rows = await allRows(
    d1,
    "SELECT account,type,sum(amount_cents) total,count(*) count FROM transactions WHERE user_id=? AND year=? AND currency=? GROUP BY account,type ORDER BY total DESC",
    userId,
    year,
    currency,
  );
  return {
    accounts: rows.map((r) => ({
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
  const flowQ = (cols: string) =>
    prep(
      d1,
      `SELECT ${cols},sum(amount_cents) total FROM transactions WHERE user_id=? AND year=? AND currency=? GROUP BY ${cols} ORDER BY total DESC`,
      userId,
      year,
      currency,
    );
  const [a2c, c2s] = await d1.batch<Row>([
    flowQ("type,account,primary_category"),
    flowQ("type,primary_category,secondary_category"),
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

const TX_MATCH_FIELDS = [
  ["note", "note"],
  ["category", "primaryCategory"],
  ["secondary_category", "secondaryCategory"],
  ["tertiary_category", "tertiaryCategory"],
  ["account", "account"],
] as const;

export async function searchTransactions(
  d1: D1Database,
  userId: string,
  params: {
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
  } = {},
) {
  const w = whereBuilder("user_id=?", userId);
  if (params.keyword) {
    const p = `%${params.keyword}%`;
    w.raw(
      "(note LIKE ? OR primary_category LIKE ? OR secondary_category LIKE ? OR tertiary_category LIKE ? OR account LIKE ?)",
      ...Array(5).fill(p),
    );
  }
  w.inLists({
    primary_category: params.categories,
    secondary_category: params.secondary_categories,
    tertiary_category: params.tertiary_categories,
    account: params.accounts,
  });
  w.eqs({ type: params.type, year: params.year, month: params.month, currency: params.currency });
  w.tags(params.tags);
  w.cmps([
    ["date", ">=", params.start_date],
    ["date", "<=", params.end_date],
    ["amount_cents", ">=", params.min_amount_cents],
    ["amount_cents", "<=", params.max_amount_cents],
  ]);

  const results = await allRows(
    d1,
    `SELECT * FROM transactions WHERE ${w.sql()} ORDER BY date DESC,id DESC LIMIT ? OFFSET ?`,
    ...w.binds(),
    clampLimit(params.limit),
    Math.max(params.offset ?? 0, 0),
  );
  const kw = params.keyword?.toLowerCase();
  const rows = results.map((r) => {
    const mapped = mapRow(r);
    const matched = kw
      ? (TX_MATCH_FIELDS.find(([, key]) =>
          String(mapped[key] ?? "")
            .toLowerCase()
            .includes(kw),
        )?.[0] ?? null)
      : null;
    return { ...mapped, matched_field: matched };
  });
  return { transactions: rows, total_returned: rows.length };
}

export const listByYear = async (
  d1: D1Database,
  table: "transactions" | "transfers",
  userId: string,
  year: number,
) =>
  (
    await allRows(
      d1,
      `SELECT * FROM ${table} WHERE user_id=? AND year=? ORDER BY date DESC,id DESC`,
      userId,
      year,
    )
  ).map(mapRow);

export const countByYear = async (
  d1: D1Database,
  table: "transactions" | "transfers",
  userId: string,
  year: number,
) =>
  Number(
    (await oneRow(d1, `SELECT count(*) c FROM ${table} WHERE user_id=? AND year=?`, userId, year))
      ?.c ?? 0,
  );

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
  w.eqs({ channel: filters.channel, category: filters.category, currency: filters.currency });
  return (
    await allRows(
      d1,
      `SELECT * FROM financial_products WHERE ${w.sql()} ORDER BY created_at DESC`,
      ...w.binds(),
    )
  ).map(mapRow);
}

const PRODUCT_JOIN_COLS =
  "p.id p__id,p.version p__version,p.user_id p__user_id,p.name p__name,p.code p__code,p.channel p__channel,p.category p__category,p.currency p__currency,p.lock_period_days p__lock_period_days,p.open_days p__open_days,p.cycle_days p__cycle_days,p.annual_return_rate p__annual_return_rate,p.is_archived p__is_archived,p.created_at p__created_at,p.updated_at p__updated_at";
const UNIT_JOIN_COLS =
  "u.id u__id,u.version u__version,u.user_id u__user_id,u.unit_code u__unit_code,u.amount_cents u__amount_cents,u.currency u__currency,u.status u__status,u.strategy u__strategy,u.tactics u__tactics,u.product_id u__product_id,u.start_date u__start_date,u.end_date u__end_date,u.note u__note,u.available_date_override u__available_date_override,u.created_at u__created_at,u.updated_at u__updated_at";

const splitJoinedUnit = (row: Row): Row => ({
  ...mapRow(Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith("p__")))),
  product: mapPrefixed(row, "p__"),
});

export async function listUnits(
  d1: D1Database,
  userId: string,
  filters: { status?: string; strategy?: string; tactics?: string; currency?: string } = {},
  withProducts = false,
) {
  const w = whereBuilder("u.user_id=?", userId);
  w.eqs({
    "u.status": filters.status,
    "u.strategy": filters.strategy,
    "u.tactics": filters.tactics,
    "u.currency": filters.currency,
  });
  const sql = withProducts
    ? `SELECT u.*,${PRODUCT_JOIN_COLS} FROM capital_units u LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id WHERE ${w.sql()} ORDER BY u.created_at DESC`
    : `SELECT u.* FROM capital_units u WHERE ${w.sql()} ORDER BY u.created_at DESC`;
  return (await allRows(d1, sql, ...w.binds())).map(withProducts ? splitJoinedUnit : mapRow);
}

export async function getUnitWithProduct(d1: D1Database, userId: string, id: string) {
  const row = await oneRow(
    d1,
    `SELECT u.*,${PRODUCT_JOIN_COLS} FROM capital_units u LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id WHERE u.user_id=? AND u.id=?`,
    userId,
    id,
  );
  return row ? splitJoinedUnit(row) : null;
}

export async function getLatestInvestLogs(d1: D1Database, userId: string, unitIds: string[]) {
  const result = new Map<string, { operationDate: string }>();
  for (let i = 0; i < unitIds.length; i += 50) {
    const batch = unitIds.slice(i, i + 50);
    const rows = await allRows(
      d1,
      `SELECT id,unit_id,operation_date,created_at raw_created_at FROM contribution_logs WHERE user_id=? AND unit_id IN (${ph(batch)}) AND operation_type='invest' AND deleted_at IS NULL ORDER BY operation_date DESC`,
      userId,
      ...batch,
    );
    const toKey = (r: Row) => ({
      operationDate: String(r.operation_date),
      createdAtMs: normalizeLogTimestamp(r.raw_created_at),
      id: String(r.id),
    });
    for (const row of [...rows].sort((a, b) => compareLogsForTimeline(toKey(a), toKey(b)))) {
      const uid = String(row.unit_id);
      if (!result.has(uid)) result.set(uid, { operationDate: String(row.operation_date) });
    }
  }
  return result;
}

export const enrichUnitsWithAvailability = (
  units: Row[],
  latestInvestLogs: Map<string, { operationDate: string }>,
) =>
  units.map((unit) => {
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

const logTimelineEntry = (rest: Row, rawCreatedAt: unknown, extra: Row = {}) => {
  const wired = mapRow(rest);
  return {
    ...wired,
    id: String(wired.id),
    operationDate: String(wired.operationDate),
    createdAtMs: normalizeLogTimestamp(rawCreatedAt),
    ...extra,
  };
};

export async function listLogsByUnit(d1: D1Database, userId: string, unitId: string, limit = 500) {
  const rows = await allRows(
    d1,
    "SELECT *,created_at raw_created_at FROM contribution_logs WHERE user_id=? AND unit_id=? AND deleted_at IS NULL ORDER BY substr(operation_date,1,10) DESC LIMIT ?",
    userId,
    unitId,
    limit,
  );
  return sortLogsForTimeline(
    rows.map(({ raw_created_at, ...rest }) => logTimelineEntry(rest, raw_created_at)),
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
  w.eqs({
    "l.unit_id": params.unitId,
    "l.product_id": params.productId,
    "l.operation_type": params.operationType,
    "l.source": params.source,
  });
  w.cmps([
    ["substr(l.operation_date,1,10)", ">=", params.startDate],
    ["substr(l.operation_date,1,10)", "<=", params.endDate],
  ]);
  const whereSql = w.sql();
  const whereBinds = w.binds();
  const activeCnyWhere = `${whereSql} AND l.deleted_at IS NULL AND u.currency='CNY'`;
  const [rowsRes, countRes, sumRes, monthlyRes] = await d1.batch<Row>([
    prep(
      d1,
      `SELECT l.*,l.created_at raw_created_at,${UNIT_JOIN_COLS},${PRODUCT_JOIN_COLS} FROM contribution_logs l LEFT JOIN capital_units u ON u.id=l.unit_id AND u.user_id=l.user_id LEFT JOIN financial_products p ON p.id=l.product_id AND p.user_id=l.user_id WHERE ${whereSql} ORDER BY substr(l.operation_date,1,10) DESC, l.id DESC LIMIT ? OFFSET ?`,
      ...whereBinds,
      clampLimit(params.limit, 100, 1000),
      Math.max(params.offset ?? 0, 0),
    ),
    prep(d1, `SELECT count(*) total FROM contribution_logs l WHERE ${whereSql}`, ...whereBinds),
    prep(
      d1,
      `SELECT coalesce(sum(CASE WHEN l.amount_cents > 0 THEN l.amount_cents ELSE 0 END),0) invested, coalesce(sum(CASE WHEN l.amount_cents < 0 THEN -l.amount_cents ELSE 0 END),0) withdrawn, coalesce(sum(l.amount_cents),0) net, coalesce(sum(coalesce(l.pnl_cents,0)),0) pnl, count(*) cnt FROM contribution_logs l LEFT JOIN capital_units u ON u.id=l.unit_id AND u.user_id=l.user_id WHERE ${activeCnyWhere}`,
      ...whereBinds,
    ),
    prep(
      d1,
      `SELECT substr(l.operation_date,1,7) month, coalesce(sum(CASE WHEN l.amount_cents > 0 THEN l.amount_cents ELSE 0 END),0) invested, coalesce(sum(CASE WHEN l.amount_cents < 0 THEN -l.amount_cents ELSE 0 END),0) withdrawn, coalesce(sum(l.amount_cents),0) net, coalesce(sum(coalesce(l.pnl_cents,0)),0) pnl, count(*) cnt FROM contribution_logs l LEFT JOIN capital_units u ON u.id=l.unit_id AND u.user_id=l.user_id WHERE ${activeCnyWhere} AND length(l.operation_date) >= 7 GROUP BY substr(l.operation_date,1,7) ORDER BY month ASC`,
      ...whereBinds,
    ),
  ]);
  const rows = rowsRes?.results ?? [];
  const logs = sortLogsForTimeline(
    rows.map((r) =>
      logTimelineEntry(
        Object.fromEntries(
          Object.entries(r).filter(
            ([k]) => !k.startsWith("u__") && !k.startsWith("p__") && k !== "raw_created_at",
          ),
        ),
        r.raw_created_at,
        { unit: mapPrefixed(r, "u__"), product: mapPrefixed(r, "p__") },
      ),
    ),
  );
  const sumRow = sumRes?.results[0];
  return {
    logs,
    total: Number(countRes?.results[0]?.total ?? logs.length),
    summary: {
      totalInvestedCents: Number(sumRow?.invested ?? 0),
      totalWithdrawnCents: Number(sumRow?.withdrawn ?? 0),
      netAmountCents: Number(sumRow?.net ?? 0),
      totalPnlCents: Number(sumRow?.pnl ?? 0),
      cnyLogCount: Number(sumRow?.cnt ?? 0),
    },
    monthly: (monthlyRes?.results ?? []).map((r) => ({
      month: String(r.month),
      investedCents: Number(r.invested ?? 0),
      withdrawnCents: Number(r.withdrawn ?? 0),
      netCents: Number(r.net ?? 0),
      pnlCents: Number(r.pnl ?? 0),
      count: Number(r.cnt ?? 0),
    })),
  };
}

export async function summarizeContributionLogs(
  d1: D1Database,
  userId: string,
  filter: { unitId?: string; productId?: string },
) {
  const w = whereBuilder("user_id=? AND deleted_at IS NULL", userId);
  w.eqs({ unit_id: filter.unitId, product_id: filter.productId });
  const rows = await allRows(
    d1,
    `SELECT unit_id,amount_cents,pnl_cents FROM contribution_logs WHERE ${w.sql()}`,
    ...w.binds(),
  );
  let totalInvested = 0,
    totalWithdrawn = 0,
    totalPnl = 0;
  const unitIds = new Set<string>();
  for (const r of rows) {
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
    logCount: rows.length,
    ...(filter.productId ? { unitCount: unitIds.size } : {}),
  };
}

export const listExpenseCategories = async (d1: D1Database, userId: string) =>
  (
    await allRows(
      d1,
      "SELECT * FROM expense_categories WHERE user_id=? ORDER BY sort_order ASC,name ASC",
      userId,
    )
  ).map(mapRow);

export async function listRecurringExpenses(d1: D1Database, userId: string) {
  const rows = await allRows(
    d1,
    "SELECT r.*,c.name category_name,c.color_token FROM recurring_expenses r LEFT JOIN expense_categories c ON c.id=r.category_id AND c.user_id=r.user_id WHERE r.user_id=? ORDER BY r.name ASC,r.created_at DESC",
    userId,
  );
  return rows.map(({ category_name, color_token, ...rest }) => ({
    ...mapRow(rest),
    categoryName: (category_name ?? null) as string | null,
    colorToken: (color_token ?? null) as string | null,
  }));
}

export async function exportUserData(d1: D1Database, userId: string) {
  const [txs, trs, prods, units] = await d1.batch<Row>([
    prep(d1, "SELECT * FROM transactions WHERE user_id=? ORDER BY date DESC,id DESC", userId),
    prep(d1, "SELECT * FROM transfers WHERE user_id=? ORDER BY date DESC,id DESC", userId),
    prep(d1, "SELECT * FROM financial_products WHERE user_id=? ORDER BY created_at DESC", userId),
    prep(d1, "SELECT * FROM capital_units WHERE user_id=? ORDER BY created_at DESC", userId),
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
