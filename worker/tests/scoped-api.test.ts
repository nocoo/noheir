import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import workerApp, { type AppEnv } from "../src/index";
import { beginApiRequest, createHumanApi, createMachineApi, problem } from "../src/scoped-api";
import { createD1Harness } from "./d1-harness";

let sqlite: Database.Database;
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
const get = (p: string, t?: string) => req(p, "GET", undefined, t);
const post = (
  p: string,
  b: unknown,
  t: string,
  idem = crypto.randomUUID(),
  extra: Record<string, string> = {},
) => req(p, "POST", b, t, { "Idempotency-Key": idem, ...extra });
const patch = (p: string, b: unknown, t: string, ver: number, idem = crypto.randomUUID()) =>
  req(p, "PATCH", b, t, { "If-Match": `"${ver}"`, "Idempotency-Key": idem });
const del = (p: string, t: string, ver: number, idem = crypto.randomUUID()) =>
  req(p, "DELETE", undefined, t, { "If-Match": `"${ver}"`, "Idempotency-Key": idem });
const j = async (p: Promise<Response>) => (await p).json();
const st = async (p: Promise<Response>) => (await p).status;

async function key(scopes: string[], days = 90) {
  const res = await req("/api/api-keys", "POST", { label: "Test", scopes, expiresInDays: days });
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
    expect(JSON.stringify(sqlite.prepare("SELECT * FROM api_keys").get())).not.toContain(
      issued.token,
    );
    expect(JSON.stringify(await j(get("/api/api-keys")))).not.toContain(issued.token);
    expect(await st(get("/api/v1/me", issued.token))).toBe(200);

    for (const scopes of [
      [],
      ["*"],
      ["settings:read"],
      ["keys:write"],
      ["transactions:read", "transactions:read"],
    ])
      expect(await st(req("/api/api-keys", "POST", { label: "Bad", scopes }))).toBe(400);
    expect(
      await st(
        req("/api/api-keys", "POST", {
          label: "Bad",
          scopes: ["transactions:read"],
          expiresInDays: 366,
        }),
      ),
    ).toBe(400);

    expect(await st(get("/api/v1/transactions"))).toBe(401);
    expect(await st(get("/api/v1/transactions", "nhk_invalid"))).toBe(401);
    sqlite.prepare("UPDATE api_keys SET expires_at = 0 WHERE id = ?").run(issued.id);
    expect(await st(get("/api/v1/me", issued.token))).toBe(401);
    sqlite
      .prepare("UPDATE api_keys SET expires_at = ?, scopes = ? WHERE id = ?")
      .run(Date.now() + 86400000, '["admin"]', issued.id);
    expect(await st(get("/api/v1/me", issued.token))).toBe(401);
    await req(`/api/api-keys/${issued.id}`, "DELETE");
    expect(await st(get("/api/v1/me", issued.token))).toBe(401);
  });
});

