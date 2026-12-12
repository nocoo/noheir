export interface Statement {
  sql: string;
  params: unknown[];
}

export interface ExpectedUnitSnapshot {
  unitCode: string;
  amountCents: number;
  productId: string | null;
  currency: string | null;
  status: string | null;
  strategy: string | null;
  tactics: string | null;
  startDate: string | null;
  endDate: string | null;
  note: string | null;
  availableDateOverride: string | null;
}

export interface CommitMetadata {
  unitCode?: string | undefined;
  amountCents?: number | undefined;
  currency?: string | undefined;
  status?: string | undefined;
  strategy?: string | undefined;
  tactics?: string | undefined;
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  unitNote?: string | null | undefined;
}

export type CommitOperation =
  | { kind: "swap_unit_code"; targetUnitId: string }
  | { kind: "switch_product"; toProductId: string | null; pnlCents?: number | null | undefined }
  | { kind: "set_available_date"; availableDate: string | null };

export interface SwapTarget {
  id: string;
  unitCode: string;
  productId: string | null;
  productName: string | null;
}

export interface ProductRef {
  id: string;
  name: string | null;
}

export interface BuildCommitInput {
  userId: string;
  unitId: string;
  expected: ExpectedUnitSnapshot;
  metadata?: CommitMetadata | undefined;
  operations: CommitOperation[];
  operationDate: string;
  today: string;
  commitNote?: string | null | undefined;
  swapTarget?: SwapTarget | undefined;
  fromProduct?: ProductRef | null | undefined;
  toProduct?: ProductRef | null | undefined;
  now: number;
  commitToken: string;
  newId: () => string;
}

const ARCHIVED = "已归档";

export function resolveEndDate(
  finalStatus: string | null,
  originalStatus: string | null,
  originalEndDate: string | null,
  today: string,
): string | null {
  if (finalStatus !== ARCHIVED) return null;
  return originalStatus !== ARCHIVED ? (originalEndDate ?? today) : originalEndDate;
}

function nullSafeEq(column: string, value: unknown, params: unknown[]): string {
  if (value == null) return `${column} IS NULL`;
  params.push(value);
  return `${column} = ?`;
}

const METADATA_DIFF_SPEC: ReadonlyArray<
  readonly [keyof CommitMetadata, keyof ExpectedUnitSnapshot, string, ((v: unknown) => unknown)?]
> = [
  ["unitCode", "unitCode", "编号"],
  ["amountCents", "amountCents", "金额", (v) => Number(v) / 100],
  ["currency", "currency", "币种"],
  ["status", "status", "状态"],
  ["strategy", "strategy", "策略"],
  ["tactics", "tactics", "战术"],
  ["startDate", "startDate", "开始日期"],
  ["unitNote", "note", "备注"],
];

export function describeMetadataChange(
  expected: ExpectedUnitSnapshot,
  metadata: CommitMetadata,
): string[] {
  const parts: string[] = [];
  for (const [metaKey, expKey, label, fmt] of METADATA_DIFF_SPEC) {
    const next = metadata[metaKey];
    const prev = expected[expKey];
    if (next !== undefined && next !== prev) {
      parts.push(`${label} ${fmt ? fmt(prev) : (prev ?? "∅")}→${fmt ? fmt(next) : (next ?? "∅")}`);
    }
  }
  return parts;
}

const composeNote = (context: string, commitNote?: string | null) => {
  const trimmed = commitNote?.trim();
  return trimmed ? `${context}\n${trimmed}` : context;
};

const CAS_NULLABLE_COLUMNS: ReadonlyArray<readonly [string, keyof ExpectedUnitSnapshot]> = [
  ["product_id", "productId"],
  ["currency", "currency"],
  ["status", "status"],
  ["strategy", "strategy"],
  ["tactics", "tactics"],
  ["start_date", "startDate"],
  ["end_date", "endDate"],
  ["note", "note"],
  ["available_date_override", "availableDateOverride"],
];

