import type { RecurrenceFrequency, RecurrenceRule } from "./rule-types";

interface YmdParts {
  year: number;
  month: number;
  day: number;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function parseIso(iso: string): YmdParts {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`invalid ISO date: ${iso}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));
const formatIso = (p: YmdParts) => `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (year: number, month: number) =>
  month === 2 && isLeap(year) ? 29 : (DAYS_IN_MONTH[month - 1] ?? 30);

// Howard Hinnant's timezone-free civil-date algorithms
function toDayNumber(p: YmdParts): number {
  const y = p.month <= 2 ? p.year - 1 : p.year;
  const era = ((y >= 0 ? y : y - 399) / 400) | 0;
  const yoe = y - era * 400;
  const doy = (((153 * (p.month > 2 ? p.month - 3 : p.month + 9) + 2) / 5) | 0) + p.day - 1;
  return era * 146097 + yoe * 365 + ((yoe / 4) | 0) - ((yoe / 100) | 0) + doy - 719468;
}

function fromDayNumber(n: number): YmdParts {
  const z = n + 719468;
  const era = ((z >= 0 ? z : z - 146096) / 146097) | 0;
  const doe = z - era * 146097;
  const yoe = ((doe - ((doe / 1460) | 0) + ((doe / 36524) | 0) - ((doe / 146096) | 0)) / 365) | 0;
  const doy = doe - (365 * yoe + ((yoe / 4) | 0) - ((yoe / 100) | 0));
  const mp = ((5 * doy + 2) / 153) | 0;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return {
    year: yoe + era * 400 + (m <= 2 ? 1 : 0),
    month: m,
    day: doy - (((153 * mp + 2) / 5) | 0) + 1,
  };
}

function walkDays(firstN: number, stepDays: number, fromIso: string, toIso: string): string[] {
  const fromN = toDayNumber(parseIso(fromIso));
  const k = Math.ceil(Math.max(0, fromN - firstN) / stepDays);
  const out: string[] = [];
  for (let cur = firstN + k * stepDays; ; cur += stepDays) {
    const iso = formatIso(fromDayNumber(cur));
    if (iso > toIso) break;
    if (iso >= fromIso) out.push(iso);
  }
  return out;
}

function walkCalendar(
  startN: number,
  nextPart: (k: number) => YmdParts,
  fromIso: string,
  toIso: string,
  cap: number,
): string[] {
  const out: string[] = [];
  for (let k = 0; k <= cap; k++) {
    const candidate = nextPart(k);
    if (toDayNumber(candidate) < startN) continue;
    const iso = formatIso(candidate);
    if (iso > toIso) break;
    if (iso >= fromIso) out.push(iso);
  }
  return out;
}

export function computeOccurrences(
  rule: RecurrenceRule,
  fromDate: string,
  toDate: string,
): string[] {
  if (rule.status === "paused") return [];
  parseIso(fromDate);
  parseIso(toDate);
  if (rule.interval < 1) throw new Error(`interval must be ≥ 1 (got ${rule.interval})`);

  let effectiveTo = toDate;
  if (rule.endDate && rule.endDate < effectiveTo) effectiveTo = rule.endDate;
  if (rule.endedAt && rule.endedAt < effectiveTo) effectiveTo = rule.endedAt;
  const effectiveFrom = fromDate >= rule.startDate ? fromDate : rule.startDate;
  if (effectiveFrom > effectiveTo) return [];

  const start = parseIso(rule.startDate);
  const startN = toDayNumber(start);

  switch (rule.frequency) {
    case "daily":
      return walkDays(startN, rule.interval, effectiveFrom, effectiveTo);
    case "weekly": {
      if (rule.weekday == null) throw new Error("weekday is required for weekly rules");
      const firstN = startN + ((rule.weekday - ((startN + 4) % 7) + 7) % 7);
      return walkDays(firstN, rule.interval * 7, effectiveFrom, effectiveTo);
    }
    case "monthly": {
      if (rule.dayOfMonth == null) throw new Error("dayOfMonth is required for monthly rules");
      const anchor = rule.dayOfMonth;
      return walkCalendar(
        startN,
        (k) => {
          const total = start.year * 12 + (start.month - 1) + k * rule.interval;
          const year = Math.floor(total / 12);
          const month = (((total % 12) + 12) % 12) + 1;
          return { year, month, day: Math.min(anchor, daysInMonth(year, month)) };
        },
        effectiveFrom,
        effectiveTo,
        10_000,
      );
    }
    case "yearly": {
      if (rule.monthOfYear == null || rule.dayOfMonth == null) {
        throw new Error("monthOfYear and dayOfMonth are required for yearly rules");
      }
      const { monthOfYear: m, dayOfMonth: d } = rule;
      return walkCalendar(
        startN,
        (k) => {
          const year = start.year + k * rule.interval;
          return { year, month: m, day: Math.min(d, daysInMonth(year, m)) };
        },
        effectiveFrom,
        effectiveTo,
        1000,
      );
    }
    default: {
      const _exhaustive: never = rule.frequency;
      throw new Error(`unknown frequency: ${String(_exhaustive)}`);
    }
  }
}

export type { RecurrenceFrequency };
export { daysInMonth, formatIso, fromDayNumber, parseIso, toDayNumber };
