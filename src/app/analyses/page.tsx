import { Badge, Button, Field, Input, LayerCard } from "@nocoo/basalt";
import { Empty } from "@nocoo/basalt/components/empty";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { useEffect, useState } from "react";
import { Link, useLoaderData, useNavigate, useNavigation, useSearchParams } from "react-router";
import { SelectField } from "@/components/shared/ui-primitives";
import { buildAnalysisFilters } from "@/domain/analyses";
import { financeApi } from "@/lib/finance-api";
import { AnalysisEditor } from "./analysis-editor";

export async function analysesLoader({ request }: { request: Request }) {
  const [result, preferences] = await Promise.all([
    financeApi.listAnalyses(buildAnalysisFilters(new URL(request.url).searchParams)),
    financeApi.getFinancialPreferences(),
  ]);
  const currentRevision = preferences.meta.dataRevision;
  if (currentRevision === undefined) throw new Error("Missing financial data revision");
  return { result, currentRevision };
}

const readDraft = (p: URLSearchParams) => ({
  q: p.get("q") ?? "",
  currency: p.get("currency") ?? "",
  startDate: p.get("startDate") ?? "",
  endDate: p.get("endDate") ?? "",
});

export default function AnalysesPage() {
  const { result, currentRevision } = useLoaderData<typeof analysesLoader>();
  const loading = useNavigation().state !== "idle";
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const [draft, setDraft] = useState(() => readDraft(params));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setDraft(readDraft(new URLSearchParams(query))), [query]);

  const next = buildAnalysisFilters(params);
  if (result.meta.nextCursor) next.set("cursor", result.meta.nextCursor);

  return (
    <div className="space-y-basalt-layout" aria-busy={loading}>
      <PageHeader
        title="分析报告"
        description="保存、查看与核对财务报告及其来源证据。"
        actions={
          <Button onClick={() => setCreating(true)} disabled={creating}>
            新建报告
          </Button>
        }
        filters={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              try {
                setParams(buildAnalysisFilters(params, draft));
                setError("");
              } catch {
                setError("请检查筛选日期与币种。");
              }
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <Field label="搜索标题" htmlFor="reports-q">
              <Input
                id="reports-q"
                value={draft.q}
                onChange={(e) => setDraft({ ...draft, q: e.target.value })}
              />
            </Field>
            <Field label="币种" htmlFor="reports-currency">
              <SelectField
                value={draft.currency || "all"}
                allOption={{ label: "全部" }}
                options={["CNY", "USD", "HKD"]}
                triggerClassName="min-w-28"
                onChange={(v) => setDraft({ ...draft, currency: v === "all" ? "" : v })}
              />
            </Field>
            <Field label="期间起点" htmlFor="reports-start">
              <Input
                id="reports-start"
                type="date"
                value={draft.startDate}
                onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
              />
            </Field>
            <Field label="期间终点" htmlFor="reports-end">
              <Input
                id="reports-end"
                type="date"
                value={draft.endDate}
                onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
              />
            </Field>
            <Button type="submit" variant="outline" disabled={loading}>
              筛选
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setParams({});
                setError("");
              }}
            >
              重置
            </Button>
          </form>
        }
      />

      {error && (
        <p role="alert" className="text-basalt-sm text-basalt-destructive">
          {error}
        </p>
      )}
      {creating && (
        <AnalysisEditor
          currentRevision={currentRevision}
          onCancel={() => setCreating(false)}
          onSaved={(id) => navigate(`/analyses/${encodeURIComponent(id)}`)}
        />
      )}

      <LayerCard>
        <LayerCard.Header>
          <span>本页 {result.meta.returned ?? result.data.length} 份报告</span>
          {loading && <span role="status">加载中…</span>}
        </LayerCard.Header>
        <LayerCard.Body>
          {result.data.length === 0 ? (
            <Empty title="暂无匹配报告" description="调整筛选条件或创建第一份报告。" />
          ) : (
            <ul className="space-y-3">
              {result.data.map((report) => (
                <li key={report.id} className="rounded-basalt-md bg-basalt-secondary p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      className="font-medium text-basalt-primary hover:underline"
                      to={`/analyses/${encodeURIComponent(report.id)}`}
                    >
                      {report.title}
                    </Link>
                    <Badge variant="soft">{report.currencies.join(" / ")}</Badge>
                  </div>
                  <p className="mt-1 text-basalt-xs text-basalt-muted-foreground tabular-nums">
                    {report.periodStart} – {report.periodEnd} · 来源修订 {report.dataRevision} ·
                    版本 {report.version}
                  </p>
                  <p className="mt-1 text-basalt-xs text-basalt-muted-foreground">
                    {report.createdBy.kind === "human"
                      ? "用户提交"
                      : `API 密钥 ${report.createdBy.keyId}`}{" "}
                    · 更新 {report.updatedAt}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {result.meta.hasMore && result.meta.nextCursor && (
            <div className="mt-3 flex justify-end">
              <Button variant="outline" asChild>
                <Link to={`/analyses?${next}`}>下一页</Link>
              </Button>
            </div>
          )}
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
