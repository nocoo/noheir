import { environmentFetch } from "@/components/environment-runtime";
import type {
  AccountBalanceItem,
  AccountClassification,
  AccountClassificationInput,
  Analysis,
  AnalysisInput,
  ApiEnvelope,
  ApiKeyCreate,
  ApiKeyInfo,
  ApiKeyUpdate,
  ApiMutation,
  AuditEvent,
  BalanceAnchorInput,
  BalanceAnchorResource,
  BalanceSheetCurrencySummary,
  FinancialPreferences,
  FinancialPreferencesInput,
  ReconcileAccountInput,
  ReconcileAccountResult,
} from "@/domain/api-contract";

import { ifMatchHeader, STALE_VERSION_MSG } from "./action-result";

export class FinanceApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "FinanceApiError";
  }
}

export class FinanceApiClient {
  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    version?: number,
  ): Promise<ApiEnvelope<T>> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (version !== undefined) headers["If-Match"] = ifMatchHeader(version);
    const init: RequestInit = { method, headers, cache: "no-store" };
    if (body !== undefined) init.body = JSON.stringify(body);
    const response = await environmentFetch(path, init);
    if (!response.ok) {
      const p = (await response.json().catch(() => ({}))) as {
        title?: string;
        error?: string;
        code?: string;
        requestId?: string;
      };
      throw new FinanceApiError(
        response.status,
        response.status === 412
          ? STALE_VERSION_MSG
          : (p.title ?? p.error ?? `Request failed (${response.status})`),
        p.code,
        p.requestId,
      );
    }
    if (response.status === 204) return undefined as unknown as ApiEnvelope<T>;
    return response.json() as Promise<ApiEnvelope<T>>;
  }

  private async collection<T>(path: string): Promise<ApiEnvelope<T[]>> {
    const first = await this.request<T[]>("GET", path);
    const data = [...first.data];
    const seen = new Set<string>();
    let page = first;
    while (page.meta.hasMore) {
      const cursor = page.meta.nextCursor;
      if (!cursor || seen.has(cursor)) throw new Error("Incomplete collection response");
      seen.add(cursor);
      page = await this.request<T[]>("GET", `${path}?${new URLSearchParams({ cursor })}`);
      if (page.meta.dataRevision !== first.meta.dataRevision)
        throw new Error("Financial data changed; reload before saving");
      data.push(...page.data);
    }
    return {
      data,
      meta: { ...first.meta, returned: data.length, hasMore: false, nextCursor: null },
    };
  }

  listKeys = () => this.request<ApiKeyInfo[]>("GET", "/api/api-keys");
  createKey = (input: ApiKeyCreate) =>
    this.request<ApiKeyInfo & { token: string }>("POST", "/api/api-keys", input);
  updateKeyScopes = (id: string, input: ApiKeyUpdate) =>
    this.request<ApiKeyInfo>("PATCH", `/api/api-keys/${encodeURIComponent(id)}`, input);
  pauseKey = (id: string) =>
    this.request<{ id: string; paused: boolean; pausedAt: string | null }>(
      "POST",
      `/api/api-keys/${encodeURIComponent(id)}/pause`,
      {},
    );
  resumeKey = (id: string) =>
    this.request<{ id: string; paused: boolean; pausedAt: string | null }>(
      "POST",
      `/api/api-keys/${encodeURIComponent(id)}/resume`,
      {},
    );
  revokeKey = (id: string) =>
    this.request<{ id: string; revoked: boolean; revokedAt: string }>(
      "POST",
      `/api/api-keys/${encodeURIComponent(id)}/revoke`,
      {},
    );
  deleteKey = (id: string) =>
    this.request<{ id: string; deleted: boolean }>(
      "DELETE",
      `/api/api-keys/${encodeURIComponent(id)}`,
    );
  listAuditEvents = (
    opts: {
      limit?: number;
      cursor?: string;
      keyId?: string;
      resource?: string;
      actorKind?: string;
    } = {},
  ) => {
    const p = new URLSearchParams();
    if (opts.limit) p.set("limit", String(opts.limit));
    if (opts.cursor) p.set("cursor", opts.cursor);
    if (opts.keyId) p.set("keyId", opts.keyId);
    if (opts.resource) p.set("resource", opts.resource);
    if (opts.actorKind) p.set("actorKind", opts.actorKind);
    return this.request<AuditEvent[]>("GET", `/api/audit-events${p.size ? `?${p}` : ""}`);
  };
  listAnalyses = (filters = new URLSearchParams()) =>
    this.request<Analysis[]>("GET", `/api/analyses${filters.size ? `?${filters}` : ""}`);
  getAnalysis = (id: string) =>
    this.request<Analysis>("GET", `/api/analyses/${encodeURIComponent(id)}`);
  createAnalysis = (input: AnalysisInput) =>
    this.request<ApiMutation>("POST", "/api/analyses", input);
  updateAnalysis = (id: string, version: number, input: Partial<AnalysisInput>) =>
    this.request<ApiMutation>("PATCH", `/api/analyses/${encodeURIComponent(id)}`, input, version);
  deleteAnalysis = (id: string, version: number) =>
    this.request<ApiMutation>(
      "DELETE",
      `/api/analyses/${encodeURIComponent(id)}`,
      undefined,
      version,
    );
  listAccountClassifications = () =>
    this.collection<AccountClassification>("/api/account-classifications");
  replaceAccountClassifications = (items: AccountClassificationInput[], revision: number) =>
    this.request<ApiMutation>("PUT", "/api/account-classifications", { items }, revision);
  listBalanceAnchors = () => this.collection<BalanceAnchorResource>("/api/balance-anchors");
  replaceBalanceAnchors = (items: BalanceAnchorInput[], revision: number) =>
    this.request<ApiMutation>("PUT", "/api/balance-anchors", { items }, revision);
  getFinancialPreferences = () =>
    this.request<FinancialPreferences>("GET", "/api/financial-preferences");
  saveFinancialPreferences = (input: Partial<FinancialPreferencesInput>, version: number) =>
    this.request<ApiMutation>("PATCH", "/api/financial-preferences", input, version);
  resetFinancialPreferences = (version: number) =>
    this.request<ApiMutation>("DELETE", "/api/financial-preferences", undefined, version);
  getAccountBalances = (
    asOf: string,
    opts: { currency?: string; account?: string; includeArchived?: boolean } = {},
  ) => {
    const p = new URLSearchParams({ asOf });
    if (opts.currency) p.set("currency", opts.currency);
    if (opts.account) p.set("account", opts.account);
    if (opts.includeArchived) p.set("includeArchived", "true");
    return this.request<AccountBalanceItem[]>("GET", `/api/accounts/balances?${p}`);
  };
  getBalanceSheet = (asOf: string, currency?: string) => {
    const p = new URLSearchParams({ asOf });
    if (currency) p.set("currency", currency);
    return this.request<BalanceSheetCurrencySummary[]>("GET", `/api/summaries/balance-sheet?${p}`);
  };
  reconcileAccount = (input: ReconcileAccountInput) =>
    this.request<ReconcileAccountResult>("POST", "/api/accounts/reconcile", input);
}
export const financeApi = new FinanceApiClient();
