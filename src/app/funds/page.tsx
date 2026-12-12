import { useLoaderData } from "react-router";
import type { DomainProduct, SerializedUnit } from "@/domain/types";
import { loadUnitsAndProducts } from "../loader-helpers";
import { FundsClient } from "./funds-client";

export interface FundsLoaderData {
  serialized: SerializedUnit[];
  products: DomainProduct[];
}

export const fundsLoader = loadUnitsAndProducts;

export default function FundsPage() {
  const { serialized, products } = useLoaderData<FundsLoaderData>();
  return <FundsClient units={serialized} products={products} />;
}
