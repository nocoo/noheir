export type CategoryMapping = Record<string, string[]>;

export const DEFAULT_EXPENSE_CATEGORIES: CategoryMapping = {
  日常吃喝: ["吃饭", "外食", "外卖", "超市", "外购", "茶饮"],
  幸福家庭: ["浪漫晚餐", "二人日常", "商场购物", "爱情礼物", "鲜花仪式", "家庭基金", "车票酒店"],
  小吞金兽: ["日常消耗", "装备费用", "教育费用", "医院费用", "药物仪器"],
  生活品质: ["生活消耗", "家居用品", "家具家电", "软件硬件", "理容美发", "背包配饰", "衣着服饰"],
  娱乐社交: ["游山玩水", "运动健身", "电影演出", "慈善捐款", "亲情礼物", "红包礼金"],
  公共交通: ["公交地铁", "共享单车", "租车的士", "跨城交通"],
  交通工具: ["加油充电", "停车通行", "洗车费用", "汽车", "摩托车", "自行车", "违章罚款"],
  生活缴费: ["通信费", "水费", "电费", "燃气费", "快递费", "服务费"],
  健康管理: ["看病就医", "中西药品", "医疗器械", "保健品"],
  工作垫付: ["商务出行", "商务住宿", "商务餐食"],
  大额支出: ["保险支出", "资产费用", "税收缴纳", "分期付款", "房贷房租"],
  系统支出: [
    "投资亏损",
    "手续费",
    "坏账支出",
    "对账支出",
    "债务利息支出",
    "报销支出",
    "债务本金支出",
    "利息支出",
    "物品购入",
  ],
};

export const DEFAULT_INCOME_CATEGORIES: CategoryMapping = {
  薪资收入: ["工资", "补贴", "公积金", "医保", "报销"],
  资助收入: ["红包"],
  投资收入: ["房租收入", "理财收入", "保险理赔", "分红收入", "利息收入", "对账收入"],
  其他收入: [
    "税收退税",
    "资金清理",
    "红利利息",
    "债权本金收入",
    "债权利息",
    "物品售出",
    "退货退款",
    "优惠抵扣",
    "坏账收入",
    "群收款",
  ],
};

export function findSecondaryCategory(
  _primaryCategory: string,
  tertiaryCategory: string,
  type: "income" | "expense",
): string | null {
  const mappings = type === "income" ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
  for (const [secondary, tertiaries] of Object.entries(mappings)) {
    if (tertiaries.includes(tertiaryCategory)) return secondary;
  }
  return mappings[tertiaryCategory] ? tertiaryCategory : null;
}

export interface ParsedTransactionRow {
  date: string;
  year: number;
  month: number;
  day: number;
  primaryCategory: string;
  secondaryCategory: string;
  tertiaryCategory: string;
  amountCents: number;
  type: string;
  account: string;
  currency: string;
  tags: string;
  note: string | null;
  rawIndex: number;
  hasSecondaryMapping: boolean;
}

export interface ParsedTransferRow {
  date: string;
  year: number;
  month: number;
  day: number;
  primaryCategory: string | null;
  secondaryCategory: string;
  transactionType: string;
  inflowAmountCents: number;
  outflowAmountCents: number;
  currency: string;
  account: string;
  tags: string;
  note: string | null;
  rawIndex: number;
}

export interface ParseError {
  row: number;
  message: string;
  data?: string[];
}

export interface ParseWarning {
  row: number;
  message: string;
}

export interface ChineseCSVParseResult {
  transactions: ParsedTransactionRow[];
  errors: ParseError[];
  warnings: ParseWarning[];
  skippedRefunds: number;
}

export interface ChineseTransferCSVParseResult {
  transfers: ParsedTransferRow[];
  errors: ParseError[];
  warnings: ParseWarning[];
  filteredCount: number;
}

const TX_HEADERS = [
  "日期",
  "交易分类",
  "交易类型",
  "流入金额",
  "流出金额",
  "币种",
  "资金账户",
  "标签",
  "备注",
];
const TR_HEADERS = [
  "日期",
  "收支大类",
  "交易分类",
  "交易类型",
  "流入金额",
  "流出金额",
  "币种",
  "资金账户",
  "标签",
  "备注",
];

export function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? "";
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else current += ch;
  }
  result.push(current.trim());
  return result;
}

export function parseToCents(value: string): number {
  if (!value?.trim() || value === "0.00") return 0;
  const parsed = parseFloat(value.replace(/[^\d.-]/g, ""));
  return Number.isNaN(parsed) ? 0 : Math.round(Math.abs(parsed) * 100);
}

export const parseTags = (tagsStr: string): string =>
  tagsStr.trim()
    ? JSON.stringify(
        tagsStr
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      )
    : "[]";

function validateCsvHeader(content: string, expected: string[]) {
  const lines = content.trim().split(/\r?\n/);
  if (lines.length < 2)
    return {
      lines,
      headers: [] as string[],
      error: { row: 0, message: "CSV 文件为空或只有表头", data: [] as string[] },
    };
  const headers = parseCSVLine(lines[0] ?? "");
  const missing = expected.filter((h) => !headers.includes(h));
  if (missing.length > 0)
    return {
      lines,
      headers,
      error: {
        row: 1,
        message: `CSV 表头格式错误。缺少以下列: ${missing.join(", ")}`,
        data: headers,
      },
    };
  return { lines, headers, error: null };
}

