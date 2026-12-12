import { describe, expect, test } from "vitest";
import {
  type BuildCommitInput,
  buildCommitStatements,
  describeMetadataChange,
  type ExpectedUnitSnapshot,
  resolveEndDate,
} from "../lib/unit-commit";

const NOW = 1784956591451;
const TODAY = "2026-07-27";

const expected: ExpectedUnitSnapshot = {
  unitCode: "CU01-001",
  amountCents: 1000000,
  productId: "prod-a",
  currency: "CNY",
  status: "已成立",
  strategy: "长期理财",
  tactics: "债券基金",
  startDate: "2026-01-01",
  endDate: null,
  note: null,
  availableDateOverride: null,
};

const makeInput = (over: Partial<BuildCommitInput> = {}): BuildCommitInput => {
  let n = 0;
  return {
    userId: "u1",
    unitId: "unit-a",
    expected,
    operations: [],
    operationDate: TODAY,
    today: TODAY,
    commitToken: "tok-1",
    now: NOW,
    newId: () => `log-${++n}`,
    ...over,
  };
};

describe("resolveEndDate & describeMetadataChange", () => {
  test.each([
    ["已成立", "已成立", "2026-01-01", null],
    ["计划中", "已归档", "2026-01-01", null],
    ["已归档", "已成立", null, TODAY],
    ["已归档", "已成立", "2025-12-31", "2025-12-31"],
    ["已归档", "已归档", "2025-06-01", "2025-06-01"],
    ["已归档", "已归档", null, null],
    [null, "已归档", "2026-01-01", null],
    ["已归档", null, null, TODAY],
  ] as const)("resolveEndDate(%s, %s, %s) -> %s", (next, prev, existing, want) => {
    expect(resolveEndDate(next, prev, existing, TODAY)).toBe(want);
  });

  test("describeMetadataChange formats changed fields only and handles nulls", () => {
    expect(
      describeMetadataChange(expected, {
        amountCents: 2000000,
        strategy: "长期理财",
        status: "已归档",
      }),
    ).toEqual(["金额 10000→20000", "状态 已成立→已归档"]);
    expect(describeMetadataChange(expected, { unitNote: "hi", startDate: null })).toEqual([
      "开始日期 2026-01-01→∅",
      "备注 ∅→hi",
    ]);
    expect(
      describeMetadataChange(expected, {
        unitCode: "U2",
        amountCents: 1,
        currency: "USD",
        status: "计划中",
        strategy: "短期理财",
        tactics: "货币基金",
        startDate: "2026-02-02",
        unitNote: "n",
      }),
    ).toHaveLength(8);
    expect(describeMetadataChange(expected, { unitCode: expected.unitCode })).toEqual([]);
  });
});

describe("buildCommitStatements", () => {
  test("CAS guard handles non-null and null expected fields", () => {
    const [head] = buildCommitStatements(makeInput({ metadata: { amountCents: 2000000 } }));
    expect(head?.sql).toContain("unit_code = ?");
    expect(head?.sql).toContain("end_date IS NULL");
    expect(head?.sql).toContain("available_date_override IS NULL");

    const allNull: ExpectedUnitSnapshot = {
      unitCode: "U1",
      amountCents: 500,
      productId: null,
      currency: null,
      status: null,
      strategy: null,
      tactics: null,
      startDate: null,
      endDate: null,
      note: null,
      availableDateOverride: null,
    };
    const [nullHead] = buildCommitStatements(
      makeInput({ expected: allNull, metadata: { amountCents: 600 } }),
    );
    const where = (nullHead?.sql ?? "").split(" WHERE ")[1] ?? "";
    for (const col of [
      "product_id",
      "currency",
      "status",
      "strategy",
      "tactics",
      "start_date",
      "end_date",
      "note",
      "available_date_override",
    ]) {
      expect(where).toContain(`${col} IS NULL`);
    }
  });

  test("switch_product emits withdraw + invest logs, handles recall & fresh invest", () => {
    // Switch prod-a -> prod-b with pnl & commitNote
    const sw = buildCommitStatements(
      makeInput({
        operations: [{ kind: "switch_product", toProductId: "prod-b", pnlCents: 5000 }],
        currentProductName: "A",
        toProductName: "B",
        commitNote: "rebalance",
      }),
    );
    expect(sw).toHaveLength(3);
    expect(sw[1]?.params).toContain("withdraw");
    expect(sw[1]?.params).toContain(5000);
    expect(sw[2]?.params).toContain("invest");
    expect(sw[2]?.params).toContain("prod-b");

    // Recall (prod-a -> null) emits only withdraw
    const recall = buildCommitStatements(
      makeInput({
        operations: [{ kind: "switch_product", toProductId: null }],
        currentProductName: "A",
      }),
    );
    expect(recall).toHaveLength(2);
    expect(recall[1]?.params).toContain("withdraw");

    // Fresh invest (null -> prod-b) emits only invest
    const fresh = buildCommitStatements(
      makeInput({
        expected: { ...expected, productId: null },
        operations: [{ kind: "switch_product", toProductId: "prod-b" }],
        toProductName: "B",
      }),
    );
    expect(fresh).toHaveLength(2);
    expect(fresh[1]?.params).toContain("invest");

    // Switch on planned unit emits invest log when product is assigned via explicit commit
    const planned = buildCommitStatements(
      makeInput({
        expected: { ...expected, status: "计划中", productId: null },
        operations: [{ kind: "switch_product", toProductId: "prod-b" }],
      }),
    );
    expect(planned).toHaveLength(2);
    expect(planned[1]?.params).toContain("invest");
  });

  test("swap_unit_code, set_available_date, metadata adjust & note-only commit", () => {
    const swap = buildCommitStatements(
      makeInput({
        operations: [{ kind: "swap_unit_code", targetUnitId: "unit-b" }],
        swapTarget: { id: "unit-b", unitCode: "CU01-002", productId: "prod-b", productName: "B" },
        currentProductName: "A",
      }),
    );
    expect(swap).toHaveLength(4);
    expect(swap[1]?.sql).toContain("UPDATE capital_units SET unit_code");

    // Swap emits code updates + adjust logs for both units
    const plannedSwap = buildCommitStatements(
      makeInput({
        expected: { ...expected, status: "计划中" },
        operations: [{ kind: "swap_unit_code", targetUnitId: "unit-b" }],
        swapTarget: { id: "unit-b", unitCode: "CU01-002", productId: null, productName: null },
      }),
    );
    expect(plannedSwap).toHaveLength(4);

    const avail = buildCommitStatements(
      makeInput({
        operations: [{ kind: "set_available_date", availableDate: "2026-09-01" }],
      }),
    );
    expect(avail).toHaveLength(2);
    expect(avail[0]?.params).toContain("2026-09-01");

    const clearedAvail = buildCommitStatements(
      makeInput({
        expected: { ...expected, availableDateOverride: "2026-09-01" },
        operations: [{ kind: "set_available_date", availableDate: null }],
      }),
    );
    expect(clearedAvail).toHaveLength(2);

    const noteOnly = buildCommitStatements(makeInput({ commitNote: "audit check" }));
    expect(noteOnly).toHaveLength(2);
    expect(noteOnly[1]?.params).toContain("adjust");
  });
});
