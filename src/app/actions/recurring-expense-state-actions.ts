import { type ActionResult, runAction } from "@/lib/action-result";
import { workerDbClient } from "@/lib/worker-db-client";

const transition = (
  id: string,
  action: "pause" | "resume" | "end",
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.transitionRecurringExpense(id, action, version);
  }, `Failed to ${action} recurring expense`);

export const pauseRecurringExpense = (id: string, version: number | undefined) =>
  transition(id, "pause", version);
export const resumeRecurringExpense = (id: string, version: number | undefined) =>
  transition(id, "resume", version);
export const endRecurringExpense = (id: string, version: number | undefined) =>
  transition(id, "end", version);
