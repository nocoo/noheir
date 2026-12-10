import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import cloudflareConfig from "../cloudflare.config.ts";

const worker = cloudflareConfig.worker;
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (process.env.CLOUDFLARE_ENV || process.env.NOHEIR_INTERACTIVE) {
  throw new Error("Deployment requires production configuration");
}
const env = worker?.env as
  | Record<string, { type?: string; value?: string; id?: string }>
  | undefined;
if (
  worker?.name !== "noheir-web" ||
  env?.ENVIRONMENT?.value !== "production" ||
  env?.CF_ACCESS_TEAM_DOMAIN?.value !== "nocoo" ||
  env?.CF_ACCESS_AUD?.value !==
    "19d100ea22080f644154aad7b35785c1381874d27dec7fd238a2cb8fd7d640ee" ||
  env?.DB?.id !== "586c101d-df19-4e1f-a946-42151c1e199d" ||
  worker?.workersDev !== false ||
  worker?.previewUrls !== false ||
  worker?.assets?.runWorkerFirst !== true ||
  worker?.domains?.[0] !== "noheir.hexly.ai"
) {
  throw new Error("Worker, Access, assets and D1 must match the approved production configuration");
}
const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim()) {
  throw new Error("Commit the complete deployment before publishing");
}
for (const args of [
  ["run", "build"],
  ["x", "cf", "deploy", "--prebuilt", "--tag", `v${version}`, "--message", sha],
]) {
  const result = spawnSync("bun", args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
