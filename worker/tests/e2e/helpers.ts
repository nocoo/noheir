import { readFileSync } from "node:fs";

export const BASE_URL = process.env.NOHEIR_TEST_ORIGIN ?? "";
if (BASE_URL !== "http://127.0.0.1:17004")
  throw new Error("HTTP tests require the isolated runner");
const markerPath = process.env.NOHEIR_TEST_MARKER_PATH;
const marker = process.env.NOHEIR_TEST_MARKER;
if (!markerPath || !marker || readFileSync(markerPath, "utf8") !== marker)
  throw new Error("HTTP test marker missing or mismatched");
export const TOKENS: Record<string, string> = JSON.parse(process.env.NOHEIR_TEST_TOKENS ?? "{}");
export const TEST_USER_A = "e2e-user-alpha";
export const TEST_USER_B = "e2e-user-beta";

export interface FetchOptions {
  method?: string;
  path: string;
  userId?: string;
  body?: unknown;
  token?: string;
  omitAuth?: boolean;
  redirect?: RequestRedirect;
  headers?: Record<string, string>;
  version?: unknown;
}

export async function rawFetch(opts: FetchOptions): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Origin: BASE_URL,
    ...opts.headers,
  };
  if (opts.version !== undefined) {
    if (typeof opts.version !== "number" || !Number.isSafeInteger(opts.version))
      throw new Error("Expected an explicit numeric snapshot version");
    headers["If-Match"] = `"${opts.version}"`;
  }
  if (!opts.omitAuth)
    headers["Cf-Access-Jwt-Assertion"] =
      opts.token ?? TOKENS[opts.userId ?? TEST_USER_A] ?? TOKENS.unknown ?? "";
  return fetch(`${BASE_URL}${opts.path}`, {
    method: opts.method ?? "GET",
    headers,
    redirect: opts.redirect ?? "manual",
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

export async function api<T>(opts: FetchOptions): Promise<T> {
  const res = await rawFetch(opts);
  if (!res.ok)
    throw new Error(`${res.status} ${opts.method ?? "GET"} ${opts.path}: ${await res.text()}`);
  return (await res.json()) as T;
}

export const getA = <T>(path: string, userId = TEST_USER_A) => api<T>({ path, userId });
export const postA = <T>(path: string, body?: unknown, version?: number, userId = TEST_USER_A) =>
  api<T>({ method: "POST", path, body, userId, ...(version !== undefined ? { version } : {}) });
export const delA = <T = unknown>(path: string, version?: number, userId = TEST_USER_A) =>
  api<T>({ method: "DELETE", path, userId, ...(version !== undefined ? { version } : {}) });
export const rawSt = async (opts: FetchOptions) => {
  const res = await rawFetch(opts);
  await res.text();
  return res.status;
};

export async function cleanupUser(userId: string): Promise<void> {
  const { user } = await getA<{ user: { id: string } }>("/api/auth/me", userId);
  if (user.id !== userId) throw new Error("Seeded test identity mismatch");
  await postA("/api/data/import", { transactions: [], transfers: [] }, undefined, userId);
  const { units } = await getA<{ units: Array<{ id: string; version: number }> }>(
    "/api/units",
    userId,
  );
  for (const u of units) await delA(`/api/units/${u.id}`, u.version, userId);
  const { products } = await getA<{ products: Array<{ id: string; version: number }> }>(
    "/api/products?includeArchived=true",
    userId,
  );
  for (const p of products) await delA(`/api/products/${p.id}`, p.version, userId);
  await delA("/api/settings", undefined, userId).catch(() => {});
}

const ymd = (o: Record<string, unknown>) => {
  const date = typeof o.date === "string" ? o.date : "2025-06-15";
  const [year, month, day] = date.split("-").map(Number);
  return { date, year, month, day };
};

export const makeTransaction = (over: Record<string, unknown> = {}) => ({
  ...ymd(over),
  primaryCategory: "餐饮",
  secondaryCategory: "外卖",
  tertiaryCategory: "午餐",
  amountCents: 3500,
  type: "expense",
  account: "招商银行",
  currency: "CNY",
  tags: '["daily"]',
  note: "外卖午餐",
  ...over,
});

export const makeTransfer = (over: Record<string, unknown> = {}) => ({
  ...ymd(over),
  primaryCategory: "转账",
  secondaryCategory: "转账",
  transactionType: "转出",
  inflowAmountCents: 0,
  outflowAmountCents: 100000,
  currency: "CNY",
  account: "招商银行",
  tags: "[]",
  note: "转到储蓄账户",
  ...over,
});

export const makeProduct = (over: Record<string, unknown> = {}) => ({
  name: "招银理财月度宝",
  code: "ZY-MONTHLY-001",
  channel: "招商银行",
  category: "理财产品",
  currency: "CNY",
  lockPeriodDays: 30,
  annualReturnRate: 3.2,
  ...over,
});

export const makeUnit = (over: Record<string, unknown> = {}) => ({
  unitCode: "U-2025-001",
  amountCents: 5000000,
  currency: "CNY",
  status: "已成立",
  strategy: "短期理财",
  tactics: "理财产品",
  note: "E2E测试资金单元",
  ...over,
});

export const makeContributionLog = (over: Record<string, unknown> = {}) => ({
  operationType: "invest",
  amountCents: 100000,
  operationDate: "2026-04-01",
  source: "manual",
  note: "E2E test contribution",
  ...over,
});
