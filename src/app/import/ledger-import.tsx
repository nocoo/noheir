import { Button, LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { toast } from "@nocoo/basalt/components/toast";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  FileText,
  Loader2,
  Upload,
} from "@nocoo/basalt/icons";
import { useCallback, useRef, useState, useTransition } from "react";
import { useRevalidator } from "react-router";
import {
  countTransactionsByYear,
  countTransfersByYear,
  deleteAndImportTransactions,
  deleteAndImportTransfers,
} from "@/app/actions/import-actions";
import { parseChineseCSV } from "@/domain/import/parse-chinese-csv";
import { parseChineseTransferCSV } from "@/domain/import/parse-chinese-transfer-csv";

type ImportStep = "idle" | "parsing" | "validating" | "confirming" | "uploading" | "done" | "error";

interface ParsedLedger {
  rows: Array<{ year: number }>;
  warnings: Array<{ row: number; message: string }>;
  errors: Array<{ row: number; message: string }>;
  filteredCount: number;
}

const CONFIG = {
  transaction: {
    noun: "交易记录",
    idleTitle: "拖拽或点击上传收支 CSV 文件",
    wrongHeaderHint: "文件格式错误：您上传的可能是“转账数据”文件，请上传“收支流水”文件。",
    emptyHint: "CSV 文件中没有有效的交易记录",
    progressLabel: "交易导入进度",
    formatCols: "日期,交易分类,交易类型,流入金额,流出金额,币种,资金账户,标签,备注",
    extraTips: [
      { title: "年份要求：", text: "CSV 文件中的所有数据必须属于同一年份。" },
      { title: "覆盖规则：", text: "如果该年份已存在数据，上传新数据将覆盖旧数据。" },
    ],
    parse: (text: string): ParsedLedger => {
      const r = parseChineseCSV(text);
      return { rows: r.transactions, warnings: r.warnings, errors: r.errors, filteredCount: 0 };
    },
    count: countTransactionsByYear,
    commit: deleteAndImportTransactions,
  },
  transfer: {
    noun: "转账记录",
    idleTitle: "拖拽或点击上传转账 CSV 文件",
    wrongHeaderHint: '文件格式错误：您上传的可能是"收支流水"文件，请上传"转账数据"文件。',
    emptyHint: "CSV 文件中没有有效的转账数据",
    progressLabel: "转账导入进度",
    formatCols: "日期,收支大类,交易分类,交易类型,流入金额,流出金额,币种,资金账户,标签,备注",
    extraTips: [
      { title: "年份要求：", text: "转账数据的年份需与收支数据对应。" },
      { title: "自动过滤：", text: '"转账 / 优惠抵扣"记录会被自动过滤（已在收支中记录）。' },
    ],
    parse: (text: string): ParsedLedger => {
      const r = parseChineseTransferCSV(text);
      return {
        rows: r.transfers,
        warnings: r.warnings,
        errors: r.errors,
        filteredCount: r.filteredCount,
      };
    },
    count: countTransfersByYear,
    commit: deleteAndImportTransfers,
  },
} as const;

