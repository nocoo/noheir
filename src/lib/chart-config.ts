export const formatCurrency = (value: number): string =>
  `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatCurrencyFull = formatCurrency;

export const formatCurrencyK = (value: number): string => `¥${(value / 1000).toFixed(2)}k`;

export const formatCents = (cents: number, currency: string, signed = false): string =>
  `${signed && cents > 0 ? "+" : cents < 0 ? "-" : ""}${currency} ${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatDate = (date: string): string => new Date(date).toLocaleDateString("zh-CN");

export const getChartMargin = (size: "small" | "medium" | "large" = "medium") =>
  ({
    small: { top: 10, right: 20, bottom: 10, left: 10 },
    medium: { top: 20, right: 30, bottom: 20, left: 20 },
    large: { top: 30, right: 40, bottom: 30, left: 40 },
  })[size];

export const yAxisWidth = 100;

export const createYAxisCurrencyFormatter = (unit: "standard" | "k" = "k") =>
  unit === "standard" ? formatCurrency : formatCurrencyK;
