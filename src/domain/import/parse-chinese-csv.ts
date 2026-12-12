import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  findSecondaryCategory,
} from "./category-mapping";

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

export interface ParseError {
  row: number;
  message: string;
  data: string[];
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

const EXPECTED_HEADERS = [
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
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseToCents(value: string): number {
  if (!value || value.trim() === "" || value === "0.00") return 0;
  const parsed = parseFloat(value.replace(/[^\d.-]/g, ""));
  return Number.isNaN(parsed) ? 0 : Math.round(Math.abs(parsed) * 100);
}

export function parseTags(tagsStr: string): string {
  if (!tagsStr.trim()) return "[]";
  return JSON.stringify(
    tagsStr
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
  );
}

const isFullRefundNote = (note: string) =>
  note.startsWith("<全额退款") || note.includes("(已全额退款)");

export function parseChineseCSV(content: string): ChineseCSVParseResult {
  const lines = content.trim().split(/\r?\n/);
  const transactions: ParsedTransactionRow[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseWarning[] = [];
  let skippedRefunds = 0;

  if (lines.length < 2) {
    return {
      transactions,
      errors: [{ row: 0, message: "CSV 文件为空或只有表头", data: [] }],
      warnings,
      skippedRefunds,
    };
  }

  const headers = parseCSVLine(lines[0] ?? "");
  const missing = EXPECTED_HEADERS.filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    return {
      transactions,
      errors: [
        { row: 1, message: `CSV 表头格式错误。缺少以下列: ${missing.join(", ")}`, data: headers },
      ],
      warnings,
      skippedRefunds,
    };
  }
  if (headers.length > 9) {
    warnings.push({
      row: 1,
      message: `CSV 表头包含额外列 (期望 9 列，实际 ${headers.length} 列)，将忽略多余列`,
    });
  }

  for (let i = 1; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    const values = parseCSVLine(line);
    if (values.length < 5) {
      errors.push({
        row: i + 1,
        message: `列数不足 (至少需要 5 列，实际 ${values.length} 列)`,
        data: values,
      });
      continue;
    }

    const dateStr = values[0] || "";
    const primaryCategory = values[1] || "未分类";
    let tertiaryCategory = values[2] || "未分类";
    if (tertiaryCategory.includes("/")) {
      const extracted = (tertiaryCategory.split("/")[0] ?? "").trim();
      if (extracted) tertiaryCategory = extracted;
    }
    const inflowCents = parseToCents(values[3] || "0.00");
    const outflowCents = parseToCents(values[4] || "0.00");
    const amountCents = inflowCents > 0 ? inflowCents : outflowCents;
    const note = values[8] || "";

    if (amountCents === 0) {
      if (isFullRefundNote(note)) skippedRefunds++;
      else warnings.push({ row: i + 1, message: "流入和流出金额均为 0，跳过此记录" });
      continue;
    }

    const parsedDate = new Date(dateStr);
    if (Number.isNaN(parsedDate.getTime())) {
      errors.push({ row: i + 1, message: `日期格式无效: ${dateStr}`, data: values });
      continue;
    }

    const type: "income" | "expense" =
      inflowCents > 0 && outflowCents === 0
        ? "income"
        : outflowCents > 0 && inflowCents === 0
          ? "expense"
          : inflowCents >= outflowCents
            ? "income"
            : "expense";

    if (tertiaryCategory === "余额调整") {
      tertiaryCategory = type === "income" ? "对账收入" : "对账支出";
    }

    const secondary = findSecondaryCategory(primaryCategory, tertiaryCategory, type);
    let hasMapping = secondary !== null;
    let secondaryCategory = secondary || "未分类";
    if (!hasMapping) {
      const mappings = type === "income" ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
      if (mappings[tertiaryCategory]) {
        secondaryCategory = tertiaryCategory;
        const firstTertiary = mappings[tertiaryCategory]?.[0];
        if (firstTertiary) tertiaryCategory = firstTertiary;
        hasMapping = true;
      }
    }

    transactions.push({
      date: dateStr,
      year: parsedDate.getFullYear(),
      month: parsedDate.getMonth() + 1,
      day: parsedDate.getDate(),
      primaryCategory,
      secondaryCategory,
      tertiaryCategory,
      amountCents,
      type,
      account: values[6] || "未知账户",
      currency: values[5] || "人民币",
      tags: parseTags(values[7] || ""),
      note: note || null,
      rawIndex: i + 1,
      hasSecondaryMapping: hasMapping,
    });
  }

  return { transactions, errors, warnings, skippedRefunds };
}
