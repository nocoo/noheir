import { Badge } from "@nocoo/basalt/components/badge";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { StatGrid } from "@nocoo/basalt/components/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { CreditCard } from "@nocoo/basalt/icons";
import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatCard } from "@/components/shared/stat-card";
import { PageTitle, SectionCard, SelectField } from "@/components/shared/ui-primitives";
import {
  buildAccountDetailData,
  buildBalanceEntries,
  buildUniqueAccounts,
  type DailyBalance,
  type DisplayEntry,
} from "@/domain/dashboard/account-detail";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { toDomainTransaction, toDomainTransfer } from "@/lib/transaction-mappers";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";

type SupportedCurrency = "CNY" | "USD" | "HKD";
const isCurrency = (v: string): v is SupportedCurrency => v === "CNY" || v === "USD" || v === "HKD";

export interface AccountDetailLoaderData {
  uniqueAccounts: string[];
  selectedAccount: string;
  selectedCurrency: SupportedCurrency;
  availableCurrencies: SupportedCurrency[];
  dailyBalances: DailyBalance[];
  displayEntries: DisplayEntry[];
  summary: {
    totalIncome: number;
    totalExpense: number;
    initialBalance: number;
    finalBalance: number;
    hasAnchor: boolean;
    transactionCount: number;
  };
}

