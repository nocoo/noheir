import { Button } from "@nocoo/basalt";
import { LoadingScreen } from "@nocoo/basalt/components/loading-screen";
import { Shield } from "@nocoo/basalt/icons";
import { Suspense } from "react";
import { useSearchParams } from "react-router";
import { EnvironmentSwitch } from "@/components/environment-switch";
import { GithubIcon } from "@/components/icons/github-icon";
import { HeaderTooltip, HexlyLink } from "@/components/layout/header-links";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const BARS = [2, 1, 3, 1, 2, 1, 1, 3, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1];

function LoginContent() {
  const [searchParams] = useSearchParams();
  const error = searchParams.get("error");
  const now = new Date();
  const stamp = `${now.getFullYear()}-${now.toISOString().slice(5, 10).replace("-", "")}`;

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-basalt-background">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 70% 55% at 50% 50%, hsl(var(--basalt-foreground) / 0.045) 0%, transparent 100%)",
        }}
      />
      <div className="absolute top-4 right-4 z-10 flex items-center gap-1">
        <EnvironmentSwitch />
        <HeaderTooltip label="GitHub repository">
          <a
            href="https://github.com/nocoo/noheir"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub repository"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-basalt-muted-foreground transition-colors hover:bg-basalt-accent hover:text-basalt-foreground"
          >
            <GithubIcon className="h-[18px] w-[18px]" aria-hidden="true" strokeWidth={1.5} />
          </a>
        </HeaderTooltip>
        <HexlyLink />
        <ThemeToggle />
      </div>
      <div className="flex flex-1 items-center justify-center p-4">
        <div
          data-basalt-surface-root=""
          className="relative flex aspect-[54/86] w-72 flex-col overflow-hidden rounded-2xl bg-basalt-card ring-1 ring-black/[0.08] shadow-basalt-lg dark:ring-white/[0.06]"
        >
          <div className="bg-basalt-primary px-5 py-4">
            <div className="flex items-center justify-between">
              <div className="h-4 w-8 rounded-full bg-basalt-background/80 shadow-inner" />
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-basalt-primary-foreground" strokeWidth={1.5} />
                <span className="text-sm font-semibold text-basalt-primary-foreground">noheir</span>
              </div>
              <span className="text-[10px] font-medium tracking-widest text-basalt-primary-foreground/60 uppercase">
                财务
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <span className="font-mono text-[9px] tracking-wider text-basalt-primary-foreground/40">
                ID {stamp}
              </span>
              <div className="flex h-6 items-stretch gap-[1.5px]">
                {BARS.map((w, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length decorative barcode
                    key={i}
                    className="rounded-[0.5px] bg-basalt-primary-foreground"
                    style={{ width: `${w * 1.5}px`, opacity: i % 3 === 0 ? 0.9 : 0.5 }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col items-center px-6 pt-6 pb-14">
            <div className="h-24 w-24 p-2.5">
              <img
                src="/logo-80.png"
                alt="noheir"
                width={96}
                height={96}
                className="h-full w-full object-contain"
              />
            </div>
            <h1 className="mt-5 text-lg font-semibold text-basalt-foreground">个人财务管理</h1>
            <p className="mt-1 text-xs text-basalt-muted-foreground">登录以管理你的财务数据</p>

            {error && (
              <div className="mt-3 w-full rounded-lg bg-basalt-destructive/10 px-3 py-2 text-center text-xs text-basalt-destructive">
                {error === "AccessDenied" ? "访问被拒绝，你的账号未获授权。" : "登录失败，请重试。"}
              </div>
            )}

            <div className="mt-5 h-px w-full bg-basalt-border" />
            <div className="flex-1" />

            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                window.location.href = "/";
              }}
              className="w-full cursor-pointer rounded-xl"
            >
              <Shield className="h-4 w-4" />
              Cloudflare Access 登录
            </Button>
            <p className="mt-3 text-center text-[10px] leading-relaxed text-basalt-muted-foreground/60">
              登录即表示你同意我们的服务条款和隐私政策
            </p>
          </div>

          <div className="absolute right-0 bottom-0 left-0 flex items-center justify-center border-t border-basalt-border bg-basalt-secondary/50 py-2.5">
            <div className="flex items-center gap-1.5">
              <div className="h-1.5 w-1.5 rounded-full bg-basalt-success" />
              <span className="text-[10px] text-basalt-muted-foreground">安全认证</span>
            </div>
          </div>
        </div>
      </div>
      <footer className="py-4 text-center text-xs text-basalt-muted-foreground">
        由{" "}
        <a
          href="https://github.com/nocoo/noheir"
          target="_blank"
          rel="noopener noreferrer"
          className="text-basalt-primary transition-colors hover:text-basalt-primary/80"
        >
          noheir
        </a>{" "}
        驱动
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingScreen label="加载中..." />}>
      <LoginContent />
    </Suspense>
  );
}
