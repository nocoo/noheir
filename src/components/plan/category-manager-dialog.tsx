import { Button, ConfirmDialog } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import { Empty } from "@nocoo/basalt/components/empty";
import { toast } from "@nocoo/basalt/components/toast";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2 } from "@nocoo/basalt/icons";
import { type FormEvent, useRef, useState, useTransition } from "react";
import { createExpenseCategory, deleteExpenseCategory, updateExpenseCategory } from "@/app/actions";
import {
  chartTokenColor,
  FormActions,
  focusFirstInvalid,
  IconBtn,
  InputField,
} from "@/components/shared/ui-primitives";
import { chartVar, PLAN_COLOR_TOKENS } from "@/lib/palette";
import { cn } from "@/lib/utils";

export interface PlanCategoryItem {
  version: number;
  id: string;
  name: string;
  colorToken: string;
  sortOrder: number;
}

const SWATCH_COLS = 5;
const swatchNav = (cur: number, key: string, n: number): number | null =>
  ({
    ArrowRight: (cur + 1) % n,
    ArrowLeft: (cur - 1 + n) % n,
    ArrowDown: cur + SWATCH_COLS < n ? cur + SWATCH_COLS : cur % SWATCH_COLS,
    ArrowUp:
      cur >= SWATCH_COLS
        ? cur - SWATCH_COLS
        : Math.min(Math.floor((n - 1) / SWATCH_COLS) * SWATCH_COLS + (cur % SWATCH_COLS), n - 1),
    Home: 0,
    End: n - 1,
  })[key] ?? null;

