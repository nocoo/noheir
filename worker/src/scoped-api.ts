import { type Context, type Handler, Hono } from "hono";
import { z } from "zod";
import {
  API_RESOURCES,
  API_SCOPES,
  type ApiResource,
  type ApiScope,
  accountClassificationSchema,
  accountStatusSchema,
  apiCurrencySchema,
  apiKeyCreateSchema,
  balanceAnchorSchema,
  financialPreferencesSchema,
  reconcileAccountSchema,
} from "../../src/domain/api-contract";
import { calculateFinancialHealth } from "../../src/lib/financial-health-algorithm";
import { computeOccurrences, type RecurrenceRule } from "../../src/lib/recurring-expense";
import { commitUnitSchema, expectedUnitSchema, updateUnitSchema } from "../db/validation";
import { computeAvailability } from "../lib/availability";
import { isRecurringStatus, patchForTransition } from "../lib/recurring-state";
import { buildCommitStatements, type SwapTarget } from "../lib/unit-commit";
import { buildUnitsSummary, type UnitSummaryInput } from "../lib/units-summary";
import { chunkJsonArrays, MAX_IMPORT_ROWS, payloadExceedsBodyMax } from "../lib/year-import";
import {
  assertSafe,
  BALANCE_READ_SCOPES,
  balanceSheetQuerySchema,
  balancesQuerySchema,
  planReconcileAccount,
  queryAccountBalances,
  queryBalanceSheet,
} from "./api-balances";
import {
  ApiError,
  canonical,
  checkedRead,
  dbFields,
  owned,
  patchSchema,
  prepareFinancialData,
  type Row,
  references,
  resources,
  rowStatement,
  type Sql,
  sha256,
  validated,
  wire,
} from "./financial-service";
import type { AppEnv } from "./index";
import {
  enrichUnitsWithAvailability,
  exportUserData,
  getAccountSummary,
  getCategorySummary,
  getFlowSummary,
  getLatestInvestLogs,
  getYearlySummary,
  listByYear,
  listUnits,
  summarizeContributionLogs,
} from "./queries";

type Principal = {
  owner: string;
  kind: "human" | "apiKey";
  keyId: string | null;
  scopes: ApiScope[];
};
type C = Context<AppEnv>;
type Plan = { statements: Sql[]; precondition?: Sql; data: Row; status: 200 | 201 };
type Operation = {
  scopes: readonly string[];
  body?: z.ZodType;
  query?: z.ZodType;
  conditional?: string;
  precondition?: boolean;
  public?: boolean;
};

const principals = new WeakMap<object, Principal>();
const requests = new WeakMap<object, string>();
const operationRegistry = new WeakMap<
  Hono<AppEnv>,
  Map<string, { path: string; method: string; operation: Operation }>
>();
const guardArgs = ["$GUARD_PARAMS"];
const PORTFOLIO_SCOPES = ["products:read", "units:read", "contribution-logs:read"] as const;
const RATE_LIMITS = {
  windowSeconds: 60,
  keyRequests: 120,
  ownerRequests: 600,
  keyExpensive: 20,
  ownerExpensive: 60,
  lastUsedWriteSeconds: 60,
};

const principal = (c: C): Principal =>
  principals.get(c) ?? {
    owner: c.get("userId"),
    kind: "human",
    keyId: null,
    scopes: [...API_SCOPES],
  };
const requestId = (c: C) => requests.get(c) ?? crypto.randomUUID();
const db = (c: C) => c.get("d1");
const q1 = (c: C, sql: string, ...p: unknown[]) =>
  db(c)
    .prepare(sql)
    .bind(...p);
const parseOr400 = <T>(schema: z.ZodType<T>, raw: unknown, code = "invalid_query"): T => {
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, code);
  return r.data;
};
const nowIso = () => new Date().toISOString();
const result = (c: C, data: unknown, meta: Row = {}, status: 200 | 201 = 200) =>
  c.json({ data, meta: { requestId: requestId(c), ...meta } }, status);

function requireScopes(c: C, scopes: readonly string[]) {
  const missing = scopes.filter((scope) => !principal(c).scopes.includes(scope as ApiScope));
  if (missing.length) throw new ApiError(403, "insufficient_scope", { missingScopes: missing });
}

async function json(c: C): Promise<unknown> {
  if (!c.req.header("Content-Type")?.toLowerCase().startsWith("application/json"))
    throw new ApiError(415, "unsupported_media_type");
  try {
    return await c.req.json();
  } catch {
    throw new ApiError(400, "invalid_json");
  }
}

function ifMatch(c: C): number {
  const value = c.req.header("If-Match");
  if (value === undefined) throw new ApiError(428, "if_match_required");
  if (!/^"(?:0|[1-9]\d*)"$/.test(value)) throw new ApiError(400, "invalid_if_match");
  const version = Number(value.slice(1, -1));
  if (!Number.isSafeInteger(version)) throw new ApiError(400, "invalid_if_match");
  return version;
}

export function beginApiRequest(c: C) {
  if (!requests.has(c)) requests.set(c, crypto.randomUUID());
  c.header("X-Request-Id", requestId(c));
  c.header("Cache-Control", "no-store");
}

export function problem(c: C, error: unknown): Response {
  const failure = error instanceof ApiError ? error : new ApiError(500, "internal_error");
  if (!(error instanceof ApiError)) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error(
      JSON.stringify({
        level: "error",
        requestId: requestId(c),
        method: c.req.method,
        path: c.req.path,
        name: err.name,
        message: err.message,
        stack: err.stack,
      }),
    );
  }
  if (failure.status === 401) c.header("WWW-Authenticate", "Bearer");
  if (failure.status === 429) c.header("Retry-After", "60");
  return c.json(
    {
      type: `https://noheir.hexly.ai/problems/${failure.code}`,
      title: failure.code.replaceAll("_", " "),
      status: failure.status,
      code: failure.code,
      requestId: requestId(c),
      ...(failure.fields ? { errors: failure.fields } : {}),
    },
    failure.status,
    { "Content-Type": "application/problem+json" },
  );
}

function setup(app: Hono<AppEnv>) {
  app.use("*", async (c, next) => {
    beginApiRequest(c);
    await next();
  });
  app.onError((error, c) => problem(c, error));
}

async function authenticate(c: C): Promise<Principal> {
  const header = c.req.header("Authorization");
  const url = new URL(c.req.url);
  const local =
    url.origin === new URL(c.env.SITE_URL).origin &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !local) ||
    !header ||
    !/^Bearer nhk_[A-Za-z0-9_-]{43}$/.test(header)
  )
    throw new ApiError(401, "invalid_credentials");
  const row = await q1(
    c,
    "SELECT * FROM api_keys WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?",
    await sha256(header.slice(7)),
    Date.now(),
  ).first<Row>();
  if (!row) throw new ApiError(401, "invalid_credentials");
  if (row.paused_at != null) throw new ApiError(403, "key_paused");
  let parsed: ReturnType<typeof apiKeyCreateSchema.shape.scopes.safeParse>;
  try {
    parsed = apiKeyCreateSchema.shape.scopes.safeParse(JSON.parse(String(row.scopes)));
  } catch {
    throw new ApiError(401, "invalid_credentials");
  }
  if (!parsed.success) throw new ApiError(401, "invalid_credentials");
  await q1(
    c,
    "UPDATE api_keys SET last_used_at=? WHERE id=? AND (last_used_at IS NULL OR last_used_at<?)",
    Date.now(),
    row.id,
    Date.now() - 60000,
  ).run();
  return {
    owner: String(row.owner_id),
    kind: "apiKey",
    keyId: String(row.id),
    scopes: parsed.data,
  };
}

async function rateLimit(c: C) {
  const p = principal(c);
  const window = Math.floor(Date.now() / 60000) * 60000;
  const expensive =
    /\/(aggregate|portfolio|balances|balance-sheet|occurrences|metadata|export)$/.test(
      c.req.path,
    ) ||
    c.req.path.includes("/summaries/") ||
    c.req.path.includes("/ledger-replacements");
  const budgets = [
    { subject: `key:${p.keyId}`, budget: "requests", limit: RATE_LIMITS.keyRequests },
    { subject: `owner:${p.owner}`, budget: "requests", limit: RATE_LIMITS.ownerRequests },
    ...(expensive
      ? [
          { subject: `key:${p.keyId}`, budget: "expensive", limit: RATE_LIMITS.keyExpensive },
          { subject: `owner:${p.owner}`, budget: "expensive", limit: RATE_LIMITS.ownerExpensive },
        ]
      : []),
  ];
  const results = await db(c).batch<Row>([
    q1(c, "DELETE FROM api_rate_limits WHERE window_start<?", window - 60000),
    ...budgets.map((b) =>
      q1(
        c,
        "INSERT INTO api_rate_limits(subject,budget,window_start,count) VALUES(?,?,?,1) ON CONFLICT(subject,budget,window_start) DO UPDATE SET count=count+1 RETURNING count",
        b.subject,
        b.budget,
        window,
      ),
    ),
  ]);
  if (budgets.some((b, i) => Number(results[i + 1]?.results[0]?.count) > b.limit))
    throw new ApiError(429, "rate_limit_exceeded");
}

function keyInfo(row: Row) {
  const iso = (v: unknown) => (v == null ? null : new Date(Number(v)).toISOString());
  return {
    id: row.id,
    label: row.label,
    prefix: row.prefix,
    scopes: JSON.parse(String(row.scopes)),
    createdAt: new Date(Number(row.created_at)).toISOString(),
    expiresAt: new Date(Number(row.expires_at)).toISOString(),
    pausedAt: iso(row.paused_at),
    revokedAt: iso(row.revoked_at),
    lastUsedAt: iso(row.last_used_at),
  };
}

const auditKey = (c: C, id: string, operation: string) =>
  q1(
    c,
    "INSERT INTO api_audit(id,owner_id,actor_kind,key_id,request_id,operation,resource,resource_id,created_at) VALUES(?,?,'human',NULL,?,?,'api-keys',?,?)",
    crypto.randomUUID(),
    principal(c).owner,
    requestId(c),
    operation,
    id,
    Date.now(),
  );

