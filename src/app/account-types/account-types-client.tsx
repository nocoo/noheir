import { Button, Input, Label, LayerCard } from "@nocoo/basalt";
import { Badge, type BadgeTone } from "@nocoo/basalt/components/badge";
import { Checkbox } from "@nocoo/basalt/components/checkbox";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nocoo/basalt/components/select";
import { toast } from "@nocoo/basalt/components/toast";
import { Archive, CreditCard, Save } from "@nocoo/basalt/icons";
import { useState, useTransition } from "react";
import { useRevalidator } from "react-router";
import { saveAccountTypes } from "@/app/actions/settings-actions";
import { FinancialSnapshotNotice } from "@/components/shared/financial-snapshot-notice";
import {
  buildAccountTypesUpdate,
  groupAccountsByType,
  updateAccountConfig,
} from "@/domain/settings/account-types";
import type { AccountStatus, AccountType, AccountTypeConfig } from "@/domain/types";

const TYPE_META: Record<AccountType, { label: string; tone: BadgeTone }> = {
  debit: { label: "储蓄卡", tone: "success" },
  credit: { label: "信用卡", tone: "info" },
  prepaid: { label: "预付卡", tone: "warning" },
  financial: { label: "理财账户", tone: "info" },
  unclassified: { label: "未分类", tone: "neutral" },
};

