import { useLoaderData } from "react-router";
import type { AccountBalanceItem, BalanceSheetCurrencySummary } from "@/domain/api-contract";
import {
  type AccountSummary,
  buildAccountGroups,
  buildChartData,
  buildPieData,
} from "@/domain/dashboard/account-analysis";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";
import { AccountAnalysisClient } from "./account-analysis-client";

type SerializedAcc = {
  name: string;
  income: number;
  expense: number;
  balance: number;
  transactionCount: number;
};

export interface AccountLoaderData {
  serializedAccounts: SerializedAcc[];
  serializedGroups: Array<{
    prefix: string;
    totalIncome: number;
    totalExpense: number;
    totalBalance: number;
    totalTransactions: number;
    accountType?: import("@/domain/types").AccountType | undefined;
    accounts: SerializedAcc[];
  }>;
  chartData: ReturnType<typeof buildChartData>;
  pieData: ReturnType<typeof buildPieData>;
  summaryStats: {
    accountCount: number;
    totalTransactions: number;
    totalFlow: number;
    totalIncome: number;
    totalExpense: number;
  };
  balanceSheet: BalanceSheetCurrencySummary[];
  archivedAccounts: AccountBalanceItem[];
  asOf: string;
}

const stripCategories = ({
  name,
  income,
  expense,
  balance,
  transactionCount,
}: AccountSummary): SerializedAcc => ({
  name,
  income,
  expense,
  balance,
  transactionCount,
});

export async function accountLoader({ request }: { request: Request }): Promise<AccountLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const asOf = getLocalDateString();
  const [accountSummary, balanceSheetResult, allBalancesResult] = await Promise.all([
    workerDbClient.getAccountSummary(selectedYear, "CNY"),
    financeApi.getBalanceSheet(asOf),
    financeApi.getAccountBalances(asOf, { includeArchived: true }),
  ]);

  let totalTransactions = 0;
  let totalFlow = 0;
  const accountMap = new Map<string, AccountSummary>();
  for (const row of accountSummary.accounts) {
    let acc = accountMap.get(row.account);
    if (!acc) {
      acc = {
        name: row.account,
        income: 0,
        expense: 0,
        balance: 0,
        transactionCount: 0,
        categories: new Map(),
      };
      accountMap.set(row.account, acc);
    }
    const amount = row.total / 100;
    if (row.type === "income") acc.income += amount;
    else acc.expense += amount;
    acc.balance = acc.income - acc.expense;
    acc.transactionCount += row.count;
    totalTransactions += row.count;
    totalFlow += amount;
  }

  const accountData = Array.from(accountMap.values()).sort(
    (a, b) => b.income + b.expense - (a.income + a.expense),
  );
  const accountGroups = buildAccountGroups(accountData, "prefix");

  return {
    serializedAccounts: accountData.map(stripCategories),
    serializedGroups: accountGroups.map((g) => ({
      prefix: g.prefix,
      totalIncome: g.totalIncome,
      totalExpense: g.totalExpense,
      totalBalance: g.totalBalance,
      totalTransactions: g.totalTransactions,
      accountType: g.accountType,
      accounts: g.accounts.map(stripCategories),
    })),
    chartData: buildChartData(accountData),
    pieData: buildPieData(accountData),
    summaryStats: {
      accountCount: accountData.length,
      totalTransactions,
      totalFlow,
      totalIncome: accountData.reduce((s, a) => s + a.income, 0),
      totalExpense: accountData.reduce((s, a) => s + a.expense, 0),
    },
    balanceSheet: balanceSheetResult.data,
    archivedAccounts: allBalancesResult.data.filter((item) => item.accountStatus === "archived"),
    asOf,
  };
}

export default function AccountPage() {
  const d = useLoaderData<AccountLoaderData>();
  return (
    <AccountAnalysisClient
      accounts={d.serializedAccounts}
      accountGroups={d.serializedGroups}
      chartData={d.chartData}
      pieData={d.pieData}
      summaryStats={d.summaryStats}
      balanceSheet={d.balanceSheet}
      archivedAccounts={d.archivedAccounts}
      asOf={d.asOf}
    />
  );
}
