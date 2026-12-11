import { describe, expect, it } from "vitest";
import {
  applyBatchAccountTypes,
  buildAccountTypesUpdate,
  getUniqueAccounts,
  groupAccountsByType,
  mergeAccountNames,
  updateAccountConfig,
} from "@/domain/settings/account-types";

describe("account-types domain", () => {
  it("dedupes and sorts accounts", () => {
    const result = getUniqueAccounts([{ account: "B" }, { account: "A" }, { account: "A" }]);
    expect(result).toEqual(["A", "B"]);
  });

  it("merges accounts from metadata, classifications, and anchors", () => {
    const merged = mergeAccountNames(
      ["B", "A"],
      [{ accountName: "C" }, { accountName: "A" }],
      [{ accountName: "D" }],
    );
    expect(merged).toEqual(["A", "B", "C", "D"]);
  });

  it("updates a single account type with defaults and preserves extended fields", () => {
    const updated = buildAccountTypesUpdate([], "A", "debit");
    expect(updated).toEqual([
      {
        accountName: "A",
        type: "debit",
        status: "active",
        includeInNetWorth: true,
        isUnitMirrored: false,
      },
    ]);
    const patched = updateAccountConfig(updated, "A", {
      status: "archived",
      includeInNetWorth: false,
      isUnitMirrored: true,
      note: "已销户",
    });
    expect(patched[0]).toEqual({
      accountName: "A",
      type: "debit",
      status: "archived",
      includeInNetWorth: false,
      isUnitMirrored: true,
      note: "已销户",
    });
  });

  it("applies batch update", () => {
    const updated = applyBatchAccountTypes([], ["A", "B"], "credit");
    expect(updated).toEqual([
      {
        accountName: "A",
        type: "credit",
        status: "active",
        includeInNetWorth: true,
        isUnitMirrored: false,
      },
      {
        accountName: "B",
        type: "credit",
        status: "active",
        includeInNetWorth: true,
        isUnitMirrored: false,
      },
    ]);
  });

  it("groups active accounts by type and skips archived accounts", () => {
    const grouped = groupAccountsByType(
      ["A", "B", "Closed"],
      [
        { accountName: "A", type: "debit", status: "active" },
        { accountName: "Closed", type: "credit", status: "archived" },
      ],
    );
    expect(grouped.debit).toEqual(["A"]);
    expect(grouped.unclassified).toEqual(["B"]);
    expect(grouped.credit).toEqual([]);
  });
});
