import type { ComponentType } from "react";
import type { LoaderFunction, RouteObject } from "react-router";
import { getAvailableYears } from "@/app/actions/get-available-years";
import { AppShell } from "@/components/layout/app-shell";
import { RootLayout } from "@/components/layout/root-layout";
import { RouteErrorBoundary } from "@/components/route-error-boundary";

const lazyPage =
  <T extends { default: ComponentType }, K extends keyof T>(
    load: () => Promise<T>,
    loaderKey?: K,
  ) =>
  async () => {
    const mod = await load();
    return {
      Component: mod.default,
      ...(loaderKey ? { loader: mod[loaderKey] as LoaderFunction } : {}),
    };
  };

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: "/login", lazy: lazyPage(() => import("@/app/login/page")) },
      {
        element: <AppShell />,
        loader: getAvailableYears,
        shouldRevalidate: () => true,
        children: [
          {
            errorElement: <RouteErrorBoundary />,
            children: [
              { path: "/", lazy: lazyPage(() => import("@/app/page"), "overviewLoader") },
              {
                path: "/income",
                lazy: lazyPage(() => import("@/app/income/page"), "incomeLoader"),
              },
              {
                path: "/expense",
                lazy: lazyPage(() => import("@/app/expense/page"), "expenseLoader"),
              },
              { path: "/flow", lazy: lazyPage(() => import("@/app/flow/page"), "flowLoader") },
              {
                path: "/savings",
                lazy: lazyPage(() => import("@/app/savings/page"), "savingsLoader"),
              },
              {
                path: "/compare",
                lazy: lazyPage(() => import("@/app/compare/page"), "compareLoader"),
              },
              {
                path: "/account",
                lazy: lazyPage(() => import("@/app/account/page"), "accountLoader"),
              },
              {
                path: "/account-detail",
                lazy: lazyPage(() => import("@/app/account-detail/page"), "accountDetailLoader"),
              },
              {
                path: "/financial-health",
                lazy: lazyPage(
                  () => import("@/app/financial-health/page"),
                  "financialHealthLoader",
                ),
              },
              {
                path: "/capital-dashboard",
                lazy: lazyPage(
                  () => import("@/app/capital-dashboard/page"),
                  "capitalDashboardLoader",
                ),
              },
              {
                path: "/capital-decisions",
                lazy: lazyPage(
                  () => import("@/app/capital-decisions/page"),
                  "capitalDecisionsLoader",
                ),
              },
              {
                path: "/capital-logs",
                lazy: lazyPage(() => import("@/app/capital-logs/page"), "capitalLogsLoader"),
              },
              { path: "/funds", lazy: lazyPage(() => import("@/app/funds/page"), "fundsLoader") },
              {
                path: "/liquidity",
                lazy: lazyPage(() => import("@/app/liquidity/page"), "liquidityLoader"),
              },
              {
                path: "/products",
                lazy: lazyPage(() => import("@/app/products/page"), "productsLoader"),
              },
              {
                path: "/strategy",
                lazy: lazyPage(() => import("@/app/strategy/page"), "strategyLoader"),
              },
              {
                path: "/warehouse",
                lazy: lazyPage(() => import("@/app/warehouse/page"), "warehouseLoader"),
              },
              {
                path: "/plan/calendar",
                lazy: lazyPage(() => import("@/app/plan/calendar/page"), "planCalendarLoader"),
              },
              {
                path: "/plan/categories",
                lazy: lazyPage(() => import("@/app/plan/categories/page"), "planCategoriesLoader"),
              },
              {
                path: "/settings",
                lazy: lazyPage(() => import("@/app/settings/page"), "settingsLoader"),
              },
              {
                path: "/category-settings",
                lazy: lazyPage(
                  () => import("@/app/category-settings/page"),
                  "categorySettingsLoader",
                ),
              },
              {
                path: "/account-types",
                lazy: lazyPage(() => import("@/app/account-types/page"), "accountTypesLoader"),
              },
              {
                path: "/balance-anchors",
                lazy: lazyPage(() => import("@/app/balance-anchors/page"), "balanceAnchorsLoader"),
              },
              {
                path: "/api-keys",
                lazy: lazyPage(() => import("@/app/api-keys/page"), "apiKeysLoader"),
              },
              {
                path: "/analyses",
                lazy: lazyPage(() => import("@/app/analyses/page"), "analysesLoader"),
              },
              {
                path: "/analyses/:id",
                lazy: lazyPage(() => import("@/app/analyses/detail-page"), "analysisLoader"),
              },
              {
                path: "/manage",
                lazy: lazyPage(() => import("@/app/manage/page"), "manageLoader"),
              },
              {
                path: "/quality",
                lazy: lazyPage(() => import("@/app/quality/page"), "qualityLoader"),
              },
              { path: "/import", lazy: lazyPage(() => import("@/app/import/page")) },
              {
                path: "/freedom",
                lazy: lazyPage(() => import("@/app/freedom/page"), "freedomLoader"),
              },
              { path: "/terms", lazy: lazyPage(() => import("@/app/terms/page")) },
              { path: "/privacy", lazy: lazyPage(() => import("@/app/privacy/page")) },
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
