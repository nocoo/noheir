import {
  computeOccurrences,
  daysInMonth,
  formatIso,
  parseIso,
  type RecurrenceRule,
} from "@/lib/recurring-expense";

export interface PlanForecastCategory {
  key: string;
  label: string;
  colorToken?: string;
}

export interface PlanForecastPoint extends Record<string, unknown> {
  month: string;
  monthIso: string;
  total: number;
  cumulative: number;
  count: number;
}

export interface PlanForecastResult {
  categories: PlanForecastCategory[];
  points: PlanForecastPoint[];
  total12mCny: number;
  hasNonCny: boolean;
}

export function addMonthsIso(monthStartIso: string, delta: number): string {
  const { year, month } = parseIso(monthStartIso);
  const total = year * 12 + (month - 1) + delta;
  return formatIso({
    year: Math.floor(total / 12),
    month: (((total % 12) + 12) % 12) + 1,
    day: 1,
  });
}

export function buildPlan12MonthForecast(
  rules: ReadonlyArray<RecurrenceRule>,
  categories: ReadonlyArray<{ id: string; name: string; colorToken?: string }>,
  startMonthIso: string,
  monthCount = 12,
): PlanForecastResult {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const months = Array.from({ length: monthCount }, (_, i) => {
    const start = addMonthsIso(startMonthIso, i);
    const { year, month } = parseIso(start);
    return {
      monthStart: start,
      monthEnd: formatIso({ year, month, day: daysInMonth(year, month) }),
      label: `${year}-${String(month).padStart(2, "0")}`,
    };
  });

  const catTotals = new Map<string, { label: string; colorToken?: string; total: number }>();
  const monthlyBuckets = months.map(() => ({
    byCat: new Map<string, number>(),
    total: 0,
    count: 0,
  }));
  let hasNonCny = false;

  for (const rule of rules) {
    const cat = rule.categoryId ? catById.get(rule.categoryId) : undefined;
    const catId = cat ? cat.id : "__uncategorized__";
    const catLabel = cat ? cat.name : "未分类";

    for (let i = 0; i < months.length; i++) {
      const m = months[i];
      if (!m) continue;
      const occs = computeOccurrences(rule, m.monthStart, m.monthEnd);
      if (occs.length === 0) continue;
      if (rule.currency !== "CNY") {
        hasNonCny = true;
        continue;
      }
      const yuan = (rule.amountCents * occs.length) / 100;
      const bucket = monthlyBuckets[i];
      if (!bucket) continue;
      bucket.total += yuan;
      bucket.count += occs.length;
      bucket.byCat.set(catId, (bucket.byCat.get(catId) ?? 0) + yuan);

      const prev = catTotals.get(catId);
      if (prev) prev.total += yuan;
      else
        catTotals.set(catId, {
          label: catLabel,
          ...(cat?.colorToken ? { colorToken: cat.colorToken } : {}),
          total: yuan,
        });
    }
  }

  const sortedCats = [...catTotals.entries()].sort((a, b) => b[1].total - a[1].total);
  const topCats = sortedCats.slice(0, 5);
  const hasOther = sortedCats.length > 5;
  const topIds = new Set(topCats.map(([id]) => id));

  const seriesCats: PlanForecastCategory[] = topCats
    .map(([id, info], idx) => ({
      key: `cat_${idx}`,
      label: info.label,
      ...(info.colorToken ? { colorToken: info.colorToken } : {}),
      _id: id,
    }))
    .map(({ key, label, colorToken }) => ({
      key,
      label,
      ...(colorToken ? { colorToken } : {}),
    }));
  if (hasOther) {
    seriesCats.push({ key: `cat_${seriesCats.length}`, label: "其他" });
  }
  const keyByCatId = new Map<string, string>(topCats.map(([id], idx) => [id, `cat_${idx}`]));
  const otherKey = hasOther ? `cat_${topCats.length}` : null;

  let cumulative = 0;
  const points: PlanForecastPoint[] = months.map((m, i) => {
    const bucket = monthlyBuckets[i] ?? { byCat: new Map<string, number>(), total: 0, count: 0 };
    cumulative += bucket.total;
    const pt: PlanForecastPoint = {
      month: m.label,
      monthIso: m.monthStart,
      total: Number(bucket.total.toFixed(2)),
      cumulative: Number(cumulative.toFixed(2)),
      count: bucket.count,
    };
    for (const c of seriesCats) pt[c.key] = 0;
    for (const [catId, amount] of bucket.byCat.entries()) {
      const k = topIds.has(catId) ? keyByCatId.get(catId) : otherKey;
      if (k) pt[k] = Number((Number(pt[k] ?? 0) + amount).toFixed(2));
    }
    return pt;
  });

  return {
    categories: seriesCats,
    points,
    total12mCny: Number(cumulative.toFixed(2)),
    hasNonCny,
  };
}
