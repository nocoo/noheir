import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_IMPORT_BODY_BYTES } from "../lib/year-import";
import type { Env } from "../src/env";
import { createD1Harness, type D1Harness } from "./d1-harness";

const { mockVerify } = vi.hoisted(() => ({ mockVerify: vi.fn() }));

vi.mock("../lib/access-jwt", () => ({
  accessIssuer: (team: string) =>
    team.includes(".") ? `https://${team}` : `https://${team}.cloudflareaccess.com`,
  verifyAccessJwt: mockVerify,
}));

import app from "../src/index";

let harness: D1Harness;
let env: Env;

function req(
  path: string,
  method = "GET",
  body?: unknown,
  opts: {
    headers?: Record<string, string>;
    omitJwt?: boolean;
    envOverride?: Partial<Env>;
    rawBody?: string;
  } = {},
) {
  const headers: Record<string, string> = {
    Origin: "https://noheir.test",
    ...(body === undefined && opts.rawBody === undefined
      ? {}
      : { "Content-Type": "application/json" }),
    ...(opts.omitJwt ? {} : { "Cf-Access-Jwt-Assertion": "valid-jwt" }),
    ...opts.headers,
  };
  return app.request(
    `https://noheir.test${path}`,
    {
      method,
      headers,
      ...(opts.rawBody !== undefined
        ? { body: opts.rawBody }
        : body === undefined
          ? {}
          : { body: JSON.stringify(body) }),
    },
    { ...env, ...opts.envOverride },
  );
}

beforeEach(() => {
  harness = createD1Harness();
  mockVerify.mockReset();
  mockVerify.mockResolvedValue({ email: "owner@test", sub: "sub-owner" });
  env = {
    DB: harness.d1,
    SITE_URL: "https://noheir.test",
    CF_ACCESS_TEAM_DOMAIN: "noheir",
    CF_ACCESS_AUD: "aud-test",
    ENVIRONMENT: "test",
    BUILD_SHA: "abc1234",
    ASSETS: {
      fetch: async () => new Response("<html>spa</html>", { status: 200 }),
    } as unknown as Fetcher,
  };
});

afterEach(() => harness.close());

