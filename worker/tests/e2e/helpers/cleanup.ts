import { delA, getA, postA } from "./client";

export async function cleanupUser(userId: string): Promise<void> {
  const { user } = await getA<{ user: { id: string } }>("/api/auth/me", userId);
  if (user.id !== userId) throw new Error("Seeded test identity mismatch");
  await postA("/api/data/import", { transactions: [], transfers: [] }, undefined, userId);
  const { units } = await getA<{ units: Array<{ id: string; version: number }> }>(
    "/api/units",
    userId,
  );
  for (const u of units) await delA(`/api/units/${u.id}`, u.version, userId);
  const { products } = await getA<{ products: Array<{ id: string; version: number }> }>(
    "/api/products?includeArchived=true",
    userId,
  );
  for (const p of products) await delA(`/api/products/${p.id}`, p.version, userId);
  await delA("/api/settings", undefined, userId).catch(() => {});
}
