import { type ActionResult, runAction } from "@/lib/action-result";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";

interface BackupData {
  transactions: unknown[];
  transfers: unknown[];
  products: unknown[];
  units: unknown[];
  settings: unknown | null;
  exported_at: string;
}

export const exportBackup = (): Promise<ActionResult<BackupData>> =>
  runAction(() => workerDbClient.exportData(), "Failed to export backup");

export const restoreBackup = (data: {
  transactions: unknown[];
  transfers: unknown[];
}): Promise<ActionResult<{ transactions: number; transfers: number }>> =>
  runAction(async () => {
    const res = await workerDbClient.importData(data);
    return { transactions: res.transactions_imported, transfers: res.transfers_imported };
  }, "Failed to restore backup");

export const clearAllData = (): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.importData({ transactions: [], transfers: [] });
    const { units } = await workerDbClient.listUnits();
    for (const raw of units) {
      const u = raw as Record<string, unknown>;
      await workerDbClient.deleteUnit(String(u.id), Number(u.version));
    }
    const { products } = await workerDbClient.listProducts({ includeArchived: true });
    for (const raw of products) {
      const p = raw as Record<string, unknown>;
      await workerDbClient.deleteProduct(String(p.id), Number(p.version));
    }
    const classifications = await financeApi.listAccountClassifications();
    if (classifications.meta.dataRevision === undefined)
      throw new Error("Missing financial data revision");
    await financeApi.replaceAccountClassifications([], classifications.meta.dataRevision);
    const anchors = await financeApi.listBalanceAnchors();
    if (anchors.meta.dataRevision === undefined) throw new Error("Missing financial data revision");
    await financeApi.replaceBalanceAnchors([], anchors.meta.dataRevision);
    const preferences = await financeApi.getFinancialPreferences();
    await financeApi.resetFinancialPreferences(preferences.data.version);
  }, "Failed to clear data");
