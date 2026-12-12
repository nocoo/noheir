import {
  Button,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPalette,
  CommandPaletteTrigger,
  LayerCard,
} from "@nocoo/basalt";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import { ArrowLeftRight, Calendar, Package, Repeat, X } from "@nocoo/basalt/icons";
import { useState } from "react";
import { SectionTitle } from "@/components/capital/unit-panel-primitives";
import { UnitSwapPicker } from "@/components/capital/unit-swap-picker";
import type { DomainProduct, SerializedUnit } from "@/domain/types";
import {
  describeStagedOperation,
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
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [pendingProductId, setPendingProductId] = useState<string | null | undefined>(undefined);
  const [pnlInput, setPnlInput] = useState("");
  const [pendingDate, setPendingDate] = useState(currentOverride ?? currentAvailableDate ?? "");

  const stagedSwap = findStagedOperation(operations, "swap_unit_code");
  const stagedSwitch = findStagedOperation(operations, "switch_product");
  const stagedAvail = findStagedOperation(operations, "set_available_date");
  const currentProduct = products.find((p) => p.id === currentProductId) ?? null;
  const currentLabel = currentProduct?.name ?? (currentProductId ? currentProductName : null);
  const pendingProduct = products.find((p) => p.id === pendingProductId) ?? null;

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
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="justify-start"
            aria-expanded={panel === "switch"}
            onClick={() => setPanel((p) => (p === "switch" ? "none" : "switch"))}
            disabled={stagedSwitch !== undefined}
          >
            <Repeat className="mr-1.5 size-3.5" />
            切换投入产品
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="justify-start"
            aria-expanded={panel === "swap"}
            onClick={() => setPanel((p) => (p === "swap" ? "none" : "swap"))}
            disabled={stagedSwap !== undefined}
          >
            <ArrowLeftRight className="mr-1.5 size-3.5" />
            资金单元番号对换
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="justify-start"
            aria-expanded={panel === "avail"}
            onClick={() => {
              setPendingDate(currentOverride ?? currentAvailableDate ?? "");
              setPanel((p) => (p === "avail" ? "none" : "avail"));
            }}
            disabled={stagedAvail !== undefined}
          >
            <Calendar className="mr-1.5 size-3.5" />
            编辑可用日期
          </Button>
        </div>

        {panel === "switch" && !stagedSwitch && (
          <LayerCard.Well className="space-y-2">
            <Label className="text-basalt-xs">新产品</Label>
            <CommandPalette open={productPickerOpen} onOpenChange={setProductPickerOpen}>
              <CommandPaletteTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-label="选择新产品"
                  className="w-full justify-between font-normal"
                >
                  {pendingProductId === undefined
                    ? "选择产品..."
                    : (pendingProduct?.name ?? "取消关联")}
                </Button>
              </CommandPaletteTrigger>
              <CommandInput placeholder="搜索产品..." />
              <CommandList>
                <CommandEmpty>未找到产品</CommandEmpty>
                <CommandGroup>
                  {currentProductId && (
                    <CommandItem
                      value="__none__"
                      onSelect={() => {
                        setPendingProductId(null);
                        setProductPickerOpen(false);
                      }}
                    >
                      <span className="text-basalt-muted-foreground">取消关联</span>
                    </CommandItem>
                  )}
                  {products
                    .filter((p) => p.id !== currentProductId)
                    .map((p) => (
                      <CommandItem
                        key={p.id}
                        value={`${p.name} ${p.channel ?? ""}`}
                        onSelect={() => {
                          setPendingProductId(p.id);
                          setProductPickerOpen(false);
                        }}
                      >
                        {p.name}
                      </CommandItem>
                    ))}
                </CommandGroup>
              </CommandList>
            </CommandPalette>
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
            <Label className="text-basalt-xs">与哪个单元对换</Label>
            <UnitSwapPicker
              units={units}
              currentUnitId={unitId}
              selectedUnitId={null}
              onSelect={(target) => {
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
