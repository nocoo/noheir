import { LayerCard, Meter } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { AlertTriangle, CheckCircle, Info, Shield } from "@nocoo/basalt/icons";

interface QualityClientProps {
  metadata: {
    transactionCount: number;
    transferCount: number;
    years: number[];
    accounts: number;
    categories: number;
    currencies: string[];
    tags: string[];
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

export function QualityClient({ metadata }: QualityClientProps) {
  const checks: { label: string; status: Status; detail: string }[] = [
    {
      label: "交易记录",
      status: metadata.transactionCount > 0 ? "pass" : "warn",
      detail: `${metadata.transactionCount} 条记录`,
    },
    {
      label: "转账记录",
      status: metadata.transferCount > 0 ? "pass" : "info",
      detail: `${metadata.transferCount} 条记录`,
    },
    {
      label: "数据年份覆盖",
      status: metadata.years.length >= 2 ? "pass" : "info",
      detail: metadata.years.length > 0 ? metadata.years.join(", ") : "无年份数据",
    },
    {
      label: "账户多样性",
      status: metadata.accounts >= 3 ? "pass" : metadata.accounts >= 1 ? "info" : "warn",
      detail: `${metadata.accounts} 个账户`,
    },
    {
      label: "分类覆盖",
      status: metadata.categories >= 5 ? "pass" : metadata.categories >= 1 ? "info" : "warn",
      detail: `${metadata.categories} 个分类`,
    },
    {
      label: "币种",
      status: "info",
      detail: metadata.currencies.length > 0 ? metadata.currencies.join(", ") : "无数据",
    },
    {
      label: "标签使用",
      status: metadata.tags.length >= 3 ? "pass" : "info",
      detail: `${metadata.tags.length} 个标签`,
    },
  ];

  const passCount = checks.filter((c) => c.status === "pass").length;
  const score = Math.round((passCount / checks.length) * 100);

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Shield className="text-basalt-primary size-6" />
            数据质量
          </span>
        }
        description="检查数据完整性与质量指标"
      />

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-base font-semibold leading-none tracking-tight">
            质量评分
          </h3>
          <p className="text-basalt-muted-foreground text-sm">基于数据完整度的综合评分</p>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="flex items-center gap-4">
            <div className="text-4xl font-bold tabular-nums">{score}%</div>
            <Meter
              hideValue
              value={score}
              tone="auto"
              className="flex-1"
              aria-label="数据质量评分"
            />
          </div>
          <p className="text-basalt-muted-foreground mt-2 text-xs tabular-nums">
            {passCount}/{checks.length} 项检查通过
          </p>
        </LayerCard.Body>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header className="flex-col items-stretch gap-1">
          <h3 className="text-basalt-foreground text-base font-semibold leading-none tracking-tight">
            检查项目
          </h3>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1 space-y-2.5">
          {checks.map((check) => {
            const meta = STATUS_META[check.status];
            const Icon = meta.icon;
            return (
              <div
                key={check.label}
                className="border-basalt-border flex items-center justify-between rounded-lg border p-3"
              >
                <div className="flex items-center gap-2">
                  <Icon className={`size-4 ${meta.cls}`} />
                  <span className="text-sm font-medium">{check.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-basalt-muted-foreground text-xs tabular-nums">
                    {check.detail}
                  </span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                </div>
              </div>
            );
          })}
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
