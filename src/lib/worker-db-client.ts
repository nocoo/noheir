import { environmentFetch } from "@/components/environment-runtime";
import type { ExpectedUnitSnapshot } from "@/domain/types";

export class WorkerDbError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly endpoint: string,
  ) {
    super(message);
    this.name = "WorkerDbError";
  }
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

type IdPayload = Record<string, unknown>;
type Ver = number | undefined;

export class WorkerDbClient {
  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    version?: { value: Ver },
  ): Promise<T> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (version) {
      if (
        typeof version.value !== "number" ||
        !Number.isSafeInteger(version.value) ||
        version.value < 0
      ) {
        throw new Error("缺少有效版本，请刷新并核对后重新编辑。");
      }
      headers["If-Match"] = `"${version.value}"`;
    }
    const res = await environmentFetch(path, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) {
      const text =
        res.status === 412
          ? "数据版本已变化，请刷新并核对后重新编辑；未自动重试。"
          : await res.text().catch(() => "Unknown error");
      throw new WorkerDbError(text, res.status, `${method} ${path}`);
    }
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  private get<T>(path: string) {
    return this.request<T>("GET", path);
  }
  private post<T>(path: string, body?: unknown) {
    return this.request<T>("POST", path, body);
  }
  private postV<T>(path: string, body: unknown, value: Ver) {
    return this.request<T>("POST", path, body, { value });
  }
  private put<T>(path: string, body: unknown) {
    return this.request<T>("PUT", path, body);
  }
  private putV<T>(path: string, body: unknown, value: Ver) {
    return this.request<T>("PUT", path, body, { value });
  }
  private del<T>(path: string, value: Ver) {
    return this.request<T>("DELETE", path, undefined, { value });
  }

  getMe() {
    return this.get<{
      user: { id: string; email: string; name?: string | null; image?: string | null };
    }>("/api/auth/me");
  }

  searchTransactions(params: IdPayload = {}) {
    return this.post<{ transactions: unknown[]; total_returned: number }>(
      "/api/transactions/search",
      params,
    );
  }
  countTransactionsByYear(year: number) {
    return this.get<{ count: number }>(`/api/transactions/years/${year}/count`);
  }
  getAllTransactionsByYear(year: number) {
    return this.get<{ transactions: unknown[]; total_returned: number }>(
      `/api/transactions/years/${year}`,
    );
  }
  importTransactions(year: number, rows: IdPayload[]) {
    return this.post<{ imported: number }>("/api/transactions/import", { year, rows });
  }
  countTransfersByYear(year: number) {
    return this.get<{ count: number }>(`/api/transfers/years/${year}/count`);
  }
  getAllTransfersByYear(year: number) {
    return this.get<{ transfers: unknown[]; total_returned: number }>(
      `/api/transfers/years/${year}`,
    );
  }
  importTransfers(year: number, rows: IdPayload[]) {
    return this.post<{ imported: number }>("/api/transfers/import", { year, rows });
  }

  listProducts(f?: {
    channel?: string;
    category?: string;
    currency?: string;
    includeArchived?: boolean;
  }) {
    return this.get<{ products: unknown[]; total_returned: number }>(
      `/api/products${qs({ channel: f?.channel, category: f?.category, currency: f?.currency, includeArchived: f?.includeArchived ? "true" : undefined })}`,
    );
  }
  createProduct(data: IdPayload) {
    return this.post<{ product: unknown }>("/api/products", data);
  }
  updateProduct(id: string, data: IdPayload, version: Ver) {
    return this.putV<{ product: unknown }>(`/api/products/${id}`, data, version);
  }
  deleteProduct(id: string, version: Ver) {
    return this.del<{ success: boolean }>(`/api/products/${id}`, version);
  }

  listUnits(f?: {
    status?: string;
    strategy?: string;
    tactics?: string;
    currency?: string;
    with_products?: boolean;
  }) {
    return this.get<{ units: unknown[]; total_returned: number }>(
      `/api/units${qs({ status: f?.status, strategy: f?.strategy, tactics: f?.tactics, currency: f?.currency, with_products: f?.with_products ? "true" : undefined })}`,
    );
  }
  createUnit(data: IdPayload) {
    return this.post<{ unit: unknown }>("/api/units", data);
  }
  updateUnit(id: string, data: IdPayload, version: Ver) {
    return this.putV<{ unit: unknown }>(`/api/units/${id}`, data, version);
  }
  deleteUnit(id: string, version: Ver) {
    return this.del<{ success: boolean }>(`/api/units/${id}`, version);
  }
  listUnitLogs(unitId: string) {
    return this.get<{
      logs: unknown[];
      version: number;
      expected: ExpectedUnitSnapshot;
      currentProductName: string | null;
      availableDate: string | null;
      latestInvestDate: string | null;
    }>(`/api/units/${unitId}/logs`);
  }
  commitUnit(
    unitId: string,
    data: {
      expected: ExpectedUnitSnapshot;
      metadata?: IdPayload;
      operations?: IdPayload[];
      operationDate?: string;
      commitNote?: string | null;
    },
    version: Ver,
  ) {
    return this.postV<{ unit: unknown }>(`/api/units/${unitId}/commit`, data, version);
  }

  searchContributionLogs(
    params: {
      unitId?: string;
      productId?: string;
      operationType?: string;
      source?: string;
      startDate?: string;
      endDate?: string;
      includeDeleted?: boolean;
      limit?: number;
      offset?: number;
    } = {},
  ) {
    return this.post<{ logs: unknown[]; total: number }>("/api/contribution-logs/search", params);
  }
  createContributionLog(data: {
    unitId: string;
    productId?: string | null;
    productName?: string | null;
    operationType: string;
    amountCents: number;
    balanceAfterCents?: number | null;
    pnlCents?: number | null;
    operationDate: string;
    source?: string;
    note?: string | null;
  }) {
    return this.post<{ log: unknown }>("/api/contribution-logs", data);
  }
  updateContributionLog(
    id: string,
    data: {
      operationType?: string;
      amountCents?: number;
      balanceAfterCents?: number | null;
      pnlCents?: number | null;
      operationDate?: string;
      note?: string | null;
    },
    version: Ver,
  ) {
    return this.putV<{ log: unknown }>(`/api/contribution-logs/${id}`, data, version);
  }
  deleteContributionLog(id: string, version: Ver) {
    return this.del<{ success: boolean }>(`/api/contribution-logs/${id}`, version);
  }
  restoreContributionLog(id: string, version: Ver) {
    return this.postV<{ log: unknown }>(`/api/contribution-logs/${id}/restore`, undefined, version);
  }

  saveSettings(data: IdPayload) {
    return this.put<{ settings: unknown }>("/api/settings", data);
  }
  getMetadata() {
    return this.get<{
      years: number[];
      accounts: string[];
      categories: string[];
      secondary_categories: string[];
      tertiary_categories: string[];
      currencies: string[];
      tags: string[];
      transaction_count: number;
      transfer_count: number;
    }>("/api/reports/metadata");
  }
  getYearlySummary(year: number, currency = "CNY") {
    return this.get<{
      months: Array<{ month: number; income: number; expense: number; count: number }>;
      totals: { income: number; expense: number; count: number };
    }>(`/api/reports/yearly-summary${qs({ year, currency })}`);
  }
  getCategorySummary(year: number, month?: number, type?: string, currency = "CNY") {
    return this.get<{
      categories: Array<{
        primary_category: string;
        secondary_category: string | null;
        tertiary_category: string;
        total: number;
        count: number;
      }>;
    }>(`/api/reports/category-summary${qs({ year, month, type, currency })}`);
  }
  getAccountSummary(year: number, currency = "CNY") {
    return this.get<{
      accounts: Array<{ account: string; type: string; total: number; count: number }>;
    }>(`/api/reports/account-summary${qs({ year, currency })}`);
  }
  getFlowSummary(year: number, currency = "CNY") {
    return this.get<{
      account_to_category: Array<{
        type: string;
        account: string;
        primary_category: string;
        total: number;
      }>;
      category_to_subcategory: Array<{
        type: string;
        primary_category: string;
        secondary_category: string | null;
        total: number;
      }>;
    }>(`/api/reports/flow-summary${qs({ year, currency })}`);
  }

  exportData() {
    return this.get<{
      transactions: unknown[];
      transfers: unknown[];
      products: unknown[];
      units: unknown[];
      settings: unknown | null;
      exported_at: string;
    }>("/api/data/export");
  }
  importData(data: IdPayload) {
    return this.post<{ transactions_imported: number; transfers_imported: number }>(
      "/api/data/import",
      data,
    );
  }

  listExpenseCategories() {
    return this.get<{ categories: RawExpenseCategory[] }>("/api/expense-categories");
  }
  createExpenseCategory(payload: {
    name: string;
    colorToken: string;
    sortOrder?: number | undefined;
  }) {
    return this.post<{ category: RawExpenseCategory }>("/api/expense-categories", payload);
  }
  updateExpenseCategory(
    id: string,
    payload: {
      name?: string | undefined;
      colorToken?: string | undefined;
      sortOrder?: number | undefined;
    },
    version: Ver,
  ) {
    return this.putV<{ category: RawExpenseCategory }>(
      `/api/expense-categories/${id}`,
      payload,
      version,
    );
  }
  async deleteExpenseCategory(id: string, version: Ver): Promise<void> {
    await this.del<unknown>(`/api/expense-categories/${id}`, version);
  }
  listRecurringExpenses() {
    return this.get<{ rules: RawRecurringExpense[] }>("/api/recurring-expenses");
  }
  createRecurringExpense(payload: RecurringExpenseCreatePayload) {
    return this.post<{ rule: RawRecurringExpense }>("/api/recurring-expenses", payload);
  }
  updateRecurringExpense(id: string, payload: RecurringExpenseUpdatePayload, version: Ver) {
    return this.putV<{ rule: RawRecurringExpense }>(
      `/api/recurring-expenses/${id}`,
      payload,
      version,
    );
  }
  transitionRecurringExpense(id: string, transition: "pause" | "resume" | "end", version: Ver) {
    return this.postV<{ success: boolean }>(
      `/api/recurring-expenses/${id}/state`,
      { transition },
      version,
    );
  }
  async deleteRecurringExpense(id: string, version: Ver): Promise<void> {
    await this.del<unknown>(`/api/recurring-expenses/${id}`, version);
  }
}

