import type { DomainProduct, SerializedUnit, UnitDisplayInfo } from "../types";
import { classifyDecisions, type DecisionItem } from "./capital-decisions";

export type UnitViewMode = "grid" | "table";
export type UnitPreset = "all" | "attention" | "soon" | "idle";
export type UnitGroupBy = "strategy" | "status" | "tactics";
export type UnitAvailabilityFilter = "all" | "available" | "soon" | "locked";

export interface UnitFilterState {
  view: UnitViewMode;
  preset: UnitPreset;
  groupBy: UnitGroupBy;
  q: string;
  status: string;
  strategy: string;
  tactics: string;
  channel: string;
  product: string;
  availability: UnitAvailabilityFilter;
  availabilityMonth: string;
}

export const DEFAULT_UNIT_FILTERS: UnitFilterState = {
  view: "grid",
  preset: "all",
  groupBy: "strategy",
  q: "",
  status: "all",
  strategy: "all",
  tactics: "all",
  channel: "all",
  product: "all",
  availability: "all",
  availabilityMonth: "",
};

const VALID_VIEWS = new Set<UnitViewMode>(["grid", "table"]);
const VALID_PRESETS = new Set<UnitPreset>(["all", "attention", "soon", "idle"]);
const VALID_GROUP_BY = new Set<UnitGroupBy>(["strategy", "status", "tactics"]);
const VALID_AVAIL = new Set<UnitAvailabilityFilter>(["all", "available", "soon", "locked"]);

export function parseUnitFilters(params: URLSearchParams): UnitFilterState {
  const view = params.get("view") as UnitViewMode | null;
  const preset = params.get("preset") as UnitPreset | null;
  const groupBy = params.get("groupBy") as UnitGroupBy | null;
  const availability = params.get("availability") as UnitAvailabilityFilter | null;
  const month = params.get("availabilityMonth") ?? params.get("month") ?? "";

  return {
    view: view && VALID_VIEWS.has(view) ? view : DEFAULT_UNIT_FILTERS.view,
    preset: preset && VALID_PRESETS.has(preset) ? preset : DEFAULT_UNIT_FILTERS.preset,
    groupBy: groupBy && VALID_GROUP_BY.has(groupBy) ? groupBy : DEFAULT_UNIT_FILTERS.groupBy,
    q: params.get("q") ?? "",
    status: params.get("status") || "all",
    strategy: params.get("strategy") || "all",
    tactics: params.get("tactics") || "all",
    channel: params.get("channel") || "all",
    product: params.get("product") || "all",
    availability: availability && VALID_AVAIL.has(availability) ? availability : "all",
    availabilityMonth: /^\d{4}-\d{2}$/.test(month) ? month : "",
  };
}

export function serializeUnitFilters(state: UnitFilterState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.view !== DEFAULT_UNIT_FILTERS.view) params.set("view", state.view);
  if (state.preset !== DEFAULT_UNIT_FILTERS.preset) params.set("preset", state.preset);
  if (state.groupBy !== DEFAULT_UNIT_FILTERS.groupBy) params.set("groupBy", state.groupBy);
  if (state.q.trim()) params.set("q", state.q.trim());
  if (state.status !== "all") params.set("status", state.status);
  if (state.strategy !== "all") params.set("strategy", state.strategy);
  if (state.tactics !== "all") params.set("tactics", state.tactics);
  if (state.channel !== "all") params.set("channel", state.channel);
  if (state.product !== "all") params.set("product", state.product);
  if (state.availability !== "all") params.set("availability", state.availability);
  if (state.availabilityMonth) params.set("availabilityMonth", state.availabilityMonth);
  return params;
}

export interface EnrichedUnitRow extends SerializedUnit {
  decision: {
    urgency: DecisionItem["urgency"];
    reason: string;
    details: string;
  } | null;
  annualReturnRate: number | null;
}

