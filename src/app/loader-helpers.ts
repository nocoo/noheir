import type {
  DomainProduct,
  DomainTransaction,
  MonthlyData,
  SerializedUnit,
  UnitDisplayInfo,
} from "@/domain/types";
import { toDomainProduct, toUnitDisplayInfo } from "@/lib/capital-mappers";
import { MONTH_NAMES } from "@/lib/constants";
import { toDomainTransaction } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";

export async function resolveSelectedYear(request: Request) {
  const yearParam = new URL(request.url).searchParams.get("year");
  const metadata = await workerDbClient.getMetadata();
  const availableYears = [...metadata.years].sort((a, b) => b - a);
  const parsed = yearParam ? Number(yearParam) : null;
  const selectedYear =
    parsed && availableYears.includes(parsed)
      ? parsed
      : (availableYears[0] ?? new Date().getFullYear());
  return { selectedYear, availableYears, metadata };
}

export function summaryToMonthlyData(
  months: Array<{ month: number; income: number; expense: number; count?: number }>,
): MonthlyData[] {
  return months.map((m) => ({
    month: MONTH_NAMES[m.month - 1] ?? `${m.month}月`,
    income: m.income / 100,
    expense: m.expense / 100,
    balance: (m.income - m.expense) / 100,
    count: m.count ?? (m.income > 0 || m.expense > 0 ? 1 : 0),
  }));
}

export async function loadCnyTransactions(year: number): Promise<DomainTransaction[]> {
  const result = await workerDbClient.getAllTransactionsByYear(year);
  return result.transactions
    .map((raw) => toDomainTransaction(raw as Record<string, unknown>))
    .filter((row) => row.currency === "CNY");
}

export function serializeUnit(u: UnitDisplayInfo): SerializedUnit {
  return {
    id: u.id,
    version: u.version,
    unitCode: u.unitCode,
    amount: u.amount,
    currency: u.currency,
    status: u.status,
    strategy: u.strategy,
    tactics: u.tactics,
    productId: u.productId ?? null,
    productName: u.product?.name ?? null,
    productChannel: u.product?.channel ?? null,
    productCategory: u.product?.category ?? null,
    latestInvestDate: u.latestInvestDate,
    startDate: u.startDate,
    endDate: u.endDate,
    note: u.note,
    availableDate: u.availableDate,
    availableDateOverride: u.availableDateOverride,
    daysUntilAvailable: u.daysUntilAvailable,
    daysUntilLocked: u.daysUntilLocked,
    isAvailable: u.isAvailable,
  };
}

export async function loadUnitsAndProducts(): Promise<{
  serialized: SerializedUnit[];
  products: DomainProduct[];
}> {
  const [unitsRes, productsRes] = await Promise.all([
    workerDbClient.listUnits({ with_products: true }),
    workerDbClient.listProducts(),
  ]);
  return {
    serialized: unitsRes.units.map((r) =>
      serializeUnit(toUnitDisplayInfo(r as Record<string, unknown>)),
    ),
    products: productsRes.products.map((r) => toDomainProduct(r as Record<string, unknown>)),
  };
}
