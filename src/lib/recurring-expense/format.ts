import type { RecurrenceFrequency, RecurrenceRule } from "./rule-types";

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const every = (n: number, unit: string) => (n === 1 ? `每${unit}` : `每 ${n} ${unit}`);

export function describeFrequency(
  rule: Pick<RecurrenceRule, "frequency" | "interval" | "dayOfMonth" | "monthOfYear" | "weekday">,
): string {
  const { frequency, interval, dayOfMonth, monthOfYear, weekday } = rule;
  if (frequency === "daily") return every(interval, "天");
  if (frequency === "weekly") {
    const day = weekday != null ? (WEEKDAYS[weekday] ?? "") : "";
    return `${every(interval, "周")}${day ? ` · ${day}` : ""}`;
  }
  if (frequency === "monthly") {
    return `${every(interval, "个月")}${dayOfMonth != null ? ` · ${dayOfMonth} 日` : ""}`;
  }
  const date =
    monthOfYear != null && dayOfMonth != null ? `${monthOfYear} 月 ${dayOfMonth} 日` : "";
  return `${every(interval, "年")}${date ? ` · ${date}` : ""}`;
}

export function formatAmountYuan(cents: number): string {
  const yuan = cents / 100;
  return `¥${new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: yuan % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(yuan)}`;
}

export function formatAmountCompact(cents: number): string {
  const yuan = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";
  if (yuan >= 10000) {
    const wan = yuan / 10000;
    return `${sign}¥${wan >= 100 ? wan.toFixed(0) : wan.toFixed(1).replace(/\.0$/, "")}万`;
  }
  return `${sign}¥${new Intl.NumberFormat("zh-CN").format(Math.round(yuan))}`;
}

export function deriveDisplayStatus(
  rule: Pick<RecurrenceRule, "status" | "endDate">,
  today: string,
): "active" | "paused" | "ended" | "expired" {
  if (rule.status !== "active") return rule.status;
  return rule.endDate && rule.endDate < today ? "expired" : "active";
}

export type { RecurrenceFrequency };
