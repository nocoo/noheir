import { type ActionResult, definedEntries, runAction } from "@/lib/action-result";
import { workerDbClient } from "@/lib/worker-db-client";

type ProductFields = {
  name?: string;
  code?: string | null;
  channel?: string | null;
  category?: string | null;
  currency?: string;
  lockPeriodDays?: number | null;
  openDays?: number | null;
  cycleDays?: number | null;
  annualReturnRate?: number | null;
  isArchived?: boolean;
};

export const createProduct = (
  data: ProductFields & { name: string },
): Promise<ActionResult<{ id: string }>> =>
  runAction(async () => {
    const res = await workerDbClient.createProduct({
      ...definedEntries({
        name: data.name,
        code: data.code ?? undefined,
        channel: data.channel ?? undefined,
        category: data.category ?? undefined,
        lockPeriodDays: data.lockPeriodDays ?? undefined,
        openDays: data.openDays ?? undefined,
        cycleDays: data.cycleDays ?? undefined,
        annualReturnRate: data.annualReturnRate ?? undefined,
      }),
      currency: data.currency || "CNY",
      isArchived: data.isArchived ?? false,
    });
    return { id: String((res.product as Record<string, unknown>).id) };
  }, "Failed to create product");

export const updateProduct = (
  id: string,
  data: ProductFields,
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.updateProduct(id, definedEntries(data), version);
  }, "Failed to update product");

export const deleteProduct = (id: string, version: number | undefined): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.deleteProduct(id, version);
  }, "Failed to delete product");
