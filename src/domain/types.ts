import type {
  ContributionOperationType,
  ContributionSource,
  Currency,
  Strategy,
  Tactics,
  UnitStatus,
} from "@/lib/capital-enums";

export type { ContributionOperationType, ContributionSource, Currency, UnitStatus };
export type InvestmentStrategy = Strategy;
export type InvestmentTactics = Tactics;

export interface DomainTransaction {
  id: string;
  date: string;
  year: number;
  month: number;
  primaryCategory: string;
  secondaryCategory: string | null;
  tertiaryCategory: string;
  amount: number;
  account: string;
  type: "income" | "expense";
  currency: string;
  tags: string[];
  note: string | null;
}

export interface MonthlyData {
  month: string;
  income: number;
  expense: number;
  balance: number;
}

export interface CategorySummary {
  category: string;
  total: number;
  percentage: number;
  subcategories: Array<{ name: string; total: number }>;
}

export interface YearlyComparison {
  year: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
  categoryBreakdown: CategorySummary[];
}

export interface DomainTransfer {
  id: string;
  date: string;
  year: number;
  month: number;
  day: number;
  primaryCategory: string | null;
  secondaryCategory: string | null;
  transactionType: string | null;
  inflowAmount: number;
  outflowAmount: number;
  currency: string;
  account: string;
  tags: string[];
  note: string | null;
}

export interface DomainProduct {
  version: number;
  id: string;
  name: string;
  code: string | null;
  channel: string | null;
  category: string | null;
  currency: string | null;
  lockPeriodDays: number | null;
  openDays: number | null;
  cycleDays: number | null;
  annualReturnRate: number | null;
  isArchived: boolean;
}

export interface DomainUnit {
  version: number;
  id: string;
  unitCode: string;
  amount: number;
  currency: Currency;
  status: UnitStatus;
  strategy: InvestmentStrategy;
  tactics: InvestmentTactics;
  productId: string | null;
  startDate: string | null;
  endDate: string | null;
  note: string | null;
  product?: DomainProduct | null;
}

export interface UnitDisplayInfo extends DomainUnit {
  availableDate: string | null;
  availableDateOverride: string | null;
  isAvailable: boolean;
  daysUntilAvailable: number | null;
  daysUntilLocked: number | null;
  latestInvestDate: string | null;
}

export interface DomainContributionLog {
  version: number;
  id: string;
  unitId: string;
  productId: string | null;
  productName: string | null;
  operationType: ContributionOperationType;
  amount: number;
  balanceAfter: number | null;
  pnl: number | null;
  operationDate: string;
  source: ContributionSource;
  note: string | null;
  unit: DomainUnit | null;
  product: DomainProduct | null;
  isDeleted: boolean;
  createdAt: Date;
}

export interface ContributionSummary {
  totalInvested: number;
  totalWithdrawn: number;
  netAmount: number;
  totalPnl: number;
  logCount: number;
  unitCount?: number;
}

export interface ExpectedUnitSnapshot {
  unitCode: string;
  amountCents: number;
  productId: string | null;
  currency: string | null;
  status: string | null;
  strategy: string | null;
  tactics: string | null;
  startDate: string | null;
  endDate: string | null;
  note: string | null;
  availableDateOverride: string | null;
}

export interface UnitTimelineLog extends DomainContributionLog {
  createdAtMs: number | null;
}

export interface SerializedUnit {
  version: number;
  id: string;
  unitCode: string;
  amount: number;
  currency: string;
  status: string;
  strategy: string;
  tactics: string;
  productId: string | null;
  productName: string | null;
  productChannel?: string | null;
  productCategory?: string | null;
  latestInvestDate?: string | null;
  startDate: string | null;
  endDate: string | null;
  note: string | null;
  availableDate?: string | null;
  availableDateOverride?: string | null;
  daysUntilAvailable?: number | null;
  daysUntilLocked?: number | null;
  isAvailable?: boolean;
}

export type AccountType = "debit" | "credit" | "prepaid" | "financial" | "unclassified";
export type AccountStatus = "active" | "archived";

export interface AccountTypeConfig {
  accountName: string;
  type: AccountType;
  status?: AccountStatus;
  includeInNetWorth?: boolean;
  isUnitMirrored?: boolean;
  note?: string | null;
}

export interface BalanceAnchor {
  currency?: string;
  accountName: string;
  date: string;
  balance: number;
}

export type Theme = "light" | "dark" | "system";
export type ColorScheme = "default" | "swapped";
