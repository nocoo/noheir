import { useLoaderData } from "react-router";
import {
  buildAverageMonthly,
  buildFilteredTransactions,
  buildMonthlyFiltered,
  buildTopTransactions,
  buildTotalAmount,
  buildTransactionLabels,
} from "@/domain/dashboard/transaction-analysis";
import type { DomainTransaction } from "@/domain/types";
import { buildAccountData, buildCategoryData } from "@/lib/category-builders";
import { buildMonthlyData } from "@/lib/transaction-mappers";
import { loadCnyTransactions, resolveSelectedYear } from "../loader-helpers";
import { TransactionAnalysisClient } from "../transaction-analysis-client";

export interface IncomeLoaderData {
  transactions: DomainTransaction[];
  selectedYear: number;
}

export async function incomeLoader({ request }: { request: Request }): Promise<IncomeLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  return { transactions: await loadCnyTransactions(selectedYear), selectedYear };
}

export function TransactionAnalysisView({
  type,
  transactions,
}: {
  type: "income" | "expense";
  transactions: DomainTransaction[];
}) {
  const filtered = buildFilteredTransactions(transactions, type);
  const totalAmount = buildTotalAmount(filtered);
  const monthlyData = buildMonthlyData(transactions);
  const avgMonthly = buildAverageMonthly(buildMonthlyFiltered(monthlyData, type), type);
  const { chartData, detailList } = buildCategoryData(filtered, totalAmount);

  return (
    <TransactionAnalysisClient
      type={type}
      totalAmount={totalAmount}
      avgMonthly={avgMonthly}
      transactionCount={filtered.length}
      monthlyData={monthlyData}
      chartData={chartData}
      detailList={detailList}
      accountData={buildAccountData(filtered, totalAmount, 10)}
      topTransactions={buildTopTransactions(filtered, 50).map((t) => ({
        id: t.id,
        date: t.date,
        primaryCategory: t.primaryCategory,
        secondaryCategory: t.secondaryCategory,
        tertiaryCategory: t.tertiaryCategory,
        account: t.account,
        description: t.note,
        amount: t.amount,
      }))}
      labels={buildTransactionLabels(type)}
    />
  );
}

export default function IncomePage() {
  const { transactions } = useLoaderData<IncomeLoaderData>();
  return <TransactionAnalysisView type="income" transactions={transactions} />;
}
