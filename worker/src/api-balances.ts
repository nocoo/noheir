import { z } from "zod";
import type {
  AccountBalanceItem,
  AccountStatus,
  BalanceDirection,
  BalanceSheetCurrencySummary,
  BalanceSheetTypeBucket,
  reconcileAccountSchema,
} from "../../src/domain/api-contract";
import {
  ApiError,
  checkedRead,
  prepareFinancialData,
  type Row,
  rowStatement,
  type Sql,
  wire,
} from "./financial-service";

export const BALANCE_READ_SCOPES = [
  "transactions:read",
  "transfers:read",
  "account-classifications:read",
  "balance-anchors:read",
] as const;

export const balancesQuerySchema = z.strictObject({
  asOf: z.iso.date(),
  currency: z.enum(["CNY", "USD", "HKD"]).optional(),
  account: z.string().max(200).optional(),
  includeArchived: z.enum(["true", "false"]).default("false"),
});

export const balanceSheetQuerySchema = z.strictObject({
  asOf: z.iso.date(),
  currency: z.enum(["CNY", "USD", "HKD"]).optional(),
});

const ASSUMPTIONS = [
  "anchor includes all activity on its date",
  "backward reconstruction subtracts activity in (asOf, anchorDate]",
  "no FX conversion",
  "transfer rows are account-local flows",
];

export function assertSafe(rows: Row[]) {
  for (const row of rows)
    for (const value of Object.values(row))
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
      )
        throw new ApiError(409, "aggregate_overflow");
}

export function buildAccountBalancesQuery(
  owner: string,
  options: {
    asOf: string;
    currency?: "CNY" | "USD" | "HKD";
    account?: string;
    includeArchived: boolean;
  },
): Sql {
  const { asOf, currency, account, includeArchived } = options;
  const sql = `WITH accounts AS (
      SELECT account,currency FROM transactions WHERE user_id=? UNION SELECT account,currency FROM transfers WHERE user_id=? UNION SELECT account_name,currency FROM balance_anchors WHERE user_id=?
    ), anchored AS (
      SELECT a.account,a.currency,c.type,
        coalesce(c.status,'active') account_status,
        coalesce(c.include_in_net_worth,1) include_in_net_worth,
        coalesce(c.is_unit_mirrored,0) is_unit_mirrored,
        c.note,
        (SELECT id FROM balance_anchors b WHERE b.user_id=? AND b.account_name=a.account AND b.currency=a.currency AND b.date<=? ORDER BY b.date DESC,b.id DESC LIMIT 1) fwd_anchor_id,
        (SELECT id FROM balance_anchors b WHERE b.user_id=? AND b.account_name=a.account AND b.currency=a.currency AND b.date>? ORDER BY b.date ASC,b.id ASC LIMIT 1) bwd_anchor_id
      FROM accounts a LEFT JOIN account_classifications c ON c.user_id=? AND c.account_name=a.account
    )
    SELECT a.account,a.currency,a.type,a.account_status,a.include_in_net_worth,a.is_unit_mirrored,a.note,
      b.id anchor_id,b.date anchor_date,b.balance_cents,
      CASE
        WHEN a.fwd_anchor_id IS NOT NULL THEN b.balance_cents
          + coalesce((SELECT sum(CASE WHEN t.type='income' THEN t.amount_cents ELSE -t.amount_cents END) FROM transactions t WHERE t.user_id=? AND t.account=a.account AND t.currency=a.currency AND t.date>b.date AND t.date<=?),0)
          + coalesce((SELECT sum(t.inflow_amount_cents-t.outflow_amount_cents) FROM transfers t WHERE t.user_id=? AND t.account=a.account AND t.currency=a.currency AND t.date>b.date AND t.date<=?),0)
        WHEN a.bwd_anchor_id IS NOT NULL THEN b.balance_cents
          - coalesce((SELECT sum(CASE WHEN t.type='income' THEN t.amount_cents ELSE -t.amount_cents END) FROM transactions t WHERE t.user_id=? AND t.account=a.account AND t.currency=a.currency AND t.date>? AND t.date<=b.date),0)
          - coalesce((SELECT sum(t.inflow_amount_cents-t.outflow_amount_cents) FROM transfers t WHERE t.user_id=? AND t.account=a.account AND t.currency=a.currency AND t.date>? AND t.date<=b.date),0)
        ELSE NULL
      END reconstructed_balance_cents,
      CASE
        WHEN a.fwd_anchor_id IS NOT NULL AND b.date=? THEN 'exact'
        WHEN a.fwd_anchor_id IS NOT NULL THEN 'forward'
        WHEN a.bwd_anchor_id IS NOT NULL THEN 'backward'
        ELSE NULL
      END direction
    FROM anchored a
    LEFT JOIN balance_anchors b ON b.id=coalesce(a.fwd_anchor_id,a.bwd_anchor_id) AND b.user_id=?
    WHERE 1=1 ${includeArchived ? "" : "AND a.account_status!='archived'"} ${currency ? "AND a.currency=?" : ""} ${account ? "AND a.account=?" : ""}
    ORDER BY a.account,a.currency LIMIT 501`;
  return {
    sql,
    params: [
      owner,
      owner,
      owner,
      owner,
      asOf,
      owner,
      asOf,
      owner,
      owner,
      asOf,
      owner,
      asOf,
      owner,
      asOf,
      owner,
      asOf,
      asOf,
      owner,
      ...(currency ? [currency] : []),
      ...(account ? [account] : []),
    ],
  };
}