async function mutate(
  c: C,
  resource: string,
  input: unknown,
  build: (token: string) => Promise<Plan>,
): Promise<Response> {
  const p = principal(c);
  const key = c.req.header("Idempotency-Key");
  if (p.kind === "apiKey" && (!key || !/^[A-Za-z0-9._:-]{1,128}$/.test(key)))
    throw new ApiError(
      key ? 400 : 428,
      key ? "invalid_idempotency_key" : "idempotency_key_required",
    );
  const fingerprint = await sha256(
    canonical({
      method: c.req.method,
      path: c.req.path,
      input,
      ifMatch: c.req.header("If-Match") ?? null,
    }),
  );
  const replay = async () => {
    if (p.kind !== "apiKey") return null;
    const record = await q1(
      c,
      "SELECT * FROM api_idempotency WHERE owner_id=? AND key_id=? AND value=? AND expires_at>?",
      p.owner,
      p.keyId,
      key,
      Date.now(),
    ).first<Row>();
    if (!record) return null;
    if (record.fingerprint !== fingerprint) throw new ApiError(409, "idempotency_conflict");
    return result(c, JSON.parse(String(record.response)), {}, Number(record.status) as 200 | 201);
  };
  const previous = await replay();
  if (previous) return previous;
  const token = crypto.randomUUID();
  let plan: Plan;
  try {
    plan = await build(token);
  } catch (error) {
    const completed = await replay();
    if (completed) return completed;
    throw error;
  }
  const timestamp = Date.now();
  const guard = "EXISTS(SELECT 1 FROM api_mutation_context WHERE owner_id=? AND token=?)";
  const guardParams = [p.owner, token];
  const precondition = plan.precondition ?? { sql: "1", params: [] };
  const statements: Sql[] = [];
  if (p.kind === "apiKey")
    statements.push({
      sql: "DELETE FROM api_idempotency WHERE owner_id=? AND key_id=? AND value=? AND expires_at<=?",
      params: [p.owner, p.keyId, key, timestamp],
    });
  const contextIndex = statements.length;
  statements.push({
    sql: `INSERT INTO api_mutation_context(owner_id,request_id,actor_kind,key_id,operation,token) SELECT ?,?,?,?,?,? WHERE (${precondition.sql}) ${p.kind === "apiKey" ? "AND NOT EXISTS(SELECT 1 FROM api_idempotency WHERE owner_id=? AND key_id=? AND value=?)" : ""}`,
    params: [
      p.owner,
      requestId(c),
      p.kind,
      p.keyId,
      `${resource}.${c.req.method.toLowerCase()}`,
      token,
      ...precondition.params,
      ...(p.kind === "apiKey" ? [p.owner, p.keyId, key] : []),
    ],
  });
  for (const s of plan.statements)
    statements.push({
      sql: s.sql.replaceAll("$GUARD", guard),
      params: s.params.flatMap((v) => (v === "$GUARD_PARAMS" ? guardParams : [v])),
    });
  if (p.kind === "apiKey")
    statements.push({
      sql: `INSERT INTO api_idempotency(owner_id,key_id,value,fingerprint,response,status,expires_at) SELECT ?,?,?,?,?,?,? WHERE ${guard}`,
      params: [
        p.owner,
        p.keyId,
        key,
        fingerprint,
        JSON.stringify(plan.data),
        plan.status,
        timestamp + 7 * 86400000,
        ...guardParams,
      ],
    });
  statements.push({
    sql: "DELETE FROM api_mutation_context WHERE owner_id=? AND token=?",
    params: guardParams,
  });
  let batch: D1Result[];
  try {
    batch = await db(c).batch(
      statements.map((s) =>
        db(c)
          .prepare(s.sql)
          .bind(...s.params),
      ),
    );
  } catch (error) {
    if (/constraint|unique|foreign key|business_conflict/i.test(String(error)))
      throw new ApiError(409, "business_conflict");
    throw error;
  }
  if (!batch[contextIndex]?.meta.changes) {
    const retried = await replay();
    if (retried) return retried;
    throw new ApiError(
      plan.precondition ? 412 : 409,
      plan.precondition ? "stale_version" : "business_conflict",
    );
  }
  return result(c, plan.data, {}, plan.status);
}

const versionPrecondition = (
  resource: ApiResource,
  owner: string,
  id: string,
  version: number,
): Sql => ({
  sql: `EXISTS(SELECT 1 FROM ${resources[resource].table} WHERE user_id=? AND id=? AND version=?)`,
  params: [owner, id, version],
});

// ── Query Schemas (shared between handlers and OpenAPI) ──

const pageShape = {
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().max(8000).optional(),
  total: z.enum(["true", "false"]).default("false"),
};
const currencyQ = z.enum(["CNY", "USD", "HKD"]).optional();
const dateQ = z.iso.date().optional();
const textQ = z.string().max(200).optional();
const amountQ = z.coerce.number().int().optional();
const groupByQ = z.enum(["currency", "month", "category", "account", "tag"]).optional();
const dateRange = { startDate: dateQ, endDate: dateQ };
const amountRange = { minAmountCents: amountQ, maxAmountCents: amountQ };
const ledgerFilter = {
  currency: currencyQ,
  ...dateRange,
  account: textQ,
  tag: textQ,
  category: textQ,
  q: textQ,
};
const txExtraFilter = { type: z.enum(["income", "expense"]).optional(), ...amountRange };

const listQuerySchemas = {
  transactions: z.strictObject({ ...pageShape, ...ledgerFilter, ...txExtraFilter }),
  transfers: z.strictObject({ ...pageShape, ...ledgerFilter }),
  products: z.strictObject({ ...pageShape, currency: currencyQ, q: textQ }),
  units: z.strictObject({
    ...pageShape,
    currency: currencyQ,
    status: z.string().max(100).optional(),
    q: textQ,
    ...amountRange,
  }),
  "contribution-logs": z.strictObject({
    ...pageShape,
    ...dateRange,
    q: textQ,
    ...amountRange,
    includeDeleted: z.enum(["true", "false"]).default("false"),
  }),
  "expense-categories": z.strictObject({ ...pageShape, q: textQ }),
  "recurring-expenses": z.strictObject({
    ...pageShape,
    currency: currencyQ,
    account: textQ,
    status: z.string().max(100).optional(),
    ...dateRange,
    q: textQ,
    ...amountRange,
  }),
  "account-classifications": z.strictObject({
    ...pageShape,
    account: textQ,
    type: accountClassificationSchema.shape.type.optional(),
    status: accountStatusSchema.optional(),
    includeInNetWorth: z.enum(["true", "false"]).optional(),
  }),
  "balance-anchors": z.strictObject({
    ...pageShape,
    account: textQ,
    currency: currencyQ,
    ...dateRange,
  }),
  analyses: z.strictObject({ ...pageShape, currency: currencyQ, ...dateRange, q: textQ }),
} satisfies Record<Exclude<ApiResource, "financial-preferences">, z.ZodObject>;

