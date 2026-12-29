# Noheir

Personal finance app on one Cloudflare Worker (`Hono` + `D1` + Vite/React Router + `/api/v1`).
Docs: [README](README.md) · [Runbook](docs/04-run.md) · [API](docs/api.md) · [Envs](docs/24-local-environments.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- Install root + `worker/` separately (`--frozen-lockfile`); `worker/` tests use built-in `bun:sqlite`.
- Cloudflare CLI (`cf@1.0.0`, `cloudflare.config.ts`): `bun run types` (`cf workers types` -> `.cloudflare/types/index.d.ts`), `bun run build` (`cf build` -> `.cloudflare/output`), `bun run deploy:check` (`cf deploy --prebuilt --dry-run`), `cf dev`, and D1 UUID migrations (`cf d1 migrations apply 586c101d-df19-4e1f-a946-42151c1e199d --dir worker/db/migrations`).
- Bun 1.5.0 native checks: `bun run check` (`bun fmt --check --no-script`, `bun lint --no-script --max-warnings=0`, `bun check --no-script`), `bun run typecheck` (includes `tsconfig.test.json` and `worker/`), `bun run test:coverage` + `bun run --cwd worker test:coverage`. Hooks live in `.githooks/` (`git config core.hooksPath .githooks`).
- Stop `:7004` before `demo:reset`; `bun run build` before HTTP/browser tests; L1 runs `test:coverage` in root + `worker`.

## Invariants

- Single Worker serves assets, human APIs, `/api/v1` over D1 (no LLM/MCP/OAuth/Next.js/SQL gateway); Worker first; no `workers.dev`/previews.
- Access checks sig/iss/aud/exp, maps email -> `users.id` (not `sub`); fail closed; no env/loopback/header bypass.
- Browser writes need same-origin + server owner (ignore headers/body); admin rejects Bearer; `/api/v1` rejects Access.
- Keys: hash-only, expiring, pausable, revocable, R/W/D + commit/export/replace grants; human `/api/audit-events`; omit `agent` publicly; sync `docs/api.md` on `/api/v1` changes.
- Financial writes need `If-Match` (+ `Idempotency-Key` on `/api/v1`), atomic writes, audit, revisions; reports: inert Markdown, post-delete receipts.
- CSV import replaces one year of income/expense (transfers separate) in one chunked atomic D1 batch—no pre-delete; JSON != DR.
- Money: integer cents; parameterize SQLite; Asia/Shanghai dates (writes/fixtures), UTC recurring ends; `CNY`/`USD`/`HKD`, no implicit FX.
- Unknown invest history/anchors stay null (not 0); availability uses latest invest log/override (not `start_date`); planned units write no log.
- Exclude Workers globals from browser `tsc`/`bun check` (`src/worker-types.d.ts`) and keep `bun` globals isolated in `tsconfig.test.json`; root `package.json` owns version; MVVM + `@nocoo/basalt`.
- For `/api/live` and monitoring setup, use `system1-live` (`B2` required D1; `worker/src/index.ts` short-circuits `GET /api/live` before Hono). Keep `noheir-db`/Caddy/mTLS/`edge`; releases need approval.

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml)); `main` deploys via `pipeline.yml` (`B1`).

- `L2 Runtime`: `N/A` (L3/L4); `deploy:check`/docs: `manual`; `L1` >=90% lines/functions aggregate (root+`worker`, no Views, via `base-ci` `bun-test` `lcov_gate.ts`; Bun 1.5 LCOV omits `BRF/BRH` branch records); never mask flakes.
- `bun lint` gaps vs Biome: no `css/*`, `html/*`, `performance/noDelete`, or `security/noSecrets` rules (secrets covered by G1 `gitleaks`); `react-hooks` exhaustive-deps and a11y `useSemanticElements` differ from Biome.

## Resources & Isolation

- **Dev** (`noheir.dev.hexly.ai:7004`, Demo/temp D1): signed fixtures (`--mode e2e|prod`); Demo state in `.cloudflare/environments/demo`.
- **L3/L4** (`:17004`/`:27004`, temp SQLite): sequential, refuses occupied ports; `410` stale, `_test_marker` + dir marker.
- **Prod** (`noheir.hexly.ai`, `noheir-web`/`noheir-db`): explicit `prod:login`/`--mode prod`; no test traffic.
