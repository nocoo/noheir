import { describe, expect, test } from "vitest";
import { PRODUCT_CATEGORIES, STRATEGIES, TACTICS } from "@/lib/capital-enums";
import { PRODUCT_CATEGORY_TOKEN_MAP, STRATEGY_TOKEN_MAP, TACTICS_TOKEN_MAP } from "@/lib/palette";

describe("capital enum color palette coverage", () => {
  test.each([
    ["STRATEGIES", STRATEGIES, STRATEGY_TOKEN_MAP],
    ["TACTICS", TACTICS, TACTICS_TOKEN_MAP],
    ["PRODUCT_CATEGORIES", PRODUCT_CATEGORIES, PRODUCT_CATEGORY_TOKEN_MAP],
  ] as const)("%s: every value has a dedicated colour token", (_name, values, tokenMap) => {
    expect(Object.keys(tokenMap).sort()).toEqual([...values].sort());
  });
});
