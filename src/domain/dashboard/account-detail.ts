import type {
  AccountType,
  AccountTypeConfig,
  BalanceAnchor,
  DomainTransaction,
  DomainTransfer,
} from "../types";

export interface DailyBalance {
  date: string;
  balance: number;
  income: number;
  expense: number;
}

export interface DisplayEntry {
  id: string;
  date: string;
  primaryCategory?: string | undefined;
  secondaryCategory?: string | undefined;
  tertiaryCategory?: string | undefined;
  type: "income" | "expense" | "transfer" | "anchor";
  amount: number;
  balance: number;
  balanceAfter: number;
  note?: string | undefined;
  isAnchor?: boolean | undefined;
}

export interface BalanceEntry {
  id: string;
  date: string;
  year: number;
  month: number;
  day: number;
  account: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  primaryCategory?: string | undefined;
  secondaryCategory?: string | undefined;
  tertiaryCategory?: string | undefined;
  description?: string | undefined;
}

export const buildBalanceEntries = (
  transactions: DomainTransaction[],
  transfers: DomainTransfer[],
): BalanceEntry[] => {
  const entries: BalanceEntry[] = transactions.map((t) => ({
    id: `tx-${t.id}`,
    date: t.date,
    year: t.year,
    month: t.month,
    day: new Date(t.date).getDate(),
    account: t.account,
    type: t.type,
    amount: t.type === "income" ? t.amount : -t.amount,
    primaryCategory: t.primaryCategory,
    secondaryCategory: t.secondaryCategory ?? undefined,
    tertiaryCategory: t.tertiaryCategory,
    description: t.note ?? undefined,
  }));

  for (const t of transfers) {
    const [fromAcc, toAcc] = t.account.split("→").map((s) => s.trim());
    const from = fromAcc || t.account;
    const to = toAcc || t.account;
    const base = {
      date: t.date,
      year: t.year,
      month: t.month,
      day: t.day,
      type: "transfer" as const,
      primaryCategory: t.primaryCategory ?? undefined,
      secondaryCategory: t.secondaryCategory ?? undefined,
      description: t.note ?? undefined,
    };
    if (t.outflowAmount > 0 && from) {
      entries.push({
        ...base,
        id: `tf-from-${t.id}`,
        account: from,
        amount: -t.outflowAmount,
        tertiaryCategory: `转出 → ${to}`,
      });
    }
    if (t.inflowAmount > 0 && to) {
      entries.push({
        ...base,
        id: `tf-to-${t.id}`,
        account: to,
        amount: t.inflowAmount,
        tertiaryCategory: `转入 ← ${from}`,
      });
    }
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date));
};

export const buildUniqueAccounts = (entries: BalanceEntry[]): string[] =>
  Array.from(new Set(entries.map((e) => e.account))).sort();

export const buildAccountType = (
  accountName: string,
  accountTypes?: AccountTypeConfig[],
): AccountType => accountTypes?.find((c) => c.accountName === accountName)?.type ?? "unclassified";

export const buildAccountsByType = (
  accounts: string[],
  accountTypes?: AccountTypeConfig[],
): Record<AccountType, string[]> => {
  const grouped: Record<AccountType, string[]> = {
    debit: [],
    credit: [],
    prepaid: [],
    financial: [],
    unclassified: [],
  };
  for (const acc of accounts) grouped[buildAccountType(acc, accountTypes)].push(acc);
  for (const list of Object.values(grouped)) list.sort();
  return grouped;
};

