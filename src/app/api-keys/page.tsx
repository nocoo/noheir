import { Badge, Button, Checkbox, ConfirmDialog, Field, Input, LayerCard } from "@nocoo/basalt";
import { Banner } from "@nocoo/basalt/components/banner";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { toast } from "@nocoo/basalt/components/toast";
import {
  Activity,
  BookOpen,
  Check,
  Copy,
  Download,
  FileJson2,
  FilePenLine,
  Fingerprint,
  KeyRound,
  Layers3,
  Pause,
  Play,
  PlugZap,
  Plus,
  ReceiptText,
  RefreshCw,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from "@nocoo/basalt/icons";
import { useEffect, useState } from "react";
import { useLoaderData } from "react-router";
import { currentEnvironment } from "@/components/environment-runtime";
import { PageTitle, SectionCard, SelectField } from "@/components/shared/ui-primitives";
import type { ApiKeyInfo, ApiResource, ApiScope, AuditEvent } from "@/domain/api-contract";
import { buildKeyInput, getKeyStatus, KEY_PRESETS, toggleScope } from "@/domain/settings";
import { financeApi } from "@/lib/finance-api";

export async function apiKeysLoader() {
  const [keysRes, auditRes] = await Promise.all([
    financeApi.listKeys(),
    financeApi.listAuditEvents({ limit: 30 }),
  ]);
  return { keys: keysRes.data, audit: auditRes.data };
}

const STATUS_META = {
  active: { label: "有效", tone: "success" as const },
  paused: { label: "已暂停", tone: "warning" as const },
  expired: { label: "已过期", tone: "warning" as const },
  revoked: { label: "已撤销", tone: "neutral" as const },
};

const RESOURCE_LABELS: Record<ApiResource, string> = {
  transactions: "收支",
  transfers: "转账",
  products: "产品",
  units: "资金单位",
  "contribution-logs": "资金记录",
  "expense-categories": "支出分类",
  "recurring-expenses": "周期支出",
  "account-classifications": "账户分类",
  "balance-anchors": "余额锚点",
  "financial-preferences": "财务假设",
  analyses: "分析报告",
};

const RESOURCE_GROUPS: ReadonlyArray<{ title: string; resources: readonly ApiResource[] }> = [
  {
    title: "财务记录",
    resources: ["transactions", "transfers", "products", "units", "contribution-logs"],
  },
  {
    title: "规划与分析",
    resources: [
      "expense-categories",
      "recurring-expenses",
      "account-classifications",
      "balance-anchors",
      "financial-preferences",
      "analyses",
    ],
  },
];

const EXTRA_SCOPES = [
  ["units:commit", "执行资金操作", Layers3, "text-basalt-warning"],
  ["audit:read", "读取操作审计", ScanEye, "text-basalt-info"],
  ["data:export", "导出结构化快照", Download, "text-basalt-info"],
  ["data:replace", "替换账本（破坏性）", ShieldAlert, "text-basalt-destructive"],
] as const;

const PRESET_BUTTONS = [
  ["analyst", "财务只读", ScanEye],
  ["reports", "报告撰写", FilePenLine],
  ["bookkeeper", "日常记账", ReceiptText],
  ["operator", "全站操作", Zap],
] as const;

export default function ApiKeysPage() {
  const { keys: initialKeys, audit: initialAudit } = useLoaderData<typeof apiKeysLoader>();
  const [keys, setKeys] = useState<ApiKeyInfo[]>(initialKeys);
  const [audit, setAudit] = useState<AuditEvent[]>(initialAudit);
  const [label, setLabel] = useState("");
  const [days, setDays] = useState("90");
  const [scopes, setScopes] = useState<ApiScope[]>([...KEY_PRESETS.analyst]);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revoke, setRevoke] = useState<ApiKeyInfo | null>(null);
  const [auditFilter, setAuditFilter] = useState<{ actor: string; keyId: string }>({
    actor: "all",
    keyId: "all",
  });

  useEffect(() => setKeys(initialKeys), [initialKeys]);
  useEffect(() => setAudit(initialAudit), [initialAudit]);

  const keyLabels = new Map(keys.map((k) => [k.id, k.label]));

  const refreshAudit = async (next = auditFilter) => {
    try {
      const res = await financeApi.listAuditEvents({
        limit: 30,
        ...(next.actor !== "all" ? { actorKind: next.actor } : {}),
        ...(next.keyId !== "all" ? { keyId: next.keyId } : {}),
      });
      setAudit(res.data);
    } catch (e) {
      toast.danger(e instanceof Error ? e.message : "加载审计日志失败");
    }
  };

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    let input: ReturnType<typeof buildKeyInput>;
    try {
      input = buildKeyInput(label, scopes, days);
    } catch {
      return setError("请填写名称、选择至少一项权限，并设置 1–365 天有效期。");
    }
    setBusy(true);
    try {
      const { data } = await financeApi.createKey(input);
      const { token, ...info } = data;
      setKeys((cur) => [info, ...cur]);
      setSecret(token);
      setCopied(false);
      setLabel("");
      void refreshAudit();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "创建失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  async function togglePause(key: ApiKeyInfo, pause: boolean) {
    setBusy(true);
    try {
      const { data } = pause
        ? await financeApi.pauseKey(key.id)
        : await financeApi.resumeKey(key.id);
      setKeys((cur) => cur.map((k) => (k.id === key.id ? { ...k, pausedAt: data.pausedAt } : k)));
      toast.success(pause ? `已暂停 ${key.label}` : `已恢复 ${key.label}`);
      void refreshAudit();
    } catch (cause) {
      toast.danger(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function confirmRevoke() {
    if (!revoke) return;
    setError("");
    setBusy(true);
    try {
      await financeApi.revokeKey(revoke.id);
      setKeys((cur) =>
        cur.map((k) => (k.id === revoke.id ? { ...k, revokedAt: new Date().toISOString() } : k)),
      );
      setRevoke(null);
      void refreshAudit();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "撤销失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const environment = currentEnvironment();
  const destructive = scopes.some((s) => s.endsWith(":delete") || s === "data:replace");

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={KeyRound}>API 密钥与控制中心</PageTitle>}
        description="仅当前用户通过 Access 控制。外部工具可按明确权限操作全站读写与分析，并随时一键暂停、恢复或撤销。"
      />

      {error && !revoke && <Banner tone="danger" role="alert" description={error} />}

      {secret && (
        <SectionCard
          title={
            <span className="flex items-center gap-2 text-basalt-warning">
              <ShieldAlert className="size-4" />
              请立即保存密钥：只显示一次
            </span>
          }
          description="关闭或离开页面后无法再次查看。请勿将密钥放入网址、日志或共享报告。"
          bodyClassName="space-y-3"
        >
          <code className="block break-all rounded-basalt-md bg-basalt-secondary p-3 text-basalt-sm select-all">
            {secret}
          </code>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret);
                  setCopied(true);
                } catch {
                  setError("无法复制，请手动保存密钥。");
                }
              }}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "已复制" : "复制密钥"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setSecret(null);
                setCopied(false);
              }}
            >
              我已保存，关闭密钥
            </Button>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title={
          <>
            <PlugZap className="size-4 text-basalt-primary" />
            连接与契约发现
          </>
        }
        bodyClassName="space-y-2 text-basalt-sm"
      >
        <p>
          API 地址：<code className="break-all">{window.location.origin}/api/v1</code>
        </p>
        <p className="text-basalt-muted-foreground">
          请求头：<code>Authorization: Bearer &lt;你的密钥&gt;</code>
          （写操作附带 <code>Idempotency-Key</code>，更新/删除附带 <code>If-Match</code>）。
        </p>
        {environment && (
          <LayerCard.Well className="space-y-1 text-basalt-xs">
            <p>当前为本地 {environment.mode} 环境，命令行需附带当前实例请求头：</p>
            <code className="block break-all">x-noheir-instance: {environment.id}</code>
          </LayerCard.Well>
        )}
        <div className="flex flex-wrap gap-4 pt-1">
          {(
            [
              ["/api/v1/openapi.json", "OpenAPI 3.1 契约", FileJson2],
              ["/api/v1/instructions", "操作说明 JSON", BookOpen],
            ] as const
          ).map(([href, text, Icon]) => (
            <a
              key={href}
              className="inline-flex items-center gap-1.5 text-basalt-primary underline underline-offset-4"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon className="size-4" />
              {text}
            </a>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title={
          <>
            <KeyRound className="size-4 text-basalt-warning" />
            签发新密钥
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="密钥名称" htmlFor="key-label">
              <Input
                id="key-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={100}
                required
                disabled={busy || !!secret}
              />
            </Field>
            <Field label="有效天数" htmlFor="key-days" hint="必填，1–365 天；到期必须重新签发。">
              <Input
                id="key-days"
                type="number"
                min={1}
                max={365}
                step={1}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                required
                disabled={busy || !!secret}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-basalt-sm text-basalt-muted-foreground">角色预设</span>
            {PRESET_BUTTONS.map(([preset, title, Icon]) => (
              <Button
                key={preset}
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !!secret}
                onClick={() => setScopes([...KEY_PRESETS[preset]])}
              >
                <Icon className="size-3.5 text-basalt-primary" />
                {title}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy || !!secret}
              onClick={() => setScopes([])}
            >
              清空选择
            </Button>
          </div>

          <fieldset disabled={busy || !!secret} className="space-y-3">
            <legend className="mb-2 inline-flex items-center gap-1.5 text-basalt-sm font-medium">
              <ShieldCheck className="size-4 text-basalt-primary" />
              明确授权（{scopes.length} 项）
            </legend>
            <div className="grid gap-4 xl:grid-cols-2">
              {RESOURCE_GROUPS.map((group) => (
                <LayerCard key={group.title} role="group" aria-label={group.title}>
                  <LayerCard.Header className="items-center px-3">
                    <span className="font-medium">{group.title}</span>
                    <Badge variant="outline">{group.resources.length} 类资源</Badge>
                  </LayerCard.Header>
                  <LayerCard.Body className="divide-y divide-basalt-border/60 px-3 py-1">
                    {group.resources.map((resource) => {
                      const resLabel = RESOURCE_LABELS[resource];
                      return (
                        <div
                          key={resource}
                          className="flex flex-wrap items-center justify-between gap-2 py-1 text-basalt-sm"
                        >
                          <span>{resLabel}</span>
                          <div className="flex gap-3">
                            {(
                              [
                                ["read", "读取", "text-basalt-primary"],
                                ["write", "写入", "text-basalt-warning"],
                                ["delete", "删除", "text-basalt-destructive"],
                              ] as const
                            ).map(([action, title, color]) => {
                              const scope: ApiScope = `${resource}:${action}`;
                              return (
                                <label
                                  key={scope}
                                  htmlFor={`key-scope-${scope}`}
                                  className={`flex min-h-9 cursor-pointer items-center gap-1.5 ${color}`}
                                >
                                  <Checkbox
                                    id={`key-scope-${scope}`}
                                    checked={scopes.includes(scope)}
                                    onCheckedChange={() =>
                                      setScopes((cur) => toggleScope(cur, scope))
                                    }
                                    aria-label={`${resLabel}：${title}`}
                                  />
                                  {title}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </LayerCard.Body>
                </LayerCard>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {EXTRA_SCOPES.map(([scope, title, Icon, color]) => (
                <LayerCard.Well key={scope} className="px-3 py-0">
                  <label
                    htmlFor={`key-scope-${scope}`}
                    className="flex min-h-10 cursor-pointer items-center gap-2 text-basalt-sm"
                  >
                    <Checkbox
                      id={`key-scope-${scope}`}
                      checked={scopes.includes(scope)}
                      onCheckedChange={() => setScopes((cur) => toggleScope(cur, scope))}
                    />
                    <Icon className={`size-4 shrink-0 ${color}`} />
                    {title}
                  </label>
                </LayerCard.Well>
              ))}
            </div>
          </fieldset>

          {destructive && (
            <Banner
              tone="danger"
              icon={<ShieldAlert className="size-4" />}
              description="已选择破坏性权限。删除和账本替换不可撤回，请仅向可信工具授予。"
            />
          )}
          <Button type="submit" disabled={busy || !!secret}>
            <Plus className="size-4" />
            {busy ? "处理中…" : "创建密钥"}
          </Button>
        </form>
      </SectionCard>

      <SectionCard
        title={
          <>
            <Fingerprint className="size-4 text-basalt-primary" />
            已签发密钥与实时开关（{keys.length}）
          </>
        }
        description="随时暂停单个密钥拦截所有外部调用，或在确认风险后永久撤销。"
      >
        {keys.length === 0 ? (
          <Empty title="暂无密钥" description="创建后请仅授予当前任务所需的最小权限。" />
        ) : (
          <ul className="space-y-3">
            {keys.map((key) => {
              const status = getKeyStatus(key);
              const meta = STATUS_META[status];
              return (
                <li
                  key={key.id}
                  className="space-y-2 rounded-basalt-lg border border-basalt-border p-3 transition-colors hover:bg-basalt-secondary/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <KeyRound className="size-4 text-basalt-warning" />
                      <span className="font-medium">{key.label}</span>
                      <Badge dot tone={meta.tone}>
                        {meta.label}
                      </Badge>
                      <code className="text-basalt-xs text-basalt-muted-foreground">
                        {key.prefix}
                      </code>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {status === "active" && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          aria-label={`暂停 ${key.label}`}
                          onClick={() => void togglePause(key, true)}
                        >
                          <Pause className="size-3.5 text-basalt-warning" />
                          暂停
                        </Button>
                      )}
                      {status === "paused" && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          aria-label={`恢复 ${key.label}`}
                          onClick={() => void togglePause(key, false)}
                        >
                          <Play className="size-3.5 text-basalt-success" />
                          恢复
                        </Button>
                      )}
                      {(status === "active" || status === "paused") && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          aria-label={`撤销 ${key.label}`}
                          onClick={() => {
                            setError("");
                            setRevoke(key);
                          }}
                        >
                          <Trash2 className="size-3.5 text-basalt-destructive" />
                          撤销
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                    签发 {key.createdAt.slice(0, 16).replace("T", " ")} · 到期{" "}
                    {key.expiresAt.slice(0, 10)} · 最近使用{" "}
                    {key.lastUsedAt ? key.lastUsedAt.slice(0, 16).replace("T", " ") : "从未"}
                    {key.pausedAt && ` · 暂停 ${key.pausedAt.slice(0, 16).replace("T", " ")}`}
                    {key.revokedAt && ` · 撤销 ${key.revokedAt.slice(0, 16).replace("T", " ")}`}
                  </p>
                  <p className="break-words text-basalt-xs text-basalt-muted-foreground">
                    {key.scopes.join(", ")}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title={
          <>
            <Activity className="size-4 text-basalt-primary" />
            实时操作审计（{audit.length}）
          </>
        }
        description="追踪所有人工与外部 API 密钥的变更操作，确保每笔改动可溯源。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SelectField
              ariaLabel="操作来源"
              value={auditFilter.actor}
              allOption={{ label: "全部来源" }}
              options={[
                { value: "apiKey", label: "API 密钥" },
                { value: "human", label: "人工浏览器" },
              ]}
              triggerClassName="w-[120px]"
              onChange={(actor) => {
                const next = { ...auditFilter, actor };
                setAuditFilter(next);
                void refreshAudit(next);
              }}
            />
            {keys.length > 0 && (
              <SelectField
                ariaLabel="按密钥筛选"
                value={auditFilter.keyId}
                allOption={{ label: "全部密钥" }}
                options={keys.map((k) => ({ value: k.id, label: k.label }))}
                triggerClassName="w-[140px]"
                onChange={(keyId) => {
                  const next = { ...auditFilter, keyId };
                  setAuditFilter(next);
                  void refreshAudit(next);
                }}
              />
            )}
            <Button variant="outline" size="sm" onClick={() => void refreshAudit()}>
              <RefreshCw className="size-3.5" />
              刷新
            </Button>
          </div>
        }
      >
        {audit.length === 0 ? (
          <Empty
            title="暂无审计记录"
            description="密钥签发、暂停、撤销及所有数据变更都会自动记录于此。"
          />
        ) : (
          <ul className="divide-y divide-basalt-border">
            {audit.map((ev) => (
              <li
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-basalt-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={ev.actorKind === "apiKey" ? "info" : "neutral"}>
                    {ev.actorKind === "apiKey"
                      ? `API · ${ev.keyId ? (keyLabels.get(ev.keyId) ?? ev.keyId.slice(0, 8)) : "未知"}`
                      : "人工"}
                  </Badge>
                  <code className="text-basalt-xs">{ev.operation}</code>
                  <span className="text-basalt-muted-foreground">{ev.resource}</span>
                  {ev.resourceId && (
                    <code className="text-basalt-xs text-basalt-muted-foreground">
                      {ev.resourceId.slice(0, 8)}
                    </code>
                  )}
                </div>
                <span className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                  {ev.createdAt.slice(0, 19).replace("T", " ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <ConfirmDialog
        open={!!revoke}
        onOpenChange={(open) => !open && setRevoke(null)}
        title="撤销密钥？"
        description={
          <>
            {revoke?.label} 将立即失效，已有外部请求不会被撤回。
            {error && (
              <span role="alert" className="block text-basalt-destructive">
                {error}
              </span>
            )}
          </>
        }
        confirmLabel="确认撤销"
        cancelLabel="取消"
        variant="destructive"
        loading={busy}
        onConfirm={confirmRevoke}
      />
    </div>
  );
}
