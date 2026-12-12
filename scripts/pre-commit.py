import json, math, os, shutil, signal, subprocess, sys, tempfile, time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

TIMEOUT = int(os.environ.get("NOHEIR_L1_TIMEOUT_SEC", "240"))
METRICS = ("statements", "branches", "functions", "lines")
DEPENDENCIES = ("node_modules", "worker/node_modules")


def run(args, cwd, env=None, capture=False):
    res = subprocess.run(
        args, cwd=cwd, env=env, check=True,
        stdout=subprocess.PIPE if capture else None, text=True, timeout=30,
    )
    return res.stdout if capture else None


def link_dependencies(source, target, root, snapshot):
    root, snapshot = root.resolve(), snapshot.resolve()
    if not source.is_dir():
        raise RuntimeError(f"Missing installed dependencies: {source}")
    target.mkdir(parents=True, exist_ok=True)
    for entry in source.iterdir():
        if entry.name.startswith(".") and entry.name not in (".bin", ".bun"):
            continue
        dest = target / entry.name
        if entry.name.startswith("@") and entry.is_dir():
            link_dependencies(entry, dest, root, snapshot)
            continue
        resolved = entry.resolve()
        if resolved.is_relative_to(root) and "node_modules" not in resolved.relative_to(root).parts:
            resolved = snapshot / resolved.relative_to(root)
        dest.symlink_to(resolved, target_is_directory=entry.is_dir())


def check_tests(path):
    r = json.loads(path.read_text())
    total, passed = r.get("numTotalTests"), r.get("numPassedTests")
    if not r.get("success") or not isinstance(total, int) or isinstance(total, bool) or total <= 0:
        raise RuntimeError(f"Missing, empty, or unsuccessful test report: {path}")
    if passed != total or any(r.get(k) != 0 for k in ("numFailedTests", "numPendingTests", "numTodoTests")):
        raise RuntimeError(f"Failed, skipped, or malformed required test report: {path}")
    print(f"{path.name}: {passed}/{total} tests passed, 0 skipped", flush=True)


def check_coverage(path):
    total = json.loads(path.read_text()).get("total")
    if not isinstance(total, dict):
        raise RuntimeError(f"Missing total coverage summary: {path}")
    values = {}
    for m in METRICS:
        item = total.get(m)
        if not isinstance(item, dict):
            raise RuntimeError(f"Missing {m} coverage in {path}")
        v, n, c = item.get("pct"), item.get("total"), item.get("covered")
        if (
            not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= 100
            or not isinstance(n, int) or isinstance(n, bool) or n <= 0
            or not isinstance(c, int) or isinstance(c, bool) or not 0 <= c <= n or v < 80
        ):
            raise RuntimeError(f"Missing, inconsistent, empty, or below-floor {m} coverage in {path}: {v}")
        values[m] = v
    print(f"{path.parent.name} coverage: " + ", ".join(f"{m}={values[m]:.2f}%" for m in METRICS), flush=True)


def terminate(processes):
    active = []
    for proc, _ in processes:
        if proc.poll() is not None:
            continue
        active.append(proc)
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    if active:
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline and any(p.poll() is None for p in active):
            time.sleep(0.05)
    for proc in active:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        except PermissionError:
            st = subprocess.run(["ps", "-o", "stat=", "-g", str(proc.pid)], capture_output=True, text=True, check=False, timeout=5)
            if st.returncode not in (0, 1) or any(not s.startswith("Z") for s in st.stdout.split()):
                raise
    for proc, _ in processes:
        proc.wait()


def _expect_fail(fn, exc, msg):
    try:
        fn()
    except exc:
        return
    raise AssertionError(msg)


