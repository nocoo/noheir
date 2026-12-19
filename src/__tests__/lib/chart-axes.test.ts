import { describe, expect, test } from "bun:test";

import {
  alignDualAxisDomains,
  computeAxisDomain,
  findEmptyTrailingRange,
  niceStep,
} from "@/lib/chart-axes";

describe("chart-axes", () => {
  test("niceStep rounds to 1, 2, 5, 10 steps", () => {
    expect([
      niceStep(0),
      niceStep(-5),
      niceStep(0.9),
      niceStep(1.4),
      niceStep(3.7),
      niceStep(8.2),
    ]).toEqual([1, 1, 1, 2, 5, 10]);
  });

  test("computeAxisDomain handles empty, positive, negative and flat series", () => {
    expect(computeAxisDomain([null, undefined, Number.NaN])).toEqual([0, 1]);
    const pos = computeAxisDomain([1000, 32000, 28000]);
    expect(pos[0]).toBe(0);
    expect(pos[1]).toBeGreaterThanOrEqual(32000);

    const flatZero = computeAxisDomain([0, 0]);
    expect(flatZero[0]).toBe(0);
    expect(flatZero[1]).toBeGreaterThan(0);

    const flatNeg = computeAxisDomain([-50, -50]);
    expect(flatNeg[0]).toBeLessThan(-50);
    expect(flatNeg[1]).toBe(0);

    const noZero = computeAxisDomain([100, 120], { includeZero: false });
    expect(noZero[0]).toBeGreaterThan(0);
    expect(noZero[1]).toBeGreaterThanOrEqual(120);
  });

  test("alignDualAxisDomains aligns zero baselines across left and right axes", () => {
    const posOnly = alignDualAxisDomains([100, 500], [20, 80]);
    expect([posOnly.left[0], posOnly.right[0]]).toEqual([0, 0]);

    const negOnly = alignDualAxisDomains([-100, -20], [-40, -10]);
    expect([negOnly.left[1], negOnly.right[1]]).toEqual([0, 0]);

    const mixed = alignDualAxisDomains([0, 30000, 10000], [-20, 60, 75]);
    const zeroFracL = -mixed.left[0] / (mixed.left[1] - mixed.left[0]);
    const zeroFracR = -mixed.right[0] / (mixed.right[1] - mixed.right[0]);
    expect(zeroFracL).toBeCloseTo(zeroFracR, 3);
    expect(mixed.left[0]).toBeLessThan(0);
    expect(mixed.right[0]).toBeLessThanOrEqual(-20);

    const leftNegOnlyRightPos = alignDualAxisDomains([-500, -100], [10, 80]);
    const fracL2 =
      -leftNegOnlyRightPos.left[0] / (leftNegOnlyRightPos.left[1] - leftNegOnlyRightPos.left[0]);
    const fracR2 =
      -leftNegOnlyRightPos.right[0] / (leftNegOnlyRightPos.right[1] - leftNegOnlyRightPos.right[0]);
    expect(fracL2).toBeCloseTo(fracR2, 3);

    const leftPosRightNegOnly = alignDualAxisDomains([100, 500], [-60, -10]);
    const fracL3 =
      -leftPosRightNegOnly.left[0] / (leftPosRightNegOnly.left[1] - leftPosRightNegOnly.left[0]);
    const fracR3 =
      -leftPosRightNegOnly.right[0] / (leftPosRightNegOnly.right[1] - leftPosRightNegOnly.right[0]);
    expect(fracL3).toBeCloseTo(fracR3, 3);
  });

  test("findEmptyTrailingRange detects trailing empty months", () => {
    expect(findEmptyTrailingRange(["1月", "2月", "3月"], [true, true, true])).toBeNull();
    expect(findEmptyTrailingRange(["1月", "2月"], [false, false])).toBeNull();
    expect(
      findEmptyTrailingRange(["1月", "2月", "3月", "4月"], [true, true, false, false]),
    ).toEqual({ start: "3月", end: "4月" });
  });
});
