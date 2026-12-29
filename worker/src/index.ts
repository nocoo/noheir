import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";

import {
  expectedUnitSchema,
  searchContributionLogsSchema,
  updateSettingsSchema,
  yearImportBodySchema,
} from "../db/validation";
import type { ExistingUser } from "../lib/identity";
import { parseTransactionImportRow, parseTransferImportRow } from "../lib/import-parse";
import { handleLiveRequest } from "../lib/live";
import {
  buildSecurityHeaders,
  FETCH_METADATA_VARY_HEADERS,
  isApiPath,
  isFetchMetadataBlocked,
  isPublicRoute,
  isSameOriginRequest,
  originOf,
} from "../lib/request-policy";
import {
  buildUserReplaceStatements,
  buildYearReplaceStatements,
  chunkJsonArrays,
  MAX_IMPORT_BODY_BYTES,
  payloadExceedsBodyMax,
  type SqlStatement,
  transactionJsonRow,
  transferJsonRow,
  validateImportEnvelope,
  validateRowList,
} from "../lib/year-import";
import { authenticateRequest } from "./access";
import type { Env } from "./env";
import { ApiError } from "./financial-service";
import * as q from "./queries";
import {
  beginApiRequest,
  browserCommit,
  browserRemove,
  browserRestore,
  browserSave,
  browserState,
  createHumanApi,
  createMachineApi,
  problem,
} from "./scoped-api";

const VALID_CURRENCIES = new Set(["CNY", "USD", "HKD"]);
export type AppEnv = {
  Bindings: Env;
  Variables: { userId: string; user: ExistingUser; d1: D1Database };
};
type C = Context<AppEnv>;
const du = (c: C) => [c.get("d1"), c.get("userId")] as const;
const stripUndefined = <T extends Record<string, unknown>>(obj: T) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
const execBatch = async (d1: D1Database, stmts: SqlStatement[]) => {
  if (stmts.length) await d1.batch(stmts.map((s) => d1.prepare(s.sql).bind(...s.params)));
};
const parseBody = async <T>(
  c: C,
  schema: {
    safeParse: (
      v: unknown,
    ) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
  },
) => {
  const r = schema.safeParse(await c.req.json());
  return r.success
    ? { ok: true as const, data: r.data }
    : {
        ok: false as const,
        res: c.json({ error: r.error.issues.map((i) => i.message).join("; ") }, 400),
      };
};

const computeSecurityHeadersAndVary = (
  c: C,
  currentVary: string | null,
  hasHeader: (k: string) => boolean,
): Record<string, string> => {
  const url = new URL(c.req.url);
  const isHttps =
    url.protocol === "https:" || c.req.header("X-Forwarded-Proto")?.toLowerCase() === "https";
  const headers = buildSecurityHeaders({ path: url.pathname, isHttps });
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!hasHeader(k)) out[k] = v;
  }
  const existingVary = (currentVary ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  const seen = new Set(existingVary.map((v) => v.toLowerCase()));
  for (const h of FETCH_METADATA_VARY_HEADERS) {
    if (!seen.has(h.toLowerCase())) {
      existingVary.push(h);
      seen.add(h.toLowerCase());
    }
  }
  if (existingVary.length > 0) out.Vary = existingVary.join(", ");
  return out;
};

const applySecurityHeaders = (c: C, response: Response): Response => {
  const res = new Response(response.body, response);
  const updates = computeSecurityHeadersAndVary(c, res.headers.get("Vary"), (k) =>
    res.headers.has(k),
  );
  for (const [k, v] of Object.entries(updates)) {
    res.headers.set(k, v);
  }
  return res;
};