export function parseChineseCSV(content: string): ChineseCSVParseResult {
  const transactions: ParsedTransactionRow[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseWarning[] = [];
  let skippedRefunds = 0;

  const { lines, headers, error } = validateCsvHeader(content, TX_HEADERS);
  if (error) return { transactions, errors: [error], warnings, skippedRefunds };
  if (headers.length > 9)
    warnings.push({
      row: 1,
      message: `CSV 表头包含额外列 (期望 9 列，实际 ${headers.length} 列)，将忽略多余列`,
    });

  for (let i = 1; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    const v = parseCSVLine(line);
    if (v.length < 5) {
      errors.push({
        row: i + 1,
        message: `列数不足 (至少需要 5 列，实际 ${v.length} 列)`,
        data: v,
      });
      continue;
    }
    const dateStr = v[0] || "";
    const primaryCategory = v[1] || "未分类";
    let tertiaryCategory = v[2] || "未分类";
    if (tertiaryCategory.includes("/")) {
      const extracted = (tertiaryCategory.split("/")[0] ?? "").trim();
      if (extracted) tertiaryCategory = extracted;
    }
    const inflow = parseToCents(v[3] || "0.00");
    const outflow = parseToCents(v[4] || "0.00");
    const amountCents = inflow > 0 ? inflow : outflow;
    const note = v[8] || "";
    if (amountCents === 0) {
      if (note.startsWith("<全额退款") || note.includes("(已全额退款)")) skippedRefunds++;
      else warnings.push({ row: i + 1, message: "流入和流出金额均为 0，跳过此记录" });
      continue;
    }
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) {
      errors.push({ row: i + 1, message: `日期格式无效: ${dateStr}`, data: v });
      continue;
    }
    const type: "income" | "expense" =
      inflow > 0 && outflow === 0
        ? "income"
        : outflow > 0 && inflow === 0
          ? "expense"
          : inflow >= outflow
            ? "income"
            : "expense";
    if (tertiaryCategory === "余额调整")
      tertiaryCategory = type === "income" ? "对账收入" : "对账支出";

    const secondary = findSecondaryCategory(primaryCategory, tertiaryCategory, type);
    let hasSecondaryMapping = secondary !== null;
    let secondaryCategory = secondary || "未分类";
    if (!hasSecondaryMapping) {
      const mappings = type === "income" ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
      if (mappings[tertiaryCategory]) {
        secondaryCategory = tertiaryCategory;
        const firstTertiary = mappings[tertiaryCategory]?.[0];
        if (firstTertiary) tertiaryCategory = firstTertiary;
        hasSecondaryMapping = true;
      }
    }

    transactions.push({
      date: dateStr,
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      day: d.getDate(),
      primaryCategory,
      secondaryCategory,
      tertiaryCategory,
      amountCents,
      type,
      account: v[6] || "未知账户",
      currency: v[5] || "人民币",
      tags: parseTags(v[7] || ""),
      note: note || null,
      rawIndex: i + 1,
      hasSecondaryMapping,
    });
  }
  return { transactions, errors, warnings, skippedRefunds };
}

export function parseChineseTransferCSV(content: string): ChineseTransferCSVParseResult {
  const transfers: ParsedTransferRow[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseWarning[] = [];
  let filteredCount = 0;

  const { lines, error } = validateCsvHeader(content, TR_HEADERS);
  if (error)
    return {
      transfers,
      errors: [{ row: error.row, message: error.message }],
      warnings,
      filteredCount,
    };

  for (let i = 1; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    const v = parseCSVLine(line);
    if (v.length < TR_HEADERS.length) {
      errors.push({
        row: i + 1,
        message: `列数不足 (期望 ${TR_HEADERS.length} 列，实际 ${v.length} 列)`,
      });
      continue;
    }
    const dateStr = v[0]?.trim() || "";
    const transactionType = v[3]?.trim() || "";
    if (transactionType === "转账 / 优惠抵扣") {
      filteredCount++;
      continue;
    }
    const m = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!m) {
      errors.push({ row: i + 1, message: `日期格式无效: ${dateStr}` });
      continue;
    }
    transfers.push({
      date: dateStr,
      year: parseInt(m[1] ?? "0", 10),
      month: parseInt(m[2] ?? "0", 10),
      day: parseInt(m[3] ?? "0", 10),
      primaryCategory: v[1]?.trim() || null,
      secondaryCategory: v[2]?.trim() || "转账",
      transactionType,
      inflowAmountCents: parseToCents(v[4]?.trim() || "0"),
      outflowAmountCents: parseToCents(v[5]?.trim() || "0"),
      currency: v[6]?.trim() || "人民币",
      account: v[7]?.trim() || "",
      tags: parseTags(v[8]?.trim() || ""),
      note: v[9]?.trim() || null,
      rawIndex: i,
    });
  }
  return { transfers, errors, warnings, filteredCount };
}
