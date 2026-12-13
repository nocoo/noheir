# Pages and Data Flow

## Runtime Architecture

- Single Cloudflare Worker (`Hono` + `D1` + static SPA assets via React Router data loaders)
- Typed API clients:
  - `workerDbClient` (`src/lib/worker-db-client.ts`): reports (`/api/reports/*`), transactions, transfers, products, units, contribution logs, recurring expenses, data export/import
  - `financeApi` (`src/lib/finance-api.ts`): versioned financial settings, account classifications, balance anchors, balances/reconcile, analyses, API keys, audit events
- Pure domain calculations under `src/domain/` (`cockpit.ts`, `cashflow.ts`, `compare.ts`, `freedom-series.ts`, `account-detail.ts`, `capital-dashboard.ts`, `unit-filters.ts`, `product-metrics.ts`, `forecast.ts`, `data-management.ts`, `settings.ts`)

## Navigation Groups (14 Sidebar Items, 18 Routes)

| Group        | Route                             | Purpose                                                                                                        |
| ------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 总览         | `/`                               | Annual cockpit (dual-axis cashflow & savings rate, balance sheet summary, upcoming maturities, top categories) |
| 总览         | `/health`                         | Financial health score & 4-dimension diagnosis + passive income / financial freedom projection                 |
| 总览         | `/analyses`, `/analyses/:id`      | Private financial reports list, detail view (inert Markdown), and editor                                       |
| 现金流分析   | `/cashflow`                       | Unified income, expense, savings, and Sankey flow analysis with URL-synced filters                             |
| 现金流分析   | `/compare`                        | Year-over-year and YTD delta comparison + multi-year trend                                                     |
| 账户管理     | `/accounts`, `/accounts/settings` | Master-detail account overview, balance reconstruction, and tabbed account types / balance anchors settings    |
| 存量资金管理 | `/capital`                        | Portfolio overview (Recharts Treemap, strategy × availability bars, 24m maturity ladder, HHI concentration)    |
| 存量资金管理 | `/capital/units`                  | Unified grid/table units view with URL filters, attention presets, detail sheet, and CAS commit dialog         |
| 存量资金管理 | `/capital/logs`                   | Server-paginated contribution logs with full-scope CNY KPIs and dual-axis monthly/cumulative trend             |
| 存量资金管理 | `/capital/products`               | Product catalog with AUM, portfolio share, return-rate risk flags, and yield × lock-period bubble chart        |
| 资金计划     | `/plan`                           | Recurring expenses calendar, 12-month forecast, rule lifecycle management, and category manager dialog         |
| 系统         | `/settings`                       | Tabbed financial assumptions (savings target, return-rate range) and multi-year income/expense categories      |
| 系统         | `/api-keys`                       | Tabbed scoped API key management, issuance, one-time secret clipboard, and paginated audit stream              |
| 系统         | `/data`                           | Tabbed single-year atomic CSV import, JSON backup/restore + yearly SQL table, and database health scan         |
| 辅助路由     | `/login`, `/terms`, `/privacy`    | Access login screen and legal notices (linked from `/settings`)                                                |

Next: MVVM guidelines → [10-mvvm-guidelines.md](./10-mvvm-guidelines.md)
