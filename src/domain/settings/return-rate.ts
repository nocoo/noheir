export const DEFAULT_MIN_RETURN_RATE = 1.25;
export const DEFAULT_MAX_RETURN_RATE = 4.0;
export const MIN_RETURN_RATE_BOUND = 0;
export const MAX_RETURN_RATE_BOUND = 15;

export const clampReturnRate = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

export const clampMinReturnRate = (value: number) =>
  clampReturnRate(value, MIN_RETURN_RATE_BOUND, 10);

export const clampMaxReturnRate = (value: number) =>
  clampReturnRate(value, MIN_RETURN_RATE_BOUND, MAX_RETURN_RATE_BOUND);

export type ReturnRateStatus = "low" | "normal" | "high";

export const getReturnRateStatus = (
  rate: number,
  minThreshold: number,
  maxThreshold: number,
): ReturnRateStatus => (rate < minThreshold ? "low" : rate > maxThreshold ? "high" : "normal");

const STATUS_STYLE: Record<ReturnRateStatus, { text: string; bg: string; desc: string }> = {
  low: {
    text: "text-basalt-warning",
    bg: "bg-basalt-warning/10",
    desc: "收益率偏低，资金利用效率可能不足",
  },
  high: {
    text: "text-basalt-destructive",
    bg: "bg-basalt-destructive/10",
    desc: "收益率较高，可能存在较大风险",
  },
  normal: {
    text: "text-basalt-success",
    bg: "bg-basalt-success/10",
    desc: "收益率正常",
  },
};

export const getReturnRateTextClass = (s: ReturnRateStatus) => STATUS_STYLE[s].text;
export const getReturnRateBgClass = (s: ReturnRateStatus) => STATUS_STYLE[s].bg;
export const getReturnRateDescription = (s: ReturnRateStatus) => STATUS_STYLE[s].desc;