export const buildAccountDetailData = (
  entries: BalanceEntry[],
  selectedAccount: string,
  selectedYear: number,
  balanceAnchors?: BalanceAnchor[],
) => {
  const empty = {
    dailyBalances: [] as DailyBalance[],
    displayEntries: [] as DisplayEntry[],
    summary: null,
    displayAnchors: [] as BalanceAnchor[],
  };
  if (!selectedAccount) return empty;
  const accountEntries = entries
    .filter((e) => e.account === selectedAccount)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!accountEntries.length) return empty;

  const yearStart = `${selectedYear}-01-01`;
  const yearEnd = `${selectedYear}-12-31`;
  const accountAnchors =
    balanceAnchors
      ?.filter((a) => a.accountName === selectedAccount)
      .sort((a, b) => a.date.localeCompare(b.date)) ?? [];
  const displayAnchors = accountAnchors.filter((a) => a.date >= yearStart && a.date <= yearEnd);
  const startingAnchor = accountAnchors.filter((a) => a.date <= yearStart).pop();
  const startingBalance = startingAnchor?.balance ?? 0;

  let yearAnchors: Array<BalanceAnchor & { isStarting?: boolean }> = [
    ...(startingAnchor ? [{ ...startingAnchor, isStarting: true }] : []),
    ...displayAnchors.map((a) => ({ ...a, isStarting: false })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  if (!yearAnchors.length) {
    yearAnchors = [{ accountName: selectedAccount, date: yearStart, balance: 0, isStarting: true }];
  }

  const balanceMap = new Map<string, DailyBalance>();
  for (const a of displayAnchors) {
    if (!balanceMap.has(a.date)) {
      balanceMap.set(a.date, { date: a.date, balance: a.balance, income: 0, expense: 0 });
    }
  }
  const displayEntries: DisplayEntry[] = [];

  for (let i = 0; i < yearAnchors.length; i++) {
    const cur = yearAnchors[i];
    if (!cur) continue;
    let bal = cur.balance;
    const segStart = cur.isStarting || i === 0 ? yearStart : cur.date;
    const segEnd = yearAnchors[i + 1]?.date ?? yearEnd;

    if (!cur.isStarting && cur.date >= yearStart && cur.date <= yearEnd) {
      displayEntries.push({
        id: `anchor-${cur.date}`,
        date: cur.date,
        primaryCategory: "余额锚点",
        type: "anchor",
        amount: 0,
        balance: cur.balance,
        balanceAfter: cur.balance,
        note: `校准至 ¥${cur.balance.toFixed(2)}`,
        isAnchor: true,
      });
    }

    for (const e of accountEntries) {
      if (e.date < segStart) continue;
      if (e.date > segEnd) break;
      if (!cur.isStarting && e.date === cur.date) continue;

      let day = balanceMap.get(e.date);
      if (!day) {
        day = { date: e.date, balance: bal, income: 0, expense: 0 };
        balanceMap.set(e.date, day);
      }
      bal += e.amount;
      if (e.type === "income") day.income += Math.abs(e.amount);
      else if (e.type === "expense") day.expense += Math.abs(e.amount);
      day.balance = bal;

      displayEntries.push({
        id: e.id,
        date: e.date,
        primaryCategory: e.primaryCategory,
        secondaryCategory: e.secondaryCategory,
        tertiaryCategory: e.tertiaryCategory,
        type: e.type,
        amount: e.type === "transfer" ? e.amount : Math.abs(e.amount),
        balance: bal,
        balanceAfter: bal,
        note: e.description,
      });
    }
  }

  const dailyBalances = Array.from(balanceMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  displayEntries.sort(
    (a, b) => a.date.localeCompare(b.date) || Number(!!b.isAnchor) - Number(!!a.isAnchor),
  );

  const yearEntries = accountEntries.filter((e) => e.year === selectedYear);
  const sum = (t: "income" | "expense") =>
    yearEntries.filter((e) => e.type === t).reduce((s, e) => s + Math.abs(e.amount), 0);

  return {
    dailyBalances,
    displayEntries,
    displayAnchors,
    summary: {
      totalIncome: sum("income"),
      totalExpense: sum("expense"),
      transactionCount: displayEntries.length,
      initialBalance: startingBalance,
      finalBalance: displayEntries[displayEntries.length - 1]?.balance ?? startingBalance,
      hasAnchor: !!startingAnchor,
    },
  };
};

const TYPE_LABELS = { income: "收入", expense: "支出", transfer: "转账", anchor: "锚点" } as const;

export const sortDisplayEntries = (
  entries: DisplayEntry[],
  sortColumn: keyof DisplayEntry,
  sortDirection: "asc" | "desc",
): DisplayEntry[] => {
  if (!entries.length) return [];
  const dir = sortDirection === "asc" ? 1 : -1;
  return [...entries].sort((a, b) => {
    if (a.isAnchor && b.isAnchor) return a.date.localeCompare(b.date);
    if (a.isAnchor) return -1;
    if (b.isAnchor) return 1;
    const pick = (e: DisplayEntry): string | number =>
      sortColumn === "type"
        ? TYPE_LABELS[e.type]
        : sortColumn === "primaryCategory"
          ? (e.primaryCategory ?? "")
          : (e[sortColumn] as string | number);
    const av = pick(a);
    const bv = pick(b);
    return av < bv ? -dir : av > bv ? dir : 0;
  });
};
