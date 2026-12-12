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
