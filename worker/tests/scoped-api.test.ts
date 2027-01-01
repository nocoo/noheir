import { Database, type SQLQueryBindings } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { Hono } from "hono";

import workerApp, { type AppEnv } from "../src/index";
import { beginApiRequest, createHumanApi, createMachineApi, problem } from "../src/scoped-api";
import { createD1Harness } from "./d1-harness";

let sqlite: Database;
let app: Hono<AppEnv>;
let d1: D1Database;
const env = { SITE_URL: "https://noheir.test", DB: undefined as unknown as D1Database };

const req = (
  path: string,
  method = "GET",
  body?: unknown,
  token?: string,
  headers: Record<string, string> = {},
) =>
  app.request(
    `https://noheir.test${path}`,
    {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  );
const g = (p: string, t?: string) => req(`/api/v1${p}`, "GET", undefined, t);
const p = (
  path: string,
  b: unknown,
  t: string,
  idem = crypto.randomUUID(),
  extra: Record<string, string> = {},
) => req(`/api/v1${path}`, "POST", b, t, { "Idempotency-Key": idem, ...extra });
const pa = (path: string, b: unknown, t: string, v: number, idem = crypto.randomUUID()) =>
  req(`/api/v1${path}`, "PATCH", b, t, { "If-Match": `"${v}"`, "Idempotency-Key": idem });
const dl = (path: string, t: string, v: number, idem = crypto.randomUUID()) =>
  req(`/api/v1${path}`, "DELETE", undefined, t, { "If-Match": `"${v}"`, "Idempotency-Key": idem });
const h = (path: string, m = "GET", b?: unknown, t?: string, extra: Record<string, string> = {}) =>
  req(`/api${path}`, m, b, t, extra);
const j = async (r: Promise<Response>) => (await r).json();
const jd = async (r: Promise<Response>) => (await j(r)).data;
const st = async (r: Promise<Response>) => (await r).status;
const eq = async (r: Promise<Response>, code: number) => expect(await st(r)).toBe(code);
const q = (sql: string, ...a: SQLQueryBindings[]) => sqlite.prepare(sql).get(...a);
const ex = (sql: string, ...a: SQLQueryBindings[]) => sqlite.prepare(sql).run(...a);
const sc = (s: string) => s.split(" ");
const rw = (r: string) => [`${r}:read`, `${r}:write`];
const rwd = (r: string) => [...rw(r), `${r}:delete`];
const cls = (accountName: string, type: string, over: Record<string, unknown> = {}) => ({
  accountName,
  type,
  status: "active",
  includeInNetWorth: true,
  ...over,
});
const anc = (accountName: string, balanceCents: number, currency = "CNY", date = "2026-12-10") => ({
  accountName,
  currency,
  date,
  balanceCents,
});

async function key(scopes: string[], days = 90) {
  const res = await h("/api-keys", "POST", { label: "Test", scopes, expiresInDays: days });
  expect(res.status).toBe(201);
  return (await res.json()).data as { id: string; token: string };
}

const tx = {
  date: "2026-10-01",
  type: "expense",
  primaryCategory: "Food",
  tertiaryCategory: "Meals",
  amountCents: -1234,
  account: "Bank",
  currency: "CNY",
  tags: ["a", "a%b"],
};
const baseReport = {
  title: "Report",
  markdown: "# Private report",
  periodStart: "2026-10-01",
  periodEnd: "2026-10-31",
  currencies: ["CNY"],
  dataRevision: 0,
  evidence: [],
};
const baseUnit = {
  unitCode: "U1",
  amountCents: 10000,
  currency: "CNY",
  status: "计划中",
  strategy: "长期理财",
  tactics: "债券基金",
};

beforeEach(() => {
  const harness = createD1Harness();
  sqlite = harness.sqlite;
  d1 = harness.d1;
  env.DB = d1;
  app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("d1", d1);
    c.set("userId", "owner");
    return next();
  });
  app.route("/api/v1", createMachineApi());
  app.route("/api", createHumanApi());
});
afterEach(() => sqlite.close());

