import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  accountId: "d51a8fde361e4be31db17d8c56737c1f",
  worker: {
    name: "noheir-web",
    compatibilityDate: "2026-09-18",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker/src/index.ts",
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: true,
    },
    domains: ["noheir.hexly.ai"],
    env: {
      ENVIRONMENT: bindings.text("production"),
      CF_ACCESS_TEAM_DOMAIN: bindings.text("nocoo"),
      CF_ACCESS_AUD: bindings.text(
        "19d100ea22080f644154aad7b35785c1381874d27dec7fd238a2cb8fd7d640ee",
      ),
      SITE_URL: bindings.text("https://noheir.hexly.ai"),
      DB: bindings.d1({
        name: "noheir-db",
        id: "586c101d-df19-4e1f-a946-42151c1e199d",
      }),
      ASSETS: bindings.assets(),
    },
  },
});
