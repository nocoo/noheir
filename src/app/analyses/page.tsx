import { Badge, Button, LayerCard } from "@nocoo/basalt";
import { DatePicker } from "@nocoo/basalt/components/date-picker";
import { PageHeader } from "@nocoo/basalt/components/page-header";
import { ChevronLeft, ChevronRight, FileText, Plus } from "@nocoo/basalt/icons";
import { useEffect, useState } from "react";
import { Link, useLoaderData, useNavigate, useNavigation, useSearchParams } from "react-router";

import { type DataTableColumn, FinanceDataTable } from "@/components/shared/finance-table";
import { SelectField } from "@/components/shared/ui-primitives";
import { FilterChip, UrlFilterBar } from "@/components/shared/url-filter-bar";
import { buildAnalysisFilters } from "@/domain/analyses";
import type { Analysis } from "@/domain/api-contract";
import { financeApi } from "@/lib/finance-api";
import { formatLocalDateTime } from "@/lib/local-date";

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

const COLUMNS: DataTableColumn<Analysis>[] = [
  {
    id: "title",
    header: "报告标题",
    sortValue: (row) => row.title,
    accessor: (row) => (
      <div className="min-w-0">
        <Link
          className="font-medium text-basalt-primary hover:underline"
          to={`/analyses/${encodeURIComponent(row.id)}`}
        >
          {row.title}
        </Link>
        {row.author && (
          <p className="truncate text-basalt-xs text-basalt-muted-foreground">{row.author}</p>
        )}
      </div>
    ),
  },
  {
    id: "period",
    header: "统计期间",
    sortValue: (row) => row.periodStart,
    accessor: (row) => (
      <span className="tabular-nums text-basalt-muted-foreground">
        {row.periodStart} – {row.periodEnd}
      </span>
    ),
  },
  {
    id: "currencies",
    header: "币种",
    sortable: false,
    accessor: (row) => (
      <div className="flex flex-wrap gap-1">
        {row.currencies.map((cur) => (
          <Badge key={cur} variant="soft" tone="neutral">
            {cur}
          </Badge>
        ))}
      </div>
    ),
  },
  {
    id: "source",
    header: "提交来源 / 修订",
    sortValue: (row) => row.dataRevision,
    accessor: (row) => (
      <div className="text-basalt-xs text-basalt-muted-foreground">
        <div>{row.createdBy.kind === "human" ? "用户提交" : `API 密钥 ${row.createdBy.keyId}`}</div>
        <div className="tabular-nums">
          来源修订 {row.dataRevision} · v{row.version}
        </div>
      </div>
    ),
  },
  {
    id: "updatedAt",
    header: "更新时间",
    textAlign: "end",
    sortValue: (row) => row.updatedAt,
    accessor: (row) => (
      <span className="tabular-nums text-basalt-muted-foreground">
        {formatLocalDateTime(row.updatedAt)}
      </span>
    ),
  },
];

