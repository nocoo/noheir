import { useLoaderData } from "react-router";
import { workerDbClient } from "@/lib/worker-db-client";
import { resolveSelectedYear } from "../loader-helpers";
import { FlowAnalysisClient } from "./flow-analysis-client";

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

  const buildFlows = (type: "income" | "expense"): FlowNode[] => {
    const map = new Map<string, number>();
    for (const r of flowData.account_to_category) {
      if (r.type === type) {
        const k = `${r.account}|||${r.primary_category}`;
        map.set(k, (map.get(k) ?? 0) + r.total);
      }
    }
    for (const r of flowData.category_to_subcategory) {
      if (r.type === type && r.secondary_category) {
        const k = `${r.primary_category}|||${r.secondary_category}`;
        map.set(k, (map.get(k) ?? 0) + r.total);
      }
    }
    return Array.from(map, ([key, value]) => {
      const [source = "", target = ""] = key.split("|||");
      return { source, target, value: value / 100 };
    })
      .sort((a, b) => b.value - a.value)
      .slice(0, 50);
  };

  return { incomeFlows: buildFlows("income"), expenseFlows: buildFlows("expense") };
}

export default function FlowPage() {
  return <FlowAnalysisClient {...useLoaderData<FlowLoaderData>()} />;
}