const aggregateQuerySchemas = {
  transactions: z.strictObject({ ...ledgerFilter, ...txExtraFilter, groupBy: groupByQ }),
  transfers: z.strictObject({ ...ledgerFilter, groupBy: groupByQ }),
};
const cashFlowQuerySchema = z.strictObject(ledgerFilter);
const portfolioQuerySchema = z.strictObject({ currency: currencyQ, status: z.string().optional() });
const occurrencesQuerySchema = z.strictObject({
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  id: z.string().optional(),
  includeCategories: z.enum(["true", "false"]).default("false"),
});
const metadataQuerySchema = z.strictObject({ sources: z.string().min(1).optional() });
const auditQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().max(8000).optional(),
  keyId: z.string().max(100).optional(),
  resource: z.string().max(100).optional(),
  actorKind: z.enum(["human", "apiKey"]).optional(),
});
const yearQ = z.coerce.number().int().min(1900).max(2100);
const defaultCurrencyQ = apiCurrencySchema.default("CNY");
const yearlySummaryQuerySchema = z.strictObject({ year: yearQ, currency: defaultCurrencyQ });
const categorySummaryQuerySchema = z.strictObject({
  year: yearQ,
  month: z.coerce.number().int().min(1).max(12).optional(),
  type: z.enum(["income", "expense"]).optional(),
  currency: defaultCurrencyQ,
});
const liquiditySummaryQuerySchema = z.strictObject({ currency: defaultCurrencyQ });
const qualitySummaryQuerySchema = z.strictObject({ year: yearQ.optional() });
const contributionLogSummaryQuerySchema = z.strictObject({
  unitId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
});
const EXPORT_SCOPES = [
  "data:export",
  "transactions:read",
  "transfers:read",
  "products:read",
  "units:read",
] as const;
const recurringStateSchema = z.strictObject({ transition: z.enum(["pause", "resume", "end"]) });
const replacementSchema = z.strictObject({
  year: z.number().int().min(1900).max(2100).nullable(),
  transactions: z.array(z.unknown()).max(MAX_IMPORT_ROWS).optional(),
  transfers: z.array(z.unknown()).max(MAX_IMPORT_ROWS).optional(),
  allowEmpty: z.boolean().default(false),
  expectedDataRevision: z.number().int().nonnegative(),
  digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

// ── Generic CRUD, Cursor, Filtering & Collection Upsert ──

const encodeCursor = (value: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(value)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const decodeCursor = (value: string) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(
    Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (ch) =>
      ch.charCodeAt(0),
    ),
  );

function parseCursor(raw: string, binding: string, mismatchCode = "invalid_cursor") {
  let data: { binding: string; revision: number; id: string };
  try {
    data = z
      .strictObject({
        binding: z.string(),
        revision: z.number().int().nonnegative(),
        id: z.string().min(1).max(200),
      })
      .parse(JSON.parse(decodeCursor(raw)));
  } catch {
    throw new ApiError(400, "invalid_cursor");
  }
  if (data.binding !== binding) throw new ApiError(400, mismatchCode);
  return data;
}

function filters(
  c: C,
  resource: Exclude<ApiResource, "financial-preferences">,
  schema: z.ZodObject = listQuerySchemas[resource],
) {
  const q = parseOr400(schema, c.req.query()) as Record<string, unknown>;
  if (q.startDate && q.endDate && String(q.startDate) > String(q.endDate))
    throw new ApiError(400, "invalid_date_interval");
  if (
    q.minAmountCents !== undefined &&
    q.maxAmountCents !== undefined &&
    Number(q.minAmountCents) > Number(q.maxAmountCents)
  )
    throw new ApiError(400, "invalid_amount_interval");
  const conditions = ["r.user_id=?"];
  const params: unknown[] = [principal(c).owner];
  const dateCol =
    resource === "contribution-logs"
      ? "operation_date"
      : resource === "recurring-expenses"
        ? "start_date"
        : "date";
  const accountCol =
    resource === "account-classifications" || resource === "balance-anchors"
      ? "account_name"
      : "account";
  const columns = new Set(
    Object.keys(resources[resource].schema.shape).map((k) =>
      k.replace(/[A-Z]/g, (s) => `_${s.toLowerCase()}`),
    ),
  );
  if (resource === "contribution-logs" && q.includeDeleted !== "true")
    conditions.push("r.deleted_at IS NULL");
  for (const [key, col, op, val] of [
    ["currency", "currency", "=", q.currency],
    ["account", accountCol, "=", q.account],
    ["type", "type", "=", q.type],
    ["category", "primary_category", "=", q.category],
    ["status", "status", "=", q.status],
    ["startDate", dateCol, ">=", q.startDate],
    ["endDate", dateCol, "<=", q.endDate],
    ["minAmountCents", "amount_cents", ">=", q.minAmountCents],
    ["maxAmountCents", "amount_cents", "<=", q.maxAmountCents],
  ] as const) {
    if (val === undefined) continue;
    if (resource === "analyses" && key === "currency")
      conditions.push("EXISTS(SELECT 1 FROM json_each(r.currencies) WHERE value=?)");
    else if (resource === "analyses" && (key === "startDate" || key === "endDate"))
      conditions.push(key === "startDate" ? "r.period_end>=?" : "r.period_start<=?");
    else conditions.push(`r.${col} ${op} ?`);
    params.push(val);
  }
  if (q.includeInNetWorth !== undefined) {
    conditions.push("r.include_in_net_worth = ?");
    params.push(q.includeInNetWorth === "true" ? 1 : 0);
  }
  if (q.tag !== undefined) {
    conditions.push("EXISTS(SELECT 1 FROM json_each(r.tags) WHERE value=?)");
    params.push(q.tag);
  }
  if (q.q !== undefined) {
    const col = columns.has("name") ? "name" : columns.has("title") ? "title" : "note";
    conditions.push(`instr(lower(coalesce(r.${col},'')),lower(?))>0`);
    params.push(q.q);
  }
  return { query: q, where: conditions.join(" AND "), params };
}

async function list(
  c: C,
  resource: Exclude<ApiResource, "financial-preferences">,
): Promise<Response> {
  requireScopes(c, [`${resource}:read`]);
  const { query, where, params } = filters(c, resource);
  const limit = Number(query.limit ?? 100);
  const p = principal(c);
  const { cursor: rawCursor, ...normalized } = query;
  const binding = canonical({
    owner: p.owner,
    key: p.keyId,
    resource,
    filters: normalized,
    order: "id:desc",
  });
  const cursor = typeof rawCursor === "string" ? parseCursor(rawCursor, binding) : undefined;
  const table = resources[resource].table;
  const statements: Sql[] = [
    {
      sql: `SELECT r.* FROM ${table} r WHERE ${where}${cursor ? " AND r.id<?" : ""} ORDER BY r.id DESC LIMIT ?`,
      params: [...params, ...(cursor ? [cursor.id] : []), limit + 1],
    },
    ...(query.total === "true"
      ? [{ sql: `SELECT count(*) total FROM ${table} r WHERE ${where}`, params }]
      : []),
  ];
  const read = await checkedRead(db(c), p.owner, statements, resource === "analyses");
  if (cursor && cursor.revision !== read.revision) throw new ApiError(409, "dataset_changed");
  const all = read.results[0] ?? [];
  const rows = all.slice(0, limit);
  const hasMore = all.length > limit;
  return result(c, rows.map(wire), {
    returned: rows.length,
    hasMore,
    nextCursor: hasMore
      ? encodeCursor(JSON.stringify({ binding, revision: read.revision, id: rows.at(-1)?.id }))
      : null,
    dataRevision: read.revision,
    asOf: nowIso(),
    filters: normalized,
    ...(query.total === "true" ? { total: read.results[1]?.[0]?.total } : {}),
  });
}

async function detail(c: C, resource: ApiResource): Promise<Response> {
  requireScopes(c, [`${resource}:read`]);
  const p = principal(c);
  const read = await checkedRead(
    db(c),
    p.owner,
    [
      {
        sql: `SELECT * FROM ${resources[resource].table} WHERE user_id=? AND id=? ${resource === "contribution-logs" ? "AND deleted_at IS NULL" : ""}`,
        params: [p.owner, c.req.param("id")],
      },
    ],
    resource === "analyses",
  );
  const row = read.results[0]?.[0];
  if (!row) throw new ApiError(404, "not_found");
  c.header("ETag", `"${row.version}"`);
  return result(c, wire(row), { dataRevision: read.revision });
}

async function save(
  c: C,
  resource: ApiResource,
  update = false,
  provided?: unknown,
): Promise<Response> {
  requireScopes(c, [`${resource}:write`]);
  const input = validated(resource, provided ?? (await json(c)), update);
  if (
    resource === "units" &&
    update &&
    principal(c).kind === "apiKey" &&
    ["amountCents", "productId", "status", "currency"].some((f) => Object.hasOwn(input, f))
  )
    throw new ApiError(409, "unit_commit_required");
  if (resource === "analyses" && Array.isArray(input.evidence))
    for (const ev of input.evidence as { resource: ApiResource }[])
      requireScopes(c, [`${ev.resource}:read`]);
  const version = update ? ifMatch(c) : 0;
  const creationFingerprint = await sha256(canonical(input));
  const execute = () =>
    mutate(c, resource, input, async () => {
      const p = principal(c);
      const timestamp = Date.now();
      const id = update
        ? (c.req.param("id") as string)
        : resource === "financial-preferences"
          ? p.owner
          : crypto.randomUUID();
      if (resource === "analyses" && !update && typeof input.externalId === "string") {
        const prior = await q1(
          c,
          "SELECT * FROM analysis_creation_receipts WHERE owner_id=? AND external_id=?",
          p.owner,
          input.externalId,
        ).first<Row>();
        if (prior) {
          if (prior.fingerprint !== creationFingerprint)
            throw new ApiError(409, "external_id_conflict");
          return { statements: [], data: JSON.parse(String(prior.response)) as Row, status: 201 };
        }
      }
      const existing = update ? await owned(db(c), resource, p.owner, id) : undefined;
      await references(db(c), resource, p.owner, input, existing);
      const data = prepareFinancialData(resource, input, timestamp, !update, p);
      const statements = [
        rowStatement(resources[resource].table, id, p.owner, data, "$GUARD", guardArgs, update),
      ];
      if (resource === "units" && !update && input.productId && input.status === "已成立") {
        const product = await owned(db(c), "products", p.owner, String(input.productId));
        const sec = Math.floor(timestamp / 1000);
        statements.push(
          rowStatement(
            "contribution_logs",
            crypto.randomUUID(),
            p.owner,
            {
              unitId: id,
              productId: input.productId,
              productName: product.name,
              operationType: "invest",
              amountCents: input.amountCents,
              operationDate:
                input.startDate ??
                new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" }),
              source: "auto",
              note: "Auto: initial investment on unit creation",
              createdAt: sec,
              updatedAt: sec,
            },
            "$GUARD",
            guardArgs,
          ),
        );
      }
      if (resource === "analyses" && !update && typeof input.externalId === "string")
        statements.push({
          sql: "INSERT INTO analysis_creation_receipts(owner_id,external_id,fingerprint,response,created_at) SELECT ?,?,?,?,? WHERE $GUARD",
          params: [
            p.owner,
            input.externalId,
            creationFingerprint,
            JSON.stringify({ id, version: 1, affected: 1 }),
            timestamp,
            ...guardArgs,
          ],
        });
      return {
        statements,
        ...(update ? { precondition: versionPrecondition(resource, p.owner, id, version) } : {}),
        data: { id, version: version + 1, affected: 1 },
        status: update ? 200 : 201,
      };
    });
  try {
    return await execute();
  } catch (error) {
    if (
      resource === "analyses" &&
      !update &&
      typeof input.externalId === "string" &&
      error instanceof ApiError &&
      error.code === "business_conflict"
    ) {
      const receipt = await q1(
        c,
        "SELECT fingerprint FROM analysis_creation_receipts WHERE owner_id=? AND external_id=?",
        principal(c).owner,
        input.externalId,
      ).first<Row>();
      if (receipt?.fingerprint === creationFingerprint) return execute();
    }
    throw error;
  }
}

async function remove(c: C, resource: ApiResource): Promise<Response> {
  requireScopes(c, [`${resource}:delete`]);
  const version = ifMatch(c);
  return mutate(c, resource, null, async () => {
    const p = principal(c);
    const id = c.req.param("id") as string;
    await owned(db(c), resource, p.owner, id);
    const refs =
      resource === "products"
        ? ([
            ["capital_units", "product_id"],
            ["contribution_logs", "product_id"],
          ] as const)
        : ([] as const);
    const hasRef = (table: string, col: string) =>
      q1(c, `SELECT 1 FROM ${table} WHERE user_id=? AND ${col}=? LIMIT 1`, p.owner, id).first();
    for (const [table, col] of refs)
      if (await hasRef(table, col)) throw new ApiError(409, "resource_referenced");
    const precondition = versionPrecondition(resource, p.owner, id, version);
    for (const [table, col] of refs) {
      precondition.sql += ` AND NOT EXISTS(SELECT 1 FROM ${table} WHERE user_id=? AND ${col}=?)`;
      precondition.params.push(p.owner, id);
    }
    for (const [res, table, col, scope] of [
      ["units", "contribution_logs", "unit_id", "contribution-logs:delete"],
      ["expense-categories", "recurring_expenses", "category_id", "recurring-expenses:write"],
    ] as const) {
      if (resource !== res) continue;
      if (await hasRef(table, col)) requireScopes(c, [scope]);
      if (!p.scopes.includes(scope)) {
        precondition.sql += ` AND NOT EXISTS(SELECT 1 FROM ${table} WHERE user_id=? AND ${col}=?)`;
        precondition.params.push(p.owner, id);
      }
    }
    const sec = Math.floor(Date.now() / 1000);
    const statements: Sql[] =
      resource === "contribution-logs"
        ? [
            {
              sql: "UPDATE contribution_logs SET deleted_at=?,updated_at=? WHERE id=? AND user_id=? AND $GUARD",
              params: [sec, sec, id, p.owner, ...guardArgs],
            },
          ]
        : [
            {
              sql: `DELETE FROM ${resources[resource].table} WHERE id=? AND user_id=? AND $GUARD`,
              params: [id, p.owner, ...guardArgs],
            },
          ];
    return {
      statements,
      precondition,
      data: { id, version: version + 1, affected: 1 },
      status: 200,
    };
  });
}

async function aggregate(c: C, resource: "transactions" | "transfers"): Promise<Response> {
  requireScopes(c, [`${resource}:read`]);
  const f = filters(c, resource, aggregateQuerySchemas[resource]);
  const grouping = String(f.query.groupBy ?? "currency") as
    | "currency"
    | "month"
    | "category"
    | "account"
    | "tag";
  const groupExpr = {
    currency: "r.currency",
    month: "substr(r.date,1,7)",
    category: "r.primary_category",
    account: "r.account",
    tag: "j.value",
  }[grouping];
  const sum =
    resource === "transactions"
      ? "sum(r.amount_cents) amount_cents"
      : "sum(r.inflow_amount_cents) inflow_amount_cents,sum(r.outflow_amount_cents) outflow_amount_cents";
  const read = await checkedRead(db(c), principal(c).owner, [
    {
      sql: `SELECT r.currency,${groupExpr} group_value,count(*) count,${sum} FROM ${resources[resource].table} r ${grouping === "tag" ? "JOIN json_each(r.tags) j" : ""} WHERE ${f.where} GROUP BY r.currency,${groupExpr} ORDER BY r.currency,${groupExpr} LIMIT 501`,
      params: f.params,
    },
  ]);
  const rows = read.results[0] ?? [];
  if (rows.length > 500) throw new ApiError(400, "aggregate_too_many_groups");
  assertSafe(rows);
  return result(c, rows.map(wire), {
    dataRevision: read.revision,
    returned: rows.length,
    asOf: nowIso(),
    filters: f.query,
    groupBy: grouping,
    overlapping: grouping === "tag",
  });
}

type CollectionResource = "account-classifications" | "balance-anchors";
const naturalKey = (resource: CollectionResource, item: Row) =>
  resource === "account-classifications"
    ? String(item.accountName)
    : canonical([item.accountName, item.currency, item.date]);

async function upsertCollection(
  c: C,
  resource: CollectionResource,
  items: Row[],
  replaceMode: { version: number } | null,
): Promise<Response> {
  if (new Set(items.map((item) => naturalKey(resource, item))).size !== items.length)
    throw new ApiError(400, "duplicate_collection_key");
  return mutate(c, resource, items, async () => {
    const p = principal(c);
    const now = Date.now();
    const current = (
      await q1(c, `SELECT * FROM ${resources[resource].table} WHERE user_id=?`, p.owner).all<Row>()
    ).results;
    const byKey = new Map(current.map((row) => [naturalKey(resource, wire(row)), row]));
    const statements: Sql[] = [];
    const ids: string[] = [];
    let created = 0;
    let updated = 0;
    for (const item of items) {
      const key = naturalKey(resource, item);
      const existing = byKey.get(key);
      const id = existing
        ? String(existing.id)
        : replaceMode
          ? await sha256(`${resource}:${p.owner}:${key}`)
          : crypto.randomUUID();
      ids.push(id);
      if (existing) updated += 1;
      else created += 1;
      statements.push(
        rowStatement(
          resources[resource].table,
          id,
          p.owner,
          prepareFinancialData(resource, item, now, !existing, p),
          "$GUARD",
          guardArgs,
          !!existing,
        ),
      );
    }
    if (replaceMode) {
      const removed = current.filter((row) => !ids.includes(String(row.id)));
      for (const row of removed)
        statements.push({
          sql: `DELETE FROM ${resources[resource].table} WHERE id=? AND user_id=? AND $GUARD`,
          params: [row.id, p.owner, ...guardArgs],
        });
      return {
        statements,
        precondition: {
          sql: "coalesce((SELECT revision FROM owner_revisions WHERE owner_id=?),0)=?",
          params: [p.owner, replaceMode.version],
        },
        data: {
          id: resource,
          version: replaceMode.version + items.length + removed.length,
          affected: items.length + removed.length,
        },
        status: 200,
      };
    }
    return { statements, data: { ids, created, updated, affected: items.length }, status: 201 };
  });
}

// ── Route Registration Helpers & OpenAPI ──

function registerResources(app: Hono<AppEnv>, human = false) {
  const api = human ? app : documented(app);
  for (const resource of API_RESOURCES) {
    if (resource === "financial-preferences") continue;
    if (
      human &&
      !(["analyses", "account-classifications", "balance-anchors"] as string[]).includes(resource)
    )
      continue;
    api.get(`/${resource}`, (c) => list(c, resource));
    api.post(`/${resource}`, (c) => save(c, resource));
    api.get(`/${resource}/:id`, (c) => detail(c, resource));
    api.patch(`/${resource}/:id`, (c) => save(c, resource, true));
    api.delete(`/${resource}/:id`, (c) => remove(c, resource));
    app.all(`/${resource}`, (c) => {
      c.header("Allow", "GET, POST");
      throw new ApiError(405, "method_not_allowed");
    });
    app.all(`/${resource}/:id`, (c) => {
      c.header("Allow", "GET, PATCH, DELETE");
      throw new ApiError(405, "method_not_allowed");
    });
  }
  api.get("/financial-preferences", async (c) => {
    requireScopes(c, ["financial-preferences:read"]);
    const p = principal(c);
    const read = await checkedRead(db(c), p.owner, [
      { sql: "SELECT * FROM financial_preferences WHERE user_id=?", params: [p.owner] },
    ]);
    const row = read.results[0]?.[0];
    c.header("ETag", `"${row?.version ?? 0}"`);
    return result(
      c,
      row
        ? wire(row)
        : {
            ...financialPreferencesSchema.parse({}),
            id: p.owner,
            version: 0,
            createdAt: nowIso(),
            updatedAt: nowIso(),
          },
      { dataRevision: read.revision },
    );
  });
  const savePreferences = async (c: C) => {
    requireScopes(c, ["financial-preferences:write"]);
    const input = validated("financial-preferences", await json(c), c.req.method === "PATCH");
    const version = ifMatch(c);
    return mutate(c, "financial-preferences", input, async () => {
      const p = principal(c);
      const exists = await q1(
        c,
        "SELECT * FROM financial_preferences WHERE user_id=?",
        p.owner,
      ).first<Row>();
      const data = Object.fromEntries(
        Object.entries({
          ...financialPreferencesSchema.parse({}),
          ...(exists ? wire(exists) : {}),
          ...input,
        }).filter(([key]) => key in financialPreferencesSchema.shape),
      );
      if (!financialPreferencesSchema.safeParse(data).success)
        throw new ApiError(400, "invalid_preferences");
      return {
        statements: [
          rowStatement(
            "financial_preferences",
            p.owner,
            p.owner,
            prepareFinancialData("financial-preferences", data, Date.now(), !exists, p),
            "$GUARD",
            guardArgs,
            !!exists,
          ),
        ],
        precondition: exists
          ? versionPrecondition("financial-preferences", p.owner, p.owner, version)
          : {
              sql: "?=0 AND NOT EXISTS(SELECT 1 FROM financial_preferences WHERE user_id=?)",
              params: [version, p.owner],
            },
        data: { id: p.owner, version: version + 1, affected: 1 },
        status: 200,
      };
    });
  };
  api.put("/financial-preferences", savePreferences);
  api.patch("/financial-preferences", savePreferences);
  api.delete("/financial-preferences", async (c) => {
    requireScopes(c, ["financial-preferences:delete"]);
    const version = ifMatch(c);
    return mutate(c, "financial-preferences", null, async () => {
      const p = principal(c);
      await owned(db(c), "financial-preferences", p.owner, p.owner);
      return {
        statements: [
          rowStatement(
            "financial_preferences",
            p.owner,
            p.owner,
            { ...financialPreferencesSchema.parse({}), updatedAt: Date.now() },
            "$GUARD",
            guardArgs,
            true,
          ),
        ],
        precondition: versionPrecondition("financial-preferences", p.owner, p.owner, version),
        data: { id: p.owner, version: version + 1, affected: 1 },
        status: 200,
      };
    });
  });
}

async function balancesHandler(c: C) {
  requireScopes(c, BALANCE_READ_SCOPES);
  const { items, revision } = await queryAccountBalances(db(c), principal(c).owner, c.req.query());
  return result(c, items, { dataRevision: revision, asOf: nowIso() });
}

async function balanceSheetHandler(c: C) {
  requireScopes(c, BALANCE_READ_SCOPES);
  const { summaries, revision, queryAsOf } = await queryBalanceSheet(
    db(c),
    principal(c).owner,
    c.req.query(),
  );
  return result(c, summaries, { dataRevision: revision, asOf: nowIso(), queryAsOf });
}

async function reconcileHandler(c: C) {
  requireScopes(c, [
    "balance-anchors:write",
    "balance-anchors:read",
    "transactions:read",
    "transfers:read",
  ]);
  const parsed = reconcileAccountSchema.safeParse(await json(c));
  if (!parsed.success)
    throw new ApiError(
      400,
      "invalid_input",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  if (parsed.data.mode === "adjust_and_anchor") requireScopes(c, ["transactions:write"]);
  return mutate(c, "accounts-reconcile", parsed.data, () =>
    planReconcileAccount(db(c), principal(c), parsed.data, guardArgs),
  );
}

export function createHumanApi() {
  const app = new Hono<AppEnv>();
  setup(app);
  app.use("*", async (c, next) => {
    if (c.req.header("Authorization")) throw new ApiError(401, "human_authentication_required");
    await next();
  });
  app.get("/api-keys", async (c) => {
    const rows = await q1(
      c,
      "SELECT * FROM api_keys WHERE owner_id=? ORDER BY created_at DESC,id DESC",
      principal(c).owner,
    ).all<Row>();
    return result(c, rows.results.map(keyInfo), { returned: rows.results.length });
  });
  app.post("/api-keys", async (c) => {
    const data = parseOr400(apiKeyCreateSchema, await json(c), "invalid_key_input");
    const token = `nhk_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "")}`;
    const now = Date.now();
    const id = crypto.randomUUID();
    const row = {
      id,
      owner_id: principal(c).owner,
      label: data.label,
      prefix: token.slice(0, 12),
      token_hash: await sha256(token),
      scopes: JSON.stringify(data.scopes),
      created_at: now,
      expires_at: now + data.expiresInDays * 86400000,
      paused_at: null,
      revoked_at: null,
      last_used_at: null,
    };
    const cols = Object.keys(row);
    await db(c).batch([
      q1(
        c,
        `INSERT INTO api_keys(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`,
        ...Object.values(row),
      ),
      auditKey(c, id, "api-keys.create"),
    ]);
    return result(c, { ...keyInfo(row), token }, {}, 201);
  });
  for (const action of ["pause", "resume"] as const)
    app.post(`/api-keys/:id/${action}`, async (c) => {
      const id = c.req.param("id");
      const owner = principal(c).owner;
      const existing = await q1(
        c,
        "SELECT id,paused_at,revoked_at FROM api_keys WHERE owner_id=? AND id=?",
        owner,
        id,
      ).first<Row>();
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.revoked_at != null) throw new ApiError(409, "key_revoked");
      const ts = action === "pause" ? Number(existing.paused_at ?? Date.now()) : null;
      await db(c).batch([
        q1(c, "UPDATE api_keys SET paused_at=? WHERE owner_id=? AND id=?", ts, owner, id),
        auditKey(c, id, `api-keys.${action}`),
      ]);
      return result(c, {
        id,
        paused: ts !== null,
        pausedAt: ts === null ? null : new Date(ts).toISOString(),
      });
    });
  app.delete("/api-keys/:id", async (c) => {
    const id = c.req.param("id");
    if (
      !(await q1(
        c,
        "SELECT id FROM api_keys WHERE owner_id=? AND id=?",
        principal(c).owner,
        id,
      ).first())
    )
      throw new ApiError(404, "not_found");
    await db(c).batch([
      q1(
        c,
        "UPDATE api_keys SET revoked_at=coalesce(revoked_at,?) WHERE owner_id=? AND id=?",
        Date.now(),
        principal(c).owner,
        id,
      ),
      auditKey(c, id, "api-keys.revoke"),
    ]);
    return result(c, { id, revoked: true });
  });
  app.get("/audit-events", auditEventsHandler);
  for (const resource of ["account-classifications", "balance-anchors"] as const)
    app.put(`/${resource}`, async (c) => {
      const schema =
        resource === "account-classifications" ? accountClassificationSchema : balanceAnchorSchema;
      const data = parseOr400(
        z.strictObject({ items: z.array(schema).max(500) }),
        await json(c),
        "invalid_collection",
      );
      return upsertCollection(c, resource, data.items as Row[], { version: ifMatch(c) });
    });
  app.get("/accounts/balances", balancesHandler);
  app.get("/summaries/balance-sheet", balanceSheetHandler);
  app.post("/accounts/reconcile", reconcileHandler);
  registerResources(app, true);
  return app;
}

const instructions = {
  version: "1",
  authentication:
    "Use one HTTPS Authorization: Bearer nhk_... header. Never send keys in URLs. Access sessions do not authenticate this API.",
  reads:
    "Read scopes are independent. Follow nextCursor until hasMore=false. All pages bind the authenticated key, filters and dataRevision. Restart on 409 dataset_changed. No historical snapshot is promised.",
  money:
    "All money is signed safe integer cents. Currency totals never mix. No FX conversion. Transfer rows are separate from income and expense. Missing anchors or investment history are unknown, not zero.",
  writes:
    'Send Idempotency-Key on every mutation. Read resource version and send If-Match: "version" on updates/deletes/operations. Retry uncertain requests with identical input/key within seven days. Resolve 412 by rereading, never silently overwrite. Write grants do not disclose records. Source/provenance/owner are server assigned.',
  audit:
    "Audit pagination uses an owner append-count auditRevision, separate from financial dataRevision. Any financial, report or key audit addition invalidates a cursor; restart on dataset_changed. Cursors bind the authenticated key and page limit.",
  reports:
    "Reports are private externally authored Markdown. author/model labels are unverified claims, not inference. dataRevision/evidence identify the source dataset; reread current revision to label staleness.",
  replacement:
    "Preview exact resources/year/rows and explicit allowEmpty. Commit the same payload and returned digest at expectedDataRevision. Requires data:replace and read/write/delete for every affected ledger.",
  limits: {
    pageSize: 500,
    batchRows: 100,
    replacementRows: MAX_IMPORT_ROWS,
    aggregateGroups: 500,
    occurrenceDays: 366,
    metadataValuesPerFacet: 500,
    rateLimits: RATE_LIMITS,
  },
};

function operationFor(method: string, path: string): Operation {
  const parts = path.split("/").filter(Boolean);
  const resource = parts[0] as ApiResource;
  const specials: Record<string, Operation> = {
    "/openapi.json": { scopes: [], public: true },
    "/instructions": { scopes: [], public: true },
    "/me": { scopes: [] },
    "/capabilities": { scopes: [] },
    "/summaries/cash-flow": {
      scopes: ["transactions:read", "transfers:read"],
      query: cashFlowQuerySchema,
    },
    "/summaries/yearly": { scopes: ["transactions:read"], query: yearlySummaryQuerySchema },
    "/summaries/categories": { scopes: ["transactions:read"], query: categorySummaryQuerySchema },
    "/summaries/accounts": { scopes: ["transactions:read"], query: yearlySummaryQuerySchema },
    "/summaries/flow": { scopes: ["transactions:read"], query: yearlySummaryQuerySchema },
    "/summaries/financial-health": {
      scopes: ["transactions:read", "financial-preferences:read"],
      query: yearlySummaryQuerySchema,
    },
    "/summaries/liquidity": { scopes: PORTFOLIO_SCOPES, query: liquiditySummaryQuerySchema },
    "/summaries/quality": { scopes: BALANCE_READ_SCOPES, query: qualitySummaryQuerySchema },
    "/summaries/contribution-logs": {
      scopes: ["contribution-logs:read"],
      query: contributionLogSummaryQuerySchema,
    },
    "/summaries/portfolio": { scopes: PORTFOLIO_SCOPES, query: portfolioQuerySchema },
    "/data/export": {
      scopes: EXPORT_SCOPES,
      conditional:
        "Structured owner snapshot of transactions, transfers, products, and units. Never returns API key digests, secrets, or site settings.",
    },
    "/products/:id/portfolio": { scopes: PORTFOLIO_SCOPES, query: portfolioQuerySchema },
    "/accounts/balances": { scopes: BALANCE_READ_SCOPES, query: balancesQuerySchema },
    "/summaries/balance-sheet": {
      scopes: BALANCE_READ_SCOPES,
      query: balanceSheetQuerySchema,
      conditional:
        "Per-currency balance sheet (no implicit FX). Negative balances are counted as liabilities (non-negative magnitude) and netWorthCents = totalAssetsCents - totalLiabilitiesCents. Archived accounts and includeInNetWorth=false accounts are excluded from netWorthCents; isUnitMirrored is orthogonal and summarized separately.",
    },
    "/accounts/reconcile": {
      scopes: [
        "balance-anchors:write",
        "balance-anchors:read",
        "transactions:read",
        "transfers:read",
      ],
      body: reconcileAccountSchema,
      conditional:
        "mode=adjust_and_anchor also requires transactions:write. Recomputes balance asOf date, optionally inserts an atomic adjustment transaction (余额调整 / 投资收入|系统支出 / 对账收入|对账支出), and upserts the balance anchor for that date.",
    },
    "/recurring-expenses/occurrences": {
      scopes: ["recurring-expenses:read"],
      query: occurrencesQuerySchema,
      conditional: "includeCategories=true also requires expense-categories:read",
    },
    "/metadata": {
      scopes: [],
      query: metadataQuerySchema,
      conditional:
        "Allowed sources: transactions, transfers, account-classifications, balance-anchors (comma-separated, unique). When omitted, defaults to all allowed sources the key has :read scope for. Every selected source requires its :read scope; maximum 500 distinct values per independent facet; categoryPaths are [primary,secondary,tertiary] arrays; no truncation.",
    },
    "/audit-events": { scopes: ["audit:read"], query: auditQuerySchema },
    "/units/:id/preflight": { scopes: PORTFOLIO_SCOPES },
    "/units/:id/commit": {
      scopes: ["units:commit"],
      body: commitUnitSchema.strict(),
      precondition: true,
    },
    "/contribution-logs/:id/restore": { scopes: ["contribution-logs:write"], precondition: true },
    "/recurring-expenses/:id/state": {
      scopes: ["recurring-expenses:write"],
      body: recurringStateSchema,
      precondition: true,
    },
    "/ledger-replacements/preview": {
      scopes: ["data:replace"],
      body: replacementSchema,
      conditional:
        "Each selected ledger requires its read, write and delete scopes; preview writes nothing.",
    },
    "/ledger-replacements": {
      scopes: ["data:replace"],
      body: replacementSchema,
      conditional:
        "Each selected ledger requires its read, write and delete scopes; digest and expectedDataRevision must match preview.",
    },
  };
  if (specials[path]) return specials[path];
  if (parts[1] === "aggregate" && (resource === "transactions" || resource === "transfers"))
    return { scopes: [`${resource}:read`], query: aggregateQuerySchemas[resource] };
  if (parts[1] === "batch")
    return {
      scopes: [`${resource}:write`],
      body: z.strictObject({
        items: z
          .array(resources[resource].schema)
          .min(1)
          .max(
            resource === "balance-anchors" || resource === "account-classifications" ? 200 : 100,
          ),
      }),
    };
  const schema = resources[resource]?.schema;
  if (!schema) throw new Error(`Undocumented API route ${method} ${path}`);
  const action = method === "GET" ? "read" : method === "DELETE" ? "delete" : "write";
  const op: Operation = { scopes: [`${resource}:${action}`] };
  if (method === "GET" && parts.length === 1 && resource !== "financial-preferences")
    op.query = listQuerySchemas[resource];
  if (method === "PATCH" || method === "PUT" || method === "POST")
    op.body = method === "PATCH" ? patchSchema(schema) : schema;
  if (method === "PATCH" || method === "PUT" || method === "DELETE") op.precondition = true;
  const notes: Record<string, string> = {
    "analyses:write":
      "Every evidence family requires its read scope, and all referenced IDs must belong to the same owner. externalId is immutable after creation, including null.",
    "units:PATCH":
      "amountCents, productId, status and currency are always rejected; use the versioned unit commit operation.",
    "units:DELETE": "Deleting a unit with logs also requires contribution-logs:delete.",
    "expense-categories:DELETE":
      "Detaching referenced rules also requires recurring-expenses:write.",
  };
  const conditional = notes[`${resource}:${method}`] ?? notes[`${resource}:${action}`];
  if (conditional) op.conditional = conditional;
  return op;
}

function enforceMethod(app: Hono<AppEnv>, c: C) {
  const matches = [...(operationRegistry.get(app)?.values() ?? [])].filter((e) =>
    new RegExp(`^/api/v1${e.path.replace(/:[^/]+/g, "[^/]+")}$`).test(c.req.path),
  );
  if (!matches.length) return;
  const spec = (path: string) => path.split("/").filter((p) => p && !p.startsWith(":")).length;
  const best = Math.max(...matches.map((e) => spec(e.path)));
  const allowed = matches.filter((e) => spec(e.path) === best).map((e) => e.method.toUpperCase());
  if (!allowed.includes(c.req.method)) {
    c.header("Allow", allowed.join(", "));
    throw new ApiError(405, "method_not_allowed");
  }
}

function documented(app: Hono<AppEnv>) {
  const reg = (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    handler: Handler<AppEnv>,
  ) => {
    const operation = operationFor(method.toUpperCase(), path);
    const registry = operationRegistry.get(app) ?? new Map();
    operationRegistry.set(app, registry);
    registry.set(`${method} ${path}`, { path, method, operation });
    app[method](path, (c, next) => {
      requireScopes(c, operation.scopes);
      return handler(c, next);
    });
  };
  return {
    get: (p: string, h: Handler<AppEnv>) => reg("get", p, h),
    post: (p: string, h: Handler<AppEnv>) => reg("post", p, h),
    put: (p: string, h: Handler<AppEnv>) => reg("put", p, h),
    patch: (p: string, h: Handler<AppEnv>) => reg("patch", p, h),
    delete: (p: string, h: Handler<AppEnv>) => reg("delete", p, h),
  };
}

function openapi(app: Hono<AppEnv>) {
  const paths: Row = {};
  const toSchema = (s: z.ZodType) => z.toJSONSchema(s, { unrepresentable: "any", io: "input" });
  const envelopeSchema = {
    type: "object",
    required: ["data", "meta"],
    properties: {
      data: {},
      meta: {
        type: "object",
        properties: {
          requestId: { type: "string" },
          dataRevision: { type: "integer", minimum: 0 },
        },
      },
    },
  };
  const errResponses = Object.fromEntries(
    [400, 401, 403, 404, 409, 412, 413, 415, 428, 429, 500].map((code) => [
      String(code),
      {
        description:
          code === 429
            ? "Durable per-key or owner fixed-window budget exceeded; retry after 60 seconds"
            : "Request rejected; see stable problem code",
        ...(code === 429
          ? { headers: { "Retry-After": { schema: { type: "integer", const: 60 } } } }
          : {}),
        content: {
          "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } },
        },
      },
    ]),
  );
  for (const { path, method, operation: op } of operationRegistry.get(app)?.values() ?? []) {
    const parameters: Row[] = path
      .split("/")
      .filter((p) => p.startsWith(":"))
      .map((p) => ({
        name: p.slice(1),
        in: "path",
        required: true,
        schema: { type: "string", minLength: 1 },
      }));
    if (op.query) {
      const schema = toSchema(op.query);
      for (const [name, value] of Object.entries(schema.properties ?? {}))
        parameters.push({
          name,
          in: "query",
          required: schema.required?.includes(name) ?? false,
          schema: value,
        });
    }
    const write = method !== "get" && path !== "/ledger-replacements/preview";
    if (write)
      parameters.push({
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", pattern: "^[A-Za-z0-9._:-]{1,128}$" },
        description: "Identical requests replay for seven days; changed input conflicts.",
      });
    if (op.precondition)
      parameters.push({
        name: "If-Match",
        in: "header",
        required: true,
        schema: { type: "string", pattern: '^"(0|[1-9][0-9]*)"$' },
        description: "Current quoted integer resource version.",
      });
    const success =
      method === "post" &&
      !/(\/commit|\/state$|\/restore$|\/reconcile$|ledger-replacements)/.test(path)
        ? "201"
        : "200";
    const key = `/api/v1${path.replace(/:([^/]+)/g, "{$1}")}`;
    paths[key] = {
      ...((paths[key] as Row) ?? {}),
      [method]: {
        operationId: `${method}-${path.replaceAll(/[^A-Za-z0-9]+/g, "-")}`,
        "x-required-scopes": op.scopes,
        ...(op.conditional ? { description: op.conditional } : {}),
        ...(op.public ? { security: [] } : {}),
        parameters,
        ...(op.body
          ? {
              requestBody: {
                required: true,
                content: { "application/json": { schema: toSchema(op.body) } },
              },
            }
          : {}),
        responses: {
          [success]: {
            description: write
              ? "Minimal mutation receipt; no read grant implied"
              : "Authorized revision-checked result",
            content: { "application/json": { schema: envelopeSchema } },
          },
          ...errResponses,
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Noheir API", version: "1" },
    servers: [{ url: "/" }],
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      schemas: {
        Problem: {
          type: "object",
          required: ["type", "title", "status", "code", "requestId"],
          properties: {
            type: { type: "string" },
            title: { type: "string" },
            status: { type: "integer" },
            code: { type: "string" },
            requestId: { type: "string" },
            errors: {},
          },
        },
      },
    },
    paths,
  };
}

// ── Machine Queries & Operations ──

const METADATA_SOURCES = [
  "transactions",
  "transfers",
  "account-classifications",
  "balance-anchors",
] as const;
type MetadataSource = (typeof METADATA_SOURCES)[number];
const METADATA_FACETS = ["years", "currencies", "accounts", "categoryPaths", "tags"] as const;
type MetadataFacet = (typeof METADATA_FACETS)[number];

const FACET_SQL: Record<MetadataSource, Partial<Record<MetadataFacet, string>>> = {
  transactions: {
    years: "SELECT DISTINCT year value FROM transactions WHERE user_id=?",
    currencies: "SELECT DISTINCT currency value FROM transactions WHERE user_id=?",
    accounts: "SELECT DISTINCT account value FROM transactions WHERE user_id=?",
    categoryPaths:
      "SELECT DISTINCT json_array(primary_category,secondary_category,tertiary_category) value FROM transactions WHERE user_id=?",
    tags: "SELECT DISTINCT j.value value FROM transactions JOIN json_each(tags) j WHERE user_id=?",
  },
  transfers: {
    years: "SELECT DISTINCT year value FROM transfers WHERE user_id=?",
    currencies: "SELECT DISTINCT currency value FROM transfers WHERE user_id=?",
    accounts: "SELECT DISTINCT account value FROM transfers WHERE user_id=?",
    categoryPaths:
      "SELECT DISTINCT json_array(primary_category,secondary_category,null) value FROM transfers WHERE user_id=?",
    tags: "SELECT DISTINCT j.value value FROM transfers JOIN json_each(tags) j WHERE user_id=?",
  },
  "account-classifications": {
    accounts: "SELECT DISTINCT account_name value FROM account_classifications WHERE user_id=?",
  },
  "balance-anchors": {
    years:
      "SELECT DISTINCT CAST(substr(date,1,4) AS INTEGER) value FROM balance_anchors WHERE user_id=?",
    currencies: "SELECT DISTINCT currency value FROM balance_anchors WHERE user_id=?",
    accounts: "SELECT DISTINCT account_name value FROM balance_anchors WHERE user_id=?",
  },
};

async function auditEventsHandler(c: C) {
  const q = parseOr400(auditQuerySchema, c.req.query());
  const p = principal(c);
  const { cursor: rawCursor, ...boundFilters } = q;
  const binding = canonical({
    owner: p.owner,
    key: p.keyId,
    filters: boundFilters,
    order: "id:desc",
  });
  const cursor = rawCursor ? parseCursor(rawCursor, binding, "cursor_query_mismatch") : undefined;
  const conds = ["owner_id=?"];
  const params: unknown[] = [p.owner];
  if (q.keyId) {
    conds.push("key_id=?");
    params.push(q.keyId);
  }
  if (q.resource) {
    conds.push("resource=?");
    params.push(q.resource);
  }
  if (q.actorKind) {
    conds.push("actor_kind=?");
    params.push(q.actorKind);
  }
  if (cursor) {
    conds.push("id<?");
    params.push(cursor.id);
  }
  const read = await checkedRead(db(c), p.owner, [
    { sql: "SELECT count(*) audit_revision FROM api_audit WHERE owner_id=?", params: [p.owner] },
    {
      sql: `SELECT id,actor_kind,key_id,request_id,operation,resource,resource_id,from_version,to_version,affected,created_at FROM api_audit WHERE ${conds.join(" AND ")} ORDER BY id DESC LIMIT ?`,
      params: [...params, q.limit + 1],
    },
  ]);
  const revision = Number(read.results[0]?.[0]?.audit_revision);
  if (cursor && cursor.revision !== revision) throw new ApiError(409, "dataset_changed");
  const rows = read.results[1] ?? [];
  const data = rows.slice(0, q.limit);
  const hasMore = rows.length > data.length;
  return result(c, data.map(wire), {
    returned: data.length,
    hasMore,
    nextCursor: hasMore
      ? encodeCursor(JSON.stringify({ binding, id: data.at(-1)?.id, revision }))
      : null,
    auditRevision: revision,
    dataRevision: read.revision,
    asOf: nowIso(),
  });
}

async function withRevision<T>(d1: D1Database, owner: string, fn: () => Promise<T>) {
  const revSql =
    "SELECT coalesce((SELECT revision FROM owner_revisions WHERE owner_id=?),0) revision";
  const before = Number((await d1.prepare(revSql).bind(owner).first<Row>())?.revision ?? 0);
  const value = await fn();
  const after = Number((await d1.prepare(revSql).bind(owner).first<Row>())?.revision ?? 0);
  if (before !== after) throw new ApiError(409, "dataset_changed");
  return { value, revision: before };
}

function registerQueries(app: Hono<AppEnv>) {
  const api = documented(app);
  api.get("/summaries/cash-flow", async (c) => {
    const tx = filters(c, "transactions", cashFlowQuerySchema);
    const tr = filters(c, "transfers", cashFlowQuerySchema);
    const read = await checkedRead(db(c), principal(c).owner, [
      {
        sql: `SELECT currency,type,count(*) count,sum(amount_cents) amount_cents FROM transactions r WHERE ${tx.where} GROUP BY currency,type`,
        params: tx.params,
      },
      {
        sql: `SELECT currency,count(*) count,sum(inflow_amount_cents) inflow_amount_cents,sum(outflow_amount_cents) outflow_amount_cents FROM transfers r WHERE ${tr.where} GROUP BY currency`,
        params: tr.params,
      },
    ]);
    assertSafe(read.results.flat());
    return result(
      c,
      {
        transactions: (read.results[0] ?? []).map(wire),
        transfers: (read.results[1] ?? []).map(wire),
      },
      { dataRevision: read.revision, asOf: nowIso() },
    );
  });

  const portfolio = async (c: C) => {
    const p = principal(c);
    const productId = c.req.param("id");
    if (productId) await owned(db(c), "products", p.owner, productId);
    const q = parseOr400(portfolioQuerySchema, c.req.query());
    const where =
      "u.user_id=?" +
      (productId ? " AND u.product_id=?" : "") +
      (q.currency ? " AND u.currency=?" : "") +
      (q.status ? " AND u.status=?" : "");
    const read = await checkedRead(db(c), p.owner, [
      {
        sql: `SELECT u.*,p.name product_name,p.lock_period_days,p.open_days,p.cycle_days,
          (SELECT operation_date FROM contribution_logs l WHERE l.user_id=u.user_id AND l.unit_id=u.id AND l.operation_type='invest' AND l.deleted_at IS NULL ORDER BY l.operation_date DESC,l.created_at DESC,l.id DESC LIMIT 1) latest_invest_date,
          (SELECT coalesce(sum(pnl_cents),0) FROM contribution_logs l WHERE l.user_id=u.user_id AND l.unit_id=u.id AND l.deleted_at IS NULL) realized_pnl_cents
          FROM capital_units u LEFT JOIN financial_products p ON p.id=u.product_id AND p.user_id=u.user_id WHERE ${where} ORDER BY u.id DESC LIMIT 501`,
        params: [
          p.owner,
          ...(productId ? [productId] : []),
          ...(q.currency ? [q.currency] : []),
          ...(q.status ? [q.status] : []),
        ],
      },
    ]);
    const rows = read.results[0] ?? [];
    if (rows.length > 500) throw new ApiError(400, "portfolio_too_many_units");
    assertSafe(rows);
    const holdings = rows.map((row) => ({
      ...wire(row),
      ...computeAvailability(
        row.latest_invest_date ? { operationDate: String(row.latest_invest_date) } : null,
        row.product_id
          ? {
              lockPeriodDays: row.lock_period_days as number | null,
              openDays: row.open_days as number | null,
              cycleDays: row.cycle_days as number | null,
            }
          : null,
        undefined,
        row.available_date_override as string | null,
      ),
    }));
    return result(c, holdings, {
      returned: holdings.length,
      dataRevision: read.revision,
      asOf: nowIso(),
    });
  };
  api.get("/summaries/portfolio", portfolio);
  api.get("/products/:id/portfolio", portfolio);
  api.get("/accounts/balances", balancesHandler);
  api.get("/summaries/balance-sheet", balanceSheetHandler);

  api.get("/recurring-expenses/occurrences", async (c) => {
    const q = parseOr400(occurrencesQuerySchema, c.req.query());
    if (
      q.endDate < q.startDate ||
      (Date.parse(q.endDate) - Date.parse(q.startDate)) / 86400000 > 365
    )
      throw new ApiError(400, "occurrence_window_too_large");
    const withCats = q.includeCategories === "true";
    if (withCats) requireScopes(c, ["expense-categories:read"]);
    const p = principal(c);
    const read = await checkedRead(db(c), p.owner, [
      {
        sql: `SELECT r.* ${withCats ? ",c.name category_name,c.color_token" : ""} FROM recurring_expenses r ${withCats ? "LEFT JOIN expense_categories c ON c.id=r.category_id AND c.user_id=r.user_id" : ""} WHERE r.user_id=? ${q.id ? "AND r.id=?" : ""} ORDER BY r.id LIMIT 501`,
        params: [p.owner, ...(q.id ? [q.id] : [])],
      },
    ]);
    const rules = read.results[0] ?? [];
    if (rules.length > 500) throw new ApiError(400, "occurrences_too_many_rules");
    const occurrences = rules.flatMap((row) =>
      computeOccurrences(
        { ...wire(row), userId: p.owner } as unknown as RecurrenceRule,
        q.startDate,
        q.endDate,
      ).map((date) => ({
        ruleId: row.id,
        date,
        amountCents: row.amount_cents,
        currency: row.currency,
        ...(withCats ? { categoryName: row.category_name, colorToken: row.color_token } : {}),
      })),
    );
    if (occurrences.length > 5000) throw new ApiError(400, "occurrences_too_many_results");
    return result(c, occurrences, {
      returned: occurrences.length,
      dataRevision: read.revision,
      asOf: nowIso(),
    });
  });

  api.get("/metadata", async (c) => {
    const metaQ = parseOr400(metadataQuerySchema, c.req.query());
    let sources: MetadataSource[];
    if (metaQ.sources === undefined) {
      const granted = principal(c).scopes;
      sources = METADATA_SOURCES.filter((s) => granted.includes(`${s}:read`));
      if (!sources.length)
        throw new ApiError(403, "insufficient_scope", {
          missingScopes: METADATA_SOURCES.map((s) => `${s}:read`),
        });
    } else {
      const requested = metaQ.sources.split(",");
      if (
        new Set(requested).size !== requested.length ||
        requested.some((s) => !(METADATA_SOURCES as readonly string[]).includes(s))
      )
        throw new ApiError(400, "invalid_metadata_sources");
      sources = requested as MetadataSource[];
      requireScopes(
        c,
        sources.map((s) => `${s}:read`),
      );
    }
    const owner = principal(c).owner;
    const queries = METADATA_FACETS.flatMap((facet) => {
      const parts = sources.map((s) => FACET_SQL[s][facet]).filter((s): s is string => !!s);
      return parts.length
        ? [
            {
              facet,
              sql: {
                sql: `${parts.join(" UNION ")} ORDER BY value LIMIT 501`,
                params: parts.map(() => owner),
              },
            },
          ]
        : [];
    });
    const read = await checkedRead(
      db(c),
      owner,
      queries.map((q) => q.sql),
    );
    if (read.results.some((rows) => rows.length > 500))
      throw new ApiError(400, "metadata_too_many_values");
    const byFacet = new Map<MetadataFacet, unknown[]>(
      queries.map((q, i) => [
        q.facet,
        (read.results[i] ?? [])
          .filter((r) => r.value !== null)
          .map((r) => (q.facet === "categoryPaths" ? JSON.parse(String(r.value)) : r.value)),
      ]),
    );
    return result(c, Object.fromEntries(METADATA_FACETS.map((f) => [f, byFacet.get(f) ?? []])), {
      dataRevision: read.revision,
      asOf: nowIso(),
      sources,
      limitPerFacet: 500,
    });
  });

  api.get("/summaries/yearly", async (c) => {
    const q = parseOr400(yearlySummaryQuerySchema, c.req.query());
    const { value, revision } = await withRevision(db(c), principal(c).owner, () =>
      getYearlySummary(db(c), principal(c).owner, q.year, q.currency),
    );
    return result(
      c,
      { ...value, year: q.year, currency: q.currency },
      { dataRevision: revision, asOf: nowIso() },
    );
  });
  api.get("/summaries/categories", async (c) => {
    const q = parseOr400(categorySummaryQuerySchema, c.req.query());
    const { value, revision } = await withRevision(db(c), principal(c).owner, () =>
      getCategorySummary(db(c), principal(c).owner, q.year, q.month, q.type, q.currency),
    );
    return result(
      c,
      { ...value, year: q.year, currency: q.currency },
      { dataRevision: revision, asOf: nowIso() },
    );
  });
  api.get("/summaries/accounts", async (c) => {
    const q = parseOr400(yearlySummaryQuerySchema, c.req.query());
    const { value, revision } = await withRevision(db(c), principal(c).owner, () =>
      getAccountSummary(db(c), principal(c).owner, q.year, q.currency),
    );
    return result(
      c,
      { ...value, year: q.year, currency: q.currency },
      { dataRevision: revision, asOf: nowIso() },
    );
  });
  api.get("/summaries/flow", async (c) => {
    const q = parseOr400(yearlySummaryQuerySchema, c.req.query());
    const { value, revision } = await withRevision(db(c), principal(c).owner, () =>
      getFlowSummary(db(c), principal(c).owner, q.year, q.currency),
    );
    return result(
      c,
      { ...value, year: q.year, currency: q.currency },
      { dataRevision: revision, asOf: nowIso() },
    );
  });
  api.get("/summaries/financial-health", async (c) => {
    const q = parseOr400(yearlySummaryQuerySchema, c.req.query());
    const owner = principal(c).owner;
    const { value, revision } = await withRevision(db(c), owner, async () => {
      const [summary, rows, prefRow] = await Promise.all([
        getYearlySummary(db(c), owner, q.year, q.currency),
        listByYear(db(c), "transactions", owner, q.year),
        q1(c, "SELECT * FROM financial_preferences WHERE user_id=?", owner).first<Row>(),
      ]);
      const prefs = prefRow
        ? financialPreferencesSchema.parse(
            Object.fromEntries(
              Object.entries(wire(prefRow)).filter(([k]) => k in financialPreferencesSchema.shape),
            ),
          )
        : financialPreferencesSchema.parse({});
      const txs = rows
        .filter((r) => r.currency === q.currency)
        .map((r) => ({
          type: (r.type === "income" ? "income" : "expense") as "income" | "expense",
          amount: Number(r.amountCents ?? 0) / 100,
          primaryCategory: String(r.primaryCategory ?? ""),
          tertiaryCategory: String(r.tertiaryCategory ?? ""),
        }));
      const months = summary.months.map((m) => ({
        income: m.income / 100,
        expense: m.expense / 100,
      }));
      return calculateFinancialHealth(
        txs,
        months,
        summary.totals.income / 100,
        prefs.fixedExpenseCategories,
      );
    });
    return result(
      c,
      { year: q.year, currency: q.currency, ...value },
      { dataRevision: revision, asOf: nowIso() },
    );
  });
  api.get("/summaries/liquidity", async (c) => {
    const q = parseOr400(liquiditySummaryQuerySchema, c.req.query());
    const owner = principal(c).owner;
    const { value, revision } = await withRevision(db(c), owner, async () => {
      const units = await listUnits(db(c), owner, { currency: q.currency }, true);
      const latest = await getLatestInvestLogs(
        db(c),
        owner,
        units.map((u) => String(u.id)),
      );
      const enriched = enrichUnitsWithAvailability(units, latest);
      const summary = buildUnitsSummary(enriched as unknown as UnitSummaryInput[], q.currency);
      const upcoming = enriched
        .filter((u) => u.availableDate !== null && u.daysUntilAvailable !== null)
        .sort((a, b) => Number(a.daysUntilAvailable) - Number(b.daysUntilAvailable))
        .map((u) => {
          const r = u as Row;
          return {
            id: r.id,
            unitCode: r.unitCode,
            amountCents: r.amountCents,
            currency: r.currency,
            strategy: r.strategy,
            tactics: r.tactics,
            status: r.status,
            productName: (r.product as Row | null)?.name ?? null,
            availableDate: u.availableDate,
            daysUntilAvailable: u.daysUntilAvailable,
          };
        });
      return { currency: q.currency, summary, upcoming };
    });
    return result(c, value, { dataRevision: revision, asOf: nowIso() });
  });
  api.get("/summaries/quality", async (c) => {
    const q = parseOr400(qualitySummaryQuerySchema, c.req.query());
    const owner = principal(c).owner;
    const ySql = q.year ? " AND year=?" : "";
    const yParams = q.year ? [owner, q.year] : [owner];
    const read = await checkedRead(db(c), owner, [
      {
        sql: `SELECT count(*) total,sum(CASE WHEN amount_cents=0 THEN 1 ELSE 0 END) zero_amounts,sum(CASE WHEN secondary_category IS NULL OR secondary_category='' THEN 1 ELSE 0 END) missing_secondary FROM transactions WHERE user_id=?${ySql}`,
        params: yParams,
      },
      {
        sql: `SELECT DISTINCT tertiary_category v FROM transactions WHERE user_id=?${ySql} AND (secondary_category IS NULL OR secondary_category='') ORDER BY v LIMIT 100`,
        params: yParams,
      },
      { sql: `SELECT count(*) total FROM transfers WHERE user_id=?${ySql}`, params: yParams },
      {
        sql: "WITH ledger AS (SELECT DISTINCT account FROM transactions WHERE user_id=? UNION SELECT DISTINCT account FROM transfers WHERE user_id=?) SELECT account v FROM ledger WHERE account NOT IN (SELECT account_name FROM account_classifications WHERE user_id=?) ORDER BY account LIMIT 100",
        params: [owner, owner, owner],
      },
      {
        sql: "WITH ledger AS (SELECT DISTINCT account,currency FROM transactions WHERE user_id=? UNION SELECT DISTINCT account,currency FROM transfers WHERE user_id=?) SELECT account,currency FROM ledger l WHERE NOT EXISTS (SELECT 1 FROM balance_anchors b WHERE b.user_id=? AND b.account_name=l.account AND b.currency=l.currency) ORDER BY account,currency LIMIT 100",
        params: [owner, owner, owner],
      },
    ]);
    const stats = read.results[0]?.[0] ?? {};
    return result(
      c,
      {
        year: q.year ?? null,
        transactionCount: Number(stats.total ?? 0),
        transferCount: Number(read.results[2]?.[0]?.total ?? 0),
        zeroAmountCount: Number(stats.zero_amounts ?? 0),
        missingSecondaryCount: Number(stats.missing_secondary ?? 0),
        unmappedTertiaryCategories: (read.results[1] ?? []).map((r) => String(r.v)),
        unclassifiedAccounts: (read.results[3] ?? []).map((r) => String(r.v)),
        unanchoredAccounts: (read.results[4] ?? []).map((r) => ({
          account: String(r.account),
          currency: String(r.currency),
        })),
      },
      { dataRevision: read.revision, asOf: nowIso() },
    );
  });
  api.get("/summaries/contribution-logs", async (c) => {
    const q = parseOr400(contributionLogSummaryQuerySchema, c.req.query());
    const filter = {
      ...(q.unitId ? { unitId: q.unitId } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
    };
    const { value, revision } = await withRevision(db(c), principal(c).owner, () =>
      summarizeContributionLogs(db(c), principal(c).owner, filter),
    );
    return result(c, value, { dataRevision: revision, asOf: nowIso() });
  });
  api.get("/data/export", async (c) => {
    const { value, revision } = await withRevision(db(c), principal(c).owner, () =>
      exportUserData(db(c), principal(c).owner),
    );
    return result(c, value, { dataRevision: revision, asOf: nowIso() });
  });
  api.get("/audit-events", auditEventsHandler);
}

function buildReplacementInsert(
  resource: "transactions" | "transfers",
  owner: string,
  timestamp: number,
  chunk: string,
): Sql {
  const cols =
    resource === "transactions"
      ? "date,year,month,day,primary_category,secondary_category,tertiary_category,amount_cents,type,account,currency,tags,note"
      : "date,year,month,day,primary_category,secondary_category,transaction_type,inflow_amount_cents,outflow_amount_cents,currency,account,tags,note";
  const selects = cols
    .split(",")
    .map((c) => `json_extract(value,'$.${c}')`)
    .join(",");
  return {
    sql: `INSERT INTO ${resource}(id,user_id,${cols},created_at,updated_at) SELECT json_extract(value,'$.id'),?,${selects},?,? FROM json_each(?) WHERE $GUARD`,
    params: [owner, timestamp, timestamp, chunk, ...guardArgs],
  };
}

function registerOperations(app: Hono<AppEnv>) {
  const api = documented(app);
  for (const resource of ["transactions", "transfers"] as const)
    api.post(`/${resource}/batch`, async (c) => {
      const body = parseOr400(
        z.strictObject({ items: z.array(z.unknown()).min(1).max(100) }),
        await json(c),
        "invalid_batch",
      );
      const items = body.items.map((item) => validated(resource, item));
      return mutate(c, resource, items, async () => {
        const p = principal(c);
        const now = Date.now();
        const ids = items.map(() => crypto.randomUUID());
        return {
          statements: items.map((item, i) =>
            rowStatement(
              resources[resource].table,
              ids[i] as string,
              p.owner,
              prepareFinancialData(resource, item, now, true, p),
              "$GUARD",
              guardArgs,
            ),
          ),
          data: { ids, affected: items.length, version: 1 },
          status: 201,
        };
      });
    });

  for (const resource of ["account-classifications", "balance-anchors"] as const)
    api.post(`/${resource}/batch`, async (c) => {
      const body = parseOr400(
        z.strictObject({ items: z.array(z.unknown()).min(1).max(200) }),
        await json(c),
        "invalid_batch",
      );
      return upsertCollection(
        c,
        resource,
        body.items.map((item) => validated(resource, item)),
        null,
      );
    });

  api.post("/accounts/reconcile", reconcileHandler);
  api.post("/contribution-logs/:id/restore", restoreLog);
  api.post("/recurring-expenses/:id/state", changeRecurringState);
  api.get("/units/:id/preflight", async (c) => {
    const p = principal(c);
    const id = c.req.param("id");
    const read = await checkedRead(db(c), p.owner, [
      { sql: "SELECT * FROM capital_units WHERE user_id=? AND id=?", params: [p.owner, id] },
      {
        sql: "SELECT * FROM contribution_logs WHERE user_id=? AND unit_id=? AND deleted_at IS NULL ORDER BY operation_date DESC,created_at DESC,id DESC LIMIT 501",
        params: [p.owner, id],
      },
    ]);
    const row = read.results[0]?.[0];
    if (!row) throw new ApiError(404, "not_found");
    if ((read.results[1]?.length ?? 0) > 500) throw new ApiError(400, "preflight_too_many_logs");
    c.header("ETag", `"${row.version}"`);
    return result(
      c,
      {
        unit: wire(row),
        expected: expectedUnitSchema.parse(wire(row)),
        logs: read.results[1]?.map(wire),
      },
      { dataRevision: read.revision },
    );
  });
  api.post("/units/:id/commit", (c) => commit(c));

  const replacement = async (c: C, preview: boolean) => {
    const body = parseOr400(replacementSchema, await json(c), "invalid_replacement");
    const selected = (["transactions", "transfers"] as const).filter((r) => body[r] !== undefined);
    if (!selected.length) throw new ApiError(400, "empty_selection");
    requireScopes(
      c,
      selected.flatMap((r) => [`${r}:read`, `${r}:write`, `${r}:delete`]),
    );
    const payload: Row = {
      year: body.year,
      allowEmpty: body.allowEmpty,
      expectedDataRevision: body.expectedDataRevision,
    };
    for (const resource of selected) {
      const items = (body[resource] ?? []).map((item) => validated(resource, item));
      if (!items.length && !body.allowEmpty)
        throw new ApiError(400, "empty_replacement_requires_confirmation");
      if (body.year !== null && items.some((i) => String(i.date).slice(0, 4) !== String(body.year)))
        throw new ApiError(400, "year_mismatch");
      payload[resource] = items;
    }
    const digest = await sha256(canonical(payload));
    const p = principal(c);
    if (preview) {
      const read = await checkedRead(
        db(c),
        p.owner,
        selected.map((resource) => ({
          sql: `SELECT count(*) affected FROM ${resources[resource].table} WHERE user_id=? ${body.year === null ? "" : "AND year=?"}`,
          params: [p.owner, ...(body.year === null ? [] : [body.year])],
        })),
      );
      if (read.revision !== body.expectedDataRevision) throw new ApiError(409, "dataset_changed");
      return result(
        c,
        {
          digest,
          expectedDataRevision: read.revision,
          year: body.year,
          affected: Object.fromEntries(
            selected.map((r, i) => [r, read.results[i]?.[0]?.affected ?? 0]),
          ),
          inserted: Object.fromEntries(selected.map((r) => [r, (payload[r] as unknown[]).length])),
          deletion: selected.some((r) => (payload[r] as unknown[]).length === 0),
        },
        { dataRevision: read.revision },
      );
    }
    if (body.digest !== digest) throw new ApiError(400, "replacement_digest_mismatch");
    return mutate(c, "ledger-replacements", payload, async () => {
      const statements: Sql[] = [];
      const now = Date.now();
      const timestamp = Math.floor(now / 1000);
      const allChunks: string[] = [];
      for (const resource of selected) {
        statements.push({
          sql: `DELETE FROM ${resources[resource].table} WHERE user_id=? ${body.year === null ? "" : "AND year=?"} AND $GUARD`,
          params: [p.owner, ...(body.year === null ? [] : [body.year]), ...guardArgs],
        });
        const items = payload[resource] as Row[];
        if (!items.length) continue;
        const jsonRows = items.map((item) => ({
          id: crypto.randomUUID(),
          ...dbFields(prepareFinancialData(resource, item, now, true, p)),
        }));
        const chunked = chunkJsonArrays(jsonRows);
        if (!chunked.ok) throw new ApiError(413, "request_body_too_large");
        allChunks.push(...chunked.chunks);
        for (const chunk of chunked.chunks)
          statements.push(buildReplacementInsert(resource, p.owner, timestamp, chunk));
      }
      if (payloadExceedsBodyMax(allChunks)) throw new ApiError(413, "request_body_too_large");
      return {
        statements,
        precondition: {
          sql: "coalesce((SELECT revision FROM owner_revisions WHERE owner_id=?),0)=?",
          params: [p.owner, body.expectedDataRevision],
        },
        data: {
          id: digest,
          version: body.expectedDataRevision,
          affected: selected.reduce((n, r) => n + (payload[r] as unknown[]).length, 0),
        },
        status: 200,
      };
    });
  };
  api.post("/ledger-replacements/preview", (c) => replacement(c, true));
  api.post("/ledger-replacements", (c) => replacement(c, false));
}

export function createMachineApi() {
  const app = new Hono<AppEnv>();
  setup(app);
  const api = documented(app);
  api.get("/openapi.json", (c) => c.json(openapi(app)));
  api.get("/instructions", (c) => c.json(instructions));
  app.use("*", async (c, next) => {
    principals.set(c, await authenticate(c));
    await rateLimit(c);
    enforceMethod(app, c);
    await next();
  });
  api.get("/me", async (c) => {
    const p = principal(c);
    const row = await db(c).prepare("SELECT * FROM api_keys WHERE id=?").bind(p.keyId).first<Row>();
    return result(c, { ...keyInfo(row as Row), ownerId: p.owner });
  });
  api.get("/capabilities", (c) =>
    result(c, {
      schemaVersion: "1",
      scopes: principal(c).scopes,
      limits: {
        defaultPageSize: 100,
        maxPageSize: 500,
        maxBatchSize: 100,
        idempotencyDays: 7,
        rateLimits: RATE_LIMITS,
      },
      conventions: {
        money: "safe integer cents",
        rates: "percentage points",
        timeZone: "Asia/Shanghai",
        currencies: ["CNY", "USD", "HKD"],
        order: "id descending",
        consistency: "restart traversal on dataset_changed",
      },
    }),
  );
  api.get("/transactions/aggregate", (c) => aggregate(c, "transactions"));
  api.get("/transfers/aggregate", (c) => aggregate(c, "transfers"));
  registerQueries(app);
  registerOperations(app);
  registerResources(app);
  app.all("*", () => {
    throw new ApiError(404, "not_found");
  });
  return app;
}

export function listMachineApiRoutes(): string[] {
  const mount = new Hono<AppEnv>();
  mount.route("/api/v1", createMachineApi());
  return [
    ...new Set(
      mount.routes
        .filter((route) => route.path.startsWith("/api/v1/") && route.method !== "ALL")
        .map((route) => `${route.method} ${route.path.replace(/:([^/]+)/g, "{$1}")}`),
    ),
  ].sort();
}

// ── Exported Domain Operations & Browser Adapters ──

export async function commit(c: C, provided?: unknown): Promise<Response> {
  requireScopes(c, ["units:commit"]);
  const body = parseOr400(commitUnitSchema.strict(), provided ?? (await json(c)), "invalid_commit");
  const version = ifMatch(c);
  return mutate(c, "units", body, async (token) => {
    const p = principal(c);
    const id = c.req.param("id") as string;
    const row = await owned(db(c), "units", p.owner, id);
    const original = expectedUnitSchema.parse(wire(row));
    if (canonical(original) !== canonical(body.expected))
      throw new ApiError(409, "unit_snapshot_changed");
    if (
      !body.commitNote?.trim() &&
      !body.metadata &&
      body.operations.every(
        (op) =>
          op.kind === "set_available_date" && op.availableDate === original.availableDateOverride,
      )
    )
      throw new ApiError(400, "empty_commit");
    const from = row.product_id
      ? await owned(db(c), "products", p.owner, String(row.product_id))
      : null;
    let swapTarget: SwapTarget | undefined;
    let toProduct: { id: string; name: string | null } | null = null;
    for (const op of body.operations) {
      if (op.kind === "swap_unit_code") {
        if (op.targetUnitId === id) throw new ApiError(400, "invalid_swap");
        const target = await owned(db(c), "units", p.owner, op.targetUnitId);
        const product = target.product_id
          ? await owned(db(c), "products", p.owner, String(target.product_id))
          : null;
        swapTarget = {
          id: op.targetUnitId,
          unitCode: String(target.unit_code),
          productId: target.product_id as string | null,
          productName: (product?.name ?? null) as string | null,
        };
      }
      if (op.kind === "switch_product") {
        if (op.toProductId === row.product_id) throw new ApiError(400, "unchanged_product");
        if (op.pnlCents != null && !row.product_id) throw new ApiError(400, "pnl_requires_product");
        if (op.toProductId) {
          const product = await owned(db(c), "products", p.owner, op.toProductId);
          if (product.currency !== (body.metadata?.currency ?? row.currency))
            throw new ApiError(409, "currency_mismatch");
          toProduct = { id: String(product.id), name: product.name as string | null };
        }
      }
    }
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
    const statements = buildCommitStatements({
      userId: p.owner,
      unitId: id,
      expected: body.expected,
      metadata: body.metadata,
      operations: body.operations,
      operationDate: body.operationDate ?? today,
      today,
      commitNote: body.commitNote,
      swapTarget,
      fromProduct: from ? { id: String(from.id), name: from.name as string | null } : null,
      toProduct,
      now: Math.floor(Date.now() / 1000),
      commitToken: token,
      newId: () => crypto.randomUUID(),
    });
    const first = statements[0];
    if (!first) throw new ApiError(400, "empty_commit");
    const whereIndex = first.sql.indexOf(" WHERE ");
    const setParameters = (first.sql.slice(0, whereIndex).match(/\?/g) ?? []).length;
    const precondition = versionPrecondition("units", p.owner, id, version);
    precondition.sql += ` AND EXISTS(SELECT 1 FROM capital_units WHERE ${first.sql.slice(whereIndex + 7)})`;
    precondition.params.push(...first.params.slice(setParameters));
    first.sql += " AND $GUARD";
    first.params.push(...guardArgs);
    return {
      statements,
      precondition,
      data: { id, version: version + 1, affected: 1 },
      status: 200,
    };
  });
}

export async function restoreLog(c: C): Promise<Response> {
  requireScopes(c, ["contribution-logs:write"]);
  const version = ifMatch(c);
  return mutate(c, "contribution-logs", null, async () => {
    const p = principal(c);
    const id = c.req.param("id") as string;
    const row = await owned(db(c), "contribution-logs", p.owner, id);
    if (row.deleted_at == null) throw new ApiError(409, "log_not_deleted");
    return {
      statements: [
        {
          sql: "UPDATE contribution_logs SET deleted_at=NULL,updated_at=? WHERE user_id=? AND id=? AND $GUARD",
          params: [Math.floor(Date.now() / 1000), p.owner, id, ...guardArgs],
        },
      ],
      precondition: versionPrecondition("contribution-logs", p.owner, id, version),
      data: { id, version: version + 1, affected: 1 },
      status: 200,
    };
  });
}

export async function changeRecurringState(c: C): Promise<Response> {
  requireScopes(c, ["recurring-expenses:write"]);
  const data = parseOr400(recurringStateSchema, await json(c), "invalid_transition");
  const version = ifMatch(c);
  return mutate(c, "recurring-expenses", data, async () => {
    const p = principal(c);
    const id = c.req.param("id") as string;
    const row = await owned(db(c), "recurring-expenses", p.owner, id);
    if (!isRecurringStatus(String(row.status))) throw new ApiError(409, "invalid_status");
    const patch = patchForTransition(data.transition, row.status as "active" | "paused" | "ended");
    if (!patch.ok) throw new ApiError(409, "invalid_transition");
    return {
      statements: [
        rowStatement(
          "recurring_expenses",
          id,
          p.owner,
          {
            status: patch.status,
            endedAt: patch.endedAt,
            updatedAt: Math.floor(Date.now() / 1000),
          },
          "$GUARD",
          guardArgs,
          true,
        ),
      ],
      precondition: versionPrecondition("recurring-expenses", p.owner, id, version),
      data: { id, version: version + 1, affected: 1 },
      status: 200,
    };
  });
}

const browserNames: Partial<Record<ApiResource, string>> = {
  products: "product",
  units: "unit",
  "contribution-logs": "log",
  "expense-categories": "category",
  "recurring-expenses": "rule",
};

async function respondBrowserOwned(
  c: C,
  resource: ApiResource,
  res: Response,
  id: string,
  status: 200 | 201 = 200,
) {
  if (!res.ok) return res;
  const row = await owned(db(c), resource, principal(c).owner, id);
  return c.json(
    { [browserNames[resource] ?? resource]: { ...wire(row), userId: principal(c).owner } },
    status,
  );
}

export async function browserSave(c: C, resource: ApiResource, update = false): Promise<Response> {
  let input = (await json(c)) as Row;
  if (resource === "contribution-logs") {
    const { source: _, productName: __, ...rest } = input;
    void _;
    void __;
    input = rest;
  }
  let res: Response;
  if (resource === "units" && update) {
    const parsed = updateUnitSchema.safeParse(input);
    if (!parsed.success) throw new ApiError(400, "invalid_input");
    const row = await owned(db(c), "units", principal(c).owner, c.req.param("id") as string);
    const { productId, note, ...metadata } = parsed.data;
    res = await commit(c, {
      expected: expectedUnitSchema.parse(wire(row)),
      operations:
        productId !== undefined ? [{ kind: "switch_product", toProductId: productId }] : [],
      ...(Object.keys(metadata).length || note !== undefined
        ? { metadata: { ...metadata, ...(note !== undefined ? { unitNote: note } : {}) } }
        : {}),
    });
  } else {
    res = await save(c, resource, update, input);
  }
  if (!res.ok) return res;
  const { data } = (await res.json()) as { data: { id: string } };
  return respondBrowserOwned(c, resource, res, data.id, update ? 200 : 201);
}

export async function browserRemove(c: C, resource: ApiResource): Promise<Response> {
  const res = await remove(c, resource);
  if (!res.ok) return res;
  return resource === "expense-categories" || resource === "recurring-expenses"
    ? c.body(null, 204)
    : c.json({ success: true });
}

export const browserCommit = async (c: C) =>
  respondBrowserOwned(c, "units", await commit(c), c.req.param("id") as string);
export const browserState = async (c: C) => {
  const res = await changeRecurringState(c);
  return res.ok ? c.json({ success: true }) : res;
};
export const browserRestore = async (c: C) =>
  respondBrowserOwned(c, "contribution-logs", await restoreLog(c), c.req.param("id") as string);