describe("financial writes, idempotency, If-Match & pagination", () => {
  test("write isolation, concurrent idempotency, validation, If-Match & owner hiding", async () => {
    const w = await key(["transactions:write"]);
    const r1 = await post("/api/v1/transactions", tx, w.token, "write-1");
    expect(r1.status).toBe(201);
    const created = (await r1.json()).data;
    expect(Object.keys(created).sort()).toEqual(["affected", "id", "version"]);
    expect(await st(get("/api/v1/transactions", w.token))).toBe(403);
    expect(await st(del(`/api/v1/transactions/${created.id}`, w.token, 1, "del-1"))).toBe(403);
    expect(await st(get("/api/v1/api-keys", w.token))).toBe(404);
    expect(await st(get("/api/v1/settings", w.token))).toBe(404);

    for (const body of [
      { ...tx, userId: "other" },
      { ...tx, date: "2026-02-31" },
      { ...tx, amountCents: Number.MAX_SAFE_INTEGER + 1 },
      { ...tx, currency: "人民币" },
      { ...tx, tags: "[]" },
    ])
      expect(await st(post("/api/v1/transactions", body, w.token))).toBe(400);
    expect(await st(req("/api/v1/transactions", "POST", tx, w.token))).toBe(428);

    const rw = await key(["transactions:write", "transactions:read"]);
    const concurrent = await Promise.all(
      [1, 2].map(() => post("/api/v1/transactions", tx, rw.token, "retry")),
    );
    expect(concurrent.map((r) => r.status)).toEqual([201, 201]);
    const receipts = await Promise.all(concurrent.map((r) => r.json()));
    expect(receipts[0].data).toEqual(receipts[1].data);
    expect(sqlite.prepare("SELECT count(*) n FROM transactions").get()).toEqual({ n: 2 });
    expect(
      await st(post("/api/v1/transactions", { ...tx, amountCents: 12 }, rw.token, "retry")),
    ).toBe(409);

    const txPath = `/api/v1/transactions/${receipts[0].data.id}`;
    expect(
      await st(req(txPath, "PATCH", { note: "new" }, rw.token, { "Idempotency-Key": "no-etag" })),
    ).toBe(428);
    for (let i = 0; i < 2; i++)
      expect(await st(patch(txPath, { note: "new" }, rw.token, 1, "upd"))).toBe(200);
    expect(await st(patch(txPath, { note: "stale" }, rw.token, 1, "stale"))).toBe(412);
    expect((await j(get(txPath, rw.token))).data.tags).toEqual(tx.tags);
    const stored = sqlite
      .prepare("SELECT created_at,updated_at FROM transactions WHERE id=?")
      .get(receipts[0].data.id) as { created_at: number; updated_at: number };
    expect(stored.created_at).toBeLessThan(1e11);
    expect(stored.updated_at).toBeLessThan(1e11);
    sqlite.prepare("UPDATE transactions SET user_id='other' WHERE id=?").run(receipts[0].data.id);
    expect(await st(get(txPath, rw.token))).toBe(404);
  });

  test("pagination, CJK cursors, exact tags, currency aggregates & dataset_changed", async () => {
    const k = await key(["transactions:read", "transactions:write"]);
    for (let i = 0; i < 3; i++)
      await post(
        "/api/v1/transactions",
        { ...tx, currency: i === 2 ? "USD" : "CNY" },
        k.token,
        `row-${i}`,
      );
    const p1 = await j(get("/api/v1/transactions?limit=2&total=true", k.token));
    expect(p1.data).toHaveLength(2);
    expect(p1.meta).toMatchObject({ total: 3, hasMore: true });
    const nextUrl = `/api/v1/transactions?limit=2&total=true&cursor=${encodeURIComponent(p1.meta.nextCursor)}`;
    expect((await j(get(nextUrl, k.token))).data).toHaveLength(1);
    expect((await j(get("/api/v1/transactions?tag=a%25b", k.token))).data).toHaveLength(3);
    expect(
      (await j(get("/api/v1/transactions/aggregate", k.token))).data
        .map((r: { currency: string }) => r.currency)
        .sort(),
    ).toEqual(["CNY", "USD"]);
    await post("/api/v1/transactions", tx, k.token, "changed");
    expect(await st(get(nextUrl, k.token))).toBe(409);

    for (let i = 0; i < 2; i++)
      await post(
        "/api/v1/transactions",
        { ...tx, account: "招商银行", tags: ["餐饮"] },
        k.token,
        `cjk-${i}`,
      );
    const cjkPath = `/api/v1/transactions?limit=1&account=${encodeURIComponent("招商银行")}&tag=${encodeURIComponent("餐饮")}`;
    const c1 = await j(get(cjkPath, k.token));
    const c2 = await get(`${cjkPath}&cursor=${encodeURIComponent(c1.meta.nextCursor)}`, k.token);
    expect(c2.status).toBe(200);
    expect((await c2.json()).data).toHaveLength(1);
  });
});

