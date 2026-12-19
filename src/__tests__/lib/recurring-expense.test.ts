import { describe, expect, test } from "bun:test";

import {
  addDaysIso,
  categoryInputSchema,
  computeOccurrences,
  daysInMonth,
  deriveDisplayStatus,
  describeFrequency,
  formatAmountCompact,
  formatAmountYuan,
  formatIso,
  fromDayNumber,
  parseIso,
  type RecurrenceRule,
  type RecurringExpenseDisplayStatus,
  recurringExpenseInputSchema,
  recurringExpenseUpdateSchema,
  sumMonth,
  sumNextDays,
  sumWindow,
  toCategory,
  toDayNumber,
  toRecurrenceRule,
  toRecurrenceRuleView,
} from "@/lib/recurring-expense";

const mk = (over: Partial<RecurrenceRule> = {}): RecurrenceRule => ({
  id: "r1",
  userId: "u1",
  version: 1,
  name: "Rent",
  categoryId: null,
  amountCents: 10000,
  currency: "CNY",
  account: null,
  frequency: "monthly",
  interval: 1,
  dayOfMonth: 15,
  monthOfYear: null,
  weekday: null,
  startDate: "2026-01-01",
  endDate: null,
  status: "active",
  endedAt: null,
  note: null,
  ...over,
});
const occ = (over: Partial<RecurrenceRule>, a = "2026-01-01", b = "2026-03-31") =>
  computeOccurrences(mk(over), a, b);

