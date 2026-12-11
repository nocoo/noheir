import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import workerApp, { type AppEnv } from "../src/index";
import { beginApiRequest, createHumanApi, createMachineApi, problem } from "../src/scoped-api";

let sqlite: Database.Database;
let app: Hono<AppEnv>;
let d1: D1Database;
const env = { SITE_URL: "https://noheir.test", DB: undefined as unknown as D1Database };
function statement(sql: string, values: unknown[] = []): D1PreparedStatement {
  const execute = () => {
    const stmt = sqlite.prepare(sql);
    const results = stmt.reader ? stmt.all(...values) : [];
    const changes = stmt.reader ? 0 : stmt.run(...values).changes;
    return { success: true, results, meta: { changes } };
  };
  return {
    bind: (...params: unknown[]) => statement(sql, params),
    all: async () => execute(),
    run: async () => execute(),
    first: async (column?: string) => {
      const row = sqlite.prepare(sql).get(...values) as Record<string, unknown> | undefined;
      return (column ? row?.[column] : row) ?? null;
    },
    raw: async () =>
      sqlite
        .prepare(sql)
        .raw()
        .all(...values),
    _execute: execute,
    _sql: sql,
  } as unknown as D1PreparedStatement;
}
function request(path: string, method = "GET", body?: unknown, token?: string, headers = {}) {
  return app.request(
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
}
async function key(scopes: string[], days = 90) {
  const response = await request("/api/api-keys", "POST", {
    label: "Test",
    scopes,
    expiresInDays: days,
  });
  expect(response.status).toBe(201);
  return (await response.json()).data as { id: string; token: string };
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
beforeEach(() => {
  sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const directory = new URL("../db/migrations/", import.meta.url);
  for (const name of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(new URL(name, directory), "utf8"));
  }
  sqlite.exec(
    "INSERT INTO users(id,email,provider_account_id) VALUES('owner','owner@test','google-owner'),('other','other@test','google-other')",
  );
  d1 = {
    prepare: statement,
    batch: async (statements: D1PreparedStatement[]) =>
      sqlite.transaction(() =>
        statements.map((s) => (s as unknown as { _execute: () => unknown })._execute()),
      )(),
  } as D1Database;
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
  test("shows a high-entropy token once and stores only its digest", async () => {
    const issued = await key(["transactions:read"]);
    expect(issued.token).toMatch(/^nhk_[A-Za-z0-9_-]{43}$/);
    const stored = sqlite.prepare("SELECT * FROM api_keys").get() as Record<string, unknown>;
    expect(JSON.stringify(stored)).not.toContain(issued.token);
    const list = await request("/api/api-keys");
    expect(JSON.stringify(await list.json())).not.toContain(issued.token);
    expect((await request("/api/v1/me", "GET", undefined, issued.token)).status).toBe(200);
  });
  test("rejects empty, duplicate, unknown and administrative grants", async () => {
    for (const scopes of [
      [],
      ["*"],
      ["settings:read"],
      ["keys:write"],
      ["transactions:read", "transactions:read"],
    ]) {
      expect((await request("/api/api-keys", "POST", { label: "Bad", scopes })).status).toBe(400);
    }
    expect(
      (
        await request("/api/api-keys", "POST", {
          label: "Bad",
          scopes: ["transactions:read"],
          expiresInDays: 366,
        })
      ).status,
    ).toBe(400);
  });
  test("rejects missing, expired, revoked, malformed and corrupted stored grants", async () => {
    expect((await request("/api/v1/transactions")).status).toBe(401);
    expect((await request("/api/v1/transactions", "GET", undefined, "nhk_invalid")).status).toBe(
      401,
    );
    const issued = await key(["transactions:read"]);
    sqlite.prepare("UPDATE api_keys SET expires_at = 0 WHERE id = ?").run(issued.id);
    expect((await request("/api/v1/me", "GET", undefined, issued.token)).status).toBe(401);
    sqlite
      .prepare("UPDATE api_keys SET expires_at = ?, scopes = ? WHERE id = ?")
      .run(Date.now() + 86400000, '["admin"]', issued.id);
    expect((await request("/api/v1/me", "GET", undefined, issued.token)).status).toBe(401);
    await request(`/api/api-keys/${issued.id}`, "DELETE");
    expect((await request("/api/v1/me", "GET", undefined, issued.token)).status).toBe(401);
  });
});
describe("financial writes and complete reads", () => {
  test("write does not grant read, delete or administrative access", async () => {
    const issued = await key(["transactions:write"]);
    const response = await request("/api/v1/transactions", "POST", tx, issued.token, {
      "Idempotency-Key": "write-1",
    });
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(Object.keys(result.data).sort()).toEqual(["affected", "id", "version"]);
    expect((await request("/api/v1/transactions", "GET", undefined, issued.token)).status).toBe(
      403,
    );
    expect(
      (
        await request(`/api/v1/transactions/${result.data.id}`, "DELETE", undefined, issued.token, {
          "Idempotency-Key": "delete-1",
          "If-Match": '"1"',
        })
      ).status,
    ).toBe(403);
    expect((await request("/api/v1/api-keys", "GET", undefined, issued.token)).status).toBe(404);
    expect((await request("/api/v1/settings", "GET", undefined, issued.token)).status).toBe(404);
  });
  test("idempotent concurrent retries make exactly one effect, revision and audit", async () => {
    const issued = await key(["transactions:write", "transactions:read"]);
    const responses = await Promise.all(
      [1, 2].map(() =>
        request("/api/v1/transactions", "POST", tx, issued.token, { "Idempotency-Key": "retry" }),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    const receipts = await Promise.all(responses.map((response) => response.json()));
    expect(receipts.at(0)?.data).toEqual(receipts.at(1)?.data);
    expect(sqlite.prepare("SELECT count(*) n FROM transactions").get()).toEqual({ n: 1 });
    expect(
      sqlite.prepare("SELECT revision FROM owner_revisions WHERE owner_id='owner'").get(),
    ).toEqual({ revision: 1 });
    expect(
      sqlite.prepare("SELECT count(*) n FROM api_audit WHERE resource='transactions'").get(),
    ).toEqual({ n: 1 });
    expect(
      (
        await request("/api/v1/transactions", "POST", { ...tx, amountCents: 12 }, issued.token, {
          "Idempotency-Key": "retry",
        })
      ).status,
    ).toBe(409);
  });
  test("rejects spoofed ownership, unsafe cents, invalid calendars and unknown fields", async () => {
    const issued = await key(["transactions:write"]);
    for (const body of [
      { ...tx, userId: "other" },
      { ...tx, date: "2026-02-31" },
      { ...tx, amountCents: Number.MAX_SAFE_INTEGER + 1 },
      { ...tx, currency: "人民币" },
      { ...tx, tags: "[]" },
    ]) {
      expect(
        (
          await request("/api/v1/transactions", "POST", body, issued.token, {
            "Idempotency-Key": crypto.randomUUID(),
          })
        ).status,
      ).toBe(400);
    }
    expect((await request("/api/v1/transactions", "POST", tx, issued.token)).status).toBe(428);
  });
  test("checks If-Match in SQL, replays before stale checks and hides other owners", async () => {
    const issued = await key(["transactions:read", "transactions:write"]);
    const created = (
      await (
        await request("/api/v1/transactions", "POST", tx, issued.token, {
          "Idempotency-Key": "create",
        })
      ).json()
    ).data;
    const path = `/api/v1/transactions/${created.id}`;
    expect(
      (
        await request(path, "PATCH", { note: "new" }, issued.token, {
          "Idempotency-Key": "missing",
        })
      ).status,
    ).toBe(428);
    for (let i = 0; i < 2; i++)
      expect(
        (
          await request(path, "PATCH", { note: "new" }, issued.token, {
            "Idempotency-Key": "update",
            "If-Match": '"1"',
          })
        ).status,
      ).toBe(200);
    expect(
      (
        await request(path, "PATCH", { note: "stale" }, issued.token, {
          "Idempotency-Key": "stale",
          "If-Match": '"1"',
        })
      ).status,
    ).toBe(412);
    sqlite.prepare("UPDATE transactions SET user_id='other' WHERE id=?").run(created.id);
    expect((await request(path, "GET", undefined, issued.token)).status).toBe(404);
  });
  test("paginates without truncation, exact tags, currency-safe aggregates and revision checking", async () => {
    const issued = await key(["transactions:read", "transactions:write"]);
    for (let i = 0; i < 3; i++)
      await request(
        "/api/v1/transactions",
        "POST",
        { ...tx, currency: i === 2 ? "USD" : "CNY" },
        issued.token,
        { "Idempotency-Key": `row-${i}` },
      );
    const first = await (
      await request("/api/v1/transactions?limit=2&total=true", "GET", undefined, issued.token)
    ).json();
    expect(first.data).toHaveLength(2);
    expect(first.meta.total).toBe(3);
    expect(first.meta.hasMore).toBe(true);
    const second = await (
      await request(
        `/api/v1/transactions?limit=2&total=true&cursor=${encodeURIComponent(first.meta.nextCursor)}`,
        "GET",
        undefined,
        issued.token,
      )
    ).json();
    expect(second.data).toHaveLength(1);
    expect(
      (
        await (
          await request("/api/v1/transactions?tag=a%25b", "GET", undefined, issued.token)
        ).json()
      ).data,
    ).toHaveLength(3);
    const aggregate = await (
      await request("/api/v1/transactions/aggregate", "GET", undefined, issued.token)
    ).json();
    expect(aggregate.data.map((r: { currency: string }) => r.currency).sort()).toEqual([
      "CNY",
      "USD",
    ]);
    await request("/api/v1/transactions", "POST", tx, issued.token, {
      "Idempotency-Key": "changed",
    });
    expect(
      (
        await request(
          `/api/v1/transactions?limit=2&total=true&cursor=${encodeURIComponent(first.meta.nextCursor)}`,
          "GET",
          undefined,
          issued.token,
        )
      ).status,
    ).toBe(409);
  });
});
describe("typed finance resources and reports", () => {
  test("whole collection replacement validates first, preserves versions and rejects stale collections", async () => {
    const initial = await (await request("/api/account-classifications")).json();
    const save = await request(
      "/api/account-classifications",
      "PUT",
      { items: [{ accountName: "Bank", type: "debit" }] },
      undefined,
      { "If-Match": `"${initial.meta.dataRevision}"` },
    );
    expect(save.status).toBe(200);
    const list = await (await request("/api/account-classifications")).json();
    const first = list.data[0];
    expect(
      (
        await request(
          "/api/account-classifications",
          "PUT",
          {
            items: [
              { accountName: "Bank", type: "credit" },
              { accountName: "", type: "debit" },
            ],
          },
          undefined,
          { "If-Match": `"${list.meta.dataRevision}"` },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await request(
          "/api/account-classifications",
          "PUT",
          { items: [{ accountName: "Bank", type: "credit" }] },
          undefined,
          { "If-Match": `"${list.meta.dataRevision}"` },
        )
      ).status,
    ).toBe(200);
    const second = (await (await request("/api/account-classifications")).json()).data[0];
    expect(second.id).toBe(first.id);
    expect(second.version).toBe(first.version + 1);
    expect(
      (
        await request("/api/account-classifications", "PUT", { items: [] }, undefined, {
          "If-Match": `"${list.meta.dataRevision}"`,
        })
      ).status,
    ).toBe(412);
  });
  test("reports carry periods/currencies and unverified labels with isolated collection revision", async () => {
    const issued = await key(["analyses:read", "analyses:write", "financial-preferences:read"]);
    const input = {
      title: "October",
      markdown: "# Private report",
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
      currencies: ["CNY"],
      dataRevision: 0,
      externalId: "oct-2026",
      evidence: [],
      author: "External writer",
      model: "Unverified label",
    };
    const created = await request("/api/v1/analyses", "POST", input, issued.token, {
      "Idempotency-Key": "report",
    });
    expect(created.status).toBe(201);
    expect(
      (
        await (
          await request("/api/v1/financial-preferences", "GET", undefined, issued.token)
        ).json()
      ).meta.dataRevision,
    ).toBe(0);
    const list = await (
      await request(
        "/api/v1/analyses?currency=CNY&startDate=2026-10-15&endDate=2026-11-01&q=October",
        "GET",
        undefined,
        issued.token,
      )
    ).json();
    expect(list.data).toHaveLength(1);
    expect(list.meta.dataRevision).toBe(1);
    expect(list.data[0].createdBy).toEqual({ kind: "apiKey", keyId: issued.id });
    expect(
      (
        await request(
          "/api/v1/analyses",
          "POST",
          { ...input, periodEnd: "2026-09-30" },
          issued.token,
          { "Idempotency-Key": "bad-period" },
        )
      ).status,
    ).toBe(400);
  });
  test("missing anchors stay unknown and independent currencies never collapse", async () => {
    const issued = await key([
      "transactions:write",
      "transactions:read",
      "transfers:read",
      "account-classifications:read",
      "balance-anchors:read",
    ]);
    await request("/api/v1/transactions", "POST", tx, issued.token, { "Idempotency-Key": "tx" });
    const balances = await (
      await request("/api/v1/accounts/balances?asOf=2026-10-31", "GET", undefined, issued.token)
    ).json();
    expect(balances.data[0].reconstructedBalanceCents).toBeNull();
    expect(balances.data[0].status).toBe("unknown");
  });
  test("replacement requires every affected scope and exactly matched preview", async () => {
    const issued = await key([
      "data:replace",
      "transactions:read",
      "transactions:write",
      "transactions:delete",
    ]);
    const payload = { year: 2026, transactions: [tx], expectedDataRevision: 0 };
    const preview = await request(
      "/api/v1/ledger-replacements/preview",
      "POST",
      payload,
      issued.token,
    );
    expect(preview.status).toBe(200);
    const digest = (await preview.json()).data.digest;
    expect(
      (
        await request("/api/v1/ledger-replacements", "POST", { ...payload, digest }, issued.token, {
          "Idempotency-Key": "replace",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("/api/v1/ledger-replacements", "POST", { ...payload, digest }, issued.token, {
          "Idempotency-Key": "different",
        })
      ).status,
    ).toBe(412);
    expect(
      (
        await request(
          "/api/v1/ledger-replacements/preview",
          "POST",
          { ...payload, transfers: [] },
          issued.token,
        )
      ).status,
    ).toBe(403);
  });
});
test("migration preserves existing financial settings and rejects ambiguous anchors", () => {
  const historical = new Database(":memory:");
  const directory = new URL("../db/migrations/", import.meta.url);
  for (const name of readdirSync(directory)
    .filter((n) => n.endsWith(".sql") && n < "0011")
    .sort())
    historical.exec(readFileSync(new URL(name, directory), "utf8"));
  historical.exec(
    "INSERT INTO users(id,email,provider_account_id) VALUES('old','old@test','old-google')",
  );
  historical
    .prepare(
      "INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,tertiary_category,amount_cents,type,account,currency) VALUES('tx','old','2026-01-01',2026,1,1,'Salary','Work',100,'income','Bank','人民币')",
    )
    .run();
  historical.prepare("INSERT INTO settings(owner_id,settings) VALUES('old',?)").run(
    JSON.stringify({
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
    }),
  );
  historical.exec(readFileSync(new URL("0011_scoped_api.sql", directory), "utf8"));
  historical.exec(readFileSync(new URL("0014_account_management.sql", directory), "utf8"));
  expect(
    historical
      .prepare(
        "SELECT status, include_in_net_worth, is_unit_mirrored, note FROM account_classifications WHERE user_id='old'",
      )
      .get(),
  ).toEqual({
    status: "active",
    include_in_net_worth: 1,
    is_unit_mirrored: 0,
    note: null,
  });
  expect(
    historical
      .prepare("SELECT savings_rate_target FROM financial_preferences WHERE user_id='old'")
      .get(),
  ).toEqual({ savings_rate_target: 42 });
  expect(historical.prepare("SELECT balance_cents,currency FROM balance_anchors").get()).toEqual({
    balance_cents: 12345,
    currency: "CNY",
  });
  expect(historical.prepare("SELECT account_name,type FROM account_classifications").get()).toEqual(
    { account_name: "Bank", type: "debit" },
  );
  const settings = historical.prepare("SELECT settings FROM settings").get() as {
    settings: string;
  };
  expect(JSON.parse(settings.settings)).toEqual({ site_theme: "dark" });
  historical.close();
});
describe("mutation edge cases", () => {
  test("patch does not apply create defaults or erase unrelated fields", async () => {
    const issued = await key(["transactions:write", "transactions:read"]);
    const created = (
      await (
        await request("/api/v1/transactions", "POST", tx, issued.token, {
          "Idempotency-Key": "defaults-create",
        })
      ).json()
    ).data;
    expect(
      (
        await request(
          `/api/v1/transactions/${created.id}`,
          "PATCH",
          { note: "only note" },
          issued.token,
          { "Idempotency-Key": "defaults-patch", "If-Match": '"1"' },
        )
      ).status,
    ).toBe(200);
    const row = (
      await (
        await request(`/api/v1/transactions/${created.id}`, "GET", undefined, issued.token)
      ).json()
    ).data;
    expect(row.tags).toEqual(tx.tags);
  });
  test("report partial updates validate the merged period and keep creation provenance", async () => {
    const issued = await key(["analyses:write", "analyses:read"]);
    const report = {
      title: "Before",
      markdown: "Text",
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
      currencies: ["CNY"],
      dataRevision: 0,
      evidence: [],
    };
    const created = (
      await (
        await request("/api/v1/analyses", "POST", report, issued.token, {
          "Idempotency-Key": "rp-create",
        })
      ).json()
    ).data;
    const response = await request(
      `/api/v1/analyses/${created.id}`,
      "PATCH",
      { title: "After" },
      issued.token,
      { "Idempotency-Key": "rp-patch", "If-Match": '"1"' },
    );
    expect(response.status).toBe(200);
    expect(
      (
        await request(
          `/api/v1/analyses/${created.id}`,
          "PATCH",
          { periodEnd: "2026-09-01" },
          issued.token,
          { "Idempotency-Key": "rp-invalid", "If-Match": '"2"' },
        )
      ).status,
    ).toBe(400);
    const row = (
      await (await request(`/api/v1/analyses/${created.id}`, "GET", undefined, issued.token)).json()
    ).data;
    expect(row.createdBy.keyId).toBe(issued.id);
    expect(row.title).toBe("After");
  });
  test("unit domain creation derives archive dates and writes investment logs atomically", async () => {
    const issued = await key([
      "products:write",
      "units:write",
      "units:read",
      "contribution-logs:read",
    ]);
    const product = (
      await (
        await request("/api/v1/products", "POST", { name: "Fund", currency: "CNY" }, issued.token, {
          "Idempotency-Key": "unit-product",
        })
      ).json()
    ).data;
    const unit = {
      unitCode: "U1",
      amountCents: 10000,
      currency: "CNY",
      status: "已成立",
      strategy: "长期理财",
      tactics: "债券基金",
      productId: product.id,
      startDate: "2026-10-01",
      endDate: "2027-10-01",
    };
    const response = await request("/api/v1/units", "POST", unit, issued.token, {
      "Idempotency-Key": "unit-create",
    });
    expect(response.status).toBe(201);
    const created = (await response.json()).data;
    const row = (
      await (await request(`/api/v1/units/${created.id}`, "GET", undefined, issued.token)).json()
    ).data;
    expect(row.endDate).toBeNull();
    const logs = (
      await (await request("/api/v1/contribution-logs", "GET", undefined, issued.token)).json()
    ).data;
    expect(logs).toHaveLength(1);
    expect(logs[0].operationDate).toBe("2026-10-01");
  });
});
test("CJK cursors traverse complete matching collections", async () => {
  const issued = await key(["transactions:read", "transactions:write"]);
  for (let i = 0; i < 2; i++)
    await request(
      "/api/v1/transactions",
      "POST",
      { ...tx, account: "招商银行", tags: ["餐饮"] },
      issued.token,
      { "Idempotency-Key": `cjk-${i}` },
    );
  const path =
    "/api/v1/transactions?limit=1&account=" +
    encodeURIComponent("招商银行") +
    "&tag=" +
    encodeURIComponent("餐饮");
  const response = await request(path, "GET", undefined, issued.token);
  expect(response.status).toBe(200);
  const first = await response.json();
  const second = await request(
    `${path}&cursor=${encodeURIComponent(first.meta.nextCursor)}`,
    "GET",
    undefined,
    issued.token,
  );
  expect(second.status).toBe(200);
  expect((await second.json()).data).toHaveLength(1);
});
test("unit swap requires the target snapshot in the atomic mutation guard", async () => {
  const issued = await key([
    "units:read",
    "units:write",
    "units:commit",
    "products:read",
    "contribution-logs:read",
  ]);
  const create = async (code: string) =>
    (
      await (
        await request(
          "/api/v1/units",
          "POST",
          {
            unitCode: code,
            amountCents: 10000,
            currency: "CNY",
            status: "计划中",
            strategy: "长期理财",
            tactics: "债券基金",
          },
          issued.token,
          { "Idempotency-Key": code },
        )
      ).json()
    ).data;
  const a = await create("A"),
    b = await create("B");
  const preflight = (
    await (await request(`/api/v1/units/${a.id}/preflight`, "GET", undefined, issued.token)).json()
  ).data;
  const originalBatch = d1.batch.bind(d1);
  let changed = false;
  d1.batch = (async (statements: D1PreparedStatement[]) => {
    if (
      !changed &&
      statements.some((s) =>
        (s as unknown as { _sql: string })._sql.includes("INSERT INTO api_mutation_context"),
      )
    ) {
      changed = true;
      sqlite.prepare("UPDATE capital_units SET unit_code='changed' WHERE id=?").run(b.id);
    }
    return originalBatch(statements);
  }) as typeof d1.batch;
  const response = await request(
    `/api/v1/units/${a.id}/commit`,
    "POST",
    { expected: preflight.expected, operations: [{ kind: "swap_unit_code", targetUnitId: b.id }] },
    issued.token,
    { "Idempotency-Key": "swap-race", "If-Match": '"1"' },
  );
  expect(response.status).toBe(412);
  expect(
    sqlite.prepare("SELECT count(*) n FROM api_idempotency WHERE value='swap-race'").get(),
  ).toEqual({ n: 0 });
  expect(sqlite.prepare("SELECT unit_code FROM capital_units WHERE id=?").get(a.id)).toEqual({
    unit_code: "A",
  });
});
test("report external identifiers retain the original creation receipt after edits and deletion", async () => {
  const issued = await key(["analyses:read", "analyses:write", "analyses:delete"]);
  const input = {
    title: "Original",
    markdown: "Text",
    periodStart: "2026-01-01",
    periodEnd: "2026-12-31",
    currencies: ["CNY"],
    dataRevision: 0,
    externalId: "permanent",
    evidence: [],
  };
  const first = await request("/api/v1/analyses", "POST", input, issued.token, {
    "Idempotency-Key": "external-1",
  });
  expect(first.status).toBe(201);
  const receipt = (await first.json()).data;
  const retry = await request("/api/v1/analyses", "POST", input, issued.token, {
    "Idempotency-Key": "external-2",
  });
  expect(retry.status).toBe(201);
  expect((await retry.json()).data).toEqual(receipt);
  await request(`/api/v1/analyses/${receipt.id}`, "PATCH", { title: "Edited" }, issued.token, {
    "Idempotency-Key": "external-edit",
    "If-Match": '"1"',
  });
  await request(`/api/v1/analyses/${receipt.id}`, "DELETE", undefined, issued.token, {
    "Idempotency-Key": "external-delete",
    "If-Match": '"2"',
  });
  expect(
    (
      await request("/api/v1/analyses", "POST", { ...input, title: "Different" }, issued.token, {
        "Idempotency-Key": "external-changed",
      })
    ).status,
  ).toBe(409);
  const afterDelete = await request("/api/v1/analyses", "POST", input, issued.token, {
    "Idempotency-Key": "external-3",
  });
  expect(afterDelete.status).toBe(201);
  expect((await afterDelete.json()).data).toEqual(receipt);
  expect(sqlite.prepare("SELECT count(*) n FROM analyses").get()).toEqual({ n: 0 });
});

describe("final least-privilege hardening", () => {
  const report = {
    title: "Evidence",
    markdown: "Text",
    periodStart: "2026-01-01",
    periodEnd: "2026-12-31",
    currencies: ["CNY"],
    dataRevision: 0,
    evidence: [],
  };
  test("analysis externalId cannot be changed or attached after creation", async () => {
    const issued = await key(["analyses:write"]);
    for (const externalId of [null, "original"]) {
      const created = (
        await (
          await request("/api/v1/analyses", "POST", { ...report, externalId }, issued.token, {
            "Idempotency-Key": crypto.randomUUID(),
          })
        ).json()
      ).data;
      expect(
        (
          await request(
            `/api/v1/analyses/${created.id}`,
            "PATCH",
            { externalId: "new" },
            issued.token,
            { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() },
          )
        ).status,
      ).toBe(400);
    }
  });
  test("analysis evidence requires source read grants and owned references on create and patch", async () => {
    const writer = await key(["analyses:write"]),
      reader = await key(["analyses:write", "transactions:read"]);
    const evidence = [{ resource: "transactions", ids: ["foreign"], dataRevision: 0 }];
    expect(
      (
        await request("/api/v1/analyses", "POST", { ...report, evidence }, writer.token, {
          "Idempotency-Key": "no-source-read",
        })
      ).status,
    ).toBe(403);
    const creator = await key(["transactions:write"]);
    const row = (
      await (
        await request("/api/v1/transactions", "POST", tx, creator.token, {
          "Idempotency-Key": "evidence-tx",
        })
      ).json()
    ).data;
    for (const id of [row.id, "absent"]) {
      if (id === row.id)
        sqlite.prepare("UPDATE transactions SET user_id='other' WHERE id=?").run(id);
      expect(
        (
          await request(
            "/api/v1/analyses",
            "POST",
            { ...report, evidence: [{ ...evidence[0], ids: [id] }] },
            reader.token,
            { "Idempotency-Key": crypto.randomUUID() },
          )
        ).status,
      ).toBe(404);
    }
    const created = (
      await (
        await request("/api/v1/analyses", "POST", report, reader.token, {
          "Idempotency-Key": "evidence-report",
        })
      ).json()
    ).data;
    expect(
      (
        await request(`/api/v1/analyses/${created.id}`, "PATCH", { evidence }, reader.token, {
          "If-Match": '"1"',
          "Idempotency-Key": "evidence-patch",
        })
      ).status,
    ).toBe(404);
    sqlite.prepare("UPDATE transactions SET user_id='owner' WHERE id=?").run(row.id);
    expect(
      (
        await request(
          `/api/v1/analyses/${created.id}`,
          "PATCH",
          { evidence: [{ resource: "transactions", ids: [row.id], dataRevision: 0 }] },
          reader.token,
          { "If-Match": '"1"', "Idempotency-Key": "evidence-valid" },
        )
      ).status,
    ).toBe(200);
  });
  test("machine unit patch rejects commit-only fields without comparing secret values", async () => {
    const issued = await key(["units:write"]);
    const row = (
      await (
        await request(
          "/api/v1/units",
          "POST",
          {
            unitCode: "secret",
            amountCents: 100,
            currency: "CNY",
            status: "计划中",
            strategy: "长期理财",
            tactics: "债券基金",
          },
          issued.token,
          { "Idempotency-Key": "secret-unit" },
        )
      ).json()
    ).data;
    for (const amountCents of [100, 101]) {
      const response = await request(
        `/api/v1/units/${row.id}`,
        "PATCH",
        { amountCents },
        issued.token,
        { "If-Match": '"0"', "Idempotency-Key": crypto.randomUUID() },
      );
      expect(response.status).toBe(409);
      expect((await response.json()).code).toBe("unit_commit_required");
    }
  });
  test("durable fixed-window budgets apply across keys and requests with bounded last-use writes", async () => {
    const issued = await key(["transactions:read"]);
    for (let i = 0; i < 120; i++)
      expect((await request("/api/v1/me", "GET", undefined, issued.token)).status).toBe(200);
    const denied = await request("/api/v1/me", "GET", undefined, issued.token);
    expect(denied.status).toBe(429);
    expect(denied.headers.get("Retry-After")).toBeTruthy();
    const other = await key(["transactions:read"]);
    const window = Math.floor(Date.now() / 60000) * 60000;
    sqlite
      .prepare(
        "UPDATE api_rate_limits SET count=600 WHERE subject=? AND budget='requests' AND window_start=?",
      )
      .run("owner:owner", window);
    expect((await request("/api/v1/me", "GET", undefined, other.token)).status).toBe(429);
    sqlite.prepare("UPDATE api_rate_limits SET window_start=window_start-60000").run();
    for (let i = 0; i < 20; i++)
      expect(
        (await request("/api/v1/transactions/aggregate", "GET", undefined, other.token)).status,
      ).toBe(200);
    expect(
      (await request("/api/v1/transactions/aggregate", "GET", undefined, other.token)).status,
    ).toBe(429);
  });
  test("metadata returns independent facets and complete category paths, not tuple-limited rows", async () => {
    const issued = await key(["transactions:read"]);
    const insert = sqlite.prepare(
      "INSERT INTO transactions(id,user_id,date,year,month,day,type,primary_category,secondary_category,tertiary_category,amount_cents,account,currency,tags) VALUES(?,'owner','2026-01-01',2026,1,1,'expense','Food','Dining','Meals',100,?,'CNY',?)",
    );
    for (let i = 0; i < 600; i++)
      insert.run(`facet-${i}`, `Bank-${i % 30}`, JSON.stringify([`tag-${Math.floor(i / 30)}`]));
    const response = await request(
      "/api/v1/metadata?sources=transactions",
      "GET",
      undefined,
      issued.token,
    );
    expect(response.status).toBe(200);
    const data = (await response.json()).data;
    expect(data.accounts).toHaveLength(30);
    expect(data.tags).toHaveLength(20);
    expect(data.categoryPaths).toEqual([["Food", "Dining", "Meals"]]);
  });
  test("OpenAPI documents exactly the registered operations and strict write preconditions", async () => {
    const document = await (await request("/api/v1/openapi.json")).json();
    expect(document.paths["/api/v1/financial-preferences"].post).toBeUndefined();
    expect(document.paths["/api/v1/financial-preferences/{id}"]).toBeUndefined();
    for (const [path, method] of [
      ["/transactions/aggregate", "get"],
      ["/summaries/cash-flow", "get"],
      ["/units/{id}/commit", "post"],
      ["/contribution-logs/{id}/restore", "post"],
      ["/recurring-expenses/{id}/state", "post"],
      ["/ledger-replacements/preview", "post"],
      ["/ledger-replacements", "post"],
    ])
      expect(document.paths[`/api/v1${path}`]?.[method as string]).toBeDefined();
    const patch = document.paths["/api/v1/analyses/{id}"].patch;
    expect(patch.requestBody.required).toBe(true);
    expect(patch.parameters.map((p: { name: string }) => p.name)).toEqual(
      expect.arrayContaining(["id", "If-Match", "Idempotency-Key"]),
    );
    expect(
      document.paths["/api/v1/analyses"].get.parameters.map((p: { name: string }) => p.name),
    ).toEqual(expect.arrayContaining(["q", "currency", "startDate", "endDate", "limit", "cursor"]));
    const documented = Object.entries(document.paths)
      .flatMap(([path, methods]) =>
        Object.keys(methods as object).map((method) => `${method.toUpperCase()} ${path}`),
      )
      .sort();
    const actual = [
      ...new Set(
        app.routes
          .filter((r) => r.path.startsWith("/api/v1/") && r.method !== "ALL")
          .map((r) => `${r.method} ${r.path.replace(/:([^/]+)/g, "{$1}")}`),
      ),
    ].sort();
    expect(documented).toEqual(actual);
  });
});

test("unchanged availability operation is rejected without a revision or log effect", async () => {
  const issued = await key([
    "units:write",
    "units:read",
    "units:commit",
    "products:read",
    "contribution-logs:read",
  ]);
  const created = (
    await (
      await request(
        "/api/v1/units",
        "POST",
        {
          unitCode: "no-op",
          amountCents: 100,
          currency: "CNY",
          status: "计划中",
          strategy: "长期理财",
          tactics: "债券基金",
        },
        issued.token,
        { "Idempotency-Key": "noop-create" },
      )
    ).json()
  ).data;
  const before = (
    await (
      await request(`/api/v1/units/${created.id}/preflight`, "GET", undefined, issued.token)
    ).json()
  ).data;
  const response = await request(
    `/api/v1/units/${created.id}/commit`,
    "POST",
    {
      expected: before.expected,
      operations: [{ kind: "set_available_date", availableDate: null }],
    },
    issued.token,
    { "If-Match": '"1"', "Idempotency-Key": "noop-commit" },
  );
  expect(response.status).toBe(400);
  expect(sqlite.prepare("SELECT version FROM capital_units WHERE id=?").get(created.id)).toEqual({
    version: 1,
  });
  expect(sqlite.prepare("SELECT count(*) n FROM contribution_logs").get()).toEqual({ n: 0 });
});

test("title-only report patches do not resolve unchanged evidence or reveal source existence", async () => {
  const creator = await key(["transactions:write", "transactions:read", "analyses:write"]),
    writer = await key(["analyses:write"]);
  const row = (
    await (
      await request("/api/v1/transactions", "POST", tx, creator.token, {
        "Idempotency-Key": "hidden-evidence-row",
      })
    ).json()
  ).data;
  const report = {
    title: "Original",
    markdown: "Text",
    periodStart: "2026-01-01",
    periodEnd: "2026-12-31",
    currencies: ["CNY"],
    dataRevision: 0,
    evidence: [{ resource: "transactions", ids: [row.id], dataRevision: 0 }],
  };
  const created = (
    await (
      await request("/api/v1/analyses", "POST", report, creator.token, {
        "Idempotency-Key": "hidden-evidence-report",
      })
    ).json()
  ).data;
  for (const removed of [false, true]) {
    if (removed) sqlite.prepare("DELETE FROM transactions WHERE id=?").run(row.id);
    expect(
      (
        await request(
          `/api/v1/analyses/${created.id}`,
          "PATCH",
          { title: "Edited" },
          writer.token,
          { "If-Match": removed ? '"2"' : '"1"', "Idempotency-Key": crypto.randomUUID() },
        )
      ).status,
    ).toBe(200);
  }
});

test("shared core writes keep the established Drizzle epoch-second storage codec", async () => {
  const issued = await key(["transactions:write"]);
  const created = (
    await (
      await request("/api/v1/transactions", "POST", tx, issued.token, {
        "Idempotency-Key": "timestamp-codec",
      })
    ).json()
  ).data;
  const row = sqlite
    .prepare("SELECT created_at,updated_at FROM transactions WHERE id=?")
    .get(created.id) as { created_at: number; updated_at: number };
  expect(row.created_at).toBeLessThan(100000000000);
  expect(row.updated_at).toBeLessThan(100000000000);
});

test("audit cursors bind principal and limit and detect report/key-only additions", async () => {
  const issued = await key(["audit:read"]),
    other = await key(["audit:read"]);
  const path = "/api/v1/audit-events?limit=1";
  const page = await (await request(path, "GET", undefined, issued.token)).json();
  expect(page.meta.hasMore).toBe(true);
  const cursor = encodeURIComponent(page.meta.nextCursor);
  expect((await request(`${path}&cursor=${cursor}`, "GET", undefined, other.token)).status).toBe(
    400,
  );
  expect(
    (await request(`/api/v1/audit-events?limit=2&cursor=${cursor}`, "GET", undefined, issued.token))
      .status,
  ).toBe(400);
  await key(["transactions:read"]);
  expect((await request(`${path}&cursor=${cursor}`, "GET", undefined, issued.token)).status).toBe(
    409,
  );
});
test("registered machine paths reject unsupported methods uniformly after authentication", async () => {
  const issued = await key(["transactions:read"]);
  for (const [path, method, allow] of [
    ["/me", "POST", "GET"],
    ["/units/id/commit", "GET", "POST"],
    ["/summaries/cash-flow", "POST", "GET"],
    ["/financial-preferences", "POST", "GET, PUT, PATCH, DELETE"],
    ["/transactions/aggregate", "POST", "GET"],
  ]) {
    const response = await request(`/api/v1${path}`, method, undefined, issued.token);
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe(allow);
    expect((await request(`/api/v1${path}`, method)).status).toBe(401);
  }
  expect((await request("/api/v1/unknown", "POST", undefined, issued.token)).status).toBe(404);
});

test("financial settings conversion fails atomically on invalid preference types or ambiguous anchor currencies", () => {
  const directory = new URL("../db/migrations/", import.meta.url);
  for (const config of [
    { savings_rate_target: null },
    { expected_return_rate: true },
    { min_return_rate: "2" },
    { balance_anchors: [{ accountName: "Bank", date: "2026-01-01", balance: 100 }] },
  ]) {
    const historical = new Database(":memory:");
    historical.pragma("foreign_keys=ON");
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".sql") && name < "0011")
      .sort())
      historical.exec(readFileSync(new URL(name, directory), "utf8"));
    historical.exec(
      "INSERT INTO users(id,email,provider_account_id) VALUES('old','old@test','old-google')",
    );
    for (const currency of ["人民币", "美元"])
      historical
        .prepare(
          "INSERT INTO transactions(id,user_id,date,year,month,day,primary_category,tertiary_category,amount_cents,type,account,currency) VALUES(?,'old','2026-01-01',2026,1,1,'Salary','Work',100,'income','Bank',?)",
        )
        .run(crypto.randomUUID(), currency);
    historical
      .prepare("INSERT INTO settings(owner_id,settings) VALUES('old',?)")
      .run(JSON.stringify({ ...config, ai_config: { apiKey: "disposable-fixture" } }));
    expect(() =>
      historical.transaction(() =>
        historical.exec(readFileSync(new URL("0011_scoped_api.sql", directory), "utf8")),
      )(),
    ).toThrow();
    expect(
      (historical.prepare("SELECT count(*) count FROM transactions").get() as { count: number })
        .count,
    ).toBe(2);
    expect(
      JSON.parse(
        (historical.prepare("SELECT settings FROM settings").get() as { settings: string })
          .settings,
      ),
    ).toEqual({ ...config, ai_config: { apiKey: "disposable-fixture" } });
    historical.close();
  }
});

test("status filters reject unsupported resource columns instead of executing invalid SQL", async () => {
  const issued = await key([
    "transactions:read",
    "analyses:read",
    "units:read",
    "recurring-expenses:read",
  ]);
  for (const resource of ["transactions", "analyses"])
    expect(
      (await request(`/api/v1/${resource}?status=active`, "GET", undefined, issued.token)).status,
    ).toBe(400);
  for (const resource of ["units", "recurring-expenses"])
    expect(
      (await request(`/api/v1/${resource}?status=active`, "GET", undefined, issued.token)).status,
    ).toBe(200);
});

test("audit traversal retains both concurrent create/delete effects beyond the first 500 events", async () => {
  const issued = await key(["products:write", "products:delete", "audit:read"]);
  sqlite.prepare("UPDATE api_audit SET id='0'").run();
  const seed = sqlite.prepare(
    "INSERT INTO api_audit(id,owner_id,actor_kind,request_id,operation,resource,resource_id,created_at) VALUES(?,'owner','human','fixture','fixture','products','historical',?)",
  );
  for (let i = 0; i < 499; i++) seed.run(`z-${String(i).padStart(4, "0")}`, Date.now());
  const creates = await Promise.all(
    Array.from({ length: 4 }, () =>
      request("/api/v1/products", "POST", { name: "Audited", currency: "CNY" }, issued.token, {
        "Idempotency-Key": "audit-create-concurrent",
      }),
    ),
  );
  const receipts = await Promise.all(
    creates.map(async (response) => {
      expect(response.status).toBe(201);
      return (await response.json()).data;
    }),
  );
  const id = receipts[0].id;
  expect(new Set(receipts.map((receipt) => receipt.id)).size).toBe(1);
  const deletes = await Promise.all(
    Array.from({ length: 4 }, () =>
      request(`/api/v1/products/${id}`, "DELETE", undefined, issued.token, {
        "Idempotency-Key": "audit-delete-concurrent",
        "If-Match": '"1"',
      }),
    ),
  );
  expect(deletes.map((response) => response.status)).toEqual([200, 200, 200, 200]);
  expect(
    sqlite.prepare("SELECT count(*) count FROM api_audit WHERE resource_id=?").get(id),
  ).toEqual({ count: 2 });
  const first = await (
    await request("/api/v1/audit-events?limit=500", "GET", undefined, issued.token)
  ).json();
  expect(first.meta.hasMore).toBe(true);
  expect(
    first.data.filter((event: { resourceId: string }) => event.resourceId === id),
  ).toHaveLength(1);
  const second = await (
    await request(
      `/api/v1/audit-events?limit=500&cursor=${encodeURIComponent(first.meta.nextCursor)}`,
      "GET",
      undefined,
      issued.token,
    )
  ).json();
  expect(second.meta.hasMore).toBe(false);
  expect(
    [...first.data, ...second.data].filter(
      (event: { resourceId: string }) => event.resourceId === id,
    ),
  ).toHaveLength(2);
});

test("oversized machine requests use the scoped problem contract before authentication or storage", async () => {
  const bindings = {
    ...env,
    CF_ACCESS_TEAM_DOMAIN: "access.test",
    CF_ACCESS_AUD: "fixture",
    ENVIRONMENT: "production",
    BUILD_SHA: "fixture",
  };
  for (const path of ["/api/v1", "/api/v1/transactions"]) {
    const response = await workerApp.request(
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
    expect(response.status).toBe(413);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const problem = await response.json();
    expect(problem.status).toBe(413);
    expect(problem.code).toBe("request_body_too_large");
    expect(problem.requestId).toBe(response.headers.get("X-Request-Id"));
    expect(problem.requestId).toBeTruthy();
  }
  const human = await workerApp.request(
    "https://noheir.test/api/transactions/import",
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
  expect(human.status).toBe(413);
  expect(await human.json()).toEqual({ error: "Request body too large" });
});

describe("legacy MCP timestamp encodings", () => {
  const legacyIso = "2026-04-07T08:00:00.000Z";

  function seedLegacyRows(
    productId = "11111111-1111-4111-8111-111111111111",
    unitId = "22222222-2222-4222-8222-222222222222",
  ) {
    sqlite
      .prepare(
        `INSERT INTO financial_products (
        id, user_id, name, currency, version, is_archived, created_at, updated_at
      ) VALUES (?, 'owner', 'Legacy Fund', 'CNY', 1, 0, ?, ?)`,
      )
      .run(productId, legacyIso, legacyIso);
    sqlite
      .prepare(
        `INSERT INTO capital_units (
        id, user_id, unit_code, amount_cents, currency, status, version, product_id, created_at, updated_at
      ) VALUES (?, 'owner', 'LEG1', 100000, 'CNY', '已成立', 1, ?, ?, ?)`,
      )
      .run(unitId, productId, legacyIso, legacyIso);
  }

  test("lists, portfolio, detail, preflight and product patch survive ISO-text timestamps", async () => {
    const productId = "11111111-1111-4111-8111-111111111111";
    const unitId = "22222222-2222-4222-8222-222222222222";
    seedLegacyRows(productId, unitId);
    const issued = await key([
      "products:read",
      "products:write",
      "units:read",
      "units:commit",
      "contribution-logs:read",
    ]);

    const products = await (
      await request("/api/v1/products", "GET", undefined, issued.token)
    ).json();
    expect(products.data).toHaveLength(1);
    expect(products.data[0].createdAt).toBe(legacyIso);
    expect(products.data[0].updatedAt).toBe(legacyIso);

    const unitsLimited = await (
      await request("/api/v1/units?limit=2", "GET", undefined, issued.token)
    ).json();
    expect(unitsLimited.data).toHaveLength(1);
    expect(unitsLimited.data[0].createdAt).toBe(legacyIso);

    const unitsTotal = await (
      await request("/api/v1/units?limit=500&total=true", "GET", undefined, issued.token)
    ).json();
    expect(unitsTotal.meta.total).toBe(1);
    expect(unitsTotal.data[0].createdAt).toBe(legacyIso);

    const portfolio = await (
      await request("/api/v1/summaries/portfolio?currency=CNY", "GET", undefined, issued.token)
    ).json();
    expect(portfolio.data).toHaveLength(1);
    expect(portfolio.data[0].createdAt).toBe(legacyIso);

    const detail = await (
      await request(`/api/v1/units/${unitId}`, "GET", undefined, issued.token)
    ).json();
    expect(detail.data.createdAt).toBe(legacyIso);

    const preflight = await (
      await request(`/api/v1/units/${unitId}/preflight`, "GET", undefined, issued.token)
    ).json();
    expect(preflight.data.unit.createdAt).toBe(legacyIso);
    expect(preflight.data.expected.unitCode).toBe("LEG1");

    const patch = await request(
      `/api/v1/products/${productId}`,
      "PATCH",
      { name: "Legacy Fund Renamed" },
      issued.token,
      { "Idempotency-Key": "legacy-product-patch", "If-Match": '"1"' },
    );
    expect(patch.status).toBe(200);
    const patched = (await patch.json()).data;
    expect(patched.affected).toBe(1);
    const productAfter = await (
      await request(`/api/v1/products/${productId}`, "GET", undefined, issued.token)
    ).json();
    expect(productAfter.data.name).toBe("Legacy Fund Renamed");
    expect(productAfter.data.createdAt).toBe(legacyIso);
  });
});

describe("problem()", () => {
  test("logs unexpected errors without changing the response contract", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = {
      req: { method: "GET", path: "/api/v1/products" },
      header: () => {},
      json: (body: unknown, status: number) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
    };
    beginApiRequest(c as Parameters<typeof problem>[0]);
    const response = problem(
      c as Parameters<typeof problem>[0],
      new RangeError("Invalid time value"),
    );
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.code).toBe("internal_error");
    expect(body.requestId).toBeTruthy();
    expect(errorSpy).toHaveBeenCalledOnce();
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0]));
    expect(logged.requestId).toBe(body.requestId);
    expect(logged.method).toBe("GET");
    expect(logged.path).toBe("/api/v1/products");
    expect(logged.name).toBe("RangeError");
    expect(logged.message).toBe("Invalid time value");
    expect(logged.stack).toContain("RangeError");
    errorSpy.mockRestore();
  });
});

