import { Button } from "@nocoo/basalt";
import { Input } from "@nocoo/basalt/components/input";
import { Label } from "@nocoo/basalt/components/label";
import { toast } from "@nocoo/basalt/components/toast";
import * as React from "react";
import {
  createExpenseCategory,
  updateExpenseCategory,
} from "@/app/actions/expense-category-actions";
import { ColorTokenPicker } from "@/components/plan/color-token-picker";
import { CHART_TOKENS } from "@/lib/palette";

export interface CategoryFormInitial {
  version?: number;
  id?: string;
  name?: string;
  colorToken?: string;
  sortOrder?: number;
}

export function CategoryForm({
  initial,
  onSuccess,
  onCancel,
  defaultColorToken = "chart-1",
}: {
  initial?: CategoryFormInitial;
  onSuccess?: (result: { id?: string }) => void;
  onCancel?: () => void;
  defaultColorToken?: string;
}) {
  const isEdit = Boolean(initial?.id);
  const [name, setName] = React.useState(initial?.name ?? "");
  const [colorToken, setColorToken] = React.useState(
    initial?.colorToken && CHART_TOKENS.includes(initial.colorToken)
      ? initial.colorToken
      : defaultColorToken,
  );
  const [sortOrder, setSortOrder] = React.useState(initial?.sortOrder ?? 0);
  const [error, setError] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return void setError("请填写分类名");
    if (trimmed.length > 50) return void setError("分类名不能超过 50 字");
    if (!CHART_TOKENS.includes(colorToken)) return void setError("请选择颜色");
    setError(null);

    startTransition(async () => {
      const payload = { name: trimmed, colorToken, sortOrder };
      const res =
        isEdit && initial?.id
          ? await updateExpenseCategory(initial.id, payload, initial.version)
          : await createExpenseCategory(payload);
      if (res.success) {
        toast.success(isEdit ? "分类已更新" : "分类已创建");
        const id = isEdit ? initial?.id : (res.data as { id: string }).id;
        onSuccess?.(id ? { id } : {});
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
      className="space-y-5"
      aria-label={isEdit ? "编辑分类" : "新建分类"}
    >
      <div className="space-y-2">
        <Label htmlFor="category-name">分类名</Label>
        <Input
          id="category-name"
          name="name"
          maxLength={50}
          value={name}
          disabled={isPending}
          aria-invalid={error ? true : undefined}
          onChange={(e) => setName(e.target.value)}
          placeholder="例如：房贷"
          autoFocus
        />
        {error && (
          <p role="alert" className="text-basalt-xs text-basalt-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label>颜色</Label>
        <ColorTokenPicker
          value={colorToken}
          onChange={setColorToken}
          disabled={isPending}
          label="选择分类颜色"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="category-sort">排序</Label>
        <Input
          id="category-sort"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          value={String(sortOrder)}
          disabled={isPending}
          onChange={(e) => {
            const n = Number(e.target.value);
            setSortOrder(Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0);
          }}
          className="w-24"
        />
      </div>
      <div className="flex items-center gap-2 pt-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? "保存中..." : isEdit ? "保存" : "创建"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" disabled={isPending} onClick={onCancel}>
            取消
          </Button>
        )}
      </div>
    </form>
  );
}