const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  await next();
  const updates = computeSecurityHeadersAndVary(c, c.res.headers.get("Vary"), (k) =>
    c.res.headers.has(k),
  );
  for (const [k, v] of Object.entries(updates)) {
    c.header(k, v);
  }
});
app.use("*", async (c, next) => {
  beginApiRequest(c);
  await next();
});
app.use(
  "*",
  bodyLimit({
    maxSize: MAX_IMPORT_BODY_BYTES,
    onError: (c) => {
      if (c.req.path === "/api/v1" || c.req.path.startsWith("/api/v1/")) {
        beginApiRequest(c);
        return problem(c, new ApiError(413, "request_body_too_large"));
      }
      return c.json({ error: "Request body too large" }, 413);
    },
  }),
);
app.use(
  "*",
  cors({
    origin: (origin, c) => (!origin || originOf(c.env.SITE_URL) === origin ? origin : ""),
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  }),
);
app.use("*", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  if (
    isFetchMetadataBlocked({
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      fetchSite: c.req.header("Sec-Fetch-Site") ?? null,
      fetchMode: c.req.header("Sec-Fetch-Mode") ?? null,
      fetchDest: c.req.header("Sec-Fetch-Dest") ?? null,
    })
  ) {
    return c.json({ error: "Cross-site request blocked" }, 403);
  }
  return next();
});
app.use("*", async (c, next) => {
  c.set("d1", c.env.DB);
  return next();
});

app.get("/.well-known/api-catalog", (c) =>
  c.json({ api: "/api/v1", openapi: "/api/v1/openapi.json", instructions: "/api/v1/instructions" }),
);
app.route("/api/v1", createMachineApi());

app.post("/api/auth/logout", (c) => {
  if (c.req.header("Authorization")) return c.json({ error: "Human authentication required" }, 401);
  if (
    !isSameOriginRequest({
      origin: c.req.header("Origin") ?? null,
      referer: c.req.header("Referer") ?? null,
      siteUrl: c.env.SITE_URL,
    })
  ) {
    return c.json({ error: "Forbidden" }, 403);
  }
  c.header("Clear-Site-Data", '"cache", "cookies", "storage"');
  c.header("Cache-Control", "no-store");
  return c.body(null, 204);
});

app.use("*", async (c, next) => {
  if (c.req.method === "OPTIONS" || isPublicRoute(c.req.method, new URL(c.req.url).pathname))
    return next();
  if (c.req.header("Authorization")) return c.json({ error: "Human authentication required" }, 401);
  const res = await authenticateRequest(c.req.raw, c.env, (email) =>
    q.findUsersByNormalizedEmail(c.get("d1"), email),
  );
  if (!res.ok)
    return c.json(
      { error: "Unauthorized" },
      res.reason === "misconfigured" ? 503 : res.reason === "unauthenticated" ? 401 : 403,
    );
  c.set("userId", res.user.id);
  c.set("user", res.user);
  return next();
});

app.get("/api/auth/me", (c) => {
  const { id, email, name, image } = c.get("user");
  return c.json({ user: { id, email, name, image } });
});
app.route("/api", createHumanApi());

for (const [table, parseRow, toJson] of [
  ["transactions", parseTransactionImportRow, transactionJsonRow],
  ["transfers", parseTransferImportRow, transferJsonRow],
] as const) {
  app.post(`/api/${table}/import`, async (c) => {
    const body = yearImportBodySchema.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "Invalid import request" }, 400);
    const parsed = validateImportEnvelope(
      body.data.year,
      body.data.rows,
      parseRow as (
        r: unknown,
        i: number,
      ) => { ok: true; row: { year: number } } | { ok: false; message: string },
      (r) => r.year,
    );
    if (!parsed.ok) return c.json({ error: parsed.message }, 400);
    const chunks = chunkJsonArrays(parsed.rows.map((r) => toJson(r as never)));
    if (!chunks.ok || payloadExceedsBodyMax(chunks.chunks))
      return c.json({ error: "Import too large" }, 413);
    const [d1, userId] = du(c);
    await execBatch(
      d1,
      buildYearReplaceStatements({
        table,
        userId,
        year: body.data.year,
        chunks: chunks.chunks,
        createdAt: Math.floor(Date.now() / 1000),
      }),
    );
    return c.json({ imported: parsed.rows.length });
  });
  app.get(`/api/${table}/years/:year/count`, async (c) =>
    c.json({
      count: await q.countByYear(c.get("d1"), table, c.get("userId"), +c.req.param("year")),
    }),
  );
  app.get(`/api/${table}/years/:year`, async (c) => {
    const rows = await q.listByYear(c.get("d1"), table, c.get("userId"), +c.req.param("year"));
    return c.json({ [table]: rows, total_returned: rows.length });
  });
}

