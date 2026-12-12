import { useLoaderData } from "react-router";
import { incomeLoader, TransactionAnalysisView } from "../income/page";

export const expenseLoader = incomeLoader;

export default function ExpensePage() {
  return (
    <TransactionAnalysisView
      type="expense"
      transactions={useLoaderData<typeof expenseLoader>().transactions}
    />
  );
}