def self_test():
    with tempfile.TemporaryDirectory() as d:
        root, snap = Path(d) / "repo", Path(d) / "snapshot"
        src = root / "node_modules"
        for p in (src / ".cache", src / ".bin", src / "pkg", root / "workspace", snap / "workspace"):
            p.mkdir(parents=True)
        (root / "workspace/index.js").write_text("ok")
        (src / "pkg/index.js").write_text("dep")
        (src / "local-package").symlink_to(root / "workspace", target_is_directory=True)
        (src / ".cache/secret").write_text("excluded")
        (src / ".bin/tool").write_text("bin")
        link_dependencies(src, snap / "node_modules", root, snap)
        assert not (snap / "node_modules/.cache").exists()
        assert (snap / "node_modules/.bin/tool").is_file()
        assert (snap / "node_modules/pkg").is_symlink()
        assert (snap / "node_modules/local-package").resolve() == (snap / "workspace").resolve()

        rep = Path(d) / "tests.json"
        _expect_fail(lambda: check_tests(rep), FileNotFoundError, "Missing test report accepted")
        for bad in (
            {"success": True, "numTotalTests": 0, "numPassedTests": 0, "numFailedTests": 0, "numPendingTests": 0, "numTodoTests": 0},
            {"success": True, "numTotalTests": 1, "numPassedTests": 0, "numFailedTests": 0, "numPendingTests": 1, "numTodoTests": 0},
        ):
            rep.write_text(json.dumps(bad))
            _expect_fail(lambda: check_tests(rep), RuntimeError, "Bad test report accepted")
        rep.write_text(json.dumps({"success": True, "numTotalTests": 1, "numPassedTests": 1, "numFailedTests": 0, "numPendingTests": 0, "numTodoTests": 0}))
        check_tests(rep)

        _expect_fail(lambda: check_coverage(Path(d) / "missing.json"), FileNotFoundError, "Missing coverage accepted")
        rep.write_text(json.dumps({"other": {}}))
        _expect_fail(lambda: check_coverage(rep), RuntimeError, "Coverage without total accepted")
        rep.write_text(json.dumps({"total": {k: {"total": 20, "covered": 16, "pct": 80} for k in METRICS}}))
        check_coverage(rep)
        for m in METRICS:
            bad = {k: {"total": 100, "covered": 80, "pct": 80} for k in METRICS}
            bad[m] = {"total": 100, "covered": 79, "pct": 79}
            rep.write_text(json.dumps({"total": bad}))
            _expect_fail(lambda: check_coverage(rep), RuntimeError, f"Below-floor {m} accepted")
        rep.write_text(json.dumps({"total": {k: {"total": 100, "covered": 95, "pct": float("nan")} for k in METRICS}}))
        _expect_fail(lambda: check_coverage(rep), RuntimeError, "NaN coverage accepted")

    signals = []
    with patch("os.killpg", side_effect=lambda pid, sig: signals.append((pid, sig))):
        terminate([(SimpleNamespace(pid=123, poll=lambda: 0, wait=lambda: 0), None)])
    assert signals == []

    active = SimpleNamespace(pid=123, poll=lambda: None, wait=lambda: 0)
    for state in ("Z", "S"):
        with (
            patch("time.sleep"),
            patch("os.killpg", side_effect=[None, PermissionError("signal denied")]),
            patch("subprocess.run", return_value=subprocess.CompletedProcess([], 0, stdout=state)),
        ):
            try:
                terminate([(active, None)])
            except PermissionError:
                assert state == "S"
            else:
                assert state == "Z"
    print("pre-commit helper checks passed")


def cleanup_test():
    child = "import signal,time; signal.signal(signal.SIGTERM,signal.SIG_IGN); print('ready',flush=True); time.sleep(10)"
    parent = f"import subprocess,sys,time; c=subprocess.Popen([sys.executable,'-c',{child!r}],stdout=subprocess.PIPE,text=True); c.stdout.readline(); print(c.pid,flush=True); time.sleep(10)"
    leader = subprocess.Popen([sys.executable, "-c", parent], stdout=subprocess.PIPE, text=True, start_new_session=True)
    child_pid = int(leader.stdout.readline())
    terminate([(leader, None)])
    assert leader.returncode == -signal.SIGTERM
    state = subprocess.run(["ps", "-o", "stat=", "-p", str(child_pid)], capture_output=True, text=True, check=False).stdout.strip()
    assert not state or state.startswith("Z"), f"Child survived: {state}"
    leader.stdout.close()
    print("Process-group cleanup rejects surviving descendants")


