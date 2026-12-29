import { buildSecurityHeaders, FETCH_METADATA_VARY_HEADERS } from "./request-policy";
import { APP_VERSION, COMPONENT_NAME } from "./version";

declare const __BUILD_SHA__: string | undefined;

export const LIVE_TIMEOUT_MS = 2_000;

export interface LiveEnv {
  DB?: D1Database;
  BUILD_SHA?: string;
}

export function resolveBuildSha(fallback = ""): string {
  if (typeof __BUILD_SHA__ === "string" && __BUILD_SHA__.length > 0) {
    return __BUILD_SHA__;
  }
  return fallback;
}

const LIVE_VARY = FETCH_METADATA_VARY_HEADERS.join(", ");

export function liveHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
  };
}

export function livePayload(input: {
  connected: boolean;
  version?: string;
  buildSha?: string;
  timestamp?: string;
}): {
  status: "ok" | "down";
  version: string;
  checks: { db: "ok" | "error" };
  component: string;
  build_sha: string;
  timestamp: string;
  database: { connected: boolean };
} {
  return {
    status: input.connected ? "ok" : "down",
    version: input.version ?? APP_VERSION,
    checks: { db: input.connected ? "ok" : "error" },
    component: COMPONENT_NAME,
    build_sha: input.buildSha ?? resolveBuildSha(),
    timestamp: input.timestamp ?? new Date().toISOString(),
    database: { connected: input.connected },
  };
}

export function liveStatus(connected: boolean): 200 | 503 {
  return connected ? 200 : 503;
}

// Limits handler wait time against a shared deadline; does not cancel in-flight D1 queries.
export async function withDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("live_timeout");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("live_timeout")), remaining);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function handleLiveRequest(
  request: Request,
  env: LiveEnv,
  timeoutMs: number = LIVE_TIMEOUT_MS,
): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  const buildSha = resolveBuildSha(env.BUILD_SHA);
  let connected = false;

  if (!env.DB) {
    console.error("live_check_missing_binding", "DB");
  } else {
    try {
      const row = await withDeadline(
        env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>(),
        deadline,
      );
      if (row?.ok !== 1) throw new Error("unexpected_result");
      connected = true;
    } catch (err) {
      console.error("live_check_db_failed", err instanceof Error ? err.message : String(err));
    }
  }

  const url = new URL(request.url);
  const isHttps =
    url.protocol === "https:" ||
    request.headers.get("X-Forwarded-Proto")?.toLowerCase() === "https";
  const headers: Record<string, string> = {
    ...buildSecurityHeaders({ path: "/api/live", isHttps }),
    ...liveHeaders(),
    Vary: LIVE_VARY,
  };

  return Response.json(livePayload({ connected, buildSha }), {
    status: liveStatus(connected),
    headers,
  });
}
