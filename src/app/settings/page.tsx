import { Button, Field, Input, Label, LayerCard } from "@nocoo/basalt";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Slider } from "@nocoo/basalt/components/slider";
import { toast } from "@nocoo/basalt/components/toast";
import { Save, Settings, Target, TrendingUp } from "@nocoo/basalt/icons";
import { useState, useTransition } from "react";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { saveFinancialPreferences } from "@/app/actions/settings-actions";
import { FinancialSnapshotNotice } from "@/components/shared/financial-snapshot-notice";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import type { FinancialPreferences } from "@/domain/api-contract";
import { clampMaxReturnRate, clampMinReturnRate } from "@/domain/settings/return-rate";
import { clampSavingsRate, getSavingsRateTone } from "@/domain/settings/savings-rate";
import { financeApi } from "@/lib/finance-api";
import { cn } from "@/lib/utils";

export interface SettingsLoaderData {
  preferences: FinancialPreferences;
}

export async function settingsLoader(): Promise<SettingsLoaderData> {
  return { preferences: (await financeApi.getFinancialPreferences()).data };
}

export default function SettingsPage() {
  const { preferences } = useLoaderData<SettingsLoaderData>();
  const revalidator = useRevalidator();
  const [isPending, startTransition] = useTransition();
  const [baseVersion, setBaseVersion] = useState(preferences.version);
  const [form, setForm] = useState({
    savingsRateTarget: preferences.savingsRateTarget,
    minReturnRate: preferences.minReturnRate,
    maxReturnRate: preferences.maxReturnRate,
    expectedReturnRate: preferences.expectedReturnRate,
  });

  const tone = getSavingsRateTone(form.savingsRateTarget);
  const lowPct = Math.min(Math.max((form.minReturnRate / 15) * 100, 0), 100);
  const highPct = Math.min(Math.max((form.maxReturnRate / 15) * 100, lowPct), 100);

  const handleSave = () =>
    startTransition(async () => {
      const res = await saveFinancialPreferences(form, baseVersion);
      if (res.success) {
        toast.success("设置已保存");
        revalidator.revalidate();
      } else toast.danger(res.error);
    });

  return (
    <div className="space-y-basalt-layout">
      <FinancialSnapshotNotice
        changed={baseVersion !== preferences.version}
        onReset={() => {
          setForm({
            savingsRateTarget: preferences.savingsRateTarget,
            expectedReturnRate: preferences.expectedReturnRate,
            minReturnRate: preferences.minReturnRate,
            maxReturnRate: preferences.maxReturnRate,
          });
          setBaseVersion(preferences.version);
        }}
      />
      <PageHeader
        title={<PageTitle icon={Settings}>财务假设</PageTitle>}
        description="储蓄目标、收益率假设与收支分类；不包含身份、外观或密钥管理。"
      />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["/category-settings", "收支分类"],
            ["/account-types", "账户分类"],
            ["/balance-anchors", "余额锚点"],
          ] as const
        ).map(([to, label]) => (
          <Button key={to} variant="outline" asChild>
            <Link to={to}>{label}</Link>
          </Button>
        ))}
      </div>

      <SectionCard title="预期年化收益率" description="财务规划假设，不代表投资承诺。">
        <Field label="预期年化收益率 (%)" htmlFor="expected-return">
          <Input
            id="expected-return"
            type="number"
            min={-100}
            max={100}
            step={0.1}
            value={form.expectedReturnRate}
            onChange={(e) => setForm((f) => ({ ...f, expectedReturnRate: e.target.valueAsNumber }))}
          />
        </Field>
      </SectionCard>

      <SectionCard
        title={
          <>
            <Target className="size-4" />
            目标储蓄率
          </>
        }
        description="设置每月的储蓄目标比例"
        bodyClassName="space-y-4"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label>目标储蓄率</Label>
            <span className="font-display text-2xl font-bold text-basalt-primary tabular-nums">
              {form.savingsRateTarget}%
            </span>
          </div>
          <Slider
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
          建议储蓄率在 30%-70% 之间，当前设置：
          <span
            className={cn(
              "ml-1 font-semibold",
              tone === "high"
                ? "text-income"
                : tone === "ok"
                  ? "text-basalt-warning"
                  : "text-expense",
            )}
          >
            {tone === "low" ? "偏低" : tone === "high" ? "偏高" : "合理"}
          </span>
        </p>
      </SectionCard>

      <SectionCard
        title={
          <>
            <TrendingUp className="size-4" />
            收益率范围
          </>
        }
        description="设置理财产品收益率的合理范围，用于识别过低或过高的收益率"
        bodyClassName="space-y-6"
      >
        {(
          [
            [
              "保底收益率 (%)",
              form.minReturnRate,
              10,
              0.05,
              "text-basalt-warning",
              "低于此值显示警告",
              (v: number) => setForm((f) => ({ ...f, minReturnRate: clampMinReturnRate(v) })),
            ],
            [
              "风险收益率阈值 (%)",
              form.maxReturnRate,
              15,
              0.1,
              "text-basalt-destructive",
              "高于此值显示风险",
              (v: number) => setForm((f) => ({ ...f, maxReturnRate: clampMaxReturnRate(v) })),
            ],
          ] as const
        ).map(([label, val, max, step, cls, hint, set]) => (
          <div key={label} className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label>{label}</Label>
              <span className={cn("text-basalt-sm font-medium tabular-nums", cls)}>
                {val.toFixed(2)}%
              </span>
            </div>
            <Slider
              min={0}
              max={max}
              step={step}
              value={[val]}
              onValueChange={([v]) => set(v ?? 0)}
            />
            <div className="flex justify-between text-basalt-xs text-basalt-muted-foreground">
              <span>0%</span>
              <span>{hint}</span>
              <span>{max}%</span>
            </div>
          </div>
        ))}

        <LayerCard.Well className="space-y-3">
          <p className="text-basalt-sm font-medium">收益率范围可视化</p>
          <div className="relative flex h-6 overflow-hidden rounded-basalt-md">
            <div className="h-full bg-basalt-warning/30" style={{ width: `${lowPct}%` }} />
            <div
              className="h-full bg-basalt-success/30"
              style={{ width: `${Math.max(highPct - lowPct, 0)}%` }}
            />
            <div
              className="h-full bg-basalt-destructive/30"
              style={{ width: `${Math.max(100 - highPct, 0)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-basalt-warning"
              style={{ left: `${lowPct}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-basalt-destructive"
              style={{ left: `${highPct}%` }}
            />
          </div>
          <div className="flex justify-between text-basalt-xs text-basalt-muted-foreground tabular-nums">
            <span>0%</span>
            <span>15%</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-basalt-xs tabular-nums">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-basalt-warning" />
              <span>过低: &lt;{form.minReturnRate.toFixed(2)}%</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-basalt-success" />
              <span>
                正常: {form.minReturnRate.toFixed(2)}% - {form.maxReturnRate.toFixed(2)}%
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-basalt-destructive" />
              <span>风险: &gt;{form.maxReturnRate.toFixed(2)}%</span>
            </div>
          </div>
        </LayerCard.Well>
      </SectionCard>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={isPending}>
          <Save className="mr-2 size-4" />
          {isPending ? "保存中..." : "保存设置"}
        </Button>
      </div>
    </div>
  );
}
