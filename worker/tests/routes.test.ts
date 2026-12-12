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
  return app.request(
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
}
const st = async (...args: Parameters<typeof req>) => (await req(...args)).status;
const js = async (...args: Parameters<typeof req>) => (await req(...args)).json();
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
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    expect((await ok.json()).database.connected).toBe(true);

    const brokenLive = {
      prepare: () => ({
        first: async () => {
          throw new Error("db down");
        },
      }),
    } as unknown as D1Database;
    expect(
      await st("/api/live", "GET", undefined, { omitJwt: true, envOverride: { DB: brokenLive } }),
    ).toBe(503);
    expect((await js("/.well-known/api-catalog", "GET", undefined, { omitJwt: true })).api).toBe(
      "/api/v1",
    );

    const opt = await req("/api/auth/me", "OPTIONS", undefined, {
      omitJwt: true,
      headers: { Origin: "https://noheir.test" },
    });
    expect(opt.status).toBe(204);
    expect(opt.headers.get("access-control-allow-origin")).toBe("https://noheir.test");
    expect(
      (
        await req("/api/live", "GET", undefined, {
          omitJwt: true,
          headers: { Origin: "https://evil.test" },
        })
      ).headers.get("access-control-allow-origin"),
    ).toBeNull();

    expect(
      await st("/api/auth/me", "GET", undefined, { headers: { Authorization: "Bearer x" } }),
    ).toBe(401);
    expect(await st("/api/auth/me", "GET", undefined, { omitJwt: true })).toBe(401);
    expect(
      await st("/api/auth/me", "GET", undefined, {
        envOverride: { CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" },
      }),
    ).toBe(503);
    mockVerify.mockResolvedValueOnce({ email: "stranger@test", sub: "s" });
    expect(await st("/api/auth/me")).toBe(403);
    expect((await js("/api/auth/me")).user.id).toBe("owner");

    expect(await st("/dashboard")).toBe(200);
    expect(await st("/dashboard", "GET", undefined, { envOverride: { ASSETS: undefined } })).toBe(
      503,
    );
    expect(await st("/api/does-not-exist")).toBe(404);
    expect(await st("/api/does-not-exist", "POST", {})).toBe(404);
    expect(await st("/api/settings", "PUT", undefined, { rawBody: "{bad" })).toBe(400);

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const brokenSettings = {
      prepare: (sql: string) => {
        if (sql.includes("FROM settings")) throw new Error("boom");
        return harness.d1.prepare(sql);
      },
    } as unknown as D1Database;
    expect(
      await st("/api/settings", "GET", undefined, { envOverride: { DB: brokenSettings } }),
    ).toBe(500);
    errSpy.mockRestore();

    const tooBig = { headers: { "Content-Length": String(MAX_IMPORT_BODY_BYTES + 10) } };
    expect(await st("/api/transactions/import", "POST", {}, tooBig)).toBe(413);
    expect(await st("/api/v1/transactions", "POST", {}, tooBig)).toBe(413);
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
    expect(await st("/api/transactions/import", "POST", { year: "bad" })).toBe(400);
    expect(await st("/api/transactions/import", "POST", { year: 2025, rows: [txRow] })).toBe(400);
    expect(
      await st("/api/transactions/import", "POST", {
        year: 2026,
        rows: [txRow, { ...txRow, type: "income", primaryCategory: "Salary", amountCents: 100000 }],
      }),
    ).toBe(200);
    expect(await st("/api/transfers/import", "POST", { year: 2026, rows: [] })).toBe(400);
    expect(await st("/api/transfers/import", "POST", { year: 2026, rows: [trRow] })).toBe(200);

    expect((await js("/api/transactions/years/2026/count")).count).toBe(2);
    expect((await js("/api/transactions/years/2026")).total_returned).toBe(2);
    expect((await js("/api/transactions/search", "POST", { year: 2026 })).total_returned).toBe(2);

    expect(await st("/api/reports/metadata")).toBe(200);
    expect(await st("/api/reports/yearly-summary")).toBe(400);
    expect(await st("/api/reports/yearly-summary?year=2026&currency=EUR")).toBe(400);
    for (const p of [
      "/api/reports/yearly-summary?year=2026",
      "/api/reports/category-summary?year=2026&month=3&type=expense",
      "/api/reports/account-summary?year=2026",
      "/api/reports/flow-summary?year=2026",
    ])
      expect(await st(p)).toBe(200);

    expect((await js("/api/data/export")).transactions).toHaveLength(2);
    expect(await st("/api/data/import", "POST", { transactions: "bad", transfers: [] })).toBe(400);
    expect(
      await st("/api/data/import", "POST", { transactions: [txRow], transfers: [trRow] }),
    ).toBe(201);

    expect(await st("/api/settings")).toBe(200);
    expect(await st("/api/settings", "DELETE")).toBe(404);
    expect(await st("/api/settings", "PUT", { siteName: 123 })).toBe(400);
    expect(await st("/api/settings", "PUT", { siteName: "My Vault", settings: '{"a":1}' })).toBe(
      200,
    );
    expect(await st("/api/settings", "DELETE")).toBe(200);
  });

  test("products, units, commit, contribution logs, categories & recurring lifecycle", async () => {
    const p1 = (
      await js("/api/products", "POST", {
        name: "Prod A",
        channel: "招商银行",
        category: "理财产品",
        currency: "CNY",
        lockPeriodDays: 30,
      })
    ).product;
    expect((await js("/api/products?includeArchived=false")).products).toHaveLength(1);
    expect(await st(`/api/products/${p1.id}`, "PUT", { name: "Prod A2" }, withV(1))).toBe(200);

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
      expect(await st(q)).toBe(200);
    expect(await st("/api/units/missing/logs")).toBe(404);

    for (const [b, v, code] of [
      [{ note: "edited" }, 1, 200],
      [{ productId: null }, 2, 200],
      [{ productId: p1.id }, 3, 200],
      [{ amountCents: -1 }, 4, 400],
    ] as const)
      expect(await st(`/api/units/${u1.id}`, "PUT", b, withV(v))).toBe(code);

    const p2 = (
      await js("/api/products", "POST", {
        name: "Prod B",
        channel: "招商银行",
        category: "理财产品",
        currency: "CNY",
      })
    ).product;
    const pUsd = (
      await js("/api/products", "POST", {
        name: "Prod USD",
        channel: "招银香港",
        category: "理财产品",
        currency: "USD",
      })
    ).product;
    const logsData = await js(`/api/units/${u1.id}/logs`);
    const commitH = withV(logsData.version);
    for (const [body, status] of [
      [{ expected: { ...logsData.expected, amountCents: 999 }, commitNote: "stale" }, 409],
      [
        {
          expected: logsData.expected,
          operations: [{ kind: "switch_product", toProductId: p1.id }],
        },
        400,
      ],
      [
        {
          expected: logsData.expected,
          operations: [{ kind: "switch_product", toProductId: pUsd.id }],
        },
        409,
      ],
      [
        {
          expected: logsData.expected,
          operations: [{ kind: "swap_unit_code", targetUnitId: u1.id }],
        },
        400,
      ],
    ] as const)
      expect(await st(`/api/units/${u1.id}/commit`, "POST", body, commitH)).toBe(status);
    expect(
      await st(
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
        commitH,
      ),
    ).toBe(200);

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
    expect(await st("/api/contribution-logs/search", "POST", { limit: -1 })).toBe(400);
    expect(await st("/api/contribution-logs/search", "POST", { unitId: u1.id })).toBe(200);
    expect(await st(`/api/contribution-logs/${log.id}`, "PUT", { pnlCents: 500 }, withV(1))).toBe(
      200,
    );
    expect(await st(`/api/contribution-logs/${log.id}`, "DELETE", undefined, withV(2))).toBe(200);
    expect(await st(`/api/contribution-logs/${log.id}/restore`, "POST", {}, withV(3))).toBe(200);

    const cat = (
      await js("/api/expense-categories", "POST", { name: "Rent", colorToken: "chart-1" })
    ).category;
    expect((await js("/api/expense-categories")).categories).toHaveLength(1);
    expect(await st(`/api/expense-categories/${cat.id}`, "PUT", { name: "Rent2" }, withV(1))).toBe(
      200,
    );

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
    expect(await st(`/api/recurring-expenses/${rule.id}`, "PUT", { name: "Apt2" }, withV(1))).toBe(
      200,
    );
    expect(
      await st(
        `/api/recurring-expenses/${rule.id}/state`,
        "POST",
        { transition: "pause" },
        withV(2),
      ),
    ).toBe(200);
    expect(await st(`/api/recurring-expenses/${rule.id}`, "DELETE", undefined, withV(3))).toBe(204);
    expect(await st(`/api/expense-categories/${cat.id}`, "DELETE", undefined, withV(2))).toBe(204);
    expect(await st(`/api/units/${u1.id}`, "DELETE", undefined, withV(logsData.version + 1))).toBe(
      200,
    );
    expect(await st(`/api/products/${p1.id}`, "DELETE", undefined, withV(2))).toBe(200);
  });
});
