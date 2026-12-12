import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..");
let owned = "";
let clone = "";
let failed = 0;

type HookResult = { status: number | null; output: string };

const check = (name: string, ok: boolean, detail = "") => {
  const text = detail.replace(/\s+/g, " ").trim().slice(0, 320);
  console.log(`${ok ? "ok" : "FAIL"} ${name}${text ? `: ${text}` : ""}`);
  if (!ok) failed = 1;
};
const runGit = (args: string[], cwd = clone) =>
  execFileSync("git", args, { cwd, encoding: "utf8" });
const runHook = (env: Record<string, string> = {}): HookResult => {
  const scratch = join(clone, ".l1-scratch");
  mkdirSync(scratch, { recursive: true });
  const c = spawnSync("sh", [".husky/pre-commit"], {
    cwd: clone,
    env: { ...process.env, TMPDIR: scratch, ...env },
    encoding: "utf8",
    timeout: 180_000,
  });
  return { status: c.status, output: `${c.stdout ?? ""}\n${c.stderr ?? ""}` };
};
const resetTree = () => {
  runGit(["reset", "--hard", "HEAD"]);
  runGit(["clean", "-fd", "-e", ".l1-scratch", "-e", ".l1-scratch-interrupt"]);
};
const expectReject = (name: string, result: HookResult, pattern: RegExp | string) => {
  const ok =
    result.status !== 0 &&
    (typeof pattern === "string" ? result.output.includes(pattern) : pattern.test(result.output));
  check(name, ok, ok ? "" : result.output);
};

function cloneFixture() {
  owned = mkdtempSync(join(tmpdir(), "noheir-l1-verify-"));
  clone = join(owned, "repo");
  execFileSync("git", ["clone", "--no-hardlinks", "--quiet", `file://${repo}`, clone], {
    encoding: "utf8",
  });
  for (const rel of ["node_modules", "worker/node_modules"]) {
    if (existsSync(join(repo, rel))) symlinkSync(join(repo, rel), join(clone, rel));
  }
  runGit(["checkout", "-B", "l1-gate-fixture"]);
  runGit(["config", "user.email", "l1-gate@example.test"]);
  runGit(["config", "user.name", "L1 Gate Fixture"]);
  const live = readFileSync(join(repo, "scripts/pre-commit.py"), "utf8");
  if (live !== readFileSync(join(clone, "scripts/pre-commit.py"), "utf8")) {
    writeFileSync(join(clone, "scripts/pre-commit.py"), live);
    runGit(["add", "scripts/pre-commit.py"]);
    runGit(["commit", "-q", "-m", "sync pre-commit launcher for L1 probes"]);
  }
  execFileSync("bun", ["run", "prepare"], { cwd: clone, stdio: "inherit" });
  chmodSync(join(clone, ".husky/pre-commit"), 0o755);
}

function benchHealthy() {
  const scratch = join(repo, ".l1-bench-scratch");
  mkdirSync(scratch, { recursive: true });
  const times: number[] = [];
  for (const label of ["cold", "warm"]) {
    const start = performance.now();
    const child = spawnSync("sh", [".husky/pre-commit"], {
      cwd: repo,
      env: { ...process.env, TMPDIR: scratch },
      encoding: "utf8",
      timeout: 180_000,
    });
    const elapsed = (performance.now() - start) / 1000;
    times.push(elapsed);
    check(`benchmark ${label} pre-commit exit 0`, child.status === 0, child.stderr);
    console.log(`METRIC precommit_${label}_s=${elapsed.toFixed(2)}`);
    const match = child.stdout.match(
      /app-coverage coverage: statements=([\d.]+)%, branches=([\d.]+)%, functions=([\d.]+)%, lines=([\d.]+)%[\s\S]*?worker-coverage coverage: statements=([\d.]+)%, branches=([\d.]+)%, functions=([\d.]+)%, lines=([\d.]+)%/,
    );
    if (match)
      console.log(
        `METRIC app_coverage=${match.slice(1, 5).join(",")} worker_coverage=${match.slice(5, 9).join(",")}`,
      );
  }
  console.log(
    `METRIC precommit_warm_minus_cold_s=${((times[1] ?? times[0] ?? 0) - (times[0] ?? 0)).toFixed(2)}`,
  );
}