export const workerDbClient = new WorkerDbClient();

export interface RawExpenseCategory {
  version: number;
  id: string;
  userId: string;
  name: string;
  colorToken: string;
  sortOrder: number;
  createdAt?: string | number | Date;
  updatedAt?: string | number | Date;
}

export interface RawRecurringExpense {
  version: number;
  id: string;
  userId: string;
  name: string;
  categoryId: string | null;
  categoryName?: string | null;
  colorToken?: string | null;
  amountCents: number;
  currency: string;
  account: string | null;
  frequency: string;
  interval: number;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  weekday: number | null;
  startDate: string;
  endDate: string | null;
  status: string;
  endedAt: string | null;
  note: string | null;
  createdAt?: string | number | Date;
  updatedAt?: string | number | Date;
}

export interface RecurringExpenseCreatePayload {
  name: string;
  categoryId?: string | null | undefined;
  amountCents: number;
  currency?: string | undefined;
  account?: string | null | undefined;
  frequency: string;
  interval?: number | undefined;
  dayOfMonth?: number | null | undefined;
  monthOfYear?: number | null | undefined;
  weekday?: number | null | undefined;
  startDate: string;
  endDate?: string | null | undefined;
  note?: string | null | undefined;
}

export type RecurringExpenseUpdatePayload = {
  [K in keyof RecurringExpenseCreatePayload]?: RecurringExpenseCreatePayload[K] | undefined;
};
