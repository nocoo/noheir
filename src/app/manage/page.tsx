import { useLoaderData } from "react-router";
import { buildDataHealthMetrics, buildDataSummary } from "@/domain/data-management";
import { toDomainTransaction, toDomainTransfer } from "@/lib/transaction-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { ManageClient } from "./manage-client";

export interface ManageLoaderData {
  dataSummary: ReturnType<typeof buildDataSummary>;
  healthMetrics: ReturnType<typeof buildDataHealthMetrics>;
}

export async function manageLoader(): Promise<ManageLoaderData> {
  const metadata = await workerDbClient.getMetadata();
  const perYear = await Promise.all(
    metadata.years.map(async (year) => {
      const [tx, tr] = await Promise.all([
        workerDbClient.getAllTransactionsByYear(year),
        workerDbClient.getAllTransfersByYear(year),
      ]);
      return {
        txs: tx.transactions.map((r) => toDomainTransaction(r as Record<string, unknown>)),
        trs: tr.transfers.map((r) => toDomainTransfer(r as Record<string, unknown>)),
      };
    }),
  );
  const allTxs = perYear.flatMap((y) => y.txs);
  const allTrs = perYear.flatMap((y) => y.trs);
  return {
    dataSummary: buildDataSummary(allTxs, allTrs),
    healthMetrics: buildDataHealthMetrics(allTxs),
  };
}

export default function ManagePage() {
  return <ManageClient {...useLoaderData<ManageLoaderData>()} />;
}
