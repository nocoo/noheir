import { type ActionResult, definedEntries, runAction } from "@/lib/action-result";
import { workerDbClient } from "@/lib/worker-db-client";

export const createUnit = (data: {
  unitCode: string;
  amount: number;
  currency: string;
  status: string;
  strategy: string;
  tactics: string;
  productId?: string;
  startDate?: string;
  note?: string;
}): Promise<ActionResult<{ id: string }>> =>
  runAction(async () => {
    const { amount, productId, startDate, note, ...rest } = data;
    const res = await workerDbClient.createUnit({
      ...rest,
      amountCents: Math.round(amount * 100),
      ...(productId ? { productId } : {}),
      ...(startDate ? { startDate } : {}),
      ...(note ? { note } : {}),
    });
    return { id: String((res.unit as Record<string, unknown>).id) };
  }, "Failed to create unit");

export const updateUnit = (
  id: string,
  data: {
    unitCode?: string;
    amount?: number;
    currency?: string;
    status?: string;
    strategy?: string;
    tactics?: string;
    productId?: string | null;
    startDate?: string | null;
    note?: string | null;
  },
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    const { amount, ...rest } = data;
    await workerDbClient.updateUnit(
      id,
      definedEntries({
        ...rest,
        amountCents: amount !== undefined ? Math.round(amount * 100) : undefined,
      }),
      version,
    );
  }, "Failed to update unit");

export const deleteUnit = (id: string, version: number | undefined): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.deleteUnit(id, version);
  }, "Failed to delete unit");
