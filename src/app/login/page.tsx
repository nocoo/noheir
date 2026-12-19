import { ProjectLinks } from "@nocoo/basalt/components/app-header";
import { LoginBadge, LoginProviderButton, LoginScreen } from "@nocoo/basalt/components/login-badge";
import { TooltipProvider } from "@nocoo/basalt/components/tooltip";
import { Shield } from "@nocoo/basalt/icons";
import { useSearchParams } from "react-router";

import { EnvironmentSwitch, ThemeToggle } from "@/components/layout/sidebar";
import { getLocalDateString } from "@/lib/local-date";

export default function LoginPage() {
  const error = useSearchParams()[0].get("error");
  const today = getLocalDateString();
  const stamp = `${today.slice(0, 4)}-${today.slice(5, 7)}${today.slice(8, 10)}`;
  const errorMessage = error
    ? error === "AccessDenied"
      ? "访问被拒绝，你的账号未获授权。"
      : "登录失败，请重试。"
    : undefined;

  return (
    <TooltipProvider delayDuration={150}>
      <LoginScreen
        actions={
          <>
            <EnvironmentSwitch />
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
      >
        <LoginBadge
          brandName="noheir"
          brandLogo={
            <Shield
              className="size-4 text-basalt-primary-foreground"
              strokeWidth={1.5}
              aria-hidden="true"
            />
          }
          roleLabel="财务"
          badgeId={`ID ${stamp}`}
          mark={
            <img
              src="/logo-80.png"
              alt="noheir"
              width={80}
              height={80}
              className="size-14 object-contain"
            />
          }
          title="个人财务管理"
          subtitle="登录以管理你的财务数据"
          error={errorMessage}
          status="Cloudflare Access"
        >
          <LoginProviderButton
            provider="cloudflare"
            onClick={() => {
              window.location.href = "/";
            }}
          >
            Cloudflare Access 登录
          </LoginProviderButton>
        </LoginBadge>
      </LoginScreen>
    </TooltipProvider>
  );
}
