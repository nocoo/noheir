const APP_TIME_ZONE = "Asia/Shanghai";

const shanghaiDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Must match Worker's Asia/Shanghai calendar date; `en-CA` formats as YYYY-MM-DD.
export const getLocalDateString = (date: Date = new Date()): string =>
  date.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });

// Legacy MCP rows may store full ISO timestamps; trim to YYYY-MM-DD for display.
export function formatOperationDate(value: string): string {
  const head = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : value;
}

export function formatLocalDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const parts = Object.fromEntries(
    shanghaiDateTimeFormatter.formatToParts(d).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export function addCalendarDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffCalendarDays(targetDay: string, baseDay: string): number {
  const target = new Date(`${targetDay.slice(0, 10)}T00:00:00Z`).getTime();
  const base = new Date(`${baseDay.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((target - base) / 86_400_000);
}
