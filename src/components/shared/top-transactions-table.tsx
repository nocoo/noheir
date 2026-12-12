import { LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nocoo/basalt/components/table";
import { Trophy } from "@nocoo/basalt/icons";
import { LabelBadge } from "@/components/shared/colored-badge";
import { formatCurrencyFull } from "@/lib/chart-config";
import { cn } from "@/lib/utils";

export interface TopTransaction {
  id: string;
  date: string;
  primaryCategory: string;
  secondaryCategory: string | null;
  tertiaryCategory: string;
  account: string;
  description: string | null;
  amount: number;
}

export interface TopTransactionsTableProps {
  title: string;
  description?: string;
  transactions: TopTransaction[];
  variant: "income" | "expense";
  colorClass: string;
}

const RANK_TONES = ["warning", "info", "neutral"] as const;

export function TopTransactionsTable({
  title,
  description,
  transactions,
  colorClass,
}: TopTransactionsTableProps) {
  return (
    <LayerCard>
      <LayerCard.Header className="flex-col items-stretch gap-1">
        <h3 className="flex items-center gap-2 text-basalt-base font-semibold tracking-tight text-basalt-foreground">
          <Trophy className="size-4 text-basalt-primary" />
          {title}
        </h3>
        {description && (
          <p className="text-basalt-sm text-basalt-muted-foreground">{description}</p>
        )}
      </LayerCard.Header>
      <LayerCard.Body className="min-h-0 flex-1">
        <div className="relative w-full overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">排名</TableHead>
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
              {transactions.map((t, index) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium tabular-nums">
                    {index < 3 ? (
                      <Badge tone={RANK_TONES[index] ?? "neutral"}>#{index + 1}</Badge>
                    ) : (
                      <span className="text-basalt-muted-foreground">#{index + 1}</span>
                    )}
                  </TableCell>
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
                  <TableCell className="text-basalt-sm text-basalt-muted-foreground">
                    {t.description ?? "-"}
                  </TableCell>
                  <TableCell className={cn("text-right font-semibold tabular-nums", colorClass)}>
                    {formatCurrencyFull(t.amount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </LayerCard.Body>
    </LayerCard>
  );
}
