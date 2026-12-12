import Database from "better-sqlite3";
import { beforeEach, describe, expect, test } from "vitest";
import {
  compareLogsForTimeline,
  normalizeLogTimestamp,
  sortLogsForTimeline,
  type TimelineSortable,
} from "../lib/contribution-log-time";
import {
  type BuildCommitInput,
  buildCommitStatements,
  describeMetadataChange,
  type ExpectedUnitSnapshot,
  resolveEndDate,
} from "../lib/unit-commit";
import { buildUnitsSummary, type UnitSummaryInput } from "../lib/units-summary";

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

describe("unit-commit SQL builder", () => {
  test("resolveEndDate & describeMetadataChange", () => {
    for (const [next, prev, existing, want] of [
      ["已成立", "已成立", "2026-01-01", null],
      ["计划中", "已归档", "2026-01-01", null],
      ["已归档", "已成立", null, TODAY],
      ["已归档", "已成立", "2025-12-31", "2025-12-31"],
      ["已归档", "已归档", "2025-06-01", "2025-06-01"],
      ["已归档", "已归档", null, null],
      [null, "已归档", "2026-01-01", null],
      ["已归档", null, null, TODAY],
    ] as const)
      expect(resolveEndDate(next, prev, existing, TODAY)).toBe(want);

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

  test("CAS guards, switch_product, swap_unit_code, set_available_date & note-only", () => {
    const [head] = buildCommitStatements(makeInput({ metadata: { amountCents: 2000000 } }));
    expect(head?.sql).toContain("unit_code = ?");
    expect(head?.sql).toContain("end_date IS NULL");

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
    ])
      expect(where).toContain(`${col} IS NULL`);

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
    expect(sw[2]?.params).toContain("invest");

    expect(
      buildCommitStatements(
        makeInput({
          operations: [{ kind: "switch_product", toProductId: null }],
          currentProductName: "A",
        }),
      ),
    ).toHaveLength(2);
    expect(
      buildCommitStatements(
        makeInput({
          expected: { ...expected, productId: null },
          operations: [{ kind: "switch_product", toProductId: "prod-b" }],
          toProductName: "B",
        }),
      ),
    ).toHaveLength(2);
    expect(
      buildCommitStatements(
        makeInput({
          operations: [{ kind: "swap_unit_code", targetUnitId: "unit-b" }],
          swapTarget: { id: "unit-b", unitCode: "CU01-002", productId: "prod-b", productName: "B" },
          currentProductName: "A",
        }),
      ),
    ).toHaveLength(4);
    expect(
      buildCommitStatements(
        makeInput({ operations: [{ kind: "set_available_date", availableDate: "2026-09-01" }] }),
      )[0]?.params,
    ).toContain("2026-09-01");
    expect(
      buildCommitStatements(
        makeInput({
          expected: { ...expected, availableDateOverride: "2026-09-01" },
          operations: [{ kind: "set_available_date", availableDate: null }],
        }),
      ),
    ).toHaveLength(2);
    const noteOnly = buildCommitStatements(makeInput({ commitNote: "audit check" }));
    expect(noteOnly).toHaveLength(2);
    expect(noteOnly[1]?.params).toContain("adjust");
  });
});

