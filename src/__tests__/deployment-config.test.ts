import { describe, expect, test } from "vitest";
import cloudflareConfig from "../../cloudflare.config.ts";

const worker = cloudflareConfig.worker;
const env = worker?.env as Record<string, { value?: string }> | undefined;

describe("Deployment boundaries", () => {
  test("production authenticates before assets and disables alternate hostnames", () => {
    expect(worker?.assets?.runWorkerFirst).toBe(true);
    expect(worker?.workersDev).toBe(false);
    expect(worker?.previewUrls).toBe(false);
    expect(env?.ENVIRONMENT?.value).toBe("production");
    expect(env).not.toHaveProperty("LOCAL_USER_EMAIL");
    expect(env?.CF_ACCESS_AUD?.value).toBe(
      "19d100ea22080f644154aad7b35785c1381874d27dec7fd238a2cb8fd7d640ee",
    );
  });
  test("local resources are owned by the launcher, not deployable environments", () => {
    expect(typeof cloudflareConfig).toBe("object");
    expect(cloudflareConfig).not.toHaveProperty("environments");
  });
});
