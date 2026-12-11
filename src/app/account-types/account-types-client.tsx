import { Button, Input, LayerCard } from "@nocoo/basalt";
import { Badge } from "@nocoo/basalt/components/badge";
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

const TYPE_LABELS: Record<AccountType, { label: string; color: string }> = {
  debit: { label: "储蓄卡", color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  credit: { label: "信用卡", color: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
  prepaid: { label: "预付卡", color: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  financial: { label: "理财账户", color: "bg-purple-500/15 text-purple-700 dark:text-purple-400" },
  unclassified: { label: "未分类", color: "bg-gray-500/15 text-gray-600 dark:text-gray-400" },
};

interface AccountTypesClientProps {
  accounts: string[];
  revision: number;
  accountTypes: AccountTypeConfig[];
  grouped: Record<AccountType, string[]>;
}

export function AccountTypesClient({ accounts, accountTypes, revision }: AccountTypesClientProps) {
  const revalidator = useRevalidator();
  const [isPending, startTransition] = useTransition();
  const [types, setTypes] = useState<AccountTypeConfig[]>(accountTypes);
  const [baseRevision, setBaseRevision] = useState(revision);
  const [statusFilter, setStatusFilter] = useState<"active" | "archived" | "all">("active");

  const getConfig = (
    accountName: string,
  ): Required<Omit<AccountTypeConfig, "note">> & {
    note: string | null;
  } => {
    const entry = types.find((t) => t.accountName === accountName);
    return {
      accountName,
      type: entry?.type ?? "unclassified",
      status: entry?.status ?? "active",
      includeInNetWorth: entry?.includeInNetWorth ?? true,
      isUnitMirrored: entry?.isUnitMirrored ?? false,
      note: entry?.note ?? null,
    };
  };

  const handleTypeChange = (accountName: string, type: AccountType) => {
    setTypes((prev) => buildAccountTypesUpdate(prev, accountName, type));
  };

  const handlePatch = (
    accountName: string,
    patch: Partial<Omit<AccountTypeConfig, "accountName">>,
  ) => {
    setTypes((prev) => updateAccountConfig(prev, accountName, patch));
  };

  const handleSave = () => {
    startTransition(async () => {
      const result = await saveAccountTypes(types, baseRevision);
      if (result.success) {
        toast.success("账户配置已保存");
        revalidator.revalidate();
      } else {
        toast.danger(result.error);
      }
    });
  };

  const liveGrouped = groupAccountsByType(accounts, types);
  const activeCount = accounts.filter((a) => getConfig(a).status === "active").length;
  const archivedCount = accounts.length - activeCount;
  const visibleAccounts = accounts.filter((a) => {
    if (statusFilter === "all") return true;
    return getConfig(a).status === statusFilter;
  });

  return (
    <div className="space-y-6">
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
            <CreditCard className="text-basalt-primary size-6" />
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

      {/* Active Grouped View */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(Object.entries(TYPE_LABELS) as [AccountType, (typeof TYPE_LABELS)[AccountType]][]).map(
          ([typeKey, config]) => {
            const items = liveGrouped[typeKey] ?? [];
            return (
              <LayerCard key={typeKey}>
                <LayerCard.Header className="items-stretch flex-col gap-1.5 pb-2">
                  <h3 className="font-semibold leading-none tracking-tight text-basalt-foreground flex items-center gap-2 text-base">
                    <Badge className={config.color}>{config.label}</Badge>
                    <span className="text-basalt-muted-foreground text-sm font-normal">
                      {items.length}个活跃
                    </span>
                  </h3>
                </LayerCard.Header>
                <LayerCard.Body className="min-h-0 flex-1">
                  {items.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {items.map((name) => (
                        <Badge key={name} variant="outline" className="text-xs">
                          {name}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-basalt-muted-foreground text-xs">无活跃账户</p>
                  )}
                </LayerCard.Body>
              </LayerCard>
            );
          },
        )}
      </div>

      {/* Account Config Editor */}
      <LayerCard>
        <LayerCard.Header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold leading-none tracking-tight text-basalt-foreground text-base">
              账户属性配置
            </h3>
            <p className="text-sm text-basalt-muted-foreground mt-1">
              「计入净资产」唯一决定是否计入资产负债表净资产；「资金单元镜像」仅作来源边界标识
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(
              [
                ["active", `活跃 (${activeCount})`],
                ["archived", `已销户 (${archivedCount})`],
                ["all", `全部 (${accounts.length})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={statusFilter === key ? "default" : "outline"}
                onClick={() => setStatusFilter(key)}
              >
                {key === "archived" && <Archive className="mr-1 size-3.5" />}
                {label}
              </Button>
            ))}
          </div>
        </LayerCard.Header>
        <LayerCard.Body className="min-h-0 flex-1">
          <div className="space-y-2">
            {visibleAccounts.map((account) => {
              const cfg = getConfig(account);
              return (
                <div
                  key={account}
                  className="flex flex-col gap-3 rounded-lg border p-3 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium truncate">{account}</span>
                      {cfg.status === "archived" && (
                        <Badge variant="outline" className="text-xs">
                          已销户
                        </Badge>
                      )}
                      {!cfg.includeInNetWorth && (
                        <Badge variant="outline" className="text-xs text-amber-600">
                          仅追踪不计净资产
                        </Badge>
                      )}
                      {cfg.isUnitMirrored && (
                        <Badge variant="outline" className="text-xs text-purple-600">
                          资金单元镜像
                        </Badge>
                      )}
                    </div>
                    <Input
                      value={cfg.note ?? ""}
                      onChange={(e) =>
                        handlePatch(account, {
                          note: e.target.value.trim() ? e.target.value : null,
                        })
                      }
                      placeholder="可选备注（如：未归属 RSU、已停用储值卡）"
                      className="h-8 max-w-md text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Select
                      value={cfg.type}
                      onValueChange={(v) => handleTypeChange(account, v as AccountType)}
                    >
                      <SelectTrigger className="w-[120px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.entries(TYPE_LABELS) as [AccountType, { label: string }][]).map(
                          ([key, item]) => (
                            <SelectItem key={key} value={key}>
                              {item.label}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>

                    <Select
                      value={cfg.status}
                      onValueChange={(v) => handlePatch(account, { status: v as AccountStatus })}
                    >
                      <SelectTrigger className="w-[100px]" aria-label={`${account} 状态`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">活跃</SelectItem>
                        <SelectItem value="archived">已销户</SelectItem>
                      </SelectContent>
                    </Select>

                    <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={cfg.includeInNetWorth}
                        onChange={(e) =>
                          handlePatch(account, { includeInNetWorth: e.target.checked })
                        }
                      />
                      计入净资产
                    </label>

                    <label
                      className="flex cursor-pointer items-center gap-1.5 text-xs"
                      title="仅标识该账户余额已被资金单元追踪，是否计入净资产由左侧开关独立控制"
                    >
                      <input
                        type="checkbox"
                        checked={cfg.isUnitMirrored}
                        onChange={(e) => handlePatch(account, { isUnitMirrored: e.target.checked })}
                      />
                      资金单元镜像
                    </label>
                  </div>
                </div>
              );
            })}
            {visibleAccounts.length === 0 && (
              <p className="text-basalt-muted-foreground py-4 text-center text-sm">
                当前筛选下暂无账户
              </p>
            )}
          </div>
        </LayerCard.Body>
      </LayerCard>

      {/* Save */}
      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={isPending}>
          <Save className="mr-2 size-4" />
          {isPending ? "保存中..." : "保存配置"}
        </Button>
      </div>
    </div>
  );
}
