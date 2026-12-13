import {
  ArrowRightLeft,
  BarChart3,
  CalendarClock,
  Coins,
  Database,
  FileText,
  FileUp,
  GitCompare,
  HeartPulse,
  History,
  KeyRound,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Settings,
  Wallet,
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
      { href: "/health", label: "财务健康", icon: HeartPulse },
      { href: "/analyses", label: "分析报告", icon: FileText },
    ],
  },
  {
    label: "现金流分析",
    defaultOpen: true,
    items: [
      { href: "/cashflow", label: "收支分析", icon: ArrowRightLeft },
      { href: "/compare", label: "时段对比", icon: GitCompare },
    ],
  },
  {
    label: "账户管理",
    defaultOpen: true,
    items: [{ href: "/accounts", label: "账户管理", icon: Wallet }],
  },
  {
    label: "存量资金管理",
    defaultOpen: true,
    items: [
      { href: "/capital", label: "资金总览", icon: BarChart3 },
      { href: "/capital/units", label: "资金单元", icon: Coins },
      { href: "/capital/logs", label: "投放流水", icon: History },
      { href: "/capital/products", label: "产品目录", icon: Package },
    ],
  },
  {
    label: "资金计划",
    defaultOpen: true,
    items: [{ href: "/plan", label: "资金计划", icon: CalendarClock }],
  },
  {
    label: "系统",
    defaultOpen: true,
    items: [
      { href: "/settings", label: "财务假设", icon: Settings },
      { href: "/api-keys", label: "API 密钥", icon: KeyRound },
      { href: "/import", label: "数据导入", icon: FileUp },
      { href: "/manage", label: "数据管理", icon: Database },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

const matchesHref = (pathname: string, href: string): boolean =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

export const isNavItemActive = (pathname: string, href: string): boolean => {
  if (!matchesHref(pathname, href)) return false;
  if (href === "/") return true;
  return !ALL_NAV_ITEMS.some(
    (other) =>
      other.href !== href && other.href.length > href.length && matchesHref(pathname, other.href),
  );
};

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
  {
    href: "/accounts/settings",
    label: "账户配置",
    parent: { label: "账户管理", href: "/accounts" },
  },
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
