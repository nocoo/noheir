import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import {
  searchContributionLogsSchema,
  updateSettingsSchema,
  yearImportBodySchema,
} from "../db/validation";
import type { ExistingUser } from "../lib/identity";
import { parseTransactionImportRow, parseTransferImportRow } from "../lib/import-parse";
import { liveHeaders, livePayload, liveStatus, resolveBuildSha } from "../lib/live";
import { isApiPath, isPublicRoute, originOf } from "../lib/request-policy";
import {
  buildUserReplaceStatements,
  buildYearReplaceStatements,
  chunkJsonArrays,
  MAX_IMPORT_BODY_BYTES,
  type NormalizedTransactionRow,
  type NormalizedTransferRow,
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
import {
  countByYear,
  deleteSettings,
  enrichUnitsWithAvailability,
  exportUserData,
  findUsersByNormalizedEmail,
  getAccountSummary,
  getCategorySummary,
  getFlowSummary,
  getLatestInvestLogs,
  getMetadata,
  getSettings,
  getUnitWithProduct,
  getYearlySummary,
  listByYear,
  listExpenseCategories,
  listLogsByUnit,
  listProducts,
  listRecurringExpenses,
  listUnits,
  searchContributionLogs,
  searchTransactions,
  upsertSettings,
} from "./queries";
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
type Variables = { userId: string; user: ExistingUser; d1: D1Database };
export type AppEnv = { Bindings: Env; Variables: Variables };
type C = Context<AppEnv>;

const stripUndefined = <T extends Record<string, unknown>>(obj: T) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };

async function execBatch(d1: D1Database, statements: SqlStatement[]) {
  if (statements.length) await d1.batch(statements.map((s) => d1.prepare(s.sql).bind(...s.params)));
}

function parseReportParams(c: C) {
  const { year, month, type, currency = "CNY" } = c.req.query();
  if (!VALID_CURRENCIES.has(currency)) return { err: c.json({ error: "Invalid currency" }, 400) };
  if (!year) return { err: c.json({ error: "year is required" }, 400) };
  return {
    year: parseInt(year, 10),
    month: month ? parseInt(month, 10) : undefined,
    type: type || undefined,
    currency,
  };
}

const app = new Hono<AppEnv>();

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
    origin: (origin, c) => {
      if (!origin) return origin;
      const site = originOf(c.env.SITE_URL);
      return site && origin === site ? origin : "";
    },
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  }),
);

app.use("*", async (c, next) => {
  c.set("d1", c.env.DB);
  return next();
});

app.get("/api/live", async (c) => {
  const headers = liveHeaders();
  const buildSha = resolveBuildSha(c.env.BUILD_SHA);
  try {
    await c.env.DB.prepare("SELECT 1 AS probe").first();
    return c.json(livePayload({ connected: true, buildSha }), liveStatus(true), headers);
  } catch {
    return c.json(livePayload({ connected: false, buildSha }), liveStatus(false), headers);
  }
});

app.get("/.well-known/api-catalog", (c) =>
  c.json({
    api: "/api/v1",
    openapi: "/api/v1/openapi.json",
    instructions: "/api/v1/instructions",
  }),
);

app.route("/api/v1", createMachineApi());