export function LedgerImport({ kind }: { kind: "transaction" | "transfer" }) {
  const cfg = CONFIG[kind];
  const revalidator = useRevalidator();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<ImportStep>("idle");
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [parsed, setParsed] = useState<ParsedLedger | null>(null);
  const [csvYear, setCsvYear] = useState<number | null>(null);
  const [existingCount, setExistingCount] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [importedCount, setImportedCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const resetState = useCallback(() => {
    setStep("idle");
    setFileName(null);
    setParsed(null);
    setCsvYear(null);
    setExistingCount(null);
    setUploadProgress(0);
    setImportedCount(0);
    setErrorMessage(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleFile = async (file: File) => {
    if (!file.name.endsWith(".csv")) {
      toast.danger("请上传 CSV 格式的文件");
      return;
    }
    setFileName(file.name);
    setStep("parsing");
    setErrorMessage(null);
    try {
      const result = cfg.parse(await file.text());
      setParsed(result);
      if (result.errors.length > 0 && result.rows.length === 0) {
        const first = result.errors[0];
        setErrorMessage(
          !first
            ? "未知解析错误"
            : first.row === 1 && first.message.includes("表头")
              ? cfg.wrongHeaderHint
              : first.message,
        );
        setStep("error");
        return;
      }
      if (!result.rows.length) {
        setErrorMessage(cfg.emptyHint);
        setStep("error");
        return;
      }
      const years = new Set(result.rows.map((r) => r.year));
      if (years.size > 1) {
        setErrorMessage(
          `CSV 文件中包含多个年份的数据: ${Array.from(years).sort().join(", ")}。请确保所有数据属于同一年份。`,
        );
        setStep("error");
        return;
      }
      const year = result.rows[0]?.year;
      if (!year) {
        setErrorMessage(cfg.emptyHint);
        setStep("error");
        return;
      }
      setCsvYear(year);
      setStep("validating");
      const countRes = await cfg.count(year);
      setExistingCount(countRes.success ? countRes.data.count : 0);
      setStep("confirming");
    } catch {
      setErrorMessage("文件读取失败");
      setStep("error");
    }
  };

  const handleConfirmUpload = () => {
    if (!csvYear || !parsed?.rows.length) return;
    startTransition(async () => {
      setStep("uploading");
      setUploadProgress(25);
      try {
        const res = await cfg.commit(parsed.rows as unknown as Record<string, unknown>[], csvYear);
        setUploadProgress(95);
        if (res.success) {
          setUploadProgress(100);
          setImportedCount(res.data.imported);
          setStep("done");
          toast.success(`成功导入 ${res.data.imported} 条${cfg.noun}`);
          revalidator.revalidate();
        } else {
          setErrorMessage(res.error);
          setStep("error");
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "上传失败");
        setStep("error");
      }
    });
  };

  const rowCount = parsed?.rows.length ?? 0;

  return (
    <LayerCard>
      <LayerCard.Body className="space-y-4">
        {/* biome-ignore lint/a11y/useSemanticElements: dropzone requires drag/drop events */}
        <div
          className={`relative cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? "border-basalt-primary bg-basalt-primary/5"
              : "border-basalt-border hover:border-basalt-primary/50"
          } ${step === "parsing" || step === "validating" ? "pointer-events-none opacity-50" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (step === "idle") setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files[0];
            if (step === "idle" && file) handleFile(file);
          }}
          onClick={() => step === "idle" && fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (
              e.currentTarget === e.target &&
              step === "idle" &&
              (e.key === "Enter" || e.key === " ")
            ) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={step === "idle" ? 0 : -1}
          aria-label="选择 CSV 文件上传"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file && step === "idle") handleFile(file);
            }}
          />
          <div className="space-y-3">
            <div className="flex justify-center">
              {step === "idle" && <Upload className="text-basalt-muted-foreground size-8" />}
              {(step === "parsing" || step === "validating" || step === "uploading") && (
                <Loader2 className="text-basalt-primary size-8 animate-spin" />
              )}
              {(step === "confirming" || step === "done") && (
                <CheckCircle2 className="text-basalt-success size-8" />
              )}
              {step === "error" && <AlertTriangle className="text-basalt-danger size-8" />}
            </div>
            <div>
              <h3 className="text-basalt-lg font-semibold">
                {step === "idle" && cfg.idleTitle}
                {step === "parsing" && "正在解析 CSV 文件..."}
                {step === "validating" && "正在验证数据..."}
                {step === "confirming" && "解析成功"}
                {step === "uploading" && "正在上传到云端..."}
                {step === "done" && "导入成功！"}
                {step === "error" && "导入失败"}
              </h3>
              <p className="text-basalt-muted-foreground mt-1 text-basalt-base">
                {step === "idle" && "支持 CSV 格式"}
                {step === "parsing" && (fileName ?? "")}
                {(step === "validating" || step === "uploading") && `${rowCount} 条记录`}
                {step === "confirming" &&
                  `${rowCount} 条记录${parsed && parsed.filteredCount > 0 ? `（已过滤 ${parsed.filteredCount} 条优惠抵扣）` : ""}`}
                {step === "done" && `已成功导入 ${importedCount} 条${cfg.noun}`}
                {step === "error" && (errorMessage ?? "未知错误")}
              </p>
            </div>
            {step === "idle" && (
              <Button variant="outline" size="sm">
                <FileText className="mr-2 size-4" />
                选择文件
              </Button>
            )}
            {step === "uploading" && (
              <div className="mx-auto max-w-sm space-y-1.5">
                <Meter hideValue value={uploadProgress} aria-label={cfg.progressLabel} />
                <p className="text-basalt-muted-foreground text-basalt-sm tabular-nums">
                  {uploadProgress}% 完成
                </p>
              </div>
            )}
          </div>
        </div>

        {step === "confirming" && (
          <div className="space-y-3">
            <LayerCard.Well className="flex items-center gap-3">
              <Badge variant="outline" className="gap-1 tabular-nums">
                <Calendar className="size-3.5" />
                {csvYear}
              </Badge>
              <span className="text-basalt-base">
                <strong className="tabular-nums">{rowCount}</strong> 条{cfg.noun}
                {parsed && parsed.filteredCount > 0 && (
                  <span className="text-basalt-muted-foreground ml-2">
                    (已过滤 {parsed.filteredCount} 条优惠抵扣)
                  </span>
                )}
              </span>
            </LayerCard.Well>

            <Banner
              tone={existingCount && existingCount > 0 ? "warning" : "success"}
              icon={
                existingCount && existingCount > 0 ? (
                  <AlertTriangle className="size-4" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )
              }
              description={
                existingCount && existingCount > 0
                  ? `该年份已存在 ${existingCount} 条数据，上传新数据将原子覆盖旧数据。`
                  : "该年份暂无数据，将创建新记录。"
              }
            />

            {parsed && parsed.warnings.length > 0 && (
              <Banner
                tone="warning"
                title={`解析警告 (${parsed.warnings.length})`}
                description={
                  <div className="space-y-0.5 text-basalt-sm">
                    {parsed.warnings.slice(0, 3).map((w) => (
                      <p key={`${w.row}-${w.message}`}>
                        行 {w.row}: {w.message}
                      </p>
                    ))}
                    {parsed.warnings.length > 3 && (
                      <p>...还有 {parsed.warnings.length - 3} 条警告</p>
                    )}
                  </div>
                }
              />
            )}

            <div className="flex gap-2">
              <Button variant="outline" onClick={resetState}>
                取消
              </Button>
              <Button onClick={handleConfirmUpload} disabled={isPending} className="gap-2">
                确认上传
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </div>
        )}

        {(step === "error" || step === "done") && (
          <Button variant="outline" onClick={resetState}>
            {step === "error" ? "重试" : "继续导入"}
          </Button>
        )}

        {step === "idle" && (
          <LayerCard.Well className="space-y-2 text-basalt-sm text-basalt-muted-foreground">
            <p>
              <span className="font-medium text-basalt-foreground">CSV 格式要求：</span>
              {cfg.formatCols}
            </p>
            {cfg.extraTips.map((tip) => (
              <p key={tip.title}>
                <span className="font-medium text-basalt-foreground">{tip.title}</span>
                {tip.text}
              </p>
            ))}
          </LayerCard.Well>
        )}
      </LayerCard.Body>
    </LayerCard>
  );
}
