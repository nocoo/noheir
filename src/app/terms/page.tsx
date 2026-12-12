import { PageHeader } from "@nocoo/basalt/components/page-header";
import { FileText } from "@nocoo/basalt/icons";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";

const SECTIONS = [
  [
    "1. 服务说明",
    "本应用为个人财务管理工具，提供交易记录、资产分析、数据导入导出等功能。所有数据存储在用户自己的数据库中，我们不会访问、收集或分享您的财务数据。",
  ],
  [
    "2. 数据所有权",
    "用户对其所有财务数据拥有完全所有权。用户可以随时导出或删除其数据。我们不会在未经用户授权的情况下访问或处理用户数据。",
  ],
  [
    "3. 免责声明",
    "本应用提供的分析结果与报告内容仅供参考，不构成任何投资建议。用户应自行判断并承担因使用本应用而产生的任何风险。",
  ],
  ["4. 服务变更", "我们保留随时修改或中断服务的权利。重大变更将提前通知用户。"],
  ["5. 联系方式", "如有任何疑问，请通过项目 GitHub 仓库提交 Issue。"],
] as const;

export default function TermsPage() {
  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={FileText}>服务条款</PageTitle>}
        description="使用本应用即表示您同意以下条款"
      />
      <SectionCard title="条款详情" description="最后更新：2026年1月" bodyClassName="space-y-4">
        {SECTIONS.map(([heading, body]) => (
          <section key={heading} className="space-y-1">
            <h2 className="text-basalt-base font-semibold">{heading}</h2>
            <p className="text-basalt-sm text-basalt-muted-foreground">{body}</p>
          </section>
        ))}
      </SectionCard>
    </div>
  );
}