export async function accountDetailLoader({
  request,
}: {
  request: Request;
}): Promise<AccountDetailLoaderData> {
  const url = new URL(request.url);
  const accountParam = url.searchParams.get("account");
  const curParam = url.searchParams.get("currency") ?? "";
  const selectedCurrency: SupportedCurrency = isCurrency(curParam) ? curParam : "CNY";
  const { selectedYear } = await resolveSelectedYear(request);

  const [txResult, trResult, anchorsResult] = await Promise.all([
    workerDbClient.getAllTransactionsByYear(selectedYear),
    workerDbClient.getAllTransfersByYear(selectedYear),
    financeApi.listBalanceAnchors(),
  ]);

  const allTxs = txResult.transactions.map((r) =>
    toDomainTransaction(r as Record<string, unknown>),
  );
  const allTrs = trResult.transfers.map((r) => toDomainTransfer(r as Record<string, unknown>));
  const currencies = new Set<SupportedCurrency>(["CNY"]);
  for (const row of [...allTxs, ...allTrs, ...anchorsResult.data])
    if (isCurrency(row.currency)) currencies.add(row.currency);

  const anchors = anchorsResult.data
    .filter((r) => r.currency === selectedCurrency)
    .map((r) => ({
      accountName: r.accountName,
      date: r.date,
      balance: r.balanceCents / 100,
      currency: r.currency,
    }));

  const entries = buildBalanceEntries(
    allTxs.filter((r) => r.currency === selectedCurrency),
    allTrs.filter((r) => r.currency === selectedCurrency),
  );
  const uniqueAccounts = buildUniqueAccounts(entries);
  const selectedAccount = accountParam ?? uniqueAccounts[0] ?? "";
  const detail =
    selectedAccount && selectedYear
      ? buildAccountDetailData(entries, selectedAccount, selectedYear, anchors)
      : null;

  return {
    uniqueAccounts,
    selectedAccount,
    selectedCurrency,
    availableCurrencies: [...currencies],
    dailyBalances: detail?.dailyBalances ?? [],
    displayEntries: detail?.displayEntries ?? [],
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

const TYPE_META: Record<
  string,
  { label: string; color: string; tone: "success" | "danger" | "info" | "neutral" }
> = {
  income: { label: "收入", color: "text-income", tone: "success" },
  expense: { label: "支出", color: "text-expense", tone: "danger" },
  transfer: { label: "转账", color: "text-basalt-primary", tone: "info" },
  anchor: { label: "锚点", color: "text-basalt-muted-foreground", tone: "neutral" },
};

export default function AccountDetailPage() {
  const {
    uniqueAccounts,
    selectedAccount,
    selectedCurrency,
    availableCurrencies,
    dailyBalances,
    displayEntries,
    summary,
  } = useLoaderData<AccountDetailLoaderData>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const updateParams = (mutate: (p: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    navigate(`/account-detail?${params.toString()}`);
  };

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={CreditCard}>账户明细</PageTitle>}
        description={`查看单个账户的余额变化和交易明细（当前币种：${selectedCurrency}）`}
        actions={
          <div className="flex items-center gap-2">
            {availableCurrencies.length > 1 && (
              <SelectField
                value={selectedCurrency}
                ariaLabel="币种"
                options={availableCurrencies}
                triggerClassName="w-[100px]"
                onChange={(cur) =>
                  updateParams((p) => {
                    p.set("currency", cur);
                    p.delete("account");
                  })
                }
              />
            )}
            <SelectField
              value={selectedAccount}
              placeholder="选择账户"
              options={uniqueAccounts}
              triggerClassName="w-[200px]"
              onChange={(acc) => updateParams((p) => p.set("account", acc))}
            />
          </div>
        }
      />

      <StatGrid columns={4}>
        <StatCard
          title="期初余额"
          value={formatCurrencyFull(summary.initialBalance)}
          icon={CreditCard}
          variant="warning"
        />
        <StatCard
          title="期末余额"
          value={formatCurrencyFull(summary.finalBalance)}
          icon={CreditCard}
          variant="warning"
        />
        <StatCard
          title="总收入"
          value={formatCurrencyFull(summary.totalIncome)}
          icon={CreditCard}
          variant="income"
        />
        <StatCard
          title="总支出"
          value={formatCurrencyFull(summary.totalExpense)}
          icon={CreditCard}
          variant="expense"
        />
      </StatGrid>

      <SectionCard title="余额变化" description={`${selectedAccount} 的日均余额趋势`}>
        <div className="h-[350px]">
          {dailyBalances.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailyBalances} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11 }}
                  className="text-basalt-muted-foreground"
                />
                <YAxis
                  tick={{ fontSize: 12 }}
                  className="text-basalt-muted-foreground"
                  tickFormatter={formatCurrencyK}
                />
                <Tooltip
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <ChartTooltip
                        className="text-basalt-sm tabular-nums"
                        style={{ maxWidth: "none" }}
                      >
                        <p className="mb-1 font-medium">{label}</p>
                        {payload.map((entry) => (
                          <p key={String(entry.dataKey)} className="text-basalt-muted-foreground">
                            {entry.name}: {formatCurrencyFull(Number(entry.value ?? 0))}
                          </p>
                        ))}
                      </ChartTooltip>
                    ) : null
                  }
                />
                <Line
                  type="monotone"
                  dataKey="balance"
                  name="余额"
                  stroke="hsl(var(--chart-1))"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <Empty icon={<CreditCard className="size-8" />} title="暂无余额数据" />
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="交易明细"
        description={<span className="tabular-nums">{displayEntries.length} 条记录</span>}
      >
        <div className="relative w-full overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead>类别</TableHead>
                <TableHead>类型</TableHead>
                <TableHead className="text-right">金额</TableHead>
                <TableHead className="text-right">余额</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayEntries.map((entry) => {
                const info = TYPE_META[entry.type] ?? {
                  label: "支出",
                  color: "text-expense",
                  tone: "danger" as const,
                };
                const isAnchor = entry.isAnchor === true;
                return (
                  <TableRow key={entry.id} className={isAnchor ? "bg-basalt-muted/50" : ""}>
                    <TableCell className="tabular-nums">{entry.date}</TableCell>
                    <TableCell>
                      {isAnchor ? (
                        <Badge variant="outline">锚点</Badge>
                      ) : (
                        <span className="text-basalt-sm">
                          {entry.primaryCategory ?? "—"}
                          {entry.tertiaryCategory ? ` / ${entry.tertiaryCategory}` : ""}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge tone={info.tone}>{info.label}</Badge>
                    </TableCell>
                    <TableCell className={cn("text-right font-medium tabular-nums", info.color)}>
                      {isAnchor ? "—" : formatCurrencyFull(entry.amount)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrencyFull(entry.balanceAfter)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </SectionCard>
    </div>
  );
}
