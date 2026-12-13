import { Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { Label } from "@nocoo/basalt/components/label";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { toast } from "@nocoo/basalt/components/toast";
import { Check, Pencil, Plus, Trash2 } from "@nocoo/basalt/icons";
import { type FormEvent, useRef, useState, useTransition } from "react";
import { data, useLoaderData, useRevalidator } from "react-router";
import { createExpenseCategory, deleteExpenseCategory, updateExpenseCategory } from "@/app/actions";
import {
  chartTokenColor,
  FormActions,
  FormDialog,
  IconBtn,
  InputField,
  useRunAction,
} from "@/components/shared/ui-primitives";
import { FEATURE_PLAN_CALENDAR } from "@/lib/navigation";
import { CHART_TOKENS, chartVar } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";

export interface CategoryRow {
  version: number;
  id: string;
  name: string;
  colorToken: string;
  sortOrder: number;
}

export async function planCategoriesLoader() {
  if (!FEATURE_PLAN_CALENDAR)
    throw data({ message: "Page not found" }, { status: 404, statusText: "Not Found" });
  const [catRes, ruleRes] = await Promise.all([
    workerDbClient.listExpenseCategories(),
    workerDbClient.listRecurringExpenses(),
  ]);
  const usage: Record<string, number> = {};
  for (const r of ruleRes.rules)
    if (r.categoryId) usage[r.categoryId] = (usage[r.categoryId] ?? 0) + 1;
  return {
    categories: catRes.categories.map(({ id, version, name, colorToken, sortOrder }) => ({
      id,
      version,
      name,
      colorToken,
      sortOrder,
    })),
    usage,
  };
}

const COLS = 6;
const swatchNav = (cur: number, key: string, n: number): number | null =>
  ({
    ArrowRight: (cur + 1) % n,
    ArrowLeft: (cur - 1 + n) % n,
    ArrowDown: cur + COLS < n ? cur + COLS : cur % COLS,
    ArrowUp:
      cur >= COLS ? cur - COLS : Math.min(Math.floor((n - 1) / COLS) * COLS + (cur % COLS), n - 1),
    Home: 0,
    End: n - 1,
  })[key] ?? null;

function CategoryForm({
  initial,
  onSuccess,
  onCancel,
}: {
  initial?: CategoryRow;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(initial?.id);
  const [name, setName] = useState(initial?.name ?? "");
  const [colorToken, setColorToken] = useState(
    initial?.colorToken && CHART_TOKENS.includes(initial.colorToken)
      ? initial.colorToken
      : "chart-1",
  );
  const [sortOrder, setSortOrder] = useState(initial?.sortOrder ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIdx = Math.max(CHART_TOKENS.indexOf(colorToken), 0);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return void setError("请填写分类名");
    if (trimmed.length > 50) return void setError("分类名不能超过 50 字");
    if (!CHART_TOKENS.includes(colorToken)) return void setError("请选择颜色");
    setError(null);
    startTransition(async () => {
      const payload = { name: trimmed, colorToken, sortOrder };
      const res =
        isEdit && initial
          ? await updateExpenseCategory(initial.id, payload, initial.version)
          : await createExpenseCategory(payload);
      if (res.success) {
        toast.success(isEdit ? "分类已更新" : "分类已创建");
        onSuccess();
      } else {
        toast.danger(res.error);
        setError(res.error);
      }
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4"
      aria-label={isEdit ? "编辑分类" : "新建分类"}
    >
      <InputField
        id="category-name"
        label="分类名"
        name="name"
        error={error}
        maxLength={50}
        value={name}
        disabled={isPending}
        onChange={setName}
        placeholder="例如：房贷"
        autoFocus
      />
      <div className="space-y-2">
        <Label>颜色</Label>
        <div
          role="radiogroup"
          aria-label="选择分类颜色"
          aria-disabled={isPending || undefined}
          className={cn("grid grid-cols-6 gap-2", isPending && "pointer-events-none opacity-50")}
        >
          {CHART_TOKENS.map((token, idx) => {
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
                  const next = isPending ? null : swatchNav(idx, e.key, CHART_TOKENS.length);
                  if (next === null) return;
                  e.preventDefault();
                  refs.current[next]?.focus();
                  const target = CHART_TOKENS[next];
                  if (target) setColorToken(target);
                }}
                style={{ backgroundColor: chartVar(token) }}
                className={cn(
                  "size-8 rounded-basalt-md outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-basalt-ring focus-visible:ring-offset-2 focus-visible:ring-offset-basalt-background",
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
      <InputField
        id="category-sort"
        label="排序"
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        value={String(sortOrder)}
        disabled={isPending}
        onChange={(v) => {
          const n = Number(v);
          setSortOrder(Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0);
        }}
        inputClassName="w-24"
      />
      <FormActions
        align="start"
        onCancel={onCancel}
        pending={isPending}
        submitLabel={isEdit ? "保存" : "创建"}
      />
    </form>
  );
}

export default function PlanCategoriesPage() {
  const { categories, usage } = useLoaderData<typeof planCategoriesLoader>();
  const revalidator = useRevalidator();
  const [formModal, setFormModal] = useState<
    { mode: "create" } | { mode: "edit"; row: CategoryRow } | null
  >(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);
  const { isPending: deletePending, run } = useRunAction(() => revalidator.revalidate());

  const handleDelete = () => {
    if (deleting)
      run(
        () => deleteExpenseCategory(deleting.id, deleting.version),
        "分类已删除",
        () => setDeleting(null),
      );
  };

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title="分类"
        description="管理周期支出的分类与颜色标记"
        actions={
          <Button onClick={() => setFormModal({ mode: "create" })} data-testid="open-create">
            <Plus className="size-4" />
            新建分类
          </Button>
        }
      />

      {categories.length === 0 ? (
        <LayerCard data-testid="categories-empty">
          <LayerCard.Body className="py-10">
            <Empty
              title="还没有任何分类"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setFormModal({ mode: "create" })}
                >
                  <Plus className="size-4" />
                  创建第一个分类
                </Button>
              }
            />
          </LayerCard.Body>
        </LayerCard>
      ) : (
        <LayerCard>
          <ul aria-label="分类列表" className="divide-y divide-basalt-border">
            {categories.map((cat) => {
              const count = usage[cat.id] ?? 0;
              return (
                <li key={cat.id} data-category-id={cat.id} className="flex items-center gap-3 p-4">
                  <span
                    aria-hidden="true"
                    data-testid={`cat-color-${cat.id}`}
                    className="size-4 shrink-0 rounded-full"
                    style={{ backgroundColor: chartTokenColor(cat.colorToken) }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-basalt-sm font-medium">{cat.name}</p>
                    <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                      {count > 0 ? `${count} 条规则使用` : "未被规则使用"}
                    </p>
                  </div>
                  <IconBtn
                    icon={Pencil}
                    iconClassName="size-4"
                    label={`编辑 ${cat.name}`}
                    onClick={() => setFormModal({ mode: "edit", row: cat })}
                  />
                  <IconBtn
                    icon={Trash2}
                    iconClassName="size-4"
                    destructive
                    label={`删除 ${cat.name}`}
                    onClick={() => setDeleting(cat)}
                  />
                </li>
              );
            })}
          </ul>
        </LayerCard>
      )}

      <FormDialog
        open={formModal !== null}
        onOpenChange={(open) => !open && setFormModal(null)}
        title={formModal?.mode === "edit" ? "编辑分类" : "新建分类"}
        description={
          formModal?.mode === "edit"
            ? "修改名称、颜色或排序。"
            : "选择一个名称和颜色标记。颜色用于日历和列表的可视化。"
        }
      >
        {formModal && (
          <CategoryForm
            key={formModal.mode === "edit" ? formModal.row.id : "create"}
            {...(formModal.mode === "edit" ? { initial: formModal.row } : {})}
            onSuccess={() => {
              setFormModal(null);
              revalidator.revalidate();
            }}
            onCancel={() => setFormModal(null)}
          />
        )}
      </FormDialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !deletePending) setDeleting(null);
        }}
        title={deleting ? `删除分类「${deleting.name}」？` : "删除分类？"}
        description={
          deleting && (usage[deleting.id] ?? 0) > 0
            ? `${usage[deleting.id]} 条规则正在使用这个分类。删除后这些规则将变成「未分类」，规则本身不会被删除。`
            : "确认删除？此操作不可撤销。"
        }
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        loading={deletePending}
        onConfirm={handleDelete}
      />
    </div>
  );
}
