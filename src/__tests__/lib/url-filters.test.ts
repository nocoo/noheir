import { describe, expect, test } from "bun:test";

import {
  clearFilterParams,
  countActiveFilters,
  readFilterParams,
  writeFilterParams,
} from "@/lib/url-filters";

const DEFAULTS = { q: "", status: "all", strategy: "all", preset: "all" };

describe("url-filters", () => {
  test("reads, updates, counts and clears URL filter parameters", () => {
    const initial = new URLSearchParams("year=2026&q=DEMO&status=已成立");
    const parsed = readFilterParams(initial, DEFAULTS);
    expect(parsed).toEqual({ q: "DEMO", status: "已成立", strategy: "all", preset: "all" });
    expect(countActiveFilters(parsed, DEFAULTS)).toBe(2);

    const updated = writeFilterParams(initial, { status: "all", strategy: "长期理财" }, DEFAULTS);
    expect(updated.get("year")).toBe("2026");
    expect(updated.get("status")).toBeNull();
    expect(updated.get("strategy")).toBe("长期理财");
    expect(updated.get("q")).toBe("DEMO");

    const cleared = clearFilterParams(updated, DEFAULTS);
    expect(cleared.get("year")).toBe("2026");
    expect(cleared.get("q")).toBeNull();
    expect(cleared.get("strategy")).toBeNull();
    expect(countActiveFilters(DEFAULTS, DEFAULTS)).toBe(0);
  });
});
