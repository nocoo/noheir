import type { DomainProduct } from "@/domain/types";
import { addCalendarDays, getLocalDateString } from "@/lib/local-date";

export interface UnlockPhaseUnit {
  status: string;
  daysUntilAvailable?: number | null;
  daysUntilLocked?: number | null;
  latestInvestDate?: string | null;
  availableDateOverride?: string | null;
}

export type UnlockPhase =
  | { kind: "locked" | "openWindow"; daysLeft: number; ratio: number | null }
  | { kind: "available" | "planned" | "archived" | "unknown"; ratio: null };

export function isPastInitialUnlock(
  latestInvestDate: string | null | undefined,
  lockPeriodDays: number,
  today: Date = new Date(),
  availableDateOverride?: string | null,
): boolean {
  const startDay = (availableDateOverride || latestInvestDate)?.slice(0, 10);
  if (!startDay || !/^\d{4}-\d{2}-\d{2}$/.test(startDay)) return false;
  const unlockDay = availableDateOverride ? startDay : addCalendarDays(startDay, lockPeriodDays);
  return getLocalDateString(today) >= unlockDay;
}

const clampRatio = (left: number, denom: number | null) =>
  denom && denom > 0 ? Math.max(0, Math.min(1, 1 - left / denom)) : null;

export function computeUnlockPhase(
  unit: UnlockPhaseUnit,
  product: DomainProduct | null,
  today: Date = new Date(),
): UnlockPhase {
  if (unit.status === "已归档") return { kind: "archived", ratio: null };
  if (unit.status === "计划中") return { kind: "planned", ratio: null };
  const { daysUntilAvailable: d, daysUntilLocked: dLock, availableDateOverride: over } = unit;
  const lockPeriod = product?.lockPeriodDays ?? null;
  const openDays = product?.openDays ?? null;
  const cycleDays = product?.cycleDays ?? null;
  if (d != null && d > 0) {
    const closed =
      cycleDays != null && openDays != null && cycleDays > openDays ? cycleDays - openDays : null;
    const pastInitial =
      over != null
        ? isPastInitialUnlock(unit.latestInvestDate, lockPeriod ?? 0, today, over)
        : lockPeriod != null && isPastInitialUnlock(unit.latestInvestDate, lockPeriod, today);
    return {
      kind: "locked",
      daysLeft: d,
      ratio: clampRatio(d, pastInitial && closed != null ? closed : lockPeriod),
    };
  }
  if (dLock != null && dLock >= 0)
    return { kind: "openWindow", daysLeft: dLock, ratio: clampRatio(dLock, openDays) };
  return { kind: d != null && d <= 0 ? "available" : "unknown", ratio: null };
}
