import { parseCSVLine, parseTags, parseToCents } from "./parse-chinese-csv";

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

export interface TransferParseError {
  row: number;
  message: string;
}

export interface TransferParseWarning {
  row: number;
  message: string;
}

export interface ChineseTransferCSVParseResult {
  transfers: ParsedTransferRow[];
  errors: TransferParseError[];
  warnings: TransferParseWarning[];
  filteredCount: number;
}

const EXPECTED_HEADERS = [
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

export function parseChineseTransferCSV(content: string): ChineseTransferCSVParseResult {
  const lines = content.trim().split(/\r?\n/);
  const transfers: ParsedTransferRow[] = [];
  const errors: TransferParseError[] = [];
  const warnings: TransferParseWarning[] = [];
  let filteredCount = 0;

  if (lines.length < 2) {
    return {
      transfers,
      errors: [{ row: 0, message: "CSV 文件为空或只有表头" }],
      warnings,
      filteredCount,
    };
  }

  const headers = parseCSVLine(lines[0] ?? "");
  const missing = EXPECTED_HEADERS.filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    return {
      transfers,
      errors: [{ row: 1, message: `CSV 表头格式错误。缺少以下列: ${missing.join(", ")}` }],
      warnings,
      filteredCount,
    };
  }

  for (let i = 1; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    const values = parseCSVLine(line);
    if (values.length < EXPECTED_HEADERS.length) {
      errors.push({
        row: i + 1,
        message: `列数不足 (期望 ${EXPECTED_HEADERS.length} 列，实际 ${values.length} 列)`,
      });
      continue;
    }

    const dateStr = values[0]?.trim() || "";
    const transactionType = values[3]?.trim() || "";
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
      primaryCategory: values[1]?.trim() || null,
      secondaryCategory: values[2]?.trim() || "转账",
      transactionType,
      inflowAmountCents: parseToCents(values[4]?.trim() || "0"),
      outflowAmountCents: parseToCents(values[5]?.trim() || "0"),
      currency: values[6]?.trim() || "人民币",
      account: values[7]?.trim() || "",
      tags: parseTags(values[8]?.trim() || ""),
      note: values[9]?.trim() || null,
      rawIndex: i,
    });
  }

  return { transfers, errors, warnings, filteredCount };
}
