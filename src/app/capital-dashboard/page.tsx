import { useLoaderData } from "react-router";
import { toUnitDisplayInfo } from "@/lib/capital-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { CapitalDashboardClient } from "./capital-dashboard-client";

export interface CapitalDashboardLoaderData {
  units: ReturnType<typeof toUnitDisplayInfo>[];
}

export async function capitalDashboardLoader(): Promise<CapitalDashboardLoaderData> {
  const result = await workerDbClient.listUnits({ with_products: true });
  return { units: result.units.map((raw) => toUnitDisplayInfo(raw as Record<string, unknown>)) };
}

export default function CapitalDashboardPage() {
  return <CapitalDashboardClient units={useLoaderData<CapitalDashboardLoaderData>().units} />;
}