describe("Phase 1 scoped API contract fixes", () => {
  test("filters balance-anchors and account-classifications and narrows OpenAPI query schemas", async () => {
    const issued = await key([
      "balance-anchors:read",
      "balance-anchors:write",
      "account-classifications:read",
      "account-classifications:write",
    ]);

    for (const [i, item] of [
      { accountName: "平安银行-私行卡7777", type: "debit" },
      { accountName: "招商银行-信用卡", type: "credit" },
    ].entries()) {
      expect(
        (
          await request("/api/v1/account-classifications", "POST", item, issued.token, {
            "Idempotency-Key": `cls-${i}`,
          })
        ).status,
      ).toBe(201);
    }

    for (const [i, item] of [
      {
        accountName: "平安银行-私行卡7777",
        currency: "CNY",
        date: "2026-12-01",
        balanceCents: 100_000,
      },
      {
        accountName: "平安银行-私行卡7777",
        currency: "USD",
        date: "2026-12-10",
        balanceCents: 200_000,
      },
      {
        accountName: "招商银行-信用卡",
        currency: "CNY",
        date: "2026-12-10",
        balanceCents: -50_000,
      },
    ].entries()) {
      expect(
        (
          await request("/api/v1/balance-anchors", "POST", item, issued.token, {
            "Idempotency-Key": `anc-${i}`,
          })
        ).status,
      ).toBe(201);
    }

    const clsByAccount = await request(
      `/api/v1/account-classifications?account=${encodeURIComponent("平安银行-私行卡7777")}&type=debit`,
      "GET",
      undefined,
      issued.token,
    );
    expect(clsByAccount.status).toBe(200);
    expect((await clsByAccount.json()).data).toHaveLength(1);

    const ancFiltered = await request(
      `/api/v1/balance-anchors?account=${encodeURIComponent("平安银行-私行卡7777")}&currency=USD&startDate=2026-12-05&endDate=2026-12-15`,
      "GET",
      undefined,
      issued.token,
    );
    expect(ancFiltered.status).toBe(200);
    const ancData = (await ancFiltered.json()).data;
    expect(ancData).toHaveLength(1);
    expect(ancData[0].currency).toBe("USD");

    expect(
      (await request("/api/v1/balance-anchors?tag=foo", "GET", undefined, issued.token)).status,
    ).toBe(400);
    expect(
      (
        await request(
          "/api/v1/account-classifications?currency=CNY",
          "GET",
          undefined,
          issued.token,
        )
      ).status,
    ).toBe(400);

    const spec = await (await request("/api/v1/openapi.json")).json();
    const anchorParams = spec.paths["/api/v1/balance-anchors"].get.parameters
      .map((p: { name: string }) => p.name)
      .sort();
    expect(anchorParams).toEqual([
      "account",
      "currency",
      "cursor",
      "endDate",
      "limit",
      "startDate",
      "total",
    ]);
    const clsParams = spec.paths["/api/v1/account-classifications"].get.parameters
      .map((p: { name: string }) => p.name)
      .sort();
    expect(clsParams).toEqual([
      "account",
      "cursor",
      "includeInNetWorth",
      "limit",
      "status",
      "total",
      "type",
    ]);
  });

  test("ledger-replacements supports >500 rows atomically via chunked JSON and advertises 20000 limit", async () => {
    const issued = await key([
      "data:replace",
      "transactions:read",
      "transactions:write",
      "transactions:delete",
      "transfers:read",
      "transfers:write",
      "transfers:delete",
    ]);

    const instructionsDoc = await (await request("/api/v1/instructions")).json();
    expect(instructionsDoc.limits.replacementRows).toBe(20_000);

    const spec = await (await request("/api/v1/openapi.json")).json();
    const replaceSchema =
      spec.paths["/api/v1/ledger-replacements"].post.requestBody.content["application/json"].schema;
    expect(replaceSchema.properties.transactions.maxItems).toBe(20_000);
    expect(replaceSchema.properties.transfers.maxItems).toBe(20_000);

    const rows = Array.from({ length: 600 }, (_, i) => ({
      ...tx,
      date: `2026-06-${String((i % 28) + 1).padStart(2, "0")}`,
      amountCents: -(100 + i),
      note: `row-${i}`,
    }));
    const transferRows = [
      {
        date: "2026-06-15",
        account: "Bank",
        currency: "CNY",
        tags: ["xfer"],
        inflowAmountCents: 5000,
        outflowAmountCents: 0,
      },
    ];
    const payload = {
      year: 2026,
      transactions: rows,
      transfers: transferRows,
      expectedDataRevision: 0,
    };
    const previewRes = await request(
      "/api/v1/ledger-replacements/preview",
      "POST",
      payload,
      issued.token,
    );
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()).data;
    expect(preview.inserted).toEqual({ transactions: 600, transfers: 1 });

    const commitRes = await request(
      "/api/v1/ledger-replacements",
      "POST",
      { ...payload, digest: preview.digest },
      issued.token,
      { "Idempotency-Key": "replace-600" },
    );
    expect(commitRes.status).toBe(200);
    expect((await commitRes.json()).data.affected).toBe(601);
    expect(sqlite.prepare("SELECT count(*) n FROM transactions").get()).toEqual({ n: 600 });
    expect(sqlite.prepare("SELECT count(*) n FROM transfers").get()).toEqual({ n: 1 });
  });

  test("metadata supports default authorized sources plus account-classifications and balance-anchors", async () => {
    const issued = await key([
      "transactions:read",
      "transactions:write",
      "transfers:read",
      "account-classifications:read",
      "account-classifications:write",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);

    await request("/api/v1/transactions", "POST", tx, issued.token, {
      "Idempotency-Key": "meta-tx",
    });
    await request(
      "/api/v1/account-classifications",
      "POST",
      { accountName: "OnlyClassified", type: "financial" },
      issued.token,
      { "Idempotency-Key": "meta-cls" },
    );
    await request(
      "/api/v1/balance-anchors",
      "POST",
      {
        accountName: "OnlyAnchored",
        currency: "USD",
        date: "2025-12-31",
        balanceCents: 123_400,
      },
      issued.token,
      { "Idempotency-Key": "meta-anc" },
    );

    const defaultRes = await request("/api/v1/metadata", "GET", undefined, issued.token);
    expect(defaultRes.status).toBe(200);
    const defaultBody = await defaultRes.json();
    expect(defaultBody.meta.sources).toEqual([
      "transactions",
      "transfers",
      "account-classifications",
      "balance-anchors",
    ]);
    expect(defaultBody.data.accounts).toEqual(["Bank", "OnlyAnchored", "OnlyClassified"]);
    expect(defaultBody.data.currencies).toEqual(["CNY", "USD"]);
    expect(defaultBody.data.years).toEqual([2025, 2026]);

    const anchorsOnly = await request(
      "/api/v1/metadata?sources=balance-anchors",
      "GET",
      undefined,
      issued.token,
    );
    expect(anchorsOnly.status).toBe(200);
    const anchorsBody = await anchorsOnly.json();
    expect(anchorsBody.data).toEqual({
      years: [2025],
      currencies: ["USD"],
      accounts: ["OnlyAnchored"],
      categoryPaths: [],
      tags: [],
    });

    const clsOnly = await request(
      "/api/v1/metadata?sources=account-classifications",
      "GET",
      undefined,
      issued.token,
    );
    expect(clsOnly.status).toBe(200);
    expect((await clsOnly.json()).data).toEqual({
      years: [],
      currencies: [],
      accounts: ["OnlyClassified"],
      categoryPaths: [],
      tags: [],
    });

    const noMetaKey = await key(["products:read"]);
    expect((await request("/api/v1/metadata", "GET", undefined, noMetaKey.token)).status).toBe(403);
    expect(
      (await request("/api/v1/metadata?sources=products", "GET", undefined, issued.token)).status,
    ).toBe(400);
  });
});