describe("typed finance resources, reports, units & replacements", () => {
  test("collection replacement validates first, preserves versions & rejects stale revisions", async () => {
    const init = await j(get("/api/account-classifications"));
    const put = (items: unknown[], rev: number) =>
      st(
        req("/api/account-classifications", "PUT", { items }, undefined, {
          "If-Match": `"${rev}"`,
        }),
      );
    expect(await put([{ accountName: "Bank", type: "debit" }], init.meta.dataRevision)).toBe(200);
    const l1 = await j(get("/api/account-classifications"));
    expect(
      await put(
        [
          { accountName: "Bank", type: "credit" },
          { accountName: "", type: "debit" },
        ],
        l1.meta.dataRevision,
      ),
    ).toBe(400);
    expect(await put([{ accountName: "Bank", type: "credit" }], l1.meta.dataRevision)).toBe(200);
    const l2 = await j(get("/api/account-classifications"));
    expect(l2.data[0].id).toBe(l1.data[0].id);
    expect(l2.data[0].version).toBe(l1.data[0].version + 1);
    expect(await put([], l1.meta.dataRevision)).toBe(412);
  });

  test("analyses: isolated revision, provenance, externalId receipts, immutable externalId & evidence scoping", async () => {
    const k = await key([
      "analyses:read",
      "analyses:write",
      "analyses:delete",
      "financial-preferences:read",
      "transactions:read",
      "transactions:write",
    ]);
    const wOnly = await key(["analyses:write"]);
    const r = { ...baseReport, externalId: "oct-2026", author: "External", model: "Label" };
    const created = (await j(post("/api/v1/analyses", r, k.token, "rep-1"))).data;
    expect((await j(get("/api/v1/financial-preferences", k.token))).meta.dataRevision).toBe(0);
    const list = await j(
      get(
        "/api/v1/analyses?currency=CNY&startDate=2026-10-15&endDate=2026-11-01&q=Report",
        k.token,
      ),
    );
    expect(list.data).toHaveLength(1);
    expect(list.meta.dataRevision).toBe(1);
    expect(list.data[0].createdBy).toEqual({ kind: "apiKey", keyId: k.id });
    expect(
      await st(post("/api/v1/analyses", { ...baseReport, periodEnd: "2026-09-30" }, k.token)),
    ).toBe(400);

    const aPath = `/api/v1/analyses/${created.id}`;
    expect((await j(post("/api/v1/analyses", r, k.token, "rep-2"))).data).toEqual(created);
    expect(await st(patch(aPath, { title: "After" }, k.token, 1))).toBe(200);
    expect(await st(patch(aPath, { periodEnd: "2026-09-01" }, k.token, 2))).toBe(400);
    expect(await st(patch(aPath, { externalId: "new" }, k.token, 2))).toBe(400);
    expect(await st(del(aPath, k.token, 2))).toBe(200);
    expect(await st(post("/api/v1/analyses", { ...r, title: "Diff" }, k.token))).toBe(409);
    expect((await j(post("/api/v1/analyses", r, k.token, "rep-3"))).data).toEqual(created);
    expect(sqlite.prepare("SELECT count(*) n FROM analyses").get()).toEqual({ n: 0 });

    const txRow = (await j(post("/api/v1/transactions", tx, k.token))).data;
    const ev = [{ resource: "transactions", ids: [txRow.id], dataRevision: 0 }];
    expect(await st(post("/api/v1/analyses", { ...baseReport, evidence: ev }, wOnly.token))).toBe(
      403,
    );
    expect(
      await st(
        post(
          "/api/v1/analyses",
          {
            ...baseReport,
            evidence: [{ resource: "transactions", ids: ["absent"], dataRevision: 0 }],
          },
          k.token,
        ),
      ),
    ).toBe(404);
    const withEv = (
      await j(post("/api/v1/analyses", { ...baseReport, externalId: null, evidence: ev }, k.token))
    ).data;
    expect(
      await st(patch(`/api/v1/analyses/${withEv.id}`, { externalId: "attach" }, k.token, 1)),
    ).toBe(400);
    sqlite.prepare("UPDATE transactions SET user_id='other' WHERE id=?").run(txRow.id);
    expect(await st(patch(`/api/v1/analyses/${withEv.id}`, { evidence: ev }, k.token, 1))).toBe(
      404,
    );
    sqlite.prepare("DELETE FROM transactions WHERE id=?").run(txRow.id);
    expect(
      await st(patch(`/api/v1/analyses/${withEv.id}`, { title: "Title Only" }, wOnly.token, 1)),
    ).toBe(200);
  });

  test("units: creation logs, machine patch guards, no-op commit reject & swap race CAS", async () => {
    const k = await key([
      "products:read",
      "products:write",
      "units:read",
      "units:write",
      "units:commit",
      "contribution-logs:read",
    ]);
    const prod = (await j(post("/api/v1/products", { name: "Fund", currency: "CNY" }, k.token)))
      .data;
    const est = (
      await j(
        post(
          "/api/v1/units",
          {
            ...baseUnit,
            status: "已成立",
            productId: prod.id,
            startDate: "2026-10-01",
            endDate: "2027-10-01",
          },
          k.token,
        ),
      )
    ).data;
    expect((await j(get(`/api/v1/units/${est.id}`, k.token))).data.endDate).toBeNull();
    const logs = (await j(get("/api/v1/contribution-logs", k.token))).data;
    expect(logs).toHaveLength(1);
    expect(logs[0].operationDate).toBe("2026-10-01");

    for (const amountCents of [10000, 10001]) {
      const r = await patch(`/api/v1/units/${est.id}`, { amountCents }, k.token, 0);
      expect(r.status).toBe(409);
      expect((await r.json()).code).toBe("unit_commit_required");
    }

    const a = (await j(post("/api/v1/units", { ...baseUnit, unitCode: "A" }, k.token))).data;
    const b = (await j(post("/api/v1/units", { ...baseUnit, unitCode: "B" }, k.token))).data;
    const pre = (await j(get(`/api/v1/units/${a.id}/preflight`, k.token))).data;
    const commitA = (ops: unknown[], idem: string) =>
      st(
        post(
          `/api/v1/units/${a.id}/commit`,
          { expected: pre.expected, operations: ops },
          k.token,
          idem,
          { "If-Match": '"1"' },
        ),
      );
    expect(await commitA([{ kind: "set_available_date", availableDate: null }], "noop")).toBe(400);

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
        sqlite.prepare("UPDATE capital_units SET unit_code='changed' WHERE id=?").run(b.id);
      }
      return origBatch(stmts);
    }) as typeof d1.batch;
    expect(await commitA([{ kind: "swap_unit_code", targetUnitId: b.id }], "swap-race")).toBe(412);
    expect(
      sqlite.prepare("SELECT count(*) n FROM api_idempotency WHERE value='swap-race'").get(),
    ).toEqual({ n: 0 });
  });

  test("ledger-replacements enforces scopes, preview digest, stale revision & >500 chunked rows", async () => {
    const txOnly = await key([
      "data:replace",
      "transactions:read",
      "transactions:write",
      "transactions:delete",
    ]);
    const payload = { year: 2026, transactions: [tx], expectedDataRevision: 0 };
    expect(
      await st(
        post("/api/v1/ledger-replacements/preview", { ...payload, transfers: [] }, txOnly.token),
      ),
    ).toBe(403);
    const p1 = await j(post("/api/v1/ledger-replacements/preview", payload, txOnly.token));
    expect(
      await st(
        post(
          "/api/v1/ledger-replacements",
          { ...payload, digest: p1.data.digest },
          txOnly.token,
          "rep-a",
        ),
      ),
    ).toBe(200);
    expect(
      await st(
        post(
          "/api/v1/ledger-replacements",
          { ...payload, digest: p1.data.digest },
          txOnly.token,
          "rep-b",
        ),
      ),
    ).toBe(412);

    const both = await key([
      "data:replace",
      "transactions:read",
      "transactions:write",
      "transactions:delete",
      "transfers:read",
      "transfers:write",
      "transfers:delete",
    ]);
    expect((await j(get("/api/v1/instructions"))).limits.replacementRows).toBe(20_000);
    const rev = (await j(get("/api/v1/transactions?limit=1", both.token))).meta.dataRevision;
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
    const preview = (await j(post("/api/v1/ledger-replacements/preview", big, both.token))).data;
    expect(preview.inserted).toEqual({ transactions: 600, transfers: 1 });
    const committed = await post(
      "/api/v1/ledger-replacements",
      { ...big, digest: preview.digest },
      both.token,
      "rep-600",
    );
    expect(committed.status).toBe(200);
    expect((await committed.json()).data.affected).toBe(601);
    expect(sqlite.prepare("SELECT count(*) n FROM transactions").get()).toEqual({ n: 600 });
    expect(sqlite.prepare("SELECT count(*) n FROM transfers").get()).toEqual({ n: 1 });
  });
});

