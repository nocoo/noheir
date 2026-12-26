import { Badge, Button, Checkbox, ConfirmDialog, Label, LayerCard } from "@nocoo/basalt";
import { Banner } from "@nocoo/basalt/components/banner";
import { ClipboardText } from "@nocoo/basalt/components/clipboard-text";
import { Link as BasaltLink } from "@nocoo/basalt/components/link";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { toast } from "@nocoo/basalt/components/toast";
import {
  Activity,
  BookOpen,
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
import { useEffect, useMemo, useState } from "react";
import { useLoaderData, useSearchParams } from "react-router";

import { currentEnvironment } from "@/components/environment-runtime";
import { KpiStrip } from "@/components/shared/kpi-strip";
import { InputField, PageTitle, SectionCard, SelectField } from "@/components/shared/ui-primitives";
import type { ApiKeyInfo, ApiResource, ApiScope, AuditEvent } from "@/domain/api-contract";
import { buildKeyInput, getKeyStatus, KEY_PRESETS, toggleScope } from "@/domain/settings";
import { financeApi } from "@/lib/finance-api";
import { formatLocalDateTime } from "@/lib/local-date";

const AUDIT_PAGE_SIZE = 30;

export async function apiKeysLoader() {
  const [keysRes, auditRes] = await Promise.all([
    financeApi.listKeys(),
    financeApi.listAuditEvents({ limit: AUDIT_PAGE_SIZE }),
  ]);
  return {
    keys: keysRes.data,
    audit: auditRes.data,
    auditNextCursor: auditRes.meta.nextCursor ?? null,
  };
}

const STATUS_META = {
  active: ["有效", "success"],
  paused: ["已暂停", "warning"],
  expired: ["已过期", "warning"],
  revoked: ["已撤销", "neutral"],
} as const;

const RESOURCE_GROUPS: ReadonlyArray<[string, ReadonlyArray<[ApiResource, string]>]> = [
  [
    "财务记录",
    [
      ["transactions", "收支"],
      ["transfers", "转账"],
      ["products", "产品"],
      ["units", "资金单元"],
      ["contribution-logs", "资金流水"],
    ],
  ],
  [
    "规划与分析",
    [
      ["expense-categories", "支出分类"],
      ["recurring-expenses", "周期支出"],
      ["account-classifications", "账户分类"],
      ["balance-anchors", "余额锚点"],
      ["financial-preferences", "财务假设"],
      ["analyses", "分析报告"],
    ],
  ],
];

const EXTRA_SCOPES = [
  ["units:commit", "执行资金操作", Layers3, false],
  ["audit:read", "读取操作审计", ScanEye, false],
  ["data:export", "导出结构化快照", Download, false],
  ["data:replace", "替换账本（破坏性）", ShieldAlert, true],
] as const;

const PRESETS = [
  ["analyst", "财务只读", ScanEye],
  ["reports", "报告撰写", FilePenLine],
  ["bookkeeper", "日常记账", ReceiptText],
  ["operator", "全站操作", Zap],
] as const;

const ACTIONS = [
  ["read", "读取", "text-basalt-foreground"],
  ["write", "写入", "text-basalt-warning"],
  ["delete", "删除", "text-basalt-danger"],
] as const;

export default function ApiKeysPage() {
  const {
    keys: initKeys,
    audit: initAudit,
    auditNextCursor: initCursor,
  } = useLoaderData<typeof apiKeysLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "create" || tabParam === "audit" || tabParam === "keys" ? tabParam : "keys";

  const [keys, setKeys] = useState(initKeys);
  const [audit, setAudit] = useState(initAudit);
  const [nextCursor, setNextCursor] = useState<string | null>(initCursor);
  const [loadingMore, setLoadingMore] = useState(false);

  const [label, setLabel] = useState("");
  const [days, setDays] = useState("90");
  const [scopes, setScopes] = useState<ApiScope[]>([...KEY_PRESETS.analyst]);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revoke, setRevoke] = useState<ApiKeyInfo | null>(null);
  const [filter, setFilter] = useState({ actor: "all", keyId: "all" });

  useEffect(() => setKeys(initKeys), [initKeys]);
  useEffect(() => {
    setAudit(initAudit);
    setNextCursor(initCursor);
  }, [initAudit, initCursor]);

  const keyLabels = useMemo(() => new Map(keys.map((k) => [k.id, k.label])), [keys]);

  const keyCounts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let inactive = 0;
    for (const k of keys) {
      const st = getKeyStatus(k);
      if (st === "active") active += 1;
      else if (st === "paused") paused += 1;
      else inactive += 1;
    }
    return { active, paused, inactive };
  }, [keys]);

  const setTab = (nextTab: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (nextTab === "keys") next.delete("tab");
    else next.set("tab", nextTab);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const refreshAudit = async (next = filter) => {
    try {
      const r = await financeApi.listAuditEvents({
        limit: AUDIT_PAGE_SIZE,
        ...(next.actor !== "all" ? { actorKind: next.actor } : {}),
        ...(next.keyId !== "all" ? { keyId: next.keyId } : {}),
      });
      setAudit(r.data);
      setNextCursor(r.meta.nextCursor ?? null);
    } catch (e) {
      toast.danger(e instanceof Error ? e.message : "加载审计日志失败");
    }
  };

  const loadMoreAudit = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await financeApi.listAuditEvents({
        limit: AUDIT_PAGE_SIZE,
        cursor: nextCursor,
        ...(filter.actor !== "all" ? { actorKind: filter.actor } : {}),
        ...(filter.keyId !== "all" ? { keyId: filter.keyId } : {}),
      });
      setAudit((prev) => [...prev, ...r.data]);
      setNextCursor(r.meta.nextCursor ?? null);
    } catch (e) {
      toast.danger(e instanceof Error ? e.message : "加载更多审计日志失败");
    } finally {
      setLoadingMore(false);
    }
  };

  async function onCreate(e: React.FormEvent) {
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
      const { token, ...info } = (await financeApi.createKey(input)).data;
      setKeys((cur) => [info, ...cur]);
      setSecret(token);
      setLabel("");
      void refreshAudit();
    } catch (c) {
      setError(c instanceof Error ? c.message : "创建失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  async function togglePause(k: ApiKeyInfo, pause: boolean) {
    setBusy(true);
    try {
      const { data } = pause ? await financeApi.pauseKey(k.id) : await financeApi.resumeKey(k.id);
      setKeys((cur) => cur.map((x) => (x.id === k.id ? { ...x, pausedAt: data.pausedAt } : x)));
      toast.success(pause ? `已暂停 ${k.label}` : `已恢复 ${k.label}`);
      void refreshAudit();
    } catch (c) {
      toast.danger(c instanceof Error ? c.message : "操作失败");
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
    } catch (c) {
      setError(c instanceof Error ? c.message : "撤销失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const onFilter = (patch: Partial<typeof filter>) => {
    const next = { ...filter, ...patch };
    setFilter(next);
    void refreshAudit(next);
  };

  const env = currentEnvironment();
  const locked = busy || !!secret;
  const destructive = scopes.some((s) => s.endsWith(":delete") || s === "data:replace");

  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={KeyRound}>API 密钥</PageTitle>}
        description="仅当前用户通过 Access 控制。外部工具可按显式权限访问 /api/v1，并随时一键暂停、恢复或撤销。"
        actions={
          activeTab !== "create" && (
            <Button type="button" size="sm" onClick={() => setTab("create")}>
              <Plus className="mr-1.5 size-4" />
              签发新密钥
            </Button>
          )
        }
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
          <ClipboardText text={secret} copyLabel="复制一次性 API 密钥" className="w-full" />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSecret(null);
              }}
            >
              我已保存，关闭密钥
            </Button>
          </div>
        </SectionCard>
      )}

      <Tabs value={activeTab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="keys">
            密钥管理
            <Badge variant="soft" className="ml-2 tabular-nums">
              {keys.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="create">签发新密钥</TabsTrigger>
          <TabsTrigger value="audit">
            审计日志与接入
            <Badge variant="soft" className="ml-2 tabular-nums">
              {audit.length}
            </Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="keys" className="space-y-basalt-layout">
          <KpiStrip
            columns={3}
            items={[
              {
                title: "有效密钥",
                value: `${keyCounts.active} 个`,
                subtitle: "当前允许调用 /api/v1",
                icon: ShieldCheck,
                variant: "income",
              },
              {
                title: "已暂停",
                value: `${keyCounts.paused} 个`,
                subtitle: "已拦截请求，可随时恢复",
                icon: Pause,
                variant: keyCounts.paused > 0 ? "warning" : "neutral",
              },
              {
                title: "已撤销 / 过期",
                value: `${keyCounts.inactive} 个`,
                subtitle: "历史失效凭证留档",
                icon: Fingerprint,
                variant: "neutral",
              },
            ]}
          />

          <SectionCard
            icon={Fingerprint}
            title={`已签发密钥与实时开关（${keys.length}）`}
            description="随时暂停单个密钥拦截所有外部调用，或在确认风险后永久撤销。"
            {...(keys.length === 0
              ? {
                  empty: {
                    title: "暂无密钥",
                    description: "点击右上角「签发新密钥」创建最小权限凭证。",
                  },
                }
              : {})}
          >
            {keys.length > 0 && (
              <ul className="space-y-3">
                {keys.map((key) => {
                  const st = getKeyStatus(key);
                  const [stLabel, tone] = STATUS_META[st];
                  return (
                    <li
                      key={key.id}
                      className="space-y-2 rounded-basalt-lg border border-basalt-border p-3 transition-colors hover:bg-basalt-secondary/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <KeyRound className="size-4 text-basalt-muted-foreground" />
                          <span className="font-medium">{key.label}</span>
                          <Badge dot tone={tone} className="whitespace-nowrap">
                            {stLabel}
                          </Badge>
                          <code className="text-basalt-xs text-basalt-muted-foreground">
                            {key.prefix}
                          </code>
                        </div>
                        {(st === "active" || st === "paused") && (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              aria-label={`${st === "active" ? "暂停" : "恢复"} ${key.label}`}
                              onClick={() => void togglePause(key, st === "active")}
                            >
                              {st === "active" ? (
                                <Pause className="size-3.5" />
                              ) : (
                                <Play className="size-3.5" />
                              )}
                              {st === "active" ? "暂停" : "恢复"}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              aria-label={`撤销 ${key.label}`}
                              onClick={() => {
                                setError("");
                                setRevoke(key);
                              }}
                              className="text-basalt-danger hover:text-basalt-danger"
                            >
                              <Trash2 className="size-3.5" />
                              撤销
                            </Button>
                          </div>
                        )}
                      </div>
                      <p className="text-basalt-xs text-basalt-muted-foreground tabular-nums">
                        签发 {formatLocalDateTime(key.createdAt)} · 到期{" "}
                        {key.expiresAt.slice(0, 10)} · 最近使用{" "}
                        {key.lastUsedAt ? formatLocalDateTime(key.lastUsedAt) : "从未"}
                        {key.pausedAt && ` · 暂停 ${formatLocalDateTime(key.pausedAt)}`}
                        {key.revokedAt && ` · 撤销 ${formatLocalDateTime(key.revokedAt)}`}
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
        </TabsContent>

        <TabsContent value="create" className="space-y-basalt-layout">
          <SectionCard
            icon={KeyRound}
            title="签发新密钥"
            description="仅授予当前任务所需的最小权限，明文 Token 仅在创建后展示一次。"
          >
            <form onSubmit={onCreate} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <InputField
                  id="key-label"
                  label="密钥名称"
                  value={label}
                  onChange={setLabel}
                  maxLength={100}
                  required
                  disabled={locked}
                />
                <InputField
                  id="key-days"
                  label="有效天数"
                  hint="必填，1–365 天；到期必须重新签发。"
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={days}
                  onChange={setDays}
                  required
                  disabled={locked}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-basalt-sm text-basalt-muted-foreground">角色预设</span>
                {PRESETS.map(([preset, title, Icon]) => (
                  <Button
                    key={preset}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={locked}
                    onClick={() => setScopes([...KEY_PRESETS[preset]])}
                  >
                    <Icon className="size-3.5 text-basalt-muted-foreground" />
                    {title}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={locked}
                  onClick={() => setScopes([])}
                >
                  清空选择
                </Button>
              </div>

              <fieldset disabled={locked} className="space-y-3">
                <legend className="mb-2 inline-flex items-center gap-2 text-basalt-sm font-medium">
                  <ShieldCheck className="size-4 text-basalt-muted-foreground" />
                  明确授权（{scopes.length} 项）
                </legend>
                <div className="grid gap-4 xl:grid-cols-2">
                  {RESOURCE_GROUPS.map(([groupTitle, items]) => (
                    <LayerCard key={groupTitle} role="group" aria-label={groupTitle}>
                      <LayerCard.Header>
                        <span className="font-medium">{groupTitle}</span>
                        <Badge variant="outline">{items.length} 类资源</Badge>
                      </LayerCard.Header>
                      <LayerCard.Body>
                        <div className="divide-y divide-basalt-border/60">
                          {items.map(([res, resLabel]) => (
                            <div
                              key={res}
                              className="flex flex-wrap items-center justify-between gap-2 py-1 text-basalt-sm"
                            >
                              <span>{resLabel}</span>
                              <div className="flex gap-3">
                                {ACTIONS.map(([act, title, color]) => {
                                  const s: ApiScope = `${res}:${act}`;
                                  return (
                                    <Label
                                      key={s}
                                      htmlFor={`key-scope-${s}`}
                                      className={`flex min-h-9 cursor-pointer items-center gap-2 font-normal ${color}`}
                                    >
                                      <Checkbox
                                        id={`key-scope-${s}`}
                                        checked={scopes.includes(s)}
                                        onCheckedChange={() =>
                                          setScopes((cur) => toggleScope(cur, s))
                                        }
                                        aria-label={`${resLabel}：${title}`}
                                      />
                                      {title}
                                    </Label>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </LayerCard.Body>
                    </LayerCard>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {EXTRA_SCOPES.map(([s, title, Icon, isDangerous]) => (
                    <LayerCard.Well key={s}>
                      <Label
                        htmlFor={`key-scope-${s}`}
                        className="flex cursor-pointer items-center gap-2 text-basalt-sm font-normal"
                      >
                        <Checkbox
                          id={`key-scope-${s}`}
                          checked={scopes.includes(s)}
                          onCheckedChange={() => setScopes((cur) => toggleScope(cur, s))}
                        />
                        <Icon
                          className={`size-4 shrink-0 ${isDangerous ? "text-basalt-danger" : "text-basalt-muted-foreground"}`}
                        />
                        <span>{title}</span>
                      </Label>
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

              <Button type="submit" loading={busy} disabled={locked}>
                <Plus className="size-4" />
                创建密钥
              </Button>
            </form>
          </SectionCard>
        </TabsContent>

        <TabsContent value="audit" className="space-y-basalt-layout">
          <SectionCard
            icon={PlugZap}
            title="连接与契约发现"
            bodyClassName="space-y-3 text-basalt-sm"
          >
            <div className="space-y-2">
              <p className="text-basalt-xs text-basalt-muted-foreground">API 基础地址</p>
              <ClipboardText
                text={`${window.location.origin}/api/v1`}
                copyLabel="复制 API 基础地址"
              />
            </div>
            <p className="text-basalt-muted-foreground">
              请求头：<code>Authorization: Bearer &lt;你的密钥&gt;</code>（写操作附带{" "}
              <code>Idempotency-Key</code>，更新/删除附带 <code>If-Match</code>）。
            </p>
            {env && (
              <LayerCard.Well className="space-y-2 text-basalt-xs">
                <p>当前为本地 {env.mode} 环境，命令行需附带当前实例请求头：</p>
                <ClipboardText
                  text={`x-noheir-instance: ${env.id}`}
                  copyLabel="复制本地实例请求头"
                />
              </LayerCard.Well>
            )}
            <div className="flex flex-wrap gap-4 pt-1">
              {(
                [
                  ["/api/v1/openapi.json", "OpenAPI 3.1 契约", FileJson2],
                  ["/api/v1/instructions", "操作说明 JSON", BookOpen],
                ] as const
              ).map(([href, text, Icon]) => (
                <BasaltLink
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2"
                >
                  <Icon className="size-4" />
                  {text}
                </BasaltLink>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            icon={Activity}
            title={`实时操作审计（${audit.length}）`}
            description="追踪所有人工与外部 API 密钥的变更操作（Asia/Shanghai 时间），支持增量翻页加载。"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <SelectField
                  ariaLabel="操作来源"
                  value={filter.actor}
                  allOption={{ label: "全部来源" }}
                  options={[
                    { value: "apiKey", label: "API 密钥" },
                    { value: "human", label: "人工浏览器" },
                  ]}
                  triggerClassName="w-30"
                  onChange={(actor) => onFilter({ actor })}
                />
                {keys.length > 0 && (
                  <SelectField
                    ariaLabel="按密钥筛选"
                    value={filter.keyId}
                    allOption={{ label: "全部密钥" }}
                    options={keys.map((k) => ({ value: k.id, label: k.label }))}
                    triggerClassName="w-36"
                    onChange={(keyId) => onFilter({ keyId })}
                  />
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refreshAudit()}
                >
                  <RefreshCw className="size-3.5" />
                  刷新
                </Button>
              </div>
            }
            {...(audit.length === 0
              ? {
                  empty: {
                    title: "暂无审计记录",
                    description: "密钥签发、暂停、撤销及所有数据变更都会自动记录于此。",
                  },
                }
              : {})}
          >
            {audit.length > 0 && (
              <div className="space-y-3">
                <ul className="divide-y divide-basalt-border">
                  {audit.map((ev: AuditEvent) => (
                    <li
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-basalt-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={ev.actorKind === "apiKey" ? "info" : "neutral"}
                          className="whitespace-nowrap"
                        >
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
                        {formatLocalDateTime(ev.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
                {nextCursor && (
                  <div className="flex justify-center pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={loadingMore}
                      disabled={loadingMore}
                      onClick={() => void loadMoreAudit()}
                    >
                      加载更多审计记录
                    </Button>
                  </div>
                )}
              </div>
            )}
          </SectionCard>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={!!revoke}
        onOpenChange={(open) => !open && setRevoke(null)}
        title="撤销密钥？"
        description={
          <>
            {revoke?.label} 将立即失效，已有外部请求不会被撤回。
            {error && (
              <span role="alert" className="block text-basalt-danger">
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
