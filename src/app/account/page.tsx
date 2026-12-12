import { Button, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@nocoo/basalt/components/collapsible";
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
import {
  Archive,
  ChevronDown,
  CreditCard,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "@nocoo/basalt/icons";
import { useState } from "react";
import { Link, useLoaderData } from "react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatCard } from "@/components/shared/stat-card";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import type { AccountBalanceItem, BalanceSheetCurrencySummary } from "@/domain/api-contract";
import {
  type AccountSummary,
  buildAccountGroups,
  buildChartData,
  buildPieData,
} from "@/domain/dashboard/account-analysis";
import type { AccountType } from "@/domain/types";
import { formatCents, formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";
import { CHART_COLORS, chart } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";

type SerializedAcc = Pick<
  AccountSummary,
  "name" | "income" | "expense" | "balance" | "transactionCount"
>;
const strip = ({
  name,
  income,
  expense,
  balance,
  transactionCount,
}: AccountSummary): SerializedAcc => ({
  name,
  income,
  expense,
  balance,
  transactionCount,
});

export interface AccountLoaderData {
  accounts: SerializedAcc[];
  accountGroups: Array<{
    prefix: string;
    totalIncome: number;
    totalExpense: number;
    totalBalance: number;
    totalTransactions: number;
    accountType?: AccountType | undefined;
    accounts: SerializedAcc[];
  }>;
  chartData: ReturnType<typeof buildChartData>;
  pieData: ReturnType<typeof buildPieData>;
  summaryStats: {
    accountCount: number;
    totalTransactions: number;
    totalFlow: number;
    totalIncome: number;
    totalExpense: number;
  };
  balanceSheet: BalanceSheetCurrencySummary[];
  archivedAccounts: AccountBalanceItem[];
  asOf: string;
}

export async function accountLoader({ request }: { request: Request }): Promise<AccountLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const asOf = getLocalDateString();
  const [accountSummary, balanceSheetResult, allBalancesResult] = await Promise.all([
    workerDbClient.getAccountSummary(selectedYear, "CNY"),
    financeApi.getBalanceSheet(asOf),
    financeApi.getAccountBalances(asOf, { includeArchived: true }),
  ]);

  let totalTransactions = 0;
  let totalFlow = 0;
  const accountMap = new Map<string, AccountSummary>();
  for (const row of accountSummary.accounts) {
    let acc = accountMap.get(row.account);
    if (!acc) {
      acc = {
        name: row.account,
        income: 0,
        expense: 0,
        balance: 0,
        transactionCount: 0,
        categories: new Map(),
      };
      accountMap.set(row.account, acc);
    }
    const amount = row.total / 100;
    if (row.type === "income") acc.income += amount;
    else acc.expense += amount;
    acc.balance = acc.income - acc.expense;
    acc.transactionCount += row.count;
    totalTransactions += row.count;
    totalFlow += amount;
  }

  const accountData = [...accountMap.values()].sort(
    (a, b) => b.income + b.expense - (a.income + a.expense),
  );
  const accountGroups = buildAccountGroups(accountData, "prefix");

  return {
    accounts: accountData.map(strip),
    accountGroups: accountGroups.map((g) => ({ ...g, accounts: g.accounts.map(strip) })),
    chartData: buildChartData(accountData),
    pieData: buildPieData(accountData),
    summaryStats: {
      accountCount: accountData.length,
      totalTransactions,
      totalFlow,
      totalIncome: accountData.reduce((s, a) => s + a.income, 0),
      totalExpense: accountData.reduce((s, a) => s + a.expense, 0),
    },
    balanceSheet: balanceSheetResult.data,
    archivedAccounts: allBalancesResult.data.filter((item) => item.accountStatus === "archived"),
    asOf,
  };
}

const PIE_COLORS = [...CHART_COLORS.slice(0, 5), chart.steel];

export default function AccountPage() {
  const {
    accounts,
    accountGroups,
    chartData,
    pieData,
    summaryStats,
    balanceSheet,
    archivedAccounts,
    asOf,
  } = useLoaderData<AccountLoaderData>();
  const [showArchived, setShowArchived] = useState(false);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Wallet}>账户分析</PageTitle>}
        description="分币种资产负债概览与各账户收支分布"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/account-types">账户管理</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/balance-anchors">余额校准</Link>
            </Button>
          </div>
        }
      />

      {balanceSheet.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-basalt-sm font-semibold text-basalt-foreground">
            资产负债汇总{asOf ? `（截至 ${asOf}，分币种独立统计）` : ""}
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {balanceSheet.map((sheet) => (
              <LayerCard key={sheet.currency}>
                <LayerCard.Header className="flex-row items-center justify-between pb-2">
                  <div className="flex items-center gap-2">
                    <Badge>{sheet.currency}</Badge>
                    <span className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                      已知 {sheet.knownCount} / 未知 {sheet.unknownCount}
                      {sheet.archivedCount > 0 ? ` · 已销户 ${sheet.archivedCount}` : ""}
                    </span>
                  </div>
                </LayerCard.Header>
                <LayerCard.Body className="space-y-3 text-basalt-sm">
                  <div className="flex items-baseline justify-between">
                    <span className="text-basalt-muted-foreground">净资产</span>
                    <span className="font-display text-basalt-lg font-semibold tabular-nums">
                      {formatCents(sheet.netWorthCents, sheet.currency)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-basalt-xs">
                    <LayerCard.Well className="p-2.5">
                      <div className="text-basalt-muted-foreground">总资产</div>
                      <div className="font-semibold text-income tabular-nums">
                        {formatCents(sheet.totalAssetsCents, sheet.currency)}
                      </div>
                    </LayerCard.Well>
                    <LayerCard.Well className="p-2.5">
                      <div className="text-basalt-muted-foreground">总负债</div>
                      <div className="font-semibold text-expense tabular-nums">
                        {formatCents(sheet.totalLiabilitiesCents, sheet.currency)}
                      </div>
                    </LayerCard.Well>
                  </div>
                  {sheet.unitMirroredAssetsCents !== 0 && (
                    <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                      其中资金单元镜像账户：
                      {formatCents(sheet.unitMirroredAssetsCents, sheet.currency)}
                    </p>
                  )}
                  {sheet.excludedTrackedAssets.accounts.length > 0 && (
                    <div className="flex items-center justify-between border-t border-basalt-border pt-2 text-basalt-xs text-basalt-muted-foreground">
                      <span>追踪不计入净资产 ({sheet.excludedTrackedAssets.accounts.length})</span>
                      <span className="font-medium tabular-nums">
                        {formatCents(sheet.excludedTrackedAssets.totalCents, sheet.currency)}
                      </span>
                    </div>
                  )}
                </LayerCard.Body>
              </LayerCard>
            ))}
          </div>
        </section>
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

      <StatGrid columns={4}>
        <StatCard
          title="账户数量"
          value={String(summaryStats.accountCount)}
          icon={CreditCard}
          variant="primary"
        />
        <StatCard
          title="总流水"
          value={formatCurrencyFull(summaryStats.totalFlow)}
          icon={Wallet}
          variant="warning"
        />
        <StatCard
          title="净流入"
          value={formatCurrencyFull(summaryStats.totalIncome)}
          icon={TrendingUp}
          variant="income"
        />
        <StatCard
          title="净流出"
          value={formatCurrencyFull(summaryStats.totalExpense)}
          icon={TrendingDown}
          variant="expense"
        />
      </StatGrid>

      <SectionCard title="账户收支对比">
        <div className="h-[380px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData.slice(0, 15)}
              margin={{ top: 16, right: 24, left: 16, bottom: 56 }}
            >
              <CartesianGrid strokeDasharray="3 3" className="stroke-basalt-border/50" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11 }}
                angle={-45}
                textAnchor="end"
                height={76}
              />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={formatCurrencyK} />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <ChartTooltip className="text-basalt-sm" style={{ maxWidth: "none" }}>
                      <p className="mb-1 font-medium">{label}</p>
                      {payload.map((entry) => (
                        <p
                          key={String(entry.dataKey)}
                          className="tabular-nums"
                          style={{ color: String(entry.color ?? "") }}
                        >
                          {entry.name}: {formatCurrencyFull(Number(entry.value ?? 0))}
                        </p>
                      ))}
                    </ChartTooltip>
                  ) : null
                }
              />
              <Legend />
              <Bar
                dataKey="income"
                name="收入"
                fill="var(--color-income)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="expense"
                name="支出"
                fill="var(--color-expense)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="balance"
                name="结余"
                fill={chart.sky}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="交易量分布" description="各账户交易金额占比">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={100}
                  innerRadius={52}
                  paddingAngle={2}
                  isAnimationActive={false}
                  label={({ name, percent }: { name?: string | number; percent?: number }) =>
                    `${String(name ?? "")} ${((percent ?? 0) * 100).toFixed(1)}%`
                  }
                >
                  {pieData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={PIE_COLORS[idx % PIE_COLORS.length] ?? chart.steel}
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    const d = active
                      ? (payload?.[0]?.payload as
                          | { name: string; value: number; percentage: number }
                          | undefined)
                      : undefined;
                    return d ? (
                      <ChartTooltip className="text-basalt-sm" style={{ maxWidth: "none" }}>
                        <p className="font-medium">{d.name}</p>
                        <p className="text-basalt-muted-foreground tabular-nums">
                          {formatCurrencyFull(d.value)} ({d.percentage.toFixed(1)}%)
                        </p>
                      </ChartTooltip>
                    ) : null;
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard title="账户分组" description="按前缀分组的账户概览" bodyClassName="space-y-4">
          {accountGroups.map((group) => (
            <div key={group.prefix} className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="text-basalt-sm font-semibold">{group.prefix}</h4>
                  <Badge>{group.accounts.length} 账户</Badge>
                </div>
                <span
                  className={cn(
                    "text-basalt-sm font-medium tabular-nums",
                    group.totalBalance >= 0 ? "text-income" : "text-expense",
                  )}
                >
                  {formatCurrencyFull(group.totalBalance)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {group.accounts.slice(0, 6).map((acc) => (
                  <LayerCard.Well key={acc.name} className="p-2 text-basalt-xs">
                    <p className="truncate font-medium">{acc.name}</p>
                    <p className="text-basalt-muted-foreground tabular-nums">
                      {acc.transactionCount}笔
                    </p>
                  </LayerCard.Well>
                ))}
              </div>
            </div>
          ))}
        </SectionCard>
      </div>

      <SectionCard title="账户明细表">
        <div className="relative w-full overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>账户</TableHead>
                <TableHead className="text-right">收入</TableHead>
                <TableHead className="text-right">支出</TableHead>
                <TableHead className="text-right">结余</TableHead>
                <TableHead className="text-right">笔数</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((acc) => (
                <TableRow key={acc.name}>
                  <TableCell className="font-medium">{acc.name}</TableCell>
                  <TableCell className="text-right text-income tabular-nums">
                    {formatCurrencyFull(acc.income)}
                  </TableCell>
                  <TableCell className="text-right text-expense tabular-nums">
                    {formatCurrencyFull(acc.expense)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right font-medium tabular-nums",
                      acc.balance >= 0 ? "text-income" : "text-expense",
                    )}
                  >
                    {formatCurrencyFull(acc.balance)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{acc.transactionCount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </SectionCard>
    </div>
  );
}
