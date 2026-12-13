const CURRENCY_SYMBOLS: Record<string, string> = {
  CNY: "¥",
  USD: "$",
  HKD: "HK$",
};

export const currencySymbol = (currency = "CNY"): string =>
  CURRENCY_SYMBOLS[currency] ?? `${currency} `;

export const formatMoney = (
  value: number,
  currency = "CNY",
  opts: { signed?: boolean; decimals?: number } = {},
): string => {
  const { signed = false, decimals = 2 } = opts;
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  const formatted = Math.abs(value).toLocaleString("zh-CN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${currencySymbol(currency)}${formatted}`;
};

export const formatCompactMoney = (value: number, currency = "CNY"): string => {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const sym = currencySymbol(currency);
  if (abs >= 1e8) return `${sign}${sym}${(abs / 1e8).toFixed(1).replace(/\.0$/, "")}亿`;
  if (abs >= 1e4) return `${sign}${sym}${(abs / 1e4).toFixed(1).replace(/\.0$/, "")}万`;
  if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1).replace(/\.0$/, "")}k`;
  return `${sign}${sym}${Math.round(abs)}`;
};

export const formatCurrency = (value: number, currency = "CNY"): string =>
  formatMoney(value, currency);

export const formatCurrencyFull = formatCurrency;

export const formatCurrencyK = (value: number): string => formatCompactMoney(value, "CNY");

export const formatCents = (cents: number, currency: string, signed = false): string =>
  `${signed && cents > 0 ? "+" : cents < 0 ? "-" : ""}${currency} ${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatDate = (date: string): string => new Date(date).toLocaleDateString("zh-CN");

export const yAxisWidth = 100;
