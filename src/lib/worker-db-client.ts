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

export class WorkerDbClient {
  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    version?: { value: number | undefined },
  ): Promise<T> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (version) {
      if (
        typeof version.value !== "number" ||
        !Number.isSafeInteger(version.value) ||
        version.value < 0
      )
        throw new Error("缺少有效版本，请刷新并核对后重新编辑。");
      headers["If-Match"] = `"${version.value}"`;
    }
    const init: RequestInit = { method, headers };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await environmentFetch(path, init);
    if (!res.ok) {
      const text =
        res.status === 412
          ? "数据版本已变化，请刷新并核对后重新编辑；未自动重试。"
          : await res.text().catch(() => "Unknown error");
      throw new WorkerDbError(text, res.status, `${method} ${path}`);
    }
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  getMe() {
    return this.request<{
      user: { id: string; email: string; name?: string | null; image?: string | null };
    }>("GET", "/api/auth/me");
  }

  // Transactions & Transfers
  searchTransactions(params: Record<string, unknown> = {}) {
    return this.request<{ transactions: unknown[]; total_returned: number }>(
      "POST",
      "/api/transactions/search",
      params,
    );
  }
  countTransactionsByYear(year: number) {
    return this.request<{ count: number }>("GET", `/api/transactions/years/${year}/count`);
  }
  getAllTransactionsByYear(year: number) {
    return this.request<{ transactions: unknown[]; total_returned: number }>(
      "GET",
      `/api/transactions/years/${year}`,
    );
  }
  importTransactions(year: number, rows: Record<string, unknown>[]) {
    return this.request<{ imported: number }>("POST", "/api/transactions/import", { year, rows });
  }
  countTransfersByYear(year: number) {
    return this.request<{ count: number }>("GET", `/api/transfers/years/${year}/count`);
  }
  getAllTransfersByYear(year: number) {
    return this.request<{ transfers: unknown[]; total_returned: number }>(
      "GET",
      `/api/transfers/years/${year}`,
    );
  }
  importTransfers(year: number, rows: Record<string, unknown>[]) {
    return this.request<{ imported: number }>("POST", "/api/transfers/import", { year, rows });
  }

  // Products
  listProducts(filters?: {
    channel?: string;
    category?: string;
    currency?: string;
    includeArchived?: boolean;
  }) {
    return this.request<{ products: unknown[]; total_returned: number }>(
      "GET",
      `/api/products${qs({
        channel: filters?.channel,
        category: filters?.category,
        currency: filters?.currency,
        includeArchived: filters?.includeArchived ? "true" : undefined,
      })}`,
    );
  }
  createProduct(data: Record<string, unknown>) {
    return this.request<{ product: unknown }>("POST", "/api/products", data);
  }
  updateProduct(id: string, data: Record<string, unknown>, version: number | undefined) {
    return this.request<{ product: unknown }>("PUT", `/api/products/${id}`, data, {
      value: version,
    });
  }
  deleteProduct(id: string, version: number | undefined) {
    return this.request<{ success: boolean }>("DELETE", `/api/products/${id}`, undefined, {
      value: version,
    });
  }

  // Units
  listUnits(filters?: {
    status?: string;
    strategy?: string;
    tactics?: string;
    currency?: string;
    with_products?: boolean;
  }) {
    return this.request<{ units: unknown[]; total_returned: number }>(
      "GET",
      `/api/units${qs({
        status: filters?.status,
        strategy: filters?.strategy,
        tactics: filters?.tactics,
        currency: filters?.currency,
        with_products: filters?.with_products ? "true" : undefined,
      })}`,
    );
  }
  createUnit(data: Record<string, unknown>) {
    return this.request<{ unit: unknown }>("POST", "/api/units", data);
  }
  updateUnit(id: string, data: Record<string, unknown>, version: number | undefined) {
    return this.request<{ unit: unknown }>("PUT", `/api/units/${id}`, data, { value: version });
  }
  deleteUnit(id: string, version: number | undefined) {
    return this.request<{ success: boolean }>("DELETE", `/api/units/${id}`, undefined, {
      value: version,
    });
  }
  listUnitLogs(unitId: string) {
    return this.request<{
      logs: unknown[];
      version: number;
      expected: ExpectedUnitSnapshot;
      currentProductName: string | null;
      availableDate: string | null;
      latestInvestDate: string | null;
    }>("GET", `/api/units/${unitId}/logs`);
  }
  commitUnit(
    unitId: string,
    data: {
      expected: ExpectedUnitSnapshot;
      metadata?: Record<string, unknown>;
      operations?: Array<Record<string, unknown>>;
      operationDate?: string;
      commitNote?: string | null;
    },
    version: number | undefined,
  ) {
    return this.request<{ unit: unknown }>("POST", `/api/units/${unitId}/commit`, data, {
      value: version,
    });
  }

  // Contribution Logs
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
    return this.request<{ logs: unknown[]; total: number }>(
      "POST",
      "/api/contribution-logs/search",
      params,
    );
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
    return this.request<{ log: unknown }>("POST", "/api/contribution-logs", data);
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
    version: number | undefined,
  ) {
    return this.request<{ log: unknown }>("PUT", `/api/contribution-logs/${id}`, data, {
      value: version,
    });
  }
  deleteContributionLog(id: string, version: number | undefined) {
    return this.request<{ success: boolean }>("DELETE", `/api/contribution-logs/${id}`, undefined, {
      value: version,
    });
  }
  restoreContributionLog(id: string, version: number | undefined) {
    return this.request<{ log: unknown }>(
      "POST",
      `/api/contribution-logs/${id}/restore`,
      undefined,
      { value: version },
    );
  }

  // Settings & Reports
  saveSettings(data: Record<string, unknown>) {
    return this.request<{ settings: unknown }>("PUT", "/api/settings", data);
  }
  getMetadata() {
    return this.request<{
      years: number[];
      accounts: string[];
      categories: string[];
      secondary_categories: string[];
      tertiary_categories: string[];
      currencies: string[];
      tags: string[];
      transaction_count: number;
      transfer_count: number;
    }>("GET", "/api/reports/metadata");
  }
  getYearlySummary(year: number, currency = "CNY") {
    return this.request<{
      months: Array<{ month: number; income: number; expense: number; count: number }>;
      totals: { income: number; expense: number; count: number };
    }>("GET", `/api/reports/yearly-summary${qs({ year, currency })}`);
  }
  getCategorySummary(year: number, month?: number, type?: string, currency = "CNY") {
    return this.request<{
      categories: Array<{
        primary_category: string;
        secondary_category: string | null;
        tertiary_category: string;
        total: number;
        count: number;
      }>;
    }>("GET", `/api/reports/category-summary${qs({ year, month, type, currency })}`);
  }
  getAccountSummary(year: number, currency = "CNY") {
    return this.request<{
      accounts: Array<{ account: string; type: string; total: number; count: number }>;
    }>("GET", `/api/reports/account-summary${qs({ year, currency })}`);
  }
  getFlowSummary(year: number, currency = "CNY") {
    return this.request<{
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
    }>("GET", `/api/reports/flow-summary${qs({ year, currency })}`);
  }

  // Backup / Restore
  exportData() {
    return this.request<{
      transactions: unknown[];
      transfers: unknown[];
      products: unknown[];
      units: unknown[];
      settings: unknown | null;
      exported_at: string;
    }>("GET", "/api/data/export");
  }
  importData(data: Record<string, unknown>) {
    return this.request<{ transactions_imported: number; transfers_imported: number }>(
      "POST",
      "/api/data/import",
      data,
    );
  }

  // Expense Categories & Recurring Expenses
  listExpenseCategories() {
    return this.request<{ categories: RawExpenseCategory[] }>("GET", "/api/expense-categories");
  }
  createExpenseCategory(payload: {
    name: string;
    colorToken: string;
    sortOrder?: number | undefined;
  }) {
    return this.request<{ category: RawExpenseCategory }>(
      "POST",
      "/api/expense-categories",
      payload,
    );
  }
  updateExpenseCategory(
    id: string,
    payload: {
      name?: string | undefined;
      colorToken?: string | undefined;
      sortOrder?: number | undefined;
    },
    version: number | undefined,
  ) {
    return this.request<{ category: RawExpenseCategory }>(
      "PUT",
      `/api/expense-categories/${id}`,
      payload,
      { value: version },
    );
  }
  async deleteExpenseCategory(id: string, version: number | undefined): Promise<void> {
    await this.request<unknown>("DELETE", `/api/expense-categories/${id}`, undefined, {
      value: version,
    });
  }
  listRecurringExpenses() {
    return this.request<{ rules: RawRecurringExpense[] }>("GET", "/api/recurring-expenses");
  }
  createRecurringExpense(payload: RecurringExpenseCreatePayload) {
    return this.request<{ rule: RawRecurringExpense }>("POST", "/api/recurring-expenses", payload);
  }
  updateRecurringExpense(
    id: string,
    payload: RecurringExpenseUpdatePayload,
    version: number | undefined,
  ) {
    return this.request<{ rule: RawRecurringExpense }>(
      "PUT",
      `/api/recurring-expenses/${id}`,
      payload,
      { value: version },
    );
  }
  transitionRecurringExpense(
    id: string,
    transition: "pause" | "resume" | "end",
    version: number | undefined,
  ) {
    return this.request<{ success: boolean }>(
      "POST",
      `/api/recurring-expenses/${id}/state`,
      { transition },
      { value: version },
    );
  }
  async deleteRecurringExpense(id: string, version: number | undefined): Promise<void> {
    await this.request<unknown>("DELETE", `/api/recurring-expenses/${id}`, undefined, {
      value: version,
    });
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
