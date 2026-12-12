import { useLoaderData } from "react-router";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";
import { CategorySettingsClient } from "./category-settings-client";

export interface CategorySettingsLoaderData {
  incomeCategories: string[];
  version: number;
  expenseCategories: string[];
  activeIncomeCategories: string[];
  fixedExpenseCategories: string[];
}

const leafNames = (cats: Array<{ tertiary_category: string }>) =>
  Array.from(new Set(cats.map((c) => c.tertiary_category).filter(Boolean))).sort();

export async function categorySettingsLoader(): Promise<CategorySettingsLoaderData> {
  const metadata = await workerDbClient.getMetadata();
  const year = [...metadata.years].sort((a, b) => b - a)[0] ?? new Date().getFullYear();
  const [inc, exp, pref] = await Promise.all([
    workerDbClient.getCategorySummary(year, undefined, "income"),
    workerDbClient.getCategorySummary(year, undefined, "expense"),
    financeApi.getFinancialPreferences(),
  ]);
  return {
    version: pref.data.version,
    incomeCategories: leafNames(inc.categories),
    expenseCategories: leafNames(exp.categories),
    activeIncomeCategories: pref.data.activeIncomeCategories,
    fixedExpenseCategories: pref.data.fixedExpenseCategories,
  };
}

export default function CategorySettingsPage() {
  return <CategorySettingsClient {...useLoaderData<CategorySettingsLoaderData>()} />;
}
