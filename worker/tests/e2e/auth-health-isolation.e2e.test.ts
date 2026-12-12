import { beforeEach, describe, expect, test } from "vitest";
import { cleanupUser } from "./helpers/cleanup";
import { api, rawFetch, TEST_USER_A, TEST_USER_B, TOKENS } from "./helpers/client";
import { makeProduct, makeTransaction, makeTransfer, makeUnit } from "./helpers/seed";

describe("E2E: /api/live & Access authentication", () => {
  test("GET /api/live returns 200 no-store surety payload without auth", async () => {
    const res = await rawFetch({ path: "/api/live", omitAuth: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.json();
    expect(body).toMatchObject({
      status: "ok",
      component: "noheir",
      build_sha: "test-build",
      database: { connected: true },
    });
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });

  test("rejects unauthenticated, invalid, forged, Bearer-on-human, and cross-origin requests", async () => {
    for (const path of ["/api/reports/metadata", "/", "/terms", "/privacy", "/assets/private.js"]) {
      expect([401, 403]).toContain((await rawFetch({ path, omitAuth: true })).status);
    }
    for (const k of ["expired", "audience", "issuer", "unknown"]) {
      expect([401, 403]).toContain(
        (await rawFetch({ path: "/api/auth/me", token: TOKENS[k] ?? "invalid" })).status,
      );
    }
    for (const token of ["", "invalid", `${TOKENS[TEST_USER_A]}tampered`]) {
      expect([401, 403]).toContain((await rawFetch({ path: "/api/auth/me", token })).status);
    }
    expect(
      (await rawFetch({ path: "/api/auth/me", headers: { Authorization: "Bearer secret" } }))
        .status,
    ).toBe(401);
    expect(
      (
        await rawFetch({
          path: "/api/products",
          method: "POST",
          userId: TEST_USER_A,
          headers: { Origin: "https://attacker.example" },
          body: { name: "csrf" },
        })
      ).status,
    ).toBe(403);
  });

  test("maps email to owner id, ignores forged headers, and removes legacy SQL/MCP routes", async () => {
    const me = await api<{ user: { id: string; email: string } }>({
      path: "/api/auth/me",
      userId: TEST_USER_A,
      headers: { "X-User-Id": TEST_USER_B },
    });
    expect(me.user).toMatchObject({ id: TEST_USER_A, email: `${TEST_USER_A}@test.local` });

    for (const path of ["/api/nonexistent", "/api/mcp", "/api/mcp/token"]) {
      const res = await rawFetch({ path, method: "POST", body: { sql: "SELECT 1" } });
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
    for (const path of ["/api/v1/query", "/api/v1/execute"]) {
      expect((await rawFetch({ path, method: "POST", body: { sql: "SELECT 1" } })).status).toBe(
        401,
      );
    }
  });
});

describe("E2E: Cross-user isolation", () => {
  beforeEach(async () => {
    await cleanupUser(TEST_USER_A);
    await cleanupUser(TEST_USER_B);
  });

  test("User B cannot read or mutate User A resources", async () => {
    const { transaction } = await api<{ transaction: { id: string; version: number } }>({
      method: "POST",
      path: "/api/transactions",
      userId: TEST_USER_A,
      body: makeTransaction({ note: "A" }),
    });
    await api({
      method: "POST",
      path: "/api/transfers",
      userId: TEST_USER_A,
      body: makeTransfer(),
    });
    await api({ method: "POST", path: "/api/products", userId: TEST_USER_A, body: makeProduct() });
    await api({ method: "POST", path: "/api/units", userId: TEST_USER_A, body: makeUnit() });

    expect(
      (
        await api<{ total_returned: number }>({
          method: "POST",
          path: "/api/transactions/search",
          userId: TEST_USER_B,
          body: {},
        })
      ).total_returned,
    ).toBe(0);
    expect(
      (
        await api<{ total_returned: number }>({
          method: "POST",
          path: "/api/transfers/search",
          userId: TEST_USER_B,
          body: {},
        })
      ).total_returned,
    ).toBe(0);
    expect(
      (await api<{ total_returned: number }>({ path: "/api/products", userId: TEST_USER_B }))
        .total_returned,
    ).toBe(0);
    expect(
      (await api<{ total_returned: number }>({ path: "/api/units", userId: TEST_USER_B }))
        .total_returned,
    ).toBe(0);
    expect(
      (
        await api<{ transaction_count: number }>({
          path: "/api/reports/metadata",
          userId: TEST_USER_B,
        })
      ).transaction_count,
    ).toBe(0);
    expect(
      (await rawFetch({ path: `/api/transactions/${transaction.id}`, userId: TEST_USER_B })).status,
    ).toBe(404);
  });
});
