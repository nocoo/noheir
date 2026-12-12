import { Button } from "@nocoo/basalt";
import { DialogDescription, DialogHeader, DialogTitle } from "@nocoo/basalt/components/dialog";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { Separator } from "@nocoo/basalt/components/separator";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { toast } from "@nocoo/basalt/components/toast";
import { Info } from "@nocoo/basalt/icons";
import { useCallback, useEffect, useState, useTransition } from "react";
import { commitUnit, listUnitContributionLogs } from "@/app/actions/contribution-log-actions";
import { InvestmentTimeline } from "@/components/capital/investment-timeline";
import { UnitLogTimeline } from "@/components/capital/unit-log-timeline";
import { UnitOperationsPanel } from "@/components/capital/unit-operations-panel";
import { SectionTitle } from "@/components/capital/unit-panel-primitives";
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

interface UnitCommitDialogProps {
  unit: SerializedUnit;
  products: DomainProduct[];
  units: SerializedUnit[];
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function UnitCommitDialog({
  unit,
  products,
  units,
  onOpenChange,
  onSuccess,
}: UnitCommitDialogProps) {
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
    } else {
      toast.danger(res.error);
    }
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
      } else {
        toast.danger(res.error);
      }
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
              <div className="space-y-1.5">
                <Label htmlFor="unitCode" className="text-basalt-xs">
                  编号
                </Label>
                <Input
                  id="unitCode"
                  value={form.unitCode}
                  onChange={(e) => set("unitCode", e.target.value)}
                  disabled={codeLocked}
                />
                {codeLocked && (
                  <p className="text-basalt-xs text-basalt-muted-foreground">
                    已暂存番号对换，编号不可手改
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="amount" className="text-basalt-xs">
                  金额
                </Label>
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.amount}
                  onChange={(e) => set("amount", e.target.value)}
                  disabled={amountLocked}
                />
                {amountLocked && (
                  <p className="text-basalt-xs text-basalt-muted-foreground">
                    已暂存产品切换，金额不可同时改
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <SelectRow
                  label="币种"
                  value={form.currency}
                  options={CURRENCIES}
                  onChange={(v) => set("currency", v)}
                />
                <SelectRow
                  label="状态"
                  value={form.status}
                  options={UNIT_STATUSES}
                  onChange={(v) => set("status", v)}
                />
              </div>
              <SelectRow
                label="策略"
                value={form.strategy}
                options={STRATEGIES}
                onChange={(v) => set("strategy", v)}
              />
              <SelectRow
                label="战术"
                value={form.tactics}
                options={TACTICS}
                onChange={(v) => set("tactics", v)}
              />
              <div className="space-y-1.5">
                <Label htmlFor="startDate" className="text-basalt-xs">
                  开始日期
                </Label>
                <Input
                  id="startDate"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => set("startDate", e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="unitNote" className="text-basalt-xs">
                  单元备注
                </Label>
                <Textarea
                  id="unitNote"
                  value={form.unitNote}
                  onChange={(e) => set("unitNote", e.target.value)}
                  placeholder="长期保留的说明"
                  rows={2}
                  className="resize-none text-basalt-sm"
                />
              </div>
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
                timelineProduct.lockPeriodDays != null &&
                timelineProduct.lockPeriodDays > 0 && (
                  <div className="space-y-2">
                    <SectionTitle icon={<Info className="size-3" />} label="投资时间线" />
                    <InvestmentTimeline
                      latestInvestDate={timelineInvestDate}
                      lockPeriodDays={timelineProduct.lockPeriodDays}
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
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="commitNote" className="text-basalt-xs">
                本次变更备注
              </Label>
              <Input
                id="commitNote"
                value={commitNote}
                onChange={(e) => setCommitNote(e.target.value)}
                placeholder="为什么做这次变更（会写入日志）"
              />
            </div>
            <div className="w-full space-y-1.5 sm:w-44">
              <Label htmlFor="operationDate" className="text-basalt-xs">
                操作日期
              </Label>
              <Input
                id="operationDate"
                type="date"
                value={operationDate}
                onChange={(e) => setOperationDate(e.target.value)}
              />
            </div>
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

function SelectRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-basalt-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt} value={opt}>
              {opt}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
