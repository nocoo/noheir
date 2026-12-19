import { Button } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Input } from "@nocoo/basalt/components/input";
import { Skeleton } from "@nocoo/basalt/components/skeleton";
import { toast } from "@nocoo/basalt/components/toast";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  History,
  Pencil,
  Settings2,
  X,
} from "@nocoo/basalt/icons";
import { useRef, useState, useTransition } from "react";

import { updateContributionLog } from "@/app/actions";
import { ProductBadge } from "@/components/shared/colored-badge";
import { IconBtn, SectionTitle } from "@/components/shared/ui-primitives";
import type { ContributionOperationType, DomainContributionLog } from "@/domain/types";
import { formatCurrencyFull } from "@/lib/chart-config";
import { formatOperationDate } from "@/lib/local-date";
import { cn } from "@/lib/utils";

export const LOG_OP_META: Record<
  ContributionOperationType,
  { label: string; icon: typeof ArrowDownLeft; dot: string; text: string; flowColor: string }
> = {
  invest: {
    label: "投入",
    icon: ArrowDownLeft,
    dot: "bg-basalt-success",
    text: "text-basalt-success",
    flowColor: "text-income",
  },
  withdraw: {
    label: "取出",
    icon: ArrowUpRight,
    dot: "bg-basalt-danger",
    text: "text-basalt-danger",
    flowColor: "text-expense",
  },
  adjust: {
    label: "调整",
    icon: Settings2,
    dot: "bg-basalt-primary",
    text: "text-basalt-primary",
    flowColor: "text-basalt-primary",
  },
};

export const LOG_SOURCES = [
  ["manual", "手动", "手动录入"],
  ["auto", "自动", "自动记录"],
  ["import", "迁移", "数据迁移"],
  ["mcp", "历史外部记录", "历史外部记录"],
  ["api", "外部 API", "外部 API"],
] as const;