export function mapAccountBalanceRow(row: Row, asOf: string): AccountBalanceItem {
  const w = wire(row);
  return {
    account: String(w.account),
    currency: w.currency as "CNY" | "USD" | "HKD",
    type: (w.type ?? null) as AccountBalanceItem["type"],
    accountStatus: (w.accountStatus ?? "active") as AccountStatus,
    includeInNetWorth: Boolean(w.includeInNetWorth),
    isUnitMirrored: Boolean(w.isUnitMirrored),
    note: (w.note ?? null) as string | null,
    anchorId: (w.anchorId ?? null) as string | null,
    anchorDate: (w.anchorDate ?? null) as string | null,
    balanceCents: (w.balanceCents ?? null) as number | null,
    reconstructedBalanceCents: (w.reconstructedBalanceCents ?? null) as number | null,
    status: row.anchor_id ? "known" : "unknown",
    direction: (w.direction ?? null) as BalanceDirection,
    assumptions: ASSUMPTIONS,
    asOf,
  };
}

export async function queryAccountBalances(
  d1: D1Database,
  owner: string,
  rawQuery: Record<string, string>,
) {
  const parsed = balancesQuerySchema.safeParse(rawQuery);
  if (!parsed.success) throw new ApiError(400, "invalid_query");
  const q = parsed.data;
  const read = await checkedRead(d1, owner, [
    buildAccountBalancesQuery(owner, {
      asOf: q.asOf,
      ...(q.currency ? { currency: q.currency } : {}),
      ...(q.account ? { account: q.account } : {}),
      includeArchived: q.includeArchived === "true",
    }),
  ]);
  const rows = read.results[0] ?? [];
  if (rows.length > 500) throw new ApiError(400, "balances_too_many_accounts");
  assertSafe(rows);
  return { items: rows.map((row) => mapAccountBalanceRow(row, q.asOf)), revision: read.revision };
}

const emptyBucket = (): BalanceSheetTypeBucket => ({
  assetsCents: 0,
  liabilitiesCents: 0,
  netCents: 0,
  knownCount: 0,
  unknownCount: 0,
});

export async function queryBalanceSheet(
  d1: D1Database,
  owner: string,
  rawQuery: Record<string, string>,
) {
  const parsed = balanceSheetQuerySchema.safeParse(rawQuery);
  if (!parsed.success) throw new ApiError(400, "invalid_query");
  const q = parsed.data;
  const read = await checkedRead(d1, owner, [
    buildAccountBalancesQuery(owner, {
      asOf: q.asOf,
      ...(q.currency ? { currency: q.currency } : {}),
      includeArchived: true,
    }),
  ]);
  const rows = read.results[0] ?? [];
  if (rows.length > 500) throw new ApiError(400, "balances_too_many_accounts");
  assertSafe(rows);

  const byCurrency = new Map<"CNY" | "USD" | "HKD", BalanceSheetCurrencySummary>();
  for (const row of rows) {
    const item = mapAccountBalanceRow(row, q.asOf);
    let summary = byCurrency.get(item.currency);
    if (!summary) {
      summary = {
        currency: item.currency,
        asOf: q.asOf,
        totalAssetsCents: 0,
        totalLiabilitiesCents: 0,
        netWorthCents: 0,
        unitMirroredAssetsCents: 0,
        knownCount: 0,
        unknownCount: 0,
        archivedCount: 0,
        byType: {
          debit: emptyBucket(),
          credit: emptyBucket(),
          prepaid: emptyBucket(),
          financial: emptyBucket(),
          unclassified: emptyBucket(),
        },
        excludedTrackedAssets: { totalCents: 0, knownCount: 0, unknownCount: 0, accounts: [] },
      };
      byCurrency.set(item.currency, summary);
    }
    if (item.accountStatus === "archived") {
      summary.archivedCount += 1;
      continue;
    }
    if (!item.includeInNetWorth) {
      summary.excludedTrackedAssets.accounts.push({
        account: item.account,
        type: item.type,
        reconstructedBalanceCents: item.reconstructedBalanceCents,
        status: item.status,
        direction: item.direction,
        isUnitMirrored: item.isUnitMirrored,
        note: item.note,
      });
      if (item.status === "known" && item.reconstructedBalanceCents !== null) {
        summary.excludedTrackedAssets.totalCents += item.reconstructedBalanceCents;
        summary.excludedTrackedAssets.knownCount += 1;
      } else {
        summary.excludedTrackedAssets.unknownCount += 1;
      }
      continue;
    }
    const bucket = summary.byType[item.type ?? "unclassified"];
    if (item.status === "known" && item.reconstructedBalanceCents !== null) {
      const bal = item.reconstructedBalanceCents;
      summary.knownCount += 1;
      bucket.knownCount += 1;
      if (bal >= 0) {
        summary.totalAssetsCents += bal;
        bucket.assetsCents += bal;
      } else {
        summary.totalLiabilitiesCents += Math.abs(bal);
        bucket.liabilitiesCents += Math.abs(bal);
      }
      bucket.netCents = bucket.assetsCents - bucket.liabilitiesCents;
      summary.netWorthCents = summary.totalAssetsCents - summary.totalLiabilitiesCents;
      if (item.isUnitMirrored) summary.unitMirroredAssetsCents += bal;
    } else {
      summary.unknownCount += 1;
      bucket.unknownCount += 1;
    }
  }
  const summaries = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  for (const s of summaries) {
    assertSafe([
      {
        a: s.totalAssetsCents,
        b: s.totalLiabilitiesCents,
        c: s.netWorthCents,
        d: s.unitMirroredAssetsCents,
        e: s.excludedTrackedAssets.totalCents,
      },
    ]);
  }
  return { summaries, revision: read.revision, queryAsOf: q.asOf };
}

