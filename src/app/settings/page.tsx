import { Button, Checkbox, ConfirmDialog, Input, Label, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { Link as BasaltLink } from "@nocoo/basalt/components/link";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { ScrollArea } from "@nocoo/basalt/components/scroll-area";
import { Slider } from "@nocoo/basalt/components/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import {
  AlertTriangle,
  type LucideIcon,
  RotateCcw,
  Save,
  Search,
  Settings,
  Shield,
  Target,
  TrendingUp,
  X,
} from "@nocoo/basalt/icons";
import { useId, useMemo, useState } from "react";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";

import { saveFinancialPreferences } from "@/app/actions";
import {
  FinancialSnapshotNotice,
  PageTitle,
  SectionCard,
  useRunAction,
} from "@/components/shared/ui-primitives";
import {
  clampMaxReturnRate,
  clampMinReturnRate,
  clampSavingsRate,
  getExpenseTypeDescription,
  getIncomeTypeDescription,
  getSavingsRateTone,
  toggleActiveIncomeCategory,
  toggleFixedExpenseCategory,
} from "@/domain/settings";
import { financeApi } from "@/lib/finance-api";
import { cn } from "@/lib/utils";
import { workerDbClient } from "@/lib/worker-db-client";

const collectCategoryNames = (
  summaries: Array<{
    categories: Array<{ secondary_category: string | null; tertiary_category: string }>;
  }>,
) => {
  const names = new Set<string>();
  for (const res of summaries) {
    for (const c of res.categories) {
      if (c.tertiary_category) names.add(c.tertiary_category);
      if (c.secondary_category) names.add(c.secondary_category);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b, "zh-CN"));
};

export async function settingsLoader() {
  const [metadata, pref] = await Promise.all([
    workerDbClient.getMetadata(),
    financeApi.getFinancialPreferences(),
  ]);
  const yearsCovered =
    metadata.years.length > 0
      ? [...metadata.years].sort((a, b) => b - a)
      : [new Date().getFullYear()];
  const [incomeSummaries, expenseSummaries] = await Promise.all([
    Promise.all(yearsCovered.map((y) => workerDbClient.getCategorySummary(y, undefined, "income"))),
    Promise.all(
      yearsCovered.map((y) => workerDbClient.getCategorySummary(y, undefined, "expense")),
    ),
  ]);
  return {
    preferences: pref.data,
    incomeCategories: collectCategoryNames(incomeSummaries),
    expenseCategories: collectCategoryNames(expenseSummaries),
    yearsCovered,
  };
}

const sameStringSet = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((v) => setB.has(v));
};

