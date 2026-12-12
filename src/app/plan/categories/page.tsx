import { Button, ConfirmDialog, DialogClose, LayerCard } from "@nocoo/basalt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@nocoo/basalt/components/dialog";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { toast } from "@nocoo/basalt/components/toast";
import { Pencil, Plus, Trash2, XIcon } from "@nocoo/basalt/icons";
import { useState } from "react";
import { data, useLoaderData, useRevalidator } from "react-router";
import { deleteExpenseCategory } from "@/app/actions/expense-category-actions";
import { CategoryForm } from "@/components/plan/category-form";
import { chartTokenColor } from "@/components/shared/ui-primitives";
import { FEATURE_PLAN_CALENDAR } from "@/lib/navigation";
import { workerDbClient } from "@/lib/worker-db-client";

export interface CategoryRow {
  version: number;
  id: string;
  name: string;
  colorToken: string;
  sortOrder: number;
}
export interface PlanCategoriesLoaderData {
  categories: CategoryRow[];
  usage: Record<string, number>;
}

export async function planCategoriesLoader(): Promise<PlanCategoriesLoaderData> {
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

export default function PlanCategoriesPage() {
  const { categories, usage } = useLoaderData<PlanCategoriesLoaderData>();
  const revalidator = useRevalidator();
  const [formModal, setFormModal] = useState<
    { mode: "create" } | { mode: "edit"; row: CategoryRow } | null
  >(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const handleDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    try {
      const res = await deleteExpenseCategory(deleting.id, deleting.version);
      if (res.success) {
        toast.success("分类已删除");
        setDeleting(null);
        revalidator.revalidate();
      } else toast.danger(res.error);
    } finally {
      setDeletePending(false);
    }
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`编辑 ${cat.name}`}
                    onClick={() => setFormModal({ mode: "edit", row: cat })}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`删除 ${cat.name}`}
                    onClick={() => setDeleting(cat)}
                    className="text-basalt-destructive hover:text-basalt-destructive"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        </LayerCard>
      )}

      <Dialog open={formModal !== null} onOpenChange={(open) => !open && setFormModal(null)}>
        <DialogContent size="lg" className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="pr-8">
              {formModal?.mode === "edit" ? "编辑分类" : "新建分类"}
            </DialogTitle>
            <DialogDescription>
              {formModal?.mode === "edit"
                ? "修改名称、颜色或排序。"
                : "选择一个名称和颜色标记。颜色用于日历和列表的可视化。"}
            </DialogDescription>
          </DialogHeader>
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
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 top-2"
              aria-label="Close"
            >
              <XIcon aria-hidden="true" />
            </Button>
          </DialogClose>
        </DialogContent>
      </Dialog>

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
