import { Button, ConfirmDialog, LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { DescriptionList } from "@nocoo/basalt/components/description-list";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { toast } from "@nocoo/basalt/components/toast";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle,
  CheckCircle2,
  Database,
  Download,
  FileText,
  FileUp,
  Loader2,
  Tag,
  Trash2,
  Upload,
  Wallet,
  XCircle,
} from "@nocoo/basalt/icons";
import { useMemo, useRef, useState, useTransition } from "react";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import {
  clearAllData,
  countTransactionsByYear,
  countTransfersByYear,
  deleteAndImportTransactions,
  deleteAndImportTransfers,
  exportBackup,
  restoreBackup,
} from "@/app/actions";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { KpiStrip } from "@/components/shared/kpi-strip";
import { PageTitle, SectionCard, useRunAction } from "@/components/shared/ui-primitives";
import { formatCurrency, getHealthLabel, getHealthScore } from "@/domain/data-management";
import { parseChineseCSV, parseChineseTransferCSV } from "@/domain/import/chinese-csv";
import { getLocalDateString } from "@/lib/local-date";
import { cn } from "@/lib/utils";
import { type DataHealthYearlyRow, workerDbClient } from "@/lib/worker-db-client";

export async function dataLoader() {
  const [dataHealth, metadata] = await Promise.all([
    workerDbClient.getDataHealth(),
    workerDbClient.getMetadata(),
  ]);
  return { dataHealth, metadata };
}

type ImportStep = "idle" | "parsing" | "validating" | "confirming" | "uploading" | "done" | "error";
type LedgerKind = "transaction" | "transfer";

interface ParsedLedger {
  rows: Array<{ year: number }>;
  warnings: Array<{ row: number; message: string }>;
  errors: Array<{ row: number; message: string }>;
  filteredCount: number;
}

