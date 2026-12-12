#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve as pathResolve } from "node:path";
import { setTimeout } from "node:timers/promises";

const ROOT = pathResolve(import.meta.dirname as string, "..");
const PACKAGE_JSON = pathResolve(ROOT, "package.json");
const CHANGELOG = pathResolve(ROOT, "CHANGELOG.md");

function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; dryRun?: boolean; capture?: boolean } = {},
): Promise<string> {
  const { cwd = ROOT, dryRun = false, capture = false } = opts;
  if (dryRun) {
    console.log(`  [dry-run] ${cmd} ${args.join(" ")}`);
    return Promise.resolve("");
  }
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
    });
    let stdout = "";
    let stderr = "";
    if (capture) {
      child.stdout?.on("data", (d: Buffer) => {
        stdout += d.toString();
      });
      child.stderr?.on("data", (d: Buffer) => {
        stderr += d.toString();
      });
    }
    child.on("close", (code) =>
      code !== 0
        ? reject(new Error(`${cmd} ${args.join(" ")} exited with ${code}\n${stderr}`))
        : resolve(stdout.trim()),
    );
  });
}

function bumpVersion(current: string, arg: string): string {
  const [major = 0, minor = 0, patch = 0] = current.split(".").map(Number);
  if (arg === "patch") return `${major}.${minor}.${patch + 1}`;
  if (arg === "minor") return `${major}.${minor + 1}.0`;
  if (arg === "major") return `${major + 1}.0.0`;
  if (/^\d+\.\d+\.\d+$/.test(arg)) return arg;
  throw new Error(`Invalid version argument: ${arg}`);
}

const SECTIONS: Record<string, string> = {
  feat: "Features",
  fix: "Fixes",
  perf: "Performance",
  refactor: "Refactoring",
  docs: "Documentation",
  test: "Tests",
  chore: "Chores",
  ci: "CI",
  build: "Build",
  style: "Style",
};

async function buildChangelogEntry(version: string, lastTag: string | null): Promise<string> {
  const raw = await run(
    "git",
    ["log", lastTag ? `${lastTag}..HEAD` : "HEAD", "--pretty=format:%H %s"],
    {
      capture: true,
    },
  );
  const lines = [`## [${version}] - ${new Date().toISOString().slice(0, 10)}`, ""];
  const groups = new Map<string, string[]>();
  const breaking: string[] = [];
  const re = /^(\w+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/;
  for (const line of raw ? raw.split("\n") : []) {
    const m = re.exec(line.slice(41));
    if (!m) continue;
    const [, type = "", scope = "", bang, subject = ""] = m;
    const item = `- ${scope ? `**${scope}** — ` : ""}${subject}`;
    if (bang === "!") breaking.push(`${item} (${line.slice(0, 7)})`);
    if (SECTIONS[type]) (groups.get(type) ?? groups.set(type, []).get(type))?.push(item);
  }
  if (breaking.length) lines.push("### Breaking Changes", "", ...breaking, "");
  for (const [key, title] of Object.entries(SECTIONS)) {
    const items = groups.get(key);
    if (items?.length) lines.push(`### ${title}`, "", ...items, "");
  }
  if (lines.length === 2) lines.push("Maintenance release.", "");
  return lines.join("\n");
}

function updateChangelog(entry: string): void {
  const marker = "All notable changes to this project will be documented in this file.";
  if (!existsSync(CHANGELOG)) {
    writeFileSync(CHANGELOG, `# Changelog\n\n${marker}\n\n${entry}`);
    return;
  }
  const content = readFileSync(CHANGELOG, "utf-8");
  const idx = content.indexOf(marker);
  const at = idx !== -1 ? idx + marker.length : content.indexOf("\n") + 1;
  writeFileSync(
    CHANGELOG,
    `${content.slice(0, at)}\n${idx !== -1 ? "\n" : ""}${entry}${content.slice(at).replace(/^\n+/, "\n")}`,
  );
}

async function waitWorkflow(workflow: string, sha: string): Promise<void> {
  for (let i = 0; i < 180; i++) {
    const raw = await run(
      "gh",
      [
        "run",
        "list",
        "--workflow",
        workflow,
        "--commit",
        sha,
        "--limit",
        "10",
        "--json",
        "databaseId,status,conclusion,event",
      ],
      { capture: true },
    );
    const runs = JSON.parse(raw) as Array<{
      databaseId: number;
      status: string;
      conclusion: string;
      event: string;
    }>;
    const r = runs.find((x) => x.event === (workflow === "ci.yml" ? "push" : "workflow_run"));
    if (r?.status === "completed") {
      if (r.conclusion !== "success") throw new Error(`${workflow} failed: ${r.databaseId}`);
      console.log(`Verified ${workflow}: ${r.databaseId}`);
      return;
    }
    await setTimeout(10_000);
  }
  throw new Error(`Timed out waiting for ${workflow}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const dryRun = args.includes("--dry-run");
  const versionArg = args.find((a) => a !== "--dry-run") ?? "patch";
  if (!dryRun && (await run("git", ["status", "--porcelain"], { capture: true }))) {
    throw new Error("Release requires a clean working tree");
  }

  const pkg = JSON.parse(readFileSync(PACKAGE_JSON, "utf-8")) as Record<string, unknown> & {
    version: string;
  };
  const newVersion = bumpVersion(pkg.version, versionArg);
  console.log(`${dryRun ? "[dry-run] " : ""}${pkg.version} -> ${newVersion}`);
  pkg.version = newVersion;
  if (!dryRun) writeFileSync(PACKAGE_JSON, `${JSON.stringify(pkg, null, 2)}\n`);

  await run("bun", ["install", "--frozen-lockfile"], { dryRun });
  const lastTag = await run("git", ["describe", "--tags", "--abbrev=0"], { capture: true }).catch(
    () => null,
  );
  const entry = await buildChangelogEntry(newVersion, lastTag);
  if (dryRun) console.log(entry);
  else updateChangelog(entry);

  const tag = `v${newVersion}`;
  await run("git", ["add", "package.json", "bun.lock", "CHANGELOG.md"], { dryRun });
  await run("git", ["commit", "-m", `chore: release ${tag}`], { dryRun });
  await run("git", ["push"], { dryRun });

  if (!dryRun) {
    const sha = await run("git", ["rev-parse", "HEAD"], { capture: true });
    for (const wf of ["ci.yml", "release.yml"]) await waitWorkflow(wf, sha);
    await run("bun", ["run", "verify:production"]);
  }
  await run("git", ["tag", "-a", tag, "-m", tag], { dryRun });
  await run("git", ["push", "origin", tag], { dryRun });

  if (!dryRun) {
    const dir = mkdtempSync(pathResolve(tmpdir(), "noheir-release-"));
    const notes = pathResolve(dir, "notes.md");
    try {
      writeFileSync(notes, entry);
      await run("gh", ["release", "create", tag, "--title", tag, "--notes-file", notes]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`Released ${tag}`);
}

main().catch((err: Error) => {
  console.error("Release failed:", err.message);
  process.exit(1);
});
