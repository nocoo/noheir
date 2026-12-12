import { Button } from "@nocoo/basalt";
import { DialogDescription, DialogHeader, DialogTitle } from "@nocoo/basalt/components/dialog";
import { Input } from "@nocoo/basalt/components/input";
import { Separator } from "@nocoo/basalt/components/separator";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { Info } from "@nocoo/basalt/icons";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { commitUnit, listUnitContributionLogs } from "@/app/actions";
import { UnitLogTimeline } from "@/components/capital/unit-log-timeline";
import { UnitOperationsPanel } from "@/components/capital/unit-operations-panel";
import { Field, SectionTitle, SelectField } from "@/components/shared/ui-primitives";
import type {
  DomainContributionLog,
  DomainProduct,
  ExpectedUnitSnapshot,
  SerializedUnit,
} from "@/domain/types";
import { CURRENCIES, STRATEGIES, TACTICS, UNIT_STATUSES } from "@/lib/capital-enums";
import { getLocalDateString } from "@/lib/local-date";
import {
  buildCommitPayload,
  findStagedOperation,
  formSnapshotFromExpected,
  isAmountLocked,
  isUnitCodeLocked,
  resolveTimelineInvestDate,
  resolveUnlockOverride,
  type StagedOperation,
  stageOperation,
  type UnitFormSnapshot,
  unstageOperation,
} from "@/lib/unit-commit-plan";

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);
const fmtShortDate = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;

function InvestmentTimeline({
  latestInvestDate,
  lockPeriodDays,
  openDays,
  cycleDays,
}: {
  latestInvestDate: string;
  lockPeriodDays: number;
  openDays?: number | null;
  cycleDays?: number | null;
}) {
  const { segments, today, start, end } = useMemo(() => {
    const invest = new Date(`${latestInvestDate.slice(0, 10)}T00:00:00Z`);
    const unlock = addDays(invest, lockPeriodDays);
    const now = new Date(`${getLocalDateString()}T00:00:00Z`);
    const segs: { label: string; startDate: Date; endDate: Date; type: "locked" | "open" }[] = [
      { label: "初始锁定", startDate: invest, endDate: unlock, type: "locked" },
    ];
    if (openDays != null && cycleDays != null && openDays > 0 && cycleDays > 0) {
      let cursor = unlock;
      for (let i = 0; i < 3; i++) {
        const openEnd = addDays(cursor, openDays);
        const lockEnd = addDays(openEnd, cycleDays - openDays);
        segs.push(
          { label: `开放${i + 1}`, startDate: cursor, endDate: openEnd, type: "open" },
          { label: `锁定${i + 1}`, startDate: openEnd, endDate: lockEnd, type: "locked" },
        );
        cursor = lockEnd;
      }
    } else {
      segs.push({ label: "可用", startDate: unlock, endDate: addDays(unlock, 90), type: "open" });
    }
    return {
      segments: segs,
      today: now,
      start: segs[0]?.startDate ?? now,
      end: segs[segs.length - 1]?.endDate ?? now,
    };
  }, [latestInvestDate, lockPeriodDays, openDays, cycleDays]);

  const totalMs = end.getTime() - start.getTime();
  if (totalMs <= 0) return null;
  const todayOffset = ((today.getTime() - start.getTime()) / totalMs) * 100;
  const showToday = todayOffset >= 0 && todayOffset <= 100;

  return (
    <div className="space-y-2">
      <div className="relative flex h-6 overflow-hidden rounded-basalt-md">
        {segments.map((seg) => {
          const width = ((seg.endDate.getTime() - seg.startDate.getTime()) / totalMs) * 100;
          if (width <= 0) return null;
          return (
            <div
              key={`${seg.type}-${seg.startDate.getTime()}`}
              className={
                seg.type === "locked"
                  ? "flex items-center justify-center bg-basalt-destructive/20 text-basalt-destructive"
                  : "flex items-center justify-center bg-basalt-success/20 text-basalt-success"
              }
              style={{ width: `${width}%` }}
              title={`${seg.label}: ${fmtShortDate(seg.startDate)} - ${fmtShortDate(seg.endDate)}`}
            >
              {width > 8 && (
                <span className="truncate px-1 text-basalt-sm font-medium">{seg.label}</span>
              )}
            </div>
          );
        })}
        {showToday && (
          <div
            className="absolute top-0 h-full w-px border-l-2 border-dashed border-basalt-foreground/60"
            style={{ left: `${todayOffset}%` }}
          />
        )}
      </div>
      <div className="relative h-4 text-basalt-sm text-basalt-muted-foreground tabular-nums">
        <span className="absolute left-0">{fmtShortDate(start)}</span>
        {showToday && (
          <span
            className="absolute -translate-x-1/2 font-medium text-basalt-foreground"
            style={{ left: `${todayOffset}%` }}
          >
            今天
          </span>
        )}
        <span className="absolute right-0">{fmtShortDate(end)}</span>
      </div>
    </div>
  );
}

