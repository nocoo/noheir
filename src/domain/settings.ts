import {
  API_RESOURCES,
  apiKeyCreateSchema,
  type ApiKeyInfo,
  apiKeyUpdateSchema,
  type ApiScope,
} from "@/domain/api-contract";

import type { AccountType, AccountTypeConfig, BalanceAnchor } from "./types";

// ── Account Types & Balance Anchors ──

export const mergeAccountNames = (
  metadataAccounts: string[],
  classifications: Array<{ accountName: string }>,
  anchors: Array<{ accountName: string }> = [],
): string[] =>
  [
    ...new Set([
      ...metadataAccounts,
      ...classifications.map((c) => c.accountName),
      ...anchors.map((a) => a.accountName),
    ]),
  ].sort();

export const updateAccountConfig = (
  accountTypes: AccountTypeConfig[],
  accountName: string,
  patch: Partial<Omit<AccountTypeConfig, "accountName">>,
): AccountTypeConfig[] => {
  const idx = accountTypes.findIndex((a) => a.accountName === accountName);
  const next = [...accountTypes];
  if (idx >= 0) next[idx] = { ...(next[idx] as AccountTypeConfig), ...patch, accountName };
  else
    next.push({
      accountName,
      type: "unclassified",
      status: "active",
      includeInNetWorth: true,
      isUnitMirrored: false,
      ...patch,
    });
  return next;
};

export const buildAccountTypesUpdate = (
  accountTypes: AccountTypeConfig[],
  accountName: string,
  type: AccountType,
) => updateAccountConfig(accountTypes, accountName, { type });

export const groupAccountsByType = (accounts: string[], accountTypes: AccountTypeConfig[]) => {
  const grouped: Record<AccountType, string[]> = {
    debit: [],
    credit: [],
    prepaid: [],
    financial: [],
    unclassified: [],
  };
  for (const account of accounts) {
    const config = accountTypes.find((acc) => acc.accountName === account);
    if (config?.status === "archived") continue;
    grouped[config?.type ?? "unclassified"].push(account);
  }
  return grouped;
};

export const groupAnchorsByAccount = (anchors: BalanceAnchor[]) => {
  const grouped: Record<string, BalanceAnchor[]> = {};
  for (const anchor of anchors) {
    const list = grouped[anchor.accountName] ?? [];
    list.push(anchor);
    grouped[anchor.accountName] = list;
  }
  for (const list of Object.values(grouped)) list.sort((a, b) => b.date.localeCompare(a.date));
  return grouped;
};

// ── Categories ──

const toggleItem = (current: string[], item: string) =>
  current.includes(item) ? current.filter((c) => c !== item) : [...current, item];

export const toggleFixedExpenseCategory = toggleItem;
export const toggleActiveIncomeCategory = toggleItem;

export const getExpenseTypeDescription = (isFixed: boolean) =>
  isFixed
    ? "每个月必须支付的刚性支出（如房贷房租、保险、物业费等）"
    : "可以控制或延后的非必要支出（如娱乐、购物等）";

export const getIncomeTypeDescription = (isActive: boolean) =>
  isActive
    ? "需要持续投入时间和劳动获得的收入（如工资、补贴）"
    : "无需持续劳动即可获得的收入（如投资收益、房租、理财）";

// ── Return Rate & Savings Rate ──

export const DEFAULT_MIN_RETURN_RATE = 1.25;
export const DEFAULT_MAX_RETURN_RATE = 4.0;
export type ReturnRateStatus = "low" | "normal" | "high";

const clamp = (v: number, min: number, max: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

export const clampMinReturnRate = (v: number) => clamp(v, 0, 10);
export const clampMaxReturnRate = (v: number) => clamp(v, 0, 15);
export const getReturnRateStatus = (rate: number, min: number, max: number): ReturnRateStatus =>
  rate < min ? "low" : rate > max ? "high" : "normal";
export const getReturnRateTextClass = (s: ReturnRateStatus) =>
  ({ low: "text-basalt-warning", high: "text-basalt-danger", normal: "text-basalt-success" })[s];

export const clampSavingsRate = (v: number) =>
  Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 0;
export const getSavingsRateTone = (v: number): "low" | "ok" | "high" =>
  v < 30 ? "low" : v > 70 ? "high" : "ok";

// ── API Keys ──

const financialReads = API_RESOURCES.filter((r) => r !== "analyses").map(
  (r) => `${r}:read` as ApiScope,
);
const allReads = API_RESOURCES.map((r) => `${r}:read` as ApiScope);
const allWrites = API_RESOURCES.map((r) => `${r}:write` as ApiScope);
export const KEY_PRESETS = {
  analyst: financialReads,
  reports: [...financialReads, "analyses:read", "analyses:write"] as ApiScope[],
  bookkeeper: [
    "transactions:read",
    "transactions:write",
    "transfers:read",
    "transfers:write",
    "expense-categories:read",
    "recurring-expenses:read",
    "recurring-expenses:write",
  ] as ApiScope[],
  operator: [...allReads, ...allWrites, "units:commit", "audit:read", "data:export"] as ApiScope[],
};

export const buildKeyInput = (label: string, scopes: ApiScope[], days: string) =>
  apiKeyCreateSchema.parse({ label, scopes, expiresInDays: Number(days) });
export const buildKeyScopesUpdate = (scopes: ApiScope[]) => apiKeyUpdateSchema.parse({ scopes });
export const toggleScope = (scopes: ApiScope[], scope: ApiScope): ApiScope[] =>
  scopes.includes(scope) ? scopes.filter((v) => v !== scope) : [...scopes, scope];
export const getKeyStatus = (
  key: ApiKeyInfo,
  now = Date.now(),
): "active" | "paused" | "expired" | "revoked" =>
  key.revokedAt
    ? "revoked"
    : key.pausedAt
      ? "paused"
      : Date.parse(key.expiresAt) <= now
        ? "expired"
        : "active";
