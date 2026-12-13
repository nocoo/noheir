import {
  CommandPalette as BasaltCommandPalette,
  Button,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  ContentIsland,
} from "@nocoo/basalt";
import { AppHeader, AppHeaderMenuButton, ProjectLinks } from "@nocoo/basalt/components/app-header";
import {
  AppMain,
  AppSkipLink,
  AppShell as BasaltAppShell,
} from "@nocoo/basalt/components/app-shell";
import { Badge } from "@nocoo/basalt/components/badge";
import { SidebarDrawer } from "@nocoo/basalt/components/sidebar";
import { Skeleton } from "@nocoo/basalt/components/skeleton";
import { Toaster } from "@nocoo/basalt/components/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@nocoo/basalt/components/tooltip";
import { AlertCircle, RefreshCw } from "@nocoo/basalt/icons";
import { Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  isRouteErrorResponse,
  Link,
  Outlet,
  useLoaderData,
  useLocation,
  useMatches,
  useNavigate,
  useNavigation,
  useRevalidator,
  useRouteError,
} from "react-router";
import { DashboardSkeleton } from "@/components/shared/page-skeleton";
import { ModalClose } from "@/components/shared/ui-primitives";
import { buildBreadcrumbsForPath, EXTRA_ROUTE_META, NAV_GROUPS } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { GlobalYearSelector } from "./global-year-selector";
import { EnvironmentSwitch, PersistedSidebarProvider, Sidebar, ThemeToggle } from "./sidebar";
import { YearProvider } from "./year-context";

const CNY_SUMMARY_ROUTES = new Set(
  "/ /income /expense /savings /compare /freedom /financial-health /account /account-detail /flow /funds /warehouse /capital-logs /capital-decisions /liquidity /strategy /plan/calendar /manage".split(
    " ",
  ),
);

function useIsMobile() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 767px)");
    const sync = () => setMobile(window.innerWidth < 768);
    mql.addEventListener("change", sync);
    sync();
    return () => mql.removeEventListener("change", sync);
  }, []);
  return mobile;
}

function extractDynamicTitle(matches: ReturnType<typeof useMatches>): string | null {
  for (let i = matches.length - 1; i >= 0; i--) {
    const data = matches[i]?.loaderData as Record<string, unknown> | null | undefined;
    const report = data?.report as { title?: unknown } | undefined;
    if (typeof report?.title === "string" && report.title.trim()) return report.title.trim();
  }
  return null;
}

export function RootLayout() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);
  return (
    <>
      <Outlet />
      <BasaltCommandPalette open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="搜索页面或功能..." className="pr-10" />
        <CommandList>
          <CommandEmpty>未找到匹配结果</CommandEmpty>
          {NAV_GROUPS.map((group, i) => (
            <div key={group.label}>
              {i > 0 && <CommandSeparator />}
              <CommandGroup heading={group.label}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${group.label} ${item.label}`}
                    onSelect={() => {
                      setOpen(false);
                      navigate(item.href);
                    }}
                  >
                    <item.icon className="mr-2 size-basalt-icon" />
                    {item.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            </div>
          ))}
          {EXTRA_ROUTE_META.length > 0 && (
            <div>
              <CommandSeparator />
              <CommandGroup heading="其他页面">
                {EXTRA_ROUTE_META.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${item.parent?.label ?? ""} ${item.label}`}
                    onSelect={() => {
                      setOpen(false);
                      navigate(item.href);
                    }}
                  >
                    {item.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            </div>
          )}
        </CommandList>
        <ModalClose />
      </BasaltCommandPalette>
      <Toaster />
    </>
  );
}

export function RouteErrorBoundary() {
  const error = useRouteError();
  const isNotFound = isRouteErrorResponse(error) && error.status === 404;
  const message = isNotFound
    ? "您访问的页面不存在或已被移动。"
    : isRouteErrorResponse(error)
      ? error.data?.message || `请求失败 (${error.status}): ${error.statusText}`
      : error instanceof Error
        ? error.message
        : "加载财务数据失败，请重试。";
  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center p-6 text-center">
      <div className="mb-4 rounded-full bg-basalt-destructive/10 p-4 text-basalt-destructive">
        <AlertCircle className="size-8" />
      </div>
      <h2 className="mb-2 text-basalt-xl font-semibold">
        {isNotFound ? "页面不存在" : "数据加载失败"}
      </h2>
      <p className="mb-6 max-w-md text-basalt-sm text-basalt-muted-foreground">{message}</p>
      <div className="flex items-center gap-2">
        <Button asChild variant={isNotFound ? "default" : "outline"}>
          <Link to="/">返回首页</Link>
        </Button>
        {!isNotFound && (
          <Button onClick={() => window.location.reload()} variant="outline" className="gap-2">
            <RefreshCw className="size-4" />
            重新加载
          </Button>
        )}
      </div>
    </div>
  );
}

export function ShellHydrateFallback() {
  return (
    <main
      className="flex min-h-dvh w-full flex-col gap-basalt-layout-lg bg-basalt-background p-basalt-layout-lg"
      aria-busy="true"
      aria-label="正在加载财务工作区"
    >
      <div className="flex items-center justify-between gap-4">
        <Skeleton variant="line" className="w-40" />
        <Skeleton variant="line" className="w-28" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="block" height={96} />
        ))}
      </div>
      <Skeleton variant="block" height={360} />
    </main>
  );
}

function AppShellInner() {
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerId = useId();
  const { pathname } = useLocation();
  const matches = useMatches();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const isBusy = navigation.state !== "idle" || revalidator.state !== "idle";
  const dynamicTitle = extractDynamicTitle(matches);

  // biome-ignore lint/correctness/useExhaustiveDependencies: close drawer when route changes
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    if (!isMobile) setMobileOpen(false);
  }, [isMobile]);

  const breadcrumbs = useMemo(
    () => buildBreadcrumbsForPath(pathname, dynamicTitle),
    [pathname, dynamicTitle],
  );

  return (
    <TooltipProvider delayDuration={150}>
      <BasaltAppShell layout="workspace">
        <AppSkipLink>跳到主要内容</AppSkipLink>
        {isMobile ? (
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
        ) : (
          <PersistedSidebarProvider>
            <Sidebar ariaLabel="主导航" />
          </PersistedSidebarProvider>
        )}
        <AppMain className="relative">
          {isBusy && (
            <div
              role="progressbar"
              aria-label="页面加载中"
              className="pointer-events-none absolute inset-x-0 top-0 z-50 h-[2px] overflow-hidden bg-basalt-primary/15"
            >
              <div className="animate-pending-bar h-full w-1/3 bg-basalt-primary" />
            </div>
          )}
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
          <ContentIsland className="mx-basalt-space-lg mb-basalt-space-lg md:mx-basalt-layout-sm md:mb-basalt-layout-sm">
            <div
              aria-busy={isBusy}
              className={cn(
                "animate-route-enter transition-opacity duration-150",
                isBusy && "opacity-70",
              )}
            >
              <Suspense fallback={<DashboardSkeleton />}>
                <Outlet />
              </Suspense>
            </div>
          </ContentIsland>
        </AppMain>
      </BasaltAppShell>
    </TooltipProvider>
  );
}

export function AppShell() {
  return (
    <YearProvider years={useLoaderData<number[]>()}>
      <AppShellInner />
    </YearProvider>
  );
}
