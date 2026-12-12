import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  countArchivedProducts,
  countByYear,
  deleteByYear,
  deleteSettings,
  enrichUnitsWithAvailability,
  exportUserData,
  findById,
  findUsersByNormalizedEmail,
  getAccountSummary,
  getCategorySummary,
  getFlowSummary,
  getLatestInvestLogs,
  getMetadata,
  getMonthlyReport,
  getSettings,
  getUnitWithProduct,
  getYearlySummary,
  listByYear,
  listExpenseCategories,
  listLogsByUnit,
  listProducts,
  listRecurringExpenses,
  listUnits,
  searchContributionLogs,
  searchTransactions,
  searchTransfers,
  summarizeContributionLogs,
  upsertSettings,
} from "../src/queries";

let sqlite: Database.Database;
let d1: D1Database;

function createD1(db: Database.Database): D1Database {
  const prep = (sql: string, vals: unknown[] = []): D1PreparedStatement => {
    const exec = () => {
      const stmt = db.prepare(sql);
      const results = stmt.reader ? stmt.all(...vals) : [];
      const changes = stmt.reader ? 0 : stmt.run(...vals).changes;
      return { success: true, results, meta: { changes } };
    };
    return {
      bind: (...params: unknown[]) => prep(sql, params),
      all: async () => exec(),
      run: async () => exec(),
      first: async (col?: string) => {
        const row = db.prepare(sql).get(...vals) as Record<string, unknown> | undefined;
        return (col ? row?.[col] : row) ?? null;
      },
      raw: async () =>
        db
          .prepare(sql)
          .raw()
          .all(...vals),
      _exec: exec,
    } as unknown as D1PreparedStatement;
  };
  return {
    prepare: prep,
    batch: async (stmts: D1PreparedStatement[]) =>
      db.transaction(() => stmts.map((s) => (s as unknown as { _exec: () => unknown })._exec()))(),
  } as D1Database;
}

beforeEach(() => {
  sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const dir = new URL("../db/migrations/", import.meta.url);
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(new URL(name, dir), "utf8"));
  }
  sqlite.exec(
    "INSERT INTO users(id,email,name,provider_account_id) VALUES('u1','Owner@Test.com','Owner','g1'),('u2','other@test.com','Other','g2')",
  );
  d1 = createD1(sqlite);
});

afterEach(() => sqlite.close());

