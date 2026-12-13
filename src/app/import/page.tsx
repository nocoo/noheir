import { Button, ConfirmDialog, LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { toast } from "@nocoo/basalt/components/toast";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Upload,
} from "@nocoo/basalt/icons";
import { useRef, useState, useTransition } from "react";
import { useRevalidator } from "react-router";
import {
  countTransactionsByYear,
  countTransfersByYear,
  deleteAndImportTransactions,
  deleteAndImportTransfers,
} from "@/app/actions";
import { parseChineseCSV, parseChineseTransferCSV } from "@/domain/import/chinese-csv";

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
      ["年份要求：", "CSV 文件中的所有数据必须属于同一年份。"],
      ["覆盖规则：", "如果该年份已存在数据，上传新数据将覆盖旧数据。"],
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
      ["年份要求：", "转账数据的年份需与收支数据对应。"],
      ["自动过滤：", '"转账 / 优惠抵扣"记录会被自动过滤（已在收支中记录）。'],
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

export default function ImportPage() {
  return (
    <div className="space-y-basalt-layout">
      <PageHeader title="数据导入" description="从 CSV 文件按单年原子导入收支流水和转账数据" />
      <Tabs defaultValue="transaction" className="w-full">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="transaction" className="gap-2">
            <FileUp className="size-4" />
            收支流水
          </TabsTrigger>
          <TabsTrigger value="transfer" className="gap-2">
            <ArrowRightLeft className="size-4" />
            转账数据
          </TabsTrigger>
        </TabsList>
        <TabsContent value="transaction" className="mt-4">
          <LedgerImport kind="transaction" />
        </TabsContent>
        <TabsContent value="transfer" className="mt-4">
          <LedgerImport kind="transfer" />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const INITIAL_STATE: {
  step: ImportStep;
  fileName: string | null;
  parsed: ParsedLedger | null;
  csvYear: number | null;
  existingCount: number | null;
  progress: number;
  imported: number;
  error: string | null;
} = {
  step: "idle",
  fileName: null,
  parsed: null,
  csvYear: null,
  existingCount: null,
  progress: 0,
  imported: 0,
  error: null,
};

function LedgerImport({ kind }: { kind: "transaction" | "transfer" }) {
  const cfg = CONFIG[kind];
  const revalidator = useRevalidator();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();
  const [isDragging, setIsDragging] = useState(false);
  const [overwriteOpen, setOverwriteOpen] = useState(false);
  const [state, setState] = useState(INITIAL_STATE);

  const fail = (error: string) => setState((s) => ({ ...s, step: "error", error }));
  const reset = () => {
    setState(INITIAL_STATE);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFile = async (file: File) => {
    if (!file.name.endsWith(".csv")) return void toast.danger("请上传 CSV 格式的文件");
    setState((s) => ({ ...s, fileName: file.name, step: "parsing", error: null }));
    try {
      const result = cfg.parse(await file.text());
      setState((s) => ({ ...s, parsed: result }));
      if (result.errors.length > 0 && result.rows.length === 0) {
        const first = result.errors[0];
        return fail(
          !first
            ? "未知解析错误"
            : first.row === 1 && first.message.includes("表头")
              ? cfg.wrongHeaderHint
              : first.message,
        );
      }
      if (!result.rows.length) return fail(cfg.emptyHint);
      const years = new Set(result.rows.map((r) => r.year));
      if (years.size > 1)
        return fail(
          `CSV 文件中包含多个年份的数据: ${[...years].sort().join(", ")}。请确保所有数据属于同一年份。`,
        );
      const year = result.rows[0]?.year;
      if (!year) return fail(cfg.emptyHint);
      setState((s) => ({ ...s, csvYear: year, step: "validating" }));
      const countRes = await cfg.count(year);
      if (!countRes.success) return fail(countRes.error ?? "无法校验该年份现有记录数");
      setState((s) => ({
        ...s,
        existingCount: countRes.data.count,
        step: "confirming",
      }));
    } catch {
      fail("文件读取失败");
    }
  };

  const executeUpload = () => {
    if (!state.csvYear || !state.parsed?.rows.length) return;
    const { csvYear, parsed } = state;
    setOverwriteOpen(false);
    startTransition(async () => {
      setState((s) => ({ ...s, step: "uploading", progress: 25 }));
      try {
        const res = await cfg.commit(parsed.rows as unknown as Record<string, unknown>[], csvYear);
        if (res.success) {
          setState((s) => ({ ...s, progress: 100, imported: res.data.imported, step: "done" }));
          toast.success(`成功导入 ${res.data.imported} 条${cfg.noun}`);
          revalidator.revalidate();
        } else fail(res.error);
      } catch (err) {
        fail(err instanceof Error ? err.message : "上传失败");
      }
    });
  };

  const handleConfirmUpload = () => {
    if (!state.csvYear || !state.parsed?.rows.length) return;
    if ((state.existingCount ?? 0) > 0) {
      setOverwriteOpen(true);
      return;
    }
    executeUpload();
  };

  const { step, parsed, csvYear, existingCount, progress, imported, error, fileName } = state;
  const rowCount = parsed?.rows.length ?? 0;
  const stepCopy: Record<ImportStep, [string, string]> = {
    idle: [cfg.idleTitle, "支持 CSV 格式"],
    parsing: ["正在解析 CSV 文件...", fileName ?? ""],
    validating: ["正在验证数据...", `${rowCount} 条记录`],
    confirming: [
      "解析成功",
      `${rowCount} 条记录${parsed && parsed.filteredCount > 0 ? `（已过滤 ${parsed.filteredCount} 条优惠抵扣）` : ""}`,
    ],
    uploading: ["正在上传到云端...", `${rowCount} 条记录`],
    done: ["导入成功！", `已成功导入 ${imported} 条${cfg.noun}`],
    error: ["导入失败", error ?? "未知错误"],
  };

  return (
    <LayerCard>
      <LayerCard.Body className="space-y-4">
        {/* biome-ignore lint/a11y/useSemanticElements: dropzone requires drag/drop events */}
        <div
          className={`relative cursor-pointer rounded-basalt-lg border-2 border-dashed p-8 text-center transition-colors ${isDragging ? "border-basalt-primary bg-basalt-primary/5" : "border-basalt-border hover:border-basalt-primary/50"} ${step === "parsing" || step === "validating" ? "pointer-events-none opacity-50" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (step === "idle") setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const f = e.dataTransfer.files[0];
            if (step === "idle" && f) handleFile(f);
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
              const f = e.target.files?.[0];
              if (f && step === "idle") handleFile(f);
            }}
          />
          <div className="space-y-3">
            <div className="flex justify-center">
              {step === "idle" && <Upload className="size-8 text-basalt-muted-foreground" />}
              {(step === "parsing" || step === "validating" || step === "uploading") && (
                <Loader2 className="size-8 animate-spin text-basalt-primary" />
              )}
              {(step === "confirming" || step === "done") && (
                <CheckCircle2 className="size-8 text-basalt-success" />
              )}
              {step === "error" && <AlertTriangle className="size-8 text-basalt-destructive" />}
            </div>
            <div>
              <h3 className="text-basalt-lg font-semibold">{stepCopy[step][0]}</h3>
              <p className="mt-1 text-basalt-base text-basalt-muted-foreground">
                {stepCopy[step][1]}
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
                <Meter hideValue value={progress} aria-label={cfg.progressLabel} />
                <p className="text-basalt-sm text-basalt-muted-foreground tabular-nums">
                  {progress}% 完成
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
                  <span className="ml-2 text-basalt-muted-foreground">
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
              <Button variant="outline" onClick={reset}>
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
          <Button variant="outline" onClick={reset}>
            {step === "error" ? "重试" : "继续导入"}
          </Button>
        )}

        {step === "idle" && (
          <LayerCard.Well className="space-y-2 text-basalt-sm text-basalt-muted-foreground">
            <p>
              <span className="font-medium text-basalt-foreground">CSV 格式要求：</span>
              {cfg.formatCols}
            </p>
            {cfg.extraTips.map(([title, text]) => (
              <p key={title}>
                <span className="font-medium text-basalt-foreground">{title}</span>
                {text}
              </p>
            ))}
          </LayerCard.Well>
        )}
        <ConfirmDialog
          open={overwriteOpen}
          onOpenChange={setOverwriteOpen}
          title={`确认覆盖 ${csvYear ?? ""} 年数据`}
          description={`将用本次解析的 ${rowCount} 条新${cfg.noun}原子替换 ${csvYear ?? ""} 年已有的 ${existingCount ?? 0} 条记录，旧数据不可恢复。`}
          confirmLabel="确认覆盖上传"
          cancelLabel="取消"
          variant="destructive"
          onConfirm={executeUpload}
          loading={isPending}
        />
      </LayerCard.Body>
    </LayerCard>
  );
}
