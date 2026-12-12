import { Button, LayerCard } from "@nocoo/basalt";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import { ArrowLeftRight, Calendar, Package, Repeat, X } from "@nocoo/basalt/icons";
import { useState } from "react";
import { SearchPicker, SectionTitle } from "@/components/shared/ui-primitives";
import type { DomainProduct, SerializedUnit } from "@/domain/types";
import { formatCurrencyFull } from "@/lib/chart-config";
import {
  describeStagedOperation,
  eligibleSwapTargets,
  findStagedOperation,
  type StagedOperation,
} from "@/lib/unit-commit-plan";

export function UnitOperationsPanel({
  unitId,
  currentProductId,
  currentProductName,
  units,
  products,
  operations,
  onStage,
  onUnstage,
  currentAvailableDate = null,
  currentOverride = null,
}: {
  unitId: string;
  currentProductId: string | null;
  currentProductName?: string | null;
  units: SerializedUnit[];
  products: DomainProduct[];
  operations: StagedOperation[];
  onStage: (op: StagedOperation) => void;
  onUnstage: (kind: StagedOperation["kind"]) => void;
  currentAvailableDate?: string | null;
  currentOverride?: string | null;
}) {
  const [panel, setPanel] = useState<"none" | "switch" | "swap" | "avail">("none");
  const [pendingProductId, setPendingProductId] = useState<string | null | undefined>(undefined);
  const [pnlInput, setPnlInput] = useState("");
  const [pendingDate, setPendingDate] = useState(currentOverride ?? currentAvailableDate ?? "");

  const stagedSwap = findStagedOperation(operations, "swap_unit_code");
  const stagedSwitch = findStagedOperation(operations, "switch_product");
  const stagedAvail = findStagedOperation(operations, "set_available_date");
  const currentProduct = products.find((p) => p.id === currentProductId) ?? null;
  const currentLabel = currentProduct?.name ?? (currentProductId ? currentProductName : null);
  const pendingProduct = products.find((p) => p.id === pendingProductId) ?? null;
  const swapTargets = eligibleSwapTargets(units, unitId);

  const confirmSwitch = () => {
    if (pendingProductId === undefined) return;
    const pnl = pnlInput.trim();
    onStage({
      kind: "switch_product",
      fromProductId: currentProductId,
      fromProductName: currentLabel ?? null,
      toProductId: pendingProductId,
      toProductName: pendingProduct?.name ?? null,
      pnl: pnl === "" ? null : Number(pnl),
    });
    setPanel("none");
    setPendingProductId(undefined);
    setPnlInput("");
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <SectionTitle icon={<Package className="size-3" />} label="当前产品" />
        <p className="text-basalt-sm">
          {currentProduct?.name ?? <span className="text-basalt-muted-foreground">未关联产品</span>}
        </p>
        {currentProduct?.channel && (
          <p className="text-basalt-xs text-basalt-muted-foreground">{currentProduct.channel}</p>
        )}
      </div>

      <div className="space-y-2">
        <SectionTitle icon={<Repeat className="size-3" />} label="操作" />
        <div className="flex flex-col gap-1.5">
          {(
            [
              ["switch", "切换投入产品", Repeat, stagedSwitch !== undefined],
              ["swap", "资金单元番号对换", ArrowLeftRight, stagedSwap !== undefined],
              ["avail", "编辑可用日期", Calendar, stagedAvail !== undefined],
            ] as const
          ).map(([id, label, Icon, disabled]) => (
            <Button
              key={id}
              type="button"
              variant="secondary"
              size="sm"
              className="justify-start"
              aria-expanded={panel === id}
              disabled={disabled}
              onClick={() => {
                if (id === "avail") setPendingDate(currentOverride ?? currentAvailableDate ?? "");
                setPanel((p) => (p === id ? "none" : id));
              }}
            >
              <Icon className="mr-1.5 size-3.5" />
              {label}
            </Button>
          ))}
        </div>

        {panel === "switch" && !stagedSwitch && (
          <LayerCard.Well className="space-y-2">
            <SearchPicker
              label="新产品"
              ariaLabel="选择新产品"
              placeholder={pendingProductId === undefined ? "选择产品..." : "取消关联"}
              searchPlaceholder="搜索产品..."
              emptyText="未找到产品"
              {...(currentProductId ? { clearLabel: "取消关联" } : {})}
              value={pendingProductId ?? ""}
              items={products
                .filter((p) => p.id !== currentProductId)
                .map((p) => ({ id: p.id, label: p.name, search: `${p.name} ${p.channel ?? ""}` }))}
              onChange={(v) => setPendingProductId(v || null)}
            />
            {currentProductId && (
              <div className="space-y-1">
                <Label htmlFor="switch-pnl" className="text-basalt-xs">
                  本次实现损益（可选）
                </Label>
                <Input
                  id="switch-pnl"
                  type="number"
                  step="0.01"
                  value={pnlInput}
                  onChange={(e) => setPnlInput(e.target.value)}
                  placeholder="如 500 或 -200"
                />
              </div>
            )}
            <Button
              type="button"
              size="sm"
              className="w-full"
              onClick={confirmSwitch}
              disabled={pendingProductId === undefined}
            >
              确认切换
            </Button>
          </LayerCard.Well>
        )}

        {panel === "swap" && !stagedSwap && (
          <LayerCard.Well className="space-y-2">
            <SearchPicker
              label="与哪个单元对换"
              ariaLabel="选择要对换番号的目标资金单元"
              placeholder="选择目标资金单元..."
              searchPlaceholder="搜索番号..."
              emptyText="没有可对换的单元"
              value=""
              items={swapTargets.map((u) => ({
                id: u.id,
                label: u.unitCode,
                sub: `${formatCurrencyFull(u.amount)} · ${u.productName ?? "未关联产品"}`,
                search: `${u.unitCode} ${u.productName ?? ""}`,
              }))}
              onChange={(targetId) => {
                const target = swapTargets.find((u) => u.id === targetId);
                if (!target) return;
                onStage({
                  kind: "swap_unit_code",
                  targetUnitId: target.id,
                  targetUnitCode: target.unitCode,
                });
                setPanel("none");
              }}
            />
          </LayerCard.Well>
        )}

        {panel === "avail" && !stagedAvail && (
          <LayerCard.Well className="space-y-2">
            <p className="text-basalt-xs text-basalt-muted-foreground">
              覆盖自动计算的解锁日，投入流水不变。
              {currentOverride
                ? ` 当前手动：${currentOverride}`
                : currentAvailableDate
                  ? ` 当前自动：${currentAvailableDate}`
                  : " 当前无法自动计算。"}
            </p>
            <Label htmlFor="available-date" className="text-basalt-xs">
              可用日期
            </Label>
            <Input
              id="available-date"
              type="date"
              value={pendingDate}
              onChange={(e) => setPendingDate(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              className="w-full"
              onClick={() => {
                if (!pendingDate) return;
                onStage({ kind: "set_available_date", availableDate: pendingDate });
                setPanel("none");
              }}
              disabled={!pendingDate || pendingDate === (currentOverride ?? "")}
            >
              确认覆盖
            </Button>
            {currentOverride && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => {
                  onStage({ kind: "set_available_date", availableDate: null });
                  setPanel("none");
                }}
              >
                恢复自动计算
              </Button>
            )}
          </LayerCard.Well>
        )}
      </div>

      {operations.length > 0 && (
        <div className="space-y-2">
          <SectionTitle icon={<Repeat className="size-3" />} label="待生效" />
          <ul className="space-y-1.5">
            {operations.map((op) => (
              <li
                key={op.kind}
                className="flex items-start gap-2 rounded-basalt-md border border-basalt-primary/30 bg-basalt-primary/10 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-basalt-xs font-medium">{describeStagedOperation(op)}</p>
                  {op.kind === "switch_product" && op.pnl != null && (
                    <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                      损益 {op.pnl}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={`撤销${describeStagedOperation(op)}`}
                  onClick={() => onUnstage(op.kind)}
                >
                  <X className="size-3" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
