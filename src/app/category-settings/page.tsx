import { Button, Checkbox, Label, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { ScrollArea } from "@nocoo/basalt/components/scroll-area";
import { toast } from "@nocoo/basalt/components/toast";
import { type LucideIcon, Save, Shield, Tags, TrendingUp } from "@nocoo/basalt/icons";
import { useId, useState, useTransition } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import { saveFinancialPreferences } from "@/app/actions/settings-actions";
import { FinancialSnapshotNotice } from "@/components/shared/financial-snapshot-notice";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import {
  getExpenseTypeDescription,
  toggleFixedExpenseCategory,
} from "@/domain/settings/expense-categories";
import {
  getIncomeTypeDescription,
  toggleActiveIncomeCategory,
} from "@/domain/settings/income-categories";
import { financeApi } from "@/lib/finance-api";
import { workerDbClient } from "@/lib/worker-db-client";

export interface CategorySettingsLoaderData {
  incomeCategories: string[];
  version: number;
  expenseCategories: string[];
  activeIncomeCategories: string[];
  fixedExpenseCategories: string[];
}

const leafNames = (cats: Array<{ tertiary_category: string }>) =>
  [...new Set(cats.map((c) => c.tertiary_category).filter(Boolean))].sort();

export async function categorySettingsLoader(): Promise<CategorySettingsLoaderData> {
  const metadata = await workerDbClient.getMetadata();
  const year = [...metadata.years].sort((a, b) => b - a)[0] ?? new Date().getFullYear();
  const [inc, exp, pref] = await Promise.all([
    workerDbClient.getCategorySummary(year, undefined, "income"),
    workerDbClient.getCategorySummary(year, undefined, "expense"),
    financeApi.getFinancialPreferences(),
  ]);
  return {
    version: pref.data.version,
    incomeCategories: leafNames(inc.categories),
    expenseCategories: leafNames(exp.categories),
    activeIncomeCategories: pref.data.activeIncomeCategories,
    fixedExpenseCategories: pref.data.fixedExpenseCategories,
  };
}

export default function CategorySettingsPage() {
  const {
    incomeCategories,
    version,
    expenseCategories,
    activeIncomeCategories: initialActive,
    fixedExpenseCategories: initialFixed,
  } = useLoaderData<CategorySettingsLoaderData>();
  const revalidator = useRevalidator();
  const selectionId = useId();
  const [isPending, startTransition] = useTransition();
  const [baseVersion, setBaseVersion] = useState(version);
  const [activeIncome, setActiveIncome] = useState(initialActive);
  const [fixedExpense, setFixedExpense] = useState(initialFixed);

  const handleSave = () =>
    startTransition(async () => {
      const res = await saveFinancialPreferences(
        { activeIncomeCategories: activeIncome, fixedExpenseCategories: fixedExpense },
        baseVersion,
      );
      if (res.success) {
        toast.success("分类设置已保存");
        revalidator.revalidate();
      } else toast.danger(res.error);
    });

  return (
    <div className="space-y-basalt-layout">
      <FinancialSnapshotNotice
        changed={baseVersion !== version}
        onReset={() => {
          setActiveIncome(initialActive);
          setFixedExpense(initialFixed);
          setBaseVersion(version);
        }}
      />
      <PageHeader
        title={<PageTitle icon={Tags}>分类设置</PageTitle>}
        description="配置收入和支出分类的类型"
      />

      <CategoryGroupCard
        idPrefix={`${selectionId}-income`}
        icon={TrendingUp}
        accentClass="text-income"
        title="收入类型分类"
        description="设置哪些收入分类为主动收入（需付出时间/劳动），默认所有收入为被动收入"
        subLabel="主动收入分类"
        categories={incomeCategories}
        selected={activeIncome}
        onToggle={(c) => setActiveIncome((prev) => toggleActiveIncomeCategory(prev, c))}
        notesTitle="收入类型说明"
        primaryNote={{ label: "主动收入", text: getIncomeTypeDescription(true) }}
        secondaryNote={{ label: "被动收入", text: getIncomeTypeDescription(false) }}
      />
      <CategoryGroupCard
        idPrefix={`${selectionId}-expense`}
        icon={Shield}
        accentClass="text-expense"
        title="支出类型分类"
        description="设置哪些支出分类为固定支出（每个月必须支付的钱），默认所有支出为弹性支出"
        subLabel="固定支出分类"
        categories={expenseCategories}
        selected={fixedExpense}
        onToggle={(c) => setFixedExpense((prev) => toggleFixedExpenseCategory(prev, c))}
        notesTitle="支出类型说明"
        primaryNote={{ label: "固定支出", text: getExpenseTypeDescription(true) }}
        secondaryNote={{ label: "弹性支出", text: getExpenseTypeDescription(false) }}
      />

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={isPending}>
          <Save className="mr-2 size-4" />
          {isPending ? "保存中..." : "保存设置"}
        </Button>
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
  notesTitle: string;
  primaryNote: { label: string; text: string };
  secondaryNote: { label: string; text: string };
}) {
  const [open, setOpen] = useState(false);
  return (
    <SectionCard
      title={
        <>
          <Icon className={`size-5 ${accentClass}`} />
          {title}
        </>
      }
      description={description}
      bodyClassName="space-y-4"
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-basalt-sm font-medium">{subLabel}</p>
          <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
            已选择 {selected.length} / {categories.length} 个分类
          </p>
        </div>
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "收起" : "选择分类"}
        </Button>
      </div>
      {open && (
        <LayerCard.Well>
          <ScrollArea className="h-[250px] pr-4">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
              {categories.map((cat, i) => (
                <Label
                  key={cat}
                  htmlFor={`${idPrefix}-${i}`}
                  className="flex min-w-0 items-center gap-2 p-2 font-normal"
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
        <div className="flex flex-wrap gap-2">
          {selected.slice(0, 8).map((c) => (
            <Badge key={c} variant="solid" className="gap-1">
              <Icon className="size-3" />
              {c}
            </Badge>
          ))}
          {selected.length > 8 && <Badge variant="soft">+{selected.length - 8} 更多</Badge>}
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
