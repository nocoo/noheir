import { describe, expect, test } from "bun:test";

import {
  buildUnitGroupStats,
  DEFAULT_UNIT_FILTERS,
  enrichUnitsWithDecisions,
  filterUnits,
  parseUnitFilters,
  serializeUnitFilters,
} from "@/domain/assets/unit-filters";
import type { DomainProduct, SerializedUnit } from "@/domain/types";

const mkProduct = (over: Partial<DomainProduct> = {}): DomainProduct => ({
  id: "p1",
  version: 1,
  name: "招行季季宝",
  code: "P1",
  channel: "招商银行",
  category: "定期理财",
  currency: "CNY",
  lockPeriodDays: 90,
  openDays: null,
  cycleDays: null,
  annualReturnRate: 0.035,
  isArchived: false,
  ...over,
});

const mkUnit = (over: Partial<SerializedUnit> = {}): SerializedUnit => ({
  id: "u1",
  version: 1,
  unitCode: "A01",
  amount: 50000,
  currency: "CNY",
  status: "已成立",
  strategy: "短期理财",
  tactics: "稳健理财",
  productId: "p1",
  productName: "招行季季宝",
  productChannel: "招商银行",
  productCategory: "定期理财",
  latestInvestDate: "2026-01-01",
  startDate: "2026-01-01",
  endDate: null,
  note: null,
  availableDate: "2026-05-15",
  availableDateOverride: null,
  daysUntilAvailable: 12,
  daysUntilLocked: null,
  isAvailable: false,
  ...over,
});

describe("unit-filters domain", () => {
  test("parseUnitFilters and serializeUnitFilters round-trip valid values and ignore invalid ones", () => {
    const parsed = parseUnitFilters(
      new URLSearchParams(
        "view=table&preset=attention&groupBy=tactics&q=A01&status=已成立&strategy=短期理财&tactics=稳健理财&channel=招行&product=季季宝&availability=soon&availabilityMonth=2026-05",
      ),
    );
    expect(parsed).toEqual({
      view: "table",
      preset: "attention",
      groupBy: "tactics",
      q: "A01",
      status: "已成立",
      strategy: "短期理财",
      tactics: "稳健理财",
      channel: "招行",
      product: "季季宝",
      availability: "soon",
      availabilityMonth: "2026-05",
    });
    const out = serializeUnitFilters(parsed);
    expect(parseUnitFilters(out)).toEqual(parsed);

    const invalid = parseUnitFilters(
      new URLSearchParams("view=bad&preset=nope&availability=xyz&availabilityMonth=bad"),
    );
    expect(invalid).toEqual(DEFAULT_UNIT_FILTERS);
    expect(serializeUnitFilters(DEFAULT_UNIT_FILTERS).toString()).toBe("");
  });

  test("enrichUnitsWithDecisions & filterUnits handle presets, month deep-links, and search", () => {
    const products = [
      mkProduct({ id: "p1", name: "招行季季宝", category: "定期理财", annualReturnRate: 0.035 }),
      mkProduct({ id: "p2", name: "朝朝宝", category: "现金+", annualReturnRate: 0.018 }),
    ];
    const units = [
      mkUnit({ id: "u1", unitCode: "A01", daysUntilAvailable: 5, availableDate: "2026-05-10" }),
      mkUnit({
        id: "u2",
        unitCode: "A02",
        productId: null,
        productName: null,
        productChannel: null,
        productCategory: null,
        daysUntilAvailable: null,
        availableDate: null,
      }),
      mkUnit({
        id: "u3",
        unitCode: "B01",
        productId: "p2",
        productName: "朝朝宝",
        productCategory: "现金+",
        isAvailable: true,
        daysUntilAvailable: 0,
        availableDate: "2026-01-01",
      }),
      mkUnit({
        id: "u4",
        unitCode: "C01",
        strategy: "远期理财",
        daysUntilAvailable: 120,
        availableDate: "2026-09-01",
        currency: "USD",
        amount: 2000,
      }),
      mkUnit({ id: "u5", unitCode: "P01", status: "计划中", productId: null, productName: null }),
    ];

    const enriched = enrichUnitsWithDecisions(units, products);
    expect(enriched.find((u) => u.id === "u1")?.decision).toMatchObject({
      urgency: "high",
      reason: "即将解锁",
    });
    expect(enriched.find((u) => u.id === "u2")?.decision).toMatchObject({
      urgency: "high",
      reason: "待投放",
    });
    expect(enriched.find((u) => u.id === "u4")?.decision).toBeNull();
    expect(enriched.find((u) => u.id === "u1")?.annualReturnRate).toBe(0.035);

    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, preset: "attention" }).map((u) => u.id),
    ).toEqual(["u1", "u2", "u3", "u5"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, preset: "soon" }).map((u) => u.id),
    ).toEqual(["u1"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, preset: "idle" }).map((u) => u.id),
    ).toEqual(["u2", "u3"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, availabilityMonth: "2026-09" }).map(
        (u) => u.id,
      ),
    ).toEqual(["u4"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, q: "朝朝宝" }).map((u) => u.id),
    ).toEqual(["u3"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, availability: "locked" }).map((u) => u.id),
    ).toEqual(["u4"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, availability: "available" }).map(
        (u) => u.id,
      ),
    ).toEqual(["u3"]);
    expect(
      filterUnits(enriched, { ...DEFAULT_UNIT_FILTERS, strategy: "远期理财" }).map((u) => u.id),
    ).toEqual(["u4"]);

    const stats = buildUnitGroupStats(enriched);
    expect(stats.count).toBe(5);
    expect(stats.cnyTotal).toBe(200000);
    expect(stats.plannedPct).toBe(20);
    expect(buildUnitGroupStats([]).count).toBe(0);
  });
});