describe("Phase 2 account management, bidirectional balances, reconcile and balance sheet", () => {
  test("batch upserts classifications and anchors idempotently and filters by status/includeInNetWorth", async () => {
    const issued = await key([
      "account-classifications:read",
      "account-classifications:write",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);

    const firstCls = await request(
      "/api/v1/account-classifications/batch",
      "POST",
      {
        items: [
          {
            accountName: "平安银行-私行卡7777",
            type: "debit",
            status: "active",
            includeInNetWorth: true,
            isUnitMirrored: false,
            note: "主卡",
          },
          {
            accountName: "销户-中信银行-信用卡",
            type: "credit",
            status: "archived",
            includeInNetWorth: true,
          },
          {
            accountName: "股票未授予",
            type: "financial",
            status: "active",
            includeInNetWorth: false,
            isUnitMirrored: true,
            note: "RSU",
          },
        ],
      },
      issued.token,
      { "Idempotency-Key": "cls-batch-1" },
    );
    expect(firstCls.status).toBe(201);
    const firstClsBody = await firstCls.json();
    expect(firstClsBody.data.created).toBe(3);
    expect(firstClsBody.data.updated).toBe(0);

    const updateCls = await request(
      "/api/v1/account-classifications/batch",
      "POST",
      {
        items: [
          {
            accountName: "平安银行-私行卡7777",
            type: "debit",
            status: "active",
            includeInNetWorth: true,
            isUnitMirrored: true,
            note: "已更新",
          },
        ],
      },
      issued.token,
      { "Idempotency-Key": "cls-batch-2" },
    );
    expect(updateCls.status).toBe(201);
    expect((await updateCls.json()).data).toMatchObject({ created: 0, updated: 1, affected: 1 });

    const archivedOnly = await request(
      "/api/v1/account-classifications?status=archived",
      "GET",
      undefined,
      issued.token,
    );
    expect(archivedOnly.status).toBe(200);
    expect(
      (await archivedOnly.json()).data.map((r: { accountName: string }) => r.accountName),
    ).toEqual(["销户-中信银行-信用卡"]);

    const excludedOnly = await request(
      "/api/v1/account-classifications?includeInNetWorth=false",
      "GET",
      undefined,
      issued.token,
    );
    expect(excludedOnly.status).toBe(200);
    const excludedRows = (await excludedOnly.json()).data;
    expect(excludedRows).toHaveLength(1);
    expect(excludedRows[0]).toMatchObject({
      accountName: "股票未授予",
      includeInNetWorth: false,
      isUnitMirrored: true,
      note: "RSU",
    });

    expect(
      (
        await request(
          "/api/v1/account-classifications/batch",
          "POST",
          {
            items: [
              { accountName: "Dup", type: "debit" },
              { accountName: "Dup", type: "credit" },
            ],
          },
          issued.token,
          { "Idempotency-Key": "cls-dup" },
        )
      ).status,
    ).toBe(400);

    const ancBatch1 = await request(
      "/api/v1/balance-anchors/batch",
      "POST",
      {
        items: [
          {
            accountName: "平安银行-私行卡7777",
            currency: "CNY",
            date: "2026-12-10",
            balanceCents: 100_000,
          },
          {
            accountName: "股票未授予",
            currency: "USD",
            date: "2026-12-10",
            balanceCents: 23_800_000,
          },
        ],
      },
      issued.token,
      { "Idempotency-Key": "anc-batch-1" },
    );
    expect(ancBatch1.status).toBe(201);
    expect((await ancBatch1.json()).data).toMatchObject({ created: 2, updated: 0, affected: 2 });

    const ancBatch2 = await request(
      "/api/v1/balance-anchors/batch",
      "POST",
      {
        items: [
          {
            accountName: "平安银行-私行卡7777",
            currency: "CNY",
            date: "2026-12-10",
            balanceCents: 120_000,
          },
        ],
      },
      issued.token,
      { "Idempotency-Key": "anc-batch-2" },
    );
    expect(ancBatch2.status).toBe(201);
    expect((await ancBatch2.json()).data).toMatchObject({ created: 0, updated: 1, affected: 1 });
  });

  test("reconstructs balances bidirectionally (exact, forward, backward) and filters archived accounts", async () => {
    const issued = await key([
      "transactions:read",
      "transactions:write",
      "transfers:read",
      "transfers:write",
      "account-classifications:read",
      "account-classifications:write",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);

    await request(
      "/api/v1/account-classifications/batch",
      "POST",
      {
        items: [
          { accountName: "BankA", type: "debit", status: "active" },
          { accountName: "ClosedCard", type: "credit", status: "archived" },
        ],
      },
      issued.token,
      { "Idempotency-Key": "bi-cls" },
    );
    await request(
      "/api/v1/balance-anchors",
      "POST",
      { accountName: "BankA", currency: "CNY", date: "2026-12-10", balanceCents: 100_000 },
      issued.token,
      { "Idempotency-Key": "bi-anc" },
    );
    await request(
      "/api/v1/transactions/batch",
      "POST",
      {
        items: [
          { ...tx, date: "2026-12-10", account: "BankA", type: "expense", amountCents: 20_000 },
          { ...tx, date: "2026-12-11", account: "BankA", type: "income", amountCents: 50_000 },
          { ...tx, date: "2026-12-09", account: "ClosedCard", type: "expense", amountCents: 1_000 },
        ],
      },
      issued.token,
      { "Idempotency-Key": "bi-txs" },
    );
    await request(
      "/api/v1/transfers",
      "POST",
      {
        date: "2026-12-10",
        account: "BankA",
        currency: "CNY",
        tags: [],
        inflowAmountCents: 10_000,
        outflowAmountCents: 0,
      },
      issued.token,
      { "Idempotency-Key": "bi-tr" },
    );

    // Exact on 2026-12-10, archived hidden by default
    const exact = await (
      await request("/api/v1/accounts/balances?asOf=2026-12-10", "GET", undefined, issued.token)
    ).json();
    expect(exact.data).toHaveLength(1);
    expect(exact.data[0]).toMatchObject({
      account: "BankA",
      reconstructedBalanceCents: 100_000,
      status: "known",
      direction: "exact",
    });

    // Forward on 2026-12-11: 100_000 + 50_000 = 150_000
    const forward = await (
      await request("/api/v1/accounts/balances?asOf=2026-12-11", "GET", undefined, issued.token)
    ).json();
    expect(forward.data[0]).toMatchObject({
      reconstructedBalanceCents: 150_000,
      direction: "forward",
    });

    // Backward on 2026-12-09: anchor(100_000) - (12-10 expense -20_000 + 12-10 transfer +10_000) = 110_000
    const backward = await (
      await request("/api/v1/accounts/balances?asOf=2026-12-09", "GET", undefined, issued.token)
    ).json();
    expect(backward.data[0]).toMatchObject({
      reconstructedBalanceCents: 110_000,
      status: "known",
      direction: "backward",
    });

    // includeArchived=true surfaces ClosedCard
    const withArchived = await (
      await request(
        "/api/v1/accounts/balances?asOf=2026-12-10&includeArchived=true",
        "GET",
        undefined,
        issued.token,
      )
    ).json();
    expect(withArchived.data.map((r: { account: string }) => r.account)).toEqual([
      "BankA",
      "ClosedCard",
    ]);
    expect(withArchived.data[1]).toMatchObject({
      accountStatus: "archived",
      status: "unknown",
      direction: null,
    });
  });

  test("reconciles account balances atomically with exact 3-level adjustment categories", async () => {
    const readWrite = await key([
      "transactions:read",
      "transactions:write",
      "transfers:read",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);
    const anchorOnlyKey = await key([
      "transactions:read",
      "transfers:read",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);

    // First reconcile on unknown account: sets initial anchor without fabricating adjustment tx
    const initial = await request(
      "/api/v1/accounts/reconcile",
      "POST",
      {
        accountName: "Wallet",
        currency: "CNY",
        date: "2026-12-01",
        actualBalanceCents: 100_000,
        mode: "adjust_and_anchor",
      },
      readWrite.token,
      { "Idempotency-Key": "rec-init" },
    );
    expect(initial.status).toBe(200);
    expect((await initial.json()).data).toMatchObject({
      transactionId: null,
      reconstructedBalanceCents: null,
      actualBalanceCents: 100_000,
      deltaCents: null,
    });

    // Missing transactions:write rejected for adjust_and_anchor
    expect(
      (
        await request(
          "/api/v1/accounts/reconcile",
          "POST",
          {
            accountName: "Wallet",
            currency: "CNY",
            date: "2026-12-05",
            actualBalanceCents: 105_000,
            mode: "adjust_and_anchor",
          },
          anchorOnlyKey.token,
          { "Idempotency-Key": "rec-no-scope" },
        )
      ).status,
    ).toBe(403);

    // Positive delta (+5000): 余额调整 / 投资收入 / 对账收入
    const gain = await request(
      "/api/v1/accounts/reconcile",
      "POST",
      {
        accountName: "Wallet",
        currency: "CNY",
        date: "2026-12-05",
        actualBalanceCents: 105_000,
        mode: "adjust_and_anchor",
        note: "利息补差",
      },
      readWrite.token,
      { "Idempotency-Key": "rec-gain" },
    );
    expect(gain.status).toBe(200);
    const gainData = (await gain.json()).data;
    expect(gainData).toMatchObject({
      reconstructedBalanceCents: 100_000,
      actualBalanceCents: 105_000,
      deltaCents: 5_000,
    });
    expect(gainData.transactionId).toBeTruthy();
    const gainTx = sqlite
      .prepare(
        "SELECT type,primary_category,secondary_category,tertiary_category,amount_cents,note FROM transactions WHERE id=?",
      )
      .get(gainData.transactionId);
    expect(gainTx).toEqual({
      type: "income",
      primary_category: "余额调整",
      secondary_category: "投资收入",
      tertiary_category: "对账收入",
      amount_cents: 5_000,
      note: "利息补差",
    });

    // Negative delta (-3000): 余额调整 / 系统支出 / 对账支出
    const loss = await request(
      "/api/v1/accounts/reconcile",
      "POST",
      {
        accountName: "Wallet",
        currency: "CNY",
        date: "2026-12-10",
        actualBalanceCents: 102_000,
        mode: "adjust_and_anchor",
      },
      readWrite.token,
      { "Idempotency-Key": "rec-loss" },
    );
    expect(loss.status).toBe(200);
    const lossData = (await loss.json()).data;
    expect(lossData.deltaCents).toBe(-3_000);
    const lossTx = sqlite
      .prepare(
        "SELECT type,primary_category,secondary_category,tertiary_category,amount_cents FROM transactions WHERE id=?",
      )
      .get(lossData.transactionId);
    expect(lossTx).toEqual({
      type: "expense",
      primary_category: "余额调整",
      secondary_category: "系统支出",
      tertiary_category: "对账支出",
      amount_cents: 3_000,
    });

    // anchor_only updates anchor without creating a transaction
    const txCountBefore = (
      sqlite.prepare("SELECT count(*) n FROM transactions").get() as { n: number }
    ).n;
    const anchorOnly = await request(
      "/api/v1/accounts/reconcile",
      "POST",
      {
        accountName: "Wallet",
        currency: "CNY",
        date: "2026-12-10",
        actualBalanceCents: 108_000,
        mode: "anchor_only",
      },
      anchorOnlyKey.token,
      { "Idempotency-Key": "rec-anchor-only" },
    );
    expect(anchorOnly.status).toBe(200);
    expect((await anchorOnly.json()).data).toMatchObject({
      transactionId: null,
      reconstructedBalanceCents: 102_000,
      actualBalanceCents: 108_000,
      deltaCents: 6_000,
    });
    expect(sqlite.prepare("SELECT count(*) n FROM transactions").get()).toEqual({
      n: txCountBefore,
    });
  });

  test("computes per-currency balance sheet with sign-based liabilities, excluded assets, and orthogonal unit mirroring", async () => {
    const issued = await key([
      "transactions:read",
      "transfers:read",
      "account-classifications:read",
      "account-classifications:write",
      "balance-anchors:read",
      "balance-anchors:write",
    ]);

    await request(
      "/api/v1/account-classifications/batch",
      "POST",
      {
        items: [
          { accountName: "BankMain", type: "debit", status: "active", includeInNetWorth: true },
          { accountName: "CreditOwed", type: "credit", status: "active", includeInNetWorth: true },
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
            isUnitMirrored: false,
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
      issued.token,
      { "Idempotency-Key": "bs-cls" },
    );

    await request(
      "/api/v1/balance-anchors/batch",
      "POST",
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
      issued.token,
      { "Idempotency-Key": "bs-anc" },
    );

    const res = await request(
      "/api/v1/summaries/balance-sheet?asOf=2026-12-10",
      "GET",
      undefined,
      issued.token,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    const cny = body.data.find((d: { currency: string }) => d.currency === "CNY");
    const usd = body.data.find((d: { currency: string }) => d.currency === "USD");

    expect(cny).toMatchObject({
      totalAssetsCents: 810_000, // 500k + 10k (overpaid credit) + 300k (unit mirrored)
      totalLiabilitiesCents: 80_000,
      netWorthCents: 730_000,
      unitMirroredAssetsCents: 300_000,
      knownCount: 4,
      unknownCount: 0,
      archivedCount: 1,
    });
    expect(cny.byType.credit).toEqual({
      assetsCents: 10_000,
      liabilitiesCents: 80_000,
      netCents: -70_000,
      knownCount: 2,
      unknownCount: 0,
    });

    expect(usd).toMatchObject({
      totalAssetsCents: 0,
      totalLiabilitiesCents: 0,
      netWorthCents: 0,
      knownCount: 0,
      unknownCount: 0,
      archivedCount: 0,
    });
    expect(usd.excludedTrackedAssets).toMatchObject({
      totalCents: 23_800_000,
      knownCount: 1,
      unknownCount: 0,
    });
  });
});
