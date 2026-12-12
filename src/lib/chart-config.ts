export const formatCurrency = (value: number): string =>
  `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatCurrencyFull = formatCurrency;

export const formatCurrencyK = (value: number): string => `¥${(value / 1000).toFixed(2)}k`;

export const formatCents = (cents: number, currency: string, signed = false): string =>
  `${signed && cents > 0 ? "+" : cents < 0 ? "-" : ""}${currency} ${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatDate = (date: string): string => new Date(date).toLocaleDateString("zh-CN");

export const yAxisWidth = 100;
