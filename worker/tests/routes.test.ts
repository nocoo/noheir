import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test";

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
type Opts = {
  headers?: Record<string, string>;
  omitJwt?: boolean;
  envOverride?: Partial<Env>;
  rawBody?: string;
};

const req = (path: string, method = "GET", body?: unknown, opts: Opts = {}) =>
  app.request(
    `https://noheir.test${path}`,
    {
      method,
      headers: {
        Origin: "https://noheir.test",
        ...(body === undefined && opts.rawBody === undefined
          ? {}
          : { "Content-Type": "application/json" }),
        ...(opts.omitJwt ? {} : { "Cf-Access-Jwt-Assertion": "valid-jwt" }),
        ...opts.headers,
      },
      ...(opts.rawBody !== undefined
        ? { body: opts.rawBody }
        : body === undefined
          ? {}
          : { body: JSON.stringify(body) }),
    },
    { ...env, ...opts.envOverride },
  );
const st = async (...a: Parameters<typeof req>) => (await req(...a)).status;
const eq = async (code: number, ...a: Parameters<typeof req>) => expect(await st(...a)).toBe(code);
const js = async (...a: Parameters<typeof req>) => (await req(...a)).json();
const withV = (v: number) => ({ headers: { "If-Match": `"${v}"` } });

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

