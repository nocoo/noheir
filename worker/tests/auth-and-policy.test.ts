import { beforeAll, describe, expect, test, vi } from "bun:test";

import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";

const { mockCreateRemoteJWKSet } = vi.hoisted(() => ({ mockCreateRemoteJWKSet: vi.fn() }));
vi.mock("jose", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jose")>()),
  createRemoteJWKSet: mockCreateRemoteJWKSet,
}));

import { accessIssuer, verifyAccessJwt } from "../lib/access-jwt";
import {
  type ExistingUser,
  identityFromJwtEmail,
  normalizeEmail,
  resolveExistingUser,
} from "../lib/identity";
import {
  handleLiveRequest,
  liveHeaders,
  livePayload,
  liveStatus,
  resolveBuildSha,
  withDeadline,
} from "../lib/live";
import {
  buildSecurityHeaders,
  extractAccessJwt,
  isApiPath,
  isFetchMetadataBlocked,
  isMutatingMethod,
  isPublicRoute,
  isSameOriginRequest,
  publicRouteKind,
} from "../lib/request-policy";
import { APP_VERSION, COMPONENT_NAME } from "../lib/version";
import { authenticateRequest } from "../src/access";
import type { Env } from "../src/env";

const AUD = "19d100ea22080f644154aad7b35785c1381874d27dec7fd238a2cb8fd7d640ee";
const ISSUER = "https://nocoo.cloudflareaccess.com";
const owner: ExistingUser = {
  id: "google-sub-original",
  email: "Owner@Example.com",
  name: "Owner",
  image: null,
  providerAccountId: "google-sub-original",
};

let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;

beforeAll(async () => {
  const [pair, other] = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]);
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  mockCreateRemoteJWKSet.mockReturnValue(
    createLocalJWKSet({
      keys: [{ ...(await exportJWK(pair.publicKey)), kid: "test-kid", alg: "RS256" }],
    }),
  );
});

const sign = (
  claims: JWTPayload,
  key = privateKey,
  extra: { exp?: string | number; iss?: string; aud?: string; omitEmail?: boolean } = {},
) =>
  new SignJWT(extra.omitEmail ? claims : { email: "owner@example.com", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "test-kid" })
    .setIssuer(extra.iss ?? ISSUER)
    .setAudience(extra.aud ?? AUD)
    .setExpirationTime(extra.exp ?? "5m")
    .setSubject(typeof claims.sub === "string" ? claims.sub : "access-sub")
    .sign(key);

const auth = (r: Request, overrides: Partial<Env> = {}, users: ExistingUser[] = [owner]) =>
  authenticateRequest(
    r,
    {
      DB: {} as Env["DB"],
      CF_ACCESS_TEAM_DOMAIN: "nocoo",
      CF_ACCESS_AUD: AUD,
      SITE_URL: "https://noheir.hexly.ai",
      ENVIRONMENT: "production",
      BUILD_SHA: "",
      ...overrides,
    },
    async () => users,
  );

