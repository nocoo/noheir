import { useLoaderData } from "react-router";
import {
  buildDecisionStats,
  buildFilterCounts,
  classifyDecisions,
} from "@/domain/assets/capital-decisions";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { CapitalDecisionsClient } from "./capital-decisions-client";

export interface CapitalDecisionsLoaderData {
  serializedDecisions: Array<{
    unitCode: string;
    amount: number;
    currency: string;
    strategy: string;
    tactics: string;
    status: string;
    productName: string | null;
    availableDate: string | null;
    daysUntilAvailable?: number | null;
    urgency: string;
    reason: string;
    action: string;
  }>;
  stats: {
    totalDecisions: number;
    urgentCount: number;
    soonCount: number;
    normalCount: number;
    totalAmount: number;
    urgentAmount: number;
    soonAmount: number;
    normalAmount: number;
  };
  filterCounts: ReturnType<typeof buildFilterCounts>;
}

export async function capitalDecisionsLoader(): Promise<CapitalDecisionsLoaderData> {
  const { units } = await workerDbClient.listUnits({ with_products: true });
  const decisions = classifyDecisions(
    units.map((r) => toUnitDisplayInfo(r as Record<string, unknown>)),
  );
  const stats = buildDecisionStats(decisions);
  const cny = buildDecisionStats(decisions.filter((d) => d.unit.currency === "CNY"));
  return {
    serializedDecisions: decisions.map((d) => ({
      unitCode: d.unit.unitCode,
      amount: d.unit.amount,
      currency: d.unit.currency,
      strategy: d.unit.strategy,
      tactics: d.unit.tactics,
      status: d.unit.status,
      productName: d.unit.product?.name ?? null,
      availableDate: d.unit.availableDate,
      daysUntilAvailable: d.unit.daysUntilAvailable,
      urgency: d.urgency,
      reason: d.reason,
      action: d.details,
    })),
    stats: {
      totalDecisions: stats.total,
      urgentCount: stats.high,
      soonCount: stats.medium,
      normalCount: stats.low,
      totalAmount: cny.totalAmount,
      urgentAmount: cny.highAmount,
      soonAmount: cny.mediumAmount,
      normalAmount: cny.lowAmount,
    },
    filterCounts: buildFilterCounts(decisions),
  };
}

export default function CapitalDecisionsPage() {
  const { serializedDecisions, stats, filterCounts } = useLoaderData<CapitalDecisionsLoaderData>();
  return (
    <CapitalDecisionsClient
      decisions={serializedDecisions}
      stats={stats}
      filterCounts={filterCounts}
    />
  );
}
