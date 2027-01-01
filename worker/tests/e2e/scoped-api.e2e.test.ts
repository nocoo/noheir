import { beforeEach, describe, expect, test } from "bun:test";

import {
  API_SCOPES,
  type ApiEnvelope,
  type ApiMutation,
  type ApiScope,
} from "../../../src/domain/api-contract";
import {
  BASE_URL,
  cleanupUser,
  delA,
  makeProduct,
  postA,
  rawFetch,
  TEST_USER_A,
  TEST_USER_B,
} from "./helpers";

const issue = async (scopes: readonly ApiScope[] = API_SCOPES, userId = TEST_USER_A) =>
  (
    await postA<ApiEnvelope<{ id: string; token: string }>>(
      "/api/api-keys",
      { label: "E2E key", scopes, expiresInDays: 1 },
      undefined,
      userId,
    )
  ).data;
const v1 = (
  token: string,
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(`${BASE_URL}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const v1W = (
  token: string,
  path: string,
  body?: unknown,
  method = "POST",
  version?: number,
  key = crypto.randomUUID(),
) =>
  v1(token, path, method, body, {
    "Idempotency-Key": key,
    ...(version === undefined ? {} : { "If-Match": `"${version}"` }),
  });
const eq = async (r: Promise<Response>, code: number) => {
  const res = await r;
  await res.text();
  expect(res.status).toBe(code);
};
const tx = (account = "Bank", over = {}) => ({
  date: "2026-10-01",
  type: "income",
  primaryCategory: "Salary",
  secondaryCategory: "Work",
  tertiaryCategory: "Monthly",
  amountCents: 10000,
  account,
  currency: "CNY",
  tags: ["e2e"],
  ...over,
});

beforeEach(async () => {
  await cleanupUser(TEST_USER_A);
  await cleanupUser(TEST_USER_B);
});

describe("E2E: Scoped /api/v1 boundary over live Worker", () => {
  test("discovery, auth separation, 405 methods & key revocation", async () => {
    const specRes = await fetch(`${BASE_URL}/api/v1/openapi.json`);
    const spec = (await specRes.json()) as { openapi: string; paths: Record<string, unknown> };
    expect([
      specRes.status,
      spec.openapi,
      Object.keys(spec.paths).some((p) => p.includes("agent")),
    ]).toEqual([200, "3.1.0", false]);

    for (const path of ["/api/v1/me", "/api/v1/transactions"]) await eq(rawFetch({ path }), 401);
    const key = await issue();
    for (const [p, m, allow] of [
      ["/me", "POST", "GET"],
      ["/summaries/cash-flow", "POST", "GET"],
      ["/financial-preferences", "POST", "PATCH"],
    ] as const) {
      const r = await v1(key.token, p, m);
      expect([r.status, r.headers.get("allow")?.includes(allow)]).toEqual([405, true]);
    }
    for (const path of ["/api/api-keys", "/api/settings"])
      await eq(rawFetch({ path, headers: { Authorization: `Bearer ${key.token}` } }), 401);

    await postA(`/api/api-keys/${key.id}/revoke`, {});
    await eq(v1(key.token, "/me"), 401);
    await delA(`/api/api-keys/${key.id}`);
    await eq(v1(key.token, "/me"), 401);
  });

  test("idempotency replay, If-Match concurrency, audit cursors, reports & balance sheet", async () => {
    const [key, other] = [await issue(), await issue()];
    const idem = crypto.randomUUID();
    const first = await v1W(key.token, "/transactions", tx("Main"), "POST", undefined, idem);
    expect(first.status).toBe(201);
    const created = (await first.json()) as ApiEnvelope<ApiMutation>;
    const replay = await v1W(key.token, "/transactions", tx("Main"), "POST", undefined, idem);
    expect([replay.status, (await replay.json()).data.id]).toEqual([201, created.data.id]);
    await eq(v1W(key.token, "/transactions", tx("Diff"), "POST", undefined, idem), 409);
    await eq(v1W(key.token, `/transactions/${created.data.id}`, { note: "x" }, "PATCH", 9), 412);
    await eq(v1W(key.token, `/transactions/${created.data.id}`, { note: "ok" }, "PATCH", 1), 200);

    await postA("/api/products", makeProduct());
    const page1 = (await (await v1(key.token, "/audit-events?limit=1")).json()) as ApiEnvelope<
      unknown[]
    >;
    expect(page1.meta.hasMore).toBe(true);
    const cursorUrl = `/audit-events?limit=1&cursor=${encodeURIComponent(page1.meta.nextCursor ?? "")}`;
    await eq(v1(other.token, cursorUrl), 400);

    await eq(
      v1W(key.token, "/analyses", {
        title: "E2E Report",
        markdown: "# Summary",
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        currencies: ["CNY"],
        dataRevision: 0,
        evidence: [],
      }),
      201,
    );
    await eq(v1(key.token, cursorUrl), 409);
    for (const ep of [
      "/summaries/cash-flow?startDate=2026-01-01&endDate=2026-12-31&currency=CNY",
      "/summaries/balance-sheet?asOf=2026-10-31",
      "/summaries/yearly?year=2026",
      "/summaries/categories?year=2026",
      "/summaries/accounts?year=2026",
      "/summaries/flow?year=2026",
      "/summaries/financial-health?year=2026",
      "/summaries/liquidity?currency=CNY",
      "/summaries/quality?year=2026",
      "/summaries/contribution-logs",
      "/data/export",
    ])
      await eq(v1(key.token, ep), 200);

    await postA(`/api/api-keys/${key.id}/pause`, {});
    await eq(v1(key.token, "/me"), 403);
    await postA(`/api/api-keys/${key.id}/resume`, {});
    await eq(v1(key.token, "/me"), 200);
  });
});
