import { beforeEach, describe, expect, test } from "bun:test";

import {
  api,
  cleanupUser,
  getA,
  makeProduct,
  makeTransaction,
  makeTransfer,
  makeUnit,
  postA,
  rawFetch,
  TEST_USER_A,
  TEST_USER_B,
  TOKENS,
} from "./helpers";

describe("E2E: /api/live, Access auth & cross-user isolation", () => {
  test("GET /api/live returns 200 no-store surety payload without auth", async () => {
    const res = await rawFetch({ path: "/api/live", omitAuth: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    const body = await res.json();
    expect(body).toMatchObject({
      status: "ok",
      checks: { db: "ok" },
      component: "noheir",
      build_sha: "test-build",
      database: { connected: true },
    });
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });

  test("enforces Access auth, CSRF origin, email mapping & retired SQL/MCP routes", async () => {
    for (const path of ["/api/reports/metadata", "/", "/terms", "/privacy", "/assets/private.js"])
      expect([401, 403]).toContain((await rawFetch({ path, omitAuth: true })).status);
    for (const k of ["expired", "audience", "issuer", "unknown"])
      expect([401, 403]).toContain(
        (await rawFetch({ path: "/api/auth/me", token: TOKENS[k] ?? "invalid" })).status,
      );
    for (const token of ["", "invalid", `${TOKENS[TEST_USER_A]}tampered`])
      expect([401, 403]).toContain((await rawFetch({ path: "/api/auth/me", token })).status);
    expect(
      (await rawFetch({ path: "/api/auth/me", headers: { Authorization: "Bearer secret" } }))
        .status,
    ).toBe(401);
    expect(
      (
        await rawFetch({
          path: "/api/products",
          method: "POST",
          headers: { Origin: "https://attacker.example" },
          body: { name: "csrf" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await rawFetch({
          path: "/api/auth/me",
          headers: {
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-Mode": "cors",
            "Sec-Fetch-Dest": "empty",
          },
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await api<{ user: { id: string; email: string } }>({
          path: "/api/auth/me",
          headers: { "X-User-Id": TEST_USER_B },
        })
      ).user,
    ).toMatchObject({ id: TEST_USER_A, email: `${TEST_USER_A}@test.local` });
    for (const path of ["/api/nonexistent", "/api/mcp", "/api/mcp/token"]) {
      const res = await rawFetch({ path, method: "POST", body: { sql: "SELECT 1" } });
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
    for (const path of ["/api/v1/query", "/api/v1/execute"])
      expect((await rawFetch({ path, method: "POST", body: { sql: "SELECT 1" } })).status).toBe(
        401,
      );

    const logoutRes = await rawFetch({ path: "/api/auth/logout", method: "POST", omitAuth: true });
    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers.get("clear-site-data")).toBe('"cache", "cookies", "storage"');
    expect(logoutRes.headers.get("cache-control")).toContain("no-store");
    expect(
      (
        await rawFetch({
          path: "/api/auth/logout",
          method: "POST",
          omitAuth: true,
          headers: { Origin: "https://attacker.example" },
        })
      ).status,
    ).toBe(403);
  });

  describe("cross-user isolation", () => {
    beforeEach(async () => {
      await cleanupUser(TEST_USER_A);
      await cleanupUser(TEST_USER_B);
    });

    test("User B cannot read or mutate User A resources", async () => {
      await postA("/api/data/import", {
        transactions: [makeTransaction({ note: "A" })],
        transfers: [makeTransfer()],
      });
      await postA("/api/products", makeProduct());
      const { unit } = await postA<{ unit: { id: string } }>("/api/units", makeUnit());

      expect(
        (
          await postA<{ total_returned: number }>(
            "/api/transactions/search",
            {},
            undefined,
            TEST_USER_B,
          )
        ).total_returned,
      ).toBe(0);
      for (const path of ["/api/transfers/years/2025", "/api/products", "/api/units"])
        expect((await getA<{ total_returned: number }>(path, TEST_USER_B)).total_returned).toBe(0);
      expect(
        (await getA<{ transaction_count: number }>("/api/reports/metadata", TEST_USER_B))
          .transaction_count,
      ).toBe(0);
      expect(
        (await rawFetch({ path: `/api/units/${unit.id}/logs`, userId: TEST_USER_B })).status,
      ).toBe(404);
    });
  });
});
