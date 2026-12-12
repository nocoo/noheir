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
import { createD1Harness, type D1Harness } from "./d1-harness";

let h: D1Harness;

beforeEach(() => {
  h = createD1Harness();
});
afterEach(() => h.close());

describe("worker/src/queries (D1 SQL)", () => {
  test("email lookup and settings CRUD", async () => {
    expect((await findUsersByNormalizedEmail(h.d1, "  OWNER@TEST "))[0]?.id).toBe("owner");
    expect(await getSettings(h.d1, "owner")).toBeNull();
    expect(
      await upsertSettings(h.d1, "owner", { siteName: "Noheir", settings: '{"a":1}' }),
    ).toMatchObject({
      siteName: "Noheir",
      settings: '{"a":1}',
    });
    expect(await upsertSettings(h.d1, "owner", { siteName: "Noheir 2" })).toMatchObject({
      siteName: "Noheir 2",
      settings: '{"a":1}',
    });
    expect(await deleteSettings(h.d1, "owner")).toBe(true);
    expect(await deleteSettings(h.d1, "owner")).toBe(false);
  });

  test("metadata, reports, search filters, year ops & export with user isolation", async () => {
    const insTx = h.sqlite.prepare(
      "INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,secondary_category,tertiary_category,amount_cents,type,account,currency,tags,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    insTx.run(
      "t1",
      "owner",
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
      "owner",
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
      "owner",
      "2026-03-12",
      2026,
      3,
      12,
      "旅行",
      null,
      "机票",
      10000,
      "expense",
      "招行",
      "USD",
      "[]",
      "flight",
    );
    insTx.run(
      "t4",
      "other",
      "2026-03-05",
      2026,
      3,
      5,
      "餐饮",
      "日常",
      "晚餐",
      9999,
      "expense",
      "工行",
      "CNY",
      "[]",
      "other",
    );

    const insTr = h.sqlite.prepare(
      "INSERT INTO transfers(id,user_id,date,year,month,day,primary_category,secondary_category,transaction_type,inflow_amount_cents,outflow_amount_cents,currency,account,tags,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    insTr.run(
      "tr1",
      "owner",
      "2026-03-15",
      2026,
      3,
      15,
      "转账",
      "内部",
      "转出",
      0,
      20000,
      "CNY",
      "招行",
      '["save"]',
      "储蓄",
    );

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
    expect((await getAccountSummary(h.d1, "owner", 2026, "CNY")).accounts[0]?.total).toBe(500000);
    expect(
      (await getFlowSummary(h.d1, "owner", 2026, "CNY")).account_to_category.length,
    ).toBeGreaterThan(0);
    expect((await getMonthlyReport(h.d1, "owner", 2026, 3, "CNY")).total_income).toBe(500000);

    // Search filter branches including tags & unfiltered paths
    expect(
      (
        await searchTransactions(h.d1, "owner", {
          year: 2026,
          month: 3,
          startDate: "2026-03-01",
          endDate: "2026-03-31",
          type: "expense",
          currency: "CNY",
          account: "招行",
          categories: ["餐饮"],
          tags: ["food"],
          keyword: "面",
          minAmountCents: 1000,
          maxAmountCents: 5000,
          limit: 10,
          offset: 0,
        })
      ).total_returned,
    ).toBe(1);
    expect((await searchTransactions(h.d1, "owner", {})).total_returned).toBe(3);
    expect((await searchTransactions(h.d1, "owner", { keyword: "招行" })).total_returned).toBe(3);
    expect(
      (
        await searchTransfers(h.d1, "owner", {
          year: 2026,
          month: 3,
          startDate: "2026-03-01",
          endDate: "2026-03-31",
          currency: "CNY",
          account: "招行",
          transactionType: "转出",
          tags: ["save"],
          keyword: "储蓄",
          minAmountCents: 1000,
          maxAmountCents: 50000,
          limit: 10,
          offset: 0,
        })
      ).total_returned,
    ).toBe(1);
    expect((await searchTransfers(h.d1, "owner", {})).total_returned).toBe(1);
    expect(await getMonthlyReport(h.d1, "owner", 2026, 3, "")).toMatchObject({
      total_income: 500000,
    });
    expect(await getCategorySummary(h.d1, "owner", 2026)).toBeDefined();

    expect(await countByYear(h.d1, "transactions", "owner", 2026)).toBe(3);
    expect(await listByYear(h.d1, "transactions", "owner", 2026)).toHaveLength(3);
    expect(await findById(h.d1, "transactions", "owner", "t1")).not.toBeNull();
    expect(await findById(h.d1, "transactions", "other", "t1")).toBeNull();

    const exported = await exportUserData(h.d1, "owner");
    expect(exported.transactions).toHaveLength(3);
    expect(exported.transfers).toHaveLength(1);
    expect(await deleteByYear(h.d1, "transactions", "owner", 2026)).toBe(3);
    expect(await deleteByYear(h.d1, "transfers", "owner", 2026)).toBe(1);
  });

  test("products, units, availability enrichment, contribution logs & recurring lists", async () => {
    h.sqlite.exec(`
      INSERT INTO financial_products(id,user_id,name,channel,category,currency,lock_period_days,is_archived)
      VALUES('p1','owner','理财A','招商银行','理财产品','CNY',30,0),('p2','owner','归档B','招商银行','理财产品','CNY',0,1);
      INSERT INTO capital_units(id,user_id,unit_code,amount_cents,currency,status,strategy,tactics,product_id)
      VALUES('cu1','owner','U-1',100000,'CNY','已成立','短期理财','理财产品','p1');
      INSERT INTO contribution_logs(id,user_id,unit_id,product_id,product_name,operation_type,amount_cents,pnl_cents,operation_date,source,deleted_at,created_at,updated_at)
      VALUES('l1','owner','cu1','p1','理财A','invest',100000,null,'2026-03-01','manual',null,1700000000,1700000000),
            ('l2','owner','cu1','p1','理财A','withdraw',-20000,500,'2026-03-20','manual',null,1700000001,1700000001),
            ('l3','owner','cu1','p1','理财A','adjust',1000,null,'2026-03-21','auto',1700000000,1700000002,1700000002);
      INSERT INTO expense_categories(id,user_id,name,color_token,sort_order) VALUES('ec1','owner','住房','chart-1',0);
      INSERT INTO recurring_expenses(id,user_id,name,category_id,amount_cents,currency,frequency,interval,day_of_month,start_date,status)
      VALUES('re1','owner','房租','ec1',500000,'CNY','monthly',1,1,'2026-01-01','active');
    `);

    expect(await countArchivedProducts(h.d1, "owner")).toBe(1);
    expect(
      await listProducts(h.d1, "owner", {
        channel: "招商银行",
        category: "理财产品",
        currency: "CNY",
      }),
    ).toHaveLength(1);
    expect(await listProducts(h.d1, "owner", { includeArchived: true })).toHaveLength(2);

    const units = await listUnits(
      h.d1,
      "owner",
      { status: "已成立", strategy: "短期理财", tactics: "理财产品", currency: "CNY" },
      true,
    );
    expect(units).toHaveLength(1);
    const latest = await getLatestInvestLogs(h.d1, "owner", ["cu1"]);
    const [enriched] = enrichUnitsWithAvailability(units, latest);
    expect(enriched?.latestInvestDate).toBe("2026-03-01");
    expect(await getUnitWithProduct(h.d1, "owner", "cu1")).not.toBeNull();
    expect(await getUnitWithProduct(h.d1, "owner", "missing")).toBeNull();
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
    });
    expect(await listExpenseCategories(h.d1, "owner")).toHaveLength(1);
    expect(await listRecurringExpenses(h.d1, "owner")).toHaveLength(1);
  });
});
