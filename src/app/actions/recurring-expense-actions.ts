import { type ActionResult, runAction } from "@/lib/action-result";
import {
  recurringExpenseInputSchema,
  recurringExpenseUpdateSchema,
} from "@/lib/recurring-expense/rule-types";
import { type RecurringExpenseUpdatePayload, workerDbClient } from "@/lib/worker-db-client";

export async function createRecurringExpense(data: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = recurringExpenseInputSchema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  const { amount, ...rest } = parsed.data;
  return runAction(
    async () => ({
      id: (
        await workerDbClient.createRecurringExpense({
          ...rest,
          amountCents: Math.round(amount * 100),
        })
      ).rule.id,
    }),
    "Failed to create recurring expense",
  );
}

export async function updateRecurringExpense(
  id: string,
  data: unknown,
  version: number | undefined,
): Promise<ActionResult> {
  const parsed = recurringExpenseUpdateSchema.safeParse(data);
  if (!parsed.success)
    return { success: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  const { amount, ...rest } = parsed.data;
  const payload: RecurringExpenseUpdatePayload = {
    ...rest,
    ...(amount != null ? { amountCents: Math.round(amount * 100) } : {}),
  };
  return runAction(async () => {
    await workerDbClient.updateRecurringExpense(id, payload, version);
  }, "Failed to update recurring expense");
}

export const deleteRecurringExpense = (
  id: string,
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.deleteRecurringExpense(id, version);
  }, "Failed to delete recurring expense");