export async function planReconcileAccount(
  d1: D1Database,
  principal: { owner: string; kind: string; keyId: string | null },
  input: z.infer<typeof reconcileAccountSchema>,
  guardArgs: string[],
) {
  const now = Date.now();
  const balQuery = buildAccountBalancesQuery(principal.owner, {
    asOf: input.date,
    currency: input.currency,
    account: input.accountName,
    includeArchived: true,
  });
  const current = (
    await d1
      .prepare(balQuery.sql)
      .bind(...balQuery.params)
      .all<Row>()
  ).results[0];
  const reconstructedBalanceCents =
    current?.anchor_id && current.reconstructed_balance_cents != null
      ? Number(current.reconstructed_balance_cents)
      : null;
  const deltaCents =
    reconstructedBalanceCents === null
      ? null
      : input.actualBalanceCents - reconstructedBalanceCents;
  if (deltaCents !== null && !Number.isSafeInteger(deltaCents))
    throw new ApiError(400, "unsafe_integer");

  const statements: Sql[] = [];
  let transactionId: string | null = null;
  if (input.mode === "adjust_and_anchor" && deltaCents !== null && deltaCents !== 0) {
    transactionId = crypto.randomUUID();
    const isIncome = deltaCents > 0;
    statements.push(
      rowStatement(
        "transactions",
        transactionId,
        principal.owner,
        prepareFinancialData(
          "transactions",
          {
            date: input.date,
            account: input.accountName,
            currency: input.currency,
            type: isIncome ? "income" : "expense",
            primaryCategory: "余额调整",
            secondaryCategory: isIncome ? "投资收入" : "系统支出",
            tertiaryCategory: isIncome ? "对账收入" : "对账支出",
            amountCents: Math.abs(deltaCents),
            tags: ["余额调整"],
            note: input.note ?? "余额校准自动调整",
          },
          now,
          true,
          principal,
        ),
        "$GUARD",
        guardArgs,
      ),
    );
  }
  const existingAnchor = await d1
    .prepare(
      "SELECT id FROM balance_anchors WHERE user_id=? AND account_name=? AND currency=? AND date=?",
    )
    .bind(principal.owner, input.accountName, input.currency, input.date)
    .first<Row>();
  const anchorId = existingAnchor ? String(existingAnchor.id) : crypto.randomUUID();
  statements.push(
    rowStatement(
      "balance_anchors",
      anchorId,
      principal.owner,
      prepareFinancialData(
        "balance-anchors",
        {
          accountName: input.accountName,
          currency: input.currency,
          date: input.date,
          balanceCents: input.actualBalanceCents,
        },
        now,
        !existingAnchor,
        principal,
      ),
      "$GUARD",
      guardArgs,
      !!existingAnchor,
    ),
  );
  return {
    statements,
    data: {
      anchorId,
      transactionId,
      reconstructedBalanceCents,
      actualBalanceCents: input.actualBalanceCents,
      deltaCents,
      mode: input.mode,
    },
    status: 200 as const,
  };
}