export function enrichUnitsWithDecisions(
  units: ReadonlyArray<SerializedUnit>,
  products: ReadonlyArray<DomainProduct>,
): EnrichedUnitRow[] {
  const productById = new Map(products.map((p) => [p.id, p]));
  const displayUnits: UnitDisplayInfo[] = units.map((u) => ({
    id: u.id,
    version: u.version,
    unitCode: u.unitCode,
    amount: u.amount,
    currency: u.currency as UnitDisplayInfo["currency"],
    status: u.status as UnitDisplayInfo["status"],
    strategy: u.strategy as UnitDisplayInfo["strategy"],
    tactics: u.tactics as UnitDisplayInfo["tactics"],
    productId: u.productId,
    startDate: u.startDate,
    endDate: u.endDate,
    note: u.note,
    product: u.productId ? (productById.get(u.productId) ?? null) : null,
    latestInvestDate: u.latestInvestDate ?? null,
    availableDate: u.availableDate ?? null,
    availableDateOverride: u.availableDateOverride ?? null,
    daysUntilAvailable: u.daysUntilAvailable ?? null,
    daysUntilLocked: u.daysUntilLocked ?? null,
    isAvailable: u.isAvailable ?? false,
  }));

  const decisions = classifyDecisions(displayUnits);
  const decisionById = new Map(decisions.map((d) => [d.unit.id, d]));

  return units.map((u) => {
    const dec = decisionById.get(u.id);
    const prod = u.productId ? (productById.get(u.productId) ?? null) : null;
    return {
      ...u,
      decision: dec ? { urgency: dec.urgency, reason: dec.reason, details: dec.details } : null,
      annualReturnRate: prod?.annualReturnRate ?? null,
    };
  });
}

export function isUnitIdle(
  u: Pick<SerializedUnit, "status" | "productId" | "productCategory">,
): boolean {
  return u.status === "已成立" && (!u.productId || u.productCategory === "现金+");
}

export function isUnitSoon(
  u: Pick<SerializedUnit, "status" | "isAvailable" | "daysUntilAvailable">,
): boolean {
  return (
    u.status === "已成立" &&
    !u.isAvailable &&
    u.daysUntilAvailable != null &&
    u.daysUntilAvailable >= 0 &&
    u.daysUntilAvailable <= 30
  );
}

export function filterUnits(
  rows: ReadonlyArray<EnrichedUnitRow>,
  filters: UnitFilterState,
): EnrichedUnitRow[] {
  const q = filters.q.trim().toLowerCase();
  return rows.filter((u) => {
    if (filters.preset === "attention" && !u.decision) return false;
    if (filters.preset === "soon" && !isUnitSoon(u)) return false;
    if (filters.preset === "idle" && !isUnitIdle(u)) return false;

    if (
      q &&
      ![
        u.unitCode,
        u.strategy,
        u.tactics,
        u.productName,
        u.productChannel,
        u.status,
        u.currency,
        u.note,
        u.decision?.reason,
      ].some((v) => (v ?? "").toLowerCase().includes(q))
    ) {
      return false;
    }
    if (filters.status !== "all" && u.status !== filters.status) return false;
    if (filters.strategy !== "all" && u.strategy !== filters.strategy) return false;
    if (filters.tactics !== "all" && u.tactics !== filters.tactics) return false;
    if (filters.channel !== "all" && u.productChannel !== filters.channel) return false;
    if (filters.product !== "all" && u.productName !== filters.product) return false;
    if (filters.availabilityMonth && u.availableDate?.slice(0, 7) !== filters.availabilityMonth) {
      return false;
    }
    if (filters.availability !== "all") {
      const d = u.daysUntilAvailable;
      if (filters.availability === "available" && (d == null || d > 0)) return false;
      if (filters.availability === "soon" && (d == null || d <= 0 || d > 30)) return false;
      if (filters.availability === "locked" && (d == null || d <= 30)) return false;
    }
    return true;
  });
}

export interface UnitGroupStats {
  count: number;
  cnyTotal: number;
  availablePct: number;
  soonPct: number;
  lockedPct: number;
  plannedPct: number;
}

export function buildUnitGroupStats(rows: ReadonlyArray<EnrichedUnitRow>): UnitGroupStats {
  const count = rows.length;
  if (count === 0) {
    return { count: 0, cnyTotal: 0, availablePct: 0, soonPct: 0, lockedPct: 0, plannedPct: 0 };
  }
  let cnyTotal = 0;
  let available = 0;
  let soon = 0;
  let locked = 0;
  let planned = 0;
  for (const u of rows) {
    if (u.currency === "CNY") cnyTotal += u.amount;
    if (u.status === "计划中") planned += 1;
    else if (
      u.isAvailable ||
      !u.productId ||
      (u.daysUntilAvailable != null && u.daysUntilAvailable <= 0)
    )
      available += 1;
    else if (u.daysUntilAvailable != null && u.daysUntilAvailable <= 30) soon += 1;
    else locked += 1;
  }
  return {
    count,
    cnyTotal,
    availablePct: (available / count) * 100,
    soonPct: (soon / count) * 100,
    lockedPct: (locked / count) * 100,
    plannedPct: (planned / count) * 100,
  };
}
