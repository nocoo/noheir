import { Button, Checkbox, Field, Label, LayerCard } from "@nocoo/basalt";
import { Textarea } from "@nocoo/basalt/components/textarea";
import { useState } from "react";
import Markdown from "react-markdown";
import { FormActions, InputField } from "@/components/shared/ui-primitives";
import { FinanceDateField } from "@/components/shared/url-filter-bar";
import {
  type AnalysisDraft,
  buildAnalysisInput,
  createAnalysisDraft,
  safeReportUrl,
} from "@/domain/analyses";
import type { Analysis } from "@/domain/api-contract";
import { financeApi } from "@/lib/finance-api";
import { getLocalDateString } from "@/lib/local-date";

export function ReportMarkdown({ markdown }: { markdown: string }) {
  return (
    <div className="space-y-3 break-words text-basalt-md leading-basalt-relaxed text-basalt-foreground [&_h1]:text-basalt-xl [&_h1]:font-semibold [&_h2]:text-basalt-lg [&_h2]:font-semibold [&_h3]:text-basalt-md [&_h3]:font-semibold [&_p]:whitespace-pre-wrap [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-basalt-md [&_pre]:bg-basalt-secondary [&_pre]:p-3 [&_code]:font-mono [&_code]:text-basalt-sm [&_blockquote]:border-l-2 [&_blockquote]:border-basalt-border [&_blockquote]:pl-3 [&_blockquote]:text-basalt-muted-foreground [&_a]:text-basalt-primary [&_a]:underline">
      <Markdown
        skipHtml
        disallowedElements={["img"]}
        urlTransform={safeReportUrl}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {markdown}
      </Markdown>
    </div>
  );
}

export function AnalysisEditor({
  report,
  currentRevision,
  onSaved,
  onCancel,
}: {
  report?: Analysis;
  currentRevision: number;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const [snapshot] = useState(report);
  const [draft, setDraft] = useState(() =>
    createAnalysisDraft(report, currentRevision, getLocalDateString()),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const patch = <K extends keyof AnalysisDraft>(k: K, v: AnalysisDraft[K]) =>
    setDraft((c) => ({ ...c, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    let input: ReturnType<typeof buildAnalysisInput>;
    try {
      input = buildAnalysisInput(draft);
    } catch {
      return void setError(
        "请检查标题、期间、币种、数据修订与证据 JSON；结束日期不能早于开始日期。",
      );
    }
    setBusy(true);
    try {
      const res = snapshot
        ? await financeApi.updateAnalysis(snapshot.id, snapshot.version, input)
        : await financeApi.createAnalysis(input);
      onSaved(res.data.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LayerCard>
      <LayerCard.Header>
        <h3 className="text-basalt-lg font-semibold">{report ? "编辑报告" : "新建报告"}</h3>
      </LayerCard.Header>
      <LayerCard.Body>
        <form onSubmit={save} className="space-y-4">
          {error && (
            <p role="alert" className="text-basalt-sm text-basalt-destructive">
              {error}
            </p>
          )}
          <fieldset disabled={busy} className="space-y-4">
            <InputField
              id="report-title"
              label="报告标题"
              value={draft.title}
              onChange={(v) => patch("title", v)}
              required
              maxLength={200}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <FinanceDateField
                id="report-start"
                label="期间开始"
                required
                value={draft.periodStart}
                onChange={(v) => patch("periodStart", v)}
              />
              <FinanceDateField
                id="report-end"
                label="期间结束"
                required
                value={draft.periodEnd}
                min={draft.periodStart}
                onChange={(v) => patch("periodEnd", v)}
              />
              <InputField
                id="report-revision"
                label="来源数据修订"
                hint={`当前财务修订 ${currentRevision}；此值是作者对所用数据的声明。`}
                type="number"
                required
                min={0}
                step={1}
                value={draft.dataRevision}
                onChange={(v) => patch("dataRevision", v)}
              />
            </div>
            <fieldset className="flex flex-wrap items-center gap-4 text-basalt-sm">
              <legend className="mb-1.5 font-medium text-basalt-foreground">涉及币种</legend>
              {["CNY", "USD", "HKD"].map((cur) => (
                <Label
                  key={cur}
                  htmlFor={`report-currency-${cur}`}
                  className="flex cursor-pointer items-center gap-2 font-normal"
                >
                  <Checkbox
                    id={`report-currency-${cur}`}
                    checked={draft.currencies.includes(cur)}
                    onCheckedChange={(checked) =>
                      patch(
                        "currencies",
                        checked
                          ? [...draft.currencies, cur]
                          : draft.currencies.filter((v) => v !== cur),
                      )
                    }
                  />
                  {cur}
                </Label>
              ))}
            </fieldset>
            <div className="flex items-center justify-between gap-2">
              <span className="text-basalt-sm font-medium text-basalt-foreground">报告内容</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreview((v) => !v)}
              >
                {preview ? "继续编辑" : "预览 Markdown"}
              </Button>
            </div>
            {preview ? (
              <LayerCard.Well className="p-4">
                <ReportMarkdown markdown={draft.markdown} />
              </LayerCard.Well>
            ) : (
              <Field
                label="Markdown 正文"
                htmlFor="report-markdown"
                hint="不执行 HTML，不加载图片；链接仅允许安全协议。"
              >
                <Textarea
                  id="report-markdown"
                  className="min-h-64 font-mono"
                  maxLength={100000}
                  value={draft.markdown}
                  onChange={(e) => patch("markdown", e.target.value)}
                />
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  [
                    "externalId",
                    "report-external",
                    "外部标识",
                    !!snapshot,
                    snapshot
                      ? "创建后不可更改，包括原先未提供标识的报告。"
                      : "用于外部系统去重，创建后不可更改。",
                  ],
                  ["author", "report-author", "作者标签（未经验证）", false, undefined],
                  ["model", "report-model", "模型标签（未经验证）", false, undefined],
                ] as const
              ).map(([k, id, label, disabled, hint]) => (
                <InputField
                  key={k}
                  id={id}
                  label={label}
                  hint={hint}
                  value={draft[k]}
                  disabled={disabled}
                  maxLength={200}
                  onChange={(v) => patch(k, v)}
                />
              ))}
            </div>
            <Field
              label="证据 JSON"
              htmlFor="report-evidence"
              hint='数组格式，例如 [{"resource":"transactions","ids":[],"dataRevision":1}]。服务端验证资源 ID 属于当前用户；外部写入还需要对应读取权限。正文、修订声明与描述标签不代表内容经过验证。'
            >
              <Textarea
                id="report-evidence"
                className="min-h-24 font-mono"
                value={draft.evidence}
                onChange={(e) => patch("evidence", e.target.value)}
              />
            </Field>
          </fieldset>
          <FormActions
            onCancel={onCancel}
            pending={busy}
            submitLabel="保存报告"
            pendingLabel="保存中…"
          />
        </form>
      </LayerCard.Body>
    </LayerCard>
  );
}