describe("Access JWT & authenticateRequest", () => {
  test("accessIssuer & verifyAccessJwt verify claims, signature & cache JWKS", async () => {
    expect(
      [" nocoo ", "https://nocoo.cloudflareaccess.com/", "example.cloudflareaccess.com"].map(
        accessIssuer,
      ),
    ).toEqual([ISSUER, ISSUER, "https://example.cloudflareaccess.com"]);

    const valid = await sign({ sub: "access-sub", email: "Owner@example.com" });
    expect(await verifyAccessJwt(valid, ISSUER, AUD)).toMatchObject({
      email: "Owner@example.com",
      sub: "access-sub",
    });
    expect(String(mockCreateRemoteJWKSet.mock.calls[0]?.[0])).toBe(
      `${ISSUER}/cdn-cgi/access/certs`,
    );

    mockCreateRemoteJWKSet.mockClear();
    await verifyAccessJwt(valid, ISSUER, AUD);
    expect(mockCreateRemoteJWKSet).not.toHaveBeenCalled();

    for (const bad of [
      await sign({}, privateKey, { iss: "https://evil.example" }),
      await sign({}, privateKey, { aud: "other-aud" }),
      await sign({}, privateKey, { exp: "0s" }),
      await sign({}, otherPrivateKey),
      await sign({ sub: "s" }, privateKey, { omitEmail: true }),
    ])
      await expect(verifyAccessJwt(bad, ISSUER, AUD)).rejects.toThrow();
  });

  test("authenticateRequest fails closed across envs, config, users & CSRF", async () => {
    for (const ENVIRONMENT of ["local", "test", "production"])
      expect(await auth(new Request("http://127.0.0.1/api/products"), { ENVIRONMENT })).toEqual({
        ok: false,
        reason: "unauthenticated",
      });
    expect(
      await auth(new Request("https://noheir.hexly.ai/api/transactions"), {
        CF_ACCESS_TEAM_DOMAIN: "",
        CF_ACCESS_AUD: "",
      }),
    ).toEqual({ ok: false, reason: "misconfigured" });

    const goodJwt = await sign({ email: "Owner@Example.com", sub: "access-sub" });
    const badJwt = await sign({ email: "owner@example.com" }, otherPrivateKey);
    const req = (jwt: string, init: RequestInit = {}) =>
      new Request("https://noheir.hexly.ai/api/products", {
        ...init,
        headers: { "Cf-Access-Jwt-Assertion": jwt, ...(init.headers as Record<string, string>) },
      });

    for (const [r, users, want] of [
      [req(badJwt), [owner], { ok: false, reason: "unauthenticated" }],
      [req(goodJwt), [], { ok: false, reason: "forbidden" }],
      [req(goodJwt), [owner, { ...owner, id: "dup" }], { ok: false, reason: "forbidden" }],
      [req(goodJwt), [owner], { ok: true, user: owner }],
      [
        req(goodJwt, { method: "POST", headers: { Origin: "https://evil.example" } }),
        [owner],
        { ok: false, reason: "csrf" },
      ],
      [
        req(goodJwt, { method: "POST", headers: { Origin: "https://noheir.hexly.ai" } }),
        [owner],
        { ok: true, user: owner },
      ],
    ] as const)
      expect(await auth(r, {}, [...users])).toEqual(want);
  });
});

