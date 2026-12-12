// Isomorphic (used by both browser and Cloudflare Worker); keep zero @/ or DOM imports.
export interface HealthTransaction {
  type: "income" | "expense";
  amount: number;
  primaryCategory: string;
  tertiaryCategory: string;
}
export interface HealthMonth {
  income: number;
  expense: number;
}

function linearRegression(data: number[]): { slope: number; intercept: number } {
  const n = data.length;
  if (n < 2) return { slope: 0, intercept: 0 };
  let sumX = 0,
    sumY = 0,
    sumXY = 0,
    sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = data[i] ?? 0;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
  return { slope: Number.isNaN(slope) ? 0 : slope, intercept: (sumY - slope * sumX) / n };
}

function coefficientOfVariation(data: number[]): number {
  if (data.length < 2) return 0;
  const mean = data.reduce((a, b) => a + b, 0) / data.length;
  if (mean === 0) return 0;
  return Math.sqrt(data.reduce((s, v) => s + (v - mean) ** 2, 0) / data.length) / mean;
}

function calculateHHI(incomeBySource: Map<string, number>, totalIncome: number): number {
  if (totalIncome === 0) return 1;
  let hhi = 0;
  for (const amount of incomeBySource.values()) hhi += (amount / totalIncome) ** 2;
  return hhi;
}

function calculateGrowthScore(monthlyData: HealthMonth[]) {
  if (monthlyData.length < 6)
    return {
      score: 10,
      maxScore: 20 as const,
      details: {
        incomeSlope: 0,
        expenseSlope: 0,
        trendDifference: 0,
        interpretation: "数据不足（需至少6个月）",
      },
    };
  const last12 = monthlyData.slice(-12);
  const incomeSlope = linearRegression(last12.map((d) => d.income)).slope;
  const expenseSlope = linearRegression(last12.map((d) => d.expense)).slope;
  const trendDifference = incomeSlope - expenseSlope;
  const score =
    trendDifference > 0
      ? 20
      : trendDifference > -expenseSlope * 0.1
        ? 15
        : trendDifference > -expenseSlope * 0.3
          ? 10
          : 5;
  return {
    score,
    maxScore: 20 as const,
    details: {
      incomeSlope,
      expenseSlope,
      trendDifference,
      interpretation: trendDifference > 0 ? "收入增长跑赢支出" : "支出增长快于收入",
    },
  };
}

function calculateRigidityScore(
  transactions: HealthTransaction[] | undefined,
  totalIncome: number,
  fixedExpenseCategories: string[] = [],
) {
  const fixedSet = new Set(fixedExpenseCategories);
  let fixedExpenseAmount = 0;
  for (const t of transactions ?? [])
    if (t.type === "expense" && fixedSet.has(t.tertiaryCategory)) fixedExpenseAmount += t.amount;
  const ratio = totalIncome > 0 ? fixedExpenseAmount / totalIncome : 0;
  const score = ratio <= 0.3 ? 25 : ratio <= 0.4 ? 20 : ratio <= 0.5 ? 15 : ratio <= 0.6 ? 10 : 5;
  return {
    score,
    maxScore: 25 as const,
    details: {
      fixedExpenseRatio: ratio,
      fixedExpenseAmount,
      totalIncome,
      interpretation: ratio <= 0.3 ? "财务结构健康" : "刚性支出偏高",
    },
  };
}

function calculateQualityScore(transactions: HealthTransaction[] | undefined) {
  const bySource = new Map<string, number>();
  let totalIncome = 0;
  for (const t of transactions ?? [])
    if (t.type === "income") {
      bySource.set(t.primaryCategory, (bySource.get(t.primaryCategory) ?? 0) + t.amount);
      totalIncome += t.amount;
    }
  if (!bySource.size)
    return {
      score: 0,
      maxScore: 15 as const,
      details: { hhi: 1, incomeSourceCount: 0, interpretation: "暂无收入数据" },
    };
  const hhi = calculateHHI(bySource, totalIncome);
  const score = hhi <= 0.3 ? 15 : hhi <= 0.5 ? 12 : hhi <= 0.7 ? 9 : hhi <= 0.85 ? 6 : 3;
  return {
    score,
    maxScore: 15 as const,
    details: {
      hhi,
      incomeSourceCount: bySource.size,
      interpretation: hhi <= 0.5 ? "收入来源多元化" : "收入来源较单一",
    },
  };
}

