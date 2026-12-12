import { Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { ArrowRight, ArrowRightLeft } from "@nocoo/basalt/icons";
import { useState } from "react";
import { useLoaderData } from "react-router";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import { formatCurrencyFull } from "@/lib/chart-config";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";

interface FlowNode {
  source: string;
  target: string;
  value: number;
}
export interface FlowLoaderData {
  incomeFlows: FlowNode[];
  expenseFlows: FlowNode[];
}

export async function flowLoader({ request }: { request: Request }): Promise<FlowLoaderData> {
  const { selectedYear } = await resolveSelectedYear(request);
  const flowData = await workerDbClient.getFlowSummary(selectedYear, "CNY");
  const build = (type: "income" | "expense"): FlowNode[] => {
    const map = new Map<string, number>();
    for (const r of flowData.account_to_category)
      if (r.type === type)
        map.set(
          `${r.account}|||${r.primary_category}`,
          (map.get(`${r.account}|||${r.primary_category}`) ?? 0) + r.total,
        );
    for (const r of flowData.category_to_subcategory)
      if (r.type === type && r.secondary_category)
        map.set(
          `${r.primary_category}|||${r.secondary_category}`,
          (map.get(`${r.primary_category}|||${r.secondary_category}`) ?? 0) + r.total,
        );
    return Array.from(map, ([k, v]) => {
      const [source = "", target = ""] = k.split("|||");
      return { source, target, value: v / 100 };
    })
      .sort((a, b) => b.value - a.value)
      .slice(0, 50);
  };
  return { incomeFlows: build("income"), expenseFlows: build("expense") };
}

export default function FlowPage() {
  const { incomeFlows, expenseFlows } = useLoaderData<FlowLoaderData>();
  const [tab, setTab] = useState("income");
  const renderList = (flows: FlowNode[], tone: "success" | "danger") => {
    const max = flows[0]?.value ?? 1;
    if (!flows.length)
      return <Empty icon={<ArrowRightLeft className="size-8" />} title="暂无资金流向数据" />;
    return (
      <div className="space-y-3">
        {flows.map((f) => (
          <div key={`${f.source}-${f.target}`} className="space-y-1.5">
            <div className="flex items-center justify-between text-basalt-sm">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{f.source}</Badge>
                <ArrowRight className="size-3 text-basalt-muted-foreground" />
                <Badge variant="soft">{f.target}</Badge>
              </div>
              <span className="font-medium tabular-nums">{formatCurrencyFull(f.value)}</span>
            </div>
            <Meter
              hideValue
              value={Math.max((f.value / max) * 100, 4)}
              tone={tone}
              size="sm"
              aria-label={`${f.source} 到 ${f.target}`}
            />
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={ArrowRightLeft}>流向分析</PageTitle>}
        description="可视化资金从来源到分类的流向分布"
      />
      <SectionCard title="资金流向" description="展示账户到分类、分类到子分类的资金流向">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="income">收入流向 ({incomeFlows.length})</TabsTrigger>
            <TabsTrigger value="expense">支出流向 ({expenseFlows.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="income" className="pt-4">
            {renderList(incomeFlows, "success")}
          </TabsContent>
          <TabsContent value="expense" className="pt-4">
            {renderList(expenseFlows, "danger")}
          </TabsContent>
        </Tabs>
      </SectionCard>
    </div>
  );
}
