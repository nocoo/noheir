const APP_TIME_ZONE = "Asia/Shanghai";

// Must match Worker's Asia/Shanghai calendar date; `en-CA` formats as YYYY-MM-DD.
export const getLocalDateString = (date: Date = new Date()): string =>
  date.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });

// Legacy MCP rows may store full ISO timestamps; trim to YYYY-MM-DD for display.
export function formatOperationDate(value: string): string {
  const head = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : value;
}

export function addCalendarDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