describe("worker/src/index middleware, health, auth & fallback", () => {
  test("/api/live, api-catalog, CORS, auth failures, assets & error handling", async () => {
    const ok = await req("/api/live", "GET", undefined, { omitJwt: true });
    const okBody = await ok.json();
    expect([
      ok.status,
      ok.headers.get("content-type"),
      ok.headers.get("cache-control"),
      ok.headers.get("x-robots-tag"),
      ok.headers.get("x-content-type-options"),
      okBody.status,
      okBody.checks.db,
      okBody.database.connected,
    ]).toEqual([
      200,
      "application/json; charset=utf-8",
      "no-store",
      "noindex",
      "nosniff",
      "ok",
      "ok",
      true,
    ]);

    const brokenLive = {
      prepare: () => ({
        first: async () => {
          throw new Error("db down");
        },
      }),
    } as unknown as D1Database;
    const liveErrSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const brokenRes = await req("/api/live", "GET", undefined, {
        omitJwt: true,
        envOverride: { DB: brokenLive },
      });
      expect(brokenRes.status).toBe(503);
      const brokenText = await brokenRes.text();
      expect(brokenText).not.toContain("db down");
      expect(JSON.parse(brokenText)).toMatchObject({
        status: "down",
        checks: { db: "error" },
        database: { connected: false },
      });

      const missingRes = await req("/api/live/", "GET", undefined, {
        omitJwt: true,
        envOverride: { DB: undefined as unknown as D1Database },
      });
      expect(missingRes.status).toBe(503);
    } finally {
      liveErrSpy.mockRestore();
    }
    expect((await js("/.well-known/api-catalog", "GET", undefined, { omitJwt: true })).api).toBe(
      "/api/v1",
    );

    const opt = await req("/api/auth/me", "OPTIONS", undefined, {
      omitJwt: true,
      headers: { Origin: "https://noheir.test" },
    });
    expect([opt.status, opt.headers.get("access-control-allow-origin")]).toEqual([
      204,
      "https://noheir.test",
    ]);
    expect(
      (
        await req("/api/live", "GET", undefined, {
          omitJwt: true,
          headers: { Origin: "https://evil.test" },
        })
      ).headers.get("access-control-allow-origin"),
    ).toBeNull();

    await eq(401, "/api/auth/me", "GET", undefined, { headers: { Authorization: "Bearer x" } });
    await eq(401, "/api/auth/me", "GET", undefined, { omitJwt: true });
    await eq(503, "/api/auth/me", "GET", undefined, {
      envOverride: { CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" },
    });
    mockVerify.mockResolvedValueOnce({ email: "stranger@test", sub: "s" });
    await eq(403, "/api/auth/me");
    expect((await js("/api/auth/me")).user.id).toBe("owner");

    const logoutRes = await req("/api/auth/logout", "POST", undefined, { omitJwt: true });
    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers.get("clear-site-data")).toBe('"cache", "cookies", "storage"');
    expect(logoutRes.headers.get("cache-control")).toContain("no-store");
    await eq(403, "/api/auth/logout", "POST", undefined, {
      omitJwt: true,
      headers: { Origin: "https://evil.test" },
    });
    await eq(401, "/api/auth/logout", "POST", undefined, {
      omitJwt: true,
      headers: { Authorization: "Bearer nhk_test" },
    });

    await eq(200, "/dashboard");
    const assetRes = await req("/dashboard");
    expect(assetRes.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(assetRes.headers.get("content-security-policy")).toContain("base-uri 'none'");
    for (const h of ["Sec-Fetch-Dest", "Sec-Fetch-Mode", "Sec-Fetch-Site"]) {
      expect(assetRes.headers.get("vary")).toContain(h);
      expect(ok.headers.get("vary")).toContain(h);
    }
    expect(assetRes.headers.get("x-frame-options")).toBe("DENY");
    expect(assetRes.headers.get("strict-transport-security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(assetRes.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(assetRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(ok.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );

    mockVerify.mockClear();
    const blockedFetchMeta = await req("/api/auth/me", "GET", undefined, {
      headers: {
        "Sec-Fetch-Site": "cross-site",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty",
      },
    });
    expect(blockedFetchMeta.status).toBe(403);
    expect(mockVerify).not.toHaveBeenCalled();

    const allowedNav = await req("/dashboard", "GET", undefined, {
      headers: {
        "Sec-Fetch-Site": "cross-site",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Dest": "document",
      },
    });
    expect(allowedNav.status).toBe(200);

    await eq(503, "/dashboard", "GET", undefined, { envOverride: { ASSETS: undefined } });
    await eq(404, "/api/does-not-exist");
    await eq(404, "/api/does-not-exist", "POST", {});
    await eq(400, "/api/settings", "PUT", undefined, { rawBody: "{bad" });

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const brokenSettings = {
      prepare: (sql: string) => {
        if (sql.includes("FROM settings")) throw new Error("boom");
        return harness.d1.prepare(sql);
      },
    } as unknown as D1Database;
    const errRes = await req("/api/settings", "GET", undefined, {
      envOverride: { DB: brokenSettings },
    });
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(errRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    errSpy.mockRestore();

    const tooBig = { headers: { "Content-Length": String(MAX_IMPORT_BODY_BYTES + 10) } };
    await eq(413, "/api/transactions/import", "POST", {}, tooBig);
    await eq(413, "/api/v1/transactions", "POST", {}, tooBig);
  });
});

describe("worker/src/index browser routes", () => {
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

  test("year import, search, reports, backup & settings", async () => {
    await eq(400, "/api/transactions/import", "POST", { year: "bad" });
    await eq(400, "/api/transactions/import", "POST", { year: 2025, rows: [txRow] });
    await eq(200, "/api/transactions/import", "POST", {
      year: 2026,
      rows: [txRow, { ...txRow, type: "income", primaryCategory: "Salary", amountCents: 100000 }],
    });
    await eq(400, "/api/transfers/import", "POST", { year: 2026, rows: [] });
    await eq(200, "/api/transfers/import", "POST", { year: 2026, rows: [trRow] });

    expect((await js("/api/transactions/years/2026/count")).count).toBe(2);
    expect((await js("/api/transactions/years/2026")).total_returned).toBe(2);
    expect((await js("/api/transactions/search", "POST", { year: 2026 })).total_returned).toBe(2);

    for (const [code, path] of [
      [200, "/api/reports/metadata"],
      [200, "/api/reports/data-health"],
      [400, "/api/reports/yearly-summary"],
      [400, "/api/reports/yearly-summary?year=2026&currency=EUR"],
      [200, "/api/reports/yearly-summary?year=2026"],
      [200, "/api/reports/category-summary?year=2026&month=3&type=expense"],
      [200, "/api/reports/account-summary?year=2026"],
      [200, "/api/reports/flow-summary?year=2026"],
    ] as const)
      await eq(code, path);

    expect((await js("/api/data/export")).transactions).toHaveLength(2);
    await eq(400, "/api/data/import", "POST", { transactions: "bad", transfers: [] });
    await eq(201, "/api/data/import", "POST", { transactions: [txRow], transfers: [trRow] });

    await eq(200, "/api/settings");
    await eq(404, "/api/settings", "DELETE");
    await eq(400, "/api/settings", "PUT", { siteName: 123 });
    await eq(200, "/api/settings", "PUT", { siteName: "My Vault", settings: '{"a":1}' });
    await eq(200, "/api/settings", "DELETE");
  });

  test("products, units, commit, contribution logs, categories & recurring lifecycle", async () => {
    const mkProd = (name: string, extra = {}) =>
      js("/api/products", "POST", {
        name,
        channel: "招商银行",
        category: "理财产品",
        currency: "CNY",
        ...extra,
      });
    const p1 = (await mkProd("Prod A", { lockPeriodDays: 30 })).product;
    expect((await js("/api/products?includeArchived=false")).products).toHaveLength(1);
    await eq(200, `/api/products/${p1.id}`, "PUT", { name: "Prod A2" }, withV(1));

    const u1 = (
      await js("/api/units", "POST", {
        unitCode: "U1",
        amountCents: 100000,
        currency: "CNY",
        status: "已成立",
        strategy: "短期理财",
        tactics: "理财产品",
        productId: p1.id,
      })
    ).unit;
    for (const q of ["/api/units", "/api/units?with_products=true", `/api/units/${u1.id}/logs`])
      await eq(200, q);
    await eq(404, "/api/units/missing/logs");

    for (const [b, v, code] of [
      [{ note: "edited" }, 1, 200],
      [{ productId: null }, 2, 200],
      [{ productId: p1.id }, 3, 200],
      [{ amountCents: -1 }, 4, 400],
    ] as const)
      await eq(code, `/api/units/${u1.id}`, "PUT", b, withV(v));

    const p2 = (await mkProd("Prod B")).product;
    const pUsd = (await mkProd("Prod USD", { channel: "招银香港", currency: "USD" })).product;
    const logsData = await js(`/api/units/${u1.id}/logs`);
    const commitH = withV(logsData.version);
    const exp = logsData.expected;
    for (const [body, status] of [
      [{ expected: { ...exp, amountCents: 999 }, commitNote: "stale" }, 409],
      [{ expected: exp, operations: [{ kind: "switch_product", toProductId: p1.id }] }, 400],
      [{ expected: exp, operations: [{ kind: "switch_product", toProductId: pUsd.id }] }, 409],
      [{ expected: exp, operations: [{ kind: "swap_unit_code", targetUnitId: u1.id }] }, 400],
    ] as const)
      await eq(status, `/api/units/${u1.id}/commit`, "POST", body, commitH);
    await eq(
      200,
      `/api/units/${u1.id}/commit`,
      "POST",
      {
        expected: exp,
        operations: [
          { kind: "switch_product", toProductId: p2.id, pnlCents: 100 },
          { kind: "set_available_date", availableDate: "2026-05-01" },
        ],
        operationDate: "2026-04-02",
      },
      commitH,
    );

    const log = (
      await js("/api/contribution-logs", "POST", {
        unitId: u1.id,
        productId: p1.id,
        operationType: "invest",
        amountCents: 50000,
        operationDate: "2026-04-03",
        source: "manual",
        productName: "ignored",
      })
    ).log;
    await eq(400, "/api/contribution-logs/search", "POST", { limit: -1 });
    await eq(200, "/api/contribution-logs/search", "POST", { unitId: u1.id });
    await eq(200, `/api/contribution-logs/${log.id}`, "PUT", { pnlCents: 500 }, withV(1));
    await eq(200, `/api/contribution-logs/${log.id}`, "DELETE", undefined, withV(2));
    await eq(200, `/api/contribution-logs/${log.id}/restore`, "POST", {}, withV(3));

    const cat = (
      await js("/api/expense-categories", "POST", { name: "Rent", colorToken: "chart-1" })
    ).category;
    expect((await js("/api/expense-categories")).categories).toHaveLength(1);
    await eq(200, `/api/expense-categories/${cat.id}`, "PUT", { name: "Rent2" }, withV(1));

    const rule = (
      await js("/api/recurring-expenses", "POST", {
        name: "Apt",
        amountCents: 300000,
        currency: "CNY",
        categoryId: cat.id,
        frequency: "monthly",
        dayOfMonth: 1,
        startDate: "2026-01-01",
      })
    ).rule;
    expect((await js("/api/recurring-expenses")).rules).toHaveLength(1);
    await eq(200, `/api/recurring-expenses/${rule.id}`, "PUT", { name: "Apt2" }, withV(1));
    await eq(
      200,
      `/api/recurring-expenses/${rule.id}/state`,
      "POST",
      { transition: "pause" },
      withV(2),
    );
    await eq(204, `/api/recurring-expenses/${rule.id}`, "DELETE", undefined, withV(3));
    await eq(204, `/api/expense-categories/${cat.id}`, "DELETE", undefined, withV(2));
    await eq(200, `/api/units/${u1.id}`, "DELETE", undefined, withV(logsData.version + 1));
    await eq(200, `/api/products/${p1.id}`, "DELETE", undefined, withV(2));
  });
});
