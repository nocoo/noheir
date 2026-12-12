import { type ActionResult, runAction } from "@/lib/action-result";
import { workerDbClient } from "@/lib/worker-db-client";

export const countTransactionsByYear = (year: number): Promise<ActionResult<{ count: number }>> =>
  runAction(() => workerDbClient.countTransactionsByYear(year), "Failed to count transactions");

export const deleteAndImportTransactions = (
  rows: Record<string, unknown>[],
  year: number,
): Promise<ActionResult<{ imported: number }>> =>
  rows.length === 0
    ? Promise.resolve({ success: false, error: "No valid transactions to import" })
    : runAction(
        async () => ({ imported: (await workerDbClient.importTransactions(year, rows)).imported }),
        "Failed to import transactions",
      );

export const countTransfersByYear = (year: number): Promise<ActionResult<{ count: number }>> =>
  runAction(() => workerDbClient.countTransfersByYear(year), "Failed to count transfers");

export const deleteAndImportTransfers = (
  rows: Record<string, unknown>[],
  year: number,
): Promise<ActionResult<{ imported: number }>> =>
  rows.length === 0
    ? Promise.resolve({ success: false, error: "No valid transfers to import" })
    : runAction(
        async () => ({ imported: (await workerDbClient.importTransfers(year, rows)).imported }),
        "Failed to import transfers",
      );