describe("request-policy, identity & live", () => {
  test("public routes, api path, CSRF & JWT extraction", () => {
    expect(publicRouteKind("GET", "/api/live")).toBe("live");
    for (const path of [
      "/",
      "///",
      "/terms",
      "/privacy",
      "/.well-known/oauth-authorization-server",
      "/api/mcp",
    ])
      expect(publicRouteKind("GET", path)).toBe("none");
    for (const [m, p] of [
      ["GET", "/api/mcp"],
      ["POST", "/api/mcp/authorize"],
      ["GET", "/api/transactions"],
    ])
      expect(isPublicRoute(m, p)).toBe(false);
    expect(["/api/live", "/.well-known/x", "/terms"].map(isApiPath)).toEqual([true, true, false]);
    expect(["POST", "get"].map(isMutatingMethod)).toEqual([true, false]);

    const siteUrl = "https://noheir.hexly.ai";
    for (const [args, want] of [
      [{ origin: siteUrl, referer: null, siteUrl }, true],
      [{ origin: null, referer: `${siteUrl}/account`, siteUrl }, true],
      [{ origin: "https://evil.example", referer: null, siteUrl }, false],
      [{ origin: null, referer: null, siteUrl }, false],
      [{ origin: "https://x", referer: null, siteUrl: "bad" }, false],
    ] as const)
      expect(isSameOriginRequest(args)).toBe(want);

    for (const [headers, want] of [
      [{ "Cf-Access-Jwt-Assertion": " h " }, "h"],
      [{ Cookie: "a=1; CF_Authorization=c%2Dt; b=2" }, "c-t"],
      [{ Cookie: "CF_Authorization=%E0%A4%A" }, "%E0%A4%A"],
      [{}, null],
      [{ Cookie: "other=1" }, null],
      [{ Cookie: "CF_Authorization=" }, null],
    ] as [Record<string, string>, string | null][])
      expect(extractAccessJwt(new Request(siteUrl, { headers }))).toBe(want);

    for (const [args, want] of [
      [
        { method: "GET", path: "/api/auth/me", fetchSite: null, fetchMode: null, fetchDest: null },
        false,
      ],
      [
        {
          method: "GET",
          path: "/api/auth/me",
          fetchSite: "same-origin",
          fetchMode: "cors",
          fetchDest: "empty",
        },
        false,
      ],
      [
        {
          method: "GET",
          path: "/",
          fetchSite: "none",
          fetchMode: "navigate",
          fetchDest: "document",
        },
        false,
      ],
      [
        {
          method: "GET",
          path: "/cashflow",
          fetchSite: "cross-site",
          fetchMode: "navigate",
          fetchDest: "document",
        },
        false,
      ],
      [
        {
          method: "GET",
          path: "/api/live",
          fetchSite: "cross-site",
          fetchMode: "cors",
          fetchDest: "empty",
        },
        false,
      ],
      [
        {
          method: "GET",
          path: "/opengraph-image.png",
          fetchSite: "cross-site",
          fetchMode: "no-cors",
          fetchDest: "image",
        },
        false,
      ],
      [
        {
          method: "GET",
          path: "/api/auth/me",
          fetchSite: "cross-site",
          fetchMode: "navigate",
          fetchDest: "document",
        },
        true,
      ],
      [
        {
          method: "GET",
          path: "/api/v1/transactions",
          fetchSite: "cross-site",
          fetchMode: "cors",
          fetchDest: "empty",
        },
        true,
      ],
      [
        {
          method: "POST",
          path: "/api/products",
          fetchSite: "cross-site",
          fetchMode: "cors",
          fetchDest: "empty",
        },
        true,
      ],
      [
        {
          method: "GET",
          path: "/api/auth/me",
          fetchSite: "same-site",
          fetchMode: "cors",
          fetchDest: "empty",
        },
        true,
      ],
      [
        {
          method: "GET",
          path: "/dashboard",
          fetchSite: "cross-site",
          fetchMode: "no-cors",
          fetchDest: "iframe",
        },
        true,
      ],
    ] as const)
      expect(isFetchMetadataBlocked(args)).toBe(want);

    const spaHeaders = buildSecurityHeaders({ path: "/cashflow", isHttps: true });
    expect(spaHeaders["Content-Security-Policy"]).toContain("script-src 'self';");
    expect(spaHeaders["Content-Security-Policy"]).toContain("base-uri 'none';");
    expect(spaHeaders["Strict-Transport-Security"]).toBe("max-age=31536000; includeSubDomains");
    expect(spaHeaders["X-Frame-Options"]).toBe("DENY");
    expect(spaHeaders["X-Content-Type-Options"]).toBe("nosniff");
    expect(spaHeaders["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(spaHeaders["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(spaHeaders["Cross-Origin-Resource-Policy"]).toBe("same-origin");

    const apiHeaders = buildSecurityHeaders({ path: "/api/transactions", isHttps: false });
    expect(apiHeaders["Content-Security-Policy"]).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(apiHeaders["Strict-Transport-Security"]).toBeUndefined();

    const ogHeaders = buildSecurityHeaders({ path: "/opengraph-image.png", isHttps: true });
    expect(ogHeaders["Cross-Origin-Resource-Policy"]).toBe("cross-origin");
  });

  test("identity normalization & live health contract", () => {
    expect(normalizeEmail("  Owner@Example.com ")).toBe("owner@example.com");
    for (const bad of [null, undefined, "   ", 1 as unknown as string])
      expect(normalizeEmail(bad)).toBeNull();
    for (const [email, users, want] of [
      [" owner@example.com ", [owner], { ok: true, user: owner }],
      ["other@example.com", [owner], { ok: false, reason: "unknown" }],
      ["owner@example.com", [owner, { ...owner, id: "2" }], { ok: false, reason: "ambiguous" }],
      ["  ", [owner], { ok: false, reason: "missing_email" }],
    ] as const)
      expect(resolveExistingUser(email, [...users])).toEqual(want);
    expect(identityFromJwtEmail(undefined, [owner])).toEqual({
      ok: false,
      reason: "missing_email",
    });
    expect(identityFromJwtEmail("owner@example.com", [owner]).ok).toBe(true);

    const ok = livePayload({
      connected: true,
      version: "2.6.4",
      buildSha: "abc123",
      timestamp: "2026-01-01T00:00:00.000Z",
    });
    expect([liveStatus(true), liveStatus(false)]).toEqual([200, 503]);
    expect(liveHeaders()).toEqual({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    });
    expect(Object.keys(ok).sort()).toEqual([
      "build_sha",
      "checks",
      "component",
      "database",
      "status",
      "timestamp",
      "version",
    ]);
    expect(ok).toMatchObject({
      status: "ok",
      checks: { db: "ok" },
      component: COMPONENT_NAME,
      database: { connected: true },
    });
    expect(livePayload({ connected: false, buildSha: "deadbeef" })).toMatchObject({
      status: "down",
      checks: { db: "error" },
      version: APP_VERSION,
      database: { connected: false },
    });
    expect([resolveBuildSha("fb"), resolveBuildSha()]).toEqual(["fb", ""]);
  });

  test("handleLiveRequest enforces B2 contract, missing DB, timeout, and no success logging", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const okDb = {
        prepare: (sql: string) => ({
          first: async () => (sql === "SELECT 1 AS ok" ? { ok: 1 } : null),
        }),
      } as unknown as D1Database;
      const okRes = await handleLiveRequest(new Request("https://noheir.test/api/live"), {
        DB: okDb,
        BUILD_SHA: "sha1",
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("content-type")).toBe("application/json; charset=utf-8");
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(okRes.headers.get("x-robots-tag")).toBe("noindex");
      expect(okRes.headers.get("strict-transport-security")).toContain("max-age=31536000");
      expect(await okRes.json()).toMatchObject({
        status: "ok",
        checks: { db: "ok" },
        build_sha: "sha1",
        database: { connected: true },
      });
      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();

      const missingRes = await handleLiveRequest(
        new Request("http://127.0.0.1/api/live", {
          headers: { "X-Forwarded-Proto": "https" },
        }),
        { BUILD_SHA: "sha1" },
      );
      expect(missingRes.status).toBe(503);
      expect(missingRes.headers.get("strict-transport-security")).toContain("max-age=31536000");
      expect(await missingRes.json()).toMatchObject({
        status: "down",
        checks: { db: "error" },
        database: { connected: false },
      });
      expect(errSpy).toHaveBeenCalledWith("live_check_missing_binding", "DB");

      const badRowDb = {
        prepare: () => ({ first: async () => ({ ok: 0 }) }),
      } as unknown as D1Database;
      const badRowRes = await handleLiveRequest(new Request("http://127.0.0.1/api/live"), {
        DB: badRowDb,
      });
      expect(badRowRes.status).toBe(503);
      expect(errSpy).toHaveBeenCalledWith("live_check_db_failed", "unexpected_result");

      const slowDb = {
        prepare: () => ({ first: () => new Promise(() => {}) }),
      } as unknown as D1Database;
      const timeoutRes = await handleLiveRequest(
        new Request("http://127.0.0.1/api/live"),
        { DB: slowDb },
        20,
      );
      expect(timeoutRes.status).toBe(503);
      expect(await timeoutRes.json()).toMatchObject({
        status: "down",
        checks: { db: "error" },
      });
      expect(errSpy).toHaveBeenCalledWith("live_check_db_failed", "live_timeout");

      const nonErrorDb = {
        prepare: () => ({ first: () => Promise.reject("secret db string") }),
      } as unknown as D1Database;
      const nonErrorRes = await handleLiveRequest(new Request("http://127.0.0.1/api/live"), {
        DB: nonErrorDb,
      });
      expect(nonErrorRes.status).toBe(503);
      const rawBody = await nonErrorRes.text();
      expect(rawBody).not.toContain("secret db string");
      expect(errSpy).toHaveBeenCalledWith("live_check_db_failed", "secret db string");

      await expect(withDeadline(Promise.resolve("late"), Date.now() - 1)).rejects.toThrow(
        "live_timeout",
      );
    } finally {
      logSpy.mockRestore();
      infoSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
