import { useLoaderData } from "react-router";
import type { DomainTransaction } from "@/domain/types";
import { incomeLoader, TransactionAnalysisView } from "../income/page";

export interface ExpenseLoaderData {
  transactions: DomainTransaction[];
  selectedYear: number;
}

export const expenseLoader = incomeLoader;

export default function ExpensePage() {
  const { transactions } = useLoaderData<ExpenseLoaderData>();
  return <TransactionAnalysisView type="expense" transactions={transactions} />;
}
