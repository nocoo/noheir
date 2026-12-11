import type { AccountType, AccountTypeConfig } from "../types";

export const getUniqueAccounts = (transactions: Array<{ account: string }>) => {
  const accounts = new Set(transactions.map((t) => t.account));
  return Array.from(accounts).sort();
};

export const mergeAccountNames = (
  metadataAccounts: string[],
  classifications: Array<{ accountName: string }>,
  anchors: Array<{ accountName: string }> = [],
): string[] => {
  const set = new Set<string>(metadataAccounts);
  for (const item of classifications) set.add(item.accountName);
  for (const item of anchors) set.add(item.accountName);
  return Array.from(set).sort();
};

export const updateAccountConfig = (
  accountTypes: AccountTypeConfig[],
  accountName: string,
  patch: Partial<Omit<AccountTypeConfig, "accountName">>,
): AccountTypeConfig[] => {
  const existingIndex = accountTypes.findIndex((acc) => acc.accountName === accountName);
  const next = [...accountTypes];
  if (existingIndex >= 0) {
    const existing = next[existingIndex] as AccountTypeConfig;
    next[existingIndex] = { ...existing, ...patch, accountName };
  } else {
    next.push({
      accountName,
      type: "unclassified",
      status: "active",
      includeInNetWorth: true,
      isUnitMirrored: false,
      ...patch,
    });
  }
  return next;
};

export const buildAccountTypesUpdate = (
  accountTypes: AccountTypeConfig[],
  accountName: string,
  type: AccountType,
) => updateAccountConfig(accountTypes, accountName, { type });

export const applyBatchAccountTypes = (
  accountTypes: AccountTypeConfig[],
  accounts: string[],
  type: AccountType,
) => {
  let next = [...accountTypes];

  accounts.forEach((accountName) => {
    next = buildAccountTypesUpdate(next, accountName, type);
  });

  return next;
};

export const groupAccountsByType = (accounts: string[], accountTypes: AccountTypeConfig[]) => {
  const grouped: Record<AccountType, string[]> = {
    debit: [],
    credit: [],
    prepaid: [],
    financial: [],
    unclassified: [],
  };

  accounts.forEach((account) => {
    const config = accountTypes.find((acc) => acc.accountName === account);
    if (config?.status === "archived") return;
    const type = config?.type ?? "unclassified";
    grouped[type].push(account);
  });

  return grouped;
};
