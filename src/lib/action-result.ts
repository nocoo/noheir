export type ActionResult<T = void> = { success: true; data: T } | { success: false; error: string };

export async function runAction<T>(
  fn: () => Promise<T>,
  fallbackError: string,
): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await fn() };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : fallbackError };
  }
}

export const STALE_VERSION_MSG = "数据版本已变化，请刷新并核对后重新编辑；未自动重试。";

export function definedEntries(
  obj: Record<string, unknown>,
  dropNull = false,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => (dropNull ? v != null : v !== undefined)),
  );
}

export function ifMatchHeader(version: number | undefined, msg = "Invalid version"): string {
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0)
    throw new Error(msg);
  return `"${version}"`;
}
