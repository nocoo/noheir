import { computeOccurrences, daysInMonth, formatIso, parseIso } from "./occurrences";
import type { RecurrenceRule } from "./rule-types";

export interface Window {
  fromDate: string;
  toDate: string;
}

export const sumWindow = (rules: RecurrenceRule[], window: Window): number =>
  rules.reduce(
    (sum, r) => sum + computeOccurrences(r, window.fromDate, window.toDate).length * r.amountCents,
    0,
  );

export function sumMonth(rules: RecurrenceRule[], viewMonth: string): number {
  const { year, month } = parseIso(viewMonth);
  return sumWindow(rules, {
    fromDate: formatIso({ year, month, day: 1 }),
    toDate: formatIso({ year, month, day: daysInMonth(year, month) }),
  });
}

export const sumNextDays = (rules: RecurrenceRule[], today: string, days: number): number =>
  sumWindow(rules, { fromDate: today, toDate: addDaysIso(today, days) });

export function addDaysIso(iso: string, days: number): string {
  const { year, month, day } = parseIso(iso);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatIso({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}
