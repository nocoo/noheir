export type FilterSchema = Record<string, string>;

export function readFilterParams<T extends FilterSchema>(
  searchParams: URLSearchParams,
  defaults: T,
): T {
  const result: Record<string, string> = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const raw = searchParams.get(key);
    if (raw !== null && raw !== "") result[key] = raw;
  }
  return result as T;
}

export function writeFilterParams<T extends FilterSchema>(
  current: URLSearchParams,
  updates: Partial<T>,
  defaults: T,
): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  for (const [key, val] of Object.entries(updates)) {
    const def = defaults[key] ?? "";
    if (!val || val === def || val === "all") next.delete(key);
    else next.set(key, val);
  }
  return next;
}

export function clearFilterParams<T extends FilterSchema>(
  current: URLSearchParams,
  defaults: T,
): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  for (const key of Object.keys(defaults)) next.delete(key);
  return next;
}

export function countActiveFilters<T extends FilterSchema>(values: T, defaults: T): number {
  let count = 0;
  for (const key of Object.keys(defaults)) {
    if (values[key] !== defaults[key] && values[key] !== "" && values[key] !== "all") count += 1;
  }
  return count;
}
