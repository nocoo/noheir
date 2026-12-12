import { Hono } from "hono";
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
import { buildProductsSummary } from "../lib/products-summary";
import { isApiPath, isPublicRoute, originOf } from "../lib/request-policy";
import { buildUnitsSummary, type UnitSummaryInput } from "../lib/units-summary";
import type {
  NormalizedTransactionRow,
  NormalizedTransferRow,
  SqlStatement,
} from "../lib/year-import";
import {
  buildUserReplaceStatements,
  buildYearReplaceStatements,
  chunkJsonArrays,
  MAX_IMPORT_BODY_BYTES,
  payloadExceedsBodyMax,
  transactionJsonRow,
  transferJsonRow,
  validateImportEnvelope,
  validateRowList,
} from "../lib/year-import";
import { authenticateRequest } from "./access";
import type { Env } from "./env";
import { ApiError } from "./financial-service";
import {
  countArchivedProducts,
  countByYear,
  deleteByYear,
  deleteSettings,
  enrichUnitsWithAvailability,
  exportUserData,
  findById,
  findUsersByNormalizedEmail,
  getAccountSummary,
  getCategorySummary,
  getFlowSummary,
  getLatestInvestLogs,
  getMetadata,
  getMonthlyReport,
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
  searchTransfers,
  summarizeContributionLogs,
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

function pickDefined(obj: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) result[k] = v;
  }
  return result;
}

function stripUndefined<T extends Record<string, unknown>>(
  obj: T,
): { [K in keyof T]: Exclude<T[K], undefined> } {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) result[k] = v;
  }
  return result as { [K in keyof T]: Exclude<T[K], undefined> };
}

async function execBatch(d1: D1Database, statements: SqlStatement[]) {
  if (!statements.length) return;
  await d1.batch(statements.map((s) => d1.prepare(s.sql).bind(...s.params)));
}

const VALID_CURRENCIES = new Set(["CNY", "USD", "HKD"]);

type Variables = {
  userId: string;
  user: ExistingUser;
  d1: D1Database;
};

export type AppEnv = { Bindings: Env; Variables: Variables };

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
  if (c.req.method === "OPTIONS") return next();
  const path = new URL(c.req.url).pathname;
  if (isPublicRoute(c.req.method, path)) return next();

  if (c.req.header("Authorization")) return c.json({ error: "Human authentication required" }, 401);

  const result = await authenticateRequest(c.req.raw, c.env, (email) =>
    findUsersByNormalizedEmail(c.get("d1"), email),
  );
  if (!result.ok) {
    const status =
      result.reason === "misconfigured" ? 503 : result.reason === "unauthenticated" ? 401 : 403;
    return c.json({ error: "Unauthorized" }, status);
  }

  c.set("userId", result.user.id);
  c.set("user", result.user);
  return next();
});

app.get("/api/auth/me", (c) => {
  const user = c.get("user");
  return c.json({
    user: { id: user.id, email: user.email, name: user.name, image: user.image },
  });
});

app.route("/api", createHumanApi());

// ── Transactions & Transfers (year import, search, CRUD) ──

