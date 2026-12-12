import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { ArrowRight, ArrowRightLeft } from "@nocoo/basalt/icons";
import { useState } from "react";
import { formatCurrencyFull } from "@/lib/chart-config";

interface FlowNode {
  source: string;
  target: string;
  value: number;
}

interface FlowAnalysisClientProps {
  incomeFlows: FlowNode[];
  expenseFlows: FlowNode[];
}

function FlowList({ flows, tone }: { flows: FlowNode[]; tone: "success" | "danger" }) {
  const maxValue = flows[0]?.value ?? 1;

  if (flows.length === 0) {
    return <Empty icon={<ArrowRightLeft className="size-8" />} title="暂无资金流向数据" />;
  }

  return (
    <div className="space-y-3">
      {flows.map((flow) => {
        const pct = Math.max((flow.value / maxValue) * 100, 4);
        return (
          <div key={`${flow.source}-${flow.target}`} className="space-y-1.5">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs">
                  {flow.source}
                </Badge>
                <ArrowRight className="text-basalt-muted-foreground size-3" />
                <Badge variant="soft" className="text-xs">
                  {flow.target}
                </Badge>
              </div>
              <span className="font-medium tabular-nums">{formatCurrencyFull(flow.value)}</span>
            </div>
            <Meter
              hideValue
              value={pct}
              tone={tone}
              size="sm"
              aria-label={`${flow.source} 到 ${flow.target}`}
            />
          </div>
        );
      })}
    </div>
  );
}

export function FlowAnalysisClient({ incomeFlows, expenseFlows }: FlowAnalysisClientProps) {
  const [tab, setTab] = useState("income");

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <ArrowRightLeft className="text-basalt-primary size-6" />
            流向分析
          </span>
        }
        description="可视化资金从来源到分类的流向分布"
      />

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-lg font-semibold leading-none tracking-tight">
            资金流向
          </h3>
          <p className="text-basalt-muted-foreground text-sm">
            展示账户到分类、分类到子分类的资金流向
          </p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="income">收入流向 ({incomeFlows.length})</TabsTrigger>
              <TabsTrigger value="expense">支出流向 ({expenseFlows.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="income" className="pt-4">
              <FlowList flows={incomeFlows} tone="success" />
            </TabsContent>
            <TabsContent value="expense" className="pt-4">
              <FlowList flows={expenseFlows} tone="danger" />
            </TabsContent>
          </Tabs>
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
