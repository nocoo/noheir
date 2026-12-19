import { describe, expect, test } from "bun:test";

import type { DomainProduct, UnitDisplayInfo } from "@/domain/types";
import {
  buildConcentrationHHI,
  buildFlowSankeyData,
  buildPortfolioTreemapData,
  buildYieldLockBubbles,
} from "@/lib/chart-transforms";

const prod = (over: Partial<DomainProduct> = {}): DomainProduct => ({
  version: 1,
  id: "p1",
  name: "稳健理财A",
  code: "P1",
  channel: "招行",
  category: "理财产品",
  currency: "CNY",
  lockPeriodDays: 90,
  openDays: null,
  cycleDays: null,
  annualReturnRate: 0.035,
  isArchived: false,
  ...over,
});

const unit = (over: Partial<UnitDisplayInfo> = {}): UnitDisplayInfo => ({
  version: 1,
  id: "u1",
  unitCode: "U01",
  amount: 50000,
  currency: "CNY",
  status: "已成立",
  strategy: "长期理财",
  tactics: "理财产品",
  productId: "p1",
  product: prod(),
  startDate: "2026-01-01",
  endDate: null,
  note: null,
  availableDate: "2026-06-01",
  availableDateOverride: null,
  isAvailable: false,
  daysUntilAvailable: 10,
  daysUntilLocked: null,
  latestInvestDate: "2026-01-01",
  ...over,
});

describe("chart-transforms", () => {
  test("buildFlowSankeyData builds cycle-free layered graph", () => {
    expect(buildFlowSankeyData([], [], "expense")).toEqual({ nodes: [], links: [], total: 0 });
    const graph = buildFlowSankeyData(
      [
        { type: "expense", account: "旅行", primary_category: "旅行", total: 50000 },
        { type: "expense", account: "工资卡", primary_category: "居住", total: 600000 },
        { type: "income", account: "工资卡", primary_category: "职业", total: 900000 },
      ],
      [
        { type: "expense", primary_category: "旅行", secondary_category: "机票", total: 50000 },
        { type: "expense", primary_category: "未出现", secondary_category: "杂项", total: 10000 },
      ],
      "expense",
    );
    expect(graph.total).toBe(6500);
    // Account "旅行" and primary_category "旅行" must be distinct nodes (no self-loop)
    expect(graph.nodes.map((n) => n.name)).toContain("acct:旅行");
    expect(graph.nodes.map((n) => n.name)).toContain("cat:旅行");
    expect(graph.links).toHaveLength(3);
  });

  test("buildPortfolioTreemapData groups established single-currency units", () => {
    expect(buildPortfolioTreemapData([])).toEqual({ groups: [], total: 0 });
    const res = buildPortfolioTreemapData([
      unit({ id: "u1", amount: 60000, strategy: "长期理财", product: prod({ name: "A" }) }),
      unit({ id: "u2", amount: 40000, strategy: "长期理财", product: prod({ name: "A" }) }),
      unit({ id: "u3", amount: 25000, strategy: "短期理财", product: null }),
      unit({ id: "u4", amount: 90000, currency: "USD" }),
      unit({ id: "u5", amount: 90000, status: "计划中" }),
    ]);
    expect(res.total).toBe(125000);
    expect(res.groups[0]?.name).toBe("长期理财");
    expect(res.groups[0]?.children[0]).toMatchObject({
      name: "A",
      size: 100000,
      unitCount: 2,
      share: 80,
    });
    expect(res.groups[1]?.children[0]?.name).toBe("未配置产品");
  });

  test("buildConcentrationHHI computes concentration level", () => {
    expect(buildConcentrationHHI([])).toEqual({
      hhi: 0,
      top1Share: 0,
      top3Share: 0,
      level: "分散",
    });
    expect(buildConcentrationHHI([{ name: "A", amount: 100 }]).level).toBe("集中");
    expect(
      buildConcentrationHHI([
        { name: "A", amount: 30 },
        { name: "B", amount: 30 },
        { name: "C", amount: 20 },
        { name: "D", amount: 20 },
      ]).level,
    ).toBe("适中");
    expect(
      buildConcentrationHHI([
        { name: "1", amount: 10 },
        { name: "2", amount: 10 },
        { name: "3", amount: 10 },
        { name: "4", amount: 10 },
        { name: "5", amount: 10 },
        { name: "6", amount: 10 },
      ]).level,
    ).toBe("分散");
  });

  test("buildYieldLockBubbles maps active products with AUM and decimal-to-pct yield", () => {
    const bubbles = buildYieldLockBubbles(
      [
        prod({ id: "p1", name: "活期", lockPeriodDays: 0, annualReturnRate: 0.018 }),
        prod({ id: "p2", name: "已归档", isArchived: true, annualReturnRate: 0.05 }),
        prod({ id: "p3", name: "无收益率", annualReturnRate: null }),
      ],
      [
        { productId: "p1", amount: 20000, status: "已成立" },
        { productId: "p1", amount: 30000, status: "已成立" },
        { productId: "p1", amount: 99999, status: "已归档" },
      ],
    );
    expect(bubbles).toEqual([
      {
        id: "p1",
        name: "活期",
        category: "理财产品",
        channel: "招行",
        currency: "CNY",
        lockDays: 0,
        yieldPct: 1.8,
        aum: 50000,
        unitCount: 2,
      },
    ]);
  });
});
