import { describe, expect, test } from "bun:test";

import { addMonthsIso, buildPlan12MonthForecast } from "@/domain/plan/forecast";
import type { RecurrenceRule } from "@/lib/recurring-expense";

const mkRule = (over: Partial<RecurrenceRule>): RecurrenceRule => ({
  id: "r1",
  version: 1,
  userId: "u1",
  name: "房租",
  categoryId: "c1",
  amountCents: 500000,
  currency: "CNY",
  account: "招行",
  frequency: "monthly",
  interval: 1,
  dayOfMonth: 10,
  monthOfYear: null,
  weekday: null,
  startDate: "2026-01-01",
  endDate: null,
  status: "active",
  endedAt: null,
  note: null,
  ...over,
});

describe("plan 12-month forecast domain", () => {
  test("addMonthsIso shifts months across year boundaries", () => {
    expect(addMonthsIso("2026-11-01", 2)).toBe("2027-01-01");
    expect(addMonthsIso("2026-01-01", -1)).toBe("2025-12-01");
  });

  test("buildPlan12MonthForecast stacks top 5 categories + 其他 and tracks non-CNY separately", () => {
    const categories = [
      { id: "c1", name: "居住", colorToken: "chart-1" },
      { id: "c2", name: "订阅", colorToken: "chart-2" },
      { id: "c3", name: "保险", colorToken: "chart-3" },
      { id: "c4", name: "教育", colorToken: "chart-4" },
      { id: "c5", name: "交通", colorToken: "chart-5" },
      { id: "c6", name: "其他费", colorToken: "chart-6" },
    ];
    const rules: RecurrenceRule[] = [
      mkRule({ id: "r1", categoryId: "c1", amountCents: 500000 }),
      mkRule({ id: "r2", categoryId: "c2", amountCents: 20000 }),
      mkRule({
        id: "r3",
        categoryId: "c3",
        amountCents: 300000,
        frequency: "yearly",
        monthOfYear: 3,
        dayOfMonth: 15,
      }),
      mkRule({ id: "r4", categoryId: "c4", amountCents: 100000 }),
      mkRule({ id: "r5", categoryId: "c5", amountCents: 50000 }),
      mkRule({ id: "r6", categoryId: "c6", amountCents: 10000 }),
      mkRule({ id: "r7", categoryId: null, amountCents: 5000 }),
      mkRule({ id: "r8", categoryId: "c2", amountCents: 1500, currency: "USD" }),
      mkRule({ id: "r9", categoryId: "c1", status: "paused", amountCents: 999900 }),
    ];

    const res = buildPlan12MonthForecast(rules, categories, "2026-01-01", 3);
    expect(res.hasNonCny).toBe(true);
    expect(res.categories.map((c) => c.label)).toEqual([
      "居住",
      "保险",
      "教育",
      "交通",
      "订阅",
      "其他",
    ]);
    // Jan: 5000 + 200 + 1000 + 500 + 100 + 50 = 6850
    expect(res.points[0]).toMatchObject({ month: "2026-01", total: 6850, cumulative: 6850 });
    // Mar includes yearly 3000 -> 9850
    expect(res.points[2]).toMatchObject({ month: "2026-03", total: 9850 });
    expect(res.total12mCny).toBe(6850 * 2 + 9850);
  });
});
