import type { ExpectedUnitSnapshot, SerializedUnit } from "@/domain/types";
import { addCalendarDays, getLocalDateString } from "@/lib/local-date";

export type StagedOperation =
  | { kind: "swap_unit_code"; targetUnitId: string; targetUnitCode: string }
  | {
      kind: "switch_product";
      fromProductId: string | null;
      fromProductName: string | null;
      toProductId: string | null;
      toProductName: string | null;
      pnl: number | null;
    }
  | { kind: "set_available_date"; availableDate: string | null };

export type StagedOperationKind = StagedOperation["kind"];

export interface UnitFormSnapshot {
  unitCode: string;
  amount: number;
  currency: string;
  status: string;
  strategy: string;
  tactics: string;
  startDate: string | null;
  note: string | null;
}

export interface UnitMetadataPatch {
  [key: string]: unknown;
  unitCode?: string;
  amountCents?: number;
  currency?: string;
  status?: string;
  strategy?: string;
  tactics?: string;
  startDate?: string | null;
  unitNote?: string | null;
}

export interface CommitPayload {
  expected: ExpectedUnitSnapshot;
  metadata?: UnitMetadataPatch;
  operations: Array<Record<string, unknown>>;
  operationDate?: string;
  commitNote?: string | null;
}

const toCents = (yuan: number) => Math.round(yuan * 100);

export const formSnapshotFromExpected = (expected: ExpectedUnitSnapshot): UnitFormSnapshot => ({
  unitCode: expected.unitCode,
  amount: expected.amountCents / 100,
  currency: expected.currency ?? "CNY",
  status: expected.status ?? "已成立",
  strategy: expected.strategy ?? "",
  tactics: expected.tactics ?? "",
  startDate: expected.startDate,
  note: expected.note,
});

export const stageOperation = (current: StagedOperation[], next: StagedOperation) => [
  ...current.filter((o) => o.kind !== next.kind),
  next,
];

export const unstageOperation = (current: StagedOperation[], kind: StagedOperationKind) =>
  current.filter((o) => o.kind !== kind);

export function findStagedOperation<K extends StagedOperationKind>(
  operations: StagedOperation[],
  kind: K,
): Extract<StagedOperation, { kind: K }> | undefined {
  return operations.find((o) => o.kind === kind) as
    | Extract<StagedOperation, { kind: K }>
    | undefined;
}

export const describeStagedOperation = (op: StagedOperation): string =>
  op.kind === "swap_unit_code"
    ? `番号对换 → ${op.targetUnitCode}`
    : op.kind === "set_available_date"
      ? op.availableDate
        ? `可用日期 → ${op.availableDate}`
        : "可用日期 → 自动计算"
      : `切换产品 ${op.fromProductName ?? "未关联"} → ${op.toProductName ?? "未关联"}`;

export function buildUnitMetadataDiff(
  initial: UnitFormSnapshot,
  current: UnitFormSnapshot,
): UnitMetadataPatch | null {
  const patch: UnitMetadataPatch = {};
  if (initial.unitCode !== current.unitCode) patch.unitCode = current.unitCode;
  if (initial.amount !== current.amount) patch.amountCents = toCents(current.amount);
  if (initial.currency !== current.currency) patch.currency = current.currency;
  if (initial.status !== current.status) patch.status = current.status;
  if (initial.strategy !== current.strategy) patch.strategy = current.strategy;
  if (initial.tactics !== current.tactics) patch.tactics = current.tactics;
  if (initial.startDate !== current.startDate) patch.startDate = current.startDate;
  if (initial.note !== current.note) patch.unitNote = current.note;
  return Object.keys(patch).length > 0 ? patch : null;
}

export const isUnitCodeLocked = (ops: StagedOperation[]) =>
  ops.some((o) => o.kind === "swap_unit_code");

export const isAmountLocked = (ops: StagedOperation[]) =>
  ops.some((o) => o.kind === "switch_product");

export interface BuildCommitPayloadInput {
  expected: ExpectedUnitSnapshot;
  initial: UnitFormSnapshot;
  current: UnitFormSnapshot;
  operations: StagedOperation[];
  commitNote?: string | null;
  operationDate?: string | null;
}

export function buildCommitPayload(input: BuildCommitPayloadInput): CommitPayload | null {
  const metadata = buildUnitMetadataDiff(input.initial, input.current);
  const note = input.commitNote?.trim() ?? "";
  if (!metadata && input.operations.length === 0 && note === "") return null;

  return {
    expected: input.expected,
    operations: input.operations.map((op) =>
      op.kind === "swap_unit_code"
        ? { kind: op.kind, targetUnitId: op.targetUnitId }
        : op.kind === "set_available_date"
          ? { kind: op.kind, availableDate: op.availableDate }
          : {
              kind: op.kind,
              toProductId: op.toProductId,
              ...(op.pnl != null ? { pnlCents: toCents(op.pnl) } : {}),
            },
    ),
    ...(metadata ? { metadata } : {}),
    ...(note !== "" ? { commitNote: note } : {}),
    ...(input.operationDate ? { operationDate: input.operationDate } : {}),
  };
}

export function resolveTimelineInvestDate(input: {
  unlockOverride: string | null;
  lockPeriodDays: number | null;
  stagedSwitch: boolean;
  operationDate: string | null;
  latestInvestDate: string | null;
  today?: string;
}): string | null {
  if (input.unlockOverride) {
    return addCalendarDays(input.unlockOverride, -(input.lockPeriodDays ?? 0));
  }
  if (input.stagedSwitch) {
    const switchDate = input.operationDate || input.today || getLocalDateString();
    return !input.latestInvestDate || switchDate >= input.latestInvestDate
      ? switchDate
      : input.latestInvestDate;
  }
  return input.latestInvestDate;
}

export const resolveUnlockOverride = (
  staged: Extract<StagedOperation, { kind: "set_available_date" }> | undefined,
  currentOverride: string | null,
): string | null => (staged !== undefined ? staged.availableDate : currentOverride);

export const eligibleSwapTargets = (units: SerializedUnit[], currentUnitId: string) =>
  units.filter((u) => u.id !== currentUnitId);
