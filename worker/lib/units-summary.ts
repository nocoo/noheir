export interface UnitSummaryInput {
  currency?: string | null;
  amountCents: number;
  strategy?: string | null;
  status?: string | null;
  tactics?: string | null;
  availableDate: string | null;
  daysUntilAvailable: number | null;
}

export interface GroupStats {
  count: number;
  amount_cents: number;
}

export interface UnitsSummary {
  total_count: number;
  total_amount_cents: number;
  by_strategy: Record<string, GroupStats>;
  by_status: Record<string, GroupStats>;
  by_tactics: Record<string, GroupStats>;
  availability: {
    available_now: GroupStats;
    available_30d: GroupStats;
    locked: GroupStats;
    unknown: GroupStats;
  };
}

const bump = (map: Record<string, GroupStats>, key: string | null | undefined, amount: number) => {
  if (!key) return;
  const s = map[key] ?? { count: 0, amount_cents: 0 };
  map[key] = s;
  s.count++;
  s.amount_cents += amount;
};

export function buildUnitsSummary(units: UnitSummaryInput[], currency = "CNY"): UnitsSummary {
  const zero = (): GroupStats => ({ count: 0, amount_cents: 0 });
  const summary: UnitsSummary = {
    total_count: 0,
    total_amount_cents: 0,
    by_strategy: {},
    by_status: {},
    by_tactics: {},
    availability: { available_now: zero(), available_30d: zero(), locked: zero(), unknown: zero() },
  };
  for (const u of units) {
    if (u.currency !== currency) continue;
    const amt = u.amountCents;
    summary.total_count++;
    summary.total_amount_cents += amt;
    bump(summary.by_strategy, u.strategy, amt);
    bump(summary.by_status, u.status, amt);
    bump(summary.by_tactics, u.tactics, amt);
    const bucket =
      u.availableDate === null || u.daysUntilAvailable === null
        ? summary.availability.unknown
        : u.daysUntilAvailable <= 0
          ? summary.availability.available_now
          : u.daysUntilAvailable <= 30
            ? summary.availability.available_30d
            : summary.availability.locked;
    bucket.count++;
    bucket.amount_cents += amt;
  }
  return summary;
}
