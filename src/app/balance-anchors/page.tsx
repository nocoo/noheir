import { useLoaderData } from "react-router";
import type { AccountBalanceItem } from "@/domain/api-contract";
import { mergeAccountNames } from "@/domain/settings/account-types";
import type { BalanceAnchor } from "@/domain/types";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { workerDbClient } from "@/lib/worker-db-client";
import { BalanceAnchorsClient } from "./balance-anchors-client";

export interface BalanceAnchorsLoaderData {
  accounts: string[];
  revision: number;
  anchors: BalanceAnchor[];
  balances: AccountBalanceItem[];
  asOf: string;
}

export async function balanceAnchorsLoader(): Promise<BalanceAnchorsLoaderData> {
  const asOf = getLocalDateString();
  const [metadata, settingsResult, balancesResult] = await Promise.all([
    workerDbClient.getMetadata(),
    financeApi.listBalanceAnchors(),
    financeApi.getAccountBalances(asOf, { includeArchived: false }),
  ]);
  const revision = settingsResult.meta.dataRevision;
  if (revision === undefined) throw new Error("Missing financial data revision");

  return {
    accounts: mergeAccountNames(metadata.accounts, [], settingsResult.data),
    anchors: settingsResult.data.map(({ accountName, date, balanceCents, currency }) => ({
      accountName,
      date,
      balance: balanceCents / 100,
      currency,
    })),
    revision,
    balances: balancesResult.data,
    asOf,
  };
}

export default function BalanceAnchorsPage() {
  const d = useLoaderData<BalanceAnchorsLoaderData>();
  return (
    <BalanceAnchorsClient
      revision={d.revision}
      accounts={d.accounts}
      initialAnchors={d.anchors}
      balances={d.balances}
      asOf={d.asOf}
    />
  );
}