describe("scoped API key boundary", () => {
  test("issues one-time token, stores hash only, validates scopes, expiry & revocation", async () => {
    const issued = await key(["transactions:read"]);
    expect(issued.token).toMatch(/^nhk_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(q("SELECT * FROM api_keys"))).not.toContain(issued.token);
    expect(JSON.stringify(await j(h("/api-keys")))).not.toContain(issued.token);
    await eq(g("/me", issued.token), 200);

    for (const scopes of [
      [],
      ["*"],
      ["settings:read"],
      ["keys:write"],
      ["transactions:read", "transactions:read"],
    ])
      await eq(h("/api-keys", "POST", { label: "Bad", scopes }), 400);
    await eq(
      h("/api-keys", "POST", { label: "Bad", scopes: ["transactions:read"], expiresInDays: 366 }),
      400,
    );

    await eq(g("/transactions"), 401);
    await eq(g("/transactions", "nhk_invalid"), 401);
    ex("UPDATE api_keys SET expires_at = 0 WHERE id = ?", issued.id);
    await eq(g("/me", issued.token), 401);
    ex(
      "UPDATE api_keys SET expires_at = ?, scopes = ? WHERE id = ?",
      Date.now() + 86400000,
      '["admin"]',
      issued.id,
    );
    await eq(g("/me", issued.token), 401);
    await eq(h(`/api-keys/${issued.id}`, "DELETE"), 409);
    await eq(h(`/api-keys/${issued.id}/revoke`, "POST"), 200);
    await eq(g("/me", issued.token), 401);
    await eq(h(`/api-keys/${issued.id}`, "PATCH", { scopes: ["transactions:read"] }), 409);
    await eq(h(`/api-keys/${issued.id}`, "DELETE"), 200);
    await eq(g("/me", issued.token), 401);
    expect((await jd(h("/api-keys"))).some((k: { id: string }) => k.id === issued.id)).toBe(false);
  });

  test("edits scopes on existing keys immediately and restricts deletion to revoked keys", async () => {
    const issued = await key(["transactions:read"]);
    await eq(g("/products", issued.token), 403);
    await eq(h(`/api-keys/${issued.id}`, "PATCH", { scopes: [] }), 400);
    await eq(
      h(`/api-keys/${issued.id}`, "PATCH", { scopes: ["transactions:read", "transactions:read"] }),
      400,
    );
    await eq(h("/api-keys/missing", "PATCH", { scopes: ["products:read"] }), 404);

    const updated = await jd(
      h(`/api-keys/${issued.id}`, "PATCH", { scopes: ["transactions:read", "products:read"] }),
    );
    expect(updated.scopes).toEqual(["transactions:read", "products:read"]);
    await eq(g("/products", issued.token), 200);
    expect((await jd(h("/audit-events?limit=1")))[0]).toMatchObject({
      operation: "api-keys.update",
      resourceId: issued.id,
    });

    await eq(h(`/api-keys/${issued.id}/pause`, "POST"), 200);
    const narrowed = await jd(h(`/api-keys/${issued.id}`, "PATCH", { scopes: ["products:read"] }));
    expect(narrowed.scopes).toEqual(["products:read"]);
    await eq(h(`/api-keys/${issued.id}/resume`, "POST"), 200);
    await eq(g("/transactions", issued.token), 403);
    await eq(g("/products", issued.token), 200);

    ex("UPDATE api_keys SET expires_at = 0 WHERE id = ?", issued.id);
    await eq(h(`/api-keys/${issued.id}`, "PATCH", { scopes: ["transactions:read"] }), 409);

    const unrevokedDelete = await h(`/api-keys/${issued.id}`, "DELETE");
    expect([unrevokedDelete.status, (await unrevokedDelete.json()).code]).toEqual([
      409,
      "key_not_revoked",
    ]);

    await eq(h(`/api-keys/${issued.id}/revoke`, "POST"), 200);
    await eq(h(`/api-keys/${issued.id}`, "DELETE"), 200);
    await eq(h(`/api-keys/${issued.id}`, "DELETE"), 404);
    expect((await jd(h("/audit-events?limit=1")))[0]).toMatchObject({
      operation: "api-keys.delete",
      resourceId: issued.id,
    });
  });
});

describe("financial writes, idempotency, If-Match & pagination", () => {
  test("write isolation, concurrent idempotency, validation, If-Match & owner hiding", async () => {
    const w = await key(["transactions:write"]);
    const r1 = await p("/transactions", tx, w.token, "write-1");
    expect(r1.status).toBe(201);
    const created = (await r1.json()).data;
    expect(Object.keys(created).sort()).toEqual(["affected", "id", "version"]);
    await eq(g("/transactions", w.token), 403);
    await eq(dl(`/transactions/${created.id}`, w.token, 1, "del-1"), 403);
    await eq(g("/api-keys", w.token), 404);
    await eq(g("/settings", w.token), 404);

    for (const body of [
      { ...tx, userId: "other" },
      { ...tx, date: "2026-02-31" },
      { ...tx, amountCents: Number.MAX_SAFE_INTEGER + 1 },
      { ...tx, currency: "人民币" },
      { ...tx, tags: "[]" },
    ])
      await eq(p("/transactions", body, w.token), 400);
    await eq(req("/api/v1/transactions", "POST", tx, w.token), 428);

    const k = await key(rw("transactions"));
    const concurrent = await Promise.all(
      [1, 2].map(() => p("/transactions", tx, k.token, "retry")),
    );
    expect(concurrent.map((r) => r.status)).toEqual([201, 201]);
    const receipts = await Promise.all(concurrent.map((r) => r.json()));
    expect(receipts[0].data).toEqual(receipts[1].data);
    expect(q("SELECT count(*) n FROM transactions")).toEqual({ n: 2 });
    await eq(p("/transactions", { ...tx, amountCents: 12 }, k.token, "retry"), 409);

    const txPath = `/transactions/${receipts[0].data.id}`;
    await eq(
      req(`/api/v1${txPath}`, "PATCH", { note: "new" }, k.token, { "Idempotency-Key": "no-etag" }),
      428,
    );
    for (let i = 0; i < 2; i++) await eq(pa(txPath, { note: "new" }, k.token, 1, "upd"), 200);
    await eq(pa(txPath, { note: "stale" }, k.token, 1, "stale"), 412);
    expect((await jd(g(txPath, k.token))).tags).toEqual(tx.tags);
    const stored = q(
      "SELECT created_at,updated_at FROM transactions WHERE id=?",
      receipts[0].data.id,
    ) as {
      created_at: number;
      updated_at: number;
    };
    expect([stored.created_at < 1e11, stored.updated_at < 1e11]).toEqual([true, true]);
    ex("UPDATE transactions SET user_id='other' WHERE id=?", receipts[0].data.id);
    await eq(g(txPath, k.token), 404);
  });

  test("pagination, CJK cursors, exact tags, currency aggregates & dataset_changed", async () => {
    const k = await key(rw("transactions"));
    for (let i = 0; i < 3; i++)
      await p("/transactions", { ...tx, currency: i === 2 ? "USD" : "CNY" }, k.token, `row-${i}`);
    const p1 = await j(g("/transactions?limit=2&total=true", k.token));
    expect(p1.data).toHaveLength(2);
    expect(p1.meta).toMatchObject({ total: 3, hasMore: true });
    const nextUrl = `/transactions?limit=2&total=true&cursor=${encodeURIComponent(p1.meta.nextCursor)}`;
    expect(await jd(g(nextUrl, k.token))).toHaveLength(1);
    expect(await jd(g("/transactions?tag=a%25b", k.token))).toHaveLength(3);
    expect(
      (await jd(g("/transactions/aggregate", k.token)))
        .map((r: { currency: string }) => r.currency)
        .sort(),
    ).toEqual(["CNY", "USD"]);
    await p("/transactions", tx, k.token, "changed");
    await eq(g(nextUrl, k.token), 409);

    for (let i = 0; i < 2; i++)
      await p("/transactions", { ...tx, account: "招商银行", tags: ["餐饮"] }, k.token, `cjk-${i}`);
    const cjk = `/transactions?limit=1&account=${encodeURIComponent("招商银行")}&tag=${encodeURIComponent("餐饮")}`;
    const c1 = await j(g(cjk, k.token));
    const c2 = await g(`${cjk}&cursor=${encodeURIComponent(c1.meta.nextCursor)}`, k.token);
    expect([c2.status, (await c2.json()).data.length]).toEqual([200, 1]);
  });
});

