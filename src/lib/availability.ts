declare const __PRESENTATION_DATE__: string | null;

export interface AvailabilityInfo {
  availableDate: string | null;
  isAvailable: boolean;
  daysUntilAvailable: number | null;
  daysUntilLocked: number | null;
  latestInvestDate: string | null;
}

export interface LatestInvestLog {
  operationDate: string;
}

export interface ProductLockInfo {
  lockPeriodDays: number | null;
  openDays: number | null;
  cycleDays: number | null;
}

const parseDay = (day: string): Date => {
  const ymd = /^\d{4}-\d{2}-\d{2}/.exec(day)?.[0];
  return ymd ? new Date(`${ymd}T00:00:00Z`) : new Date(Number.NaN);
};

const addDays = (date: Date, days: number): Date => {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
};

const fmtDate = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;

export function computeAvailability(
  latestInvestLog: LatestInvestLog | null,
  product: ProductLockInfo | null,
  today: Date = new Date(
    typeof __PRESENTATION_DATE__ === "string" ? __PRESENTATION_DATE__ : Date.now(),
  ),
  availableDateOverride: string | null = null,
): AvailabilityInfo {
  const latestInvestDate = latestInvestLog?.operationDate ?? null;
  if (!availableDateOverride && (!product || !latestInvestLog)) {
    return {
      availableDate: null,
      isAvailable: false,
      daysUntilAvailable: null,
      daysUntilLocked: null,
      latestInvestDate,
    };
  }

  const initialUnlock = availableDateOverride
    ? parseDay(availableDateOverride)
    : addDays(parseDay(latestInvestLog?.operationDate ?? ""), product?.lockPeriodDays ?? 0);
  const todayStart = parseDay(today.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" }));
  const delta = Math.round((initialUnlock.getTime() - todayStart.getTime()) / 86_400_000);

  if (delta > 0 || product?.openDays == null || product.cycleDays == null) {
    return {
      availableDate: fmtDate(initialUnlock),
      isAvailable: delta <= 0,
      daysUntilAvailable: delta,
      daysUntilLocked: null,
      latestInvestDate,
    };
  }

  const pos = -delta % product.cycleDays;
  if (pos < product.openDays) {
    return {
      availableDate: fmtDate(addDays(todayStart, -pos)),
      isAvailable: true,
      daysUntilAvailable: 0,
      daysUntilLocked: product.openDays - pos,
      latestInvestDate,
    };
  }

  const nextDays = product.cycleDays - pos;
  return {
    availableDate: fmtDate(addDays(todayStart, nextDays)),
    isAvailable: false,
    daysUntilAvailable: nextDays,
    daysUntilLocked: null,
    latestInvestDate,
  };
}