describe("recurring-expense", () => {
  test("dates, occurrences & aggregates", () => {
    expect([
      parseIso("2026-03-15"),
      formatIso(fromDayNumber(toDayNumber({ year: 2024, month: 2, day: 29 }))),
      daysInMonth(2024, 2),
      daysInMonth(2025, 2),
      daysInMonth(2026, 4),
    ]).toEqual([{ year: 2026, month: 3, day: 15 }, "2024-02-29", 29, 28, 30]);
    for (const [d, n, out] of [
      ["2026-01-31", 1, "2026-02-01"],
      ["2026-12-31", 1, "2027-01-01"],
      ["2026-03-01", -1, "2026-02-28"],
    ] as const)
      expect(addDaysIso(d, n)).toBe(out);
    expect(() => parseIso("bad")).toThrow();

    for (const [over, a, b, exp] of [
      [
        { frequency: "daily", interval: 2 },
        "2026-01-01",
        "2026-01-05",
        ["2026-01-01", "2026-01-03", "2026-01-05"],
      ],
      [
        { frequency: "weekly", interval: 2, weekday: 1, startDate: "2026-01-05" },
        "2026-01-01",
        "2026-01-25",
        ["2026-01-05", "2026-01-19"],
      ],
      [
        { frequency: "monthly", dayOfMonth: 31, startDate: "2026-01-31" },
        "2026-01-01",
        "2026-04-30",
        ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"],
      ],
      [
        { frequency: "yearly", monthOfYear: 2, dayOfMonth: 29, startDate: "2024-02-29" },
        "2024-01-01",
        "2026-12-31",
        ["2024-02-29", "2025-02-28", "2026-02-28"],
      ],
      [{ status: "paused" }, "2026-01-01", "2026-03-31", []],
      [{ status: "ended", endedAt: "2026-02-01" }, "2026-01-01", "2026-03-31", ["2026-01-15"]],
      [{ endDate: "2026-02-10" }, "2026-01-01", "2026-03-31", ["2026-01-15"]],
      [{}, "2026-03-01", "2026-01-01", []],
    ] as [Partial<RecurrenceRule>, string, string, string[]][])
      expect(occ(over, a, b)).toEqual(exp);

    for (const bad of [
      { interval: 0 },
      { frequency: "weekly", weekday: null },
      { frequency: "monthly", dayOfMonth: null },
      { frequency: "yearly", monthOfYear: null, dayOfMonth: null },
    ] as Partial<RecurrenceRule>[])
      expect(() => occ(bad)).toThrow();

    const rules = [
      mk({ amountCents: 1000, dayOfMonth: 10 }),
      mk({ id: "r2", amountCents: 500, dayOfMonth: 20, status: "paused" }),
    ];
    expect([
      sumWindow(rules, { fromDate: "2026-01-01", toDate: "2026-03-31" }),
      sumMonth(rules, "2026-02-01"),
      sumNextDays(rules, "2026-01-01", 30),
      sumNextDays(rules, "2026-01-01", 0),
      sumNextDays(rules, "2026-12-20", 30),
    ]).toEqual([3000, 1000, 1000, 0, 1000]);
  });

  test("formatters, status, mappers & zod schemas", () => {
    const f = (o: Partial<RecurrenceRule>) => describeFrequency(mk({ dayOfMonth: null, ...o }));
    for (const [o, sub] of [
      [{ frequency: "daily", interval: 1 }, "每天"],
      [{ frequency: "daily", interval: 3 }, "3"],
      [{ frequency: "weekly", weekday: 0 }, "周日"],
      [{ frequency: "weekly", weekday: null }, "每周"],
      [{ frequency: "weekly", interval: 2, weekday: 3 }, "2"],
      [{ frequency: "monthly", dayOfMonth: 15 }, "15"],
      [{ frequency: "monthly", dayOfMonth: null }, "每个月"],
      [{ frequency: "monthly", interval: 3, dayOfMonth: 1 }, "3"],
      [{ frequency: "yearly", monthOfYear: 6, dayOfMonth: 1 }, "6"],
      [{ frequency: "yearly", monthOfYear: null, dayOfMonth: null }, "每年"],
      [{ frequency: "yearly", interval: 2, monthOfYear: 6, dayOfMonth: 1 }, "2"],
    ] as [Partial<RecurrenceRule>, string][])
      expect(f(o)).toContain(sub);

    expect([123456, 0, -500].map(formatAmountYuan)).toEqual(["¥1,234.56", "¥0", "¥-5"]);
    expect([0, 50000, 123400, 1500000, -5000000].map(formatAmountCompact).every(Boolean)).toBe(
      true,
    );
    for (const [o, exp] of [
      [{ status: "paused" }, "paused"],
      [{ status: "ended" }, "ended"],
      [{ endDate: "2026-04-01" }, "expired"],
      [{ endDate: "2026-06-01" }, "active"],
      [{ endDate: null }, "active"],
    ] as [Partial<RecurrenceRule>, RecurringExpenseDisplayStatus][])
      expect(deriveDisplayStatus(mk(o), "2026-05-01")).toBe(exp);

    for (const bad of [{ frequency: "bad" }, { status: "bad" }])
      expect(() => toRecurrenceRule({ ...mk(), ...bad } as never)).toThrow();
    const row = {
      ...mk({ version: 2, name: "Net", amountCents: 9900, account: "Card", dayOfMonth: 5 }),
      createdAt: 1,
      updatedAt: 1,
    };
    expect(toRecurrenceRule(row)).toMatchObject({ id: "r1", version: 2, frequency: "monthly" });
    expect(toRecurrenceRuleView(row)).toMatchObject({ id: "r1", account: "Card" });
    expect(
      toCategory({
        id: "c1",
        userId: "u1",
        version: 3,
        name: "Home",
        colorToken: "chart-1",
        sortOrder: 1,
      }),
    ).toMatchObject({
      id: "c1",
      version: 3,
    });

    expect([
      categoryInputSchema.safeParse({ name: "Sub", colorToken: "chart-24" }).success,
      categoryInputSchema.safeParse({ name: "Sub", colorToken: "#fff" }).success,
      recurringExpenseUpdateSchema.safeParse({ name: "New" }).success,
    ]).toEqual([true, false, true]);
    const base = {
      name: "Rent",
      amount: 10,
      currency: "CNY",
      startDate: "2026-01-01",
      interval: 1,
    };
    for (const ok of [
      { ...base, frequency: "daily" },
      { ...base, frequency: "weekly", weekday: 2 },
      { ...base, frequency: "monthly", dayOfMonth: 15 },
      { ...base, frequency: "yearly", monthOfYear: 3, dayOfMonth: 1 },
    ])
      expect(recurringExpenseInputSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...base, frequency: "weekly" },
      { ...base, frequency: "monthly" },
      { ...base, frequency: "yearly", monthOfYear: 3 },
      { ...base, frequency: "daily", endDate: "2025-12-31" },
      { ...base, frequency: "daily", amount: 0 },
    ])
      expect(recurringExpenseInputSchema.safeParse(bad).success).toBe(false);
  });
});
