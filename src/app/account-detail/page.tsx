import { useLoaderData } from "react-router";
import {
  buildAccountDetailData,
  buildBalanceEntries,
  buildUniqueAccounts,
  type DailyBalance,
  type DisplayEntry,
} from "@/domain/dashboard/account-detail";
import type { DomainTransfer } from "@/domain/types";
import { financeApi } from "@/lib/finance-api";
import { parseTags, toDomainTransaction } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { AccountDetailClient } from "./account-detail-client";

function toDomainTransfer(raw: Record<string, unknown>): DomainTransfer {
  return {
    id: String(raw.id ?? ""),
    date: String(raw.date ?? ""),
    year: Number(raw.year ?? 0),
    month: Number(raw.month ?? 0),
    day: Number(raw.day ?? 0),
    primaryCategory: raw.primaryCategory != null ? String(raw.primaryCategory) : null,
    secondaryCategory: raw.secondaryCategory != null ? String(raw.secondaryCategory) : null,
    transactionType: raw.transactionType != null ? String(raw.transactionType) : null,
    inflowAmount: Number(raw.inflowAmountCents ?? 0) / 100,
    outflowAmount: Number(raw.outflowAmountCents ?? 0) / 100,
    currency: String(raw.currency ?? "CNY"),
    account: String(raw.account ?? ""),
    tags: parseTags(raw.tags),
    note: raw.note != null ? String(raw.note) : null,
  };
}

export interface AccountDetailLoaderData {
  uniqueAccounts: string[];
  selectedAccount: string;
  selectedCurrency: "CNY" | "USD" | "HKD";
  availableCurrencies: Array<"CNY" | "USD" | "HKD">;
  dailyBalances: DailyBalance[];
  displayEntries: DisplayEntry[];
  summary: {
    totalIncome: number;
    totalExpense: number;
    initialBalance: number;
    finalBalance: number;
    hasAnchor: boolean;
    transactionCount: number;
  };
}

export async function accountDetailLoader({
  request,
}: {
  request: Request;
}): Promise<AccountDetailLoaderData> {
  const url = new URL(request.url);
  const yearParam = url.searchParams.get("year");
  const accountParam = url.searchParams.get("account");
  const currencyParam = url.searchParams.get("currency");
  const selectedCurrency: "CNY" | "USD" | "HKD" =
    currencyParam === "USD" || currencyParam === "HKD" ? currencyParam : "CNY";

  const metadata = await workerDbClient.getMetadata();
  const availableYears = metadata.years.sort((a, b) => b - a);
  const parsedYear = yearParam ? Number(yearParam) : null;
  let selectedYear: number;
  if (parsedYear && availableYears.includes(parsedYear)) {
    selectedYear = parsedYear;
  } else {
    selectedYear = availableYears[0] ?? new Date().getFullYear();
  }

  const [txResult, trResult, anchorsResult] = await Promise.all([
    workerDbClient.getAllTransactionsByYear(selectedYear),
    workerDbClient.getAllTransfersByYear(selectedYear),
    financeApi.listBalanceAnchors(),
  ]);

  const allTransactions = txResult.transactions.map((raw) =>
    toDomainTransaction(raw as Record<string, unknown>),
  );
  const allTransfers = trResult.transfers.map((raw: unknown) =>
    toDomainTransfer(raw as Record<string, unknown>),
  );
  const currencySet = new Set<"CNY" | "USD" | "HKD">(["CNY"]);
  for (const row of allTransactions) {
    if (row.currency === "CNY" || row.currency === "USD" || row.currency === "HKD")
      currencySet.add(row.currency);
  }
  for (const row of allTransfers) {
    if (row.currency === "CNY" || row.currency === "USD" || row.currency === "HKD")
      currencySet.add(row.currency);
  }
  for (const row of anchorsResult.data) {
    if (row.currency === "CNY" || row.currency === "USD" || row.currency === "HKD")
      currencySet.add(row.currency);
  }
  const availableCurrencies = Array.from(currencySet);

  const transactions = allTransactions.filter((row) => row.currency === selectedCurrency);
  const transfers = allTransfers.filter((row) => row.currency === selectedCurrency);
  const anchors = anchorsResult.data
    .filter((row) => row.currency === selectedCurrency)
    .map((row) => ({
      accountName: row.accountName,
      date: row.date,
      balance: row.balanceCents / 100,
      currency: row.currency,
    }));

  const entries = buildBalanceEntries(transactions, transfers);
  const uniqueAccounts = buildUniqueAccounts(entries);
  const selectedAccount = accountParam ?? uniqueAccounts[0] ?? "";

  const detailData =
    selectedAccount && selectedYear
      ? buildAccountDetailData(entries, selectedAccount, selectedYear, anchors)
      : null;

  const dailyBalances = detailData?.dailyBalances ?? [];
  const displayEntries = detailData?.displayEntries ?? [];
  const summary = detailData?.summary ?? {
    totalIncome: 0,
    totalExpense: 0,
    initialBalance: 0,
    finalBalance: 0,
    hasAnchor: false,
    transactionCount: 0,
  };

  return {
    uniqueAccounts,
    selectedAccount,
    selectedCurrency,
    availableCurrencies,
    dailyBalances,
    displayEntries,
    summary,
  };
}

export default function AccountDetailPage() {
  const {
    uniqueAccounts,
    selectedAccount,
    selectedCurrency,
    availableCurrencies,
    dailyBalances,
    displayEntries,
    summary,
  } = useLoaderData<AccountDetailLoaderData>();

  return (
    <AccountDetailClient
      uniqueAccounts={uniqueAccounts}
      selectedAccount={selectedAccount}
      selectedCurrency={selectedCurrency}
      availableCurrencies={availableCurrencies}
      dailyBalances={dailyBalances}
      displayEntries={displayEntries}
      summary={summary}
    />
  );
}
