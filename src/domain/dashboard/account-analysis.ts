import type { AccountType, AccountTypeConfig, DomainTransaction } from "../types";

export interface AccountSummary {
  name: string;
  income: number;
  expense: number;
  balance: number;
  transactionCount: number;
  categories: Map<string, number>;
}

export interface AccountGroup {
  prefix: string;
  accounts: AccountSummary[];
  totalIncome: number;
  totalExpense: number;
  totalBalance: number;
  totalTransactions: number;
  accountType?: AccountType;
}

export type GroupByType = "prefix" | "type";

export const getAccountPrefix = (accountName: string): string => {
  const i = accountName.indexOf("-");
  return i > 0 ? accountName.slice(0, i).trim() : accountName;
};

export const buildAccountData = (transactions: DomainTransaction[]): AccountSummary[] => {
  const map = new Map<string, AccountSummary>();
  for (const t of transactions) {
    let acc = map.get(t.account);
    if (!acc) {
      acc = {
        name: t.account,
        income: 0,
        expense: 0,
        balance: 0,
        transactionCount: 0,
        categories: new Map(),
      };
      map.set(t.account, acc);
    }
    acc.transactionCount += 1;
    if (t.type === "income") acc.income += t.amount;
    else acc.expense += t.amount;
    acc.balance = acc.income - acc.expense;
    const key = `${t.type}-${t.primaryCategory}`;
    acc.categories.set(key, (acc.categories.get(key) ?? 0) + t.amount);
  }
  return Array.from(map.values()).sort((a, b) => b.income + b.expense - (a.income + a.expense));
};

export const buildAccountGroups = (
  accountData: AccountSummary[],
  groupBy: GroupByType,
  accountTypes?: AccountTypeConfig[],
): AccountGroup[] => {
  const typeByAccount = new Map(accountTypes?.map((c) => [c.accountName, c.type]));
  const map = new Map<string, AccountGroup>();

  for (const acc of accountData) {
    const key =
      groupBy === "type"
        ? (typeByAccount.get(acc.name) ?? "unclassified")
        : getAccountPrefix(acc.name);
    let group = map.get(key);
    if (!group) {
      group = {
        prefix: key,
        accounts: [],
        totalIncome: 0,
        totalExpense: 0,
        totalBalance: 0,
        totalTransactions: 0,
        ...(groupBy === "type" ? { accountType: key as AccountType } : {}),
      };
      map.set(key, group);
    }
    group.accounts.push(acc);
    group.totalIncome += acc.income;
    group.totalExpense += acc.expense;
    group.totalBalance += acc.balance;
    group.totalTransactions += acc.transactionCount;
  }

  return Array.from(map.values()).sort(
    (a, b) => b.totalIncome + b.totalExpense - (a.totalIncome + a.totalExpense),
  );
};

export const buildChartData = (accountData: AccountSummary[]) =>
  accountData.map(({ name, income, expense, balance }) => ({ name, income, expense, balance }));

export const buildPieData = (accountData: AccountSummary[], threshold = 5) => {
  const total = accountData.reduce((s, a) => s + a.income + a.expense, 0);
  if (total <= 0) return [];
  const result: Array<{ name: string; value: number; percentage: number }> = [];
  let others = 0;
  for (const acc of accountData) {
    const value = acc.income + acc.expense;
    const pct = (value / total) * 100;
    if (pct >= threshold) result.push({ name: acc.name, value, percentage: pct });
    else others += value;
  }
  if (others > 0) result.push({ name: "其他", value: others, percentage: (others / total) * 100 });
  return result;
};

export const buildAccountSummaryStats = (
  accountData: AccountSummary[],
  transactions: DomainTransaction[],
) => ({
  accountCount: accountData.length,
  totalTransactions: transactions.length,
  totalFlow: transactions.reduce((s, t) => s + t.amount, 0),
  totalIncome: accountData.reduce((s, a) => s + a.income, 0),
  totalExpense: accountData.reduce((s, a) => s + a.expense, 0),
});
