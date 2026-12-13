import { Button, LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@nocoo/basalt/components/collapsible";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import {
  Archive,
  ArrowLeft,
  Calendar,
  ChevronDown,
  List,
  Settings,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { Link, useLoaderData, useNavigate, useSearchParams } from "react-router";
import {
  ComposedFinanceChart,
  type ComposedSeries,
} from "@/components/shared/composed-finance-chart";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { type KpiItem, KpiStrip } from "@/components/shared/kpi-strip";
import { SectionCard, SectionRule } from "@/components/shared/ui-primitives";
import { CompactSearchInput } from "@/components/shared/url-filter-bar";
import type { AccountBalanceItem, BalanceSheetCurrencySummary } from "@/domain/api-contract";
import {
  buildAccountDetailData,
  buildBalanceEntries,
  buildUniqueAccounts,
  type DailyBalance,
  type DisplayEntry,
} from "@/domain/dashboard/account-detail";
import { formatCents, formatMoney } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { FINANCE_SERIES } from "@/lib/palette";
import { toDomainTransaction, toDomainTransfer } from "@/lib/transaction-mappers";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";

type SupportedCurrency = "CNY" | "USD" | "HKD";
const isCurrency = (v: string): v is SupportedCurrency => v === "CNY" || v === "USD" || v === "HKD";

interface AccountRow {
  name: string;
  currency: SupportedCurrency;
  currentBalanceCents: number | null;
  inflow: number;
  outflow: number;
  net: number;
  count: number;
  hasAnchor: boolean;
  accountType: string | null;
  accountStatus: "active" | "archived";
}

interface AccountDailyChartPoint extends Record<string, unknown> {
  date: string;
  balance: number;
  income: number;
  expense: number;
  isAnchorDate: boolean;
}

export async function accountsLoader({ request }: { request: Request }) {
  const url = new URL(request.url);
  const accountParam = url.searchParams.get("account");
  const curParam = url.searchParams.get("currency") ?? "";
  const selectedCurrency: SupportedCurrency = isCurrency(curParam) ? curParam : "CNY";
  const { selectedYear } = await resolveSelectedYear(request);
  const asOf = getLocalDateString();

  const [txResult, trResult, anchorsResult, balanceSheetResult, allBalancesResult] =
    await Promise.all([
      workerDbClient.getAllTransactionsByYear(selectedYear),
      workerDbClient.getAllTransfersByYear(selectedYear),
      financeApi.listBalanceAnchors(),
      financeApi.getBalanceSheet(asOf),
      financeApi.getAccountBalances(asOf, { includeArchived: true }),
    ]);

  const allTxs = txResult.transactions.map((r) =>
    toDomainTransaction(r as Record<string, unknown>),
  );
  const allTrs = trResult.transfers.map((r) => toDomainTransfer(r as Record<string, unknown>));
  const allBalances: AccountBalanceItem[] = allBalancesResult.data ?? [];
  const balanceSheet: BalanceSheetCurrencySummary[] = balanceSheetResult.data ?? [];

  const currencies = new Set<SupportedCurrency>(["CNY"]);
  for (const row of [...allTxs, ...allTrs, ...anchorsResult.data, ...allBalances]) {
    if (isCurrency(row.currency)) currencies.add(row.currency);
  }

  const anchors = anchorsResult.data
    .filter((r) => r.currency === selectedCurrency)
    .map((r) => ({
      accountName: r.accountName,
      date: r.date,
      balance: r.balanceCents / 100,
      currency: r.currency,
    }));
  const anchoredNames = new Set(anchors.map((a) => a.accountName));

  const entries = buildBalanceEntries(
    allTxs.filter((r) => r.currency === selectedCurrency),
    allTrs.filter((r) => r.currency === selectedCurrency),
  );

  // Aggregate year inflow / outflow / count per account in selectedCurrency
  const flowMap = new Map<string, { inflow: number; outflow: number; count: number }>();
  for (const e of entries) {
    const cur = flowMap.get(e.account) ?? { inflow: 0, outflow: 0, count: 0 };
    if (e.amount >= 0) cur.inflow += e.amount;
    else cur.outflow += Math.abs(e.amount);
    cur.count += 1;
    flowMap.set(e.account, cur);
  }

  const balanceByAcc = new Map<string, AccountBalanceItem>();
  for (const b of allBalances) {
    if (b.currency === selectedCurrency) balanceByAcc.set(b.account, b);
  }

  const allAccountNames = new Set<string>([
    ...buildUniqueAccounts(entries),
    ...[...balanceByAcc.values()]
      .filter((b) => b.accountStatus !== "archived")
      .map((b) => b.account),
  ]);

  const accountRows: AccountRow[] = [...allAccountNames]
    .map((name) => {
      const f = flowMap.get(name) ?? { inflow: 0, outflow: 0, count: 0 };
      const b = balanceByAcc.get(name);
      return {
        name,
        currency: selectedCurrency,
        currentBalanceCents: b?.status === "known" ? b.reconstructedBalanceCents : null,
        inflow: f.inflow,
        outflow: f.outflow,
        net: f.inflow - f.outflow,
        count: f.count,
        hasAnchor: anchoredNames.has(name) || b?.anchorId != null,
        accountType: b?.type ?? null,
        accountStatus: b?.accountStatus ?? "active",
      };
    })
    .sort(
      (a, b) =>
        Math.abs(b.currentBalanceCents ?? 0) - Math.abs(a.currentBalanceCents ?? 0) ||
        b.inflow + b.outflow - (a.inflow + a.outflow) ||
        a.name.localeCompare(b.name, "zh-CN"),
    );

  const selectedAccount =
    accountParam && allAccountNames.has(accountParam) ? accountParam : (accountRows[0]?.name ?? "");
  const detail =
    selectedAccount && selectedYear
      ? buildAccountDetailData(entries, selectedAccount, selectedYear, anchors)
      : null;

  return {
    selectedYear,
    asOf,
    selectedCurrency,
    availableCurrencies: [...currencies],
    selectedAccount,
    accountRows,
    balanceSheet,
    archivedAccounts: allBalances.filter((item) => item.accountStatus === "archived"),
    dailyBalances: detail?.dailyBalances ?? ([] as DailyBalance[]),
    displayEntries: detail?.displayEntries ?? ([] as DisplayEntry[]),
    displayAnchors: detail?.displayAnchors ?? [],
    summary: detail?.summary ?? {
      totalIncome: 0,
      totalExpense: 0,
      initialBalance: 0,
      finalBalance: 0,
      hasAnchor: false,
      transactionCount: 0,
    },
  };
}

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  debit: "储蓄卡",
  financial: "理财/投资",
  prepaid: "预付卡",
  credit: "信用卡",
  unclassified: "未分类",
};

