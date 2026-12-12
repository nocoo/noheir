import { ContentIsland } from "@nocoo/basalt";
import { AppHeader, AppHeaderMenuButton, ProjectLinks } from "@nocoo/basalt/components/app-header";
import {
  AppMain,
  AppSkipLink,
  AppShell as BasaltAppShell,
} from "@nocoo/basalt/components/app-shell";
import { Badge } from "@nocoo/basalt/components/badge";
import { SidebarDrawer } from "@nocoo/basalt/components/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@nocoo/basalt/components/tooltip";
import { Suspense, useEffect, useId, useMemo, useRef } from "react";
import { Outlet, useLoaderData, useLocation } from "react-router";
import { EnvironmentSwitch } from "@/components/environment-switch";
import { useIsMobile } from "@/hooks/use-mobile";
import { ALL_NAV_ITEMS, isNavItemActive, NAV_GROUPS } from "@/lib/navigation";
import { GlobalYearSelector } from "./global-year-selector";
import { MobileNavProvider, useMobileNav } from "./mobile-nav-context";
import { PersistedSidebarProvider, Sidebar } from "./sidebar";
import { ThemeToggle } from "./theme-toggle";
import { YearProvider } from "./year-context";

const CNY_SUMMARY_ROUTES = new Set([
  "/",
  "/income",
  "/expense",
  "/savings",
  "/compare",
  "/freedom",
  "/financial-health",
  "/account",
  "/account-detail",
  "/flow",
  "/funds",
  "/warehouse",
  "/capital-logs",
  "/capital-decisions",
  "/liquidity",
  "/strategy",
  "/plan/calendar",
  "/manage",
]);

function buildBreadcrumbs(pathname: string): { label: string; href?: string }[] {
  const navItem = ALL_NAV_ITEMS.find((item) => isNavItemActive(pathname, item.href));
  if (!navItem || navItem.href === "/") return [];
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i.href === navItem.href));
  return [
    ...(group && group.label !== navItem.label ? [{ label: group.label }] : []),
    { label: navItem.label },
  ];
}

function AppShellInner() {
  const isMobile = useIsMobile();
  const { mobileOpen, setMobileOpen } = useMobileNav();
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerId = useId();
  const { pathname } = useLocation();

  // biome-ignore lint/correctness/useExhaustiveDependencies: close drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  useEffect(() => {
    if (!isMobile) setMobileOpen(false);
  }, [isMobile, setMobileOpen]);

  const breadcrumbs = useMemo(
    () => [{ label: "首页", href: "/" }, ...buildBreadcrumbs(pathname)],
    [pathname],
  );

  return (
    <TooltipProvider delayDuration={150}>
      <BasaltAppShell layout="workspace">
        <AppSkipLink>跳到主要内容</AppSkipLink>

        {!isMobile && (
          <PersistedSidebarProvider>
            <Sidebar ariaLabel="主导航" />
          </PersistedSidebarProvider>
        )}

        {isMobile && (
          <SidebarDrawer
            id={drawerId}
            open={mobileOpen}
            onOpenChange={setMobileOpen}
            returnFocusRef={menuButton}
            title="导航菜单"
            description="浏览 noheir 页面"
          >
            <Sidebar
              ariaLabel="主导航抽屉"
              variant="mobile"
              onNavigate={() => setMobileOpen(false)}
              onDismiss={() => setMobileOpen(false)}
            />
          </SidebarDrawer>
        )}

        <AppMain>
          <AppHeader
            leading={
              isMobile ? (
                <AppHeaderMenuButton
                  ref={menuButton}
                  label="打开导航"
                  aria-controls={drawerId}
                  aria-expanded={mobileOpen}
                  onClick={() => setMobileOpen(true)}
                />
              ) : null
            }
            breadcrumbs={breadcrumbs}
            breadcrumbsLabel="面包屑导航"
            actions={
              <>
                {CNY_SUMMARY_ROUTES.has(pathname) && !isMobile && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge tone="neutral" className="cursor-help font-mono">
                        CNY
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent>
                      金额汇总仅统计 CNY（人民币），不做跨币种汇率折算；多币种记录仍完整保留。
                    </TooltipContent>
                  </Tooltip>
                )}
                {!isMobile && <EnvironmentSwitch />}
                <Suspense>
                  <GlobalYearSelector />
                </Suspense>
                <ProjectLinks
                  github="nocoo/noheir"
                  hexly="noheir"
                  name="Noheir"
                  githubLabel="GitHub repository"
                  hexlyLabel="Noheir on hexly.ai"
                />
                <ThemeToggle />
              </>
            }
          />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col px-basalt-space-lg pb-basalt-space-lg md:px-basalt-layout-sm md:pb-basalt-layout-sm">
            <ContentIsland>
              <div key={pathname} className="animate-route-enter">
                <Suspense>
                  <Outlet />
                </Suspense>
              </div>
            </ContentIsland>
          </div>
        </AppMain>
      </BasaltAppShell>
    </TooltipProvider>
  );
}

export function AppShell() {
  const years = useLoaderData<number[]>();
  return (
    <MobileNavProvider>
      <YearProvider years={years}>
        <AppShellInner />
      </YearProvider>
    </MobileNavProvider>
  );
}
