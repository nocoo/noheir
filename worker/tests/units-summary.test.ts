import { describe, expect, test } from "vitest";
import { buildUnitsSummary, type UnitSummaryInput } from "../lib/units-summary";

const unit = (over: Partial<UnitSummaryInput> = {}): UnitSummaryInput => ({
  amountCents: 100000,
  currency: "CNY",
  status: "已成立",
  strategy: "短期理财",
  tactics: "理财产品",
  availableDate: null,
  daysUntilAvailable: null,
  ...over,
});

describe("buildUnitsSummary", () => {
  test("empty input returns zeroed summary", () => {
    expect(buildUnitsSummary([])).toMatchObject({
      total_count: 0,
      total_amount_cents: 0,
      by_strategy: {},
      by_status: {},
      by_tactics: {},
      availability: {
        available_now: { count: 0, amount_cents: 0 },
        available_30d: { count: 0, amount_cents: 0 },
        locked: { count: 0, amount_cents: 0 },
        unknown: { count: 0, amount_cents: 0 },
      },
    });
  });

  test("groups by strategy, status, tactics, availability buckets & skips nulls", () => {
    const s = buildUnitsSummary([
      unit({ amountCents: 100, availableDate: "2026-04-01", daysUntilAvailable: 0 }),
      unit({
        amountCents: 200,
        strategy: "长期理财",
        status: "计划中",
        tactics: "债券基金",
        availableDate: "2026-04-20",
        daysUntilAvailable: 15,
      }),
      unit({ amountCents: 300, availableDate: "2026-07-01", daysUntilAvailable: 90 }),
      unit({ amountCents: 400, strategy: null, status: null, tactics: null }),
    ]);
    expect(s.total_count).toBe(4);
    expect(s.total_amount_cents).toBe(1000);
    expect(s.by_strategy).toEqual({
      短期理财: { count: 2, amount_cents: 400 },
      长期理财: { count: 1, amount_cents: 200 },
    });
    expect(s.by_status).toEqual({
      已成立: { count: 2, amount_cents: 400 },
      计划中: { count: 1, amount_cents: 200 },
    });
    expect(s.by_tactics).toEqual({
      理财产品: { count: 2, amount_cents: 400 },
      债券基金: { count: 1, amount_cents: 200 },
    });
    expect(s.availability).toEqual({
      available_now: { count: 1, amount_cents: 100 },
      available_30d: { count: 1, amount_cents: 200 },
      locked: { count: 1, amount_cents: 300 },
      unknown: { count: 1, amount_cents: 400 },
    });
  });

  test("filters strictly by requested currency without mixing holdings", () => {
    const units = [
      unit({ currency: "CNY", amountCents: 100 }),
      unit({ currency: "USD", amountCents: 200 }),
    ];
    expect(buildUnitsSummary(units).total_amount_cents).toBe(100);
    expect(buildUnitsSummary(units, "USD").total_amount_cents).toBe(200);
  });
});
