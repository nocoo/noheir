import { LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { CreditCard } from "@nocoo/basalt/icons";
import { useNavigate, useSearchParams } from "react-router";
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
import type { DailyBalance, DisplayEntry } from "@/domain/dashboard/account-detail";
import { formatCurrencyFull, formatCurrencyK } from "@/lib/chart-config";
import { cn } from "@/lib/utils";

interface AccountDetailSummary {
  totalIncome: number;
  totalExpense: number;
  initialBalance: number;
  finalBalance: number;
  hasAnchor: boolean;
  transactionCount: number;
}

interface AccountDetailClientProps {
  uniqueAccounts: string[];
  selectedAccount: string;
  selectedCurrency?: "CNY" | "USD" | "HKD";
  availableCurrencies?: Array<"CNY" | "USD" | "HKD">;
  dailyBalances: DailyBalance[];
  displayEntries: DisplayEntry[];
  summary: AccountDetailSummary;
}

const TYPE_LABELS: Record<string, { label: string; color: string }> = {
  income: { label: "收入", color: "text-income" },
  expense: { label: "支出", color: "text-expense" },
  transfer: { label: "转账", color: "text-blue-600" },
  anchor: { label: "锚点", color: "text-basalt-muted-foreground" },
};

export function AccountDetailClient({
  uniqueAccounts,
  selectedAccount,
  selectedCurrency = "CNY",
  availableCurrencies = ["CNY"],
  dailyBalances,
  displayEntries,
  summary,
}: AccountDetailClientProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const handleAccountChange = (account: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("account", account);
    navigate(`/account-detail?${params.toString()}`);
  };

  const handleCurrencyChange = (currency: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("currency", currency);
    params.delete("account");
    navigate(`/account-detail?${params.toString()}`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <CreditCard className="text-basalt-primary size-6" />
            账户明细
          </span>
        }
        description={`查看单个账户的余额变化和交易明细（当前币种：${selectedCurrency}）`}
        actions={
          <div className="flex items-center gap-2">
            {availableCurrencies.length > 1 && (
              <Select value={selectedCurrency} onValueChange={handleCurrencyChange}>
                <SelectTrigger className="w-[100px]" aria-label="币种">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableCurrencies.map((cur) => (
                    <SelectItem key={cur} value={cur}>
                      {cur}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select value={selectedAccount} onValueChange={handleAccountChange}>
              <SelectTrigger className="w-[200px]">
                <SelectValue placeholder="选择账户" />
              </SelectTrigger>
              <SelectContent>
                {uniqueAccounts.map((acc) => (
                  <SelectItem key={acc} value={acc}>
                    {acc}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      {/* Summary Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
      </div>

      {/* Balance Line Chart */}
      <LayerCard>
        <LayerCard.Header className="items-stretch flex-col gap-1.5">
          <h3 className="text-lg font-semibold leading-none tracking-tight text-basalt-foreground">
            余额变化
          </h3>
          <p className="text-sm text-basalt-muted-foreground">{selectedAccount} 的日均余额趋势</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="h-[350px]">
            {dailyBalances.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={dailyBalances}
                  margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
                >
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
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      return (
                        <ChartTooltip className="text-basalt-sm" style={{ maxWidth: "none" }}>
                          <p className="mb-1 font-medium">{label}</p>
                          {payload.map((entry) => (
                            <p key={String(entry.dataKey)} className="text-basalt-muted-foreground">
                              {entry.name}: {formatCurrencyFull(Number(entry.value ?? 0))}
                            </p>
                          ))}
                        </ChartTooltip>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="balance"
                    name="余额"
                    stroke="hsl(var(--chart-1))"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-basalt-muted-foreground flex h-full items-center justify-center">
                暂无余额数据
              </div>
            )}
          </div>
        </LayerCard.Body>
      </LayerCard>

      {/* Transaction Table */}
      <LayerCard>
        <LayerCard.Header className="items-stretch flex-col gap-1.5">
          <h3 className="text-lg font-semibold leading-none tracking-tight text-basalt-foreground">
            交易明细
          </h3>
          <p className="text-sm text-basalt-muted-foreground">{displayEntries.length} 条记录</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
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
                  const typeInfo = TYPE_LABELS[entry.type] ?? {
                    label: "支出",
                    color: "text-expense",
                  };
                  const isAnchor = entry.isAnchor === true;

                  return (
                    <TableRow key={entry.id} className={cn(isAnchor && "bg-basalt-muted/50")}>
                      <TableCell>{entry.date}</TableCell>
                      <TableCell>
                        {isAnchor ? (
                          <Badge variant="outline">锚点</Badge>
                        ) : (
                          <span className="text-sm">
                            {entry.primaryCategory ?? "—"}
                            {entry.tertiaryCategory ? ` / ${entry.tertiaryCategory}` : ""}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          tone={entry.type === "expense" ? "danger" : "neutral"}
                          variant={entry.type === "income" ? "solid" : "soft"}
                        >
                          {typeInfo.label}
                        </Badge>
                      </TableCell>
                      <TableCell className={cn("text-right font-medium", typeInfo.color)}>
                        {isAnchor ? "—" : formatCurrencyFull(entry.amount)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrencyFull(entry.balanceAfter)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