export default function AnalysesPage() {
  const { result, currentRevision } = useLoaderData<typeof analysesLoader>();
  const loading = useNavigation().state !== "idle";
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const currentCursor = params.get("cursor");
  const [draft, setDraft] = useState(() => readDraft(params));
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setDraft(readDraft(new URLSearchParams(query)));
  }, [query]);

  const applyFilters = (nextDraft = draft) => {
    try {
      const nextParams = buildAnalysisFilters(params, nextDraft);
      nextParams.delete("cursor");
      setCursorStack([]);
      setParams(nextParams);
      setError("");
    } catch {
      setError("请检查筛选日期与币种（结束日期不能早于开始日期）。");
    }
  };

  const resetFilters = () => {
    setCursorStack([]);
    setParams({});
    setError("");
  };

  const goNextPage = () => {
    if (!result.meta.nextCursor) return;
    const nextParams = buildAnalysisFilters(params);
    nextParams.set("cursor", result.meta.nextCursor);
    setCursorStack((prev) => [...prev, currentCursor]);
    setParams(nextParams);
  };

  const goPrevPage = () => {
    if (cursorStack.length === 0) {
      if (!currentCursor) return;
      const nextParams = buildAnalysisFilters(params);
      nextParams.delete("cursor");
      setParams(nextParams);
      return;
    }
    const prevCursor = cursorStack[cursorStack.length - 1] ?? null;
    setCursorStack((prev) => prev.slice(0, -1));
    const nextParams = buildAnalysisFilters(params);
    if (prevCursor) nextParams.set("cursor", prevCursor);
    else nextParams.delete("cursor");
    setParams(nextParams);
  };

  const activeFilterCount = [
    params.get("q"),
    params.get("currency"),
    params.get("startDate"),
    params.get("endDate"),
  ].filter(Boolean).length;

  return (
    <div className="space-y-basalt-layout" aria-busy={loading}>
      <PageHeader
        title="分析报告"
        description="保存、检索与核对财务报告及其来源证据。"
        actions={
          <Button onClick={() => setCreating(true)} disabled={creating}>
            <Plus className="mr-1.5 size-4" />
            新建报告
          </Button>
        }
        filters={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyFilters();
            }}
            className="w-full"
          >
            <UrlFilterBar
              label="分析报告筛选"
              search={draft.q}
              onSearchChange={(q) => setDraft((d) => ({ ...d, q }))}
              searchPlaceholder="搜索报告标题 (按 / 聚焦)"
              enableSlashShortcut
              active={activeFilterCount > 0}
              onClear={resetFilters}
              chips={
                activeFilterCount > 0 ? (
                  <>
                    {params.get("q") && (
                      <FilterChip
                        label="标题"
                        value={params.get("q") ?? ""}
                        onRemove={() => applyFilters({ ...draft, q: "" })}
                      />
                    )}
                    {params.get("currency") && (
                      <FilterChip
                        label="币种"
                        value={params.get("currency") ?? ""}
                        onRemove={() => applyFilters({ ...draft, currency: "" })}
                      />
                    )}
                    {params.get("startDate") && (
                      <FilterChip
                        label="起"
                        value={params.get("startDate") ?? ""}
                        onRemove={() => applyFilters({ ...draft, startDate: "" })}
                      />
                    )}
                    {params.get("endDate") && (
                      <FilterChip
                        label="止"
                        value={params.get("endDate") ?? ""}
                        onRemove={() => applyFilters({ ...draft, endDate: "" })}
                      />
                    )}
                  </>
                ) : undefined
              }
            >
              <SelectField
                ariaLabel="按币种筛选"
                value={draft.currency || "all"}
                allOption={{ label: "全部币种" }}
                options={["CNY", "USD", "HKD"]}
                triggerClassName="w-28"
                onChange={(v) => {
                  const currency = v === "all" ? "" : v;
                  const nextDraft = { ...draft, currency };
                  setDraft(nextDraft);
                  applyFilters(nextDraft);
                }}
              />
              <DatePicker
                aria-label="期间起点"
                value={draft.startDate}
                onChange={(startDate) => setDraft((d) => ({ ...d, startDate }))}
                locale="zh-CN"
                timeZone="Asia/Shanghai"
                weekStartsOn={1}
                labels={{
                  calendar: "期间起点",
                  previousMonth: "上个月",
                  nextMonth: "下个月",
                  placeholder: "期间起点",
                }}
              />
              <DatePicker
                aria-label="期间终点"
                value={draft.endDate}
                onChange={(endDate) => setDraft((d) => ({ ...d, endDate }))}
                locale="zh-CN"
                timeZone="Asia/Shanghai"
                weekStartsOn={1}
                labels={{
                  calendar: "期间终点",
                  previousMonth: "上个月",
                  nextMonth: "下个月",
                  placeholder: "期间终点",
                }}
              />
              <Button type="submit" variant="outline" size="sm" loading={loading}>
                筛选
              </Button>
            </UrlFilterBar>
          </form>
        }
      />

      {error && (
        <p role="alert" className="text-basalt-sm text-basalt-danger">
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
        <LayerCard.Header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-basalt-sm font-medium text-basalt-foreground">
            <FileText className="size-basalt-icon text-basalt-primary" />
            <span>本页 {result.meta.returned ?? result.data.length} 份报告</span>
            <Badge tone="neutral" variant="soft" className="tabular-nums">
              当前财务修订 {currentRevision}
            </Badge>
          </div>
          {(currentCursor || result.meta.hasMore) && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!currentCursor || loading}
                onClick={goPrevPage}
              >
                <ChevronLeft className="mr-1 size-3.5" />
                上一页
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!result.meta.hasMore || !result.meta.nextCursor || loading}
                onClick={goNextPage}
              >
                下一页
                <ChevronRight className="ml-1 size-3.5" />
              </Button>
            </div>
          )}
        </LayerCard.Header>
        <LayerCard.Body className="p-0">
          <FinanceDataTable
            aria-label="分析报告列表"
            data={result.data}
            columns={COLUMNS}
            getRowId={(row) => row.id}
            loading={loading}
            pageSize={50}
            emptyTitle="暂无匹配报告"
            emptyDescription="调整筛选条件或点击右上角“新建报告”创建第一份分析报告。"
          />
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
