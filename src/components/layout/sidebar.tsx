import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Sidebar as BasaltSidebar,
  SidebarBrand,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarItem,
  SidebarNav,
  SidebarToggle,
  SidebarUser,
} from "@nocoo/basalt";
import {
  ThemeToggle as BasaltThemeToggle,
  type ThemeToggleProps,
} from "@nocoo/basalt/components/theme-toggle";
import { toast } from "@nocoo/basalt/components/toast";
import { ToggleGroup, ToggleGroupItem } from "@nocoo/basalt/components/toggle-group";
import { useState } from "react";
import { Link, useLocation } from "react-router";

import {
  currentEnvironment,
  type EnvironmentMode,
  switchEnvironment,
} from "@/components/environment-runtime";
import { useAuth } from "@/lib/auth-context";
import { isNavItemActive, NAV_GROUPS } from "@/lib/navigation";

import pkg from "../../../package.json";
import { useYear, YEAR_ENABLED_PATHS } from "./year-context";

const buildHrefWithYear = (href: string, year: number) =>
  YEAR_ENABLED_PATHS.has(href) ? `${href}?year=${year}` : href;

export function ThemeToggle({
  "aria-label": ariaLabel = "切换主题",
  ...props
}: ThemeToggleProps = {}) {
  return (
    <BasaltThemeToggle
      aria-label={ariaLabel}
      labels={{ light: "切换为浅色主题", dark: "切换为深色主题", system: "跟随系统主题" }}
      {...props}
    />
  );
}

export function EnvironmentSwitch({ className }: { className?: string } = {}) {
  const environment = currentEnvironment();
  const [pending, setPending] = useState(false);
  if (!environment?.visible) return null;
  const select = async (mode: string) => {
    if (!["demo", "e2e", "prod"].includes(mode)) return;
    setPending(true);
    try {
      await switchEnvironment(mode as EnvironmentMode);
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : "环境切换失败");
    } finally {
      setPending(false);
    }
  };
  return (
    <ToggleGroup
      type="single"
      value={environment.mode}
      onValueChange={select}
      aria-label="环境"
      disabled={environment.locked || pending}
      {...(className ? { className } : {})}
    >
      <ToggleGroupItem value="demo">Demo</ToggleGroupItem>
      <ToggleGroupItem value="e2e">E2E</ToggleGroupItem>
      <ToggleGroupItem value="prod">Prod</ToggleGroupItem>
    </ToggleGroup>
  );
}

interface SidebarProps {
  ariaLabel: string;
  variant?: "desktop" | "mobile";
  className?: string;
  onNavigate?: () => void;
  onDismiss?: () => void;
}

function NoheirSidebarBody({
  variant,
  onNavigate,
  onDismiss,
}: {
  variant?: SidebarProps["variant"];
  onNavigate?: () => void;
  onDismiss?: () => void;
}) {
  const { pathname } = useLocation();
  const { year } = useYear();
  const { user, logout } = useAuth();
  const userName = user?.name ?? "用户";
  const userEmail = user?.email ?? "";

  const avatar = (
    <Avatar>
      {user?.image && <AvatarImage src={user.image} alt={userName} />}
      <AvatarFallback>{userName[0] ?? "?"}</AvatarFallback>
    </Avatar>
  );

  return (
    <>
      <SidebarHeader>
        <SidebarBrand
          logo={
            <Link to="/" aria-label="noheir 首页">
              <img src="/logo-24.png" alt="" width={24} height={24} />
            </Link>
          }
          name="noheir"
          version={`v${pkg.version}`}
          action={
            variant === "mobile" ? (
              <SidebarToggle
                mode="dismiss"
                dismissLabel="关闭导航菜单"
                {...(onDismiss ? { onDismiss } : {})}
              />
            ) : (
              <SidebarToggle expandLabel="展开侧边栏" collapseLabel="收起侧边栏" />
            )
          }
        />
      </SidebarHeader>
      <SidebarNav aria-label="主导航链接">
        {NAV_GROUPS.map((group) => (
          <SidebarGroup
            key={group.label}
            label={group.label}
            defaultOpen={group.defaultOpen ?? true}
          >
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(pathname, item.href);
              return (
                <SidebarItem
                  key={item.href}
                  href={buildHrefWithYear(item.href, year)}
                  icon={<Icon className="size-basalt-icon-lg shrink-0" aria-hidden="true" />}
                  label={item.label}
                  active={active}
                  onClick={onNavigate}
                />
              );
            })}
          </SidebarGroup>
        ))}
      </SidebarNav>
      <SidebarFooter>
        {variant === "mobile" && (
          <div className="mb-basalt-space-lg">
            <EnvironmentSwitch />
          </div>
        )}
        <SidebarUser
          name={userName}
          email={userEmail || undefined}
          avatar={avatar}
          tooltip={userName}
          onSignOut={logout}
          signOutLabel="退出登录"
        />
      </SidebarFooter>
    </>
  );
}

export function Sidebar({
  ariaLabel,
  variant = "desktop",
  className,
  onNavigate,
  onDismiss,
}: SidebarProps) {
  return (
    <BasaltSidebar aria-label={ariaLabel} resizable={false} {...(className ? { className } : {})}>
      <NoheirSidebarBody
        variant={variant}
        {...(onNavigate ? { onNavigate } : {})}
        {...(onDismiss ? { onDismiss } : {})}
      />
    </BasaltSidebar>
  );
}