describe("hardening, OpenAPI, rate limits, metadata, audit & legacy timestamps", () => {
  test("OpenAPI, 405 method enforcement, status filters, 413 problem contract & problem()", async () => {
    const spec = await j(get("/api/v1/openapi.json"));
    expect(spec.paths["/api/v1/financial-preferences"].post).toBeUndefined();
    expect(spec.paths["/api/v1/financial-preferences/{id}"]).toBeUndefined();
    expect(
      spec.paths["/api/v1/ledger-replacements"].post.requestBody.content["application/json"].schema
        .properties.transactions.maxItems,
    ).toBe(20_000);
    const paramNames = (p: string, m: string) =>
      spec.paths[p][m].parameters.map((x: { name: string }) => x.name).sort();
    expect(paramNames("/api/v1/analyses/{id}", "patch")).toEqual(
      expect.arrayContaining(["id", "If-Match", "Idempotency-Key"]),
    );
    expect(paramNames("/api/v1/balance-anchors", "get")).toEqual([
      "account",
      "currency",
      "cursor",
      "endDate",
      "limit",
      "startDate",
      "total",
    ]);
    expect(paramNames("/api/v1/account-classifications", "get")).toEqual([
      "account",
      "cursor",
      "includeInNetWorth",
      "limit",
      "status",
      "total",
      "type",
    ]);
    const documented = Object.entries(spec.paths)
      .flatMap(([p, ms]) => Object.keys(ms as object).map((m) => `${m.toUpperCase()} ${p}`))
      .sort();
    const actual = [
      ...new Set(
        app.routes
          .filter((r) => r.path.startsWith("/api/v1/") && r.method !== "ALL")
          .map((r) => `${r.method} ${r.path.replace(/:([^/]+)/g, "{$1}")}`),
      ),
    ].sort();
    expect(documented).toEqual(actual);

    const k = await key([
      "transactions:read",
      "analyses:read",
      "units:read",
      "recurring-expenses:read",
    ]);
    for (const [path, method, allow] of [
      ["/me", "POST", "GET"],
      ["/units/id/commit", "GET", "POST"],
      ["/summaries/cash-flow", "POST", "GET"],
      ["/financial-preferences", "POST", "GET, PUT, PATCH, DELETE"],
      ["/transactions/aggregate", "POST", "GET"],
    ]) {
      const r = await req(`/api/v1${path}`, method, undefined, k.token);
      expect(r.status).toBe(405);
      expect(r.headers.get("Allow")).toBe(allow);
      expect(await st(req(`/api/v1${path}`, method))).toBe(401);
    }
    expect(await st(req("/api/v1/unknown", "POST", undefined, k.token))).toBe(404);
    for (const res of ["transactions", "analyses"])
      expect(await st(get(`/api/v1/${res}?status=active`, k.token))).toBe(400);
    for (const res of ["units", "recurring-expenses"])
      expect(await st(get(`/api/v1/${res}?status=active`, k.token))).toBe(200);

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
      expect(r.status).toBe(413);
      expect((await r.json()).code).toBe("request_body_too_large");
    }
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = {
      req: { method: "GET", path: "/api/v1/products" },
      header: () => {},
      json: (b: unknown, s: number) => new Response(JSON.stringify(b), { status: s }),
    };
    beginApiRequest(c as Parameters<typeof problem>[0]);
    const pRes = problem(c as Parameters<typeof problem>[0], new RangeError("Invalid time value"));
    expect(pRes.status).toBe(500);
    expect((await pRes.json()).code).toBe("internal_error");
    expect(errSpy).toHaveBeenCalledOnce();
    errSpy.mockRestore();
  });

  test("rate limits, metadata independent facets & audit cursor pagination beyond 500 events", async () => {
    const k1 = await key([
      "transactions:read",
      "transactions:write",
      "transfers:read",
      "account-classifications:read",
      "account-classifications:write",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);
    const ins = sqlite.prepare(
      "INSERT INTO transactions(id,user_id,date,year,month,day,type,primary_category,secondary_category,tertiary_category,amount_cents,account,currency,tags) VALUES(?,'owner','2026-01-01',2026,1,1,'expense','Food','Dining','Meals',100,?,'CNY',?)",
    );
    for (let i = 0; i < 600; i++)
      ins.run(`facet-${i}`, `Bank-${i % 30}`, JSON.stringify([`tag-${Math.floor(i / 30)}`]));
    await post(
      "/api/v1/account-classifications",
      { accountName: "OnlyClassified", type: "financial" },
      k1.token,
    );
    await post(
      "/api/v1/balance-anchors",
      { accountName: "OnlyAnchored", currency: "USD", date: "2025-12-31", balanceCents: 123_400 },
      k1.token,
    );

    const mTx = await j(get("/api/v1/metadata?sources=transactions", k1.token));
    expect(mTx.data.accounts).toHaveLength(30);
    expect(mTx.data.tags).toHaveLength(20);
    expect(mTx.data.categoryPaths).toEqual([["Food", "Dining", "Meals"]]);
    const mAll = await j(get("/api/v1/metadata", k1.token));
    expect(mAll.meta.sources).toEqual([
      "transactions",
      "transfers",
      "account-classifications",
      "balance-anchors",
    ]);
    expect(mAll.data.accounts).toContain("OnlyClassified");
    expect((await j(get("/api/v1/metadata?sources=balance-anchors", k1.token))).data).toEqual({
      years: [2025],
      currencies: ["USD"],
      accounts: ["OnlyAnchored"],
      categoryPaths: [],
      tags: [],
    });
    expect(await st(get("/api/v1/metadata?sources=products", k1.token))).toBe(400);
    expect(await st(get("/api/v1/metadata", (await key(["products:read"])).token))).toBe(403);

    const a1 = await key(["products:write", "products:delete", "audit:read"]);
    const a2 = await key(["audit:read"]);
    const cur = encodeURIComponent(
      (await j(get("/api/v1/audit-events?limit=1", a1.token))).meta.nextCursor,
    );
    expect(await st(get(`/api/v1/audit-events?limit=1&cursor=${cur}`, a2.token))).toBe(400);
    expect(await st(get(`/api/v1/audit-events?limit=2&cursor=${cur}`, a1.token))).toBe(400);
    await key(["transactions:read"]);
    expect(await st(get(`/api/v1/audit-events?limit=1&cursor=${cur}`, a1.token))).toBe(409);

    sqlite.prepare("DELETE FROM api_audit").run();
    const seed = sqlite.prepare(
      "INSERT INTO api_audit(id,owner_id,actor_kind,request_id,operation,resource,resource_id,created_at) VALUES(?,'owner','human','fx','fx','products','hist',?)",
    );
    for (let i = 0; i < 500; i++) seed.run(`z-${String(i).padStart(4, "0")}`, Date.now());
    const creates = await Promise.all(
      Array.from({ length: 4 }, () =>
        post("/api/v1/products", { name: "Audited", currency: "CNY" }, a1.token, "ac"),
      ),
    );
    const pid = (await creates[0]!.json()).data.id;
    await Promise.all(
      Array.from({ length: 4 }, () => del(`/api/v1/products/${pid}`, a1.token, 1, "ad")),
    );
    const f1 = await j(get("/api/v1/audit-events?limit=500", a1.token));
    const f2 = await j(
      get(
        `/api/v1/audit-events?limit=500&cursor=${encodeURIComponent(f1.meta.nextCursor)}`,
        a1.token,
      ),
    );
    expect(
      [...f1.data, ...f2.data].filter((e: { resourceId: string }) => e.resourceId === pid),
    ).toHaveLength(2);

    const rl = await key(["transactions:read"]);
    for (let i = 0; i < 120; i++) expect(await st(get("/api/v1/me", rl.token))).toBe(200);
    const denied = await get("/api/v1/me", rl.token);
    expect(denied.status).toBe(429);
    expect(denied.headers.get("Retry-After")).toBeTruthy();
    const rl2 = await key(["transactions:read"]);
    sqlite
      .prepare(
        "UPDATE api_rate_limits SET count=600 WHERE subject='owner:owner' AND budget='requests' AND window_start=?",
      )
      .run(Math.floor(Date.now() / 60000) * 60000);
    expect(await st(get("/api/v1/me", rl2.token))).toBe(429);
    sqlite.prepare("UPDATE api_rate_limits SET window_start=window_start-60000").run();
    for (let i = 0; i < 20; i++)
      expect(await st(get("/api/v1/transactions/aggregate", rl2.token))).toBe(200);
    expect(await st(get("/api/v1/transactions/aggregate", rl2.token))).toBe(429);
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
      "products:read",
      "products:write",
      "units:read",
      "units:commit",
      "contribution-logs:read",
    ]);
    for (const p of [
      "/api/v1/products",
      "/api/v1/units?limit=2",
      "/api/v1/summaries/portfolio?currency=CNY",
      `/api/v1/units/${uid}`,
      `/api/v1/units/${uid}/preflight`,
    ]) {
      const b = await j(get(p, k.token));
      expect((Array.isArray(b.data) ? b.data[0] : (b.data.unit ?? b.data)).createdAt).toBe(
        legacyIso,
      );
    }
    expect(await st(patch(`/api/v1/products/${pid}`, { name: "Renamed" }, k.token, 1))).toBe(200);

    const dir = new URL("../db/migrations/", import.meta.url);
    const seedHistorical = (settings: Record<string, unknown>, currencies = ["人民币"]) => {
      const h = new Database(":memory:");
      h.pragma("foreign_keys=ON");
      for (const n of readdirSync(dir)
        .filter((f) => f.endsWith(".sql") && f < "0011")
        .sort())
        h.exec(readFileSync(new URL(n, dir), "utf8"));
      h.exec(
        "INSERT INTO users(id,email,provider_account_id) VALUES('old','old@test','old-google')",
      );
      for (const cur of currencies)
        h.prepare(
          "INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,tertiary_category,amount_cents,type,account,currency) VALUES(?,'old','2026-01-01',2026,1,1,'Salary','Work',100,'income','Bank',?)",
        ).run(crypto.randomUUID(), cur);
      h.prepare("INSERT INTO settings(owner_id,settings) VALUES('old',?)").run(
        JSON.stringify(settings),
      );
      return h;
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
      "transactions:read",
      "transactions:write",
      "transfers:read",
      "transfers:write",
      "account-classifications:read",
      "account-classifications:write",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);
    const anchorOnly = await key([
      "transactions:read",
      "transfers:read",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);

    const b1 = await j(
      post(
        "/api/v1/account-classifications/batch",
        {
          items: [
            {
              accountName: "BankMain",
              type: "debit",
              status: "active",
              includeInNetWorth: true,
              isUnitMirrored: false,
              note: "主卡",
            },
            {
              accountName: "CreditOwed",
              type: "credit",
              status: "active",
              includeInNetWorth: true,
            },
            {
              accountName: "CreditOverpaid",
              type: "credit",
              status: "active",
              includeInNetWorth: true,
            },
            {
              accountName: "FundAccount",
              type: "financial",
              status: "active",
              includeInNetWorth: true,
              isUnitMirrored: true,
            },
            {
              accountName: "UnvestedRSU",
              type: "financial",
              status: "active",
              includeInNetWorth: false,
              note: "未归属",
            },
            {
              accountName: "ArchivedBank",
              type: "debit",
              status: "archived",
              includeInNetWorth: true,
            },
          ],
        },
        k.token,
      ),
    );
    expect(b1.data).toMatchObject({ created: 6, updated: 0 });
    expect(
      (
        await j(
          post(
            "/api/v1/account-classifications/batch",
            { items: [{ accountName: "BankMain", type: "debit", note: "updated" }] },
            k.token,
          ),
        )
      ).data,
    ).toMatchObject({ created: 0, updated: 1 });
    expect(
      await st(
        post(
          "/api/v1/account-classifications/batch",
          {
            items: [
              { accountName: "Dup", type: "debit" },
              { accountName: "Dup", type: "credit" },
            ],
          },
          k.token,
        ),
      ),
    ).toBe(400);
    expect(
      (await j(get("/api/v1/account-classifications?status=archived", k.token))).data.map(
        (r: { accountName: string }) => r.accountName,
      ),
    ).toEqual(["ArchivedBank"]);
    expect(
      (await j(get("/api/v1/account-classifications?includeInNetWorth=false", k.token))).data,
    ).toHaveLength(1);
    expect(await st(get("/api/v1/account-classifications?currency=CNY", k.token))).toBe(400);

    await post(
      "/api/v1/balance-anchors/batch",
      {
        items: [
          { accountName: "BankMain", currency: "CNY", date: "2026-12-10", balanceCents: 500_000 },
          { accountName: "CreditOwed", currency: "CNY", date: "2026-12-10", balanceCents: -80_000 },
          {
            accountName: "CreditOverpaid",
            currency: "CNY",
            date: "2026-12-10",
            balanceCents: 10_000,
          },
          {
            accountName: "FundAccount",
            currency: "CNY",
            date: "2026-12-10",
            balanceCents: 300_000,
          },
          {
            accountName: "ArchivedBank",
            currency: "CNY",
            date: "2026-12-10",
            balanceCents: 999_000,
          },
          {
            accountName: "UnvestedRSU",
            currency: "USD",
            date: "2026-12-10",
            balanceCents: 23_800_000,
          },
        ],
      },
      k.token,
    );
    expect(
      (
        await j(
          get(
            "/api/v1/balance-anchors?account=UnvestedRSU&currency=USD&startDate=2026-12-01&endDate=2026-12-15",
            k.token,
          ),
        )
      ).data,
    ).toHaveLength(1);
    expect(await st(get("/api/v1/balance-anchors?tag=foo", k.token))).toBe(400);

    await post(
      "/api/v1/transactions/batch",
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
    await post(
      "/api/v1/transfers",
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
    const bal = async (q: string) => (await j(get(`/api/v1/accounts/balances?${q}`, k.token))).data;
    expect((await bal("asOf=2026-12-10&account=BankMain"))[0]).toMatchObject({
      reconstructedBalanceCents: 500_000,
      direction: "exact",
    });
    expect((await bal("asOf=2026-12-11&account=BankMain"))[0]).toMatchObject({
      reconstructedBalanceCents: 550_000,
      direction: "forward",
    });
    expect((await bal("asOf=2026-12-09&account=BankMain"))[0]).toMatchObject({
      reconstructedBalanceCents: 510_000,
      direction: "backward",
    });
    expect((await bal("asOf=2026-12-10&account=UnknownAcct"))[0]).toMatchObject({
      reconstructedBalanceCents: null,
      status: "unknown",
    });
    expect(
      (await bal("asOf=2026-12-10&includeArchived=true")).some(
        (r: { account: string }) => r.account === "ArchivedBank",
      ),
    ).toBe(true);

    const bs = await j(get("/api/v1/summaries/balance-sheet?asOf=2026-12-10", k.token));
    const cny = bs.data.find((d: { currency: string }) => d.currency === "CNY");
    const usd = bs.data.find((d: { currency: string }) => d.currency === "USD");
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
      post(
        "/api/v1/accounts/reconcile",
        { accountName: "Wallet", currency: "CNY", mode: "adjust_and_anchor", ...over },
        tok,
      );
    expect((await j(rec({ date: "2026-12-01", actualBalanceCents: 100_000 }))).data).toMatchObject({
      transactionId: null,
      deltaCents: null,
    });
    expect(
      await st(rec({ date: "2026-12-05", actualBalanceCents: 105_000 }, anchorOnly.token)),
    ).toBe(403);
    const gain = (
      await j(rec({ date: "2026-12-05", actualBalanceCents: 105_000, note: "利息补差" }))
    ).data;
    expect(
      sqlite
        .prepare(
          "SELECT type,primary_category,secondary_category,tertiary_category,amount_cents,note FROM transactions WHERE id=?",
        )
        .get(gain.transactionId),
    ).toEqual({
      type: "income",
      primary_category: "余额调整",
      secondary_category: "投资收入",
      tertiary_category: "对账收入",
      amount_cents: 5_000,
      note: "利息补差",
    });
    const loss = (await j(rec({ date: "2026-12-10", actualBalanceCents: 102_000 }))).data;
    expect(
      sqlite
        .prepare(
          "SELECT type,primary_category,secondary_category,tertiary_category,amount_cents FROM transactions WHERE id=?",
        )
        .get(loss.transactionId),
    ).toEqual({
      type: "expense",
      primary_category: "余额调整",
      secondary_category: "系统支出",
      tertiary_category: "对账支出",
      amount_cents: 3_000,
    });
    const beforeCount = (
      sqlite.prepare("SELECT count(*) n FROM transactions").get() as { n: number }
    ).n;
    const ancRes = await j(
      rec(
        { date: "2026-12-10", actualBalanceCents: 108_000, mode: "anchor_only" },
        anchorOnly.token,
      ),
    );
    expect(ancRes.data).toMatchObject({
      transactionId: null,
      reconstructedBalanceCents: 102_000,
      deltaCents: 6_000,
    });
    expect(sqlite.prepare("SELECT count(*) n FROM transactions").get()).toEqual({ n: beforeCount });
  });

  test("key pause/resume kill switch, human audit viewer, full-site summaries & data export", async () => {
    const k = await key([
      "transactions:read",
      "transactions:write",
      "transfers:read",
      "transfers:write",
      "products:read",
      "products:write",
      "units:read",
      "units:write",
      "contribution-logs:read",
      "account-classifications:read",
      "balance-anchors:read",
      "financial-preferences:read",
      "data:export",
    ]);

    expect(await st(req(`/api/api-keys/${k.id}/pause`, "POST"))).toBe(200);
    const pausedRes = await get("/api/v1/me", k.token);
    expect(pausedRes.status).toBe(403);
    expect((await pausedRes.json()).code).toBe("key_paused");
    expect((await j(get("/api/api-keys"))).data[0].pausedAt).toBeTruthy();

    expect(await st(req(`/api/api-keys/${k.id}/resume`, "POST"))).toBe(200);
    expect(await st(get("/api/v1/me", k.token))).toBe(200);
    expect(await st(req("/api/api-keys/missing/pause", "POST"))).toBe(404);

    const p = (
      await j(
        post("/api/v1/products", { name: "Cash+", currency: "CNY", lockPeriodDays: 30 }, k.token),
      )
    ).data;
    const u = (
      await j(
        post(
          "/api/v1/units",
          { ...baseUnit, status: "已成立", productId: p.id, startDate: "2026-06-01" },
          k.token,
        ),
      )
    ).data;
    await post(
      "/api/v1/transactions/batch",
      {
        items: [
          {
            ...tx,
            date: "2026-06-01",
            type: "income",
            primaryCategory: "Salary",
            secondaryCategory: "Work",
            tertiaryCategory: "Base",
            amountCents: 100_000,
          },
          {
            ...tx,
            date: "2026-06-02",
            type: "expense",
            primaryCategory: "Food",
            tertiaryCategory: "Lunch",
            amountCents: 0,
            secondaryCategory: null,
          },
        ],
      },
      k.token,
    );

    expect((await j(get("/api/v1/summaries/yearly?year=2026", k.token))).data.totals.income).toBe(
      100_000,
    );
    expect(
      (await j(get("/api/v1/summaries/categories?year=2026&month=6", k.token))).data.categories,
    ).toHaveLength(2);
    expect(
      (await j(get("/api/v1/summaries/accounts?year=2026", k.token))).data.accounts.length,
    ).toBeGreaterThan(0);
    expect(
      (await j(get("/api/v1/summaries/flow?year=2026", k.token))).data.account_to_category.length,
    ).toBeGreaterThan(0);
    expect(
      (await j(get("/api/v1/summaries/financial-health?year=2026", k.token))).data.maxScore,
    ).toBe(100);
    const liq = (await j(get("/api/v1/summaries/liquidity?currency=CNY", k.token))).data;
    expect(liq.summary.total_count).toBe(1);
    expect(liq.upcoming).toHaveLength(1);
    const qual = (await j(get("/api/v1/summaries/quality?year=2026", k.token))).data;
    expect(qual).toMatchObject({
      transactionCount: 2,
      zeroAmountCount: 1,
      missingSecondaryCount: 1,
    });
    expect(qual.unmappedTertiaryCategories).toContain("Lunch");
    expect(
      (await j(get(`/api/v1/summaries/contribution-logs?unitId=${u.id}`, k.token))).data.logCount,
    ).toBe(1);

    const exp = (await j(get("/api/v1/data/export", k.token))).data;
    expect(exp.transactions).toHaveLength(2);
    expect(exp.products).toHaveLength(1);
    expect(exp.units).toHaveLength(1);
    expect(exp).not.toHaveProperty("apiKeys");
    expect(await st(get("/api/v1/data/export", (await key(["transactions:read"])).token))).toBe(
      403,
    );

    const auditAll = await j(
      get(`/api/audit-events?actorKind=apiKey&keyId=${k.id}&resource=products`),
    );
    expect(auditAll.data.length).toBeGreaterThan(0);
    expect(await st(req("/api/audit-events", "GET", undefined, k.token))).toBe(401);

    await req(`/api/api-keys/${k.id}`, "DELETE");
    expect(await st(req(`/api/api-keys/${k.id}/pause`, "POST"))).toBe(409);
  });
});
