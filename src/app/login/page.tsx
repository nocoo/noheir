import { Button } from "@nocoo/basalt";
import { ProjectLinks } from "@nocoo/basalt/components/app-header";
import { Link as BasaltLink } from "@nocoo/basalt/components/link";
import { TooltipProvider } from "@nocoo/basalt/components/tooltip";
import { Shield } from "@nocoo/basalt/icons";
import { useSearchParams } from "react-router";
import { EnvironmentSwitch, ThemeToggle } from "@/components/layout/sidebar";
import { getLocalDateString } from "@/lib/local-date";

const BARS = [2, 1, 3, 1, 2, 1, 1, 3, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1];

export default function LoginPage() {
  const error = useSearchParams()[0].get("error");
  const today = getLocalDateString();
  const stamp = `${today.slice(0, 4)}-${today.slice(5, 7)}${today.slice(8, 10)}`;

  return (
    <TooltipProvider delayDuration={150}>
      <div className="relative flex min-h-screen flex-col overflow-hidden bg-basalt-background">
        <div className="absolute top-4 right-4 z-10 flex items-center gap-1">
          <EnvironmentSwitch />
          <ProjectLinks
            github="nocoo/noheir"
            hexly="noheir"
            name="Noheir"
            githubLabel="GitHub repository"
            hexlyLabel="Noheir on hexly.ai"
          />
          <ThemeToggle />
        </div>
        <main className="flex flex-1 items-center justify-center p-4">
          <div
            data-basalt-surface-root=""
            className="relative flex aspect-[54/86] w-72 flex-col overflow-hidden rounded-2xl bg-basalt-card ring-1 ring-basalt-border shadow-basalt-lg"
          >
            <div className="bg-basalt-primary px-5 py-4">
              <div className="flex items-center justify-between">
                <div className="h-4 w-8 rounded-full bg-basalt-background/80" aria-hidden="true" />
                <div className="flex items-center gap-2">
                  <Shield
                    className="size-4 text-basalt-primary-foreground"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span className="text-basalt-sm font-semibold text-basalt-primary-foreground">
                    noheir
                  </span>
                </div>
                <span className="text-basalt-xs font-medium tracking-widest text-basalt-primary-foreground/70 uppercase">
                  财务
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="font-mono text-basalt-xs tracking-wider text-basalt-primary-foreground/50">
                  ID {stamp}
                </span>
                <div className="flex h-6 items-stretch gap-px" aria-hidden="true">
                  {BARS.map((w, i) => (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative barcode
                      key={i}
                      className="rounded-xs bg-basalt-primary-foreground"
                      style={{ width: `${w * 1.5}px`, opacity: i % 3 === 0 ? 0.9 : 0.5 }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-1 flex-col items-center px-6 pt-6 pb-14">
              <div className="size-24 p-2.5">
                <img
                  src="/logo-80.png"
                  alt="noheir"
                  width={96}
                  height={96}
                  className="size-full object-contain"
                />
              </div>
              <h1 className="mt-5 text-basalt-lg font-semibold text-basalt-foreground">
                个人财务管理
              </h1>
              <p className="mt-1 text-basalt-xs text-basalt-muted-foreground">
                登录以管理你的财务数据
              </p>
              {error && (
                <div
                  role="alert"
                  className="mt-3 w-full rounded-basalt-lg bg-basalt-danger/10 px-3 py-2 text-center text-basalt-xs text-basalt-danger"
                >
                  {error === "AccessDenied"
                    ? "访问被拒绝，你的账号未获授权。"
                    : "登录失败，请重试。"}
                </div>
              )}
              <div className="mt-5 h-px w-full bg-basalt-border" />
              <div className="flex-1" />
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => {
                  window.location.href = "/";
                }}
                className="w-full cursor-pointer rounded-xl"
              >
                <Shield className="size-4" aria-hidden="true" />
                Cloudflare Access 登录
              </Button>
              <p className="mt-3 text-center text-basalt-xs leading-relaxed text-basalt-muted-foreground/80">
                本站由 Cloudflare Access 统一保护，登录后可在财务设置中查看服务条款与隐私政策
              </p>
            </div>

            <div className="absolute right-0 bottom-0 left-0 flex items-center justify-center border-t border-basalt-border bg-basalt-secondary/50 py-2.5">
              <div className="flex items-center gap-1.5">
                <div className="size-1.5 rounded-full bg-basalt-success" aria-hidden="true" />
                <span className="text-basalt-xs text-basalt-muted-foreground">安全认证</span>
              </div>
            </div>
          </div>
        </main>
        <footer className="py-4 text-center text-basalt-xs text-basalt-muted-foreground">
          由{" "}
          <BasaltLink
            href="https://github.com/nocoo/noheir"
            target="_blank"
            rel="noopener noreferrer"
          >
            noheir
          </BasaltLink>{" "}
          驱动
        </footer>
      </div>
    </TooltipProvider>
  );
}
