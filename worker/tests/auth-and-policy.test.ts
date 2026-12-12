import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import { beforeAll, describe, expect, test, vi } from "vitest";

const { mockCreateRemoteJWKSet } = vi.hoisted(() => ({ mockCreateRemoteJWKSet: vi.fn() }));
vi.mock("jose", async (importOriginal) => {
  const actual = await importOriginal<typeof import("jose")>();
  return { ...actual, createRemoteJWKSet: mockCreateRemoteJWKSet };
});

import { accessIssuer, verifyAccessJwt } from "../lib/access-jwt";
import {
  type ExistingUser,
  identityFromJwtEmail,
  normalizeEmail,
  resolveExistingUser,
} from "../lib/identity";
import { liveHeaders, livePayload, liveStatus, resolveBuildSha } from "../lib/live";
import {
  extractAccessJwt,
  isApiPath,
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
  const pair = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  const jwk = await exportJWK(pair.publicKey);
  jwk.kid = "test-kid";
  jwk.alg = "RS256";
  mockCreateRemoteJWKSet.mockReturnValue(createLocalJWKSet({ keys: [jwk] }));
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

const makeEnv = (overrides: Partial<Env> = {}): Env => ({
  DB: {} as Env["DB"],
  CF_ACCESS_TEAM_DOMAIN: "nocoo",
  CF_ACCESS_AUD: AUD,
  SITE_URL: "https://noheir.hexly.ai",
  ENVIRONMENT: "production",
  BUILD_SHA: "",
  ...overrides,
});

describe("Access JWT & authenticateRequest", () => {
  test("accessIssuer & verifyAccessJwt verify claims, signature & cache JWKS", async () => {
    expect(accessIssuer(" nocoo ")).toBe(ISSUER);
    expect(accessIssuer("https://nocoo.cloudflareaccess.com/")).toBe(ISSUER);
    expect(accessIssuer("example.cloudflareaccess.com")).toBe(
      "https://example.cloudflareaccess.com",
    );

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
    ]) {
      await expect(verifyAccessJwt(bad, ISSUER, AUD)).rejects.toThrow();
    }
  });

  test("authenticateRequest fails closed across envs, config, users & CSRF", async () => {
    for (const ENVIRONMENT of ["local", "test", "production"]) {
      expect(
        await authenticateRequest(
          new Request("http://127.0.0.1/api/products"),
          makeEnv({ ENVIRONMENT }),
          async () => [owner],
        ),
      ).toEqual({ ok: false, reason: "unauthenticated" });
    }
    expect(
      await authenticateRequest(
        new Request("https://noheir.hexly.ai/api/transactions"),
        makeEnv({ CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" }),
        async () => [owner],
      ),
    ).toEqual({ ok: false, reason: "misconfigured" });

    const goodJwt = await sign({ email: "Owner@Example.com", sub: "access-sub" });
    const badJwt = await sign({ email: "owner@example.com" }, otherPrivateKey);
    const req = (jwt: string, init: RequestInit = {}) =>
      new Request("https://noheir.hexly.ai/api/products", {
        ...init,
        headers: { "Cf-Access-Jwt-Assertion": jwt, ...(init.headers as Record<string, string>) },
      });

    expect(await authenticateRequest(req(badJwt), makeEnv(), async () => [owner])).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
    expect(await authenticateRequest(req(goodJwt), makeEnv(), async () => [])).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(
      await authenticateRequest(req(goodJwt), makeEnv(), async () => [
        owner,
        { ...owner, id: "dup" },
      ]),
    ).toEqual({ ok: false, reason: "forbidden" });

    const ok = await authenticateRequest(req(goodJwt), makeEnv(), async () => [owner]);
    expect(ok).toEqual({ ok: true, user: owner });

    expect(
      await authenticateRequest(
        req(goodJwt, { method: "POST", headers: { Origin: "https://evil.example" } }),
        makeEnv(),
        async () => [owner],
      ),
    ).toEqual({ ok: false, reason: "csrf" });
    expect(
      await authenticateRequest(
        req(goodJwt, { method: "POST", headers: { Origin: "https://noheir.hexly.ai" } }),
        makeEnv(),
        async () => [owner],
      ),
    ).toEqual({ ok: true, user: owner });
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
    expect([isApiPath("/api/live"), isApiPath("/.well-known/x"), isApiPath("/terms")]).toEqual([
      true,
      true,
      false,
    ]);
    expect([isMutatingMethod("POST"), isMutatingMethod("get")]).toEqual([true, false]);

    const siteUrl = "https://noheir.hexly.ai";
    expect(isSameOriginRequest({ origin: siteUrl, referer: null, siteUrl })).toBe(true);
    expect(isSameOriginRequest({ origin: null, referer: `${siteUrl}/account`, siteUrl })).toBe(
      true,
    );
    expect(isSameOriginRequest({ origin: "https://evil.example", referer: null, siteUrl })).toBe(
      false,
    );
    expect(isSameOriginRequest({ origin: null, referer: null, siteUrl })).toBe(false);
    expect(isSameOriginRequest({ origin: "https://x", referer: null, siteUrl: "bad" })).toBe(false);

    expect(
      extractAccessJwt(new Request(siteUrl, { headers: { "Cf-Access-Jwt-Assertion": " h " } })),
    ).toBe("h");
    expect(
      extractAccessJwt(
        new Request(siteUrl, { headers: { Cookie: "a=1; CF_Authorization=c%2Dt; b=2" } }),
      ),
    ).toBe("c-t");
    expect(
      extractAccessJwt(new Request(siteUrl, { headers: { Cookie: "CF_Authorization=%E0%A4%A" } })),
    ).toBe("%E0%A4%A");
    for (const h of [{}, { Cookie: "other=1" }, { Cookie: "CF_Authorization=" }])
      expect(extractAccessJwt(new Request(siteUrl, { headers: h }))).toBeNull();
  });

  test("identity normalization & live health contract", () => {
    expect(normalizeEmail("  Owner@Example.com ")).toBe("owner@example.com");
    for (const bad of [null, undefined, "   ", 1 as unknown as string])
      expect(normalizeEmail(bad)).toBeNull();
    expect(resolveExistingUser(" owner@example.com ", [owner])).toEqual({ ok: true, user: owner });
    expect(resolveExistingUser("other@example.com", [owner])).toEqual({
      ok: false,
      reason: "unknown",
    });
    expect(resolveExistingUser("owner@example.com", [owner, { ...owner, id: "2" }])).toEqual({
      ok: false,
      reason: "ambiguous",
    });
    expect(resolveExistingUser("  ", [owner])).toEqual({ ok: false, reason: "missing_email" });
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
    expect(liveStatus(true)).toBe(200);
    expect(liveStatus(false)).toBe(503);
    expect(liveHeaders()).toEqual({ "Cache-Control": "no-store" });
    expect(Object.keys(ok).sort()).toEqual([
      "build_sha",
      "component",
      "database",
      "status",
      "timestamp",
      "version",
    ]);
    expect(ok).toMatchObject({
      status: "ok",
      component: COMPONENT_NAME,
      database: { connected: true },
    });
    const fail = livePayload({ connected: false, buildSha: "deadbeef" });
    expect(fail).toMatchObject({
      status: "error",
      version: APP_VERSION,
      database: { connected: false },
    });
    expect([resolveBuildSha("fb"), resolveBuildSha()]).toEqual(["fb", ""]);
  });
});