export function UnitLogTimeline({
  logs,
  loading,
  onRefresh,
  limit = 500,
}: {
  logs: DomainContributionLog[];
  loading: boolean;
  onRefresh: () => void;
  limit?: number;
}) {
  const [editing, setEditing] = useState<DomainContributionLog | null>(null);
  const [draftPnl, setDraftPnl] = useState("");
  const [pnlError, setPnlError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const pnlInputRef = useRef<HTMLInputElement>(null);
  const totalPnl = logs.reduce((sum, l) => sum + (l.pnl ?? 0), 0);

  const savePnl = (log: DomainContributionLog) => {
    const trimmed = draftPnl.trim();
    if (trimmed !== "" && Number.isNaN(Number(trimmed))) {
      setPnlError("请输入有效数字");
      pnlInputRef.current?.focus();
      return;
    }
    setPnlError(null);
    startTransition(async () => {
      const res = await updateContributionLog(
        log.id,
        { pnl: trimmed === "" ? null : Number(trimmed) },
        editing?.version,
      );
      if (res.success) {
        toast.success("损益已更新");
        setEditing(null);
        onRefresh();
      } else {
        setPnlError(res.error);
      }
    });
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-label="加载历史记录"
        className="flex min-h-0 flex-col gap-4 lg:h-full"
      >
        <div className="flex h-4 shrink-0 items-center">
          <SectionTitle icon={<History className="size-3" />} label="历史记录" />
        </div>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="block" height={56} />
        ))}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 lg:h-full">
      <div className="flex h-4 shrink-0 items-center justify-between">
        <SectionTitle icon={<History className="size-3" />} label="历史记录" />
        {totalPnl !== 0 && (
          <span
            className={cn(
              "font-mono text-basalt-xs tabular-nums",
              totalPnl > 0 ? "text-basalt-success" : "text-basalt-danger",
            )}
          >
            累计损益 {totalPnl > 0 ? "+" : ""}
            {formatCurrencyFull(totalPnl)}
          </span>
        )}
      </div>

      {pnlError && (
        <p role="alert" className="text-basalt-xs text-basalt-danger-solid">
          {pnlError}
        </p>
      )}

      {logs.length === 0 ? (
        <p className="text-basalt-muted-foreground py-6 text-center text-basalt-xs lg:flex-1">
          暂无历史记录
        </p>
      ) : (
        <ul className="divide-basalt-border min-h-0 divide-y lg:flex-1 lg:overflow-y-auto">
          {logs.map((log) => {
            const meta = LOG_OP_META[log.operationType] ?? LOG_OP_META.adjust;
            const Icon = meta.icon;
            const isEditing = editing?.id === log.id;
            const logCtx = `${formatOperationDate(log.operationDate)} ${meta.label}`;

            return (
              <li key={log.id} className={cn("space-y-1.5 py-3", log.isDeleted && "opacity-50")}>
                <div className="flex items-center gap-2">
                  <span className={cn("size-2 shrink-0 rounded-full", meta.dot)} />
                  <Icon className={cn("size-3.5 shrink-0", meta.text)} />
                  <span className="shrink-0 text-basalt-xs font-medium">{meta.label}</span>
                  <span className="text-basalt-muted-foreground shrink-0 font-mono text-basalt-xs tabular-nums">
                    {formatOperationDate(log.operationDate)}
                  </span>
                  <span
                    className={cn(
                      "ml-auto shrink-0 font-mono text-basalt-xs tabular-nums",
                      log.amount > 0 && "text-income",
                      log.amount < 0 && "text-expense",
                      log.amount === 0 && "text-basalt-muted-foreground",
                    )}
                  >
                    {log.amount > 0 ? "+" : ""}
                    {formatCurrencyFull(log.amount)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pl-4">
                  {(log.productName ?? log.product?.name) && (
                    <ProductBadge
                      productName={log.productName ?? log.product?.name ?? ""}
                      category={log.product?.category}
                    />
                  )}
                  <Badge variant="outline" className="shrink-0 text-basalt-sm font-normal">
                    {LOG_SOURCES.find((s) => s[0] === log.source)?.[1] ?? log.source}
                  </Badge>

                  {isEditing ? (
                    <span className="flex items-center gap-1">
                      <Input
                        ref={pnlInputRef}
                        type="number"
                        step="0.01"
                        value={draftPnl}
                        onChange={(e) => setDraftPnl(e.target.value)}
                        placeholder="损益"
                        className="w-24"
                        aria-invalid={pnlError ? true : undefined}
                        aria-label={`${logCtx} 损益`}
                      />
                      <IconBtn
                        icon={Check}
                        label={`保存 ${logCtx} 损益`}
                        onClick={() => savePnl(log)}
                        disabled={isPending}
                      />
                      <IconBtn
                        icon={X}
                        label={`取消编辑 ${logCtx} 损益`}
                        onClick={() => {
                          setEditing(null);
                          setPnlError(null);
                        }}
                        disabled={isPending}
                      />
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0 font-normal"
                      onClick={() => {
                        setEditing(log);
                        setDraftPnl(log.pnl != null ? String(log.pnl) : "");
                        setPnlError(null);
                      }}
                      aria-label={`${log.pnl != null ? "编辑" : "记录"} ${logCtx} 损益`}
                    >
                      <Pencil className="size-2.5" />
                      {log.pnl != null ? (
                        <span
                          className={cn(
                            "font-mono tabular-nums",
                            log.pnl >= 0 ? "text-basalt-success" : "text-basalt-danger",
                          )}
                        >
                          {log.pnl > 0 ? "+" : ""}
                          {formatCurrencyFull(log.pnl)}
                        </span>
                      ) : (
                        "记录损益"
                      )}
                    </Button>
                  )}
                </div>

                {log.note && (
                  <p className="text-basalt-muted-foreground whitespace-pre-line pl-4 text-basalt-sm">
                    {log.note}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {logs.length >= limit && (
        <p className="text-basalt-muted-foreground shrink-0 text-center text-basalt-sm">
          仅显示最近 {limit} 条
        </p>
      )}
    </div>
  );
}