function CategoryEditorForm({
  initial,
  defaultSortOrder,
  onSuccess,
  onCancel,
}: {
  initial?: PlanCategoryItem;
  defaultSortOrder: number;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(initial?.id);
  const [name, setName] = useState(initial?.name ?? "");
  const [colorToken, setColorToken] = useState<string>(
    initial?.colorToken && (PLAN_COLOR_TOKENS as readonly string[]).includes(initial.colorToken)
      ? initial.colorToken
      : PLAN_COLOR_TOKENS[0],
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tokens: readonly string[] = PLAN_COLOR_TOKENS;
  const selectedIdx = Math.max(tokens.indexOf(colorToken), 0);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("请填写分类名");
      focusFirstInvalid(formRef.current, ["plan-category-name"]);
      return;
    }
    if (trimmed.length > 50) {
      setError("分类名不能超过 50 字");
      focusFirstInvalid(formRef.current, ["plan-category-name"]);
      return;
    }
    setError(null);
    startTransition(async () => {
      const payload = {
        name: trimmed,
        colorToken,
        sortOrder: initial?.sortOrder ?? defaultSortOrder,
      };
      const res =
        isEdit && initial
          ? await updateExpenseCategory(initial.id, payload, initial.version)
          : await createExpenseCategory(payload);
      if (res.success) {
        toast.success(isEdit ? "分类已更新" : "分类已创建");
        onSuccess();
      } else {
        setError(res.error);
        focusFirstInvalid(formRef.current, ["plan-category-name"]);
      }
    });
  };

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-basalt-md border border-basalt-border bg-basalt-secondary/40 p-4"
      aria-label={isEdit ? "编辑分类" : "新建分类"}
    >
      <InputField
        id="plan-category-name"
        label="分类名"
        name="name"
        error={error}
        maxLength={50}
        value={name}
        disabled={isPending}
        onChange={setName}
        placeholder="例如：房贷、订阅服务"
        autoFocus
      />
      <div className="space-y-2">
        <span id="plan-category-color-label" className="text-basalt-sm font-medium">
          高对比色标
        </span>
        <div
          role="radiogroup"
          aria-labelledby="plan-category-color-label"
          aria-disabled={isPending || undefined}
          className={cn("grid grid-cols-5 gap-2", isPending && "pointer-events-none opacity-50")}
        >
          {tokens.map((token, idx) => {
            const selected = token === colorToken;
            return (
              // biome-ignore lint/a11y/useSemanticElements: styled swatch, not a native input radio
              <button
                key={token}
                ref={(el) => {
                  refs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={token}
                data-token={token}
                tabIndex={isPending ? -1 : idx === selectedIdx ? 0 : -1}
                disabled={isPending}
                onClick={() => setColorToken(token)}
                onKeyDown={(e) => {
                  const next = isPending ? null : swatchNav(idx, e.key, tokens.length);
                  if (next === null) return;
                  e.preventDefault();
                  refs.current[next]?.focus();
                  const target = tokens[next];
                  if (target) setColorToken(target);
                }}
                style={{ backgroundColor: chartVar(token) }}
                className={cn(
                  "basalt-focus h-8 w-full rounded-basalt-md transition-transform hover:scale-[1.03]",
                  selected &&
                    "ring-2 ring-basalt-foreground ring-offset-2 ring-offset-basalt-background",
                )}
              >
                {selected && <Check aria-hidden="true" className="mx-auto size-4 text-white" />}
              </button>
            );
          })}
        </div>
      </div>
      <FormActions
        align="start"
        onCancel={onCancel}
        pending={isPending}
        submitLabel={isEdit ? "保存分类" : "创建分类"}
      />
    </form>
  );
}

export function CategoryManagerDialog({
  open,
  onOpenChange,
  categories,
  usage,
  onMutated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: PlanCategoryItem[];
  usage: Record<string, number>;
  onMutated: () => void;
}) {
  const [editing, setEditing] = useState<
    { mode: "create" } | { mode: "edit"; row: PlanCategoryItem } | null
  >(null);
  const [deleting, setDeleting] = useState<PlanCategoryItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const sorted = [...categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"),
  );

  const moveCategory = (idx: number, delta: -1 | 1) => {
    const a = sorted[idx];
    const b = sorted[idx + delta];
    if (!a || !b) return;
    const orderA = a.sortOrder === b.sortOrder ? idx : a.sortOrder;
    const orderB = a.sortOrder === b.sortOrder ? idx + delta : b.sortOrder;
    setActionError(null);
    startTransition(async () => {
      const r1 = await updateExpenseCategory(
        a.id,
        { name: a.name, colorToken: a.colorToken, sortOrder: orderB },
        a.version,
      );
      if (!r1.success) {
        setActionError(r1.error);
        return;
      }
      const r2 = await updateExpenseCategory(
        b.id,
        { name: b.name, colorToken: b.colorToken, sortOrder: orderA },
        b.version,
      );
      if (r2.success) {
        toast.success("排序已更新");
        onMutated();
      } else {
        setActionError(r2.error);
      }
    });
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setEditing(null);
            setActionError(null);
          }
          onOpenChange(next);
        }}
      >
        <DialogContent size="lg" className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>管理周期支出分类</DialogTitle>
            <DialogDescription>
              维护分类名称、高对比色标与展示顺序；删除分类不会删除已关联的支出规则。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {actionError && (
              <p role="alert" className="text-basalt-sm text-basalt-danger-solid">
                {actionError}
              </p>
            )}
            {editing ? (
              <CategoryEditorForm
                key={editing.mode === "edit" ? editing.row.id : "create"}
                {...(editing.mode === "edit" ? { initial: editing.row } : {})}
                defaultSortOrder={sorted.length}
                onSuccess={() => {
                  setEditing(null);
                  onMutated();
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div className="flex justify-end">
                <Button size="sm" onClick={() => setEditing({ mode: "create" })}>
                  <Plus className="mr-1 size-4" />
                  新建分类
                </Button>
              </div>
            )}

            {sorted.length === 0 ? (
              <div className="py-6">
                <Empty size="sm" title="还没有任何分类" description="创建分类以便区分周期支出" />
              </div>
            ) : (
              <ul
                aria-label="分类列表"
                className="divide-y divide-basalt-border rounded-basalt-md border border-basalt-border"
              >
                {sorted.map((cat, idx) => {
                  const count = usage[cat.id] ?? 0;
                  return (
                    <li key={cat.id} className="flex items-center gap-2.5 px-3 py-2.5">
                      <span
                        aria-hidden="true"
                        className="size-3.5 shrink-0 rounded-full"
                        style={{ backgroundColor: chartTokenColor(cat.colorToken) }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-basalt-sm font-medium text-basalt-foreground">
                          {cat.name}
                        </p>
                      </div>
                      <Badge tone="neutral" variant="soft" className="tabular-nums">
                        {count} 规则
                      </Badge>
                      <div className="flex items-center">
                        <IconBtn
                          icon={ArrowUp}
                          label={`上移 ${cat.name}`}
                          disabled={isPending || idx === 0}
                          onClick={() => moveCategory(idx, -1)}
                        />
                        <IconBtn
                          icon={ArrowDown}
                          label={`下移 ${cat.name}`}
                          disabled={isPending || idx === sorted.length - 1}
                          onClick={() => moveCategory(idx, 1)}
                        />
                        <IconBtn
                          icon={Pencil}
                          label={`编辑 ${cat.name}`}
                          disabled={isPending}
                          onClick={() => setEditing({ mode: "edit", row: cat })}
                        />
                        <IconBtn
                          icon={Trash2}
                          destructive
                          label={`删除 ${cat.name}`}
                          disabled={isPending}
                          onClick={() => setDeleting(cat)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next && !isPending) setDeleting(null);
        }}
        title={deleting ? `删除分类「${deleting.name}」？` : "删除分类？"}
        description={
          deleting && (usage[deleting.id] ?? 0) > 0
            ? `${usage[deleting.id]} 条规则正在使用此分类。删除后这些规则将变为「未分类」，规则本身不会被删除。`
            : "确认删除？此操作不可撤销。"
        }
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        loading={isPending}
        onConfirm={() => {
          if (!deleting) return;
          const target = deleting;
          setActionError(null);
          startTransition(async () => {
            const res = await deleteExpenseCategory(target.id, target.version);
            if (res.success) {
              toast.success("分类已删除");
              setDeleting(null);
              onMutated();
            } else {
              setDeleting(null);
              setActionError(res.error);
            }
          });
        }}
      />
    </>
  );
}