describe("typed finance resources, reports, units & replacements", () => {
  test("collection replacement validates first, preserves versions & rejects stale revisions", async () => {
    const init = await j(h("/account-classifications"));
    const put = (items: unknown[], rev: number) =>
      h("/account-classifications", "PUT", { items }, undefined, { "If-Match": `"${rev}"` });
    await eq(put([{ accountName: "Bank", type: "debit" }], init.meta.dataRevision), 200);
    const l1 = await j(h("/account-classifications"));
    await eq(
      put(
        [
          { accountName: "Bank", type: "credit" },
          { accountName: "", type: "debit" },
        ],
        l1.meta.dataRevision,
      ),
      400,
    );
    await eq(put([{ accountName: "Bank", type: "credit" }], l1.meta.dataRevision), 200);
    const l2 = await j(h("/account-classifications"));
    expect([l2.data[0].id, l2.data[0].version]).toEqual([l1.data[0].id, l1.data[0].version + 1]);
    await eq(put([], l1.meta.dataRevision), 412);
  });

  test("analyses: isolated revision, provenance, externalId receipts, immutable externalId & evidence scoping", async () => {
    const k = await key([...rwd("analyses"), "financial-preferences:read", ...rw("transactions")]);
    const wOnly = await key(["analyses:write"]);
    const r = { ...baseReport, externalId: "oct-2026", author: "External", model: "Label" };
    const created = await jd(p("/analyses", r, k.token, "rep-1"));
    expect((await j(g("/financial-preferences", k.token))).meta.dataRevision).toBe(0);
    const list = await j(
      g("/analyses?currency=CNY&startDate=2026-10-15&endDate=2026-11-01&q=Report", k.token),
    );
    expect([list.data.length, list.meta.dataRevision]).toEqual([1, 1]);
    expect(list.data[0].createdBy).toEqual({ kind: "apiKey", keyId: k.id });
    await eq(p("/analyses", { ...baseReport, periodEnd: "2026-09-30" }, k.token), 400);

    const aPath = `/analyses/${created.id}`;
    expect(await jd(p("/analyses", r, k.token, "rep-2"))).toEqual(created);
    for (const [body, code] of [
      [{ title: "After" }, 200],
      [{ periodEnd: "2026-09-01" }, 400],
      [{ externalId: "new" }, 400],
    ] as const)
      await eq(pa(aPath, body, k.token, code === 200 ? 1 : 2), code);
    await eq(dl(aPath, k.token, 2), 200);
    await eq(p("/analyses", { ...r, title: "Diff" }, k.token), 409);
    expect(await jd(p("/analyses", r, k.token, "rep-3"))).toEqual(created);
    expect(q("SELECT count(*) n FROM analyses")).toEqual({ n: 0 });

    const txRow = await jd(p("/transactions", tx, k.token));
    const ev = [{ resource: "transactions", ids: [txRow.id], dataRevision: 0 }];
    await eq(p("/analyses", { ...baseReport, evidence: ev }, wOnly.token), 403);
    await eq(
      p(
        "/analyses",
        {
          ...baseReport,
          evidence: [{ resource: "transactions", ids: ["absent"], dataRevision: 0 }],
        },
        k.token,
      ),
      404,
    );
    const withEv = await jd(
      p("/analyses", { ...baseReport, externalId: null, evidence: ev }, k.token),
    );
    await eq(pa(`/analyses/${withEv.id}`, { externalId: "attach" }, k.token, 1), 400);
    ex("UPDATE transactions SET user_id='other' WHERE id=?", txRow.id);
    await eq(pa(`/analyses/${withEv.id}`, { evidence: ev }, k.token, 1), 404);
    ex("DELETE FROM transactions WHERE id=?", txRow.id);
    await eq(pa(`/analyses/${withEv.id}`, { title: "Title Only" }, wOnly.token, 1), 200);
  });

  test("units: creation logs, machine patch guards, no-op commit reject & swap race CAS", async () => {
    const k = await key([
      ...rw("products"),
      ...rw("units"),
      "units:commit",
      "contribution-logs:read",
    ]);
    const prod = await jd(p("/products", { name: "Fund", currency: "CNY" }, k.token));
    const est = await jd(
      p(
        "/units",
        {
          ...baseUnit,
          status: "已成立",
          productId: prod.id,
          startDate: "2026-10-01",
          endDate: "2027-10-01",
        },
        k.token,
      ),
    );
    expect((await jd(g(`/units/${est.id}`, k.token))).endDate).toBeNull();
    const logs = await jd(g("/contribution-logs", k.token));
    expect([logs.length, logs[0].operationDate]).toEqual([1, "2026-10-01"]);

    for (const amountCents of [10000, 10001]) {
      const r = await pa(`/units/${est.id}`, { amountCents }, k.token, 0);
      expect([r.status, (await r.json()).code]).toEqual([409, "unit_commit_required"]);
    }

    const a = await jd(p("/units", { ...baseUnit, unitCode: "A" }, k.token));
    const b = await jd(p("/units", { ...baseUnit, unitCode: "B" }, k.token));
    const pre = await jd(g(`/units/${a.id}/preflight`, k.token));
    const commitA = (operations: unknown[], idem: string) =>
      p(`/units/${a.id}/commit`, { expected: pre.expected, operations }, k.token, idem, {
        "If-Match": '"1"',
      });
    await eq(commitA([{ kind: "set_available_date", availableDate: null }], "noop"), 400);

    const origBatch = d1.batch.bind(d1);
    let raced = false;
    d1.batch = (async (stmts: D1PreparedStatement[]) => {
      if (
        !raced &&
        stmts.some((s) =>
          (s as unknown as { _sql: string })._sql.includes("INSERT INTO api_mutation_context"),
        )
      ) {
        raced = true;
        ex("UPDATE capital_units SET unit_code='changed' WHERE id=?", b.id);
      }
      return origBatch(stmts);
    }) as typeof d1.batch;
    await eq(commitA([{ kind: "swap_unit_code", targetUnitId: b.id }], "swap-race"), 412);
    expect(q("SELECT count(*) n FROM api_idempotency WHERE value='swap-race'")).toEqual({ n: 0 });
  });

  test("ledger-replacements enforces scopes, preview digest, stale revision & >500 chunked rows", async () => {
    const txOnly = await key(["data:replace", ...rwd("transactions")]);
    const payload = { year: 2026, transactions: [tx], expectedDataRevision: 0 };
    await eq(p("/ledger-replacements/preview", { ...payload, transfers: [] }, txOnly.token), 403);
    const p1 = await jd(p("/ledger-replacements/preview", payload, txOnly.token));
    await eq(
      p("/ledger-replacements", { ...payload, digest: p1.digest }, txOnly.token, "rep-a"),
      200,
    );
    await eq(
      p("/ledger-replacements", { ...payload, digest: p1.digest }, txOnly.token, "rep-b"),
      412,
    );

    const both = await key(["data:replace", ...rwd("transactions"), ...rwd("transfers")]);
    expect((await j(g("/instructions"))).limits.replacementRows).toBe(20_000);
    const rev = (await j(g("/transactions?limit=1", both.token))).meta.dataRevision;
    const rows = Array.from({ length: 600 }, (_, i) => ({
      ...tx,
      date: `2026-06-${String((i % 28) + 1).padStart(2, "0")}`,
      amountCents: -(100 + i),
      note: `row-${i}`,
    }));
    const big = {
      year: 2026,
      transactions: rows,
      transfers: [
        {
          date: "2026-06-15",
          account: "Bank",
          currency: "CNY",
          tags: ["xfer"],
          inflowAmountCents: 5000,
          outflowAmountCents: 0,
        },
      ],
      expectedDataRevision: rev,
    };
    const preview = await jd(p("/ledger-replacements/preview", big, both.token));
    expect(preview.inserted).toEqual({ transactions: 600, transfers: 1 });
    const committed = await p(
      "/ledger-replacements",
      { ...big, digest: preview.digest },
      both.token,
      "rep-600",
    );
    expect([committed.status, (await committed.json()).data.affected]).toEqual([200, 601]);
    expect([
      q("SELECT count(*) n FROM transactions"),
      q("SELECT count(*) n FROM transfers"),
    ]).toEqual([{ n: 600 }, { n: 1 }]);
  });
});

