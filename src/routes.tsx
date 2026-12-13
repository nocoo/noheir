import type { ComponentType } from "react";
import type { LoaderFunction, RouteObject } from "react-router";
import { getAvailableYears } from "@/app/actions";
import {
  AppShell,
  RootLayout,
  RouteErrorBoundary,
  ShellHydrateFallback,
} from "@/components/layout/app-shell";

const L =
  <T extends Record<string, unknown>, K extends keyof T = never>(
    load: () => Promise<T>,
    key?: K,
    comp: keyof T = "default",
  ) =>
  async () => {
    const mod = await load();
    return {
      Component: mod[comp] as ComponentType,
      ...(key ? { loader: mod[key] as LoaderFunction } : {}),
    };
  };

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: "/login", lazy: L(() => import("@/app/login/page")) },
      {
        element: <AppShell />,
        HydrateFallback: ShellHydrateFallback,
        loader: getAvailableYears,
        shouldRevalidate: () => true,
        children: [
          {
            errorElement: <RouteErrorBoundary />,
            children: [
              { path: "/", lazy: L(() => import("@/app/page"), "overviewLoader") },
              { path: "/income", lazy: L(() => import("@/app/income/page"), "incomeLoader") },
              {
                path: "/expense",
                lazy: L(() => import("@/app/income/page"), "expenseLoader", "ExpensePage"),
              },
              { path: "/flow", lazy: L(() => import("@/app/flow/page"), "flowLoader") },
              { path: "/savings", lazy: L(() => import("@/app/savings/page"), "savingsLoader") },
              { path: "/compare", lazy: L(() => import("@/app/compare/page"), "compareLoader") },
              { path: "/account", lazy: L(() => import("@/app/account/page"), "accountLoader") },
              {
                path: "/account-detail",
                lazy: L(() => import("@/app/account-detail/page"), "accountDetailLoader"),
              },
              {
                path: "/financial-health",
                lazy: L(() => import("@/app/financial-health/page"), "financialHealthLoader"),
              },
              {
                path: "/capital-dashboard",
                lazy: L(() => import("@/app/capital-dashboard/page"), "capitalDashboardLoader"),
              },
              {
                path: "/capital-decisions",
                lazy: L(() => import("@/app/capital-decisions/page"), "capitalDecisionsLoader"),
              },
              {
                path: "/capital-logs",
                lazy: L(() => import("@/app/capital-logs/page"), "capitalLogsLoader"),
              },
              { path: "/funds", lazy: L(() => import("@/app/funds/page"), "fundsLoader") },
              {
                path: "/liquidity",
                lazy: L(() => import("@/app/liquidity/page"), "liquidityLoader"),
              },
              { path: "/products", lazy: L(() => import("@/app/products/page"), "productsLoader") },
              { path: "/strategy", lazy: L(() => import("@/app/strategy/page"), "strategyLoader") },
              {
                path: "/warehouse",
                lazy: L(() => import("@/app/warehouse/page"), "warehouseLoader"),
              },
              {
                path: "/plan/calendar",
                lazy: L(() => import("@/app/plan/calendar/page"), "planCalendarLoader"),
              },
              {
                path: "/plan/categories",
                lazy: L(() => import("@/app/plan/categories/page"), "planCategoriesLoader"),
              },
              { path: "/settings", lazy: L(() => import("@/app/settings/page"), "settingsLoader") },
              {
                path: "/category-settings",
                lazy: L(() => import("@/app/category-settings/page"), "categorySettingsLoader"),
              },
              {
                path: "/account-types",
                lazy: L(() => import("@/app/account-types/page"), "accountTypesLoader"),
              },
              {
                path: "/balance-anchors",
                lazy: L(() => import("@/app/balance-anchors/page"), "balanceAnchorsLoader"),
              },
              { path: "/api-keys", lazy: L(() => import("@/app/api-keys/page"), "apiKeysLoader") },
              { path: "/analyses", lazy: L(() => import("@/app/analyses/page"), "analysesLoader") },
              {
                path: "/analyses/:id",
                lazy: L(() => import("@/app/analyses/detail-page"), "analysisLoader"),
              },
              { path: "/manage", lazy: L(() => import("@/app/manage/page"), "manageLoader") },
              { path: "/quality", lazy: L(() => import("@/app/quality/page"), "qualityLoader") },
              { path: "/import", lazy: L(() => import("@/app/import/page")) },
              { path: "/freedom", lazy: L(() => import("@/app/freedom/page"), "freedomLoader") },
              { path: "/terms", lazy: L(() => import("@/app/legal/page"), undefined, "TermsPage") },
              {
                path: "/privacy",
                lazy: L(() => import("@/app/legal/page"), undefined, "PrivacyPage"),
              },
              {
                path: "*",
                loader: () => {
                  throw new Response(null, { status: 404, statusText: "Not Found" });
                },
              },
            ],
          },
        ],
      },
    ],
  },
];
