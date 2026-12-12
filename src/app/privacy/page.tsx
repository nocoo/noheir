import { PageHeader } from "@nocoo/basalt/components/page-header";
import { ShieldCheck } from "@nocoo/basalt/icons";
import { PageTitle, SectionCard } from "@/components/shared/ui-primitives";

const SECTIONS = [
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
    "用户可以随时通过数据管理功能导出或删除所有数据。删除账户将永久清除所有相关数据，此操作不可撤销。",
  ],
] as const;

export default function PrivacyPage() {
  return (
    <div className="space-y-basalt-layout">
      <PageHeader
        title={<PageTitle icon={ShieldCheck}>隐私政策</PageTitle>}
        description="我们重视并保护您的隐私"
      />
      <SectionCard title="隐私说明" description="最后更新：2026年1月" bodyClassName="space-y-4">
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
