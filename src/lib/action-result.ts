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

export function definedEntries(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}
