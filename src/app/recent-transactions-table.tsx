import { LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { LabelBadge } from "@/components/shared/colored-badge";
import type { DomainTransaction } from "@/domain/types";
import { formatCurrencyFull } from "@/lib/chart-config";
import { cn } from "@/lib/utils";

interface RecentTransactionsTableProps {
  transactions: DomainTransaction[];
  icon: React.ElementType;
}

export function RecentTransactionsTable({
  transactions,
  icon: Icon,
}: RecentTransactionsTableProps) {
  if (transactions.length === 0) {
    return (
      <LayerCard>
        <LayerCard.Body className="py-10">
          <Empty title="暂无交易记录" description="请先导入账单数据以查看交易明细" />
        </LayerCard.Body>
      </LayerCard>
    );
  }

  return (
    <LayerCard>
      <LayerCard.Header className="flex-col items-stretch gap-1">
        <h3 className="flex items-center gap-2 text-basalt-base font-semibold tracking-tight text-basalt-foreground">
          <Icon className="size-4 text-basalt-primary" />
          最近交易记录
        </h3>
      </LayerCard.Header>
      <LayerCard.Body className="min-h-0 flex-1">
        <div className="relative w-full overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead>一级分类</TableHead>
                <TableHead>二级分类</TableHead>
                <TableHead>三级分类</TableHead>
                <TableHead className="hidden xl:table-cell">账户</TableHead>
                <TableHead>备注</TableHead>
                <TableHead className="text-right">金额</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.map((t) => {
                const isIncome = t.type === "income";
                return (
                  <TableRow key={t.id}>
                    <TableCell className="text-basalt-sm tabular-nums">{t.date}</TableCell>
                    <TableCell>
                      <LabelBadge label={t.primaryCategory} />
                    </TableCell>
                    <TableCell>
                      {t.secondaryCategory && <LabelBadge label={t.secondaryCategory} />}
                    </TableCell>
                    <TableCell>
                      <LabelBadge label={t.tertiaryCategory} />
                    </TableCell>
                    <TableCell className="hidden text-basalt-muted-foreground xl:table-cell">
                      {t.account}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate text-basalt-sm text-basalt-muted-foreground">
                      {t.note ?? "-"}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-semibold tabular-nums",
                        isIncome ? "text-income" : "text-expense",
                      )}
                    >
                      {isIncome ? "+" : "-"}
                      {formatCurrencyFull(t.amount)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </LayerCard.Body>
    </LayerCard>
  );
}
