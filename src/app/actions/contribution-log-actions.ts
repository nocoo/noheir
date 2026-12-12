import type { DomainContributionLog, ExpectedUnitSnapshot } from "@/domain/types";
import { type ActionResult, definedEntries, runAction } from "@/lib/action-result";
import { toDomainContributionLog } from "@/lib/capital-mappers";
import { workerDbClient } from "@/lib/worker-db-client";

const toCents = (v: number | null | undefined) => (v == null ? v : Math.round(v * 100));

export const createContributionLog = (data: {
  unitId: string;
  productId?: string | null;
  productName?: string | null;
  operationType: string;
  amount: number;
  balanceAfter?: number | null;
  pnl?: number | null;
  operationDate: string;
  source?: string;
  note?: string | null;
}): Promise<ActionResult<{ id: string }>> =>
  runAction(async () => {
    const res = await workerDbClient.createContributionLog({
      unitId: data.unitId,
      operationType: data.operationType,
      amountCents: Math.round(data.amount * 100),
      operationDate: data.operationDate,
      ...(data.productId != null ? { productId: data.productId } : {}),
      ...(data.productName != null ? { productName: data.productName } : {}),
      ...(data.balanceAfter != null
        ? { balanceAfterCents: Math.round(data.balanceAfter * 100) }
        : {}),
      ...(data.pnl != null ? { pnlCents: Math.round(data.pnl * 100) } : {}),
      ...(data.source ? { source: data.source } : {}),
      ...(data.note != null ? { note: data.note } : {}),
    });
    return { id: String((res.log as Record<string, unknown>).id) };
  }, "Failed to create contribution log");

export const updateContributionLog = (
  id: string,
  data: {
    operationType?: string;
    amount?: number;
    balanceAfter?: number | null;
    pnl?: number | null;
    operationDate?: string;
    note?: string | null;
  },
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    const { amount, balanceAfter, pnl, ...rest } = data;
    await workerDbClient.updateContributionLog(
      id,
      definedEntries({
        ...rest,
        amountCents: amount !== undefined ? Math.round(amount * 100) : undefined,
        balanceAfterCents: balanceAfter !== undefined ? toCents(balanceAfter) : undefined,
        pnlCents: pnl !== undefined ? toCents(pnl) : undefined,
      }),
      version,
    );
  }, "Failed to update contribution log");

export const deleteContributionLog = (
  id: string,
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.deleteContributionLog(id, version);
  }, "Failed to delete contribution log");

export const restoreContributionLog = (
  id: string,
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.restoreContributionLog(id, version);
  }, "Failed to restore contribution log");

export const listUnitContributionLogs = (
  unitId: string,
): Promise<
  ActionResult<{
    logs: DomainContributionLog[];
    version: number;
    expected: ExpectedUnitSnapshot;
    currentProductName: string | null;
    availableDate: string | null;
    latestInvestDate: string | null;
  }>
> =>
  runAction(async () => {
    const r = await workerDbClient.listUnitLogs(unitId);
    return {
      logs: r.logs.map((raw) => toDomainContributionLog(raw as Record<string, unknown>)),
      expected: r.expected,
      version: r.version,
      currentProductName: r.currentProductName,
      availableDate: r.availableDate ?? null,
      latestInvestDate: r.latestInvestDate ?? null,
    };
  }, "Failed to load unit logs");

export const commitUnit = (
  unitId: string,
  payload: {
    expected: ExpectedUnitSnapshot;
    metadata?: Record<string, unknown>;
    operations?: Array<Record<string, unknown>>;
    operationDate?: string;
    commitNote?: string | null;
  },
  version: number | undefined,
): Promise<ActionResult> =>
  runAction(async () => {
    await workerDbClient.commitUnit(unitId, payload, version);
  }, "Failed to commit unit changes");
