import { useLoaderData } from "react-router";
import {
  buildAccountDetailData,
  buildBalanceEntries,
  buildUniqueAccounts,
  type DailyBalance,
  type DisplayEntry,
} from "@/domain/dashboard/account-detail";
import { financeApi } from "@/lib/finance-api";
import { toDomainTransaction, toDomainTransfer } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";
import { AccountDetailClient } from "./account-detail-client";

type SupportedCurrency = "CNY" | "USD" | "HKD";

export interface AccountDetailLoaderData {
  uniqueAccounts: string[];
  selectedAccount: string;
  selectedCurrency: SupportedCurrency;
  availableCurrencies: SupportedCurrency[];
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

const isCurrency = (v: string): v is SupportedCurrency => v === "CNY" || v === "USD" || v === "HKD";

export async function accountDetailLoader({
  request,
}: {
  request: Request;
}): Promise<AccountDetailLoaderData> {
  const url = new URL(request.url);
  const accountParam = url.searchParams.get("account");
  const curParam = url.searchParams.get("currency") ?? "";
  const selectedCurrency: SupportedCurrency = isCurrency(curParam) ? curParam : "CNY";
  const { selectedYear } = await resolveSelectedYear(request);

  const [txResult, trResult, anchorsResult] = await Promise.all([
    workerDbClient.getAllTransactionsByYear(selectedYear),
    workerDbClient.getAllTransfersByYear(selectedYear),
    financeApi.listBalanceAnchors(),
  ]);

  const allTxs = txResult.transactions.map((r) =>
    toDomainTransaction(r as Record<string, unknown>),
  );
  const allTrs = trResult.transfers.map((r) => toDomainTransfer(r as Record<string, unknown>));
  const currencies = new Set<SupportedCurrency>(["CNY"]);
  for (const row of [...allTxs, ...allTrs, ...anchorsResult.data]) {
    if (isCurrency(row.currency)) currencies.add(row.currency);
  }

  const anchors = anchorsResult.data
    .filter((r) => r.currency === selectedCurrency)
    .map((r) => ({
      accountName: r.accountName,
      date: r.date,
      balance: r.balanceCents / 100,
      currency: r.currency,
    }));

  const entries = buildBalanceEntries(
    allTxs.filter((r) => r.currency === selectedCurrency),
    allTrs.filter((r) => r.currency === selectedCurrency),
  );
  const uniqueAccounts = buildUniqueAccounts(entries);
  const selectedAccount = accountParam ?? uniqueAccounts[0] ?? "";
  const detail =
    selectedAccount && selectedYear
      ? buildAccountDetailData(entries, selectedAccount, selectedYear, anchors)
      : null;

  return {
    uniqueAccounts,
    selectedAccount,
    selectedCurrency,
    availableCurrencies: Array.from(currencies),
    dailyBalances: detail?.dailyBalances ?? [],
    displayEntries: detail?.displayEntries ?? [],
    summary: detail?.summary ?? {
      totalIncome: 0,
      totalExpense: 0,
      initialBalance: 0,
      finalBalance: 0,
      hasAnchor: false,
      transactionCount: 0,
    },
  };
}

export default function AccountDetailPage() {
  return <AccountDetailClient {...useLoaderData<AccountDetailLoaderData>()} />;
}