const IMPORT_CONFIG = {
  transaction: {
    noun: "交易记录",
    idleTitle: "拖拽或点击上传收支 CSV 文件",
    wrongHeaderHint: "文件格式错误：您上传的可能是“转账数据”文件，请上传“收支流水”文件。",
    emptyHint: "CSV 文件中没有有效的交易记录",
    formatCols: "日期,交易分类,交易类型,流入金额,流出金额,币种,资金账户,标签,备注",
    extraTips: [
      ["年份要求：", "CSV 文件中的所有数据必须属于同一年份。"],
      ["覆盖规则：", "如果该年份已存在数据，上传新数据将在单次原子批次中替换该年份旧数据。"],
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

const STEP_ORDER: ReadonlyArray<{ id: ImportStep; label: string }> = [
  { id: "parsing", label: "1. 解析文件" },
  { id: "validating", label: "2. 校验年份" },
  { id: "confirming", label: "3. 确认覆盖" },
  { id: "uploading", label: "4. 上传入库" },
];

const STEP_RANK: Record<ImportStep, number> = {
  idle: -1,
  parsing: 0,
  validating: 1,
  confirming: 2,
  uploading: 3,
  done: 4,
  error: -1,
};

export default function DataManagementPage() {
  const { dataHealth, metadata } = useLoaderData<typeof dataLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();

  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "backup" || tabParam === "health" || tabParam === "import" ? tabParam : "import";

  const handleTabChange = (nextTab: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (nextTab === "import") next.delete("tab");
    else next.set("tab", nextTab);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Database}>数据管理</PageTitle>}
        description="按单年原子导入 CSV 流水、导出/恢复 JSON 备份并监控全库数据健康度。"
      />

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList>
          <TabsTrigger value="import">CSV 导入</TabsTrigger>
          <TabsTrigger value="backup">
            备份与恢复
            <Badge variant="soft" className="ml-1.5 tabular-nums">
              {dataHealth.yearly.length} 年
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="health">数据健康度</TabsTrigger>
        </TabsList>

        <TabsContent value="import" className="space-y-basalt-layout pt-4">
          <CsvImportPanel onImported={() => revalidator.revalidate()} />
        </TabsContent>

        <TabsContent value="backup" className="space-y-basalt-layout pt-4">
          <BackupAndYearlyPanel
            yearly={dataHealth.yearly}
            totals={dataHealth.totals}
            onChanged={() => revalidator.revalidate()}
          />
        </TabsContent>

        <TabsContent value="health" className="space-y-basalt-layout pt-4">
          <DataHealthPanel
            health={dataHealth.health}
            totals={dataHealth.totals}
            metadata={metadata}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const INITIAL_IMPORT_STATE: {
  step: ImportStep;
  fileName: string | null;
  parsed: ParsedLedger | null;
  csvYear: number | null;
  existingCount: number | null;
  imported: number;
  error: string | null;
} = {
  step: "idle",
  fileName: null,
  parsed: null,
  csvYear: null,
  existingCount: null,
  imported: 0,
  error: null,
};

function CsvImportPanel({ onImported }: { onImported: () => void }) {
  const [kind, setKind] = useState<LedgerKind>("transaction");
  const cfg = IMPORT_CONFIG[kind];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();
  const [isDragging, setIsDragging] = useState(false);
  const [overwriteOpen, setOverwriteOpen] = useState(false);
  const [state, setState] = useState(INITIAL_IMPORT_STATE);

  const fail = (error: string) => setState((s) => ({ ...s, step: "error", error }));
  const reset = () => {
    setState(INITIAL_IMPORT_STATE);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleKindChange = (next: string) => {
    setKind(next === "transfer" ? "transfer" : "transaction");
    setState(INITIAL_IMPORT_STATE);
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
      setState((s) => ({ ...s, step: "uploading" }));
      try {
        const res = await cfg.commit(parsed.rows as unknown as Record<string, unknown>[], csvYear);
        if (res.success) {
          setState((s) => ({ ...s, imported: res.data.imported, step: "done" }));
          toast.success(`成功导入 ${res.data.imported} 条${cfg.noun}`);
          onImported();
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

  const { step, parsed, csvYear, existingCount, imported, error, fileName } = state;
  const rowCount = parsed?.rows.length ?? 0;
  const currentRank = STEP_RANK[step];

  const stepCopy: Record<ImportStep, [string, string]> = {
    idle: [cfg.idleTitle, "支持中文导出的标准 CSV 格式，按单年原子替换"],
    parsing: ["正在解析 CSV 文件...", fileName ?? ""],
    validating: ["正在校验服务端年份记录...", `${rowCount} 条记录`],
    confirming: [
      "解析成功",
      `${rowCount} 条记录${parsed && parsed.filteredCount > 0 ? `（已过滤 ${parsed.filteredCount} 条优惠抵扣）` : ""}`,
    ],
    uploading: ["正在原子写入云端...", `正在提交 ${csvYear ?? ""} 年 ${rowCount} 条${cfg.noun}`],
    done: ["导入成功！", `已成功导入 ${imported} 条${cfg.noun}`],
    error: ["导入失败", error ?? "未知错误"],
  };

  return (
    <SectionCard
      icon={FileUp}
      title="单年 CSV 原子导入"
      description="收支流水与转账数据独立导入，单次批次原子替换所选年份记录"
      actions={
        <SegmentControl
          legend="选择导入数据类型"
          value={kind}
          onValueChange={handleKindChange}
          options={[
            { value: "transaction", label: "收支流水" },
            { value: "transfer", label: "转账数据" },
          ]}
        />
      }
      bodyClassName="space-y-4"
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEP_ORDER.map((s, idx) => {
          const completed = currentRank > idx;
          const active = currentRank === idx;
          return (
            <div
              key={s.id}
              className={cn(
                "flex items-center gap-2 rounded-basalt-md border px-3 py-2 text-basalt-xs transition-colors",
                completed
                  ? "border-basalt-success/40 bg-basalt-success/10 text-basalt-success"
                  : active
                    ? "border-basalt-primary/50 bg-basalt-primary/10 font-medium text-basalt-primary"
                    : "border-basalt-border text-basalt-muted-foreground",
              )}
            >
              {completed ? (
                <CheckCircle2 className="size-3.5 shrink-0" />
              ) : active ? (
                <Loader2
                  className={cn("size-3.5 shrink-0", step !== "confirming" && "animate-spin")}
                />
              ) : (
                <span className="size-1.5 shrink-0 rounded-full bg-current opacity-50" />
              )}
              <span className="truncate">{s.label}</span>
            </div>
          );
        })}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && step === "idle") void handleFile(f);
        }}
      />

      {step === "idle" ? (
        <button
          type="button"
          className={cn(
            "basalt-focus relative block w-full cursor-pointer rounded-basalt-lg border-2 border-dashed p-8 text-center transition-colors",
            isDragging
              ? "border-basalt-primary bg-basalt-primary/5"
              : "border-basalt-border hover:border-basalt-primary/50",
          )}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const f = e.dataTransfer.files[0];
            if (f) void handleFile(f);
          }}
          onClick={() => fileInputRef.current?.click()}
          aria-label="选择 CSV 文件上传"
        >
          <div className="space-y-3">
            <div className="flex justify-center">
              <Upload className="size-8 text-basalt-muted-foreground" />
            </div>
            <div>
              <h3 className="text-basalt-lg font-semibold">{stepCopy[step][0]}</h3>
              <p className="mt-1 text-basalt-sm text-basalt-muted-foreground">
                {stepCopy[step][1]}
              </p>
            </div>
            <span
              aria-hidden="true"
              className="inline-flex h-basalt-control-sm items-center gap-2 rounded-basalt-md border border-basalt-border bg-basalt-card px-3 text-basalt-sm font-medium text-basalt-foreground shadow-basalt-control"
            >
              <FileText className="size-4" />
              选择文件
            </span>
          </div>
        </button>
      ) : (
        <div
          className={cn(
            "relative rounded-basalt-lg border-2 border-dashed border-basalt-border p-8 text-center transition-colors",
            (step === "parsing" || step === "validating" || step === "uploading") &&
              "pointer-events-none opacity-60",
          )}
        >
          <div className="space-y-3">
            <div className="flex justify-center">
              {(step === "parsing" || step === "validating" || step === "uploading") && (
                <Loader2 className="size-8 animate-spin text-basalt-primary" />
              )}
              {(step === "confirming" || step === "done") && (
                <CheckCircle2 className="size-8 text-basalt-success" />
              )}
              {step === "error" && <AlertTriangle className="size-8 text-basalt-danger" />}
            </div>
            <div>
              <h3 className="text-basalt-lg font-semibold">{stepCopy[step][0]}</h3>
              <p className="mt-1 text-basalt-sm text-basalt-muted-foreground">
                {stepCopy[step][1]}
              </p>
            </div>
          </div>
        </div>
      )}

      {step === "confirming" && (
        <div className="space-y-3">
          <LayerCard.Well className="flex flex-wrap items-center gap-3">
            <Badge variant="outline" className="gap-1 tabular-nums">
              <Calendar className="size-3.5" />
              {csvYear}
            </Badge>
            <span className="text-basalt-sm">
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
                ? `该年份已存在 ${existingCount} 条数据，上传新数据将在单次批次中原子覆盖旧数据。`
                : "该年份暂无数据，将直接写入新记录。"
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
                  {parsed.warnings.length > 3 && <p>...还有 {parsed.warnings.length - 3} 条警告</p>}
                </div>
              }
            />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={reset}>
              取消
            </Button>
            <Button
              type="button"
              onClick={handleConfirmUpload}
              loading={isPending}
              disabled={isPending}
              className="gap-2"
            >
              确认上传
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {(step === "error" || step === "done") && (
        <Button type="button" variant="outline" onClick={reset}>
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
    </SectionCard>
  );
}

function BackupAndYearlyPanel({
  yearly,
  totals,
  onChanged,
}: {
  yearly: DataHealthYearlyRow[];
  totals: {
    transactionCount: number;
    transferCount: number;
    incomeCnyCents: number;
    expenseCnyCents: number;
    netCnyCents: number;
  };
  onChanged: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"idle" | "export" | "import">("idle");
  const [clearOpen, setClearOpen] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    transactions: unknown[];
    transfers: unknown[];
  } | null>(null);
  const { isPending, run } = useRunAction(onChanged);

  const handleExport = async () => {
    setBusy("export");
    try {
      const res = await exportBackup();
      if (!res.success) return void toast.danger(res.error);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" }),
      );
      Object.assign(document.createElement("a"), {
        href: url,
        download: `noheir-backup-${getLocalDateString()}.json`,
      }).click();
      URL.revokeObjectURL(url);
      toast.success("数据已导出");
    } finally {
      setBusy("idle");
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as Record<string, unknown>;
      setPendingRestore({
        fileName: file.name,
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
        transfers: Array.isArray(data.transfers) ? data.transfers : [],
      });
    } catch {
      toast.danger("文件解析失败，请确保是有效的 JSON 备份文件");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setBusy("import");
    try {
      const res = await restoreBackup({
        transactions: pendingRestore.transactions,
        transfers: pendingRestore.transfers,
      });
      if (res.success) {
        toast.success(`导入完成: ${res.data.transactions}条交易, ${res.data.transfers}条转账`);
        setPendingRestore(null);
        onChanged();
      } else toast.danger(res.error);
    } finally {
      setBusy("idle");
    }
  };

  const columns = useMemo<DataTableColumn<DataHealthYearlyRow>[]>(
    () => [
      {
        id: "year",
        header: "年份",
        sortable: true,
        sortValue: (r) => r.year,
        width: "86px",
        accessor: (r) => (
          <Badge variant="solid" className="font-semibold tabular-nums">
            {r.year}
          </Badge>
        ),
      },
      {
        id: "counts",
        header: "交易 / 转账",
        sortable: true,
        sortValue: (r) => r.transactionCount + r.transferCount,
        accessor: (r) => (
          <span className="whitespace-nowrap text-basalt-xs tabular-nums">
            <strong>{r.transactionCount.toLocaleString()}</strong> 交易
            {r.transferCount > 0 && (
              <span className="text-basalt-muted-foreground">
                {" "}
                / {r.transferCount.toLocaleString()} 转账
              </span>
            )}
          </span>
        ),
      },
      {
        id: "income",
        header: "CNY 收入",
        textAlign: "end",
        sortable: true,
        sortValue: (r) => r.incomeCnyCents,
        accessor: (r) => (
          <span className="whitespace-nowrap font-medium text-income tabular-nums">
            +{formatCurrency(r.incomeCnyCents)}
          </span>
        ),
      },
      {
        id: "expense",
        header: "CNY 支出",
        textAlign: "end",
        sortable: true,
        sortValue: (r) => r.expenseCnyCents,
        accessor: (r) => (
          <span className="whitespace-nowrap font-medium text-expense tabular-nums">
            -{formatCurrency(r.expenseCnyCents)}
          </span>
        ),
      },
      {
        id: "net",
        header: "CNY 净结余",
        textAlign: "end",
        sortable: true,
        sortValue: (r) => r.netCnyCents,
        accessor: (r) => (
          <span
            className={cn(
              "whitespace-nowrap font-medium tabular-nums",
              r.netCnyCents >= 0 ? "text-income" : "text-expense",
            )}
          >
            {formatCurrency(r.netCnyCents)}
          </span>
        ),
      },
      {
        id: "months",
        header: "月份覆盖",
        sortable: true,
        sortValue: (r) => r.monthsCovered.length,
        accessor: (r) => (
          <div className="flex items-center gap-2">
            <div className="flex gap-0.5" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <span
                  key={m}
                  className={cn(
                    "h-3 w-1.5 rounded-[2px]",
                    r.monthsCovered.includes(m) ? "bg-basalt-primary" : "bg-basalt-muted",
                  )}
                />
              ))}
            </div>
            <span className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
              {r.monthsCovered.length}/12
            </span>
          </div>
        ),
      },
      {
        id: "dateRange",
        header: "日期范围",
        accessor: (r) => (
          <span className="whitespace-nowrap text-basalt-xs text-basalt-muted-foreground tabular-nums">
            {r.dateRange ? `${r.dateRange.start} ~ ${r.dateRange.end}` : "—"}
          </span>
        ),
      },
      {
        id: "coverage",
        header: "账户 / 分类",
        textAlign: "end",
        accessor: (r) => (
          <span className="whitespace-nowrap text-basalt-xs text-basalt-muted-foreground tabular-nums">
            {r.accountCount} 账户 · {r.categoryCount} 分类
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <>
      <KpiStrip
        columns={4}
        items={[
          {
            title: "覆盖年份",
            value: `${yearly.length} 年`,
            subtitle:
              yearly.length > 0
                ? `${yearly[yearly.length - 1]?.year}–${yearly[0]?.year}`
                : "尚无年份数据",
            icon: Calendar,
            variant: "primary",
          },
          {
            title: "总记录数",
            value: (totals.transactionCount + totals.transferCount).toLocaleString(),
            subtitle: `${totals.transactionCount.toLocaleString()} 交易 · ${totals.transferCount.toLocaleString()} 转账`,
            icon: Database,
            variant: "primary",
          },
          {
            title: "CNY 累计收入",
            value: formatCurrency(totals.incomeCnyCents),
            subtitle: "全历史人民币收入合计",
            icon: FileText,
            variant: "income",
          },
          {
            title: "CNY 累计支出",
            value: formatCurrency(totals.expenseCnyCents),
            subtitle: `净结余 ${formatCurrency(totals.netCnyCents)}`,
            icon: Wallet,
            variant: "expense",
          },
        ]}
      />

      <SectionCard
        title="年度数据明细"
        description="基于服务端 SQL 聚合实时统计，按年份倒序展示（CNY 汇总）"
        bodyClassName="p-0"
      >
        <FinanceDataTable
          data={yearly}
          columns={columns}
          getRowId={(r) => String(r.year)}
          pageSize={15}
          aria-label="年度数据统计表格"
          emptyTitle="暂无年度流水数据"
          emptyDescription="请先前往「CSV 导入」上传年度账单或恢复 JSON 备份"
        />
      </SectionCard>

      <SectionCard
        title="JSON 备份与恢复"
        description="JSON 导出仅作便捷数据便携备份（不替代云端容灾）；恢复会完整替换收支与转账流水"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              loading={busy === "export"}
              disabled={busy !== "idle"}
              onClick={() => void handleExport()}
            >
              <Download className="mr-2 size-4" />
              导出 JSON 备份
            </Button>
            <Button
              type="button"
              variant="outline"
              loading={busy === "import"}
              disabled={busy !== "idle"}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="mr-2 size-4" />
              导入备份文件
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />
          </div>
          <Button
            type="button"
            variant="destructive"
            disabled={isPending}
            onClick={() => setClearOpen(true)}
          >
            <Trash2 className="mr-2 size-4" />
            清除所有数据
          </Button>
        </div>
      </SectionCard>

      <ConfirmDialog
        open={pendingRestore !== null}
        onOpenChange={(open) => !open && setPendingRestore(null)}
        title="确认恢复备份"
        description={`确定用「${pendingRestore?.fileName ?? ""}」（${pendingRestore?.transactions.length ?? 0} 条交易、${pendingRestore?.transfers.length ?? 0} 条转账）完整替换现有全部交易与转账记录吗？此操作不可撤销。`}
        confirmLabel="确认替换恢复"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => void handleConfirmRestore()}
        loading={busy === "import"}
      />

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="清除所有数据"
        description="确定要删除所有交易记录、转账记录、产品和资本单位，并重置账户分类、余额锚点与财务假设吗？站点设置、API 密钥与报告不会删除。此操作不可撤销；发生冲突或失败时会停止，部分步骤可能已完成。"
        confirmLabel="确认清除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => run(clearAllData, "所有数据已清除", () => setClearOpen(false))}
        loading={isPending}
      />
    </>
  );
}

function DataHealthPanel({
  health,
  totals,
  metadata,
}: {
  health: {
    totalRecords: number;
    dateCompleteness: number;
    categoryCompleteness: number;
    amountCompleteness: number;
    accountCompleteness: number;
    missingDates: number;
    futureDates: number;
    zeroAmounts: number;
    negativeAmounts: number;
    missingSecondaryMappings: number;
    unmappedTertiaryCategories: string[];
  };
  totals: { transferCount: number };
  metadata: {
    accounts: string[];
    categories: string[];
    currencies: string[];
    tags: string[];
  };
}) {
  const healthScore = getHealthScore(health);
  const issueCount =
    health.missingDates + health.futureDates + health.zeroAmounts + health.negativeAmounts;

  return (
    <>
      <KpiStrip
        columns={4}
        items={[
          {
            title: "健康综合评分",
            value: `${healthScore.toFixed(0)}%`,
            subtitle: `数据质量${getHealthLabel(healthScore)}`,
            icon: Activity,
            variant: healthScore >= 90 ? "income" : healthScore >= 70 ? "warning" : "expense",
          },
          {
            title: "交易记录总数",
            value: health.totalRecords.toLocaleString(),
            subtitle: `另含 ${totals.transferCount.toLocaleString()} 条转账`,
            icon: FileText,
            variant: "primary",
          },
          {
            title: "待核查异常",
            value: `${issueCount} 条`,
            subtitle: `无效日期 ${health.missingDates} · 未来日期 ${health.futureDates} · 零/负金额 ${health.zeroAmounts + health.negativeAmounts}`,
            icon: AlertTriangle,
            variant: issueCount > 0 ? "warning" : "neutral",
          },
          {
            title: "未映射三级分类",
            value: `${health.unmappedTertiaryCategories.length} 个`,
            subtitle: `涉及 ${health.missingSecondaryMappings} 条记录`,
            icon: Tag,
            variant: health.unmappedTertiaryCategories.length > 0 ? "warning" : "neutral",
          },
        ]}
      />

      <SectionCard
        icon={Activity}
        title="字段完整性与异常检测"
        description="基于全库交易流水的 SQL 实时完整性扫描"
        bodyClassName="space-y-5"
      >
        <div className="flex flex-wrap gap-2">
          {health.missingDates > 0 && (
            <Badge tone="danger" className="gap-1 whitespace-nowrap">
              <XCircle className="size-3" />
              {health.missingDates} 无效日期
            </Badge>
          )}
          {health.futureDates > 0 && (
            <Badge tone="warning" className="gap-1 whitespace-nowrap">
              <AlertTriangle className="size-3" />
              {health.futureDates} 未来日期
            </Badge>
          )}
          {health.zeroAmounts > 0 && (
            <Badge tone="warning" className="gap-1 whitespace-nowrap">
              <AlertTriangle className="size-3" />
              {health.zeroAmounts} 零金额
            </Badge>
          )}
          {health.negativeAmounts > 0 && (
            <Badge tone="danger" className="gap-1 whitespace-nowrap">
              <XCircle className="size-3" />
              {health.negativeAmounts} 负金额
            </Badge>
          )}
          {issueCount === 0 && (
            <Badge tone="success" className="gap-1 whitespace-nowrap">
              <CheckCircle className="size-3" />
              全库无日期或金额异常
            </Badge>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {(
            [
              ["日期完整性", health.dateCompleteness, Calendar],
              ["分类完整性", health.categoryCompleteness, Tag],
              ["金额有效性", health.amountCompleteness, FileText],
              ["账户信息", health.accountCompleteness, Wallet],
            ] as const
          ).map(([name, pct, Icon]) => (
            <div key={name} className="space-y-1.5">
              <div className="flex items-center justify-between text-basalt-xs">
                <span className="flex items-center gap-1.5 text-basalt-muted-foreground">
                  <Icon className="size-3.5" />
                  {name}
                </span>
                <span className="font-medium tabular-nums">{pct.toFixed(1)}%</span>
              </div>
              <Meter
                hideValue
                value={pct}
                tone={pct >= 95 ? "success" : pct >= 80 ? "warning" : "danger"}
                aria-label={name}
              />
            </div>
          ))}
        </div>

        {health.missingSecondaryMappings > 0 && (
          <Banner
            tone="warning"
            icon={<AlertTriangle className="size-4" />}
            title="分类映射缺失"
            description={
              <div className="space-y-2">
                <p>{health.missingSecondaryMappings} 条记录的三级分类尚未映射到有效二级分类</p>
                <div className="flex flex-wrap gap-1.5">
                  {health.unmappedTertiaryCategories.slice(0, 12).map((cat) => (
                    <Badge key={cat} variant="outline" tone="warning" className="whitespace-nowrap">
                      {cat}
                    </Badge>
                  ))}
                  {health.unmappedTertiaryCategories.length > 12 && (
                    <Badge variant="outline" className="whitespace-nowrap">
                      +{health.unmappedTertiaryCategories.length - 12}
                    </Badge>
                  )}
                </div>
              </div>
            }
          />
        )}
      </SectionCard>

      <SectionCard
        title="基础维度覆盖"
        description="全库交易与转账中已识别的币种、账户、一级分类与标签"
      >
        <DescriptionList>
          <DescriptionList.Item term="币种">
            {metadata.currencies.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {metadata.currencies.map((c) => (
                  <Badge key={c} variant="soft" className="whitespace-nowrap">
                    {c}
                  </Badge>
                ))}
              </div>
            ) : (
              "—"
            )}
          </DescriptionList.Item>
          <DescriptionList.Item term={`资金账户 (${metadata.accounts.length})`}>
            {metadata.accounts.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {metadata.accounts.slice(0, 12).map((a) => (
                  <Badge key={a} variant="soft" className="whitespace-nowrap">
                    {a}
                  </Badge>
                ))}
                {metadata.accounts.length > 12 && (
                  <Badge variant="outline" className="whitespace-nowrap">
                    +{metadata.accounts.length - 12}
                  </Badge>
                )}
              </div>
            ) : (
              "—"
            )}
          </DescriptionList.Item>
          <DescriptionList.Item term={`一级分类 (${metadata.categories.length})`}>
            {metadata.categories.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {metadata.categories.slice(0, 16).map((c) => (
                  <Badge key={c} variant="outline" className="whitespace-nowrap">
                    {c}
                  </Badge>
                ))}
                {metadata.categories.length > 16 && (
                  <Badge variant="outline" className="whitespace-nowrap">
                    +{metadata.categories.length - 16}
                  </Badge>
                )}
              </div>
            ) : (
              "—"
            )}
          </DescriptionList.Item>
          <DescriptionList.Item term={`标签 (${metadata.tags.length})`}>
            {metadata.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {metadata.tags.slice(0, 12).map((t) => (
                  <Badge key={t} variant="outline" className="whitespace-nowrap">
                    {t}
                  </Badge>
                ))}
                {metadata.tags.length > 12 && (
                  <Badge variant="outline" className="whitespace-nowrap">
                    +{metadata.tags.length - 12}
                  </Badge>
                )}
              </div>
            ) : (
              "暂无标签"
            )}
          </DescriptionList.Item>
        </DescriptionList>
      </SectionCard>
    </>
  );
}
