import {
  Button,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPalette as BasaltCommandPalette,
  CommandSeparator,
  ContentIsland,
  DialogClose,
} from "@nocoo/basalt";
import { AppHeader, AppHeaderMenuButton, ProjectLinks } from "@nocoo/basalt/components/app-header";
import {
  AppMain,
  AppShell as BasaltAppShell,
  AppSkipLink,
} from "@nocoo/basalt/components/app-shell";
import { SidebarDrawer, SidebarProvider } from "@nocoo/basalt/components/sidebar";
import { Skeleton } from "@nocoo/basalt/components/skeleton";
import { Toaster } from "@nocoo/basalt/components/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@nocoo/basalt/components/tooltip";
import { AlertCircle, RefreshCw, XIcon } from "@nocoo/basalt/icons";
import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  buildBreadcrumbsForPath,
  EXTRA_ROUTE_META,
  getPageTitleForPath,
  NAV_GROUPS,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";

import { GlobalYearSelector } from "./global-year-selector";
import { EnvironmentSwitch, Sidebar, ThemeToggle } from "./sidebar";
import { YearProvider } from "./year-context";

const CNY_SUMMARY_ROUTES = new Set(
  "/ /cashflow /compare /health /accounts /capital /capital/units /capital/logs /capital/products /plan /data".split(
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

const TitleOverrideContext = createContext<((title: string | null) => void) | null>(null);

export function RootLayout() {
  const [open, setOpen] = useState(false);
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const matches = useMatches();
  const dynamicTitle = extractDynamicTitle(matches);
  useEffect(() => {
    document.title = titleOverride ?? getPageTitleForPath(pathname, dynamicTitle);
  }, [pathname, dynamicTitle, titleOverride]);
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
    <TitleOverrideContext.Provider value={setTitleOverride}>
      <Outlet />
      <BasaltCommandPalette open={open} onOpenChange={setOpen}>
        <CommandInput
          placeholder="搜索页面或功能..."
          trailing={
            <DialogClose asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close">
                <XIcon aria-hidden="true" />
              </Button>
            </DialogClose>
          }
        />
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
      </BasaltCommandPalette>
      <Toaster />
    </TitleOverrideContext.Provider>
  );
}

export function RouteErrorBoundary() {
  const error = useRouteError();
  const isNotFound = isRouteErrorResponse(error) && error.status === 404;
  const setTitleOverride = useContext(TitleOverrideContext);
  useEffect(() => {
    const title = isNotFound ? "页面不存在 - noheir" : "数据加载失败 - noheir";
    if (setTitleOverride) {
      setTitleOverride(title);
      return () => setTitleOverride(null);
    }
    document.title = title;
    return undefined;
  }, [isNotFound, setTitleOverride]);
  const message = isNotFound
    ? "您访问的页面不存在或已被移动。"
    : isRouteErrorResponse(error)
      ? error.data?.message || `请求失败 (${error.status}): ${error.statusText}`
      : error instanceof Error
        ? error.message
        : "加载财务数据失败，请重试。";
  return (
    <div className="flex min-h-100 flex-col items-center justify-center p-6 text-center">
      <div className="mb-4 rounded-basalt-full bg-basalt-danger/10 p-4 text-basalt-danger">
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
          <Button onClick={() => window.location.reload()} variant="outline">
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
    <div
      role="status"
      className="flex min-h-dvh w-full bg-basalt-background"
      aria-busy="true"
      aria-label="正在加载财务工作区"
    >
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-basalt-border/70 bg-basalt-background p-4 md:flex">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-3">
              <Skeleton variant="circle" width={24} height={24} />
              <Skeleton variant="line" width={72} height={16} />
            </div>
            <Skeleton variant="block" width={24} height={24} />
          </div>
          {(
            [
              ["g-overview", ["i1", "i2", "i3"]],
              ["g-cashflow", ["i1", "i2"]],
              ["g-capital", ["i1", "i2", "i3", "i4"]],
              ["g-system", ["i1", "i2", "i3"]],
            ] as const
          ).map(([groupId, items]) => (
            <div key={groupId} className="space-y-2">
              <Skeleton variant="line" width={56} height={11} className="ml-2" />
              <div className="space-y-2">
                {items.map((itemId, i) => (
                  <div key={itemId} className="flex items-center gap-3 px-2 py-2">
                    <Skeleton variant="circle" width={16} height={16} />
                    <Skeleton variant="line" width={i % 2 === 0 ? 84 : 68} height={14} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t border-basalt-border/60 pt-4">
          <Skeleton variant="circle" width={32} height={32} />
          <div className="space-y-2">
            <Skeleton variant="line" width={88} height={13} />
            <Skeleton variant="line" width={120} height={11} />
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-6">
          <Skeleton variant="line" width={104} height={14} />
          <div className="flex items-center gap-2">
            <Skeleton variant="block" width={92} height={30} />
            <Skeleton variant="circle" width={28} height={28} />
            <Skeleton variant="circle" width={28} height={28} />
          </div>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col px-basalt-space-lg pb-basalt-space-lg md:px-basalt-layout-sm md:pb-basalt-layout-sm">
          <ContentIsland>
            <DashboardSkeleton />
          </ContentIsland>
        </div>
      </div>
    </div>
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
      <BasaltAppShell layout="responsive">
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
          <SidebarProvider storageKey="noheir:sidebar-collapsed">
            <Sidebar ariaLabel="主导航" />
          </SidebarProvider>
        )}
        <AppMain className="relative">
          {isBusy && (
            <div
              role="progressbar"
              aria-label="页面加载中"
              className="pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-basalt-primary/15"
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
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label="币种汇总口径：仅统计 CNY"
                        className="font-mono text-basalt-xs text-basalt-muted-foreground"
                      >
                        CNY
                      </Button>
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
          </div>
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