describe("commit execution against real SQLite (race & swap CAS)", () => {
  let db: Database.Database;
  const baseExpected: ExpectedUnitSnapshot = {
    ...expected,
    amountCents: 100000,
    productId: null,
    startDate: null,
  };
  const runCommit = (token: string, note: string) => {
    let n = 0;
    return buildCommitStatements({
      userId: "usr",
      unitId: "unit-a",
      expected: baseExpected,
      metadata: { amountCents: 200000 },
      operations: [],
      operationDate: "2026-07-28",
      today: "2026-07-28",
      commitNote: note,
      now: 1_700_000_000_000,
      commitToken: token,
      newId: () => `${token}-log-${++n}`,
    }).map((s) => db.prepare(s.sql).run(...(s.params as unknown[])));
  };
  const runSwap = (token: string) => {
    let n = 0;
    return buildCommitStatements({
      userId: "usr",
      unitId: "unit-a",
      expected: baseExpected,
      operations: [{ kind: "swap_unit_code", targetUnitId: "unit-b" }],
      swapTarget: { id: "unit-b", unitCode: "CU01-002", productId: null, productName: null },
      operationDate: "2026-07-28",
      today: "2026-07-28",
      now: 1_700_000_000_000,
      commitToken: token,
      newId: () => `${token}-log-${++n}`,
    }).map((s) => db.prepare(s.sql).run(...(s.params as unknown[])));
  };

  beforeEach(() => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE capital_units (id TEXT PRIMARY KEY, user_id TEXT, unit_code TEXT, amount_cents INTEGER, product_id TEXT, currency TEXT, status TEXT, strategy TEXT, tactics TEXT, start_date TEXT, end_date TEXT, note TEXT, available_date_override TEXT, commit_token TEXT, updated_at INTEGER);
      CREATE TABLE contribution_logs (id TEXT PRIMARY KEY, user_id TEXT, unit_id TEXT, product_id TEXT, product_name TEXT, operation_type TEXT, amount_cents INTEGER, pnl_cents INTEGER, operation_date TEXT, source TEXT, note TEXT, created_at INTEGER, updated_at INTEGER);
      INSERT INTO capital_units VALUES ('unit-a','usr','CU01-001',100000,NULL,'CNY','已成立','长期理财','债券基金',NULL,NULL,NULL,NULL,NULL,1);
    `);
  });

  test("same-millisecond race lets only winner write and persist commit_token", () => {
    expect(runCommit("token-A", "winner").map((r) => r.changes)).toEqual([1, 1]);
    expect(runCommit("token-B", "loser").map((r) => r.changes)).toEqual([0, 0]);
    expect(db.prepare("SELECT commit_token FROM capital_units").get()).toEqual({
      commit_token: "token-A",
    });
    const logs = db.prepare("SELECT note FROM contribution_logs").all() as { note: string }[];
    expect(logs).toHaveLength(1);
    expect(logs[0]?.note).toContain("winner");
  });

  test("swap succeeds when CAS holds and aborts cleanly when stale", () => {
    db.exec(
      "INSERT INTO capital_units VALUES ('unit-b','usr','CU01-002',200000,NULL,'CNY','已成立','长期理财','债券基金',NULL,NULL,NULL,NULL,NULL,1)",
    );
    expect(runSwap("token-ok").map((r) => r.changes)).toEqual([1, 1, 1, 1]);
    expect(db.prepare("SELECT id, unit_code FROM capital_units ORDER BY id").all()).toEqual([
      { id: "unit-a", unit_code: "CU01-002" },
      { id: "unit-b", unit_code: "CU01-001" },
    ]);
    expect(runSwap("token-late").map((r) => r.changes)).toEqual([0, 0, 0, 0]);
  });
});

describe("contribution-log-time & units-summary", () => {
  test("normalizeLogTimestamp, compareLogsForTimeline & sortLogsForTimeline", () => {
    for (const bad of [
      null,
      undefined,
      new Date("nope"),
      0,
      -5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "0",
      "bad",
      "",
      " ",
      {},
      [],
      true,
    ])
      expect(normalizeLogTimestamp(bad)).toBeNull();
    expect(normalizeLogTimestamp(new Date(NOW))).toBe(NOW);
    expect(normalizeLogTimestamp(NOW)).toBe(NOW);
    expect(normalizeLogTimestamp(1784956591)).toBe(1784956591000);
    expect(normalizeLogTimestamp("1784956591451")).toBe(1784956591451);
    expect(normalizeLogTimestamp("1784956591")).toBe(1784956591000);
    expect(normalizeLogTimestamp("2026-07-02T05:51:49.226Z")).toBe(
      Date.parse("2026-07-02T05:51:49.226Z"),
    );

    const r = (o: string, c: number | null, id = "x"): TimelineSortable => ({
      operationDate: o,
      createdAtMs: c,
      id,
    });
    expect(compareLogsForTimeline(r("2026-01-01", 1), r("2026-02-01", 9))).toBeGreaterThan(0);
    expect(compareLogsForTimeline(r("2026-03-01", 1), r("2026-02-01", 9))).toBeLessThan(0);
    expect(compareLogsForTimeline(r("2026-01-01", 100), r("2026-01-01", 200))).toBeGreaterThan(0);
    expect(compareLogsForTimeline(r("2026-01-01", null), r("2026-01-01", 1))).toBeGreaterThan(0);
    expect(compareLogsForTimeline(r("2026-01-01", 1), r("2026-01-01", null))).toBeLessThan(0);
    expect(
      compareLogsForTimeline(r("2026-01-01", null, "a"), r("2026-01-01", null, "b")),
    ).toBeGreaterThan(0);
    expect(compareLogsForTimeline(r("2026-01-01", 5, "a"), r("2026-01-01", 5, "a"))).toBe(0);

    const logs: TimelineSortable[] = [
      {
        operationDate: "2026-07-02",
        createdAtMs: normalizeLogTimestamp("2026-07-02T05:51:49.226Z"),
        id: "mcp",
      },
      { operationDate: "2026-07-02", createdAtMs: normalizeLogTimestamp(NOW), id: "auto" },
      {
        operationDate: "2026-07-02",
        createdAtMs: normalizeLogTimestamp(1751435509),
        id: "drizzle",
      },
    ];
    expect(sortLogsForTimeline(logs).map((l) => l.id)).toEqual(["auto", "mcp", "drizzle"]);
    expect(logs[0]?.id).toBe("mcp");
  });

  test("buildUnitsSummary buckets & strict currency separation", () => {
    const u = (over: Partial<UnitSummaryInput> = {}): UnitSummaryInput => ({
      amountCents: 100000,
      currency: "CNY",
      status: "已成立",
      strategy: "短期理财",
      tactics: "理财产品",
      availableDate: null,
      daysUntilAvailable: null,
      ...over,
    });
    expect(buildUnitsSummary([]).total_count).toBe(0);
    const s = buildUnitsSummary([
      u({ amountCents: 100, availableDate: "2026-04-01", daysUntilAvailable: 0 }),
      u({
        amountCents: 200,
        strategy: "长期理财",
        status: "计划中",
        tactics: "债券基金",
        availableDate: "2026-04-20",
        daysUntilAvailable: 15,
      }),
      u({ amountCents: 300, availableDate: "2026-07-01", daysUntilAvailable: 90 }),
      u({ amountCents: 400, strategy: null, status: null, tactics: null }),
      u({ amountCents: 999, currency: "USD" }),
    ]);
    expect(s.total_count).toBe(4);
    expect(s.total_amount_cents).toBe(1000);
    expect(s.availability).toEqual({
      available_now: { count: 1, amount_cents: 100 },
      available_30d: { count: 1, amount_cents: 200 },
      locked: { count: 1, amount_cents: 300 },
      unknown: { count: 1, amount_cents: 400 },
    });
    expect(
      buildUnitsSummary([u({ currency: "USD", amountCents: 200 })], "USD").total_amount_cents,
    ).toBe(200);
  });
});
