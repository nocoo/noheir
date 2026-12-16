import { Button, Input, Label, LayerCard } from "@nocoo/basalt";
import { Badge, type BadgeTone } from "@nocoo/basalt/components/badge";
import { Banner } from "@nocoo/basalt/components/banner";
import { Checkbox } from "@nocoo/basalt/components/checkbox";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { SegmentControl } from "@nocoo/basalt/components/segment-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { toast } from "@nocoo/basalt/components/toast";
import { AlertCircle, Anchor, ArrowLeft, Plus, Save, Trash2 } from "@nocoo/basalt/icons";
import { type FormEvent, useMemo, useRef, useState, useTransition } from "react";
import { Link, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { reconcileAccountBalance, saveAccountTypes, saveBalanceAnchors } from "@/app/actions";
import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import {
  FinancialSnapshotNotice,
  FormActions,
  FormDialog,
  focusFirstInvalid,
  IconBtn,
  InputField,
  SectionCard,
  SectionRule,
  SelectField,
  useRunAction,
} from "@/components/shared/ui-primitives";
import { CompactSearchInput, FinanceDateField } from "@/components/shared/url-filter-bar";
import type { AccountBalanceItem, BalanceDirection } from "@/domain/api-contract";
import {
  buildAccountTypesUpdate,
  groupAccountsByType,
  mergeAccountNames,
  updateAccountConfig,
} from "@/domain/settings";
import type { AccountStatus, AccountType, AccountTypeConfig, BalanceAnchor } from "@/domain/types";
import { CURRENCIES } from "@/lib/capital-enums";
import { formatCents, formatMoney } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";

export async function accountsSettingsLoader() {
  const asOf = getLocalDateString();
  const [metadata, typesResult, anchorsResult, balancesResult] = await Promise.all([
    workerDbClient.getMetadata(),
    financeApi.listAccountClassifications(),
    financeApi.listBalanceAnchors(),
    financeApi.getAccountBalances(asOf, { includeArchived: false }),
  ]);
  const typesRevision = typesResult.meta.dataRevision;
  const anchorsRevision = anchorsResult.meta.dataRevision;
  if (typesRevision === undefined || anchorsRevision === undefined) {
    throw new Error("Missing financial data revision");
  }
  const accountTypes: AccountTypeConfig[] = typesResult.data.map(
    ({ accountName, type, status, includeInNetWorth, isUnitMirrored, note }) => ({
      accountName,
      type,
      status: status ?? "active",
      includeInNetWorth: includeInNetWorth ?? true,
      isUnitMirrored: isUnitMirrored ?? false,
      note: note ?? null,
    }),
  );
  const accounts = mergeAccountNames(metadata.accounts, accountTypes, anchorsResult.data);
  const anchors: BalanceAnchor[] = anchorsResult.data.map(
    ({ accountName, date, balanceCents, currency }) => ({
      accountName,
      date,
      balance: balanceCents / 100,
      currency,
    }),
  );
  return {
    accounts,
    accountTypes,
    anchors,
    balances: balancesResult.data,
    typesRevision,
    anchorsRevision,
    asOf,
  };
}

const TYPE_META: Record<AccountType, { label: string; tone: BadgeTone }> = {
  debit: { label: "储蓄卡", tone: "success" },
  credit: { label: "信用卡", tone: "info" },
  prepaid: { label: "预付卡", tone: "warning" },
  financial: { label: "理财账户", tone: "info" },
  unclassified: { label: "未分类", tone: "neutral" },
};
const TYPE_ENTRIES = Object.entries(TYPE_META) as [
  AccountType,
  { label: string; tone: BadgeTone },
][];
const TYPE_OPTIONS = TYPE_ENTRIES.map(([value, { label }]) => ({ value, label }));

const DIRECTION_LABELS: Record<Exclude<BalanceDirection, null>, string> = {
  exact: "锚点当日",
  forward: "向后推算",
  backward: "历史倒推",
};

const sameAnchor = (
  a: BalanceAnchor,
  b: { accountName: string; date: string; currency?: string | undefined },
) => a.accountName === b.accountName && a.date === b.date && a.currency === b.currency;

interface ResolvedAccountConfig {
  accountName: string;
  type: AccountType;
  status: AccountStatus;
  includeInNetWorth: boolean;
  isUnitMirrored: boolean;
  note: string | null;
}

interface AccountConfigRow {
  accountName: string;
  config: ResolvedAccountConfig;
}

export default function AccountsSettingsPage() {
  const {
    accounts,
    accountTypes: initialTypes,
    anchors: initialAnchors,
    balances,
    typesRevision,
    anchorsRevision,
    asOf,
  } = useLoaderData<typeof accountsSettingsLoader>();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") === "anchors" ? "anchors" : "types";
  const { isPending, run } = useRunAction(() => revalidator.revalidate());

  // Tab 1: Account types state
  const [types, setTypes] = useState(initialTypes);
  const [baseTypesRevision, setBaseTypesRevision] = useState(typesRevision);
  const [statusFilter, setStatusFilter] = useState<"active" | "archived" | "all">("active");
  const [typeSearch, setTypeSearch] = useState("");

  // Tab 2: Balance anchors & reconcile state
  const [anchors, setAnchors] = useState<BalanceAnchor[]>(initialAnchors);
  const [baseAnchorsRevision, setBaseAnchorsRevision] = useState(anchorsRevision);
  const [draft, setDraft] = useState({ account: "", date: asOf, balance: "", currency: "CNY" });
  const [balanceSearch, setBalanceSearch] = useState("");
  const [reconcile, setReconcile] = useState<{
    item: AccountBalanceItem;
    actual: string;
    date: string;
    mode: "anchor_only" | "adjust_and_anchor";
    note: string;
  } | null>(null);

  const setTab = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next === "anchors") params.set("tab", "anchors");
    else params.delete("tab");
    setSearchParams(params, { replace: true });
  };

  const getConfig = (accountName: string): ResolvedAccountConfig => {
    const e = types.find((t) => t.accountName === accountName);
    return {
      accountName,
      type: e?.type ?? "unclassified",
      status: e?.status ?? "active",
      includeInNetWorth: e?.includeInNetWorth ?? true,
      isUnitMirrored: e?.isUnitMirrored ?? false,
      note: e?.note ?? null,
    };
  };

  const patchAccount = (accountName: string, p: Partial<Omit<AccountTypeConfig, "accountName">>) =>
    setTypes((prev) => updateAccountConfig(prev, accountName, p));

  const typesDirty = useMemo(
    () => JSON.stringify(types) !== JSON.stringify(initialTypes),
    [types, initialTypes],
  );
  const anchorsDirty = useMemo(
    () => JSON.stringify(anchors) !== JSON.stringify(initialAnchors),
    [anchors, initialAnchors],
  );

  // Only count active accounts in type summary cards
  const activeAccounts = accounts.filter((a) => getConfig(a).status === "active");
  const activeGrouped = groupAccountsByType(activeAccounts, types);

  const typeRows: AccountConfigRow[] = accounts
    .filter((a) => statusFilter === "all" || getConfig(a).status === statusFilter)
    .map((accountName) => ({ accountName, config: getConfig(accountName) }));

  const typeColumns: DataTableColumn<AccountConfigRow>[] = [
    {
      id: "account",
      header: "账户与备注",
      sortValue: (r) => r.accountName,
      filterValue: (r) => `${r.accountName} ${r.config.note ?? ""}`,
      accessor: ({ accountName, config }) => (
        <div className="min-w-[200px] space-y-1.5 py-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-basalt-foreground">{accountName}</span>
            {config.status === "archived" && <Badge variant="outline">已销户</Badge>}
            {!config.includeInNetWorth && (
              <Badge tone="warning" variant="soft">
                不计净资产
              </Badge>
            )}
            {config.isUnitMirrored && (
              <Badge tone="info" variant="soft">
                单元镜像
              </Badge>
            )}
          </div>
          <Input
            value={config.note ?? ""}
            aria-label={`${accountName} 备注`}
            onChange={(e) =>
              patchAccount(accountName, { note: e.target.value.trim() ? e.target.value : null })
            }
            placeholder="可选备注（如：未归属 RSU、停用储值卡）"
            className="h-7 max-w-sm text-basalt-xs"
          />
        </div>
      ),
    },
    {
      id: "type",
      header: "分类",
      sortValue: (r) => r.config.type,
      width: 132,
      accessor: ({ accountName, config }) => (
        <SelectField
          ariaLabel={`${accountName} 类型`}
          value={config.type}
          options={TYPE_OPTIONS}
          triggerClassName="w-[116px]"
          onChange={(v) =>
            setTypes((prev) => buildAccountTypesUpdate(prev, accountName, v as AccountType))
          }
        />
      ),
    },
    {
      id: "status",
      header: "状态",
      sortValue: (r) => r.config.status,
      width: 112,
      accessor: ({ accountName, config }) => (
        <SelectField
          ariaLabel={`${accountName} 状态`}
          value={config.status}
          options={[
            { value: "active", label: "活跃" },
            { value: "archived", label: "已销户" },
          ]}
          triggerClassName="w-[96px]"
          onChange={(v) => patchAccount(accountName, { status: v as AccountStatus })}
        />
      ),
    },
    {
      id: "flags",
      header: "净资产口径",
      sortable: false,
      accessor: ({ accountName, config }) => (
        <div className="flex flex-wrap items-center gap-3 text-basalt-xs">
          <div className="flex items-center gap-1.5">
            <Checkbox
              id={`nw-${accountName}`}
              size="sm"
              checked={config.includeInNetWorth}
              onCheckedChange={(v) => patchAccount(accountName, { includeInNetWorth: v === true })}
            />
            <Label htmlFor={`nw-${accountName}`} className="cursor-pointer text-basalt-xs">
              计入净资产
            </Label>
          </div>
          <div
            className="flex items-center gap-1.5"
            title="仅标识该账户余额已被资金单元追踪，是否计入净资产由左侧开关独立控制"
          >
            <Checkbox
              id={`um-${accountName}`}
              size="sm"
              checked={config.isUnitMirrored}
              onCheckedChange={(v) => patchAccount(accountName, { isUnitMirrored: v === true })}
            />
            <Label htmlFor={`um-${accountName}`} className="cursor-pointer text-basalt-xs">
              资金单元镜像
            </Label>
          </div>
        </div>
      ),
    },
  ];

  // Reconcile preview calculations
  const parsedActualCents =
    reconcile && reconcile.actual.trim() !== "" && Number.isFinite(Number(reconcile.actual))
      ? Math.round(Number(reconcile.actual) * 100)
      : null;
  const previewDeltaCents =
    reconcile?.item.reconstructedBalanceCents != null && parsedActualCents !== null
      ? parsedActualCents - reconcile.item.reconstructedBalanceCents
      : null;

  const [reconcileErrors, setReconcileErrors] = useState<Record<string, string>>({});
  const [reconcilePending, startReconcileTransition] = useTransition();
  const reconcileFormRef = useRef<HTMLFormElement>(null);

  const handleConfirmReconcile = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!reconcile) return;
    const next: Record<string, string> = {};
    if (!reconcile.date) next.date = "请选择校准日期";
    if (parsedActualCents === null) next.actual = "请输入有效实际余额";
    if (Object.keys(next).length > 0) {
      setReconcileErrors(next);
      focusFirstInvalid(
        reconcileFormRef.current,
        (
          [
            ["date", "reconcile-date"],
            ["actual", "reconcile-actual"],
          ] as const
        )
          .filter(([k]) => Boolean(next[k]))
          .map(([, id]) => id),
      );
      return;
    }
    if (parsedActualCents === null) return;
    const target = reconcile;
    const actualBalanceCents = parsedActualCents;
    setReconcileErrors({});
    startReconcileTransition(async () => {
      const res = await reconcileAccountBalance({
        accountName: target.item.account,
        currency: target.item.currency,
        date: target.date,
        actualBalanceCents,
        mode: target.mode,
        note: target.note.trim() || null,
      });
      if (res.success) {
        toast.success(res.data.transactionId ? "余额已校准并补记对账流水" : "余额锚点已更新");
        setReconcile(null);
        revalidator.revalidate();
      } else {
        setReconcileErrors({ form: res.error });
      }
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
      balance: Number.parseFloat(draft.balance),
      currency: draft.currency,
    };
    setAnchors((prev) => [...prev.filter((a) => !sameAnchor(a, entry)), entry]);
    setDraft((d) => ({ ...d, account: "", balance: "" }));
  };

  const balanceColumns: DataTableColumn<AccountBalanceItem>[] = [
    {
      id: "account",
      header: "账户",
      sortValue: (b) => b.account,
      filterValue: (b) => `${b.account} ${b.currency}`,
      accessor: (b) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-basalt-foreground">{b.account}</span>
          <Badge variant="outline">{b.currency}</Badge>
          {!b.includeInNetWorth && <Badge variant="outline">不计净资产</Badge>}
        </div>
      ),
    },
    {
      id: "direction",
      header: "推算方式",
      sortValue: (b) => b.direction ?? "z",
      accessor: (b) =>
        b.direction ? (
          <Badge tone="info" variant="soft">
            {DIRECTION_LABELS[b.direction]}
          </Badge>
        ) : (
          <Badge tone="warning" variant="soft">
            未知
          </Badge>
        ),
    },
    {
      id: "anchorDate",
      header: "最近锚点日期",
      sortValue: (b) => b.anchorDate ?? "",
      accessor: (b) => (
        <span className="tabular-nums text-basalt-muted-foreground">
          {b.anchorDate ?? "尚未设置"}
        </span>
      ),
    },
    {
      id: "balance",
      header: "当前推算余额",
      textAlign: "end",
      sortValue: (b) => b.reconstructedBalanceCents ?? Number.NEGATIVE_INFINITY,
      accessor: (b) => (
        <span className="font-semibold tabular-nums">
          {b.reconstructedBalanceCents !== null
            ? formatCents(b.reconstructedBalanceCents, b.currency)
            : "—"}
        </span>
      ),
    },
    {
      id: "action",
      header: "操作",
      textAlign: "end",
      sortable: false,
      width: 92,
      accessor: (item) => (
        <Button
          size="sm"
          variant="outline"
          aria-label={`校准 ${item.account} (${item.currency}) 余额`}
          onClick={() =>
            setReconcile({
              item,
              actual:
                item.reconstructedBalanceCents !== null
                  ? (item.reconstructedBalanceCents / 100).toFixed(2)
                  : "",
              date: asOf,
              mode: item.reconstructedBalanceCents !== null ? "adjust_and_anchor" : "anchor_only",
              note: "",
            })
          }
        >
          校准
        </Button>
      ),
    },
  ];

  const sortedAnchors = useMemo(
    () =>
      [...anchors].sort(
        (a, b) =>
          a.accountName.localeCompare(b.accountName, "zh-CN") || b.date.localeCompare(a.date),
      ),
    [anchors],
  );

  const anchorColumns: DataTableColumn<BalanceAnchor>[] = [
    {
      id: "account",
      header: "账户",
      sortValue: (a) => a.accountName,
      accessor: (a) => <span className="font-medium text-basalt-foreground">{a.accountName}</span>,
    },
    {
      id: "date",
      header: "锚点日期",
      sortValue: (a) => a.date,
      accessor: (a) => <span className="tabular-nums text-basalt-muted-foreground">{a.date}</span>,
    },
    {
      id: "currency",
      header: "币种",
      sortValue: (a) => a.currency ?? "CNY",
      accessor: (a) => <Badge variant="outline">{a.currency ?? "CNY"}</Badge>,
    },
    {
      id: "balance",
      header: "日终余额",
      textAlign: "end",
      sortValue: (a) => a.balance,
      accessor: (a) => (
        <span className="font-semibold tabular-nums">
          {formatMoney(a.balance, a.currency ?? "CNY")}
        </span>
      ),
    },
    {
      id: "remove",
      header: "移除",
      textAlign: "end",
      sortable: false,
      width: 64,
      accessor: (a) => (
        <IconBtn
          icon={Trash2}
          label={`移除 ${a.accountName} ${a.date} ${a.currency ?? "CNY"} 锚点`}
          destructive
          onClick={() => setAnchors((prev) => prev.filter((x) => !sameAnchor(x, a)))}
        />
      ),
    },
  ];

  const revisionChanged =
    baseTypesRevision !== typesRevision || baseAnchorsRevision !== anchorsRevision;

  return (
    <div className="space-y-basalt-layout">
      <FinancialSnapshotNotice
        changed={revisionChanged}
        onReset={() => {
          setTypes(initialTypes);
          setBaseTypesRevision(typesRevision);
          setAnchors(initialAnchors);
          setBaseAnchorsRevision(anchorsRevision);
        }}
      />

      <PageHeader
        title="账户配置"
        description="统一维护账户类型、销户状态、净资产口径及余额校准锚点"
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link to="/accounts">
              <ArrowLeft className="mr-1.5 size-4" />
              返回账户管理
            </Link>
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setTab} className="space-y-basalt-layout">
        <TabsList>
          <TabsTrigger value="types">
            账户属性
            {typesDirty && (
              <Badge tone="warning" variant="soft" className="ml-1.5 px-1.5 py-0 text-basalt-xs">
                未保存
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="anchors">
            余额校准与锚点
            {anchorsDirty && (
              <Badge tone="warning" variant="soft" className="ml-1.5 px-1.5 py-0 text-basalt-xs">
                未保存
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="types" className="space-y-basalt-layout">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {TYPE_ENTRIES.map(([key, meta]) => {
              const items = activeGrouped[key] ?? [];
              return (
                <LayerCard key={key}>
                  <LayerCard.Header className="flex-row items-center justify-between pb-2">
                    <Badge tone={meta.tone} variant="soft">
                      {meta.label}
                    </Badge>
                    <span className="text-basalt-xs font-medium tabular-nums text-basalt-muted-foreground">
                      {items.length} 活跃
                    </span>
                  </LayerCard.Header>
                  <LayerCard.Body className="min-h-0 flex-1 pt-0">
                    {items.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {items.slice(0, 6).map((name) => (
                          <Badge key={name} variant="outline" className="text-basalt-xs">
                            {name}
                          </Badge>
                        ))}
                        {items.length > 6 && (
                          <Badge tone="neutral" variant="soft" className="text-basalt-xs">
                            +{items.length - 6}
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <p className="text-basalt-xs text-basalt-muted-foreground">无活跃账户</p>
                    )}
                  </LayerCard.Body>
                </LayerCard>
              );
            })}
          </div>

          <SectionCard
            title="账户属性清单"
            description="「计入净资产」唯一决定是否计入资产负债表；「资金单元镜像」仅作来源边界标识"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <SegmentControl
                  value={statusFilter}
                  aria-label="筛选账户状态"
                  onValueChange={(v) => setStatusFilter(v as "active" | "archived" | "all")}
                  options={[
                    { value: "active", label: `活跃 (${activeAccounts.length})` },
                    {
                      value: "archived",
                      label: `已销户 (${accounts.length - activeAccounts.length})`,
                    },
                    { value: "all", label: `全部 (${accounts.length})` },
                  ]}
                />
                <Button
                  onClick={() =>
                    run(() => saveAccountTypes(types, baseTypesRevision), "账户属性已保存")
                  }
                  loading={isPending}
                  disabled={!typesDirty}
                >
                  <Save className="mr-1.5 size-4" />
                  保存属性
                </Button>
              </div>
            }
            bodyClassName="space-y-3"
          >
            <CompactSearchInput
              value={typeSearch}
              onChange={setTypeSearch}
              placeholder="搜索账户名或备注..."
              ariaLabel="筛选账户属性"
              className="max-w-xs"
            />
            <FinanceDataTable
              aria-label="账户属性配置表"
              data={typeRows}
              columns={typeColumns}
              filter={typeSearch}
              getRowId={(r) => r.accountName}
              pageSize={25}
              emptyTitle="当前筛选下暂无账户"
            />
          </SectionCard>
        </TabsContent>

        <TabsContent value="anchors" className="space-y-basalt-layout">
          <Banner
            icon={<AlertCircle className="size-4" />}
            description={
              <>
                余额锚点记录某一天<strong>结束时的已知余额</strong>
                。行内「校准」提交后立即写入并可选补记对账流水；下方手动维护的历史锚点为草稿，修改后需点击「保存锚点草稿」。
              </>
            }
          />

          <SectionCard
            icon={Anchor}
            title={`活跃账户一键校准 (${balances.length})`}
            description={`截至 ${asOf} 的活跃账户余额推算；已销户账户已自动隐藏`}
            actions={
              <CompactSearchInput
                value={balanceSearch}
                onChange={setBalanceSearch}
                placeholder="搜索账户名或币种..."
                ariaLabel="筛选活跃账户余额"
                className="w-full sm:w-[220px]"
              />
            }
            bodyClassName="p-0"
          >
            <FinanceDataTable
              aria-label="活跃账户余额表"
              data={balances}
              columns={balanceColumns}
              filter={balanceSearch}
              getRowId={(b) => `${b.account}-${b.currency}`}
              pageSize={20}
              emptyTitle="暂无活跃账户余额数据"
            />
          </SectionCard>

          <SectionRule title="历史余额锚点草稿" />

          <SectionCard title="手动添加锚点" description="添加到下方列表草稿中，统一点击保存生效">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
              <SelectField
                label="账户"
                value={draft.account}
                placeholder="选择账户"
                options={accounts}
                onChange={(account) => setDraft((d) => ({ ...d, account }))}
              />
              <FinanceDateField
                label="锚点日期"
                value={draft.date}
                max={asOf}
                onChange={(date) => setDraft((d) => ({ ...d, date }))}
              />
              <InputField
                label="日终余额"
                type="number"
                step="0.01"
                placeholder="0.00"
                value={draft.balance}
                onChange={(balance) => setDraft((d) => ({ ...d, balance }))}
              />
              <SelectField
                label="币种"
                ariaLabel="币种"
                value={draft.currency}
                options={CURRENCIES}
                onChange={(currency) => setDraft((d) => ({ ...d, currency }))}
              />
              <div className="flex items-end">
                <Button
                  type="button"
                  onClick={handleAddAnchor}
                  disabled={!draft.account || !draft.date || draft.balance === ""}
                  className="w-full"
                >
                  <Plus className="mr-1 size-4" />
                  加入草稿
                </Button>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title={`已设置余额锚点 (${anchors.length})`}
            description={
              anchorsDirty
                ? "草稿已修改，请点击右侧「保存锚点草稿」提交变更"
                : "所有锚点已与服务端同步"
            }
            actions={
              <Button
                onClick={() =>
                  run(() => saveBalanceAnchors(anchors, baseAnchorsRevision), "余额锚点已保存")
                }
                loading={isPending}
                disabled={!anchorsDirty}
              >
                <Save className="mr-1.5 size-4" />
                保存锚点草稿
              </Button>
            }
            bodyClassName="p-0"
          >
            <FinanceDataTable
              aria-label="已设置余额锚点表"
              data={sortedAnchors}
              columns={anchorColumns}
              getRowId={(a) => `${a.accountName}-${a.date}-${a.currency ?? "CNY"}`}
              pageSize={20}
              emptyTitle="暂无余额锚点"
            />
          </SectionCard>
        </TabsContent>
      </Tabs>

      <FormDialog
        open={reconcile !== null}
        onOpenChange={(open) => {
          if (!open && !reconcilePending) {
            setReconcile(null);
            setReconcileErrors({});
          }
        }}
        title={
          reconcile
            ? `校准余额：${reconcile.item.account} (${reconcile.item.currency})`
            : "校准余额"
        }
        description={
          reconcile
            ? `当前推算余额：${
                reconcile.item.reconstructedBalanceCents !== null
                  ? formatCents(reconcile.item.reconstructedBalanceCents, reconcile.item.currency)
                  : "未知（首次建锚）"
              } · 提交后立即生效`
            : ""
        }
        className="sm:max-w-lg"
      >
        {reconcile && (
          <form
            ref={reconcileFormRef}
            noValidate
            onSubmit={handleConfirmReconcile}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FinanceDateField
                id="reconcile-date"
                label="校准日期"
                error={reconcileErrors.date ?? null}
                value={reconcile.date}
                max={asOf}
                onChange={(date) => setReconcile((r) => (r ? { ...r, date } : null))}
              />
              <InputField
                id="reconcile-actual"
                label={`实际余额 (${reconcile.item.currency})`}
                error={reconcileErrors.actual ?? null}
                type="number"
                step="0.01"
                value={reconcile.actual}
                onChange={(actual) => setReconcile((r) => (r ? { ...r, actual } : null))}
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
            <InputField
              id="reconcile-note"
              label="备注（可选）"
              value={reconcile.note}
              onChange={(note) => setReconcile((r) => (r ? { ...r, note } : null))}
              placeholder="如：月底对账"
            />

            {previewDeltaCents !== null && (
              <LayerCard.Well className="space-y-1 text-basalt-sm">
                <div className="flex items-center justify-between">
                  <span className="text-basalt-muted-foreground">差额预览</span>
                  <strong
                    className={cn(
                      "tabular-nums",
                      previewDeltaCents > 0
                        ? "text-income"
                        : previewDeltaCents < 0
                          ? "text-expense"
                          : "",
                    )}
                  >
                    {formatCents(previewDeltaCents, reconcile.item.currency, true)}
                  </strong>
                </div>
                {reconcile.mode === "adjust_and_anchor" && previewDeltaCents !== 0 && (
                  <p className="text-basalt-xs text-basalt-muted-foreground">
                    将自动补记：余额调整 /{" "}
                    {previewDeltaCents > 0 ? "投资收入 / 对账收入" : "系统支出 / 对账支出"}
                  </p>
                )}
              </LayerCard.Well>
            )}

            {reconcileErrors.form && (
              <p role="alert" className="text-basalt-sm text-basalt-danger-solid">
                {reconcileErrors.form}
              </p>
            )}

            <FormActions
              onCancel={() => {
                setReconcile(null);
                setReconcileErrors({});
              }}
              pending={reconcilePending}
              submitLabel="确认校准"
              pendingLabel="提交中..."
            />
          </form>
        )}
      </FormDialog>
    </div>
  );
}
