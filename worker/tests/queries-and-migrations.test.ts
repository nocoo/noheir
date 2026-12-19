import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { toIso } from "../src/financial-service";
import {
  countByYear,
  deleteSettings,
  enrichUnitsWithAvailability,
  exportUserData,
  findUsersByNormalizedEmail,
  getAccountSummary,
  getCategorySummary,
  getDataHealthSummary,
  getFlowSummary,
  getLatestInvestLogs,
  getMetadata,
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
  summarizeContributionLogs,
  upsertSettings,
} from "../src/queries";
import { listMachineApiRoutes } from "../src/scoped-api";
import { createD1Harness, type D1Harness } from "./d1-harness";

let h: D1Harness;
beforeEach(() => {
  h = createD1Harness();
});
afterEach(() => h.close());

describe("worker/src/queries (D1 SQL)", () => {
  test("email lookup, settings CRUD, reports, search & user isolation", async () => {
    expect((await findUsersByNormalizedEmail(h.d1, "  OWNER@TEST "))[0]?.id).toBe("owner");
    expect(await getSettings(h.d1, "owner")).toBeNull();
    for (const [patch, want] of [
      [
        { siteName: "Noheir", settings: '{"a":1}' },
        { siteName: "Noheir", settings: '{"a":1}' },
      ],
      [{ siteName: "Noheir 2" }, { siteName: "Noheir 2" }],
      [{}, { siteName: "Noheir 2" }],
      [{ settings: '{"a":2}' }, { settings: '{"a":2}' }],
    ] as const)
      expect(await upsertSettings(h.d1, "owner", patch)).toMatchObject(want);
    expect([await deleteSettings(h.d1, "owner"), await deleteSettings(h.d1, "owner")]).toEqual([
      true,
      false,
    ]);

    h.sqlite.exec(`
      INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,secondary_category,tertiary_category,amount_cents,type,account,currency,tags,note) VALUES
        ('t1','owner','2026-03-01',2026,3,1,'工资','主动','月薪',500000,'income','招行','CNY','["work"]','三月工资'),
        ('t2','owner','2026-03-10',2026,3,10,'餐饮','日常','午餐',4500,'expense','招行','CNY','["food"]','面条'),
        ('t3','owner','2026-03-12',2026,3,12,'旅行',NULL,'机票',10000,'expense','招行','USD','[]','flight'),
        ('t4','other','2026-03-05',2026,3,5,'餐饮','日常','晚餐',9999,'expense','工行','CNY','[]','other');
      INSERT INTO transfers(id,user_id,date,year,month,day,primary_category,secondary_category,transaction_type,inflow_amount_cents,outflow_amount_cents,currency,account,tags,note) VALUES
        ('tr1','owner','2026-03-15',2026,3,15,'转账','内部','转出',0,20000,'CNY','招行','["save"]','储蓄');
    `);

    const meta = await getMetadata(h.d1, "owner");
    expect(meta).toMatchObject({ transaction_count: 3, transfer_count: 1, years: [2026] });
    expect(meta.currencies.sort()).toEqual(["CNY", "USD"]);
    expect((await getYearlySummary(h.d1, "owner", 2026, "CNY")).totals).toMatchObject({
      income: 500000,
      expense: 4500,
    });
    expect(
      (await getCategorySummary(h.d1, "owner", 2026, 3, "expense", "CNY")).categories,
    ).toHaveLength(1);
    expect(await getCategorySummary(h.d1, "owner", 2026)).toBeDefined();
    expect((await getAccountSummary(h.d1, "owner", 2026, "CNY")).accounts[0]?.total).toBe(500000);
    expect(
      (await getFlowSummary(h.d1, "owner", 2026, "CNY")).account_to_category.length,
    ).toBeGreaterThan(0);

    expect(
      (
        await searchTransactions(h.d1, "owner", {
          year: 2026,
          month: 3,
          start_date: "2026-03-01",
          end_date: "2026-03-31",
          type: "expense",
          currency: "CNY",
          accounts: ["招行"],
          categories: ["餐饮"],
          secondary_categories: ["日常"],
          tertiary_categories: ["午餐"],
          tags: ["food"],
          keyword: "面",
          min_amount_cents: 1000,
          max_amount_cents: 5000,
          limit: 10,
          offset: 0,
        })
      ).total_returned,
    ).toBe(1);
    expect((await searchTransactions(h.d1, "owner", {})).total_returned).toBe(3);
    for (const [keyword, field] of [
      ["面条", "note"],
      ["餐饮", "category"],
      ["日常", "secondary_category"],
      ["午餐", "tertiary_category"],
      ["招行", "account"],
    ] as const)
      expect(
        (await searchTransactions(h.d1, "owner", { keyword })).transactions[0]?.matched_field,
      ).toBe(field);
    expect([
      await countByYear(h.d1, "transactions", "owner", 2026),
      (await listByYear(h.d1, "transactions", "owner", 2026)).length,
    ]).toEqual([3, 3]);
    const exported = await exportUserData(h.d1, "owner");
    expect([exported.transactions.length, exported.transfers.length]).toEqual([3, 1]);
  });

  test("products, units, availability, contribution logs & recurring lists", async () => {
    h.sqlite.exec(`
      INSERT INTO financial_products(id,user_id,name,channel,category,currency,lock_period_days,is_archived)
        VALUES('p1','owner','理财A','招商银行','理财产品','CNY',30,0),('p2','owner','归档B','招商银行','理财产品','CNY',0,1);
      INSERT INTO capital_units(id,user_id,unit_code,amount_cents,currency,status,strategy,tactics,product_id)
        VALUES('cu1','owner','U-1',100000,'CNY','已成立','短期理财','理财产品','p1');
      INSERT INTO contribution_logs(id,user_id,unit_id,product_id,product_name,operation_type,amount_cents,pnl_cents,operation_date,source,deleted_at,created_at,updated_at) VALUES
        ('l1','owner','cu1','p1','理财A','invest',100000,null,'2026-03-01','manual',null,1700000000,1700000000),
        ('l2','owner','cu1','p1','理财A','withdraw',-20000,500,'2026-03-20','manual',null,1700000001,1700000001),
        ('l3','owner','cu1','p1','理财A','adjust',1000,null,'2026-03-21','auto',1700000000,1700000002,1700000002);
      INSERT INTO expense_categories(id,user_id,name,color_token,sort_order) VALUES('ec1','owner','住房','chart-1',0);
      INSERT INTO recurring_expenses(id,user_id,name,category_id,amount_cents,currency,frequency,interval,day_of_month,start_date,status)
        VALUES('re1','owner','房租','ec1',500000,'CNY','monthly',1,1,'2026-01-01','active');
    `);
    expect(
      await listProducts(h.d1, "owner", {
        channel: "招商银行",
        category: "理财产品",
        currency: "CNY",
      }),
    ).toHaveLength(1);
    expect(await listProducts(h.d1, "owner", { includeArchived: true })).toHaveLength(2);
    expect(await listUnits(h.d1, "owner", {}, false)).toHaveLength(1);
    const units = await listUnits(
      h.d1,
      "owner",
      { status: "已成立", strategy: "短期理财", tactics: "理财产品", currency: "CNY" },
      true,
    );
    expect(
      enrichUnitsWithAvailability(units, await getLatestInvestLogs(h.d1, "owner", ["cu1"]))[0]
        ?.latestInvestDate,
    ).toBe("2026-03-01");
    expect(
      enrichUnitsWithAvailability([{ id: "bare", product: null }], new Map())[0]?.availableDate,
    ).toBeNull();
    expect([
      Boolean(await getUnitWithProduct(h.d1, "owner", "cu1")),
      await getUnitWithProduct(h.d1, "owner", "missing"),
    ]).toEqual([true, null]);
    expect(await listLogsByUnit(h.d1, "owner", "cu1")).toHaveLength(2);
    expect(
      (
        await searchContributionLogs(h.d1, "owner", {
          unitId: "cu1",
          productId: "p1",
          operationType: "invest",
          source: "manual",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
          includeDeleted: true,
          limit: 10,
          offset: 0,
        })
      ).logs,
    ).toHaveLength(1);
    expect(await summarizeContributionLogs(h.d1, "owner", { unitId: "cu1" })).toMatchObject({
      totalInvested: 100000,
      totalWithdrawn: 20000,
      netAmount: 80000,
      logCount: 2,
    });
    expect(await summarizeContributionLogs(h.d1, "owner", { productId: "p1" })).toMatchObject({
      logCount: 2,
      unitCount: 1,
    });
    expect([
      (await listExpenseCategories(h.d1, "owner")).length,
      (await listRecurringExpenses(h.d1, "owner")).length,
    ]).toEqual([1, 1]);
  });

  test("searchContributionLogs returns full total, active CNY summary and monthly rollups across pages", async () => {
    h.sqlite.exec(`
      INSERT INTO financial_products(id,user_id,name,channel,category,currency,lock_period_days,is_archived)
        VALUES('p-cny','owner','稳健A','招商银行','理财产品','CNY',30,0),('p-usd','owner','美元B','汇丰','理财产品','USD',0,0);
      INSERT INTO capital_units(id,user_id,unit_code,amount_cents,currency,status,strategy,tactics,product_id)
        VALUES('u-cny','owner','C-1',100000,'CNY','已成立','短期理财','理财产品','p-cny'),
              ('u-usd','owner','U-1',50000,'USD','已成立','美元资产','美元理财','p-usd');
      INSERT INTO contribution_logs(id,user_id,unit_id,product_id,product_name,operation_type,amount_cents,pnl_cents,operation_date,source,deleted_at,created_at,updated_at) VALUES
        ('cl1','owner','u-cny','p-cny','稳健A','invest',100000,null,'2026-01-10','manual',null,1700000000,1700000000),
        ('cl2','owner','u-cny','p-cny','稳健A','invest',50000,null,'2026-02-15','manual',null,1700000001,1700000001),
        ('cl3','owner','u-cny','p-cny','稳健A','withdraw',-30000,1200,'2026-02-20','manual',null,1700000002,1700000002),
        ('cl4','owner','u-usd','p-usd','美元B','invest',50000,null,'2026-02-22','manual',null,1700000003,1700000003),
        ('cl5','owner','u-cny','p-cny','稳健A','adjust',99999,5000,'2026-02-25','auto',1700000010,1700000004,1700000004);
    `);

    const page2 = await searchContributionLogs(h.d1, "owner", { limit: 1, offset: 1 });
    expect(page2.logs).toHaveLength(1);
    expect(page2.total).toBe(4);
    expect(page2.summary).toEqual({
      totalInvestedCents: 150000,
      totalWithdrawnCents: 30000,
      netAmountCents: 120000,
      totalPnlCents: 1200,
      cnyLogCount: 3,
    });
    expect(page2.monthly).toEqual([
      {
        month: "2026-01",
        investedCents: 100000,
        withdrawnCents: 0,
        netCents: 100000,
        pnlCents: 0,
        count: 1,
      },
      {
        month: "2026-02",
        investedCents: 50000,
        withdrawnCents: 30000,
        netCents: 20000,
        pnlCents: 1200,
        count: 2,
      },
    ]);

    const withDeleted = await searchContributionLogs(h.d1, "owner", {
      includeDeleted: true,
      limit: 2,
      offset: 0,
    });
    expect(withDeleted.logs).toHaveLength(2);
    expect(withDeleted.total).toBe(5);
    expect(withDeleted.summary.totalInvestedCents).toBe(150000);
    expect(withDeleted.summary.cnyLogCount).toBe(3);

    const empty = await searchContributionLogs(h.d1, "owner", { unitId: "missing" });
    expect(empty.total).toBe(0);
    expect(empty.summary).toEqual({
      totalInvestedCents: 0,
      totalWithdrawnCents: 0,
      netAmountCents: 0,
      totalPnlCents: 0,
      cnyLogCount: 0,
    });
    expect(empty.monthly).toEqual([]);
  });

  test("getDataHealthSummary aggregates yearly totals, completeness, anomalies and unmapped categories", async () => {
    const emptyHealth = await getDataHealthSummary(h.d1, "owner", "2026-06-01");
    expect(emptyHealth.yearly).toEqual([]);
    expect(emptyHealth.health.totalRecords).toBe(0);
    expect(emptyHealth.health.dateCompleteness).toBe(100);

    h.sqlite.exec(`
      INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,secondary_category,tertiary_category,amount_cents,type,account,currency,tags) VALUES
        ('dh1','owner','2026-03-01',2026,3,1,'收入','工资','月薪',500000,'income','招行','CNY','[]'),
        ('dh2','owner','2026-03-10',2026,3,10,'餐饮',NULL,'神秘小吃',3500,'expense','招行','CNY','[]'),
        ('dh3','owner','2026-09-01',2026,9,1,'餐饮','其他','待映射消费',0,'expense','','CNY','[]'),
        ('dh4','owner','2025-05-05',2025,5,5,'投资','海外','美股股息',20000,'income','盈透','USD','[]');
      INSERT INTO transfers(id,user_id,date,year,month,day,primary_category,secondary_category,transaction_type,inflow_amount_cents,outflow_amount_cents,currency,account,tags) VALUES
        ('tr1','owner','2026-03-02',2026,3,2,'转账','内部','转入',10000,0,'CNY','支付宝','[]'),
        ('tr2','owner','2024-01-01',2024,1,1,'转账','内部','转入',5000,0,'CNY','招行','[]');
    `);

    const summary = await getDataHealthSummary(h.d1, "owner", "2026-06-01");
    expect(summary.yearly.map((y) => y.year)).toEqual([2026, 2025, 2024]);
    expect(summary.yearly[0]).toMatchObject({
      year: 2026,
      transactionCount: 3,
      transferCount: 1,
      incomeCnyCents: 500000,
      expenseCnyCents: 3500,
      netCnyCents: 496500,
      monthsCovered: [3, 9],
      dateRange: { start: "2026-03-01", end: "2026-09-01" },
    });
    // Non-CNY income in 2025 is excluded from CNY sum
    expect(summary.yearly[1]).toMatchObject({
      year: 2025,
      transactionCount: 1,
      incomeCnyCents: 0,
      expenseCnyCents: 0,
    });
    // Transfer-only year 2024 is still present with null dateRange
    expect(summary.yearly[2]).toMatchObject({
      year: 2024,
      transactionCount: 0,
      transferCount: 1,
      dateRange: null,
    });
    expect(summary.totals).toEqual({
      transactionCount: 4,
      transferCount: 2,
      incomeCnyCents: 500000,
      expenseCnyCents: 3500,
      netCnyCents: 496500,
    });
    expect(summary.health).toMatchObject({
      totalRecords: 4,
      missingDates: 0,
      futureDates: 1,
      zeroAmounts: 1,
      negativeAmounts: 0,
      missingSecondaryMappings: 2,
      unmappedTertiaryCategories: ["待映射消费", "神秘小吃"],
      accountCompleteness: 75,
      amountCompleteness: 75,
    });
  });
});

