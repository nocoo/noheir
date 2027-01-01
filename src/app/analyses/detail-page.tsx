import { Badge, Button, ConfirmDialog, LayerCard } from "@nocoo/basalt";
import { DescriptionList } from "@nocoo/basalt/components/description-list";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { useState } from "react";
import { Link, useLoaderData, useNavigate, useRevalidator } from "react-router";

import { SectionCard } from "@/components/shared/ui-primitives";
import { reportRevisionState } from "@/domain/analyses";
import type { Analysis } from "@/domain/api-contract";
import { financeApi } from "@/lib/finance-api";
import { formatLocalDateTime } from "@/lib/local-date";

import { AnalysisEditor, ReportMarkdown } from "./analysis-editor";

export async function analysisLoader({ params }: { params: { id?: string } }) {
  if (!params.id) throw new Error("Missing report ID");
  const [result, preferences] = await Promise.all([
    financeApi.getAnalysis(params.id),
    financeApi.getFinancialPreferences(),
  ]);
  const currentRevision = preferences.meta.dataRevision;
  if (currentRevision === undefined) throw new Error("Missing financial data revision");
  return { report: result.data, currentRevision };
}

const REVISION_LABELS = {
  current: "来源修订与当前财务修订一致；不代表报告内容准确。",
  changed: "财务数据已变化，报告可能不再适用。",
  unverified: "无法验证来源修订，请核对作者提供的证据。",
};

export default function AnalysisPage() {
  const { report, currentRevision } = useLoaderData<typeof analysisLoader>();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [editing, setEditing] = useState(false);
  const [deleteSnapshot, setDeleteSnapshot] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!deleteSnapshot) return;
    setBusy(true);
    setError("");
    try {
      await financeApi.deleteAnalysis(deleteSnapshot.id, deleteSnapshot.version);
      setDeleteSnapshot(null);
      navigate("/analyses");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const status = reportRevisionState(report.dataRevision, currentRevision);
  const uniqueEvidence = [...new Map(report.evidence.map((e) => [JSON.stringify(e), e])).entries()];

  return (
    <div
      key={`${report.id}-${report.version}`}
      className="space-y-basalt-layout md:space-y-basalt-layout-lg"
    >
      <PageHeader
        title={report.title}
        description={`${report.periodStart} – ${report.periodEnd} · ${report.currencies.join(" / ")}`}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/analyses">返回报告</Link>
            </Button>
            <Button
              variant="outline"
              className="text-basalt-danger hover:text-basalt-danger"
              onClick={() => setDeleteSnapshot(report)}
            >
              删除报告
            </Button>
            <Button onClick={() => setEditing((v) => !v)} disabled={editing}>
              编辑报告
            </Button>
          </>
        }
      />

      {editing ? (
        <AnalysisEditor
          report={report}
          currentRevision={currentRevision}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            revalidator.revalidate();
          }}
        />
      ) : (
        <LayerCard>
          <LayerCard.Body>
            <ReportMarkdown markdown={report.markdown} />
          </LayerCard.Body>
        </LayerCard>
      )}

      <SectionCard
        title="来源与证据"
        description={REVISION_LABELS[status]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={status === "current" ? "neutral" : "warning"} variant="soft">
              来源修订 {report.dataRevision} · 当前修订 {currentRevision}
            </Badge>
            <Badge variant="outline">报告版本 {report.version}</Badge>
          </div>
        }
        bodyClassName="space-y-4"
      >
        <DescriptionList columns={2}>
          <DescriptionList.Item term="提交身份（服务端记录）">
            <span className="break-all">
              {report.createdBy.kind === "human" ? "用户" : `API 密钥 ${report.createdBy.keyId}`}
            </span>
          </DescriptionList.Item>
          <DescriptionList.Item term="创建 / 更新">
            <span className="tabular-nums">
              {formatLocalDateTime(report.createdAt)} / {formatLocalDateTime(report.updatedAt)}
            </span>
          </DescriptionList.Item>
          <DescriptionList.Item term="外部标识">
            <span className="font-mono">{report.externalId ?? "未提供"}</span>
          </DescriptionList.Item>
          <DescriptionList.Item term="描述标签（未经验证）">
            {report.author ?? "未提供作者"} · {report.model ?? "未提供模型"}
          </DescriptionList.Item>
        </DescriptionList>

        <p className="text-basalt-xs text-basalt-muted-foreground">
          证据资源 ID
          已在保存时由服务端核对归属；外部提交还需对应读取权限。这不验证正文结论、作者标签或修订声明，不构成产品操作指令或投资建议。
        </p>

        {uniqueEvidence.length ? (
          <ul className="space-y-2">
            {uniqueEvidence.map(([key, ev]) => (
              <li key={key}>
                <LayerCard.Well outlined className="text-basalt-sm">
                  <p className="font-medium text-basalt-foreground">
                    {ev.resource} · 数据修订 {ev.dataRevision}
                  </p>
                  <p className="mt-1 break-all font-mono text-basalt-xs text-basalt-muted-foreground">
                    {ev.ids.length ? ev.ids.join(", ") : "未提供记录标识"}
                  </p>
                </LayerCard.Well>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-basalt-sm text-basalt-muted-foreground">未提供结构化证据。</p>
        )}
      </SectionCard>

      <ConfirmDialog
        open={deleteSnapshot !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteSnapshot(null);
        }}
        title="删除报告？"
        description={
          <>
            此操作无法撤销，外部标识仍保留以阻止延迟请求重新创建。
            {error && (
              <span role="alert" className="block text-basalt-danger">
                {error}
              </span>
            )}
          </>
        }
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        loading={busy}
        onConfirm={remove}
      />
    </div>
  );
}
