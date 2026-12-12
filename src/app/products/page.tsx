import { Suspense } from "react";
import { useLoaderData } from "react-router";
import type { DomainProduct } from "@/domain/types";
import { toDomainProduct, toUnitDisplayInfo } from "@/lib/capital-mappers";
import { workerDbClient } from "@/lib/worker-db-client";
import { ProductsClient } from "./products-client";

export interface ProductsLoaderData {
  products: DomainProduct[];
  serializedUnits: Array<{
    id: string;
    unitCode: string;
    amount: number;
    currency: string;
    status: string;
    strategy: string;
    tactics: string;
    productId: string | null;
    productName: string | null;
  }>;
}

export async function productsLoader(): Promise<ProductsLoaderData> {
  const [productsRes, unitsRes] = await Promise.all([
    workerDbClient.listProducts({ includeArchived: true }),
    workerDbClient.listUnits({ with_products: true }),
  ]);
  return {
    products: productsRes.products.map((r) => toDomainProduct(r as Record<string, unknown>)),
    serializedUnits: unitsRes.units.map((r) => {
      const u = toUnitDisplayInfo(r as Record<string, unknown>);
      return {
        id: u.id,
        unitCode: u.unitCode,
        amount: u.amount,
        currency: u.currency,
        status: u.status,
        strategy: u.strategy,
        tactics: u.tactics,
        productId: u.productId ?? null,
        productName: u.product?.name ?? null,
      };
    }),
  };
}

export default function ProductsPage() {
  const { products, serializedUnits } = useLoaderData<ProductsLoaderData>();
  return (
    <Suspense>
      <ProductsClient products={products} units={serializedUnits} />
    </Suspense>
  );
}
