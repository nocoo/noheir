import "@fontsource-variable/inter/index.css";
import "@/app/globals.css";

import { Button } from "@nocoo/basalt/components/button";
import { AccentProvider } from "@nocoo/basalt/providers/accent";
import { LinkProvider } from "@nocoo/basalt/providers/link";
import { ThemeProvider } from "@nocoo/basalt/providers/theme";
import { type ComponentProps, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router";

import { AuthProvider } from "@/lib/auth-context";

import {
  canSelectEnvironment,
  type EnvironmentMode,
  initializeEnvironment,
  selectInitialEnvironment,
} from "./components/environment-runtime";
import { routes } from "./routes";

function RouterLinkAdapter({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  if (/^(https?:|\/\/|mailto:|tel:)/.test(href)) {
    return <a href={href} {...props} />;
  }
  return <Link to={href} {...props} />;
}

function EnvironmentStartupError({ message }: { message: string }) {
  const [error, setError] = useState(message);
  const [pending, setPending] = useState(false);
  const start = async (mode: EnvironmentMode) => {
    setPending(true);
    try {
      await selectInitialEnvironment(mode);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "启动失败");
    } finally {
      setPending(false);
    }
  };
  return (
    <main className="grid min-h-dvh min-w-0 grid-cols-1 place-content-center gap-4 bg-basalt-background p-6 text-basalt-foreground">
      <h1 className="text-basalt-xl font-semibold">环境启动失败</h1>
      <p role="alert" className="max-w-lg text-basalt-sm">
        {error}
      </p>
      {canSelectEnvironment() && (
        <div className="flex gap-2">
          {(["demo", "e2e", "prod"] as const).map((mode) => (
            <Button key={mode} disabled={pending} onClick={() => start(mode)}>
              {mode === "demo" ? "Demo" : mode === "e2e" ? "E2E" : "Prod"}
            </Button>
          ))}
        </div>
      )}
      <Button variant="outline" onClick={() => window.location.reload()}>
        重新加载
      </Button>
    </main>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("Root element #root not found");
const root = createRoot(container);
try {
  await initializeEnvironment();
  root.render(
    <StrictMode>
      <AuthProvider>
        <ThemeProvider>
          <AccentProvider accent="primary" persist={false}>
            <LinkProvider render={RouterLinkAdapter}>
              <RouterProvider router={createBrowserRouter(routes)} />
            </LinkProvider>
          </AccentProvider>
        </ThemeProvider>
      </AuthProvider>
    </StrictMode>,
  );
} catch (error) {
  root.render(
    <EnvironmentStartupError
      message={error instanceof Error ? error.message : "Unable to start the application"}
    />,
  );
}
