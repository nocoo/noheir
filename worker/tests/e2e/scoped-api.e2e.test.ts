import { beforeEach, describe, expect, test } from "vitest";
import {
  API_SCOPES,
  type ApiEnvelope,
  type ApiMutation,
  type ApiScope,
} from "../../../src/domain/api-contract";
import { cleanupUser } from "./helpers/cleanup";
import { BASE_URL, delA, postA, rawFetch, TEST_USER_A, TEST_USER_B } from "./helpers/client";
import { makeProduct } from "./helpers/seed";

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

const v1Write = (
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
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths).some((p) => p.includes("agent"))).toBe(false);

    for (const path of ["/api/v1/me", "/api/v1/transactions"])
      expect((await rawFetch({ path })).status).toBe(401);
    const key = await issue();
    for (const [p, m, allow] of [
      ["/me", "POST", "GET"],
      ["/summaries/cash-flow", "POST", "GET"],
      ["/financial-preferences", "POST", "PATCH"],
    ] as const) {
      const r = await v1(key.token, p, m);
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toContain(allow);
    }
    for (const path of ["/api/api-keys", "/api/settings"])
      expect(
        (await rawFetch({ path, headers: { Authorization: `Bearer ${key.token}` } })).status,
      ).toBe(401);

    await delA(`/api/api-keys/${key.id}`);
    expect((await v1(key.token, "/me")).status).toBe(401);
  });

  test("idempotency replay, If-Match concurrency, audit cursors, reports & balance sheet", async () => {
    const key = await issue();
    const other = await issue();
    const idem = crypto.randomUUID();
    const first = await v1Write(key.token, "/transactions", tx("Main"), "POST", undefined, idem);
    expect(first.status).toBe(201);
    const created = (await first.json()) as ApiEnvelope<ApiMutation>;
    const replay = await v1Write(key.token, "/transactions", tx("Main"), "POST", undefined, idem);
    expect([replay.status, (await replay.json()).data.id]).toEqual([201, created.data.id]);
    expect(
      (await v1Write(key.token, "/transactions", tx("Diff"), "POST", undefined, idem)).status,
    ).toBe(409);
    expect(
      (await v1Write(key.token, `/transactions/${created.data.id}`, { note: "x" }, "PATCH", 9))
        .status,
    ).toBe(412);
    expect(
      (await v1Write(key.token, `/transactions/${created.data.id}`, { note: "ok" }, "PATCH", 1))
        .status,
    ).toBe(200);

    await postA("/api/products", makeProduct());
    const page1 = (await (await v1(key.token, "/audit-events?limit=1")).json()) as ApiEnvelope<
      unknown[]
    >;
    expect(page1.meta.hasMore).toBe(true);
    const cursorUrl = `/audit-events?limit=1&cursor=${encodeURIComponent(page1.meta.nextCursor ?? "")}`;
    expect((await v1(other.token, cursorUrl)).status).toBe(400);

    const rep = await v1Write(key.token, "/analyses", {
      title: "E2E Report",
      markdown: "# Summary",
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
      currencies: ["CNY"],
      dataRevision: 0,
      evidence: [],
    });
    expect(rep.status).toBe(201);
    expect((await v1(key.token, cursorUrl)).status).toBe(409);
    expect(
      (
        await v1(
          key.token,
          "/summaries/cash-flow?startDate=2026-01-01&endDate=2026-12-31&currency=CNY",
        )
      ).status,
    ).toBe(200);
    expect((await v1(key.token, "/summaries/balance-sheet?asOf=2026-10-31")).status).toBe(200);
    for (const ep of [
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
      expect((await v1(key.token, ep)).status).toBe(200);

    await postA(`/api/api-keys/${key.id}/pause`, {});
    expect((await v1(key.token, "/me")).status).toBe(403);
    await postA(`/api/api-keys/${key.id}/resume`, {});
    expect((await v1(key.token, "/me")).status).toBe(200);
  });
});
