import { Button, ConfirmDialog, LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@nocoo/basalt/components/collapsible";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Separator } from "@nocoo/basalt/components/separator";
import { toast } from "@nocoo/basalt/components/toast";
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle,
  ChevronDown,
  Database,
  Download,
  FileText,
  Tag,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  XCircle,
} from "@nocoo/basalt/icons";
import { useRef, useState, useTransition } from "react";
import { useNavigate, useRevalidator } from "react-router";
import { clearAllData, exportBackup, restoreBackup } from "@/app/actions/data-actions";
import type { DataHealthMetrics, DataSummary } from "@/domain/data-management";
import {
  formatCurrency,
  getHealthColorClass,
  getHealthLabel,
  getHealthScore,
} from "@/domain/data-management";
import { cn } from "@/lib/utils";

export function ManageClient({
  dataSummary,
  healthMetrics,
}: {
  dataSummary: DataSummary;
  healthMetrics: DataHealthMetrics;
}) {
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"idle" | "export" | "import">("idle");
  const [clearOpen, setClearOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [expandedYears, setExpandedYears] = useState<Set<number>>(() => new Set());

  const healthScore = getHealthScore(healthMetrics);
  const healthLabel = getHealthLabel(healthScore);
  const healthColor = getHealthColorClass(healthScore);
  const hasData = dataSummary.totalTransactions > 0 || dataSummary.totalTransfers > 0;

  const toggleYear = (year: number) =>
    setExpandedYears((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });

  const handleExport = async () => {
    setBusy("export");
    try {
      const res = await exportBackup();
      if (res.success) {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `noheir-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success("数据已导出");
      } else {
        toast.danger(res.error);
      }
    } finally {
      setBusy("idle");
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy("import");
    try {
      const data = JSON.parse(await file.text()) as Record<string, unknown>;
      const res = await restoreBackup({
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
        transfers: Array.isArray(data.transfers) ? data.transfers : [],
      });
      if (res.success) {
        toast.success(`导入完成: ${res.data.transactions}条交易, ${res.data.transfers}条转账`);
        revalidator.revalidate();
      } else {
        toast.danger(res.error);
      }
    } catch {
      toast.danger("文件解析失败，请确保是有效的 JSON 备份文件");
    } finally {
      setBusy("idle");
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Database className="size-5 text-basalt-primary" />
            数据管理
          </span>
        }
        description="查看数据概览、导出备份与管理数据"
      />

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            数据总览
          </h3>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1 space-y-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            {[
              { label: "覆盖年份", value: String(dataSummary.years.length) },
              { label: "交易记录", value: dataSummary.totalTransactions.toLocaleString() },
              { label: "转账记录", value: dataSummary.totalTransfers.toLocaleString() },
              {
                label: "总收入",
                value: formatCurrency(dataSummary.totalIncome),
                tone: "text-income",
              },
              {
                label: "总支出",
                value: formatCurrency(dataSummary.totalExpense),
                tone: "text-expense",
              },
            ].map((m) => (
              <div key={m.label}>
                <p className="text-basalt-xs text-basalt-muted-foreground">{m.label}</p>
                <p className={cn("font-display text-basalt-xl font-semibold tabular-nums", m.tone)}>
                  {m.value}
                </p>
              </div>
            ))}
          </div>
          {dataSummary.totalAccounts.length > 0 && (
            <>
              <Separator />
              <div className="space-y-3">
                <ChipPreview
                  label="资金账户"
                  items={dataSummary.totalAccounts}
                  max={10}
                  variant="soft"
                />
                <ChipPreview
                  label="一级分类"
                  items={dataSummary.totalCategories}
                  max={12}
                  variant="outline"
                />
              </div>
            </>
          )}
        </LayerCard.Body>
      </LayerCard>

      {hasData && (
        <LayerCard>
          <LayerCard.Header className="flex-col items-stretch gap-1">
            <h3 className="flex items-center gap-2 text-basalt-base font-semibold tracking-tight text-basalt-foreground">
              <Activity className="size-4 text-basalt-primary" />
              数据健康度
            </h3>
            <p className="text-basalt-sm text-basalt-muted-foreground">数据完整性和有效性评估</p>
          </LayerCard.Header>
          <LayerCard.Body className="min-h-0 flex-1 space-y-5">
            <div className="flex items-center gap-6">
              <div className={cn("font-display text-4xl font-semibold tabular-nums", healthColor)}>
                {healthScore.toFixed(0)}%
              </div>
              <div className="flex-1 space-y-2">
                <Meter hideValue value={healthScore} aria-label="数据健康度" />
                <p className={cn("text-basalt-sm font-medium", healthColor)}>
                  数据质量{healthLabel}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="gap-1">
                    <FileText className="size-3" />
                    {healthMetrics.totalRecords} 条记录
                  </Badge>
                  {healthMetrics.missingDates > 0 && (
                    <Badge tone="danger" className="gap-1">
                      <XCircle className="size-3" />
                      {healthMetrics.missingDates} 无效日期
                    </Badge>
                  )}
                  {healthMetrics.zeroAmounts > 0 && (
                    <Badge tone="warning" className="gap-1">
                      <AlertTriangle className="size-3" />
                      {healthMetrics.zeroAmounts} 零金额
                    </Badge>
                  )}
                  {healthMetrics.missingDates === 0 && healthMetrics.zeroAmounts === 0 && (
                    <Badge tone="success" className="gap-1">
                      <CheckCircle className="size-3" />
                      无异常
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {(
                [
                  ["日期完整性", healthMetrics.dateCompleteness, Calendar],
                  ["分类完整性", healthMetrics.categoryCompleteness, Tag],
                  ["金额有效性", healthMetrics.amountCompleteness, FileText],
                  ["账户信息", healthMetrics.accountCompleteness, Wallet],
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

            {healthMetrics.missingSecondaryMappings > 0 && (
              <Banner
                tone="warning"
                icon={<AlertTriangle className="size-4" />}
                title="分类映射缺失"
                description={
                  <div className="space-y-2">
                    <p>
                      {healthMetrics.missingSecondaryMappings}{" "}
                      条记录的三级分类未找到对应的二级分类映射
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {healthMetrics.unmappedTertiaryCategories.slice(0, 8).map((cat) => (
                        <Badge key={cat} tone="warning" variant="outline">
                          {cat}
                        </Badge>
                      ))}
                      {healthMetrics.unmappedTertiaryCategories.length > 8 && (
                        <Badge variant="outline">
                          +{healthMetrics.unmappedTertiaryCategories.length - 8}
                        </Badge>
                      )}
                    </div>
                  </div>
                }
              />
            )}
          </LayerCard.Body>
        </LayerCard>
      )}

      {dataSummary.yearlyStats.length > 0 && (
        <LayerCard>
          <LayerCard.Header className="flex-col items-stretch gap-1">
            <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
              年度数据明细
            </h3>
            <p className="text-basalt-sm text-basalt-muted-foreground">点击展开查看每年详细统计</p>
          </LayerCard.Header>
          <LayerCard.Body className="min-h-0 flex-1 space-y-2">
            {dataSummary.yearlyStats.map((stats) => {
              const open = expandedYears.has(stats.year);
              return (
                <Collapsible
                  key={stats.year}
                  open={open}
                  onOpenChange={() => toggleYear(stats.year)}
                >
                  <CollapsibleTrigger asChild>
                    <Button variant="outline" className="w-full justify-between">
                      <span className="flex items-center gap-3">
                        <Badge variant="solid" className="font-semibold tabular-nums">
                          {stats.year}
                        </Badge>
                        <span className="text-basalt-sm text-basalt-muted-foreground tabular-nums">
                          {stats.transactionCount} 条交易
                          {stats.transferCount > 0 && ` / ${stats.transferCount} 条转账`}
                        </span>
                      </span>
                      <span className="flex items-center gap-4 tabular-nums">
                        <span className="text-basalt-sm font-medium text-income">
                          +{formatCurrency(stats.totalIncome)}
                        </span>
                        <span className="text-basalt-sm font-medium text-expense">
                          -{formatCurrency(stats.totalExpense)}
                        </span>
                        <ChevronDown
                          className={cn(
                            "size-4 text-basalt-muted-foreground transition-transform duration-150",
                            open && "rotate-180",
                          )}
                        />
                      </span>
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent unstyled className="pt-2">
                    <LayerCard.Well className="space-y-4">
                      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                        {[
                          {
                            label: "收入笔数",
                            value: String(stats.incomeCount),
                            tone: "text-income",
                          },
                          {
                            label: "支出笔数",
                            value: String(stats.expenseCount),
                            tone: "text-expense",
                          },
                          {
                            label: "净收入",
                            value: formatCurrency(stats.netAmount),
                            tone: stats.netAmount >= 0 ? "text-income" : "text-expense",
                          },
                          { label: "覆盖月份", value: `${stats.monthsCovered.length}/12` },
                        ].map((m) => (
                          <div key={m.label}>
                            <p className="text-basalt-xs text-basalt-muted-foreground">{m.label}</p>
                            <p
                              className={cn(
                                "font-display text-basalt-lg font-semibold tabular-nums",
                                m.tone,
                              )}
                            >
                              {m.value}
                            </p>
                          </div>
                        ))}
                      </div>
                      {stats.dateRange && (
                        <div className="flex items-center gap-2 text-basalt-sm text-basalt-muted-foreground tabular-nums">
                          <Calendar className="size-4" />
                          <span>
                            数据范围: {stats.dateRange.start} ~ {stats.dateRange.end}
                          </span>
                        </div>
                      )}
                      <div className="space-y-2">
                        <ChipPreview
                          label="涉及账户"
                          items={stats.accounts}
                          max={6}
                          variant="soft"
                        />
                        <ChipPreview
                          label="一级分类"
                          items={stats.categories}
                          max={8}
                          variant="outline"
                        />
                      </div>
                      <div>
                        <p className="mb-2 text-basalt-xs text-basalt-muted-foreground">
                          月份覆盖情况
                        </p>
                        <div className="flex gap-1">
                          {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                            <div
                              key={month}
                              className={cn(
                                "flex size-6 items-center justify-center rounded-basalt-sm text-basalt-xs tabular-nums",
                                stats.monthsCovered.includes(month)
                                  ? "bg-basalt-primary text-basalt-primary-foreground"
                                  : "bg-basalt-muted text-basalt-muted-foreground",
                              )}
                            >
                              {month}
                            </div>
                          ))}
                        </div>
                      </div>
                    </LayerCard.Well>
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </LayerCard.Body>
        </LayerCard>
      )}

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
            数据操作
          </h3>
          <p className="text-basalt-sm text-basalt-muted-foreground">导出备份、导入数据</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Button onClick={handleExport} disabled={busy === "export"} className="w-full">
              <Download className="mr-2 size-4" />
              {busy === "export" ? "导出中..." : "导出 JSON 备份"}
            </Button>
            <Button
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={busy === "import"}
              className="w-full"
            >
              <Upload className="mr-2 size-4" />
              {busy === "import" ? "导入中..." : "导入备份文件"}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              onChange={handleFileSelected}
              className="hidden"
            />
            <Button variant="outline" onClick={() => navigate("/import")} className="w-full">
              <TrendingUp className="mr-2 size-4" />
              导入交易/转账
            </Button>
          </div>
        </LayerCard.Body>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="flex items-center gap-2 text-basalt-base font-semibold tracking-tight text-basalt-destructive">
            <AlertTriangle className="size-4" />
            危险操作
          </h3>
          <p className="text-basalt-sm text-basalt-muted-foreground">
            以下操作不可撤销，请谨慎操作
          </p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <Button variant="destructive" onClick={() => setClearOpen(true)} disabled={isPending}>
            <Trash2 className="mr-2 size-4" />
            清除所有数据
          </Button>
        </LayerCard.Body>
      </LayerCard>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="清除所有数据"
        description="确定要删除所有交易记录、转账记录、产品和资本单位，并重置账户分类、余额锚点与财务假设吗？站点设置、API 密钥与报告不会删除。此操作不可撤销；发生冲突或失败时会停止，部分步骤可能已完成。"
        confirmLabel="确认清除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() =>
          startTransition(async () => {
            const res = await clearAllData();
            if (res.success) {
              toast.success("所有数据已清除");
              revalidator.revalidate();
            } else {
              toast.danger(res.error);
            }
            setClearOpen(false);
          })
        }
        loading={isPending}
      />
    </div>
  );
}

function ChipPreview({
  label,
  items,
  max,
  variant,
}: {
  label: string;
  items: string[];
  max: number;
  variant: "soft" | "outline";
}) {
  return (
    <div>
      <p className="mb-1.5 text-basalt-xs text-basalt-muted-foreground">
        {label} ({items.length})
      </p>
      <div className="flex flex-wrap gap-1">
        {items.slice(0, max).map((item) => (
          <Badge key={item} variant={variant}>
            {item}
          </Badge>
        ))}
        {items.length > max && <Badge variant="outline">+{items.length - max}</Badge>}
      </div>
    </div>
  );
}
