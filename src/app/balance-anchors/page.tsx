import { Button, Input, Label, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { toast } from "@nocoo/basalt/components/toast";
import { AlertCircle, Anchor, Calendar, Check, Plus, Save, Trash2 } from "@nocoo/basalt/icons";
import { useState, useTransition } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import { reconcileAccountBalance, saveBalanceAnchors } from "@/app/actions/settings-actions";
import { FinancialSnapshotNotice } from "@/components/shared/financial-snapshot-notice";
import { PageTitle, SectionCard, SelectField } from "@/components/shared/ui-primitives";
import type { AccountBalanceItem, BalanceDirection } from "@/domain/api-contract";
import { mergeAccountNames } from "@/domain/settings/account-types";
import { groupAnchorsByAccount } from "@/domain/settings/balance-anchors";
import type { BalanceAnchor } from "@/domain/types";
import { CURRENCIES } from "@/lib/capital-enums";
import { formatCents } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";

export interface BalanceAnchorsLoaderData {
  accounts: string[];
  revision: number;
  anchors: BalanceAnchor[];
  balances: AccountBalanceItem[];
  asOf: string;
}

export async function balanceAnchorsLoader(): Promise<BalanceAnchorsLoaderData> {
  const asOf = getLocalDateString();
  const [metadata, settingsResult, balancesResult] = await Promise.all([
    workerDbClient.getMetadata(),
    financeApi.listBalanceAnchors(),
    financeApi.getAccountBalances(asOf, { includeArchived: false }),
  ]);
  const revision = settingsResult.meta.dataRevision;
  if (revision === undefined) throw new Error("Missing financial data revision");
  return {
    accounts: mergeAccountNames(metadata.accounts, [], settingsResult.data),
    anchors: settingsResult.data.map(({ accountName, date, balanceCents, currency }) => ({
      accountName,
      date,
      balance: balanceCents / 100,
      currency,
    })),
    revision,
    balances: balancesResult.data,
    asOf,
  };
}

const DIRECTION_LABELS: Record<Exclude<BalanceDirection, null>, string> = {
  exact: "锚点当日",
  forward: "向后推算",
  backward: "历史倒推",
};
const sameAnchor = (
  a: BalanceAnchor,
  b: { accountName: string; date: string; currency?: string | undefined },
) => a.accountName === b.accountName && a.date === b.date && a.currency === b.currency;

export default function BalanceAnchorsPage() {
  const {
    accounts,
    anchors: initialAnchors,
    revision,
    balances,
    asOf,
  } = useLoaderData<BalanceAnchorsLoaderData>();
  const revalidator = useRevalidator();
  const [isPending, startTransition] = useTransition();
  const [anchors, setAnchors] = useState(initialAnchors);
  const [baseRevision, setBaseRevision] = useState(revision);
  const [draft, setDraft] = useState({ account: "", date: "", balance: "", currency: "CNY" });
  const [reconcile, setReconcile] = useState<{
    item: AccountBalanceItem;
    actual: string;
    date: string;
    mode: "anchor_only" | "adjust_and_anchor";
    note: string;
  } | null>(null);

  const anchorsByAccount = groupAnchorsByAccount(anchors);
  const parsedActualCents =
    reconcile && reconcile.actual.trim() !== "" && Number.isFinite(Number(reconcile.actual))
      ? Math.round(Number(reconcile.actual) * 100)
      : null;
  const previewDeltaCents =
    reconcile?.item.reconstructedBalanceCents != null && parsedActualCents !== null
      ? parsedActualCents - reconcile.item.reconstructedBalanceCents
      : null;

  const handleConfirmReconcile = () => {
    if (!reconcile || parsedActualCents === null || !reconcile.date) return;
    startTransition(async () => {
      const res = await reconcileAccountBalance({
        accountName: reconcile.item.account,
        currency: reconcile.item.currency,
        date: reconcile.date,
        actualBalanceCents: parsedActualCents,
        mode: reconcile.mode,
        note: reconcile.note.trim() || null,
      });
      if (res.success) {
        toast.success(res.data.transactionId ? "余额已校准并补记对账流水" : "余额锚点已更新");
        setReconcile(null);
        revalidator.revalidate();
      } else toast.danger(res.error);
    });
  };

  const handleAddAnchor = () => {
    if (
      !draft.account ||
      !draft.date ||
      draft.balance === "" ||
      !Number.isFinite(Number(draft.balance))
    )
      return;
    const entry: BalanceAnchor = {
      accountName: draft.account,
      date: draft.date,
      balance: parseFloat(draft.balance),
      currency: draft.currency,
    };
    setAnchors((prev) => [...prev.filter((a) => !sameAnchor(a, entry)), entry]);
    setDraft((d) => ({ ...d, account: "", date: "", balance: "" }));
  };

  return (
    <div className="space-y-basalt-layout">
      <FinancialSnapshotNotice
        changed={baseRevision !== revision}
        onReset={() => {
          setAnchors(initialAnchors);
          setBaseRevision(revision);
        }}
      />
      <PageHeader
        title={<PageTitle icon={Anchor}>余额校准与锚点设置</PageTitle>}
        description={`截至 ${asOf} 的活跃账户余额推算与一键校准（支持双向推算与自动对账调整）`}
      />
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

      {reconcile && (
        <SectionCard
          title={`校准余额：${reconcile.item.account} (${reconcile.item.currency})`}
          description={
            <span className="tabular-nums">
              当前推算余额：
              {reconcile.item.reconstructedBalanceCents !== null
                ? formatCents(reconcile.item.reconstructedBalanceCents, reconcile.item.currency)
                : "未知（首次建锚）"}
            </span>
          }
          bodyClassName="space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="space-y-1.5">
              <Label>校准日期</Label>
              <Input
                type="date"
                value={reconcile.date}
                onChange={(e) => setReconcile((r) => (r ? { ...r, date: e.target.value } : null))}
                max={getLocalDateString()}
              />
            </div>
            <div className="space-y-1.5">
              <Label>实际余额 ({reconcile.item.currency})</Label>
              <Input
                type="number"
                step="0.01"
                value={reconcile.actual}
                onChange={(e) => setReconcile((r) => (r ? { ...r, actual: e.target.value } : null))}
                placeholder="输入实际余额"
              />
            </div>
            <SelectField
              label="校准方式"
              value={reconcile.mode}
              options={[
                { value: "adjust_and_anchor", label: "补记对账流水 + 更新锚点" },
                { value: "anchor_only", label: "仅更新该日锚点" },
              ]}
              onChange={(v) =>
                setReconcile((r) =>
                  r ? { ...r, mode: v as "anchor_only" | "adjust_and_anchor" } : null,
                )
              }
            />
            <div className="space-y-1.5">
              <Label>备注（可选）</Label>
              <Input
                value={reconcile.note}
                onChange={(e) => setReconcile((r) => (r ? { ...r, note: e.target.value } : null))}
                placeholder="如：月底对账"
              />
            </div>
          </div>

          {previewDeltaCents !== null && (
            <LayerCard.Well className="flex flex-wrap items-center justify-between gap-2 text-basalt-sm">
              <span>
                差额预览：
                <strong
                  className={cn(
                    "ml-1 tabular-nums",
                    previewDeltaCents > 0
                      ? "text-income"
                      : previewDeltaCents < 0
                        ? "text-expense"
                        : "",
                  )}
                >
                  {formatCents(previewDeltaCents, reconcile.item.currency, true)}
                </strong>
              </span>
              {reconcile.mode === "adjust_and_anchor" && previewDeltaCents !== 0 && (
                <span className="text-basalt-xs text-basalt-muted-foreground">
                  将自动补记：余额调整 /{" "}
                  {previewDeltaCents > 0 ? "投资收入 / 对账收入" : "系统支出 / 对账支出"}
                </span>
              )}
            </LayerCard.Well>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReconcile(null)} disabled={isPending}>
              取消
            </Button>
            <Button
              onClick={handleConfirmReconcile}
              disabled={isPending || parsedActualCents === null || !reconcile.date}
            >
              <Check className="mr-1.5 size-4" />
              {isPending ? "提交中..." : "确认校准"}
            </Button>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title={`活跃账户余额一览 (${balances.length})`}
        description="已销户账户已自动隐藏；点击「校准」可实时核对差额并更新锚点"
      >
        {balances.length === 0 ? (
          <Empty title="暂无活跃账户余额数据" />
        ) : (
          <div className="space-y-2">
            {balances.map((item) => (
              <div
                key={`${item.account}-${item.currency}`}
                className="flex flex-col gap-2 rounded-basalt-lg border border-basalt-border p-3 transition-colors hover:bg-basalt-secondary/40 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-basalt-foreground">{item.account}</span>
                    <Badge variant="outline">{item.currency}</Badge>
                    {item.direction ? (
                      <Badge tone="info">{DIRECTION_LABELS[item.direction]}</Badge>
                    ) : (
                      <Badge tone="warning">未知</Badge>
                    )}
                    {!item.includeInNetWorth && <Badge variant="outline">不计净资产</Badge>}
                  </div>
                  <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                    {item.anchorDate ? `锚点日期：${item.anchorDate}` : "尚未设置余额锚点"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-display font-semibold tabular-nums">
                    {item.reconstructedBalanceCents !== null
                      ? formatCents(item.reconstructedBalanceCents, item.currency)
                      : "—"}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setReconcile({
                        item,
                        actual:
                          item.reconstructedBalanceCents !== null
                            ? (item.reconstructedBalanceCents / 100).toFixed(2)
                            : "",
                        date: asOf,
                        mode:
                          item.reconstructedBalanceCents !== null
                            ? "adjust_and_anchor"
                            : "anchor_only",
                        note: "",
                      })
                    }
                  >
                    校准
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="手动添加余额锚点" description="为指定账户设置某日期的已知余额">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <SelectField
            label="账户"
            value={draft.account}
            placeholder="选择账户"
            options={accounts}
            onChange={(account) => setDraft((d) => ({ ...d, account }))}
          />
          <div className="space-y-1.5">
            <Label>日期</Label>
            <Input
              type="date"
              value={draft.date}
              onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
              max={getLocalDateString()}
            />
          </div>
          <div className="space-y-1.5">
            <Label>余额</Label>
            <Input
              type="number"
              step="0.01"
              placeholder="0.00"
              value={draft.balance}
              onChange={(e) => setDraft((d) => ({ ...d, balance: e.target.value }))}
            />
          </div>
          <SelectField
            label="币种"
            ariaLabel="币种"
            value={draft.currency}
            options={CURRENCIES}
            onChange={(currency) => setDraft((d) => ({ ...d, currency }))}
          />
          <div className="flex items-end">
            <Button
              onClick={handleAddAnchor}
              disabled={!draft.account || !draft.date || draft.balance === ""}
              className="w-full"
            >
              <Plus className="mr-1 size-4" />
              添加
            </Button>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title={`已设置的余额锚点 (${anchors.length})`}
        description="按账户分组显示所有余额锚点"
      >
        {Object.keys(anchorsByAccount).length === 0 ? (
          <Empty title="暂无余额锚点" />
        ) : (
          <div className="space-y-4">
            {Object.entries(anchorsByAccount).map(([accountName, acctAnchors]) => (
              <div key={accountName} className="space-y-2">
                <div className="flex items-center gap-2">
                  <h4 className="text-basalt-sm font-medium">{accountName}</h4>
                  <Badge>{acctAnchors.length} 个锚点</Badge>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {acctAnchors.map((a) => (
                    <LayerCard.Well
                      key={`${a.accountName}-${a.date}-${a.currency}`}
                      className="flex items-center justify-between py-2.5"
                    >
                      <div className="flex flex-1 items-center gap-4 text-basalt-sm tabular-nums">
                        <span className="flex items-center gap-2 font-medium">
                          <Calendar className="size-4 text-basalt-muted-foreground" />
                          {a.date}
                        </span>
                        <span>
                          <span className="text-basalt-muted-foreground">余额: </span>
                          <span className="font-semibold">
                            {a.currency ?? "CNY"} {a.balance.toFixed(2)}
                          </span>
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`移除 ${a.accountName} ${a.date} ${a.currency ?? "CNY"} 锚点`}
                        onClick={() => setAnchors((prev) => prev.filter((x) => !sameAnchor(x, a)))}
                        className="text-basalt-muted-foreground hover:text-basalt-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </LayerCard.Well>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <div className="flex justify-end">
        <Button
          onClick={() =>
            startTransition(async () => {
              const res = await saveBalanceAnchors(anchors, baseRevision);
              if (res.success) {
                toast.success("余额锚点已保存");
                revalidator.revalidate();
              } else toast.danger(res.error);
            })
          }
          disabled={isPending}
        >
          <Save className="mr-2 size-4" />
          {isPending ? "保存中..." : "保存设置"}
        </Button>
      </div>
    </div>
  );
}