app.use("*", async (c, next) => {
  if (c.req.method === "OPTIONS" || isPublicRoute(c.req.method, new URL(c.req.url).pathname))
    return next();
  if (c.req.header("Authorization")) return c.json({ error: "Human authentication required" }, 401);
  const res = await authenticateRequest(c.req.raw, c.env, (email) =>
    findUsersByNormalizedEmail(c.get("d1"), email),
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

// ── Transactions & Transfers ──

for (const table of ["transactions", "transfers"] as const) {
  const isTx = table === "transactions";
  app.post(`/api/${table}/import`, async (c) => {
    const body = yearImportBodySchema.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "Invalid import request" }, 400);
    const parsed = isTx
      ? validateImportEnvelope(
          body.data.year,
          body.data.rows,
          parseTransactionImportRow,
          (r) => r.year,
        )
      : validateImportEnvelope(
          body.data.year,
          body.data.rows,
          parseTransferImportRow,
          (r) => r.year,
        );
    if (!parsed.ok) return c.json({ error: parsed.message }, 400);
    const chunks = chunkJsonArrays(
      isTx
        ? (parsed.rows as NormalizedTransactionRow[]).map(transactionJsonRow)
        : (parsed.rows as NormalizedTransferRow[]).map(transferJsonRow),
    );
    if (!chunks.ok || payloadExceedsBodyMax(chunks.chunks))
      return c.json({ error: "Import too large" }, 413);
    await execBatch(
      c.get("d1"),
      buildYearReplaceStatements({
        table,
        userId: c.get("userId"),
        year: body.data.year,
        chunks: chunks.chunks,
        createdAt: Math.floor(Date.now() / 1000),
      }),
    );
    return c.json({ imported: parsed.rows.length });
  });

  app.get(`/api/${table}/years/:year/count`, async (c) =>
    c.json({
      count: await countByYear(
        c.get("d1"),
        table,
        c.get("userId"),
        parseInt(c.req.param("year"), 10),
      ),
    }),
  );
  app.get(`/api/${table}/years/:year`, async (c) => {
    const rows = await listByYear(
      c.get("d1"),
      table,
      c.get("userId"),
      parseInt(c.req.param("year"), 10),
    );
    return c.json({ [table]: rows, total_returned: rows.length });
  });
}

app.post("/api/transactions/search", async (c) =>
  c.json(await searchTransactions(c.get("d1"), c.get("userId"), await c.req.json())),
);

// ── Products & Units ──

app.get("/api/products", async (c) => {
  const { channel, category, currency, includeArchived } = c.req.query();
  const products = await listProducts(c.get("d1"), c.get("userId"), {
    ...stripUndefined({ channel, category, currency }),
    includeArchived: includeArchived === "true",
  });
  return c.json({ products, total_returned: products.length, total_count: products.length });
});
app.post("/api/products", (c) => browserSave(c, "products"));
app.put("/api/products/:id", (c) => browserSave(c, "products", true));
app.delete("/api/products/:id", (c) => browserRemove(c, "products"));

app.get("/api/units", async (c) => {
  const d1 = c.get("d1");
  const userId = c.get("userId");
  const { status, strategy, tactics, currency, with_products } = c.req.query();
  const filters = stripUndefined({ status, strategy, tactics, currency });
  const withProducts = with_products === "true";
  const all = await listUnits(d1, userId, filters, withProducts);
  const units = withProducts
    ? enrichUnitsWithAvailability(
        all,
        await getLatestInvestLogs(
          d1,
          userId,
          all.map((u) => String(u.id)),
        ),
      )
    : all;
  return c.json({ units, total_returned: units.length, total_count: units.length });
});
app.post("/api/units", (c) => browserSave(c, "units"));
app.put("/api/units/:id", (c) => browserSave(c, "units", true));
app.delete("/api/units/:id", (c) => browserRemove(c, "units"));

app.get("/api/units/:id/logs", async (c) => {
  const d1 = c.get("d1");
  const userId = c.get("userId");
  const id = c.req.param("id");
  const unit = await getUnitWithProduct(d1, userId, id);
  if (!unit) return c.json({ error: "Not found" }, 404);
  const [logs, latest] = await Promise.all([
    listLogsByUnit(d1, userId, id),
    getLatestInvestLogs(d1, userId, [id]),
  ]);
  const [enriched] = enrichUnitsWithAvailability([unit], latest);
  const product = unit.product as { name?: string | null } | null;
  return c.json({
    logs,
    version: unit.version,
    currentProductName: product?.name ?? null,
    availableDate: enriched?.availableDate ?? null,
    latestInvestDate: enriched?.latestInvestDate ?? null,
    expected: {
      unitCode: unit.unitCode,
      amountCents: unit.amountCents,
      productId: unit.productId,
      currency: unit.currency,
      status: unit.status,
      strategy: unit.strategy,
      tactics: unit.tactics,
      startDate: unit.startDate,
      endDate: unit.endDate,
      note: unit.note,
      availableDateOverride: unit.availableDateOverride ?? null,
    },
  });
});
app.post("/api/units/:id/commit", browserCommit);

// ── Contribution Logs & Settings ──

app.post("/api/contribution-logs/search", async (c) => {
  const parsed = searchContributionLogsSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  return c.json(
    await searchContributionLogs(c.get("d1"), c.get("userId"), stripUndefined(parsed.data)),
  );
});
app.post("/api/contribution-logs", (c) => browserSave(c, "contribution-logs"));
app.put("/api/contribution-logs/:id", (c) => browserSave(c, "contribution-logs", true));
app.delete("/api/contribution-logs/:id", (c) => browserRemove(c, "contribution-logs"));
app.post("/api/contribution-logs/:id/restore", browserRestore);

app.get("/api/settings", async (c) =>
  c.json({ settings: await getSettings(c.get("d1"), c.get("userId")) }),
);
app.put("/api/settings", async (c) => {
  const parsed = updateSettingsSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  return c.json({
    settings: await upsertSettings(c.get("d1"), c.get("userId"), stripUndefined(parsed.data)),
  });
});
app.delete("/api/settings", async (c) =>
  (await deleteSettings(c.get("d1"), c.get("userId")))
    ? c.json({ success: true })
    : c.json({ error: "Not found" }, 404),
);

// ── Metadata, Reports, Recurring & Data Export/Import ──

app.get("/api/reports/metadata", async (c) =>
  c.json(await getMetadata(c.get("d1"), c.get("userId"))),
);

const reportRoutes = [
  [
    "/api/reports/yearly-summary",
    (d1: D1Database, u: string, p: { year: number; currency: string }) =>
      getYearlySummary(d1, u, p.year, p.currency),
  ],
  [
    "/api/reports/category-summary",
    (
      d1: D1Database,
      u: string,
      p: { year: number; month: number | undefined; type: string | undefined; currency: string },
    ) => getCategorySummary(d1, u, p.year, p.month, p.type, p.currency),
  ],
  [
    "/api/reports/account-summary",
    (d1: D1Database, u: string, p: { year: number; currency: string }) =>
      getAccountSummary(d1, u, p.year, p.currency),
  ],
  [
    "/api/reports/flow-summary",
    (d1: D1Database, u: string, p: { year: number; currency: string }) =>
      getFlowSummary(d1, u, p.year, p.currency),
  ],
] as const;

for (const [path, query] of reportRoutes) {
  app.get(path, async (c) => {
    const p = parseReportParams(c);
    if ("err" in p) return p.err;
    return c.json({ ...(await query(c.get("d1"), c.get("userId"), p)), currency: p.currency });
  });
}

app.get("/api/expense-categories", async (c) =>
  c.json({ categories: await listExpenseCategories(c.get("d1"), c.get("userId")) }),
);
app.post("/api/expense-categories", (c) => browserSave(c, "expense-categories"));
app.put("/api/expense-categories/:id", (c) => browserSave(c, "expense-categories", true));
app.delete("/api/expense-categories/:id", (c) => browserRemove(c, "expense-categories"));

app.get("/api/recurring-expenses", async (c) =>
  c.json({ rules: await listRecurringExpenses(c.get("d1"), c.get("userId")) }),
);
app.post("/api/recurring-expenses", (c) => browserSave(c, "recurring-expenses"));
app.put("/api/recurring-expenses/:id", (c) => browserSave(c, "recurring-expenses", true));
app.post("/api/recurring-expenses/:id/state", browserState);
app.delete("/api/recurring-expenses/:id", (c) => browserRemove(c, "recurring-expenses"));

app.get("/api/data/export", async (c) =>
  c.json(await exportUserData(c.get("d1"), c.get("userId"))),
);

app.post("/api/data/import", async (c) => {
  const body = await c.req.json<{ transactions?: unknown; transfers?: unknown }>();
  const transactions = validateRowList(body?.transactions, parseTransactionImportRow);
  const transfers = validateRowList(body?.transfers, parseTransferImportRow);
  if (!transactions.ok || !transfers.ok) return c.json({ error: "Invalid backup records" }, 400);
  const txChunks = chunkJsonArrays(transactions.rows.map(transactionJsonRow));
  const trChunks = chunkJsonArrays(transfers.rows.map(transferJsonRow));
  if (
    !txChunks.ok ||
    !trChunks.ok ||
    payloadExceedsBodyMax([...txChunks.chunks, ...trChunks.chunks])
  )
    return c.json({ error: "Backup too large" }, 413);
  const userId = c.get("userId");
  const createdAt = Math.floor(Date.now() / 1000);
  await execBatch(c.get("d1"), [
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
    { transactions_imported: transactions.rows.length, transfers_imported: transfers.rows.length },
    201,
  );
});

app.get("*", async (c) => {
  if (isApiPath(c.req.path)) return c.json({ error: "Not found" }, 404);
  if (!c.env.ASSETS) return c.json({ error: "Assets unavailable" }, 503);
  return c.env.ASSETS.fetch(c.req.raw);
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((err, c) => {
  if (err instanceof ApiError) return problem(c, err);
  if (err instanceof HTTPException) return err.getResponse();
  if (err instanceof SyntaxError) return c.json({ error: "Invalid JSON" }, 400);
  console.error(`[Worker Error] ${c.req.method} ${c.req.path}:`, err.name);
  return c.json({ error: "Internal server error" }, 500);
});

export default app;
