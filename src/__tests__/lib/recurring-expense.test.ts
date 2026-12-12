import { describe, expect, test } from "vitest";
import {
  deriveDisplayStatus,
  describeFrequency,
  formatAmountCompact,
  formatAmountYuan,
} from "@/lib/recurring-expense/format";
import {
  toCategory,
  toRecurrenceRule,
  toRecurrenceRuleView,
} from "@/lib/recurring-expense/mappers";
import {
  computeOccurrences,
  daysInMonth,
  formatIso,
  fromDayNumber,
  parseIso,
  toDayNumber,
} from "@/lib/recurring-expense/occurrences";
import {
  addDaysIso,
  sumMonth,
  sumNextDays,
  sumWindow,
} from "@/lib/recurring-expense/occurrences-aggregate";
import {
  categoryInputSchema,
  type RecurrenceRule,
  recurringExpenseInputSchema,
  recurringExpenseUpdateSchema,
} from "@/lib/recurring-expense/rule-types";

const makeRule = (over: Partial<RecurrenceRule> = {}): RecurrenceRule => ({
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

describe("recurring-expense occurrences & aggregates", () => {
  test("date helpers roundtrip and leap year daysInMonth", () => {
    expect(parseIso("2026-03-15")).toEqual({ year: 2026, month: 3, day: 15 });
    expect(formatIso(fromDayNumber(toDayNumber({ year: 2024, month: 2, day: 29 })))).toBe(
      "2024-02-29",
    );
    expect([daysInMonth(2024, 2), daysInMonth(2025, 2), daysInMonth(2026, 4)]).toEqual([
      29, 28, 30,
    ]);
    expect(addDaysIso("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysIso("2026-03-01", -1)).toBe("2026-02-28");
    expect(() => parseIso("bad")).toThrow();
    expect(() =>
      computeOccurrences(makeRule({ interval: 0 }), "2026-01-01", "2026-02-01"),
    ).toThrow();
  });

  test("daily, weekly, monthly (incl. 31st clamping), yearly (incl. leap day) & bounds", () => {
    expect(
      computeOccurrences(
        makeRule({ frequency: "daily", interval: 2, startDate: "2026-01-01" }),
        "2026-01-01",
        "2026-01-05",
      ),
    ).toEqual(["2026-01-01", "2026-01-03", "2026-01-05"]);
    expect(
      computeOccurrences(
        makeRule({ frequency: "weekly", interval: 2, weekday: 1, startDate: "2026-01-05" }),
        "2026-01-01",
        "2026-01-25",
      ),
    ).toEqual(["2026-01-05", "2026-01-19"]);
    expect(() =>
      computeOccurrences(
        makeRule({ frequency: "weekly", weekday: null }),
        "2026-01-01",
        "2026-01-12",
      ),
    ).toThrow();
    expect(
      computeOccurrences(
        makeRule({ frequency: "monthly", interval: 1, dayOfMonth: 31, startDate: "2026-01-31" }),
        "2026-01-01",
        "2026-04-30",
      ),
    ).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(() =>
      computeOccurrences(
        makeRule({ frequency: "monthly", dayOfMonth: null }),
        "2026-01-01",
        "2026-04-30",
      ),
    ).toThrow();
    expect(
      computeOccurrences(
        makeRule({
          frequency: "yearly",
          interval: 1,
          monthOfYear: 2,
          dayOfMonth: 29,
          startDate: "2024-02-29",
        }),
        "2024-01-01",
        "2026-12-31",
      ),
    ).toEqual(["2024-02-29", "2025-02-28", "2026-02-28"]);
    expect(() =>
      computeOccurrences(
        makeRule({
          frequency: "yearly",
          monthOfYear: null,
          dayOfMonth: null,
          startDate: "2024-01-01",
        }),
        "2024-01-01",
        "2025-12-31",
      ),
    ).toThrow();
    expect(computeOccurrences(makeRule({ status: "paused" }), "2026-01-01", "2026-03-31")).toEqual(
      [],
    );
    expect(
      computeOccurrences(
        makeRule({ status: "ended", endedAt: "2026-02-01" }),
        "2026-01-01",
        "2026-03-31",
      ),
    ).toEqual(["2026-01-15"]);
    expect(
      computeOccurrences(makeRule({ endDate: "2026-02-10" }), "2026-01-01", "2026-03-31"),
    ).toEqual(["2026-01-15"]);
    expect(computeOccurrences(makeRule(), "2026-03-01", "2026-01-01")).toEqual([]);
  });

  test("sumWindow, sumMonth & sumNextDays aggregate active occurrences", () => {
    const rules = [
      makeRule({ amountCents: 1000, dayOfMonth: 10 }),
      makeRule({ id: "r2", amountCents: 500, dayOfMonth: 20, status: "paused" }),
    ];
    expect(sumWindow(rules, { fromDate: "2026-01-01", toDate: "2026-03-31" })).toBe(3000);
    expect(sumMonth(rules, "2026-02-01")).toBe(1000);
    expect(sumNextDays(rules, "2026-01-01", 30)).toBe(1000);
    expect(sumNextDays(rules, "2026-01-01", 0)).toBe(0);
    expect(sumNextDays(rules, "2026-12-20", 30)).toBe(1000);
  });
});

describe("recurring-expense format, mappers & zod schemas", () => {
  test("describeFrequency, formatAmountYuan/Compact & deriveDisplayStatus", () => {
    const f = (
      over: Partial<
        Pick<RecurrenceRule, "frequency" | "interval" | "dayOfMonth" | "monthOfYear" | "weekday">
      >,
    ) => ({
      frequency: "daily" as const,
      interval: 1,
      dayOfMonth: null,
      monthOfYear: null,
      weekday: null,
      ...over,
    });
    expect(describeFrequency(f({ frequency: "daily", interval: 1 }))).toContain("每天");
    expect(describeFrequency(f({ frequency: "daily", interval: 3 }))).toContain("3");
    expect(describeFrequency(f({ frequency: "weekly", interval: 1, weekday: 0 }))).toContain(
      "周日",
    );
    expect(describeFrequency(f({ frequency: "weekly", interval: 1, weekday: null }))).toBeTruthy();
    expect(describeFrequency(f({ frequency: "weekly", interval: 2, weekday: 3 }))).toContain("2");
    expect(describeFrequency(f({ frequency: "monthly", interval: 1, dayOfMonth: 15 }))).toContain(
      "15",
    );
    expect(
      describeFrequency(f({ frequency: "monthly", interval: 1, dayOfMonth: null })),
    ).toBeTruthy();
    expect(describeFrequency(f({ frequency: "monthly", interval: 3, dayOfMonth: 1 }))).toContain(
      "3",
    );
    expect(
      describeFrequency(f({ frequency: "yearly", interval: 1, monthOfYear: 6, dayOfMonth: 1 })),
    ).toContain("6");
    expect(
      describeFrequency(
        f({ frequency: "yearly", interval: 1, monthOfYear: null, dayOfMonth: null }),
      ),
    ).toBeTruthy();
    expect(
      describeFrequency(f({ frequency: "yearly", interval: 2, monthOfYear: 6, dayOfMonth: 1 })),
    ).toContain("2");

    expect([formatAmountYuan(123456), formatAmountYuan(0), formatAmountYuan(-500)]).toEqual([
      "¥1,234.56",
      "¥0",
      "¥-5",
    ]);
    expect(
      [
        formatAmountCompact(0),
        formatAmountCompact(50000),
        formatAmountCompact(123400),
        formatAmountCompact(1500000),
        formatAmountCompact(-5000000),
      ].every(Boolean),
    ).toBe(true);
    expect(deriveDisplayStatus(makeRule({ status: "paused" }), "2026-05-01")).toBe("paused");
    expect(deriveDisplayStatus(makeRule({ status: "ended" }), "2026-05-01")).toBe("ended");
    expect(deriveDisplayStatus(makeRule({ endDate: "2026-04-01" }), "2026-05-01")).toBe("expired");
    expect(deriveDisplayStatus(makeRule({ endDate: "2026-06-01" }), "2026-05-01")).toBe("active");
    expect(deriveDisplayStatus(makeRule({ endDate: null }), "2026-05-01")).toBe("active");
    expect(() =>
      toRecurrenceRule({ ...makeRule(), frequency: "bad", createdAt: 1, updatedAt: 1 } as never),
    ).toThrow();
    expect(() =>
      toRecurrenceRule({ ...makeRule(), status: "bad", createdAt: 1, updatedAt: 1 } as never),
    ).toThrow();
  });

  test("mappers & schemas validate closed color tokens and frequency fields", () => {
    const row = {
      id: "r1",
      userId: "u1",
      version: 2,
      name: "Net",
      categoryId: null,
      amountCents: 9900,
      currency: "CNY",
      account: "Card",
      frequency: "monthly",
      interval: 1,
      dayOfMonth: 5,
      monthOfYear: null,
      weekday: null,
      startDate: "2026-01-01",
      endDate: null,
      status: "active",
      endedAt: null,
      note: null,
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
        createdAt: 1,
        updatedAt: 1,
      }),
    ).toMatchObject({
      id: "c1",
      version: 3,
      colorToken: "chart-1",
    });

    expect(categoryInputSchema.safeParse({ name: "Sub", colorToken: "chart-24" }).success).toBe(
      true,
    );
    expect(categoryInputSchema.safeParse({ name: "Sub", colorToken: "#fff" }).success).toBe(false);

    const base = {
      name: "Rent",
      amount: 10,
      currency: "CNY",
      startDate: "2026-01-01",
      interval: 1,
    };
    expect(recurringExpenseInputSchema.safeParse({ ...base, frequency: "daily" }).success).toBe(
      true,
    );
    expect(
      recurringExpenseInputSchema.safeParse({ ...base, frequency: "weekly", weekday: 2 }).success,
    ).toBe(true);
    expect(
      recurringExpenseInputSchema.safeParse({ ...base, frequency: "monthly", dayOfMonth: 15 })
        .success,
    ).toBe(true);
    expect(
      recurringExpenseInputSchema.safeParse({
        ...base,
        frequency: "yearly",
        monthOfYear: 3,
        dayOfMonth: 1,
      }).success,
    ).toBe(true);
    for (const bad of [
      { ...base, frequency: "weekly" },
      { ...base, frequency: "monthly" },
      { ...base, frequency: "yearly", monthOfYear: 3 },
      { ...base, frequency: "daily", endDate: "2025-12-31" },
      { ...base, frequency: "daily", amount: 0 },
    ]) {
      expect(recurringExpenseInputSchema.safeParse(bad).success).toBe(false);
    }
    expect(recurringExpenseUpdateSchema.safeParse({ name: "New" }).success).toBe(true);
  });
});