describe("migrations & docs/api.md contract", () => {
  test("0013 normalizes legacy timestamps idempotently without bumping versions or audit", () => {
    const db = new Database(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const dir = new URL("../db/migrations/", import.meta.url);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".sql") && n <= "0012_api_rate_limits.sql")
      .sort())
      db.exec(readFileSync(new URL(name, dir), "utf8"));
    const iso = "2026-04-07T08:00:00.000Z";
    const sec = 1775548800;
    const ms = 1784956591451;
    db.exec(`
      INSERT INTO users(id,email,provider_account_id) VALUES('owner','owner@test','google-owner');
      INSERT INTO financial_products(id,user_id,name,currency,version,is_archived,created_at,updated_at) VALUES ('legacy-prod','owner','Legacy','CNY',3,0,'${iso}','${iso}'),('int-prod','owner','Int','CNY',5,0,${sec},${sec + 10});
      INSERT INTO capital_units(id,user_id,unit_code,amount_cents,currency,status,version,product_id,created_at,updated_at) VALUES ('legacy-unit','owner','L1',100,'CNY','已成立',2,'legacy-prod','${iso}','${iso}'),('int-unit','owner','I1',200,'CNY','已成立',4,'int-prod',${sec},${sec});
      INSERT INTO contribution_logs(id,user_id,unit_id,product_id,operation_type,amount_cents,operation_date,source,version,created_at,updated_at,deleted_at) VALUES ('legacy-log','owner','legacy-unit','legacy-prod','invest',100,'2026-04-07','mcp',1,'${iso}','${iso}',NULL),('ms-log','owner','int-unit','int-prod','invest',100,'2026-04-07','auto',1,'${ms}','${ms}',NULL),('garbage-log','owner','int-unit','int-prod','invest',100,'2026-04-07','mcp',1,'not-a-date','not-a-date','also-bad');
    `);
    const q = (sql: string) => db.prepare(sql).get();
    const auditBefore = (q("SELECT count(*) n FROM api_audit") as { n: number }).n;
    const sql0013 = readFileSync(new URL("0013_normalize_legacy_timestamps.sql", dir), "utf8");
    db.exec(sql0013);
    expect(
      q("SELECT created_at,updated_at,version FROM financial_products WHERE id='legacy-prod'"),
    ).toEqual({
      created_at: sec,
      updated_at: sec,
      version: 3,
    });
    expect(toIso(sec)).toBe(iso);
    expect(q("SELECT created_at,version FROM capital_units WHERE id='legacy-unit'")).toEqual({
      created_at: sec,
      version: 2,
    });
    expect(
      q("SELECT created_at,typeof(created_at) t FROM contribution_logs WHERE id='legacy-log'"),
    ).toEqual({
      created_at: sec,
      t: "integer",
    });
    expect(q("SELECT created_at FROM contribution_logs WHERE id='ms-log'")).toEqual({
      created_at: ms,
    });
    expect(
      q(
        "SELECT created_at,deleted_at,typeof(created_at) t FROM contribution_logs WHERE id='garbage-log'",
      ),
    ).toEqual({
      created_at: "not-a-date",
      deleted_at: "also-bad",
      t: "text",
    });
    expect((q("SELECT count(*) n FROM api_audit") as { n: number }).n).toBe(auditBefore);
    db.exec(sql0013);
    expect(q("SELECT created_at FROM financial_products WHERE id='legacy-prod'")).toEqual({
      created_at: sec,
    });
    db.close();
  });

  test("docs/api.md documents every registered /api/v1 route", () => {
    const markdown = readFileSync(
      fileURLToPath(new URL("../../docs/api.md", import.meta.url)),
      "utf8",
    );
    const documented = [
      ...new Set(
        [...markdown.matchAll(/<!--\s*route:\s*([A-Z]+)\s+(\/api\/v1\/[^\s]+)\s*-->/g)].map(
          (m) => `${m[1]} ${m[2]}`,
        ),
      ),
    ].sort();
    expect(documented).toEqual(listMachineApiRoutes());
  });
});
