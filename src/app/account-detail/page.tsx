import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { TableBody, TableCell, TableRow } from "@nocoo/basalt/components/table";
import { CreditCard } from "@nocoo/basalt/icons";
import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartBox,
  CurrencyTooltip,
  PageTitle,
  SectionCard,
  SelectField,
  StatRow,
  TableHeads,
  TableScroll,
} from "@/components/shared/ui-primitives";
import {
  buildAccountDetailData,
  buildBalanceEntries,
  buildUniqueAccounts,
} from "@/domain/dashboard/account-detail";
import { formatCompactMoney, formatMoney } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { FINANCE_SERIES } from "@/lib/palette";
import { toDomainTransaction, toDomainTransfer } from "@/lib/transaction-mappers";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";

type SupportedCurrency = "CNY" | "USD" | "HKD";
const isCurrency = (v: string): v is SupportedCurrency => v === "CNY" || v === "USD" || v === "HKD";

export async function accountDetailLoader({ request }: { request: Request }) {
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
  } = useLoaderData<typeof accountDetailLoader>();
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

      <StatRow
        items={[
          {
            title: "期初余额",
            value: formatMoney(summary.initialBalance, selectedCurrency),
            icon: CreditCard,
            variant: "warning",
          },
          {
            title: "期末余额",
            value: formatMoney(summary.finalBalance, selectedCurrency),
            icon: CreditCard,
            variant: "warning",
          },
          {
            title: "总收入",
            value: formatMoney(summary.totalIncome, selectedCurrency),
            icon: CreditCard,
            variant: "income",
          },
          {
            title: "总支出",
            value: formatMoney(summary.totalExpense, selectedCurrency),
            icon: CreditCard,
            variant: "expense",
          },
        ]}
      />

      <SectionCard title="余额变化" description={`${selectedAccount} 的交易日余额走势`}>
        {dailyBalances.length > 0 ? (
          <ChartBox>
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
                tickFormatter={(v: number) => formatCompactMoney(v, selectedCurrency)}
              />
              <CurrencyTooltip currency={selectedCurrency} />
              <Line
                type="monotone"
                dataKey="balance"
                name="余额"
                stroke={FINANCE_SERIES.balance}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ChartBox>
        ) : (
          <Empty icon={<CreditCard className="size-8" />} title="暂无余额数据" />
        )}
      </SectionCard>

      <SectionCard
        title="交易明细"
        description={<span className="tabular-nums">{displayEntries.length} 条记录</span>}
      >
        <TableScroll>
          <TableHeads
            cols={["日期", "类别", "类型", ["金额", "text-right"], ["余额", "text-right"]]}
          />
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
                    {isAnchor ? "—" : formatMoney(entry.amount, selectedCurrency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(entry.balanceAfter, selectedCurrency)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </TableScroll>
      </SectionCard>
    </div>
  );
}