for (const table of ["transactions", "transfers"] as const) {
  const isTx = table === "transactions";
  const singular = isTx ? "transaction" : "transfer";

  app.post(`/api/${table}/import`, async (c) => {
    const body = yearImportBodySchema.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "Invalid import request" }, 400);
    const parsed = isTx
      ? validateImportEnvelope<NormalizedTransactionRow>(
          body.data.year,
          body.data.rows,
          parseTransactionImportRow,
          (r) => r.year,
        )
      : validateImportEnvelope<NormalizedTransferRow>(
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

  app.post(`/api/${table}/search`, async (c) => {
    const body = await c.req.json();
    const res = isTx
      ? await searchTransactions(c.get("d1"), c.get("userId"), body)
      : await searchTransfers(c.get("d1"), c.get("userId"), body);
    return c.json(res);
  });

  app.post(`/api/${table}/bulk`, async (c) => {
    const body = await c.req.json<{ rows?: unknown }>();
    const parsed = isTx
      ? validateRowList(body?.rows, parseTransactionImportRow)
      : validateRowList(body?.rows, parseTransferImportRow);
    if (!parsed.ok) return c.json({ error: parsed.message }, 400);
    const chunks = chunkJsonArrays(
      isTx
        ? (parsed.rows as NormalizedTransactionRow[]).map(transactionJsonRow)
        : (parsed.rows as NormalizedTransferRow[]).map(transferJsonRow),
    );
    if (!chunks.ok || payloadExceedsBodyMax(chunks.chunks))
      return c.json({ error: "Import too large" }, 413);
    const stmts = buildUserReplaceStatements({
      table,
      userId: c.get("userId"),
      chunks: chunks.chunks,
      createdAt: Math.floor(Date.now() / 1000),
    }).slice(1);
    await execBatch(c.get("d1"), stmts);
    return c.json({ inserted: parsed.rows.length }, 201);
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

  app.delete(`/api/${table}/years/:year`, async (c) =>
    c.json({
      deleted: await deleteByYear(
        c.get("d1"),
        table,
        c.get("userId"),
        parseInt(c.req.param("year"), 10),
      ),
    }),
  );

  app.post(`/api/${table}`, (c) => browserSave(c, table));
  app.get(`/api/${table}/:id`, async (c) => {
    const row = await findById(c.get("d1"), table, c.get("userId"), c.req.param("id"));
    return row ? c.json({ [singular]: row }) : c.json({ error: "Not found" }, 404);
  });
  app.put(`/api/${table}/:id`, (c) => browserSave(c, table, true));
  app.delete(`/api/${table}/:id`, (c) => browserRemove(c, table));
}

// ── Products ──

app.get("/api/products/summary", async (c) => {
  const includeArchived = c.req.query("includeArchived") === "true";
  const [products, archivedCount] = await Promise.all([
    listProducts(c.get("d1"), c.get("userId"), { includeArchived }),
    countArchivedProducts(c.get("d1"), c.get("userId")),
  ]);
  return c.json(buildProductsSummary(products, archivedCount));
});

app.get("/api/products", async (c) => {
  const { channel, category, currency, includeArchived, fields, limit, offset } = c.req.query();
  const limitNum =
    limit !== undefined ? Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200) : undefined;
  const offsetNum = Math.max(parseInt(offset ?? "0", 10) || 0, 0);
  const all = await listProducts(c.get("d1"), c.get("userId"), {
    ...pickDefined({ channel, category, currency }),
    includeArchived: includeArchived === "true",
  });
  const page =
    limitNum !== undefined ? all.slice(offsetNum, offsetNum + limitNum) : all.slice(offsetNum);
  const products =
    fields === "minimal"
      ? page.map((p) => ({
          id: p.id,
          version: p.version,
          name: p.name,
          channel: p.channel,
          category: p.category,
          currency: p.currency,
        }))
      : page;
  return c.json({ products, total_returned: products.length, total_count: all.length });
});

app.get("/api/products/:id", async (c) => {
  const row = await findById(c.get("d1"), "financial_products", c.get("userId"), c.req.param("id"));
  return row ? c.json({ product: row }) : c.json({ error: "Not found" }, 404);
});
app.post("/api/products", (c) => browserSave(c, "products"));
app.put("/api/products/:id", (c) => browserSave(c, "products", true));
app.delete("/api/products/:id", (c) => browserRemove(c, "products"));

// ── Units ──

app.get("/api/units/summary", async (c) => {
  const currency = c.req.query("currency") ?? "CNY";
  if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
  const d1 = c.get("d1"),
    userId = c.get("userId");
  const units = await listUnits(d1, userId, {}, true);
  const latest = await getLatestInvestLogs(
    d1,
    userId,
    units.map((u) => String(u.id)),
  );
  const enriched = enrichUnitsWithAvailability(units, latest);
  return c.json({
    ...buildUnitsSummary(enriched as unknown as UnitSummaryInput[], currency),
    currency,
  });
});

app.get("/api/units", async (c) => {
  const d1 = c.get("d1"),
    userId = c.get("userId");
  const {
    status,
    strategy,
    tactics,
    currency,
    with_products,
    fields,
    limit,
    offset,
    available_within_days,
  } = c.req.query();
  const filters = pickDefined({ status, strategy, tactics, currency });
  const limitNum =
    limit !== undefined ? Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200) : undefined;
  const offsetNum = Math.max(parseInt(offset ?? "0", 10) || 0, 0);
  const availDays =
    available_within_days !== undefined ? parseInt(available_within_days, 10) : undefined;
  const fieldLevel =
    with_products === "true"
      ? "full"
      : fields === "standard" || fields === "full"
        ? fields
        : "minimal";
  const needsAvail = availDays !== undefined && !Number.isNaN(availDays);

  if (fieldLevel === "minimal" && !needsAvail) {
    const all = await listUnits(d1, userId, filters, false);
    const page =
      limitNum !== undefined ? all.slice(offsetNum, offsetNum + limitNum) : all.slice(offsetNum);
    const units = page.map((u) => ({
      id: u.id,
      version: u.version,
      unitCode: u.unitCode,
      amountCents: u.amountCents,
      status: u.status,
      strategy: u.strategy,
      tactics: u.tactics,
      currency: u.currency,
      productId: u.productId,
    }));
    return c.json({ units, total_returned: units.length, total_count: all.length });
  }

  const all = await listUnits(d1, userId, filters, true);
  const latest = await getLatestInvestLogs(
    d1,
    userId,
    all.map((u) => String(u.id)),
  );
  let enriched = enrichUnitsWithAvailability(all, latest);
  if (needsAvail) {
    enriched = enriched.filter(
      (u) => u.daysUntilAvailable !== null && u.daysUntilAvailable <= availDays,
    );
  }
  const page =
    limitNum !== undefined
      ? enriched.slice(offsetNum, offsetNum + limitNum)
      : enriched.slice(offsetNum);
  const units =
    fieldLevel === "full"
      ? page
      : page.map((u) => ({
          id: u.id,
          version: u.version,
          unitCode: u.unitCode,
          amountCents: u.amountCents,
          status: u.status,
          strategy: u.strategy,
          tactics: u.tactics,
          currency: u.currency,
          productId: u.productId,
          availableDate: u.availableDate,
          isAvailable: u.isAvailable,
          daysUntilAvailable: u.daysUntilAvailable,
          daysUntilLocked: u.daysUntilLocked,
          latestInvestDate: u.latestInvestDate,
        }));
  return c.json({ units, total_returned: units.length, total_count: enriched.length });
});

app.get("/api/units/:id", async (c) => {
  const d1 = c.get("d1"),
    userId = c.get("userId"),
    id = c.req.param("id");
  if (c.req.query("with_products") === "true") {
    const unit = await getUnitWithProduct(d1, userId, id);
    if (!unit) return c.json({ error: "Not found" }, 404);
    const latest = await getLatestInvestLogs(d1, userId, [id]);
    const [enriched] = enrichUnitsWithAvailability([unit], latest);
    return c.json({ unit: enriched });
  }
  const row = await findById(d1, "capital_units", userId, id);
  return row ? c.json({ unit: row }) : c.json({ error: "Not found" }, 404);
});
app.post("/api/units", (c) => browserSave(c, "units"));
app.put("/api/units/:id", (c) => browserSave(c, "units", true));
app.delete("/api/units/:id", (c) => browserRemove(c, "units"));

app.get("/api/units/:id/logs", async (c) => {
  const d1 = c.get("d1"),
    userId = c.get("userId"),
    id = c.req.param("id");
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

app.post("/api/units/:id/commit", (c) => browserCommit(c));

// ── Contribution Logs ──

app.post("/api/contribution-logs/search", async (c) => {
  const parsed = searchContributionLogsSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  return c.json(
    await searchContributionLogs(c.get("d1"), c.get("userId"), stripUndefined(parsed.data)),
  );
});

app.get("/api/contribution-logs/summary/unit/:unitId", async (c) => {
  const unitId = c.req.param("unitId");
  if (!(await findById(c.get("d1"), "capital_units", c.get("userId"), unitId)))
    return c.json({ error: "Unit not found" }, 404);
  return c.json({
    summary: await summarizeContributionLogs(c.get("d1"), c.get("userId"), { unitId }),
  });
});

app.get("/api/contribution-logs/summary/product/:productId", async (c) => {
  const productId = c.req.param("productId");
  if (!(await findById(c.get("d1"), "financial_products", c.get("userId"), productId)))
    return c.json({ error: "Product not found" }, 404);
  return c.json({
    summary: await summarizeContributionLogs(c.get("d1"), c.get("userId"), { productId }),
  });
});

app.get("/api/contribution-logs/:id", async (c) => {
  const row = await findById(c.get("d1"), "contribution_logs", c.get("userId"), c.req.param("id"));
  return row ? c.json({ log: row }) : c.json({ error: "Not found" }, 404);
});
app.post("/api/contribution-logs", (c) => browserSave(c, "contribution-logs"));
app.put("/api/contribution-logs/:id", (c) => browserSave(c, "contribution-logs", true));
app.delete("/api/contribution-logs/:id", (c) => browserRemove(c, "contribution-logs"));
app.post("/api/contribution-logs/:id/restore", (c) => browserRestore(c));

// ── Settings (human-only UI preferences) ──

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
app.delete("/api/settings", async (c) => {
  const ok = await deleteSettings(c.get("d1"), c.get("userId"));
  return ok ? c.json({ success: true }) : c.json({ error: "Not found" }, 404);
});

// ── Metadata & Reports ──

app.get("/api/reports/metadata", async (c) =>
  c.json(await getMetadata(c.get("d1"), c.get("userId"))),
);

app.get("/api/reports/yearly-summary", async (c) => {
  const { year, currency = "CNY" } = c.req.query();
  if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
  if (!year) return c.json({ error: "year is required" }, 400);
  return c.json({
    ...(await getYearlySummary(c.get("d1"), c.get("userId"), parseInt(year, 10), currency)),
    currency,
  });
});

app.get("/api/reports/category-summary", async (c) => {
  const { year, month, type, currency = "CNY" } = c.req.query();
  if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
  if (!year) return c.json({ error: "year is required" }, 400);
  return c.json({
    ...(await getCategorySummary(
      c.get("d1"),
      c.get("userId"),
      parseInt(year, 10),
      month ? parseInt(month, 10) : undefined,
      type || undefined,
      currency,
    )),
    currency,
  });
});

app.get("/api/reports/account-summary", async (c) => {
  const { year, currency = "CNY" } = c.req.query();
  if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
  if (!year) return c.json({ error: "year is required" }, 400);
  return c.json({
    ...(await getAccountSummary(c.get("d1"), c.get("userId"), parseInt(year, 10), currency)),
    currency,
  });
});

app.get("/api/reports/flow-summary", async (c) => {
  const { year, currency = "CNY" } = c.req.query();
  if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
  if (!year) return c.json({ error: "year is required" }, 400);
  return c.json({
    ...(await getFlowSummary(c.get("d1"), c.get("userId"), parseInt(year, 10), currency)),
    currency,
  });
});

app.get("/api/reports/monthly-summary", async (c) => {
  const { year, month, currency = "CNY" } = c.req.query();
  if (!VALID_CURRENCIES.has(currency)) return c.json({ error: "Invalid currency" }, 400);
  if (!year || !month) return c.json({ error: "year and month are required" }, 400);
  return c.json({
    ...(await getMonthlyReport(
      c.get("d1"),
      c.get("userId"),
      parseInt(year, 10),
      parseInt(month, 10),
      currency,
    )),
    currency,
  });
});

// ── Expense Categories & Recurring Expenses ──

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
app.post("/api/recurring-expenses/:id/state", (c) => browserState(c));
app.delete("/api/recurring-expenses/:id", (c) => browserRemove(c, "recurring-expenses"));

// ── Data Export / Import ──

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