const ENTRY_TYPE_META: Record<
  string,
  { label: string; color: string; tone: "success" | "danger" | "info" | "neutral" }
> = {
  income: { label: "收入", color: "text-income", tone: "success" },
  expense: { label: "支出", color: "text-expense", tone: "danger" },
  transfer: { label: "转账", color: "text-basalt-primary", tone: "info" },
  anchor: { label: "锚点", color: "text-basalt-muted-foreground", tone: "neutral" },
};

export default function AccountsPage() {
  const {
    selectedYear,
    asOf,
    selectedCurrency,
    availableCurrencies,
    selectedAccount,
    accountRows,
    balanceSheet,
    archivedAccounts,
    dailyBalances,
    displayEntries,
    displayAnchors,
    summary,
  } = useLoaderData<typeof accountsLoader>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [showArchived, setShowArchived] = useState(false);
  const [accountQuery, setAccountQuery] = useState("");
  const [entryQuery, setEntryQuery] = useState("");
  const [detailOpen, setDetailOpen] = useState(Boolean(selectedAccount));

  const filteredAccountRows = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    if (!q) return accountRows;
    return accountRows.filter((r) => {
      const typeLabel = r.accountType ? (ACCOUNT_TYPE_LABELS[r.accountType] ?? r.accountType) : "";
      return r.name.toLowerCase().includes(q) || typeLabel.toLowerCase().includes(q);
    });
  }, [accountRows, accountQuery]);

  const updateParams = (mutate: (p: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    navigate(`/accounts?${params.toString()}`);
  };

  const selectAccount = (name: string) => {
    setDetailOpen(true);
    updateParams((p) => p.set("account", name));
  };

  const anchorDateSet = useMemo(() => new Set(displayAnchors.map((a) => a.date)), [displayAnchors]);

  const dailyChartData = useMemo<AccountDailyChartPoint[]>(
    () =>
      dailyBalances.map((d) => ({
        date: d.date,
        balance: d.balance,
        income: d.income,
        expense: d.expense,
        isAnchorDate: anchorDateSet.has(d.date),
      })),
    [dailyBalances, anchorDateSet],
  );

  const chartSeries: ComposedSeries<AccountDailyChartPoint>[] = [
    {
      key: "balance",
      label: "日终余额",
      kind: "line",
      color: FINANCE_SERIES.balance,
      axis: "left",
      strokeWidth: 2.25,
    },
    {
      key: "income",
      label: "日收入",
      kind: "bar",
      color: "var(--color-income)",
      axis: "right",
      format: "money",
      opacity: 0.6,
    },
    {
      key: "expense",
      label: "日支出",
      kind: "bar",
      color: "var(--color-expense)",
      axis: "right",
      format: "money",
      opacity: 0.6,
    },
  ];

  const entryColumns: DataTableColumn<DisplayEntry>[] = [
    {
      id: "date",
      header: "日期",
      sortValue: (e) => e.date,
      width: 108,
      accessor: (e) => <span className="tabular-nums text-basalt-muted-foreground">{e.date}</span>,
    },
    {
      id: "category",
      header: "类别 / 备注",
      sortValue: (e) => e.primaryCategory ?? "",
      filterValue: (e) => `${e.primaryCategory ?? ""} ${e.tertiaryCategory ?? ""} ${e.note ?? ""}`,
      accessor: (e) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-basalt-foreground">
            {e.isAnchor ? "余额校准锚点" : (e.primaryCategory ?? "—")}
            {!e.isAnchor && e.tertiaryCategory ? (
              <span className="font-normal text-basalt-muted-foreground">
                {" "}
                / {e.tertiaryCategory}
              </span>
            ) : null}
          </div>
          {e.note && (
            <p className="truncate text-basalt-xs text-basalt-muted-foreground">{e.note}</p>
          )}
        </div>
      ),
    },
    {
      id: "type",
      header: "类型",
      sortValue: (e) => e.type,
      width: 76,
      accessor: (e) => {
        const meta = ENTRY_TYPE_META[e.type] ?? {
          label: "支出",
          color: "text-expense",
          tone: "danger" as const,
        };
        return (
          <Badge tone={meta.tone} variant="soft">
            {meta.label}
          </Badge>
        );
      },
    },
    {
      id: "amount",
      header: "金额",
      textAlign: "end",
      sortValue: (e) => e.amount,
      accessor: (e) => {
        const meta = ENTRY_TYPE_META[e.type] ?? { color: "text-expense" };
        return (
          <span className={cn("font-medium tabular-nums", meta.color)}>
            {e.isAnchor ? "—" : formatMoney(e.amount, selectedCurrency)}
          </span>
        );
      },
    },
    {
      id: "balanceAfter",
      header: "交易后余额",
      textAlign: "end",
      sortValue: (e) => e.balanceAfter,
      accessor: (e) => (
        <span className="tabular-nums text-basalt-foreground">
          {formatMoney(e.balanceAfter, selectedCurrency)}
        </span>
      ),
    },
  ];

  const detailKpis: KpiItem[] = [
    {
      title: "期初余额",
      value: formatMoney(summary.initialBalance, selectedCurrency),
      icon: Calendar,
      variant: "neutral",
      subtitle: summary.hasAnchor ? "基于期初锚点推算" : "无期初锚点（按 0 起算）",
    },
    {
      title: "期末余额",
      value: formatMoney(summary.finalBalance, selectedCurrency),
      icon: Wallet,
      variant: "primary",
      subtitle: `${selectedYear} 年内 ${summary.transactionCount} 笔变动`,
    },
    {
      title: "总流入",
      value: formatMoney(summary.totalIncome, selectedCurrency),
      icon: TrendingUp,
      variant: "income",
    },
    {
      title: "总流出",
      value: formatMoney(summary.totalExpense, selectedCurrency),
      icon: TrendingDown,
      variant: "expense",
    },
  ];

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="账户管理"
        description={`${selectedYear} 年分币种资产负债、账户余额走势与流水明细（截至 ${asOf}）`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {availableCurrencies.length > 1 && (
              <SegmentControl
                value={selectedCurrency}
                aria-label="切换账户币种"
                options={availableCurrencies.map((c) => ({ value: c, label: c }))}
                onValueChange={(cur) =>
                  updateParams((p) => {
                    p.set("currency", cur);
                    p.delete("account");
                  })
                }
              />
            )}
            <Button variant="outline" size="sm" asChild>
              <Link to="/accounts/settings">
                <Settings className="mr-1.5 size-4" />
                账户配置
              </Link>
            </Button>
          </div>
        }
      />

      {balanceSheet.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {balanceSheet.map((sheet) => {
            const typeRows = (
              Object.entries(sheet.byType) as Array<[string, typeof sheet.byType.debit]>
            )
              .map(([k, v]) => ({
                key: k,
                label: ACCOUNT_TYPE_LABELS[k] ?? k,
                gross: v.assetsCents + Math.abs(v.liabilitiesCents),
                netCents: v.netCents,
              }))
              .filter((r) => r.gross > 0)
              .sort((a, b) => b.gross - a.gross);
            const grossTotal = typeRows.reduce((s, r) => s + r.gross, 0);

            return (
              <LayerCard key={sheet.currency}>
                <LayerCard.Header className="flex-row items-center justify-between pb-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={sheet.currency === selectedCurrency ? "info" : "neutral"}>
                      {sheet.currency}
                    </Badge>
                    <span className="text-basalt-xs tabular-nums text-basalt-muted-foreground">
                      已知 {sheet.knownCount} / 未知 {sheet.unknownCount}
                      {sheet.archivedCount > 0 ? ` · 销户 ${sheet.archivedCount}` : ""}
                    </span>
                  </div>
                </LayerCard.Header>
                <LayerCard.Body className="space-y-3 text-basalt-sm">
                  <div className="flex items-baseline justify-between">
                    <span className="text-basalt-muted-foreground">净资产</span>
                    <span className="font-display text-basalt-2xl font-semibold tabular-nums">
                      {formatCents(sheet.netWorthCents, sheet.currency)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-basalt-xs">
                    <LayerCard.Well className="p-2.5">
                      <div className="text-basalt-muted-foreground">总资产</div>
                      <div className="font-semibold tabular-nums text-income">
                        {formatCents(sheet.totalAssetsCents, sheet.currency)}
                      </div>
                    </LayerCard.Well>
                    <LayerCard.Well className="p-2.5">
                      <div className="text-basalt-muted-foreground">总负债</div>
                      <div className="font-semibold tabular-nums text-expense">
                        {formatCents(sheet.totalLiabilitiesCents, sheet.currency)}
                      </div>
                    </LayerCard.Well>
                  </div>
                  {typeRows.length > 0 && grossTotal > 0 && (
                    <div className="space-y-1.5 border-t border-basalt-border/60 pt-2">
                      {typeRows.slice(0, 4).map((t) => {
                        const pct = (t.gross / grossTotal) * 100;
                        return (
                          <div key={t.key} className="space-y-0.5">
                            <div className="flex items-center justify-between text-basalt-xs">
                              <span className="text-basalt-muted-foreground">{t.label}</span>
                              <span className="tabular-nums text-basalt-foreground">
                                {formatCents(t.netCents, sheet.currency)}
                              </span>
                            </div>
                            <Meter
                              hideValue
                              value={pct}
                              tone={t.netCents < 0 ? "danger" : "default"}
                              size="sm"
                              aria-label={`${sheet.currency} ${t.label} 占比`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {sheet.unitMirroredAssetsCents !== 0 && (
                    <p className="text-basalt-xs tabular-nums text-basalt-muted-foreground">
                      其中资金单元镜像账户：
                      {formatCents(sheet.unitMirroredAssetsCents, sheet.currency)}
                    </p>
                  )}
                  {sheet.excludedTrackedAssets.accounts.length > 0 && (
                    <div className="flex items-center justify-between border-t border-basalt-border/60 pt-2 text-basalt-xs text-basalt-muted-foreground">
                      <span>追踪不计入净资产 ({sheet.excludedTrackedAssets.accounts.length})</span>
                      <span className="font-medium tabular-nums">
                        {formatCents(sheet.excludedTrackedAssets.totalCents, sheet.currency)}
                      </span>
                    </div>
                  )}
                </LayerCard.Body>
              </LayerCard>
            );
          })}
        </div>
      )}

      {archivedAccounts.length > 0 && (
        <Collapsible open={showArchived} onOpenChange={setShowArchived}>
          <LayerCard>
            <LayerCard.Header className="py-2.5">
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="w-full justify-start gap-2">
                  <ChevronDown
                    className={cn(
                      "size-4 transition-transform duration-150",
                      !showArchived && "-rotate-90",
                    )}
                  />
                  <Archive className="size-4 text-basalt-muted-foreground" />
                  已销户 / 停用账户 ({archivedAccounts.length})
                </Button>
              </CollapsibleTrigger>
            </LayerCard.Header>
            <CollapsibleContent unstyled>
              <LayerCard.Body className="flex flex-wrap gap-2 pt-0">
                {archivedAccounts.map((item) => (
                  <Badge key={`${item.account}-${item.currency}`} variant="outline">
                    {item.account} ({item.currency})
                  </Badge>
                ))}
              </LayerCard.Body>
            </CollapsibleContent>
          </LayerCard>
        </Collapsible>
      )}

      <SectionRule title="账户列表与余额走势" />

      <div className="grid min-w-0 grid-cols-1 overflow-x-clip rounded-basalt-lg border border-basalt-border bg-basalt-card md:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
        <section
          aria-label="账户列表"
          className={cn(
            "min-w-0 bg-basalt-card md:border-r md:border-basalt-border",
            detailOpen && "hidden md:block",
          )}
        >
          <div className="space-y-3 border-b border-basalt-border p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-basalt-base font-semibold text-basalt-foreground">
                <Wallet className="size-basalt-icon text-basalt-primary" />
                <span>{selectedCurrency} 账户</span>
              </div>
              <Badge variant="soft" className="tabular-nums">
                {filteredAccountRows.length}
              </Badge>
            </div>
            <CompactSearchInput
              value={accountQuery}
              onChange={setAccountQuery}
              placeholder="搜索账户名或类型..."
              ariaLabel="筛选账户"
            />
          </div>

          {filteredAccountRows.length === 0 ? (
            <div className="flex min-h-[240px] items-center justify-center p-6">
              <Empty size="sm" title="暂无匹配账户" description="尝试更换关键词或切换币种" />
            </div>
          ) : (
            <ul className="divide-y divide-basalt-border/60">
              {filteredAccountRows.map((r) => {
                const isSel = r.name === selectedAccount;
                const typeLabel = r.accountType
                  ? (ACCOUNT_TYPE_LABELS[r.accountType] ?? r.accountType)
                  : "未分类";
                return (
                  <li key={r.name}>
                    <button
                      type="button"
                      onClick={() => selectAccount(r.name)}
                      aria-current={isSel ? "true" : undefined}
                      className={cn(
                        "w-full border-l-2 px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-basalt-primary",
                        isSel
                          ? "border-l-basalt-primary bg-basalt-primary/10"
                          : "border-l-transparent hover:bg-basalt-secondary/60",
                      )}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-basalt-sm",
                            isSel
                              ? "font-semibold text-basalt-primary"
                              : "font-medium text-basalt-foreground",
                          )}
                        >
                          {r.name}
                        </span>
                        <span className="shrink-0 text-basalt-sm font-semibold tabular-nums text-basalt-foreground">
                          {r.currentBalanceCents !== null
                            ? formatCents(r.currentBalanceCents, r.currency)
                            : "未知"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-basalt-xs">
                        <div className="flex min-w-0 items-center gap-1.5 text-basalt-muted-foreground">
                          <span className="truncate">{typeLabel}</span>
                          {r.hasAnchor && (
                            <Badge
                              tone="info"
                              variant="soft"
                              className="shrink-0 whitespace-nowrap"
                            >
                              已校准
                            </Badge>
                          )}
                        </div>
                        <span className="shrink-0 tabular-nums">
                          <span className={r.net >= 0 ? "text-income" : "text-expense"}>
                            {r.net >= 0 ? "+" : ""}
                            {formatMoney(r.net, r.currency)}
                          </span>
                          <span className="ml-1.5 text-basalt-muted-foreground">· {r.count}笔</span>
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          aria-label="账户余额与流水明细"
          className={cn("min-w-0 bg-basalt-background", !detailOpen && "hidden md:block")}
        >
          {selectedAccount ? (
            <>
              <div className="border-b border-basalt-border p-3 md:hidden">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDetailOpen(false)}
                >
                  <ArrowLeft className="mr-1.5 size-4" />
                  返回账户列表
                </Button>
              </div>
              <div className="min-w-0 space-y-4 p-4 md:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-basalt-xl font-semibold text-basalt-foreground">
                      {selectedAccount}
                    </h2>
                    <Badge tone="neutral" variant="soft" className="whitespace-nowrap">
                      {selectedCurrency}
                    </Badge>
                    <Badge
                      tone={summary.hasAnchor ? "success" : "warning"}
                      variant="soft"
                      className="whitespace-nowrap"
                    >
                      {summary.hasAnchor ? "已设期初锚点" : "未设期初锚点"}
                    </Badge>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/accounts/settings?tab=anchors">校准锚点</Link>
                  </Button>
                </div>

                <KpiStrip items={detailKpis} columns={4} />

                <SectionCard
                  title="交易日余额走势与日收支"
                  description={
                    displayAnchors.length > 0
                      ? `左轴为日终余额，右轴为日收入/支出；年内含 ${displayAnchors.length} 个校准锚点 (${displayAnchors.map((a) => a.date).join("、")})`
                      : "左轴为交易日余额曲线，右轴叠加每日收入/支出柱"
                  }
                >
                  <ComposedFinanceChart<AccountDailyChartPoint>
                    ariaLabel={`${selectedAccount} 交易日余额走势与日收支组合图`}
                    summary={`${selectedAccount} 期初余额 ${formatMoney(summary.initialBalance, selectedCurrency)}，期末余额 ${formatMoney(summary.finalBalance, selectedCurrency)}。`}
                    data={dailyChartData}
                    xKey="date"
                    currency={selectedCurrency}
                    series={chartSeries}
                    leftFormat="money"
                    rightFormat="money"
                    height="secondary"
                    emptyTitle="该年度暂无交易日余额数据"
                    tooltipFooter={(row) =>
                      row.isAnchorDate ? (
                        <span className="font-medium text-basalt-primary">
                          当日包含余额校准锚点
                        </span>
                      ) : null
                    }
                  />
                </SectionCard>

                <SectionCard
                  icon={List}
                  title="账户流水明细"
                  description={`共 ${displayEntries.length} 条记录（含转账与锚点）`}
                  actions={
                    <CompactSearchInput
                      value={entryQuery}
                      onChange={setEntryQuery}
                      placeholder="搜索分类或备注..."
                      ariaLabel="筛选账户流水"
                      className="w-full sm:w-[220px]"
                    />
                  }
                  bodyClassName="p-0"
                >
                  <FinanceDataTable
                    aria-label={`${selectedAccount} 流水明细表`}
                    data={displayEntries}
                    columns={entryColumns}
                    filter={entryQuery}
                    getRowId={(e) => e.id}
                    pageSize={20}
                    emptyTitle="暂无账户流水"
                  />
                </SectionCard>
              </div>
            </>
          ) : (
            <div className="flex min-h-[360px] items-center justify-center p-6">
              <Empty title="请选择左侧账户" description="点击账户查看交易日余额走势与流水明细" />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
