import { useLoaderData } from "react-router";
import type { DomainProduct, SerializedUnit } from "@/domain/types";
import { loadUnitsAndProducts } from "../loader-helpers";
import { WarehouseClient } from "./warehouse-client";

export interface WarehouseLoaderData {
  serialized: SerializedUnit[];
  products: DomainProduct[];
}

export const warehouseLoader = loadUnitsAndProducts;

export default function WarehousePage() {
  const { serialized, products } = useLoaderData<WarehouseLoaderData>();
  return <WarehouseClient units={serialized} products={products} />;
}
