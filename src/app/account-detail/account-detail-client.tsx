import { LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { ChartTooltip } from "@nocoo/basalt/components/chart";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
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

const TYPE_META: Record<
  string,
  { label: string; color: string; tone: "success" | "danger" | "info" | "neutral" }
> = {
  income: { label: "收入", color: "text-income", tone: "success" },
  expense: { label: "支出", color: "text-expense", tone: "danger" },
  transfer: { label: "转账", color: "text-basalt-primary", tone: "info" },
  anchor: { label: "锚点", color: "text-basalt-muted-foreground", tone: "neutral" },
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

  const updateParams = (mutate: (p: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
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
              <Select
                value={selectedCurrency}
                onValueChange={(cur) =>
                  updateParams((p) => {
                    p.set("currency", cur);
                    p.delete("account");
                  })
                }
              >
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
            <Select
              value={selectedAccount}
              onValueChange={(acc) => updateParams((p) => p.set("account", acc))}
            >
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

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-lg font-semibold leading-none tracking-tight">
            余额变化
          </h3>
          <p className="text-basalt-muted-foreground text-sm">{selectedAccount} 的日均余额趋势</p>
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
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <Empty icon={<CreditCard className="size-8" />} title="暂无余额数据" />
            )}
          </div>
        </LayerCard.Body>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-lg font-semibold leading-none tracking-tight">
            交易明细
          </h3>
          <p className="text-basalt-muted-foreground text-sm tabular-nums">
            {displayEntries.length} 条记录
          </p>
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
                  const typeInfo = TYPE_META[entry.type] ?? {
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
                          <span className="text-sm">
                            {entry.primaryCategory ?? "—"}
                            {entry.tertiaryCategory ? ` / ${entry.tertiaryCategory}` : ""}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge tone={typeInfo.tone}>{typeInfo.label}</Badge>
                      </TableCell>
                      <TableCell
                        className={cn("text-right font-medium tabular-nums", typeInfo.color)}
                      >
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
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
