import { environmentFetch } from "@/components/environment-runtime";
import type { ExpectedUnitSnapshot } from "@/domain/types";

import { ifMatchHeader, STALE_VERSION_MSG } from "./action-result";
import type { CategoryRow, RecurringExpenseRow } from "./recurring-expense";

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

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
};

type Dict = Record<string, unknown>;
type Ver = number | undefined;
type ListRes<K extends string> = Record<K, unknown[]> & { total_returned: number };
type Opt<T> = { [K in keyof T]?: T[K] | undefined };
type CatPayload = { name: string; colorToken: string; sortOrder?: number | undefined };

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
export type RecurringExpenseUpdatePayload = Opt<RecurringExpenseCreatePayload>;

export interface ContributionLogsSummary {
  totalInvestedCents: number;
  totalWithdrawnCents: number;
  netAmountCents: number;
  totalPnlCents: number;
  cnyLogCount: number;
}

export interface ContributionLogsMonthlyPoint {
  month: string;
  investedCents: number;
  withdrawnCents: number;
  netCents: number;
  pnlCents: number;
  count: number;
}

export interface SearchContributionLogsResponse {
  logs: unknown[];
  total: number;
  summary: ContributionLogsSummary;
  monthly: ContributionLogsMonthlyPoint[];
}

export interface DataHealthYearlyRow {
  year: number;
  transactionCount: number;
  transferCount: number;
  incomeCount: number;
  expenseCount: number;
  incomeCnyCents: number;
  expenseCnyCents: number;
  netCnyCents: number;
  accountCount: number;
  categoryCount: number;
  dateRange: { start: string; end: string } | null;
  monthsCovered: number[];
}

export interface DataHealthMetrics {
  totalRecords: number;
  dateCompleteness: number;
  categoryCompleteness: number;
  amountCompleteness: number;
  accountCompleteness: number;
  missingDates: number;
  futureDates: number;
  zeroAmounts: number;
  negativeAmounts: number;
  missingSecondaryMappings: number;
  unmappedTertiaryCategories: string[];
}

export interface DataHealthResponse {
  yearly: DataHealthYearlyRow[];
  totals: {
    transactionCount: number;
    transferCount: number;
    incomeCnyCents: number;
    expenseCnyCents: number;
    netCnyCents: number;
  };
  health: DataHealthMetrics;
}

export interface MetadataResponse {
  years: number[];
  accounts: string[];
  categories: string[];
  secondary_categories: string[];
  tertiary_categories: string[];
  currencies: string[];
  tags: string[];
  transaction_count: number;
  transfer_count: number;
}