def main():
    if sys.argv[1:] == ["--self-test"]:
        return self_test()
    if sys.argv[1:] == ["--cleanup-test"]:
        return cleanup_test()
    for tool in ("git", "bun", "node"):
        if shutil.which(tool) is None:
            raise RuntimeError(f"Missing required tool: {tool}")
    root = Path(run(("git", "rev-parse", "--show-toplevel"), Path.cwd(), capture=True).strip())
    with tempfile.TemporaryDirectory(prefix="noheir-l1-") as tmp:
        temp = Path(tmp)
        snapshot = temp / "snapshot"
        snapshot.mkdir()
        paths = run(("git", "ls-files", "-z"), root, capture=True).split("\0")[:-1]
        private = [
            p for p in paths
            if any(part.startswith(".env") and part not in (".env.example", ".env.test") for part in Path(p).parts)
            or p == "worker/.dev.vars"
        ]
        if private:
            raise RuntimeError(f"Refusing tracked private environment files: {', '.join(private)}")
        run(("git", "checkout-index", "--all", "--force", f"--prefix={snapshot}/"), root)
        for rel in DEPENDENCIES:
            link_dependencies(root / rel, snapshot / rel, root, snapshot)
        env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL", "DEVELOPER_DIR", "SDKROOT") if k in os.environ}
        env.update({"CI": "1", "NODE_ENV": "test", "NO_COLOR": "1", "TMPDIR": str(temp / "tmp"), "XDG_CACHE_HOME": str(temp / "cache"), "VITEST_COVERAGE_DIR": str(temp / "coverage")})
        for name in ("tmp", "cache", "coverage"):
            (temp / name).mkdir()
        run((sys.executable, "-B", "scripts/pre-commit.py", "--self-test"), snapshot, env)
        commands = (
            ("app tests and coverage", ("bun", "run", "test:coverage", "--allowOnly=false", "--maxWorkers=4", "--coverage.reportsDirectory", str(temp / "app-coverage"), "--reporter=default", "--reporter=json", f"--outputFile={temp / 'app-tests.json'}")),
            ("worker tests and coverage", ("bun", "run", "--cwd", "worker", "test:coverage", "--allowOnly=false", "--maxWorkers=4", "--coverage.reportsDirectory", str(temp / "worker-coverage"), "--reporter=default", "--reporter=json", f"--outputFile={temp / 'worker-tests.json'}")),
            ("lint", ("bun", "run", "lint")),
            ("typecheck", ("bun", "run", "typecheck")),
        )
        procs, started = [], time.monotonic()
        deadline = started + TIMEOUT
        try:
            for name, cmd in commands:
                log = (temp / (name.split()[0] + ".log")).open("w")
                procs.append((subprocess.Popen(cmd, cwd=snapshot, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True), (name, log, time.monotonic())))
            pending = set(range(len(procs)))
            while pending:
                for i in tuple(pending):
                    proc, (name, log, t0) = procs[i]
                    rc = proc.poll()
                    if rc is not None:
                        log.close()
                        pending.remove(i)
                        if rc:
                            print(f"{name} failed (exit {rc})\n{Path(log.name).read_text()}", file=sys.stderr)
                            raise RuntimeError(f"{name} failed")
                        print(f"{name} passed in {time.monotonic() - t0:.2f}s", flush=True)
                if pending and time.monotonic() >= deadline:
                    raise TimeoutError(f"L1 checks exceeded {TIMEOUT}s")
                if pending:
                    time.sleep(0.1)
            for _, (_, log, _) in procs:
                print(Path(log.name).read_text(), end="", flush=True)
            for rep in ("app-tests.json", "worker-tests.json"):
                check_tests(temp / rep)
            check_coverage(temp / "app-coverage/coverage-summary.json")
            check_coverage(temp / "worker-coverage/coverage-summary.json")
            print(f"L1 index snapshot passed in {time.monotonic() - started:.2f}s", flush=True)
        finally:
            terminate(procs)
            for _, (_, log, _) in procs:
                if not log.closed:
                    log.close()


if __name__ == "__main__":
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda s, _: (_ for _ in ()).throw(SystemExit(128 + s)))
    try:
        main()
    except (OSError, ValueError, KeyError, RuntimeError, TimeoutError, subprocess.SubprocessError) as err:
        print(f"pre-commit failed: {err}", file=sys.stderr)
        sys.exit(1)