describe("worker/src/queries (D1 SQL)", () => {
  test("finds users case-insensitively and manages settings", async () => {
    const users = await findUsersByNormalizedEmail(d1, "  owner@test.com ");
    expect(users).toHaveLength(1);
    expect(users[0]?.id).toBe("u1");

    expect(await getSettings(d1, "u1")).toBeNull();
    const created = await upsertSettings(d1, "u1", { siteName: "Noheir", settings: '{"a":1}' });
    expect(created).toMatchObject({ siteName: "Noheir", settings: '{"a":1}' });
    const updated = await upsertSettings(d1, "u1", { siteName: "Noheir 2" });
    expect(updated).toMatchObject({ siteName: "Noheir 2", settings: '{"a":1}' });
    expect(await deleteSettings(d1, "u1")).toBe(true);
    expect(await deleteSettings(d1, "u1")).toBe(false);
  });

  test("aggregates metadata, yearly, category, account, flow, and monthly reports with user isolation", async () => {
    const insTx = sqlite.prepare(
      "INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,secondary_category,tertiary_category,amount_cents,type,account,currency,tags,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    insTx.run(
      "t1",
      "u1",
      "2026-03-01",
      2026,
      3,
      1,
      "工资",
      "主动",
      "月薪",
      500000,
      "income",
      "招行",
      "CNY",
      '["work"]',
      "三月工资",
    );
    insTx.run(
      "t2",
      "u1",
      "2026-03-10",
      2026,
      3,
      10,
      "餐饮",
      "日常",
      "午餐",
      4500,
      "expense",
      "招行",
      "CNY",
      '["food"]',
      "面条",
    );
    insTx.run(
      "t3",
      "u1",
      "2026-03-12",
      2026,
      3,
      12,
      "旅行",
      null,
      "机票",
      10000,
      "expense",
      "美卡",
      "USD",
      "[]",
      null,
    );
    insTx.run(
      "t4",
      "u2",
      "2026-03-01",
      2026,
      3,
      1,
      "工资",
      "主动",
      "月薪",
      999999,
      "income",
      "他行",
      "CNY",
      '["secret"]',
      null,
    );

    sqlite
      .prepare(
        "INSERT INTO transfers(id,user_id,date,year,month,day,primary_category,secondary_category,transaction_type,inflow_amount_cents,outflow_amount_cents,currency,account,tags,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "tr1",
        "u1",
        "2026-03-15",
        2026,
        3,
        15,
        "转账",
        "信用卡还款",
        "还款",
        10000,
        0,
        "CNY",
        "招行",
        '["xfer"]',
        "还卡",
      );

    const meta = await getMetadata(d1, "u1");
    expect(meta.years).toEqual([2026]);
    expect(meta.accounts).toEqual(["招行", "美卡"]);
    expect(meta.currencies).toEqual(["CNY", "USD"]);
    expect(meta.tags).toEqual(["food", "work", "xfer"]);
    expect(meta.transaction_count).toBe(3);
    expect(meta.transfer_count).toBe(1);

    const yearly = await getYearlySummary(d1, "u1", 2026, "CNY");
    expect(yearly.months).toHaveLength(12);
    expect(yearly.totals).toEqual({ income: 500000, expense: 4500, count: 2 });

    const cats = await getCategorySummary(d1, "u1", 2026, 3, "expense", "CNY");
    expect(cats.categories).toHaveLength(1);
    expect(cats.categories[0]?.total).toBe(4500);

    const accts = await getAccountSummary(d1, "u1", 2026, "CNY");
    expect(accts.accounts).toHaveLength(2);

    const flow = await getFlowSummary(d1, "u1", 2026, "CNY");
    expect(flow.account_to_category).toHaveLength(2);
    expect(flow.category_to_subcategory).toHaveLength(2);

    const monthly = await getMonthlyReport(d1, "u1", 2026, 3, "CNY");
    expect(monthly.net_amount).toBe(495500);
    expect(monthly.total_transfer_in).toBe(10000);
    expect(monthly.currencies).toEqual(["CNY", "USD"]);

    const txSearch = await searchTransactions(d1, "u1", {
      keyword: "面条",
      categories: ["餐饮"],
      secondary_categories: ["日常"],
      tertiary_categories: ["午餐"],
      type: "expense",
      accounts: ["招行"],
      tags: ["food"],
      start_date: "2026-03-01",
      end_date: "2026-03-31",
      min_amount_cents: 1000,
      max_amount_cents: 10000,
      year: 2026,
      month: 3,
      currency: "CNY",
    });
    expect(txSearch.total_returned).toBe(1);
    expect(txSearch.transactions[0]?.matched_field).toBe("note");

    const trSearch = await searchTransfers(d1, "u1", {
      keyword: "还卡",
      accounts: ["招行"],
      transaction_type: "还款",
      tags: ["xfer"],
      start_date: "2026-03-01",
      end_date: "2026-03-31",
      min_amount_cents: 5000,
      max_amount_cents: 20000,
      year: 2026,
      month: 3,
      currency: "CNY",
    });
    expect(trSearch.total_returned).toBe(1);
    expect(trSearch.transfers[0]?.matched_field).toBe("note");

    expect(await countByYear(d1, "transactions", "u1", 2026)).toBe(3);
    expect(await listByYear(d1, "transactions", "u1", 2026)).toHaveLength(3);
    expect(await findById(d1, "transactions", "u1", "t1")).toMatchObject({ id: "t1" });
    expect(await deleteByYear(d1, "transactions", "u1", 2026)).toBe(3);
    expect(await countByYear(d1, "transactions", "u1", 2026)).toBe(0);
  });

  test("queries products, units with availability, contribution logs, recurring rules, and export", async () => {
    sqlite
      .prepare(
        "INSERT INTO financial_products(id,user_id,name,channel,category,currency,lock_period_days,is_archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run("p1", "u1", "Prod1", "招行", "定期存款", "CNY", 30, 0, 100, 100);
    sqlite
      .prepare(
        "INSERT INTO financial_products(id,user_id,name,channel,category,currency,lock_period_days,is_archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run("p2", "u1", "ProdOld", "招行", "定期存款", "CNY", 0, 1, 90, 90);
    sqlite
      .prepare(
        "INSERT INTO capital_units(id,user_id,unit_code,amount_cents,currency,status,strategy,tactics,product_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run("un1", "u1", "U1", 100000, "CNY", "已成立", "短期理财", "定期存款", "p1", 100, 100);
    sqlite
      .prepare(
        "INSERT INTO contribution_logs(id,user_id,unit_id,product_id,operation_type,amount_cents,pnl_cents,operation_date,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run("l1", "u1", "un1", "p1", "invest", 100000, 500, "2026-01-01", "manual", 100, 100);
    sqlite
      .prepare(
        "INSERT INTO contribution_logs(id,user_id,unit_id,product_id,operation_type,amount_cents,pnl_cents,operation_date,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run("l2", "u1", "un1", "p1", "withdraw", -20000, 200, "2026-02-01", "manual", 200, 200);
    sqlite
      .prepare(
        "INSERT INTO expense_categories(id,user_id,name,color_token,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
      )
      .run("c1", "u1", "房租", "chart-1", 0, 100, 100);
    sqlite
      .prepare(
        "INSERT INTO recurring_expenses(id,user_id,name,category_id,amount_cents,currency,frequency,interval,start_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run("r1", "u1", "月租", "c1", 500000, "CNY", "monthly", 1, "2026-01-01", "active", 100, 100);

    expect(
      await listProducts(d1, "u1", { channel: "招行", category: "定期存款", currency: "CNY" }),
    ).toHaveLength(1);
    expect(await listProducts(d1, "u1", { includeArchived: true })).toHaveLength(2);
    expect(await countArchivedProducts(d1, "u1")).toBe(1);

    const units = await listUnits(
      d1,
      "u1",
      { status: "已成立", strategy: "短期理财", tactics: "定期存款", currency: "CNY" },
      true,
    );
    expect(units).toHaveLength(1);
    expect(await listUnits(d1, "u1", {}, false)).toHaveLength(1);
    expect(await getUnitWithProduct(d1, "u1", "un1")).toMatchObject({ id: "un1" });
    const latest = await getLatestInvestLogs(d1, "u1", ["un1"]);
    const enriched = enrichUnitsWithAvailability(units, latest);
    expect(enriched[0]?.availableDate).toBe("2026-01-31");

    expect(await listLogsByUnit(d1, "u1", "un1")).toHaveLength(2);
    const searchedLogs = await searchContributionLogs(d1, "u1", {
      unitId: "un1",
      productId: "p1",
      operationType: "invest",
      source: "manual",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
    });
    expect(searchedLogs.total).toBe(1);
    expect(await summarizeContributionLogs(d1, "u1", { unitId: "un1" })).toEqual({
      totalInvested: 100000,
      totalWithdrawn: 20000,
      netAmount: 80000,
      totalPnl: 700,
      logCount: 2,
    });
    expect(await summarizeContributionLogs(d1, "u1", { productId: "p1" })).toMatchObject({
      unitCount: 1,
      logCount: 2,
    });

    expect(await listExpenseCategories(d1, "u1")).toHaveLength(1);
    const rules = await listRecurringExpenses(d1, "u1");
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ categoryName: "房租", colorToken: "chart-1" });

    const exp = await exportUserData(d1, "u1");
    expect(exp.products).toHaveLength(2);
    expect(exp.units).toHaveLength(1);
  });
});