export function AccountTypesClient({
  accounts,
  accountTypes,
  revision,
}: {
  accounts: string[];
  revision: number;
  accountTypes: AccountTypeConfig[];
  grouped: Record<AccountType, string[]>;
}) {
  const revalidator = useRevalidator();
  const [isPending, startTransition] = useTransition();
  const [types, setTypes] = useState(accountTypes);
  const [baseRevision, setBaseRevision] = useState(revision);
  const [statusFilter, setStatusFilter] = useState<"active" | "archived" | "all">("active");

  const getConfig = (accountName: string) => {
    const entry = types.find((t) => t.accountName === accountName);
    return {
      accountName,
      type: entry?.type ?? ("unclassified" as AccountType),
      status: entry?.status ?? ("active" as AccountStatus),
      includeInNetWorth: entry?.includeInNetWorth ?? true,
      isUnitMirrored: entry?.isUnitMirrored ?? false,
      note: entry?.note ?? null,
    };
  };

  const patch = (accountName: string, p: Partial<Omit<AccountTypeConfig, "accountName">>) =>
    setTypes((prev) => updateAccountConfig(prev, accountName, p));

  const handleSave = () =>
    startTransition(async () => {
      const res = await saveAccountTypes(types, baseRevision);
      if (res.success) {
        toast.success("账户配置已保存");
        revalidator.revalidate();
      } else {
        toast.danger(res.error);
      }
    });

  const liveGrouped = groupAccountsByType(accounts, types);
  const activeCount = accounts.filter((a) => getConfig(a).status === "active").length;
  const visible = accounts.filter(
    (a) => statusFilter === "all" || getConfig(a).status === statusFilter,
  );

  return (
    <div className="space-y-basalt-layout">
      <FinancialSnapshotNotice
        changed={baseRevision !== revision}
        onReset={() => {
          setTypes(accountTypes);
          setBaseRevision(revision);
        }}
      />
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <CreditCard className="size-5 text-basalt-primary" />
            账户管理
          </span>
        }
        description="配置各账户的归类、活跃/已销户状态、净资产口径与资金单元镜像标识"
        actions={
          <Button onClick={handleSave} disabled={isPending}>
            <Save className="mr-2 size-4" />
            {isPending ? "保存中..." : "保存配置"}
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(Object.entries(TYPE_META) as [AccountType, { label: string; tone: BadgeTone }][]).map(
          ([key, meta]) => {
            const items = liveGrouped[key] ?? [];
            return (
              <LayerCard key={key}>
                <LayerCard.Header className="flex-row items-center gap-2 pb-2">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                    {items.length}个活跃
                  </span>
                </LayerCard.Header>
                <LayerCard.Body className="min-h-0 flex-1">
                  {items.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {items.map((name) => (
                        <Badge key={name} variant="outline">
                          {name}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-basalt-xs text-basalt-muted-foreground">无活跃账户</p>
                  )}
                </LayerCard.Body>
              </LayerCard>
            );
          },
        )}
      </div>

      <LayerCard>
        <LayerCard.Header className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-basalt-base font-semibold tracking-tight text-basalt-foreground">
              账户属性配置
            </h3>
            <p className="mt-1 text-basalt-xs text-basalt-muted-foreground">
              「计入净资产」唯一决定是否计入资产负债表净资产；「资金单元镜像」仅作来源边界标识
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(
              [
                ["active", `活跃 (${activeCount})`],
                ["archived", `已销户 (${accounts.length - activeCount})`],
                ["all", `全部 (${accounts.length})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={statusFilter === key ? "secondary" : "outline"}
                aria-pressed={statusFilter === key}
                onClick={() => setStatusFilter(key)}
              >
                {key === "archived" && <Archive className="mr-1 size-3.5" />}
                {label}
              </Button>
            ))}
          </div>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1 space-y-2">
          {visible.length === 0 ? (
            <Empty title="当前筛选下暂无账户" />
          ) : (
            visible.map((account) => {
              const cfg = getConfig(account);
              return (
                <div
                  key={account}
                  className="flex flex-col gap-3 rounded-basalt-lg border border-basalt-border p-3 transition-colors hover:bg-basalt-secondary/40 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-basalt-foreground">{account}</span>
                      {cfg.status === "archived" && <Badge variant="outline">已销户</Badge>}
                      {!cfg.includeInNetWorth && <Badge tone="warning">仅追踪不计净资产</Badge>}
                      {cfg.isUnitMirrored && <Badge tone="info">资金单元镜像</Badge>}
                    </div>
                    <Input
                      value={cfg.note ?? ""}
                      onChange={(e) =>
                        patch(account, { note: e.target.value.trim() ? e.target.value : null })
                      }
                      placeholder="可选备注（如：未归属 RSU、已停用储值卡）"
                      className="h-8 max-w-md text-basalt-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Select
                      value={cfg.type}
                      onValueChange={(v) =>
                        setTypes((prev) => buildAccountTypesUpdate(prev, account, v as AccountType))
                      }
                    >
                      <SelectTrigger className="w-[116px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.entries(TYPE_META) as [AccountType, { label: string }][]).map(
                          ([k, item]) => (
                            <SelectItem key={k} value={k}>
                              {item.label}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>

                    <Select
                      value={cfg.status}
                      onValueChange={(v) => patch(account, { status: v as AccountStatus })}
                    >
                      <SelectTrigger className="w-[96px]" aria-label={`${account} 状态`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">活跃</SelectItem>
                        <SelectItem value="archived">已销户</SelectItem>
                      </SelectContent>
                    </Select>

                    <div className="flex items-center gap-1.5 text-basalt-xs">
                      <Checkbox
                        id={`nw-${account}`}
                        size="sm"
                        checked={cfg.includeInNetWorth}
                        onCheckedChange={(v) => patch(account, { includeInNetWorth: v === true })}
                      />
                      <Label htmlFor={`nw-${account}`} className="cursor-pointer text-basalt-xs">
                        计入净资产
                      </Label>
                    </div>

                    <div
                      className="flex items-center gap-1.5 text-basalt-xs"
                      title="仅标识该账户余额已被资金单元追踪，是否计入净资产由左侧开关独立控制"
                    >
                      <Checkbox
                        id={`um-${account}`}
                        size="sm"
                        checked={cfg.isUnitMirrored}
                        onCheckedChange={(v) => patch(account, { isUnitMirrored: v === true })}
                      />
                      <Label htmlFor={`um-${account}`} className="cursor-pointer text-basalt-xs">
                        资金单元镜像
                      </Label>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </LayerCard.Body>
      </LayerCard>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={isPending}>
          <Save className="mr-2 size-4" />
          {isPending ? "保存中..." : "保存配置"}
        </Button>
      </div>
    </div>
  );
}