describe("hardening, OpenAPI, rate limits, metadata, audit & legacy timestamps", () => {
  test("OpenAPI, 405 method enforcement, status filters, 413 problem contract & problem()", async () => {
    const spec = await j(g("/openapi.json"));
    expect(spec.paths["/api/v1/financial-preferences"].post).toBeUndefined();
    expect(spec.paths["/api/v1/financial-preferences/{id}"]).toBeUndefined();
    expect(
      spec.paths["/api/v1/ledger-replacements"].post.requestBody.content["application/json"].schema
        .properties.transactions.maxItems,
    ).toBe(20_000);
    const pNames = (path: string, m: string) =>
      spec.paths[path][m].parameters.map((x: { name: string }) => x.name).sort();
    expect(pNames("/api/v1/analyses/{id}", "patch")).toEqual(
      expect.arrayContaining(["id", "If-Match", "Idempotency-Key"]),
    );
    expect(pNames("/api/v1/balance-anchors", "get")).toEqual(
      sc("account currency cursor endDate limit startDate total"),
    );
    expect(pNames("/api/v1/account-classifications", "get")).toEqual(
      sc("account cursor includeInNetWorth limit status total type"),
    );
    const documented = Object.entries(spec.paths)
      .flatMap(([path, ms]) => Object.keys(ms as object).map((m) => `${m.toUpperCase()} ${path}`))
      .sort();
    const actual = [
      ...new Set(
        app.routes
          .filter((r) => r.path.startsWith("/api/v1/") && r.method !== "ALL")
          .map((r) => `${r.method} ${r.path.replace(/:([^/]+)/g, "{$1}")}`),
      ),
    ].sort();
    expect(documented).toEqual(actual);

    const k = await key(sc("transactions:read analyses:read units:read recurring-expenses:read"));
    for (const [path, method, allow] of [
      ["/me", "POST", "GET"],
      ["/units/id/commit", "GET", "POST"],
      ["/summaries/cash-flow", "POST", "GET"],
      ["/financial-preferences", "POST", "GET, PUT, PATCH, DELETE"],
      ["/transactions/aggregate", "POST", "GET"],
    ]) {
      const r = await req(`/api/v1${path}`, method, undefined, k.token);
      expect([r.status, r.headers.get("Allow")]).toEqual([405, allow]);
      await eq(req(`/api/v1${path}`, method), 401);
    }
    await eq(req("/api/v1/unknown", "POST", undefined, k.token), 404);
    for (const res of ["transactions", "analyses"])
      await eq(g(`/${res}?status=active`, k.token), 400);
    for (const res of ["units", "recurring-expenses"])
      await eq(g(`/${res}?status=active`, k.token), 200);

    const bindings = {
      ...env,
      CF_ACCESS_TEAM_DOMAIN: "access.test",
      CF_ACCESS_AUD: "fixture",
      ENVIRONMENT: "production",
      BUILD_SHA: "fixture",
    };
    for (const path of ["/api/v1", "/api/v1/transactions"]) {
      const r = await workerApp.request(
        `https://noheir.test${path}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(8 * 1024 * 1024 + 1),
          },
          body: "{}",
        },
        bindings,
      );
      expect([r.status, (await r.json()).code]).toEqual([413, "request_body_too_large"]);
    }
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = {
      req: { method: "GET", path: "/api/v1/products" },
      header: () => {},
      json: (b: unknown, s: number) => new Response(JSON.stringify(b), { status: s }),
    };
    beginApiRequest(c as Parameters<typeof problem>[0]);
    const pRes = problem(c as Parameters<typeof problem>[0], new RangeError("Invalid time value"));
    expect([pRes.status, (await pRes.json()).code]).toEqual([500, "internal_error"]);
    expect(errSpy).toHaveBeenCalledOnce();
    errSpy.mockRestore();
  });

  test("rate limits, metadata independent facets & audit cursor pagination beyond 500 events", async () => {
    const k1 = await key([
      ...rw("transactions"),
      "transfers:read",
      ...rw("account-classifications"),
      ...rw("balance-anchors"),
    ]);
    const ins = sqlite.prepare(
      "INSERT INTO transactions(id,user_id,date,year,month,day,type,primary_category,secondary_category,tertiary_category,amount_cents,account,currency,tags) VALUES(?,'owner','2026-01-01',2026,1,1,'expense','Food','Dining','Meals',100,?,'CNY',?)",
    );
    for (let i = 0; i < 600; i++)
      ins.run(`facet-${i}`, `Bank-${i % 30}`, JSON.stringify([`tag-${Math.floor(i / 30)}`]));
    await p(
      "/account-classifications",
      { accountName: "OnlyClassified", type: "financial" },
      k1.token,
    );
    await p(
      "/balance-anchors",
      { accountName: "OnlyAnchored", currency: "USD", date: "2025-12-31", balanceCents: 123_400 },
      k1.token,
    );

    const mTx = await jd(g("/metadata?sources=transactions", k1.token));
    expect([mTx.accounts.length, mTx.tags.length, mTx.categoryPaths]).toEqual([
      30,
      20,
      [["Food", "Dining", "Meals"]],
    ]);
    const mAll = await j(g("/metadata", k1.token));
    expect(mAll.meta.sources).toEqual(
      sc("transactions transfers account-classifications balance-anchors"),
    );
    expect(mAll.data.accounts).toContain("OnlyClassified");
    expect(await jd(g("/metadata?sources=balance-anchors", k1.token))).toEqual({
      years: [2025],
      currencies: ["USD"],
      accounts: ["OnlyAnchored"],
      categoryPaths: [],
      tags: [],
    });
    await eq(g("/metadata?sources=products", k1.token), 400);
    await eq(g("/metadata", (await key(["products:read"])).token), 403);

    const a1 = await key(["products:write", "products:delete", "audit:read"]);
    const a2 = await key(["audit:read"]);
    const cur = encodeURIComponent((await j(g("/audit-events?limit=1", a1.token))).meta.nextCursor);
    await eq(g(`/audit-events?limit=1&cursor=${cur}`, a2.token), 400);
    await eq(g(`/audit-events?limit=2&cursor=${cur}`, a1.token), 400);
    await key(["transactions:read"]);
    await eq(g(`/audit-events?limit=1&cursor=${cur}`, a1.token), 409);

    ex("DELETE FROM api_audit");
    const seed = sqlite.prepare(
      "INSERT INTO api_audit(id,owner_id,actor_kind,request_id,operation,resource,resource_id,created_at) VALUES(?,'owner','human','fx','fx','products','hist',?)",
    );
    for (let i = 0; i < 500; i++) seed.run(`z-${String(i).padStart(4, "0")}`, Date.now());
    const creates = await Promise.all(
      Array.from({ length: 4 }, () =>
        p("/products", { name: "Audited", currency: "CNY" }, a1.token, "ac"),
      ),
    );
    const pid = (await creates[0]!.json()).data.id;
    await Promise.all(Array.from({ length: 4 }, () => dl(`/products/${pid}`, a1.token, 1, "ad")));
    const f1 = await j(g("/audit-events?limit=500", a1.token));
    const f2 = await j(
      g(`/audit-events?limit=500&cursor=${encodeURIComponent(f1.meta.nextCursor)}`, a1.token),
    );
    expect(
      [...f1.data, ...f2.data].filter((e: { resourceId: string }) => e.resourceId === pid),
    ).toHaveLength(2);

    const rl = await key(["transactions:read"]);
    for (let i = 0; i < 120; i++) await eq(g("/me", rl.token), 200);
    const denied = await g("/me", rl.token);
    expect([denied.status, Boolean(denied.headers.get("Retry-After"))]).toEqual([429, true]);
    const rl2 = await key(["transactions:read"]);
    ex(
      "UPDATE api_rate_limits SET count=600 WHERE subject='owner:owner' AND budget='requests' AND window_start=?",
      Math.floor(Date.now() / 60000) * 60000,
    );
    await eq(g("/me", rl2.token), 429);
    ex("UPDATE api_rate_limits SET window_start=window_start-60000");
    for (let i = 0; i < 20; i++) await eq(g("/transactions/aggregate", rl2.token), 200);
    await eq(g("/transactions/aggregate", rl2.token), 429);
  });

  test("legacy MCP ISO-text timestamps & 0011/0014 migration safety", async () => {
    const legacyIso = "2026-04-07T08:00:00.000Z";
    const pid = "11111111-1111-4111-8111-111111111111";
    const uid = "22222222-2222-4222-8222-222222222222";
    sqlite.exec(`
      INSERT INTO financial_products(id,user_id,name,currency,version,is_archived,created_at,updated_at) VALUES('${pid}','owner','Legacy Fund','CNY',1,0,'${legacyIso}','${legacyIso}');
      INSERT INTO capital_units(id,user_id,unit_code,amount_cents,currency,status,version,product_id,created_at,updated_at) VALUES('${uid}','owner','LEG1',100000,'CNY','已成立',1,'${pid}','${legacyIso}','${legacyIso}');
    `);
    const k = await key([
      ...rw("products"),
      "units:read",
      "units:commit",
      "contribution-logs:read",
    ]);
    for (const path of [
      "/products",
      "/units?limit=2",
      "/summaries/portfolio?currency=CNY",
      `/units/${uid}`,
      `/units/${uid}/preflight`,
    ]) {
      const b = await jd(g(path, k.token));
      expect((Array.isArray(b) ? b[0] : (b.unit ?? b)).createdAt).toBe(legacyIso);
    }
    await eq(pa(`/products/${pid}`, { name: "Renamed" }, k.token, 1), 200);

    const dir = new URL("../db/migrations/", import.meta.url);
    const seedHistorical = (settings: Record<string, unknown>, currencies = ["人民币"]) => {
      const db = new Database(":memory:");
      db.exec("PRAGMA foreign_keys=ON");
      for (const n of readdirSync(dir)
        .filter((f) => f.endsWith(".sql") && f < "0011")
        .sort())
        db.exec(readFileSync(new URL(n, dir), "utf8"));
      db.exec(
        "INSERT INTO users(id,email,provider_account_id) VALUES('old','old@test','old-google')",
      );
      for (const cur of currencies)
        db.prepare(
          "INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,tertiary_category,amount_cents,type,account,currency) VALUES(?,'old','2026-01-01',2026,1,1,'Salary','Work',100,'income','Bank',?)",
        ).run(crypto.randomUUID(), cur);
      db.prepare("INSERT INTO settings(owner_id,settings) VALUES('old',?)").run(
        JSON.stringify(settings),
      );
      return db;
    };
    const ok = seedHistorical({
      site_theme: "dark",
      ai_config: { apiKey: "discard" },
      account_types: [{ accountName: "Bank", type: "debit" }],
      balance_anchors: [{ accountName: "Bank", date: "2026-01-01", balance: 123.45 }],
      savings_rate_target: 42,
      expected_return_rate: 5,
      min_return_rate: 2,
      max_return_rate: 9,
      active_income_categories: ["Work"],
      fixed_expense_categories: ["Rent"],
    });
    ok.exec(readFileSync(new URL("0011_scoped_api.sql", dir), "utf8"));
    ok.exec(readFileSync(new URL("0014_account_management.sql", dir), "utf8"));
    expect(
      ok
        .prepare(
          "SELECT status,include_in_net_worth,is_unit_mirrored,note FROM account_classifications WHERE user_id='old'",
        )
        .get(),
    ).toEqual({ status: "active", include_in_net_worth: 1, is_unit_mirrored: 0, note: null });
    expect(ok.prepare("SELECT balance_cents,currency FROM balance_anchors").get()).toEqual({
      balance_cents: 12345,
      currency: "CNY",
    });
    expect(
      JSON.parse(
        (ok.prepare("SELECT settings FROM settings").get() as { settings: string }).settings,
      ),
    ).toEqual({ site_theme: "dark" });
    ok.close();

    for (const cfg of [
      { savings_rate_target: null },
      { expected_return_rate: true },
      { min_return_rate: "2" },
      { balance_anchors: [{ accountName: "Bank", date: "2026-01-01", balance: 100 }] },
    ]) {
      const bad = seedHistorical(cfg, ["人民币", "美元"]);
      expect(() =>
        bad.transaction(() =>
          bad.exec(readFileSync(new URL("0011_scoped_api.sql", dir), "utf8")),
        )(),
      ).toThrow();
      bad.close();
    }
  });
});

describe("account management, bidirectional balances, reconcile & balance sheet", () => {
  test("filters, batch upserts, bidirectional balances, reconcile & per-currency balance sheet", async () => {
    const k = await key([
      ...rw("transactions"),
      ...rw("transfers"),
      ...rw("account-classifications"),
      ...rw("balance-anchors"),
    ]);
    const anchorOnly = await key(["transactions:read", "transfers:read", ...rw("balance-anchors")]);

    const b1 = await jd(
      p(
        "/account-classifications/batch",
        {
          items: [
            cls("BankMain", "debit", { isUnitMirrored: false, note: "主卡" }),
            cls("CreditOwed", "credit"),
            cls("CreditOverpaid", "credit"),
            cls("FundAccount", "financial", { isUnitMirrored: true }),
            cls("UnvestedRSU", "financial", { includeInNetWorth: false, note: "未归属" }),
            cls("ArchivedBank", "debit", { status: "archived" }),
          ],
        },
        k.token,
      ),
    );
    expect(b1).toMatchObject({ created: 6, updated: 0 });
    expect(
      await jd(
        p(
          "/account-classifications/batch",
          { items: [{ accountName: "BankMain", type: "debit", note: "updated" }] },
          k.token,
        ),
      ),
    ).toMatchObject({ created: 0, updated: 1 });
    await eq(
      p(
        "/account-classifications/batch",
        {
          items: [
            { accountName: "Dup", type: "debit" },
            { accountName: "Dup", type: "credit" },
          ],
        },
        k.token,
      ),
      400,
    );
    expect(
      (await jd(g("/account-classifications?status=archived", k.token))).map(
        (r: { accountName: string }) => r.accountName,
      ),
    ).toEqual(["ArchivedBank"]);
    expect(await jd(g("/account-classifications?includeInNetWorth=false", k.token))).toHaveLength(
      1,
    );
    await eq(g("/account-classifications?currency=CNY", k.token), 400);

    await p(
      "/balance-anchors/batch",
      {
        items: [
          anc("BankMain", 500_000),
          anc("CreditOwed", -80_000),
          anc("CreditOverpaid", 10_000),
          anc("FundAccount", 300_000),
          anc("ArchivedBank", 999_000),
          anc("UnvestedRSU", 23_800_000, "USD"),
        ],
      },
      k.token,
    );
    expect(
      await jd(
        g(
          "/balance-anchors?account=UnvestedRSU&currency=USD&startDate=2026-12-01&endDate=2026-12-15",
          k.token,
        ),
      ),
    ).toHaveLength(1);
    await eq(g("/balance-anchors?tag=foo", k.token), 400);

    await p(
      "/transactions/batch",
      {
        items: [
          { ...tx, date: "2026-12-10", account: "BankMain", type: "expense", amountCents: 20_000 },
          { ...tx, date: "2026-12-11", account: "BankMain", type: "income", amountCents: 50_000 },
          {
            ...tx,
            date: "2026-12-09",
            account: "UnknownAcct",
            type: "expense",
            amountCents: 1_000,
          },
        ],
      },
      k.token,
    );
    await p(
      "/transfers",
      {
        date: "2026-12-10",
        account: "BankMain",
        currency: "CNY",
        tags: [],
        inflowAmountCents: 10_000,
        outflowAmountCents: 0,
      },
      k.token,
    );
    const bal = (qs: string) => jd(g(`/accounts/balances?${qs}`, k.token));
    for (const [qs, expectedObj] of [
      [
        "asOf=2026-12-10&account=BankMain",
        { reconstructedBalanceCents: 500_000, direction: "exact" },
      ],
      [
        "asOf=2026-12-11&account=BankMain",
        { reconstructedBalanceCents: 550_000, direction: "forward" },
      ],
      [
        "asOf=2026-12-09&account=BankMain",
        { reconstructedBalanceCents: 510_000, direction: "backward" },
      ],
      [
        "asOf=2026-12-10&account=UnknownAcct",
        { reconstructedBalanceCents: null, status: "unknown" },
      ],
    ] as const)
      expect((await bal(qs))[0]).toMatchObject(expectedObj);
    expect(
      (await bal("asOf=2026-12-10&includeArchived=true")).some(
        (r: { account: string }) => r.account === "ArchivedBank",
      ),
    ).toBe(true);

    const bs = await jd(g("/summaries/balance-sheet?asOf=2026-12-10", k.token));
    const cny = bs.find((d: { currency: string }) => d.currency === "CNY");
    const usd = bs.find((d: { currency: string }) => d.currency === "USD");
    expect(cny).toMatchObject({
      totalAssetsCents: 810_000,
      totalLiabilitiesCents: 80_000,
      netWorthCents: 730_000,
      unitMirroredAssetsCents: 300_000,
      knownCount: 4,
      unknownCount: 1,
      archivedCount: 1,
    });
    expect(cny.byType.credit).toEqual({
      assetsCents: 10_000,
      liabilitiesCents: 80_000,
      netCents: -70_000,
      knownCount: 2,
      unknownCount: 0,
    });
    expect(usd.excludedTrackedAssets).toMatchObject({
      totalCents: 23_800_000,
      knownCount: 1,
      unknownCount: 0,
    });

    const rec = (over: Record<string, unknown>, tok = k.token) =>
      p(
        "/accounts/reconcile",
        { accountName: "Wallet", currency: "CNY", mode: "adjust_and_anchor", ...over },
        tok,
      );
    expect(await jd(rec({ date: "2026-12-01", actualBalanceCents: 100_000 }))).toMatchObject({
      transactionId: null,
      deltaCents: null,
    });
    await eq(rec({ date: "2026-12-05", actualBalanceCents: 105_000 }, anchorOnly.token), 403);
    const txSel = sqlite.prepare(
      "SELECT type,primary_category,secondary_category,tertiary_category,amount_cents,note FROM transactions WHERE id=?",
    );
    const gain = await jd(
      rec({ date: "2026-12-05", actualBalanceCents: 105_000, note: "利息补差" }),
    );
    expect(txSel.get(gain.transactionId)).toEqual({
      type: "income",
      primary_category: "余额调整",
      secondary_category: "投资收入",
      tertiary_category: "对账收入",
      amount_cents: 5_000,
      note: "利息补差",
    });
    const loss = await jd(rec({ date: "2026-12-10", actualBalanceCents: 102_000 }));
    expect(txSel.get(loss.transactionId)).toMatchObject({
      type: "expense",
      primary_category: "余额调整",
      secondary_category: "系统支出",
      tertiary_category: "对账支出",
      amount_cents: 3_000,
    });
    const beforeCount = (q("SELECT count(*) n FROM transactions") as { n: number }).n;
    expect(
      await jd(
        rec(
          { date: "2026-12-10", actualBalanceCents: 108_000, mode: "anchor_only" },
          anchorOnly.token,
        ),
      ),
    ).toMatchObject({ transactionId: null, reconstructedBalanceCents: 102_000, deltaCents: 6_000 });
    expect(q("SELECT count(*) n FROM transactions")).toEqual({ n: beforeCount });
  });

  test("key pause/resume kill switch, human audit viewer, full-site summaries & data export", async () => {
    const k = await key([
      ...rw("transactions"),
      ...rw("transfers"),
      ...rw("products"),
      ...rw("units"),
      ...rw("account-classifications"),
      ...rw("balance-anchors"),
      ...rw("financial-preferences"),
      ...sc("contribution-logs:read data:export"),
    ]);

    await eq(h(`/api-keys/${k.id}/pause`, "POST"), 200);
    const pausedRes = await g("/me", k.token);
    expect([pausedRes.status, (await pausedRes.json()).code]).toEqual([403, "key_paused"]);
    expect((await jd(h("/api-keys")))[0].pausedAt).toBeTruthy();

    await eq(h(`/api-keys/${k.id}/resume`, "POST"), 200);
    await eq(g("/me", k.token), 200);
    await eq(h("/api-keys/missing/pause", "POST"), 404);

    const prod = await jd(
      p("/products", { name: "Cash+", currency: "CNY", lockPeriodDays: 30 }, k.token),
    );
    const u = await jd(
      p(
        "/units",
        { ...baseUnit, status: "已成立", productId: prod.id, startDate: "2024-06-01" },
        k.token,
      ),
    );
    const uLater = await jd(
      p(
        "/units",
        {
          ...baseUnit,
          unitCode: "U2",
          status: "已成立",
          productId: prod.id,
          startDate: "2099-05-01",
        },
        k.token,
      ),
    );
    const uSooner = await jd(
      p(
        "/units",
        {
          ...baseUnit,
          unitCode: "U3",
          status: "已成立",
          productId: prod.id,
          startDate: "2099-02-01",
        },
        k.token,
      ),
    );
    await jd(
      p(
        "/units",
        {
          ...baseUnit,
          unitCode: "U4",
          status: "已归档",
          productId: prod.id,
          startDate: "2099-01-01",
        },
        k.token,
      ),
    );
    await eq(
      pa(
        "/financial-preferences",
        {
          fixedExpenseCategories: ["大额支出", "生活缴费", "日常支出"],
          activeIncomeCategories: ["薪资收入"],
        },
        k.token,
        0,
      ),
      200,
    );
    await p(
      "/transactions/batch",
      {
        items: [
          {
            ...tx,
            date: "2026-06-01",
            type: "income",
            primaryCategory: "日常收入",
            secondaryCategory: "薪资收入",
            tertiaryCategory: "工资",
            amountCents: 100_000,
            account: "ActiveAnchored",
          },
          {
            ...tx,
            date: "2026-06-02",
            type: "expense",
            primaryCategory: "日常支出",
            secondaryCategory: "大额支出",
            tertiaryCategory: "房贷房租",
            amountCents: 30_000,
            account: "ActiveUnanchored",
          },
          {
            ...tx,
            date: "2026-06-03",
            type: "expense",
            primaryCategory: "日常支出",
            secondaryCategory: "生活缴费",
            tertiaryCategory: "通信费",
            amountCents: 5_000,
            account: "ArchivedCard",
          },
          {
            ...tx,
            date: "2026-06-04",
            type: "expense",
            primaryCategory: "日常支出",
            secondaryCategory: null,
            tertiaryCategory: "Lunch",
            amountCents: 0,
            account: "ArchivedUnclassified",
          },
          {
            ...tx,
            date: "2026-06-05",
            type: "expense",
            primaryCategory: "日常支出",
            secondaryCategory: "日常吃喝",
            tertiaryCategory: "吃饭",
            amountCents: 10_000,
            account: "ActiveUnclassified",
          },
        ],
      },
      k.token,
    );
    await eq(p("/account-classifications", cls("ActiveAnchored", "debit"), k.token), 201);
    await eq(p("/account-classifications", cls("ActiveUnanchored", "debit"), k.token), 201);
    await eq(
      p("/account-classifications", cls("ActiveUnclassified", "unclassified"), k.token),
      201,
    );
    await eq(
      p("/account-classifications", cls("ArchivedCard", "debit", { status: "archived" }), k.token),
      201,
    );
    await eq(
      p(
        "/account-classifications",
        cls("ArchivedUnclassified", "unclassified", { status: "archived" }),
        k.token,
      ),
      201,
    );
    await eq(p("/balance-anchors", anc("ActiveAnchored", 100_000), k.token), 201);

    const gd = (path: string) => jd(g(path, k.token));
    expect((await gd("/summaries/yearly?year=2026")).totals.income).toBe(100_000);
    expect((await gd("/summaries/categories?year=2026&month=6")).categories).toHaveLength(5);
    expect((await gd("/summaries/accounts?year=2026")).accounts.length).toBeGreaterThan(0);
    expect((await gd("/summaries/flow?year=2026")).account_to_category.length).toBeGreaterThan(0);
    const health = await gd("/summaries/financial-health?year=2026");
    expect(health).toMatchObject({
      maxScore: 100,
      dimensions: {
        rigidity: {
          details: { fixedExpenseAmount: 350, fixedExpenseRatio: 0.35 },
        },
      },
    });
    const liq = await gd("/summaries/liquidity?currency=CNY");
    expect([
      liq.summary.total_count,
      liq.summary.availability.available_now.count,
      liq.upcoming.map((item: { id: string }) => item.id),
    ]).toEqual([4, 1, [uSooner.id, uLater.id]]);
    expect(
      liq.upcoming.every((item: { daysUntilAvailable: number }) => item.daysUntilAvailable >= 0),
    ).toBe(true);
    const qual = await gd("/summaries/quality?year=2026");
    expect(qual).toMatchObject({
      transactionCount: 5,
      zeroAmountCount: 1,
      missingSecondaryCount: 1,
      unclassifiedAccounts: ["ActiveUnclassified"],
      unanchoredAccounts: [
        { account: "ActiveUnanchored", currency: "CNY" },
        { account: "ActiveUnclassified", currency: "CNY" },
      ],
    });
    expect(qual.unmappedTertiaryCategories).toContain("Lunch");
    expect((await gd(`/summaries/contribution-logs?unitId=${u.id}`)).logCount).toBe(1);

    const exp = await gd("/data/export");
    expect([exp.transactions.length, exp.products.length, exp.units.length]).toEqual([5, 1, 4]);
    expect(exp).not.toHaveProperty("apiKeys");
    await eq(g("/data/export", (await key(["transactions:read"])).token), 403);

    expect(
      (await jd(h(`/audit-events?actorKind=apiKey&keyId=${k.id}&resource=products`))).length,
    ).toBeGreaterThan(0);
    await eq(h("/audit-events", "GET", undefined, k.token), 401);
    await h(`/api-keys/${k.id}/revoke`, "POST");
    await eq(h(`/api-keys/${k.id}/pause`, "POST"), 409);
    const latestAudit = await jd(h("/audit-events?limit=1"));
    expect(latestAudit[0]).toMatchObject({ operation: "api-keys.revoke", resourceId: k.id });
  });
});