async function runInterruptProbe() {
  const scratch = join(clone, ".l1-scratch-interrupt");
  mkdirSync(scratch, { recursive: true });
  const interrupted = await new Promise<HookResult>((resolveDone) => {
    const child = spawn("sh", [".husky/pre-commit"], {
      cwd: clone,
      env: { ...process.env, TMPDIR: scratch, NOHEIR_L1_TIMEOUT_SEC: "120" },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout?.on("data", (c) => {
      output += String(c);
    });
    child.stderr?.on("data", (c) => {
      output += String(c);
    });
    setTimeout(() => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGINT");
      } catch {}
    }, 2000);
    child.on("close", (code) => resolveDone({ status: code, output }));
  });
  check("interrupt does not succeed", interrupted.status !== 0, interrupted.output);
}

if (process.argv.includes("--benchmark")) benchHealthy();
try {
  cloneFixture();
  for (const [label, flag] of [
    ["pre-commit helper self-test", "--self-test"],
    ["process-group cleanup", "--cleanup-test"],
  ] as const) {
    const r = spawnSync("python3", ["-B", "scripts/pre-commit.py", flag], {
      cwd: clone,
      encoding: "utf8",
      timeout: 15_000,
    });
    check(label, r.status === 0, `${r.stdout ?? ""}${r.stderr ?? ""}`);
  }
  resetTree();
  writeFileSync(join(clone, "src/l1-probe-lint.ts"), "export function probe() {\n  debugger;\n}\n");
  runGit(["add", "--", "src/l1-probe-lint.ts"]);
  writeFileSync(join(clone, "src/l1-probe-lint.ts"), "export function probe() {\n  return 1;\n}\n");
  const commitScratch = join(clone, ".l1-scratch");
  mkdirSync(commitScratch, { recursive: true });
  const cc = spawnSync("git", ["commit", "--allow-empty", "-m", "l1 staged probe"], {
    cwd: clone,
    env: { ...process.env, TMPDIR: commitScratch },
    encoding: "utf8",
    timeout: 180_000,
  });
  expectReject(
    "staged lint error with clean worktree rejects via Husky",
    { status: cc.status, output: `${cc.stdout ?? ""}\n${cc.stderr ?? ""}` },
    "noDebugger",
  );
  check(
    "staged lint probe keeps clean worktree",
    readFileSync(join(clone, "src/l1-probe-lint.ts"), "utf8").includes("return 1;"),
  );
  check(
    "staged lint probe retains failing index",
    runGit(["show", ":src/l1-probe-lint.ts"]).includes("debugger;"),
  );
  resetTree();

  const missingBin = join(owned, "minimal-path");
  mkdirSync(missingBin, { recursive: true });
  symlinkSync(execFileSync("which", ["git"], { encoding: "utf8" }).trim(), join(missingBin, "git"));
  symlinkSync(process.execPath, join(missingBin, "node"));
  expectReject(
    "missing bun rejects",
    runHook({ PATH: `${missingBin}:/usr/bin:/bin` }),
    /Missing required tool: bun|ENOENT|not found/i,
  );
  resetTree();
  expectReject(
    "timeout rejects",
    runHook({ NOHEIR_L1_TIMEOUT_SEC: "1" }),
    /exceeded|timed out|TIMEOUT|L1 checks exceeded/i,
  );
  await runInterruptProbe();
  check(
    "development hooks unchanged",
    runGit(["config", "--local", "--get", "core.hooksPath"], repo).trim().length > 0,
  );
} finally {
  if (owned) rmSync(owned, { recursive: true, force: true });
}
if (failed) {
  console.error("L1 gate verification failed");
  process.exit(failed);
}
console.log("L1 gate verification passed");
