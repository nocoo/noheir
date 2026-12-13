import {
  ArrowRightLeft,
  BarChart3,
  CalendarClock,
  Coins,
  CreditCard,
  Database,
  Droplets,
  FileText,
  FileUp,
  GitCompare,
  HeartPulse,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lightbulb,
  type LucideIcon,
  Package,
  PiggyBank,
  Settings,
  Tags,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  Warehouse,
} from "@nocoo/basalt/icons";

export const FEATURE_PLAN_CALENDAR = true;

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
  defaultOpen?: boolean;
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "总览",
    defaultOpen: true,
    items: [
      { href: "/", label: "总览", icon: LayoutDashboard },
      { href: "/financial-health", label: "财务健康", icon: HeartPulse },
      { href: "/analyses", label: "分析报告", icon: FileText },
    ],
  },
  {
    label: "现金流分析",
    defaultOpen: true,
    items: [
      { href: "/savings", label: "储蓄率", icon: PiggyBank },
      { href: "/freedom", label: "财务自由", icon: Target },
      { href: "/income", label: "收入分析", icon: TrendingUp },
      { href: "/expense", label: "支出分析", icon: TrendingDown },
      { href: "/flow", label: "流向分析", icon: ArrowRightLeft },
      { href: "/compare", label: "时段对比", icon: GitCompare },
    ],
  },
  {
    label: "账户管理",
    defaultOpen: true,
    items: [
      { href: "/account", label: "账户总览", icon: Wallet },
      { href: "/account-detail", label: "账户详情", icon: CreditCard },
    ],
  },
  {
    label: "存量资金管理",
    defaultOpen: true,
    items: [
      { href: "/capital-dashboard", label: "资金总览", icon: BarChart3 },
      { href: "/capital-decisions", label: "资金决策", icon: Lightbulb },
      { href: "/warehouse", label: "仓库视图", icon: Warehouse },
      { href: "/capital-logs", label: "时间视图", icon: History },
      { href: "/strategy", label: "策略透视", icon: Layers },
      { href: "/liquidity", label: "流动性梯队", icon: Droplets },
      { href: "/products", label: "产品表", icon: Package },
      { href: "/funds", label: "资金表", icon: Coins },
    ],
  },
  {
    label: "资金计划",
    defaultOpen: true,
    items: [
      { href: "/plan/calendar", label: "日历", icon: CalendarClock },
      { href: "/plan/categories", label: "分类", icon: Tags },
    ],
  },
  {
    label: "系统",
    defaultOpen: true,
    items: [
      { href: "/settings", label: "财务假设", icon: Settings },
      { href: "/api-keys", label: "API 密钥", icon: KeyRound },
      { href: "/account-types", label: "账户设置", icon: Tags },
      { href: "/import", label: "数据导入", icon: FileUp },
      { href: "/manage", label: "数据管理", icon: Database },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export const isNavItemActive = (pathname: string, href: string): boolean =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface ExtraRouteMeta {
  href: string;
  label: string;
  parent?: { label: string; href?: string };
}

export const EXTRA_ROUTE_META: readonly ExtraRouteMeta[] = [
  {
    href: "/category-settings",
    label: "收支分类",
    parent: { label: "财务假设", href: "/settings" },
  },
  { href: "/balance-anchors", label: "余额校准", parent: { label: "账户总览", href: "/account" } },
  { href: "/quality", label: "数据质量", parent: { label: "数据管理", href: "/manage" } },
  { href: "/terms", label: "服务条款", parent: { label: "系统" } },
  { href: "/privacy", label: "隐私政策", parent: { label: "系统" } },
];

export function buildBreadcrumbsForPath(
  pathname: string,
  dynamicLeafLabel?: string | null,
): BreadcrumbItem[] {
  if (pathname === "/") return [{ label: "首页" }];
  const extra = EXTRA_ROUTE_META.find((r) => r.href === pathname);
  if (extra) {
    return [
      { label: "首页", href: "/" },
      ...(extra.parent ? [extra.parent] : []),
      { label: extra.label },
    ];
  }
  const navItem = ALL_NAV_ITEMS.find(
    (item) => item.href !== "/" && isNavItemActive(pathname, item.href),
  );
  if (!navItem) return [{ label: "首页", href: "/" }];
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i.href === navItem.href));
  const isSubRoute = pathname !== navItem.href;
  return [
    { label: "首页", href: "/" },
    ...(group && group.label !== navItem.label ? [{ label: group.label }] : []),
    ...(isSubRoute
      ? [{ label: navItem.label, href: navItem.href }, { label: dynamicLeafLabel || "详情" }]
      : [{ label: navItem.label }]),
  ];
}