export default function SettingsPage() {
  const { preferences, incomeCategories, expenseCategories, yearsCovered } =
    useLoaderData<typeof settingsLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const selectionId = useId();
  const { isPending, run } = useRunAction(() => revalidator.revalidate());

  const activeTab = searchParams.get("tab") === "categories" ? "categories" : "assumptions";

  const [baseVersion, setBaseVersion] = useState(preferences.version);
  const pickForm = () => ({
    savingsRateTarget: preferences.savingsRateTarget,
    minReturnRate: preferences.minReturnRate,
    maxReturnRate: preferences.maxReturnRate,
    expectedReturnRate: preferences.expectedReturnRate,
    activeIncomeCategories: [...preferences.activeIncomeCategories],
    fixedExpenseCategories: [...preferences.fixedExpenseCategories],
  });
  const [form, setForm] = useState(pickForm);
  const [resetOpen, setResetOpen] = useState(false);

  const isDirty = useMemo(
    () =>
      form.savingsRateTarget !== preferences.savingsRateTarget ||
      form.minReturnRate !== preferences.minReturnRate ||
      form.maxReturnRate !== preferences.maxReturnRate ||
      form.expectedReturnRate !== preferences.expectedReturnRate ||
      !sameStringSet(form.activeIncomeCategories, preferences.activeIncomeCategories) ||
      !sameStringSet(form.fixedExpenseCategories, preferences.fixedExpenseCategories),
    [form, preferences],
  );

  const tone = getSavingsRateTone(form.savingsRateTarget);
  const lowPct = Math.min(Math.max((form.minReturnRate / 15) * 100, 0), 100);
  const highPct = Math.min(Math.max((form.maxReturnRate / 15) * 100, lowPct), 100);
  const expectedPct = Math.min(Math.max((form.expectedReturnRate / 15) * 100, 0), 100);

  const handleSave = () =>
    run(
      () =>
        saveFinancialPreferences(
          {
            savingsRateTarget: form.savingsRateTarget,
            minReturnRate: form.minReturnRate,
            maxReturnRate: form.maxReturnRate,
            expectedReturnRate: Number.isFinite(form.expectedReturnRate)
              ? form.expectedReturnRate
              : preferences.expectedReturnRate,
            activeIncomeCategories: form.activeIncomeCategories,
            fixedExpenseCategories: form.fixedExpenseCategories,
          },
          baseVersion,
        ),
      "财务设置已保存",
      () => setBaseVersion((v) => v + 1),
    );

  const handleTabChange = (nextTab: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (nextTab === "assumptions") next.delete("tab");
    else next.set("tab", nextTab);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <div className="space-y-basalt-layout">
      <FinancialSnapshotNotice
        changed={baseVersion !== preferences.version}
        onReset={() => {
          setForm(pickForm());
          setBaseVersion(preferences.version);
        }}
      />
      <PageHeader
        title={<PageTitle icon={Settings}>财务设置</PageTitle>}
        description="统一管理储蓄目标、收益率区间与收支分类口径，共用同一偏好配置版本。"
        actions={
          <div className="flex items-center gap-2">
            {isDirty && (
              <>
                <Badge tone="warning" variant="soft" className="whitespace-nowrap">
                  未保存更改
                </Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => setResetOpen(true)}
                >
                  <RotateCcw className="mr-1.5 size-3.5" />
                  放弃更改
                </Button>
              </>
            )}
            <Button
              type="button"
              size="sm"
              loading={isPending}
              disabled={!isDirty || isPending}
              onClick={handleSave}
            >
              <Save className="mr-1.5 size-4" />
              保存设置
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList>
          <TabsTrigger value="assumptions">财务假设</TabsTrigger>
          <TabsTrigger value="categories">
            收支分类
            <Badge variant="soft" className="ml-1.5 tabular-nums">
              {form.activeIncomeCategories.length + form.fixedExpenseCategories.length}
            </Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="assumptions" className="space-y-basalt-layout pt-4">
          <SectionCard
            icon={Target}
            iconClassName="text-current"
            title="目标储蓄率"
            description="用于财务概览、年度对比与财务健康评分的储蓄目标基准线"
            bodyClassName="space-y-4"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span id="savings-rate-label" className="text-basalt-sm leading-none font-medium">
                  目标储蓄率
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-display text-basalt-3xl font-bold text-basalt-primary tabular-nums">
                    {form.savingsRateTarget}%
                  </span>
                </div>
              </div>
              <Slider
                aria-labelledby="savings-rate-label"
                value={[form.savingsRateTarget]}
                onValueChange={([v]) =>
                  setForm((f) => ({ ...f, savingsRateTarget: clampSavingsRate(v ?? 0) }))
                }
                min={0}
                max={100}
                step={5}
                className="w-full"
              />
              <div className="flex justify-between text-basalt-xs text-basalt-muted-foreground tabular-nums">
                {["0%", "25%", "50%", "75%", "100%"].map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            </div>
            <p className="text-basalt-sm text-basalt-muted-foreground">
              建议储蓄率设置在 30%–70% 区间，当前评估：
              <span
                className={cn(
                  "ml-1 font-semibold",
                  tone === "ok"
                    ? "text-basalt-success"
                    : tone === "high"
                      ? "text-basalt-warning"
                      : "text-basalt-danger",
                )}
              >
                {tone === "low"
                  ? "偏低（储蓄缓冲不足）"
                  : tone === "high"
                    ? "偏高（注意生活质量）"
                    : "合理"}
              </span>
            </p>
          </SectionCard>

          <SectionCard
            icon={TrendingUp}
            iconClassName="text-current"
            title="收益率假设与风控区间"
            description="统一配置长期预期年化收益率与产品风控上下限；财务规划假设不代表投资承诺"
            bodyClassName="space-y-6"
          >
            <div className="grid gap-5 md:grid-cols-3">
              <RateControl
                id="min-return-rate"
                label="保底收益率 (%)"
                hint="低于此值标示收益偏低"
                value={form.minReturnRate}
                min={0}
                max={10}
                step={0.05}
                valueClassName="text-basalt-warning"
                onChange={(v) => setForm((f) => ({ ...f, minReturnRate: clampMinReturnRate(v) }))}
              />
              <RateControl
                id="expected-return-rate"
                label="预期年化收益率 (%)"
                hint="用于财务自由与复利测算"
                value={form.expectedReturnRate}
                min={0}
                max={15}
                inputMin={-100}
                inputMax={100}
                step={0.1}
                valueClassName="text-basalt-primary"
                onChange={(v) => setForm((f) => ({ ...f, expectedReturnRate: v }))}
              />
              <RateControl
                id="max-return-rate"
                label="风险收益率阈值 (%)"
                hint="高于此值标示高收益风险"
                value={form.maxReturnRate}
                min={0}
                max={15}
                step={0.1}
                valueClassName="text-basalt-danger"
                onChange={(v) => setForm((f) => ({ ...f, maxReturnRate: clampMaxReturnRate(v) }))}
              />
            </div>

            <LayerCard.Well className="space-y-3">
              <p className="text-basalt-sm font-medium">收益率区间与预期落点</p>
              <div className="relative flex h-6 overflow-hidden rounded-basalt-md">
                <div className="h-full bg-basalt-warning/30" style={{ width: `${lowPct}%` }} />
                <div
                  className="h-full bg-basalt-success/30"
                  style={{ width: `${Math.max(highPct - lowPct, 0)}%` }}
                />
                <div
                  className="h-full bg-basalt-danger/30"
                  style={{ width: `${Math.max(100 - highPct, 0)}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-basalt-warning"
                  style={{ left: `${lowPct}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-basalt-primary"
                  style={{ left: `${expectedPct}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-basalt-danger"
                  style={{ left: `${highPct}%` }}
                />
              </div>
              <div className="flex justify-between text-basalt-xs text-basalt-muted-foreground tabular-nums">
                <span>0%</span>
                <span>15%</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-basalt-xs tabular-nums sm:grid-cols-4">
                {(
                  [
                    ["bg-basalt-warning", `偏低：<${form.minReturnRate.toFixed(2)}%`],
                    [
                      "bg-basalt-success",
                      `合理：${form.minReturnRate.toFixed(2)}%–${form.maxReturnRate.toFixed(2)}%`,
                    ],
                    [
                      "bg-basalt-primary",
                      `预期：${Number.isFinite(form.expectedReturnRate) ? form.expectedReturnRate.toFixed(2) : "—"}%`,
                    ],
                    ["bg-basalt-danger", `偏高：>${form.maxReturnRate.toFixed(2)}%`],
                  ] as const
                ).map(([dot, text]) => (
                  <div key={dot} className="flex items-center gap-1.5">
                    <span className={`size-2 shrink-0 rounded-full ${dot}`} />
                    <span className="truncate">{text}</span>
                  </div>
                ))}
              </div>
            </LayerCard.Well>
          </SectionCard>
        </TabsContent>

        <TabsContent value="categories" className="space-y-basalt-layout pt-4">
          <LayerCard.Well className="text-basalt-xs text-basalt-muted-foreground">
            已汇总全历史 {yearsCovered.length} 个年份（{yearsCovered[yearsCovered.length - 1]}–
            {yearsCovered[0]}）的全部二级/三级分类。分析计算时按精确名称匹配交易的二级或三级分类。
          </LayerCard.Well>

          <CategoryGroupCard
            idPrefix={`${selectionId}-income`}
            icon={TrendingUp}
            accentClass="text-income"
            title="收入类型分类"
            description="勾选属于主动收入（需投入时间/劳动）的分类，其余收入默认归为被动收入"
            subLabel="主动收入分类"
            categories={incomeCategories}
            selected={form.activeIncomeCategories}
            onToggle={(c) =>
              setForm((f) => ({
                ...f,
                activeIncomeCategories: toggleActiveIncomeCategory(f.activeIncomeCategories, c),
              }))
            }
            onPruneOrphans={(orphans) =>
              setForm((f) => ({
                ...f,
                activeIncomeCategories: f.activeIncomeCategories.filter((c) => !orphans.has(c)),
              }))
            }
            notesTitle="收入类型说明"
            primaryNote={{ label: "主动收入", text: getIncomeTypeDescription(true) }}
            secondaryNote={{ label: "被动收入", text: getIncomeTypeDescription(false) }}
          />

          <CategoryGroupCard
            idPrefix={`${selectionId}-expense`}
            icon={Shield}
            accentClass="text-expense"
            title="支出类型分类"
            description="勾选属于固定支出（每月必须支付的刚性支出）的分类，其余支出默认归为弹性支出"
            subLabel="固定支出分类"
            categories={expenseCategories}
            selected={form.fixedExpenseCategories}
            onToggle={(c) =>
              setForm((f) => ({
                ...f,
                fixedExpenseCategories: toggleFixedExpenseCategory(f.fixedExpenseCategories, c),
              }))
            }
            onPruneOrphans={(orphans) =>
              setForm((f) => ({
                ...f,
                fixedExpenseCategories: f.fixedExpenseCategories.filter((c) => !orphans.has(c)),
              }))
            }
            notesTitle="支出类型说明"
            primaryNote={{ label: "固定支出", text: getExpenseTypeDescription(true) }}
            secondaryNote={{ label: "弹性支出", text: getExpenseTypeDescription(false) }}
          />
        </TabsContent>
      </Tabs>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-basalt-border pt-4 text-basalt-xs text-basalt-muted-foreground">
        <div className="flex flex-wrap items-center gap-4">
          <BasaltLink href="/accounts/settings">账户属性与余额锚点</BasaltLink>
        </div>
        <div className="flex items-center gap-4">
          <BasaltLink href="/terms">服务条款</BasaltLink>
          <BasaltLink href="/privacy">隐私政策</BasaltLink>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="放弃未保存更改"
        description="确定放弃当前对财务假设与收支分类的未保存修改，恢复到上次保存的配置吗？"
        confirmLabel="放弃更改"
        cancelLabel="继续编辑"
        onConfirm={() => {
          setForm(pickForm());
          setBaseVersion(preferences.version);
          setResetOpen(false);
        }}
      />
    </div>
  );
}

function RateControl({
  id,
  label,
  hint,
  value,
  min,
  max,
  inputMin = min,
  inputMax = max,
  step,
  valueClassName,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  inputMin?: number;
  inputMax?: number;
  step: number;
  valueClassName: string;
  onChange: (value: number) => void;
}) {
  const sliderVal = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <div className="flex items-center gap-1">
          <Input
            id={id}
            type="number"
            min={inputMin}
            max={inputMax}
            step={step}
            value={Number.isFinite(value) ? value : ""}
            onChange={(e) => {
              const next = e.target.valueAsNumber;
              onChange(Number.isFinite(next) ? next : 0);
            }}
            className={cn("h-8 w-20 text-right font-medium tabular-nums", valueClassName)}
          />
          <span className="text-basalt-xs text-basalt-muted-foreground">%</span>
        </div>
      </div>
      <Slider
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={[sliderVal]}
        onValueChange={([v]) => onChange(v ?? min)}
      />
      <div className="flex justify-between text-basalt-xs text-basalt-muted-foreground">
        <span>{min}%</span>
        <span>{hint}</span>
        <span>{max}%</span>
      </div>
    </div>
  );
}

function CategoryGroupCard({
  idPrefix,
  icon: Icon,
  accentClass,
  title,
  description,
  subLabel,
  categories,
  selected,
  onToggle,
  onPruneOrphans,
  notesTitle,
  primaryNote,
  secondaryNote,
}: {
  idPrefix: string;
  icon: LucideIcon;
  accentClass: string;
  title: string;
  description: string;
  subLabel: string;
  categories: string[];
  selected: string[];
  onToggle: (c: string) => void;
  onPruneOrphans: (orphans: Set<string>) => void;
  notesTitle: string;
  primaryNote: { label: string; text: string };
  secondaryNote: { label: string; text: string };
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const knownSet = useMemo(() => new Set(categories), [categories]);
  const orphans = useMemo(() => selected.filter((c) => !knownSet.has(c)), [selected, knownSet]);
  const visibleCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? categories.filter((c) => c.toLowerCase().includes(q)) : categories;
  }, [categories, query]);

  return (
    <SectionCard
      icon={Icon}
      iconClassName={`size-5 ${accentClass}`}
      title={title}
      description={description}
      bodyClassName="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-basalt-sm font-medium">{subLabel}</p>
          <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
            已选择 {selected.length} 项（全历史共 {categories.length} 个候选分类）
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "收起列表" : "选择分类"}
        </Button>
      </div>

      {orphans.length > 0 && (
        <LayerCard.Well className="flex flex-wrap items-center justify-between gap-2 border border-basalt-warning/40 bg-basalt-warning/10">
          <div className="flex items-center gap-2 text-basalt-xs text-basalt-warning">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>
              存在 {orphans.length} 个未出现在历史流水中的旧配置项：{orphans.join("、")}
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onPruneOrphans(new Set(orphans))}
          >
            清理失效项
          </Button>
        </LayerCard.Well>
      )}

      {open && (
        <LayerCard.Well className="space-y-3">
          <div className="relative max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-basalt-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索分类名称..."
              aria-label={`搜索${subLabel}`}
              className="h-8 pl-8 text-basalt-xs"
            />
          </div>
          <ScrollArea className="h-[240px] pr-4">
            <div className="grid grid-cols-2 gap-1.5 md:grid-cols-3">
              {visibleCategories.map((cat, i) => (
                <Label
                  key={cat}
                  htmlFor={`${idPrefix}-${i}`}
                  className="flex min-w-0 cursor-pointer items-center gap-2 rounded-basalt-sm p-1.5 font-normal hover:bg-basalt-muted/50"
                >
                  <Checkbox
                    id={`${idPrefix}-${i}`}
                    checked={selected.includes(cat)}
                    onCheckedChange={() => onToggle(cat)}
                  />
                  <span className="truncate">{cat}</span>
                </Label>
              ))}
            </div>
          </ScrollArea>
        </LayerCard.Well>
      )}

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((c) => {
            const isOrphan = !knownSet.has(c);
            return (
              <Badge
                key={c}
                variant="soft"
                tone={isOrphan ? "warning" : "neutral"}
                className="gap-1 whitespace-nowrap py-0.5 pr-0.5 pl-2.5"
              >
                <span>{c}</span>
                {isOrphan && <span className="text-basalt-xs opacity-80">(已失效)</span>}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`移除 ${c}`}
                  onClick={() => onToggle(c)}
                  className="ml-0.5 size-6 rounded-full p-0 opacity-75 hover:opacity-100"
                >
                  <X className="size-3.5" />
                </Button>
              </Badge>
            );
          })}
        </div>
      )}

      <div className="space-y-1 text-basalt-sm">
        <p className="font-medium">{notesTitle}</p>
        <ul className="space-y-1 pl-4 text-basalt-muted-foreground">
          <li>
            • <span className={`font-medium ${accentClass}`}>{primaryNote.label}</span>：
            {primaryNote.text}
          </li>
          <li>
            •{" "}
            <span className="font-medium text-basalt-muted-foreground">{secondaryNote.label}</span>
            ：{secondaryNote.text}
          </li>
        </ul>
      </div>
    </SectionCard>
  );
}
