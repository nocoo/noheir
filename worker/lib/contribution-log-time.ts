// Raw `contribution_logs.created_at` may be ms, seconds, or legacy ISO text.
const MS_THRESHOLD = 1e12;

export function normalizeLogTimestamp(raw: unknown): number | null {
  if (raw == null) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  if (typeof raw === "number")
    return Number.isFinite(raw) && raw > 0 ? (raw >= MS_THRESHOLD ? raw : raw * 1000) : null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) return normalizeLogTimestamp(Number(trimmed));
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export interface TimelineSortable {
  operationDate: string;
  createdAtMs: number | null;
  id: string;
}

export function compareLogsForTimeline(a: TimelineSortable, b: TimelineSortable): number {
  const dA = a.operationDate.slice(0, 10);
  const dB = b.operationDate.slice(0, 10);
  if (dA !== dB) return dA < dB ? 1 : -1;
  if (a.createdAtMs !== b.createdAtMs)
    return a.createdAtMs == null ? 1 : b.createdAtMs == null ? -1 : b.createdAtMs - a.createdAtMs;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

export const sortLogsForTimeline = <T extends TimelineSortable>(logs: T[]): T[] =>
  [...logs].sort(compareLogsForTimeline);