describe("worker/src/index core middleware, health, auth & fallback", () => {
  test("/api/live returns 200 healthy and 503 when D1 throws", async () => {
    const ok = await req("/api/live", "GET", undefined, { omitJwt: true });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    expect((await ok.json()).database.connected).toBe(true);

    const brokenDb = {
      prepare: () => ({
        first: async () => {
          throw new Error("db down");
        },
      }),
    } as unknown as D1Database;
    const fail = await req("/api/live", "GET", undefined, {
      omitJwt: true,
      envOverride: { DB: brokenDb },
    });
    expect(fail.status).toBe(503);
    expect((await fail.json()).database.connected).toBe(false);
  });

  test("api-catalog, CORS, OPTIONS, auth failures, /api/auth/me, assets & error handling", async () => {
    const cat = await req("/.well-known/api-catalog", "GET", undefined, { omitJwt: true });
    expect(cat.status).toBe(200);
    expect((await cat.json()).api).toBe("/api/v1");

    const opt = await req("/api/auth/me", "OPTIONS", undefined, {
      omitJwt: true,
      headers: { Origin: "https://noheir.test" },
    });
    expect(opt.status).toBe(204);
    expect(opt.headers.get("access-control-allow-origin")).toBe("https://noheir.test");

    const badOrigin = await req("/api/live", "GET", undefined, {
      omitJwt: true,
      headers: { Origin: "https://evil.test" },
    });
    expect(badOrigin.headers.get("access-control-allow-origin")).toBeNull();

    expect(
      (await req("/api/auth/me", "GET", undefined, { headers: { Authorization: "Bearer x" } }))
        .status,
    ).toBe(401);
    expect((await req("/api/auth/me", "GET", undefined, { omitJwt: true })).status).toBe(401);
    expect(
      (
        await req("/api/auth/me", "GET", undefined, {
          envOverride: { CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" },
        })
      ).status,
    ).toBe(503);

    mockVerify.mockResolvedValueOnce({ email: "stranger@test", sub: "s" });
    expect((await req("/api/auth/me")).status).toBe(403);

    const me = await req("/api/auth/me");
    expect(me.status).toBe(200);
    expect((await me.json()).user.id).toBe("owner");

    expect((await req("/dashboard")).status).toBe(200);
    expect(
      (await req("/dashboard", "GET", undefined, { envOverride: { ASSETS: undefined } })).status,
    ).toBe(503);
    expect((await req("/api/does-not-exist")).status).toBe(404);
    expect((await req("/api/does-not-exist", "POST", {})).status).toBe(404);
    expect((await req("/api/settings", "PUT", undefined, { rawBody: "{bad" })).status).toBe(400);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const brokenDb = {
      prepare: (sql: string) => {
        if (sql.includes("FROM settings")) throw new Error("boom");
        return harness.d1.prepare(sql);
      },
    } as unknown as D1Database;
    expect(
      (await req("/api/settings", "GET", undefined, { envOverride: { DB: brokenDb } })).status,
    ).toBe(500);
    errSpy.mockRestore();

    const tooBig = { headers: { "Content-Length": String(MAX_IMPORT_BODY_BYTES + 10) } };
    expect((await req("/api/transactions/bulk", "POST", {}, tooBig)).status).toBe(413);
    expect((await req("/api/v1/transactions", "POST", {}, tooBig)).status).toBe(413);
  });
});

describe("worker/src/index transactions, transfers, import, reports, settings & backup", () => {
  const txRow = {
    date: "2026-03-10",
    year: 2026,
    month: 3,
    day: 10,
    primaryCategory: "Food",
    secondaryCategory: "Dining",
    tertiaryCategory: "Lunch",
    amountCents: 4500,
    type: "expense",
    account: "Bank",
    currency: "CNY",
    tags: '["meal"]',
    note: "n",
  };
  const trRow = {
    date: "2026-03-11",
    year: 2026,
    month: 3,
    day: 11,
    primaryCategory: "Transfer",
    secondaryCategory: "Transfer",
    transactionType: "转出",
    inflowAmountCents: 0,
    outflowAmountCents: 10000,
    currency: "CNY",
    account: "Bank",
    tags: "[]",
    note: "t",
  };

  test("transactions & transfers CRUD, import, bulk, years, search & reports", async () => {
    const createdTx = await (await req("/api/transactions", "POST", txRow)).json();
    const txId = createdTx.transaction.id as string;
    expect((await req(`/api/transactions/${txId}`)).status).toBe(200);
    expect((await req("/api/transactions/missing")).status).toBe(404);
    expect(
      (
        await req(
          `/api/transactions/${txId}`,
          "PUT",
          { ...txRow, note: "updated" },
          { headers: { "If-Match": '"1"' } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await req(`/api/transactions/${txId}`, "DELETE", undefined, {
          headers: { "If-Match": '"2"' },
        })
      ).status,
    ).toBe(200);

    // Transfers CRUD + error paths
    const createdTr = await (await req("/api/transfers", "POST", trRow)).json();
    const trId = createdTr.transfer.id as string;
    expect((await req(`/api/transfers/${trId}`)).status).toBe(200);
    expect(
      (
        await req(
          `/api/transfers/${trId}`,
          "PUT",
          { note: "u" },
          { headers: { "If-Match": '"1"' } },
        )
      ).status,
    ).toBe(200);
    expect(
      (await req(`/api/transfers/${trId}`, "DELETE", undefined, { headers: { "If-Match": '"2"' } }))
        .status,
    ).toBe(200);
    expect(
      (await req("/api/transfers/missing", "DELETE", undefined, { headers: { "If-Match": '"1"' } }))
        .status,
    ).toBe(404);
    expect((await req("/api/transfers", "POST", { ...trRow, tags: "{bad" })).status).toBe(400);

    // Invalid tags string triggers 400
    expect((await req("/api/transactions", "POST", { ...txRow, tags: "{bad" })).status).toBe(400);
    expect((await req("/api/transactions", "POST", { date: "bad" })).status).toBe(400);

    // Year import + bulk + search + years
    expect((await req("/api/transactions/import", "POST", { year: "bad" })).status).toBe(400);
    expect(
      (await req("/api/transactions/import", "POST", { year: 2025, rows: [txRow] })).status,
    ).toBe(400);
    expect(
      (
        await req("/api/transactions/import", "POST", {
          year: 2026,
          rows: [
            txRow,
            { ...txRow, type: "income", primaryCategory: "Salary", amountCents: 100000 },
          ],
        })
      ).status,
    ).toBe(200);
    expect((await req("/api/transfers/import", "POST", { year: 2026, rows: [trRow] })).status).toBe(
      200,
    );
    expect((await req("/api/transactions/bulk", "POST", { rows: "bad" })).status).toBe(400);
    expect((await req("/api/transactions/bulk", "POST", { rows: [txRow] })).status).toBe(201);
    expect((await req("/api/transfers/bulk", "POST", { rows: [trRow] })).status).toBe(201);

    expect((await (await req("/api/transactions/years/2026/count")).json()).count).toBe(3);
    expect((await (await req("/api/transactions/years/2026")).json()).total_returned).toBe(3);
    expect(
      (await (await req("/api/transactions/search", "POST", { year: 2026 })).json()).total_returned,
    ).toBe(3);
    expect(
      (await (await req("/api/transfers/search", "POST", { year: 2026 })).json()).total_returned,
    ).toBe(2);

    // Reports & metadata
    expect((await req("/api/reports/metadata")).status).toBe(200);
    expect((await req("/api/reports/yearly-summary")).status).toBe(400);
    expect((await req("/api/reports/yearly-summary?year=2026&currency=EUR")).status).toBe(400);
    expect((await req("/api/reports/monthly-summary?year=2026")).status).toBe(400);
    for (const p of [
      "/api/reports/yearly-summary?year=2026",
      "/api/reports/category-summary?year=2026&month=3&type=expense",
      "/api/reports/account-summary?year=2026",
      "/api/reports/flow-summary?year=2026",
      "/api/reports/monthly-summary?year=2026&month=3",
    ]) {
      expect((await req(p)).status).toBe(200);
    }

    // Export + backup restore
    const exported = await (await req("/api/data/export")).json();
    expect(exported.transactions.length).toBe(3);
    expect(
      (await req("/api/data/import", "POST", { transactions: "bad", transfers: [] })).status,
    ).toBe(400);
    expect(
      (await req("/api/data/import", "POST", { transactions: [txRow], transfers: [trRow] })).status,
    ).toBe(201);
    expect((await (await req("/api/transactions/years/2026", "DELETE")).json()).deleted).toBe(1);
    expect((await (await req("/api/transfers/years/2026", "DELETE")).json()).deleted).toBe(1);
  });

  test("settings GET, PUT, DELETE", async () => {
    expect((await req("/api/settings")).status).toBe(200);
    expect((await req("/api/settings", "DELETE")).status).toBe(404);
    expect((await req("/api/settings", "PUT", { siteName: 123 })).status).toBe(400);
    expect(
      (await req("/api/settings", "PUT", { siteName: "My Vault", settings: '{"a":1}' })).status,
    ).toBe(200);
    expect((await req("/api/settings", "DELETE")).status).toBe(200);
  });
});

describe("worker/src/index products, units, logs, categories & recurring expenses", () => {
  test("products, units, commit, contribution logs & recurring expenses full lifecycle", async () => {
    const p1 = (
      await (
        await req("/api/products", "POST", {
          name: "Prod A",
          channel: "招商银行",
          category: "理财产品",
          currency: "CNY",
          lockPeriodDays: 30,
        })
      ).json()
    ).product;
    expect((await req(`/api/products/${p1.id}`)).status).toBe(200);
    expect((await req("/api/products/missing")).status).toBe(404);
    expect((await req("/api/products/summary?includeArchived=true")).status).toBe(200);
    expect(
      (await (await req("/api/products?fields=minimal&limit=10&offset=0")).json()).products,
    ).toHaveLength(1);
    expect((await (await req("/api/products?includeArchived=false")).json()).products).toHaveLength(
      1,
    );
    expect(
      (
        await req(
          `/api/products/${p1.id}`,
          "PUT",
          { name: "Prod A2" },
          { headers: { "If-Match": '"1"' } },
        )
      ).status,
    ).toBe(200);

    const u1 = (
      await (
        await req("/api/units", "POST", {
          unitCode: "U1",
          amountCents: 100000,
          currency: "CNY",
          status: "已成立",
          strategy: "短期理财",
          tactics: "理财产品",
          productId: p1.id,
        })
      ).json()
    ).unit;
    expect((await req("/api/units/summary?currency=BAD")).status).toBe(400);
    expect((await req("/api/units/summary?currency=CNY")).status).toBe(200);
    for (const q of [
      "/api/units",
      "/api/units?fields=standard&limit=10",
      "/api/units?with_products=true&available_within_days=365",
      `/api/units/${u1.id}`,
      `/api/units/${u1.id}?with_products=true`,
      `/api/units/${u1.id}/logs`,
    ]) {
      expect((await req(q)).status).toBe(200);
    }
    expect((await req("/api/units/missing")).status).toBe(404);
    expect((await req("/api/units/missing?with_products=true")).status).toBe(404);
    expect((await req("/api/units/missing/logs")).status).toBe(404);

    // PUT unit via browserSave -> delegates to commit
    const updatedU = await req(
      `/api/units/${u1.id}`,
      "PUT",
      { note: "edited" },
      { headers: { "If-Match": '"1"' } },
    );
    expect(updatedU.status).toBe(200);
    expect(
      (
        await req(
          `/api/units/${u1.id}`,
          "PUT",
          { amountCents: -1 },
          { headers: { "If-Match": '"2"' } },
        )
      ).status,
    ).toBe(400);

    // Direct commit endpoint: errors + valid switch_product & set_available_date
    const p2 = (
      await (
        await req("/api/products", "POST", {
          name: "Prod B",
          channel: "招商银行",
          category: "理财产品",
          currency: "CNY",
        })
      ).json()
    ).product;
    const pUsd = (
      await (
        await req("/api/products", "POST", {
          name: "Prod USD",
          channel: "招银香港",
          category: "理财产品",
          currency: "USD",
        })
      ).json()
    ).product;
    const logsData = await (await req(`/api/units/${u1.id}/logs`)).json();
    expect(
      (
        await req(
          `/api/units/${u1.id}/commit`,
          "POST",
          { expected: { ...logsData.expected, amountCents: 999 }, commitNote: "stale" },
          { headers: { "If-Match": `"${logsData.version}"` } },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await req(
          `/api/units/${u1.id}/commit`,
          "POST",
          {
            expected: logsData.expected,
            operations: [{ kind: "switch_product", toProductId: p1.id }],
          },
          { headers: { "If-Match": `"${logsData.version}"` } },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await req(
          `/api/units/${u1.id}/commit`,
          "POST",
          {
            expected: logsData.expected,
            operations: [{ kind: "switch_product", toProductId: pUsd.id }],
          },
          { headers: { "If-Match": `"${logsData.version}"` } },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await req(
          `/api/units/${u1.id}/commit`,
          "POST",
          {
            expected: logsData.expected,
            operations: [{ kind: "swap_unit_code", targetUnitId: u1.id }],
          },
          { headers: { "If-Match": `"${logsData.version}"` } },
        )
      ).status,
    ).toBe(400);
    const committed = await req(
      `/api/units/${u1.id}/commit`,
      "POST",
      {
        expected: logsData.expected,
        operations: [
          { kind: "switch_product", toProductId: p2.id, pnlCents: 100 },
          { kind: "set_available_date", availableDate: "2026-05-01" },
        ],
        operationDate: "2026-04-02",
      },
      { headers: { "If-Match": `"${logsData.version}"` } },
    );
    expect(committed.status).toBe(200);

    // Contribution logs CRUD + search + summary + restore
    const log = (
      await (
        await req("/api/contribution-logs", "POST", {
          unitId: u1.id,
          productId: p1.id,
          operationType: "invest",
          amountCents: 50000,
          operationDate: "2026-04-03",
          source: "manual",
          productName: "ignored",
        })
      ).json()
    ).log;
    expect((await req(`/api/contribution-logs/${log.id}`)).status).toBe(200);
    expect((await req("/api/contribution-logs/missing")).status).toBe(404);
    expect((await req("/api/contribution-logs/search", "POST", { limit: -1 })).status).toBe(400);
    expect((await req("/api/contribution-logs/search", "POST", { unitId: u1.id })).status).toBe(
      200,
    );
    expect((await req(`/api/contribution-logs/summary/unit/${u1.id}`)).status).toBe(200);
    expect((await req("/api/contribution-logs/summary/unit/missing")).status).toBe(404);
    expect((await req(`/api/contribution-logs/summary/product/${p1.id}`)).status).toBe(200);
    expect((await req("/api/contribution-logs/summary/product/missing")).status).toBe(404);
    expect(
      (
        await req(
          `/api/contribution-logs/${log.id}`,
          "PUT",
          { pnlCents: 500 },
          { headers: { "If-Match": '"1"' } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await req(`/api/contribution-logs/${log.id}`, "DELETE", undefined, {
          headers: { "If-Match": '"2"' },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await req(
          `/api/contribution-logs/${log.id}/restore`,
          "POST",
          {},
          { headers: { "If-Match": '"3"' } },
        )
      ).status,
    ).toBe(200);

    // Expense categories + recurring expenses + state transitions
    const cat = (
      await (
        await req("/api/expense-categories", "POST", { name: "Rent", colorToken: "chart-1" })
      ).json()
    ).category;
    expect((await (await req("/api/expense-categories")).json()).categories).toHaveLength(1);
    expect(
      (
        await req(
          `/api/expense-categories/${cat.id}`,
          "PUT",
          { name: "Rent2" },
          { headers: { "If-Match": '"1"' } },
        )
      ).status,
    ).toBe(200);

    const rule = (
      await (
        await req("/api/recurring-expenses", "POST", {
          name: "Apt",
          amountCents: 300000,
          currency: "CNY",
          categoryId: cat.id,
          frequency: "monthly",
          dayOfMonth: 1,
          startDate: "2026-01-01",
        })
      ).json()
    ).rule;
    expect((await (await req("/api/recurring-expenses")).json()).rules).toHaveLength(1);
    expect(
      (
        await req(
          `/api/recurring-expenses/${rule.id}`,
          "PUT",
          { name: "Apt2" },
          { headers: { "If-Match": '"1"' } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await req(
          `/api/recurring-expenses/${rule.id}/state`,
          "POST",
          { transition: "pause" },
          { headers: { "If-Match": '"2"' } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await req(`/api/recurring-expenses/${rule.id}`, "DELETE", undefined, {
          headers: { "If-Match": '"3"' },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await req(`/api/expense-categories/${cat.id}`, "DELETE", undefined, {
          headers: { "If-Match": '"2"' },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await req(`/api/units/${u1.id}`, "DELETE", undefined, {
          headers: { "If-Match": `"${logsData.version + 1}"` },
        })
      ).status,
    ).toBe(200);
    expect(
      (await req(`/api/products/${p1.id}`, "DELETE", undefined, { headers: { "If-Match": '"2"' } }))
        .status,
    ).toBe(200);
  });
});