app.post("/api/transactions/search", async (c) =>
  c.json(await q.searchTransactions(...du(c), await c.req.json())),
);

for (const res of [
  "products",
  "units",
  "contribution-logs",
  "expense-categories",
  "recurring-expenses",
] as const) {
  app.post(`/api/${res}`, (c) => browserSave(c, res));
  app.put(`/api/${res}/:id`, (c) => browserSave(c, res, true));
  app.delete(`/api/${res}/:id`, (c) => browserRemove(c, res));
}

app.get("/api/products", async (c) => {
  const { channel, category, currency, includeArchived } = c.req.query();
  const products = await q.listProducts(...du(c), {
    ...stripUndefined({ channel, category, currency }),
    includeArchived: includeArchived === "true",
  });
  return c.json({ products, total_returned: products.length, total_count: products.length });
});
app.get("/api/units", async (c) => {
  const [d1, userId] = du(c);
  const { status, strategy, tactics, currency, with_products } = c.req.query();
  const withProducts = with_products === "true";
  const all = await q.listUnits(
    d1,
    userId,
    stripUndefined({ status, strategy, tactics, currency }),
    withProducts,
  );
  const units = withProducts
    ? q.enrichUnitsWithAvailability(
        all,
        await q.getLatestInvestLogs(
          d1,
          userId,
          all.map((u) => String(u.id)),
        ),
      )
    : all;
  return c.json({ units, total_returned: units.length, total_count: units.length });
});
app.get("/api/units/:id/logs", async (c) => {
  const [d1, userId] = du(c);
  const id = c.req.param("id");
  const unit = await q.getUnitWithProduct(d1, userId, id);
  if (!unit) return c.json({ error: "Not found" }, 404);
  const [logs, latest] = await Promise.all([
    q.listLogsByUnit(d1, userId, id),
    q.getLatestInvestLogs(d1, userId, [id]),
  ]);
  const [enriched] = q.enrichUnitsWithAvailability([unit], latest);
  const product = unit.product as { name?: string | null } | null;
  return c.json({
    logs,
    version: unit.version,
    currentProductName: product?.name ?? null,
    availableDate: enriched?.availableDate ?? null,
    latestInvestDate: enriched?.latestInvestDate ?? null,
    expected: expectedUnitSchema.parse(unit),
  });
});
app.post("/api/units/:id/commit", browserCommit);

app.post("/api/contribution-logs/search", async (c) => {
  const parsed = await parseBody(c, searchContributionLogsSchema);
  return parsed.ok
    ? c.json(await q.searchContributionLogs(...du(c), stripUndefined(parsed.data)))
    : parsed.res;
});
app.post("/api/contribution-logs/:id/restore", browserRestore);

app.get("/api/settings", async (c) => c.json({ settings: await q.getSettings(...du(c)) }));
app.put("/api/settings", async (c) => {
  const parsed = await parseBody(c, updateSettingsSchema);
  return parsed.ok
    ? c.json({ settings: await q.upsertSettings(...du(c), stripUndefined(parsed.data)) })
    : parsed.res;
});
app.delete("/api/settings", async (c) =>
  (await q.deleteSettings(...du(c)))
    ? c.json({ success: true })
    : c.json({ error: "Not found" }, 404),
);

