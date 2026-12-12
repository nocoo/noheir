import { type ActionResult, runAction } from "@/lib/action-result";
import { categoryInputSchema } from "@/lib/recurring-expense/rule-types";
import { WorkerDbError, workerDbClient } from "@/lib/worker-db-client";

async function runCategoryAction<T>(
  op: () => Promise<T>,
  fallback: string,
): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await op() };
  } catch (err) {
    if (err instanceof WorkerDbError && err.statusCode === 409)
      return { success: false, error: "分类名已存在" };
    return { success: false, error: err instanceof Error ? err.message : fallback };
  }
}

export async function createExpenseCategory(data: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = categoryInputSchema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  return runCategoryAction(
    async () => ({ id: (await workerDbClient.createExpenseCategory(parsed.data)).category.id }),
    "Failed to create category",
  );
}

export async function updateExpenseCategory(
  id: string,
  data: unknown,
  version: number | undefined,
): Promise<ActionResult> {
  const parsed = categoryInputSchema.partial().safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  return runCategoryAction(async () => {
    await workerDbClient.updateExpenseCategory(id, parsed.data, version);
  }, "Failed to update category");
}

export const deleteExpenseCategory = (
  id: string,
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.deleteExpenseCategory(id, version);
  }, "Failed to delete category");
