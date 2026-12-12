import type { BalanceAnchor } from "../types";

type TransactionLike = {
  account: string;
  fullDate?: string;
  date?: string;
  income?: number;
  expense?: number;
};

type DifferenceLevel = "none" | "info" | "warning" | "error" | null;

export const groupAnchorsByAccount = (anchors: BalanceAnchor[]) => {
  const grouped: Record<string, BalanceAnchor[]> = {};
  for (const anchor of anchors) {
    const list = grouped[anchor.accountName] ?? [];
    list.push(anchor);
    grouped[anchor.accountName] = list;
  }
  for (const list of Object.values(grouped)) list.sort((a, b) => b.date.localeCompare(a.date));
  return grouped;
};

export const getDifferenceLevel = (difference: number | null): DifferenceLevel => {
  if (difference === null) return null;
  if (difference < 1) return "none";
  if (difference < 100) return "info";
  if (difference < 1000) return "warning";
  return "error";
};

function replayBalance(
  account: string,
  targetDate: string,
  anchors: BalanceAnchor[],
  transactions: TransactionLike[],
  includeTargetAnchor: boolean,
): number {
  const prev = anchors
    .filter(
      (a) =>
        a.accountName === account &&
        (includeTargetAnchor ? a.date <= targetDate : a.date < targetDate),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const base = prev[prev.length - 1];
  let balance = base?.balance ?? 0;
  const baseDate = base?.date ?? "2000-01-01";
  for (const t of transactions) {
    if (t.account !== account) continue;
    const txDate = t.fullDate ?? t.date ?? "";
    if (!txDate || txDate <= baseDate || txDate > targetDate) continue;
    balance += (t.income ?? 0) - (t.expense ?? 0);
  }
  return balance;
}

export const calculateBalanceAtDate = ({
  account,
  date,
  anchors,
  transactions,
  inputBalance,
}: {
  account: string;
  date: string;
  anchors: BalanceAnchor[];
  transactions: TransactionLike[];
  inputBalance?: number | null;
}) => {
  if (!account || !date) {
    return { calculatedBalance: null, balanceDifference: null, differenceLevel: null } as const;
  }
  const calculatedBalance = replayBalance(account, date, anchors, transactions, true);
  const balanceDifference =
    inputBalance != null ? Math.abs(inputBalance - calculatedBalance) : null;
  return {
    calculatedBalance,
    balanceDifference,
    differenceLevel: getDifferenceLevel(balanceDifference),
  } as const;
};

export const calculateAnchorDifferences = ({
  anchorsByAccount,
  anchors,
  transactions,
}: {
  anchorsByAccount: Record<string, BalanceAnchor[]>;
  anchors: BalanceAnchor[];
  transactions: TransactionLike[];
}) => {
  const differences: Record<string, number> = {};
  for (const [account, list] of Object.entries(anchorsByAccount)) {
    for (const anchor of list) {
      const calc = replayBalance(account, anchor.date, anchors, transactions, false);
      differences[`${account}-${anchor.date}`] = Math.abs(anchor.balance - calc);
    }
  }
  return differences;
};
