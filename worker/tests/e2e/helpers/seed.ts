const ymd = (o: Record<string, unknown>) => {
  const date = typeof o.date === "string" ? o.date : "2025-06-15";
  const [year, month, day] = date.split("-").map(Number);
  return { date, year, month, day };
};

export const makeTransaction = (over: Record<string, unknown> = {}) => ({
  ...ymd(over),
  primaryCategory: "餐饮",
  secondaryCategory: "外卖",
  tertiaryCategory: "午餐",
  amountCents: 3500,
  type: "expense",
  account: "招商银行",
  currency: "CNY",
  tags: '["daily"]',
  note: "外卖午餐",
  ...over,
});

export const makeTransfer = (over: Record<string, unknown> = {}) => ({
  ...ymd(over),
  primaryCategory: "转账",
  secondaryCategory: "转账",
  transactionType: "转出",
  inflowAmountCents: 0,
  outflowAmountCents: 100000,
  currency: "CNY",
  account: "招商银行",
  tags: "[]",
  note: "转到储蓄账户",
  ...over,
});

export const makeProduct = (over: Record<string, unknown> = {}) => ({
  name: "招银理财月度宝",
  code: "ZY-MONTHLY-001",
  channel: "招商银行",
  category: "理财产品",
  currency: "CNY",
  lockPeriodDays: 30,
  annualReturnRate: 3.2,
  ...over,
});

export const makeUnit = (over: Record<string, unknown> = {}) => ({
  unitCode: "U-2025-001",
  amountCents: 5000000,
  currency: "CNY",
  status: "已成立",
  strategy: "短期理财",
  tactics: "理财产品",
  note: "E2E测试资金单元",
  ...over,
});

export const makeContributionLog = (over: Record<string, unknown> = {}) => ({
  operationType: "invest",
  amountCents: 100000,
  operationDate: "2026-04-01",
  source: "manual",
  note: "E2E test contribution",
  ...over,
});