export function UnitCommitDialog({
  unit,
  products,
  units,
  onOpenChange,
  onSuccess,
}: {
  unit: SerializedUnit;
  products: DomainProduct[];
  units: SerializedUnit[];
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
  const [snapshot, setSnapshot] = useState<{
    version: number | undefined;
    expected: ExpectedUnitSnapshot | null;
    initial: UnitFormSnapshot | null;
    productName: string | null;
    availableDate: string | null;
    latestInvestDate: string | null;
  }>({
    version: undefined,
    expected: null,
    initial: null,
    productName: null,
    availableDate: null,
    latestInvestDate: null,
  });

  const [form, setForm] = useState({
    unitCode: "",
    amount: "",
    currency: "CNY",
    status: "已成立",
    strategy: "",
    tactics: "",
    startDate: "",
    unitNote: "",
  });
  const [operations, setOperations] = useState<StagedOperation[]>([]);
  const [commitNote, setCommitNote] = useState("");
  const [operationDate, setOperationDate] = useState(getLocalDateString);
  const [logs, setLogs] = useState<DomainContributionLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const loadAll = useCallback(async () => {
    setLoading(true);
    const res = await listUnitContributionLogs(unit.id);
    if (res.success) {
      const initial = formSnapshotFromExpected(res.data.expected);
      setLogs(res.data.logs);
      setSnapshot({
        version: res.data.version,
        expected: res.data.expected,
        initial,
        productName: res.data.currentProductName,
        availableDate: res.data.availableDate,
        latestInvestDate: res.data.latestInvestDate,
      });
      setForm({
        unitCode: initial.unitCode,
        amount: String(initial.amount),
        currency: initial.currency,
        status: initial.status,
        strategy: initial.strategy,
        tactics: initial.tactics,
        startDate: initial.startDate ?? "",
        unitNote: initial.note ?? "",
      });
    } else toast.danger(res.error);
    setLoading(false);
  }, [unit.id]);

  const refreshLogs = useCallback(async () => {
    const res = await listUnitContributionLogs(unit.id);
    if (res.success) setLogs(res.data.logs);
    else toast.danger(res.error);
  }, [unit.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const codeLocked = isUnitCodeLocked(operations);
  const amountLocked = isAmountLocked(operations);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot.expected || !snapshot.initial) return void toast.danger("单元数据尚未加载完成");
    if (!form.unitCode.trim()) return void toast.danger("请输入单位编号");
    if (!form.amount || Number(form.amount) < 0) return void toast.danger("请输入有效金额");
    const payload = buildCommitPayload({
      expected: snapshot.expected,
      initial: snapshot.initial,
      current: {
        unitCode: form.unitCode.trim(),
        amount: Number(form.amount),
        currency: form.currency,
        status: form.status,
        strategy: form.strategy,
        tactics: form.tactics,
        startDate: form.startDate || null,
        note: form.unitNote.trim() || null,
      },
      operations,
      commitNote,
      operationDate: operationDate || null,
    });
    if (!payload) return void toast.info("没有需要保存的变更");

    startTransition(async () => {
      const res = await commitUnit(unit.id, payload, snapshot.version);
      if (res.success) {
        toast.success("已保存");
        onSuccess();
        onOpenChange(false);
      } else toast.danger(res.error);
    });
  };

  const selectedProduct = products.find((p) => p.id === snapshot.expected?.productId) ?? null;
  const stagedSwitch = findStagedOperation(operations, "switch_product");
  const timelineProduct =
    stagedSwitch === undefined
      ? selectedProduct
      : stagedSwitch.toProductId
        ? (products.find((p) => p.id === stagedSwitch.toProductId) ?? null)
        : null;
  const unlockOverride = resolveUnlockOverride(
    findStagedOperation(operations, "set_available_date"),
    snapshot.expected?.availableDateOverride ?? null,
  );
  const timelineInvestDate = resolveTimelineInvestDate({
    unlockOverride,
    lockPeriodDays: timelineProduct?.lockPeriodDays ?? null,
    stagedSwitch: stagedSwitch !== undefined,
    operationDate,
    latestInvestDate: snapshot.latestInvestDate,
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">编辑资本单位 · {unit.unitCode}</DialogTitle>
        <DialogDescription>
          修改基础信息、执行操作，并为本次变更留下一条备注。保存时一并生效。
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset disabled={loading} className="space-y-4 disabled:opacity-60">
          <div className="grid items-stretch gap-6 lg:grid-cols-3">
            <div className="space-y-3.5">
              <SectionTitle icon={<Info className="size-3" />} label="基础信息" />
              <Field
                label="编号"
                htmlFor="unitCode"
                hint={codeLocked ? "已暂存番号对换，编号不可手改" : undefined}
              >
                <Input
                  id="unitCode"
                  value={form.unitCode}
                  onChange={(e) => set("unitCode", e.target.value)}
                  disabled={codeLocked}
                />
              </Field>
              <Field
                label="金额"
                htmlFor="amount"
                hint={amountLocked ? "已暂存产品切换，金额不可同时改" : undefined}
              >
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.amount}
                  onChange={(e) => set("amount", e.target.value)}
                  disabled={amountLocked}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <SelectField
                  label="币种"
                  ariaLabel="币种"
                  value={form.currency}
                  options={CURRENCIES}
                  onChange={(v) => set("currency", v)}
                />
                <SelectField
                  label="状态"
                  ariaLabel="状态"
                  value={form.status}
                  options={UNIT_STATUSES}
                  onChange={(v) => set("status", v)}
                />
              </div>
              <SelectField
                label="策略"
                ariaLabel="策略"
                value={form.strategy}
                options={STRATEGIES}
                onChange={(v) => set("strategy", v)}
              />
              <SelectField
                label="战术"
                ariaLabel="战术"
                value={form.tactics}
                options={TACTICS}
                onChange={(v) => set("tactics", v)}
              />
              <Field label="开始日期" htmlFor="startDate">
                <Input
                  id="startDate"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => set("startDate", e.target.value)}
                />
              </Field>
              <Field label="单元备注" htmlFor="unitNote">
                <Textarea
                  id="unitNote"
                  value={form.unitNote}
                  onChange={(e) => set("unitNote", e.target.value)}
                  placeholder="长期保留的说明"
                  rows={2}
                  className="resize-none text-basalt-sm"
                />
              </Field>
            </div>

            <div className="space-y-4">
              <UnitOperationsPanel
                unitId={unit.id}
                currentProductId={snapshot.expected?.productId ?? null}
                currentProductName={snapshot.productName}
                units={units}
                products={products}
                operations={operations}
                onStage={(op) => setOperations((prev) => stageOperation(prev, op))}
                onUnstage={(kind) => setOperations((prev) => unstageOperation(prev, kind))}
                currentAvailableDate={snapshot.availableDate}
                currentOverride={snapshot.expected?.availableDateOverride ?? null}
              />
              {timelineProduct &&
                timelineInvestDate &&
                (timelineProduct.lockPeriodDays ?? 0) > 0 && (
                  <div className="space-y-2">
                    <SectionTitle icon={<Info className="size-3" />} label="投资时间线" />
                    <InvestmentTimeline
                      latestInvestDate={timelineInvestDate}
                      lockPeriodDays={timelineProduct.lockPeriodDays as number}
                      openDays={timelineProduct.openDays}
                      cycleDays={timelineProduct.cycleDays}
                    />
                  </div>
                )}
            </div>

            <div className="relative">
              <div className="lg:absolute lg:inset-0">
                <UnitLogTimeline logs={logs} loading={loading} onRefresh={refreshLogs} />
              </div>
            </div>
          </div>

          <Separator />

          <div className="flex flex-col gap-3 sm:flex-row">
            <Field label="本次变更备注" htmlFor="commitNote" className="flex-1">
              <Input
                id="commitNote"
                value={commitNote}
                onChange={(e) => setCommitNote(e.target.value)}
                placeholder="为什么做这次变更（会写入日志）"
              />
            </Field>
            <Field label="操作日期" htmlFor="operationDate" className="w-full sm:w-44">
              <Input
                id="operationDate"
                type="date"
                value={operationDate}
                onChange={(e) => setOperationDate(e.target.value)}
              />
            </Field>
          </div>
        </fieldset>

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            取消
          </Button>
          <Button type="submit" disabled={isPending || !snapshot.expected || loading}>
            {isPending ? "保存中..." : "保存"}
          </Button>
        </div>
      </form>
    </>
  );
}
