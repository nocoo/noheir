export function isMutatingMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE";
}

export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** Same-origin check for authenticated browser mutations. Fail closed. */
export function isSameOriginRequest(input: {
  origin: string | null;
  referer: string | null;
  siteUrl: string;
}): boolean {
  const siteOrigin = originOf(input.siteUrl);
  if (!siteOrigin) return false;
  if (input.origin) return input.origin === siteOrigin;
  if (input.referer) {
    const refererOrigin = originOf(input.referer);
    return refererOrigin === siteOrigin;
  }
  return false;
}

export type PublicRouteKind = "live" | "none";

export function publicRouteKind(method: string, path: string): PublicRouteKind {
  const m = method.toUpperCase();
  const normalized = path.replace(/\/+$/, "") || "/";

  if (m === "GET" && normalized === "/api/live") return "live";
  return "none";
}

export function isPublicRoute(method: string, path: string): boolean {
  return publicRouteKind(method, path) !== "none";
}

export function isApiPath(path: string): boolean {
  return path === "/api" || path.startsWith("/api/") || path.startsWith("/.well-known/");
}

const PUBLIC_FETCH_METADATA_PATHS = new Set([
  "/api/live",
  "/opengraph-image.png",
  "/favicon.ico",
  "/robots.txt",
  "/manifest.json",
]);

const SAFE_FETCH_METHODS = new Set(["GET", "HEAD"]);

/** Pre-auth Fetch Metadata isolation guard. Fails closed for cross-site/same-site API & subresource requests. */
export function isFetchMetadataBlocked(input: {
  method: string;
  path: string;
  fetchSite: string | null;
  fetchMode: string | null;
  fetchDest: string | null;
}): boolean {
  const fetchSite = input.fetchSite?.trim().toLowerCase() || null;
  if (!fetchSite || fetchSite === "same-origin" || fetchSite === "none") return false;

  const method = input.method.toUpperCase();
  if (!SAFE_FETCH_METHODS.has(method)) return true;

  const normalized = input.path.replace(/\/+$/, "") || "/";
  if (PUBLIC_FETCH_METADATA_PATHS.has(normalized)) return false;

  const fetchMode = input.fetchMode?.trim().toLowerCase() || null;
  const fetchDest = input.fetchDest?.trim().toLowerCase() || null;
  if (!isApiPath(normalized) && fetchMode === "navigate" && fetchDest === "document") {
    return false;
  }

  return true;
}

export const FETCH_METADATA_VARY_HEADERS = [
  "Sec-Fetch-Dest",
  "Sec-Fetch-Mode",
  "Sec-Fetch-Site",
] as const;

const PAGE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

export function buildSecurityHeaders(input: {
  path: string;
  isHttps: boolean;
}): Record<string, string> {
  const normalized = input.path.replace(/\/+$/, "") || "/";
  const isApi = isApiPath(normalized);
  const isPublicShareAsset = normalized === "/opengraph-image.png" || normalized === "/favicon.ico";

  return {
    "Content-Security-Policy": isApi ? API_CSP : PAGE_CSP,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": isPublicShareAsset ? "cross-origin" : "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    ...(input.isHttps
      ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" }
      : {}),
  };
}

export function extractAccessJwt(request: Request): string | null {
  const header = request.headers.get("Cf-Access-Jwt-Assertion");
  if (header?.trim()) return header.trim();
  const cookie = request.headers.get("Cookie");
  if (!cookie) return null;
  const match = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}
