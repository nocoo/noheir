# Noheir

Personal finance app on one Cloudflare Worker (`Hono` + `D1` + Vite/React Router + `/api/v1`).
Docs: [README](README.md) · [Runbook](docs/04-run.md) · [API](docs/api.md) · [Envs](docs/24-local-environments.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- Install root + `worker/` separately (`--frozen-lockfile`); `worker` needs `better-sqlite3`.
- Stop `:7004` before `demo:reset`; `bun run build` before HTTP/browser tests; L1 runs `test:coverage` in root + `worker`.

## Invariants

- Single Worker serves assets, human APIs, `/api/v1` over D1 (no LLM/MCP/OAuth/Next.js/SQL gateway); Worker first; no `workers.dev`/previews.
- Access checks sig/iss/aud/exp, maps email -> `users.id` (not `sub`); fail closed; no env/loopback/header bypass.
- Browser writes need same-origin + server owner (ignore headers/body); admin rejects Bearer; `/api/v1` rejects Access.
- Keys: hash-only, expiring, revocable, R/W/D grants; omit `agent` publicly; sync `docs/api.md` on `/api/v1` changes.
- Financial writes need `If-Match` (+ `Idempotency-Key` on `/api/v1`), atomic writes, audit, revisions; reports: inert Markdown, post-delete receipts.
- CSV import replaces one year of income/expense (transfers separate) in one chunked atomic D1 batch—no pre-delete; JSON != DR.
- Money: integer cents; parameterize SQLite; Asia/Shanghai dates (writes/fixtures), UTC recurring ends; `CNY`/`USD`/`HKD`, no implicit FX.
- Unknown invest history/anchors stay null (not 0); availability uses latest invest log/override (not `start_date`); planned units write no log.
- Exclude Workers globals from browser `tsc` (`src/worker-types.d.ts`); root `package.json` owns version; MVVM + `@nocoo/basalt`.
- `/api/live`: `SELECT 1`, `no-store`, 200/503, no diagnostics. Keep `noheir-db`/Caddy/mTLS/`edge`; releases need approval.

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml)); `main` deploys via `pipeline.yml` (`B1`).

- `L2 Runtime`: `N/A` (L3/L4); `deploy:check`/docs: `manual`; `L1` >=80% root+`worker` (no Views); never mask flakes.

## Resources & Isolation

- **Dev** (`noheir.dev.hexly.ai:7004`, Demo/temp D1): signed fixtures (`--mode e2e|prod`); `.wrangler/state` untouched.
- **L3/L4** (`:17004`/`:27004`, temp SQLite): sequential, refuses occupied ports; `410` stale, `_test_marker` + dir marker.
- **Prod** (`noheir.hexly.ai`, `noheir-web`/`noheir-db`): explicit `prod:login`/`--mode prod`; no test traffic.