app.get("/api/reports/metadata", async (c) => c.json(await q.getMetadata(...du(c))));
app.get("/api/reports/data-health", async (c) => c.json(await q.getDataHealthSummary(...du(c))));
for (const [path, query] of [
  ["/api/reports/yearly-summary", (d, u, p) => q.getYearlySummary(d, u, p.year, p.currency)],
  [
    "/api/reports/category-summary",
    (d, u, p) => q.getCategorySummary(d, u, p.year, p.month, p.type, p.currency),
  ],
  ["/api/reports/account-summary", (d, u, p) => q.getAccountSummary(d, u, p.year, p.currency)],
  ["/api/reports/flow-summary", (d, u, p) => q.getFlowSummary(d, u, p.year, p.currency)],
] as readonly [
  string,
  (
    d: D1Database,
    u: string,
    p: { year: number; month: number | undefined; type: string | undefined; currency: string },
  ) => Promise<object>,
][]) {
  app.get(path, async (c) => {
    const { year, month, type, currency = "CNY" } = c.req.query();
    if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
    if (!year) return c.json({ error: "year is required" }, 400);
    const p = {
      year: parseInt(year, 10),
      month: month ? parseInt(month, 10) : undefined,
      type: type || undefined,
      currency,
    };
    return c.json({ ...(await query(...du(c), p)), currency });
  });
}

app.get("/api/expense-categories", async (c) =>
  c.json({ categories: await q.listExpenseCategories(...du(c)) }),
);
app.get("/api/recurring-expenses", async (c) =>
  c.json({ rules: await q.listRecurringExpenses(...du(c)) }),
);
app.post("/api/recurring-expenses/:id/state", browserState);

app.get("/api/data/export", async (c) => c.json(await q.exportUserData(...du(c))));
app.post("/api/data/import", async (c) => {
  const body = await c.req.json<{ transactions?: unknown; transfers?: unknown }>();
  const txs = validateRowList(body?.transactions, parseTransactionImportRow);
  const trs = validateRowList(body?.transfers, parseTransferImportRow);
  if (!txs.ok || !trs.ok) return c.json({ error: "Invalid backup records" }, 400);
  const txChunks = chunkJsonArrays(txs.rows.map(transactionJsonRow));
  const trChunks = chunkJsonArrays(trs.rows.map(transferJsonRow));
  if (
    !txChunks.ok ||
    !trChunks.ok ||
    payloadExceedsBodyMax([...txChunks.chunks, ...trChunks.chunks])
  )
    return c.json({ error: "Backup too large" }, 413);
  const [d1, userId] = du(c);
  const createdAt = Math.floor(Date.now() / 1000);
  await execBatch(d1, [
    ...buildUserReplaceStatements({
      table: "transactions",
      userId,
      chunks: txChunks.chunks,
      createdAt,
    }),
    ...buildUserReplaceStatements({
      table: "transfers",
      userId,
      chunks: trChunks.chunks,
      createdAt,
    }),
  ]);
  return c.json(
    { transactions_imported: txs.rows.length, transfers_imported: trs.rows.length },
    201,
  );
});

app.get("*", async (c) =>
  isApiPath(c.req.path)
    ? c.json({ error: "Not found" }, 404)
    : c.env.ASSETS
      ? c.env.ASSETS.fetch(c.req.raw)
      : c.json({ error: "Assets unavailable" }, 503),
);
app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((err, c) => {
  const res =
    err instanceof ApiError
      ? problem(c, err)
      : err instanceof HTTPException
        ? err.getResponse()
        : err instanceof SyntaxError
          ? c.json({ error: "Invalid JSON" }, 400)
          : (() => {
              console.error(`[Worker Error] ${c.req.method} ${c.req.path}:`, err.name);
              return c.json({ error: "Internal server error" }, 500);
            })();
  return applySecurityHeaders(c, res);
});

const worker = {
  fetch(request: Request, env: Env, ctx?: ExecutionContext): Response | Promise<Response> {
    if (request.method === "GET") {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/live" || pathname === "/api/live/") {
        return handleLiveRequest(request, env);
      }
    }
    return app.fetch(request, env, ctx);
  },
  request(
    input: RequestInfo | URL,
    requestInit?: RequestInit,
    env?: Env,
    executionCtx?: ExecutionContext,
  ): Response | Promise<Response> {
    const req =
      input instanceof Request
        ? requestInit
          ? new Request(input, requestInit)
          : input
        : new Request(
            typeof input === "string" && input.startsWith("/") ? `http://localhost${input}` : input,
            requestInit,
          );
    return this.fetch(req, env as Env, executionCtx);
  },
};

export { app };
export default worker;