function calculateResilienceScore(monthlyData: HealthMonth[]) {
  if (monthlyData.length < 3)
    return {
      score: 10,
      maxScore: 20 as const,
      details: {
        negativeCashflowMonths: 0,
        totalMonths: monthlyData.length,
        cashflowCV: 0,
        interpretation: "数据不足",
      },
    };
  const cashflows = monthlyData.map((d) => d.income - d.expense);
  const negativeCashflowMonths = cashflows.filter((cf) => cf < 0).length;
  const cashflowCV = coefficientOfVariation(cashflows);
  const negRatio = negativeCashflowMonths / monthlyData.length;
  const score =
    negRatio === 0 && cashflowCV < 0.3
      ? 20
      : negRatio <= 0.1 && cashflowCV < 0.5
        ? 16
        : negRatio <= 0.2 && cashflowCV < 0.7
          ? 12
          : negRatio <= 0.3
            ? 8
            : 4;
  return {
    score,
    maxScore: 20 as const,
    details: {
      negativeCashflowMonths,
      totalMonths: monthlyData.length,
      cashflowCV,
      interpretation: negRatio === 0 ? "现金流稳定" : "存在现金流风险",
    },
  };
}

function calculateSavingsScore(monthlyData: HealthMonth[]) {
  if (!monthlyData.length)
    return {
      score: 0,
      maxScore: 20 as const,
      details: { weightedSavingsRate: 0, interpretation: "无数据" },
    };
  const totalIncome = monthlyData.reduce((s, d) => s + d.income, 0);
  const totalExpense = monthlyData.reduce((s, d) => s + d.expense, 0);
  const rate = totalIncome > 0 ? (totalIncome - totalExpense) / totalIncome : 0;
  const score = rate >= 0.3 ? 20 : rate >= 0.2 ? 16 : rate >= 0.1 ? 12 : rate >= 0 ? 8 : 0;
  return {
    score,
    maxScore: 20 as const,
    details: {
      weightedSavingsRate: rate,
      interpretation: rate >= 0.2 ? "储蓄能力优秀" : rate >= 0.1 ? "储蓄能力一般" : "储蓄不足",
    },
  };
}

export function calculateFinancialHealth(
  transactions: HealthTransaction[] | undefined,
  monthlyData: HealthMonth[],
  totalIncome: number,
  fixedExpenseCategories: string[] = [],
) {
  const safeMonthly = Array.isArray(monthlyData) ? monthlyData : [];
  const safeIncome = Number.isFinite(totalIncome) ? totalIncome : 0;
  const growth = calculateGrowthScore(safeMonthly);
  const rigidity = calculateRigidityScore(transactions, safeIncome, fixedExpenseCategories);
  const quality = calculateQualityScore(transactions);
  const resilience = calculateResilienceScore(safeMonthly);
  const savings = calculateSavingsScore(safeMonthly);
  const totalScore =
    growth.score + rigidity.score + quality.score + resilience.score + savings.score;
  const pct = totalScore / 100;
  const grade: "A+" | "A" | "B" | "C" | "D" =
    pct >= 0.9 ? "A+" : pct >= 0.8 ? "A" : pct >= 0.7 ? "B" : pct >= 0.6 ? "C" : "D";
  return {
    totalScore,
    maxScore: 100 as const,
    grade,
    dimensions: { growth, rigidity, quality, resilience, savings },
    monthlyRegression: {
      incomeTrend: linearRegression(safeMonthly.map((d) => d.income)),
      expenseTrend: linearRegression(safeMonthly.map((d) => d.expense)),
    },
  };
}

export const healthAlgorithm = {
  linearRegression,
  coefficientOfVariation,
  calculateHHI,
  calculateGrowthScore,
  calculateRigidityScore,
  calculateQualityScore,
  calculateResilienceScore,
  calculateSavingsScore,
};
