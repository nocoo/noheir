import { Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { AlertTriangle, CheckCircle, Info, Shield } from "@nocoo/basalt/icons";
import { useLoaderData } from "react-router";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";
import { workerDbClient } from "@/lib/worker-db-client";

export async function qualityLoader() {
  const r = await workerDbClient.getMetadata();
  return {
    metadata: {
      transactionCount: r.transaction_count,
      transferCount: r.transfer_count,
      years: r.years,
      accounts: r.accounts.length,
      categories: r.categories.length,
      currencies: r.currencies,
      tags: r.tags,
    },
  };
}

type Status = "pass" | "warn" | "info";
const STATUS_META: Record<
  Status,
  { label: string; tone: "success" | "warning" | "info"; icon: typeof Info; cls: string }
> = {
  pass: { label: "良好", tone: "success", icon: CheckCircle, cls: "text-basalt-success" },
  warn: { label: "注意", tone: "warning", icon: AlertTriangle, cls: "text-basalt-warning" },
  info: { label: "信息", tone: "info", icon: Info, cls: "text-basalt-primary" },
};

export default function QualityPage() {
  const { metadata: m } = useLoaderData<typeof qualityLoader>();
  const checks: [string, Status, string][] = [
    ["交易记录", m.transactionCount > 0 ? "pass" : "warn", `${m.transactionCount} 条记录`],
    ["转账记录", m.transferCount > 0 ? "pass" : "info", `${m.transferCount} 条记录`],
    ["数据年份覆盖", m.years.length >= 2 ? "pass" : "info", m.years.join(", ") || "无年份数据"],
    [
      "账户多样性",
      m.accounts >= 3 ? "pass" : m.accounts >= 1 ? "info" : "warn",
      `${m.accounts} 个账户`,
    ],
    [
      "分类覆盖",
      m.categories >= 5 ? "pass" : m.categories >= 1 ? "info" : "warn",
      `${m.categories} 个分类`,
    ],
    ["币种", "info", m.currencies.join(", ") || "无数据"],
    ["标签使用", m.tags.length >= 3 ? "pass" : "info", `${m.tags.length} 个标签`],
  ];
  const passCount = checks.filter((c) => c[1] === "pass").length;
  const score = Math.round((passCount / checks.length) * 100);

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={Shield}>数据质量</PageTitle>}
        description="检查数据完整性与质量指标"
      />
      <SectionCard title="质量评分" description="基于数据完整度的综合评分">
        <div className="flex items-center gap-4">
          <div className="font-display text-4xl font-bold tabular-nums">{score}%</div>
          <Meter hideValue value={score} tone="auto" className="flex-1" aria-label="数据质量评分" />
        </div>
        <p className="mt-2 text-basalt-xs text-basalt-muted-foreground tabular-nums">
          {passCount}/{checks.length} 项检查通过
        </p>
      </SectionCard>
      <SectionCard title="检查项目" bodyClassName="space-y-2.5">
        {checks.map(([label, status, detail]) => {
          const meta = STATUS_META[status];
          const Icon = meta.icon;
          return (
            <div
              key={label}
              className="flex items-center justify-between rounded-basalt-lg border border-basalt-border p-3"
            >
              <div className="flex items-center gap-2">
                <Icon className={`size-4 ${meta.cls}`} />
                <span className="text-basalt-sm font-medium">{label}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                  {detail}
                </span>
                <Badge tone={meta.tone}>{meta.label}</Badge>
              </div>
            </div>
          );
        })}
      </SectionCard>
    </div>
  );
}
