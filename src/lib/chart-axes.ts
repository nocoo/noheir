export function niceStep(roughStep: number): number {
  if (!Number.isFinite(roughStep) || roughStep <= 0) return 1;
  const exp = Math.floor(Math.log10(roughStep));
  const frac = roughStep / 10 ** exp;
  const niceFrac = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return niceFrac * 10 ** exp;
}

export function computeAxisDomain(
  values: ReadonlyArray<number | null | undefined>,
  opts: { includeZero?: boolean; padding?: number; tickCount?: number } = {},
): [number, number] {
  const { includeZero = true, padding = 0.08, tickCount = 5 } = opts;
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (nums.length === 0) return [0, 1];
  let min = Math.min(...nums);
  let max = Math.max(...nums);
  if (includeZero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (min === max) {
    if (min === 0) return [0, 1];
    const pad = Math.abs(min) * 0.2;
    min = includeZero && min > 0 ? 0 : min - pad;
    max = includeZero && max < 0 ? 0 : max + pad;
  }
  const span = max - min;
  const step = niceStep((span * (1 + padding)) / Math.max(tickCount - 1, 1));
  const niceMin =
    min < 0
      ? Math.floor((min - span * padding * 0.5) / step) * step
      : min === 0
        ? 0
        : Math.floor(min / step) * step;
  const niceMax =
    max > 0
      ? Math.ceil((max + span * padding) / step) * step
      : max === 0
        ? 0
        : Math.ceil(max / step) * step;
  return [niceMin, niceMax];
}

export function alignDualAxisDomains(
  leftValues: ReadonlyArray<number | null | undefined>,
  rightValues: ReadonlyArray<number | null | undefined>,
  opts: {
    leftIncludeZero?: boolean;
    rightIncludeZero?: boolean;
    rightPadding?: number;
  } = {},
): { left: [number, number]; right: [number, number] } {
  const { leftIncludeZero = true, rightIncludeZero = true, rightPadding = 0.1 } = opts;
  let [lMin, lMax] = computeAxisDomain(leftValues, { includeZero: leftIncludeZero });
  let [rMin, rMax] = computeAxisDomain(rightValues, {
    includeZero: rightIncludeZero,
    padding: rightPadding,
  });

  if (lMin >= 0 && rMin >= 0) return { left: [lMin, lMax], right: [rMin, rMax] };
  if (lMax <= 0 && rMax <= 0) return { left: [lMin, lMax], right: [rMin, rMax] };

  const lPos = Math.max(lMax, 0);
  const lNeg = Math.max(-lMin, 0);
  const rPos = Math.max(rMax, 0);
  const rNeg = Math.max(-rMin, 0);

  if (lPos === 0 && rPos > 0) lMax = lNeg > 0 ? lNeg * (rPos / Math.max(rNeg, 1e-6)) : 1;
  if (rPos === 0 && lPos > 0) rMax = rNeg > 0 ? rNeg * (lPos / Math.max(lNeg, 1e-6)) : 1;

  const negRatioL = lMax > 0 ? Math.max(-lMin, 0) / lMax : 0;
  const negRatioR = rMax > 0 ? Math.max(-rMin, 0) / rMax : 0;
  const sharedRatio = Math.max(negRatioL, negRatioR);

  lMin = sharedRatio > 0 ? -Number((sharedRatio * lMax).toPrecision(4)) : 0;
  rMin = sharedRatio > 0 ? -Number((sharedRatio * rMax).toPrecision(4)) : 0;

  return { left: [lMin, lMax], right: [rMin, rMax] };
}

export function findEmptyTrailingRange(
  labels: ReadonlyArray<string>,
  activeFlags: ReadonlyArray<boolean>,
): { start: string; end: string } | null {
  let lastActive = -1;
  for (let i = 0; i < activeFlags.length; i++) {
    if (activeFlags[i]) lastActive = i;
  }
  if (lastActive === -1 || lastActive >= labels.length - 1) return null;
  const start = labels[lastActive + 1];
  const end = labels[labels.length - 1];
  return start && end ? { start, end } : null;
}