export class WorkerDbClient {
  private metadataInFlight: Promise<MetadataResponse> | null = null;

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    version?: { value: Ver },
  ): Promise<T> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (version)
      headers["If-Match"] = ifMatchHeader(version.value, "缺少有效版本，请刷新并核对后重新编辑。");
    const res = await environmentFetch(path, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) {
      const text =
        res.status === 412 ? STALE_VERSION_MSG : await res.text().catch(() => "Unknown error");
      throw new WorkerDbError(text, res.status, `${method} ${path}`);
    }
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  private get = <T>(p: string) => this.request<T>("GET", p);
  private post = <T>(p: string, b?: unknown) => this.request<T>("POST", p, b);
  private postV = <T>(p: string, b: unknown, v: Ver) => this.request<T>("POST", p, b, { value: v });
  private putV = <T>(p: string, b: unknown, v: Ver) => this.request<T>("PUT", p, b, { value: v });
  private del = <T>(p: string, v: Ver) => this.request<T>("DELETE", p, undefined, { value: v });
  private delVoid = async (p: string, v: Ver): Promise<void> => {
    await this.del<unknown>(p, v);
  };

  getMe = () =>
    this.get<{ user: { id: string; email: string; name?: string | null; image?: string | null } }>(
      "/api/auth/me",
    );
  searchTransactions = (params: Dict = {}) =>
    this.post<ListRes<"transactions">>("/api/transactions/search", params);
  countTransactionsByYear = (year: number) =>
    this.get<{ count: number }>(`/api/transactions/years/${year}/count`);
  getAllTransactionsByYear = (year: number) =>
    this.get<ListRes<"transactions">>(`/api/transactions/years/${year}`);
  importTransactions = (year: number, rows: Dict[]) =>
    this.post<{ imported: number }>("/api/transactions/import", { year, rows });
  countTransfersByYear = (year: number) =>
    this.get<{ count: number }>(`/api/transfers/years/${year}/count`);
  getAllTransfersByYear = (year: number) =>
    this.get<ListRes<"transfers">>(`/api/transfers/years/${year}`);
  importTransfers = (year: number, rows: Dict[]) =>
    this.post<{ imported: number }>("/api/transfers/import", { year, rows });

  listProducts = (f?: {
    channel?: string;
    category?: string;
    currency?: string;
    includeArchived?: boolean;
  }) =>
    this.get<ListRes<"products">>(
      `/api/products${qs({ ...f, includeArchived: f?.includeArchived ? "true" : undefined })}`,
    );
  createProduct = (data: Dict) => this.post<{ product: unknown }>("/api/products", data);
  updateProduct = (id: string, data: Dict, v: Ver) =>
    this.putV<{ product: unknown }>(`/api/products/${id}`, data, v);
  deleteProduct = (id: string, v: Ver) => this.del<{ success: boolean }>(`/api/products/${id}`, v);

  listUnits = (f?: {
    status?: string;
    strategy?: string;
    tactics?: string;
    currency?: string;
    with_products?: boolean;
  }) =>
    this.get<ListRes<"units">>(
      `/api/units${qs({ ...f, with_products: f?.with_products ? "true" : undefined })}`,
    );
  createUnit = (data: Dict) => this.post<{ unit: unknown }>("/api/units", data);
  deleteUnit = (id: string, v: Ver) => this.del<{ success: boolean }>(`/api/units/${id}`, v);
  listUnitLogs = (unitId: string) =>
    this.get<{
      logs: unknown[];
      version: number;
      expected: ExpectedUnitSnapshot;
      currentProductName: string | null;
      availableDate: string | null;
      latestInvestDate: string | null;
    }>(`/api/units/${unitId}/logs`);
  commitUnit = (unitId: string, data: Dict, v: Ver) =>
    this.postV<{ unit: unknown }>(`/api/units/${unitId}/commit`, data, v);

  searchContributionLogs = (params: Dict = {}) =>
    this.post<SearchContributionLogsResponse>("/api/contribution-logs/search", params);
  createContributionLog = (data: Dict) =>
    this.post<{ log: unknown }>("/api/contribution-logs", data);
  updateContributionLog = (id: string, data: Dict, v: Ver) =>
    this.putV<{ log: unknown }>(`/api/contribution-logs/${id}`, data, v);
  deleteContributionLog = (id: string, v: Ver) =>
    this.del<{ success: boolean }>(`/api/contribution-logs/${id}`, v);
  restoreContributionLog = (id: string, v: Ver) =>
    this.postV<{ log: unknown }>(`/api/contribution-logs/${id}/restore`, undefined, v);

  getMetadata = (): Promise<MetadataResponse> => {
    if (!this.metadataInFlight) {
      this.metadataInFlight = this.get<MetadataResponse>("/api/reports/metadata").finally(() => {
        this.metadataInFlight = null;
      });
    }
    return this.metadataInFlight;
  };
  getDataHealth = () => this.get<DataHealthResponse>("/api/reports/data-health");
  getYearlySummary = (year: number, currency = "CNY") =>
    this.get<{
      months: Array<{ month: number; income: number; expense: number; count: number }>;
      totals: { income: number; expense: number; count: number };
    }>(`/api/reports/yearly-summary${qs({ year, currency })}`);
  getCategorySummary = (year: number, month?: number, type?: string, currency = "CNY") =>
    this.get<{
      categories: Array<{
        primary_category: string;
        secondary_category: string | null;
        tertiary_category: string;
        total: number;
        count: number;
      }>;
    }>(`/api/reports/category-summary${qs({ year, month, type, currency })}`);
  getAccountSummary = (year: number, currency = "CNY") =>
    this.get<{ accounts: Array<{ account: string; type: string; total: number; count: number }> }>(
      `/api/reports/account-summary${qs({ year, currency })}`,
    );
  getFlowSummary = (year: number, currency = "CNY") =>
    this.get<{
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

  exportData = () =>
    this.get<{
      transactions: unknown[];
      transfers: unknown[];
      products: unknown[];
      units: unknown[];
      settings: unknown | null;
      exported_at: string;
    }>("/api/data/export");
  importData = (data: Dict) =>
    this.post<{ transactions_imported: number; transfers_imported: number }>(
      "/api/data/import",
      data,
    );

  listExpenseCategories = () => this.get<{ categories: CategoryRow[] }>("/api/expense-categories");
  createExpenseCategory = (payload: CatPayload) =>
    this.post<{ category: CategoryRow }>("/api/expense-categories", payload);
  updateExpenseCategory = (id: string, payload: Opt<CatPayload>, v: Ver) =>
    this.putV<{ category: CategoryRow }>(`/api/expense-categories/${id}`, payload, v);
  deleteExpenseCategory = (id: string, v: Ver) => this.delVoid(`/api/expense-categories/${id}`, v);

  listRecurringExpenses = () =>
    this.get<{ rules: RecurringExpenseRow[] }>("/api/recurring-expenses");
  createRecurringExpense = (payload: RecurringExpenseCreatePayload) =>
    this.post<{ rule: RecurringExpenseRow }>("/api/recurring-expenses", payload);
  updateRecurringExpense = (id: string, payload: RecurringExpenseUpdatePayload, v: Ver) =>
    this.putV<{ rule: RecurringExpenseRow }>(`/api/recurring-expenses/${id}`, payload, v);
  transitionRecurringExpense = (id: string, transition: "pause" | "resume" | "end", v: Ver) =>
    this.postV<{ success: boolean }>(`/api/recurring-expenses/${id}/state`, { transition }, v);
  deleteRecurringExpense = (id: string, v: Ver) => this.delVoid(`/api/recurring-expenses/${id}`, v);
}

export const workerDbClient = new WorkerDbClient();
