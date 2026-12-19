import { formatMoney } from "@/lib/chart-config";

import type { UnitDisplayInfo } from "../types";

export type DecisionItem = {
  unit: UnitDisplayInfo;
  reason: string;
  urgency: "high" | "medium" | "low";
  details: string;
};

const URGENCY_ORDER = { high: 0, medium: 1, low: 2 } as const;

const classifyUnit = (unit: UnitDisplayInfo): DecisionItem | null => {
  if (unit.status === "计划中")
    return {
      unit,
      reason: "待成立",
      urgency: "low",
      details: `资金正在筹集中，目标金额 ${formatMoney(unit.amount, unit.currency)}`,
    };
  if (unit.status !== "已成立") return null;
  if (!unit.product)
    return { unit, reason: "待投放", urgency: "high", details: "资金已到位但未配置任何产品" };
  const name = unit.product.name;
  if (unit.product.category === "现金+")
    return {
      unit,
      reason: "待再配置",
      urgency: "medium",
      details: `当前在"${name}"，建议配置到固定收益产品`,
    };
  if (unit.isAvailable) {
    const since = unit.daysUntilAvailable !== null ? -unit.daysUntilAvailable : undefined;
    return since !== undefined && since <= 30
      ? {
          unit,
          reason: "刚解锁",
          urgency: "medium",
          details: `"${name}"刚解锁 ${since} 天，建议关注再配置机会`,
        }
      : {
          unit,
          reason: "已可用",
          urgency: "low",
          details: `"${name}"锁定期已过，资金可用且持续产生收益，可灵活再配置`,
        };
  }
  const days = unit.daysUntilAvailable;
  if (days !== null && days <= 7) {
    const t = days === 0 ? "今日" : days === 1 ? "明日" : `${days}天后`;
    return {
      unit,
      reason: "即将解锁",
      urgency: "high",
      details: `"${name}"${t}解锁，金额 ${formatMoney(unit.amount, unit.currency)}，可规划再配置`,
    };
  }
  if (days !== null && days <= 30)
    return {
      unit,
      reason: "即将解锁",
      urgency: "medium",
      details: `"${name}" ${days}天后解锁，可提前规划再配置`,
    };
  return null;
};

export const classifyDecisions = (units: UnitDisplayInfo[]): DecisionItem[] =>
  units
    .flatMap((u) => {
      const item = classifyUnit(u);
      return item ? [item] : [];
    })
    .sort(
      (a, b) =>
        URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency] ||
        a.unit.unitCode.localeCompare(b.unit.unitCode, "zh-CN"),
    );

export const buildDecisionStats = (decisions: DecisionItem[]) => {
  const counts = { high: 0, medium: 0, low: 0 };
  const amounts = { high: 0, medium: 0, low: 0 };
  for (const d of decisions) {
    counts[d.urgency] += 1;
    amounts[d.urgency] += d.unit.amount;
  }
  return {
    total: decisions.length,
    totalAmount: amounts.high + amounts.medium + amounts.low,
    ...counts,
    highAmount: amounts.high,
    mediumAmount: amounts.medium,
    lowAmount: amounts.low,
  };
};

export const buildFilterCounts = (decisions: DecisionItem[]) => {
  const s = buildDecisionStats(decisions);
  return { all: s.total, high: s.high, medium: s.medium, low: s.low };
};