export function buildCommitStatements(input: BuildCommitInput): Statement[] {
  const {
    userId,
    unitId,
    expected,
    metadata,
    operations,
    operationDate,
    today,
    commitToken,
    commitNote,
    swapTarget,
    fromProduct,
    toProduct,
    now,
    newId,
  } = input;

  const swapOp = operations.find((o) => o.kind === "swap_unit_code");
  const switchOp = operations.find((o) => o.kind === "switch_product");
  const availOp = operations.find(
    (o): o is Extract<CommitOperation, { kind: "set_available_date" }> =>
      o.kind === "set_available_date" && o.availableDate !== expected.availableDateOverride,
  );

  const statements: Statement[] = [];
  const sets: string[] = [];
  const setParams: unknown[] = [];
  const set = (col: string, val: unknown) => {
    sets.push(`${col} = ?`);
    setParams.push(val);
  };

  const finalUnitCode = swapOp && swapTarget ? swapTarget.unitCode : metadata?.unitCode;
  const metaColumns: ReadonlyArray<readonly [string, unknown]> = [
    ["unit_code", finalUnitCode],
    ["amount_cents", metadata?.amountCents],
    ["currency", metadata?.currency],
    ["status", metadata?.status],
    ["strategy", metadata?.strategy],
    ["tactics", metadata?.tactics],
    ["start_date", metadata?.startDate],
    ["note", metadata?.unitNote],
  ];
  for (const [col, val] of metaColumns) if (val !== undefined) set(col, val);
  if (switchOp) set("product_id", switchOp.toProductId);
  if (availOp) set("available_date_override", availOp.availableDate);

  const finalStatus = metadata?.status ?? expected.status;
  set(
    "end_date",
    finalStatus === ARCHIVED && metadata?.endDate != null
      ? metadata.endDate
      : resolveEndDate(finalStatus, expected.status, expected.endDate, today),
  );
  set("commit_token", commitToken);
  set("updated_at", now);

  const whereParams: unknown[] = [unitId, userId, expected.unitCode, expected.amountCents];
  const where = ["id = ?", "user_id = ?", "unit_code = ?", "amount_cents = ?"];
  for (const [col, key] of CAS_NULLABLE_COLUMNS) {
    where.push(nullSafeEq(col, expected[key], whereParams));
  }
  if (swapOp && swapTarget) {
    const targetGuard = ["id = ?", "user_id = ?", "unit_code = ?"];
    whereParams.push(swapTarget.id, userId, swapTarget.unitCode);
    targetGuard.push(nullSafeEq("product_id", swapTarget.productId, whereParams));
    where.push(`EXISTS (SELECT 1 FROM capital_units WHERE ${targetGuard.join(" AND ")})`);
  }

  statements.push({
    sql: `UPDATE capital_units SET ${sets.join(", ")} WHERE ${where.join(" AND ")}`,
    params: [...setParams, ...whereParams],
  });

  // Guard every follow-up write on commit_token so a losing concurrent CAS writes zero rows
  const tokenGuard =
    "EXISTS (SELECT 1 FROM capital_units WHERE id = ? AND user_id = ? AND commit_token = ?)";
  const tokenParams = [unitId, userId, commitToken];

  if (swapOp && swapTarget) {
    statements.push({
      sql: `UPDATE capital_units SET unit_code = ?, updated_at = ? WHERE id = ? AND user_id = ? AND unit_code = ? AND ${tokenGuard}`,
      params: [expected.unitCode, now, swapTarget.id, userId, swapTarget.unitCode, ...tokenParams],
    });
  }

  const unitStatementCount = statements.length;
  const pushLog = (
    targetUnitId: string,
    productId: string | null,
    productName: string | null,
    operationType: string,
    amountCents: number,
    pnlCents: number | null,
    note: string,
  ) => {
    statements.push({
      sql: `INSERT INTO contribution_logs (id, user_id, unit_id, product_id, product_name, operation_type, amount_cents, pnl_cents, operation_date, source, note, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${tokenGuard}`,
      params: [
        newId(),
        userId,
        targetUnitId,
        productId,
        productName,
        operationType,
        amountCents,
        pnlCents,
        operationDate,
        "auto",
        note,
        now,
        now,
        ...tokenParams,
      ],
    });
  };

  if (swapOp && swapTarget) {
    const note = composeNote(`番号对换: ${expected.unitCode} ⇄ ${swapTarget.unitCode}`, commitNote);
    pushLog(unitId, expected.productId, fromProduct?.name ?? null, "adjust", 0, null, note);
    pushLog(swapTarget.id, swapTarget.productId, swapTarget.productName, "adjust", 0, null, note);
  }

  if (switchOp) {
    const amount = metadata?.amountCents ?? expected.amountCents;
    if (expected.productId) {
      pushLog(
        unitId,
        expected.productId,
        fromProduct?.name ?? null,
        "withdraw",
        -amount,
        switchOp.pnlCents ?? null,
        composeNote(`切换产品: 退出 ${fromProduct?.name ?? "未知产品"}`, commitNote),
      );
    }
    if (switchOp.toProductId) {
      pushLog(
        unitId,
        switchOp.toProductId,
        toProduct?.name ?? null,
        "invest",
        amount,
        null,
        composeNote(`切换产品: 投入 ${toProduct?.name ?? "未知产品"}`, commitNote),
      );
    }
  }

  if (availOp) {
    const note = composeNote(
      `可用日期覆盖: ${expected.availableDateOverride ?? "自动"}→${availOp.availableDate ?? "自动"}`,
      commitNote,
    );
    pushLog(
      unitId,
      switchOp ? switchOp.toProductId : expected.productId,
      switchOp ? (toProduct?.name ?? null) : (fromProduct?.name ?? null),
      "adjust",
      0,
      null,
      note,
    );
  }

  const metadataParts = metadata ? describeMetadataChange(expected, metadata) : [];
  if (metadataParts.length > 0) {
    pushLog(
      unitId,
      expected.productId,
      fromProduct?.name ?? null,
      "adjust",
      0,
      null,
      composeNote(`元数据修改: ${metadataParts.join(", ")}`, commitNote),
    );
  }

  if (statements.length === unitStatementCount && commitNote?.trim()) {
    pushLog(
      unitId,
      expected.productId,
      fromProduct?.name ?? null,
      "adjust",
      0,
      null,
      commitNote.trim(),
    );
  }

  return statements;
}
