import { PageHeader } from "@nocoo/basalt/components/page-header";
import { FileText, ShieldCheck } from "@nocoo/basalt/icons";
import type { ComponentType } from "react";

import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";

function LegalPage({
  icon,
  title,
  description,
  cardTitle,
  sections,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  cardTitle: string;
  sections: ReadonlyArray<readonly [string, string]>;
}) {
  return (
    <div className="space-y-basalt-layout">
      <PageHeader title={<PageTitle icon={icon}>{title}</PageTitle>} description={description} />
      <SectionCard title={cardTitle} description="最后更新：2026年12月" bodyClassName="space-y-4">
        {sections.map(([heading, body]) => (
          <section key={heading} className="space-y-1">
            <h2 className="text-basalt-base font-semibold">{heading}</h2>
            <p className="text-basalt-sm text-basalt-muted-foreground">{body}</p>
          </section>
        ))}
      </SectionCard>
    </div>
  );
}

const PRIVACY_SECTIONS = [
  [
    "1. 数据收集",
    "本应用不收集任何用户数据。所有财务数据直接存储在用户自己的 Cloudflare D1 数据库中，通过加密通道传输，我们不持有任何中间数据。",
  ],
  [
    "2. 数据存储",
    "用户数据存储在 Cloudflare D1 数据库中，数据位于用户选择的区域。数据库访问仅通过经过身份验证的 Worker API，由 Cloudflare Access 进行统一保护。",
  ],
  [
    "3. 外部访问与报告",
    "外部工具只能通过用户授予范围且未过期的 API 密钥访问财务数据。报告内容由用户或外部工具提交，本应用不调用模型服务。密钥可随时撤销。",
  ],
  [
    "4. Cookie 与追踪",
    "本应用不使用 Cookie 进行用户追踪，不使用第三方分析服务，不嵌入任何追踪像素或社交媒体插件。",
  ],
  [
    "5. 数据删除",
    "用户可以随时通过「数据管理」导出 JSON 备份或清除所有财务记录、产品、资金单元及偏好设置；该操作不可撤销。身份认证由 Cloudflare Access 独立管理。",
  ],
] as const;

const TERMS_SECTIONS = [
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

export function PrivacyPage() {
  return (
    <LegalPage
      icon={ShieldCheck}
      title="隐私政策"
      description="我们重视并保护您的隐私"
      cardTitle="隐私说明"
      sections={PRIVACY_SECTIONS}
    />
  );
}

export function TermsPage() {
  return (
    <LegalPage
      icon={FileText}
      title="服务条款"
      description="使用本应用即表示您同意以下条款"
      cardTitle="条款详情"
      sections={TERMS_SECTIONS}
    />
  );
}
