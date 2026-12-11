import { Button, Input, Label, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { toast } from "@nocoo/basalt/components/toast";
import { AlertCircle, Anchor, Calendar, Check, Plus, Save, Trash2 } from "@nocoo/basalt/icons";
import { useState, useTransition } from "react";
import { useRevalidator } from "react-router";
import { reconcileAccountBalance, saveBalanceAnchors } from "@/app/actions/settings-actions";
import { FinancialSnapshotNotice } from "@/components/shared/financial-snapshot-notice";
import type { AccountBalanceItem, BalanceDirection } from "@/domain/api-contract";
import { groupAnchorsByAccount } from "@/domain/settings/balance-anchors";
import type { BalanceAnchor } from "@/domain/types";
import { getLocalDateString } from "@/lib/local-date";

const DIRECTION_LABELS: Record<Exclude<BalanceDirection, null>, string> = {
  exact: "锚点当日",
  forward: "向后推算",
  backward: "历史倒推",
};

function formatSignedCents(cents: number, currency: string): string {
  const sign = cents > 0 ? "+" : cents < 0 ? "-" : "";
  return `${sign}${currency} ${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface BalanceAnchorsClientProps {
  accounts: string[];
  revision: number;
  initialAnchors: BalanceAnchor[];
  balances: AccountBalanceItem[];
  asOf: string;
}

export function BalanceAnchorsClient({
  accounts,
  initialAnchors,
  revision,
  balances,
  asOf,
}: BalanceAnchorsClientProps) {
  const revalidator = useRevalidator();
  const [isPending, startTransition] = useTransition();

  const [anchors, setAnchors] = useState<BalanceAnchor[]>(initialAnchors);
  const [baseRevision, setBaseRevision] = useState(revision);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [balance, setBalance] = useState("");
  const [currency, setCurrency] = useState("CNY");

  // Reconcile state
  const [reconciling, setReconciling] = useState<AccountBalanceItem | null>(null);
  const [actualInput, setActualInput] = useState("");
  const [reconcileDate, setReconcileDate] = useState(asOf);
  const [reconcileMode, setReconcileMode] = useState<"anchor_only" | "adjust_and_anchor">(
    "adjust_and_anchor",
  );
  const [reconcileNote, setReconcileNote] = useState("");

  const anchorsByAccount = groupAnchorsByAccount(anchors);

  const openReconcile = (item: AccountBalanceItem) => {
    setReconciling(item);
    setActualInput(
      item.reconstructedBalanceCents !== null
        ? (item.reconstructedBalanceCents / 100).toFixed(2)
        : "",
    );
    setReconcileDate(asOf);
    setReconcileMode(item.reconstructedBalanceCents !== null ? "adjust_and_anchor" : "anchor_only");
    setReconcileNote("");
  };

  const parsedActualCents =
    actualInput.trim() !== "" && Number.isFinite(Number(actualInput))
      ? Math.round(Number(actualInput) * 100)
      : null;
  const previewDeltaCents =
    reconciling && reconciling.reconstructedBalanceCents !== null && parsedActualCents !== null
      ? parsedActualCents - reconciling.reconstructedBalanceCents
      : null;

  const handleConfirmReconcile = () => {
    if (!reconciling || parsedActualCents === null || !reconcileDate) return;
    startTransition(async () => {
      const result = await reconcileAccountBalance({
        accountName: reconciling.account,
        currency: reconciling.currency,
        date: reconcileDate,
        actualBalanceCents: parsedActualCents,
        mode: reconcileMode,
        note: reconcileNote.trim() ? reconcileNote.trim() : null,
      });
      if (result.success) {
        toast.success(result.data.transactionId ? "余额已校准并补记对账流水" : "余额锚点已更新");
        setReconciling(null);
        revalidator.revalidate();
      } else {
        toast.danger(result.error);
      }
    });
  };

  const handleAddAnchor = () => {
    if (!selectedAccount || !selectedDate || balance === "" || !Number.isFinite(Number(balance)))
      return;

    const newAnchor: BalanceAnchor = {
      accountName: selectedAccount,
      date: selectedDate,
      balance: parseFloat(balance),
      currency,
    };

    const filtered = anchors.filter(
      (a) =>
        !(a.accountName === selectedAccount && a.date === selectedDate && a.currency === currency),
    );

    setAnchors([...filtered, newAnchor]);
    setSelectedAccount("");
    setSelectedDate("");
    setBalance("");
  };

  const handleRemoveAnchor = (accountName: string, date: string, currency: string | undefined) => {
    setAnchors((prev) =>
      prev.filter(
        (a) => !(a.accountName === accountName && a.date === date && a.currency === currency),
      ),
    );
  };

  const handleSave = () => {
    startTransition(async () => {
      const result = await saveBalanceAnchors(anchors, baseRevision);
      if (result.success) {
        toast.success("余额锚点已保存");
        revalidator.revalidate();
      } else {
        toast.danger(result.error);
      }
    });
  };

  return (
    <div className="space-y-6">
      <FinancialSnapshotNotice
        changed={baseRevision !== revision}
        onReset={() => {
          setAnchors(initialAnchors);
          setBaseRevision(revision);
        }}
      />
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Anchor className="text-basalt-primary size-6" />
            余额校准与锚点设置
          </span>
        }
        description={`截至 ${asOf} 的活跃账户余额推算与一键校准（支持双向推算与自动对账调整）`}
      />

      {/* Info Alert */}
      <Banner
        role="alert"
        icon={<AlertCircle className="size-4" />}
        description={
          <>
            余额锚点是指某一天<strong>结束时的余额</strong>
            。系统支持从已有锚点向前推算或向历史倒推；校准时可选择仅更新锚点，或自动生成一笔对账调整流水。
          </>
        }
      />

      {/* Reconcile Workbench */}
      {reconciling && (
        <LayerCard>
          <LayerCard.Header className="items-stretch flex-col gap-1.5">
            <h3 className="font-semibold leading-none tracking-tight text-basalt-foreground text-base">
              校准余额：{reconciling.account} ({reconciling.currency})
            </h3>
            <p className="text-sm text-basalt-muted-foreground">
              当前推算余额：
              {reconciling.reconstructedBalanceCents !== null
                ? `${reconciling.currency} ${(reconciling.reconstructedBalanceCents / 100).toFixed(2)}`
                : "未知（首次建锚）"}
            </p>
          </LayerCard.Header>
          <LayerCard.Body className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="space-y-2">
                <Label>校准日期</Label>
                <Input
                  type="date"
                  value={reconcileDate}
                  onChange={(e) => setReconcileDate(e.target.value)}
                  max={getLocalDateString()}
                />
              </div>
              <div className="space-y-2">
                <Label>实际余额 ({reconciling.currency})</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={actualInput}
                  onChange={(e) => setActualInput(e.target.value)}
                  placeholder="输入实际余额"
                />
              </div>
              <div className="space-y-2">
                <Label>校准方式</Label>
                <Select
                  value={reconcileMode}
                  onValueChange={(v) => setReconcileMode(v as "anchor_only" | "adjust_and_anchor")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="adjust_and_anchor">补记对账流水 + 更新锚点</SelectItem>
                    <SelectItem value="anchor_only">仅更新该日锚点</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>备注（可选）</Label>
                <Input
                  value={reconcileNote}
                  onChange={(e) => setReconcileNote(e.target.value)}
                  placeholder="如：月底对账"
                />
              </div>
            </div>

            {previewDeltaCents !== null && (
              <div className="bg-basalt-secondary flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-sm">
                <span>
                  差额预览：
                  <strong
                    className={
                      previewDeltaCents > 0
                        ? "text-income ml-1"
                        : previewDeltaCents < 0
                          ? "text-expense ml-1"
                          : "ml-1"
                    }
                  >
                    {formatSignedCents(previewDeltaCents, reconciling.currency)}
                  </strong>
                </span>
                {reconcileMode === "adjust_and_anchor" && previewDeltaCents !== 0 && (
                  <span className="text-basalt-muted-foreground text-xs">
                    将自动补记：余额调整 /{" "}
                    {previewDeltaCents > 0 ? "投资收入 / 对账收入" : "系统支出 / 对账支出"}
                  </span>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReconciling(null)} disabled={isPending}>
                取消
              </Button>
              <Button
                onClick={handleConfirmReconcile}
                disabled={isPending || parsedActualCents === null || !reconcileDate}
              >
                <Check className="mr-1.5 size-4" />
                {isPending ? "提交中..." : "确认校准"}
              </Button>
            </div>
          </LayerCard.Body>
        </LayerCard>
      )}

      {/* Active Account Reconstructed Balances */}
      <LayerCard>
        <LayerCard.Header className="items-stretch flex-col gap-1.5">
          <h3 className="font-semibold leading-none tracking-tight text-basalt-foreground text-base">
            活跃账户余额一览 ({balances.length})
          </h3>
          <p className="text-sm text-basalt-muted-foreground">
            已销户账户已自动隐藏；点击「校准」可实时核对差额并更新锚点
          </p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          {balances.length === 0 ? (
            <div className="text-basalt-muted-foreground py-6 text-center text-sm">
              暂无活跃账户余额数据
            </div>
          ) : (
            <div className="space-y-2">
              {balances.map((item) => (
                <div
                  key={`${item.account}-${item.currency}`}
                  className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.account}</span>
                      <Badge variant="outline" className="text-xs">
                        {item.currency}
                      </Badge>
                      {item.direction ? (
                        <Badge variant="soft" className="text-xs">
                          {DIRECTION_LABELS[item.direction]}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-xs text-amber-600">
                          未知
                        </Badge>
                      )}
                      {!item.includeInNetWorth && (
                        <Badge variant="outline" className="text-xs">
                          不计净资产
                        </Badge>
                      )}
                    </div>
                    <p className="text-basalt-muted-foreground text-xs">
                      {item.anchorDate ? `锚点日期：${item.anchorDate}` : "尚未设置余额锚点"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">
                      {item.reconstructedBalanceCents !== null
                        ? `${item.currency} ${(item.reconstructedBalanceCents / 100).toLocaleString(
                            "en-US",
                            { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                          )}`
                        : "—"}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => openReconcile(item)}>
                      校准
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </LayerCard.Body>
      </LayerCard>

      {/* Add New Anchor */}
      <LayerCard>
        <LayerCard.Header className="items-stretch flex-col gap-1.5">
          <h3 className="font-semibold leading-none tracking-tight text-basalt-foreground text-base">
            手动添加余额锚点
          </h3>
          <p className="text-sm text-basalt-muted-foreground">为指定账户设置某日期的已知余额</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
            <div className="space-y-2">
              <Label>账户</Label>
              <Select value={selectedAccount} onValueChange={setSelectedAccount}>
                <SelectTrigger>
                  <SelectValue placeholder="选择账户" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((account) => (
                    <SelectItem key={account} value={account}>
                      {account}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>日期</Label>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                max={getLocalDateString()}
              />
            </div>

            <div className="space-y-2">
              <Label>余额</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={balance}
                onChange={(e) => setBalance(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>币种</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger aria-label="币种">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["CNY", "USD", "HKD"].map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                onClick={handleAddAnchor}
                disabled={!selectedAccount || !selectedDate || balance === ""}
                className="w-full"
              >
                <Plus className="mr-1 size-4" />
                添加
              </Button>
            </div>
          </div>
        </LayerCard.Body>
      </LayerCard>

      {/* Existing Anchors */}
      <LayerCard>
        <LayerCard.Header className="items-stretch flex-col gap-1.5">
          <h3 className="font-semibold leading-none tracking-tight text-basalt-foreground text-base">
            已设置的余额锚点 ({anchors.length})
          </h3>
          <p className="text-sm text-basalt-muted-foreground">按账户分组显示所有余额锚点</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          {Object.keys(anchorsByAccount).length === 0 ? (
            <div className="text-basalt-muted-foreground py-8 text-center">暂无余额锚点</div>
          ) : (
            <div className="space-y-4">
              {Object.entries(anchorsByAccount).map(([accountName, acctAnchors]) => (
                <div key={accountName} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-medium">{accountName}</h4>
                    <Badge variant="soft">{acctAnchors.length} 个锚点</Badge>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {acctAnchors.map((anchor) => (
                      <div
                        key={`${anchor.accountName}-${anchor.date}-${anchor.currency}`}
                        className="bg-basalt-secondary flex items-center justify-between rounded-lg p-3"
                      >
                        <div className="flex flex-1 items-center gap-4">
                          <div className="flex items-center gap-2 text-sm">
                            <Calendar className="text-basalt-muted-foreground size-4" />
                            <span className="font-medium">{anchor.date}</span>
                          </div>
                          <div className="text-sm">
                            <span className="text-basalt-muted-foreground">余额: </span>
                            <span className="font-semibold">
                              {anchor.currency ?? "CNY"} {anchor.balance.toFixed(2)}
                            </span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`移除 ${anchor.accountName} ${anchor.date} ${anchor.currency ?? "CNY"} 锚点`}
                          onClick={() =>
                            handleRemoveAnchor(anchor.accountName, anchor.date, anchor.currency)
                          }
                          className="text-basalt-muted-foreground hover:text-basalt-destructive"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </LayerCard.Body>
      </LayerCard>

      {/* Save */}
      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={isPending}>
          <Save className="mr-2 size-4" />
          {isPending ? "保存中..." : "保存设置"}
        </Button>
      </div>
    </div>
  );
}
