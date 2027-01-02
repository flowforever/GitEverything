#!/usr/bin/env python3
"""Held macOS test-only isolation launcher; no App or package, no network fallback."""
import argparse
import errno
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import socket
import stat
import subprocess
import sys

TEST = ("extensions::broker::project_context::native_issuer::terminal::"
        "native_terminal_macos_qualification::real_two_workspace_macos_pty_sessions_qualification")
MARKER = "GE_NATIVE_TERMINAL_MACOS_CORE_QUALIFICATION: real macOS PTYs, held checkout proof, independent streamed sessions, resize, exact process identities/reap; UI consent/installed package NOT tested"
SANDBOX = Path("/usr/bin/sandbox-exec")
PYTHON = Path("/usr/bin/python3")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def system_binary(path):
    s = path.lstat()
    assert stat.S_ISREG(s.st_mode) and s.st_uid == 0 and s.st_mode & 0o111
    assert not s.st_mode & 0o022 and path.resolve(strict=True) == path


def owned_dir(path):
    s = path.lstat()
    assert stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid() and s.st_gid == os.getgid()
    assert stat.S_IMODE(s.st_mode) == 0o700 and path.resolve(strict=True) == path


def literal(path):
    # Unambiguous SBPL string literal. Fail on unsupported path, never interpolate
    # quote/backslash/control bytes into the sandbox policy.
    value = str(path)
    assert re.fullmatch(r"/[A-Za-z0-9._ /-]+", value)
    return '"' + value + '"'


def profile(root, fixture, host_home):
    # Native PTYs need their own kernel tty endpoints and /dev/null. Explicit
    # narrow device names, not all /dev and not an ordinary filesystem fallback.
    # The production app is never modified. All ordinary writable files must
    # be under the private synthetic fixture, and host HOME is unreadable
    # except this exact dedicated runtime root. Network is denied entirely.
    r, f, h = map(literal, (root, fixture, host_home))
    return (
        "(version 1)\n(allow default)\n(deny network*)\n"
        "(deny file-write* (require-not (require-any "
        f"(subpath {f}) "
        '(regex #"^/dev/(ptmx|tty|ttys[0-9]+|ptys[0-9]+|null)$"))))\n'
        f"(deny file-read* (require-all (subpath {h}) (require-not (subpath {r}))))\n"
    )


PROBE = r"""
import errno, os, pathlib, socket
root=pathlib.Path(os.environ["GE_TERMINAL_FIXTURE_ROOT"])
p=root/"sandbox-positive"
with p.open("xb") as f:f.write(b"owned synthetic fixture")
assert p.read_bytes()==b"owned synthetic fixture"
p.unlink()
try:
    with open(os.environ["GE_TERMINAL_DENIED_SENTINEL"],"r+b"):
        raise AssertionError("sandbox allowed out-of-fixture write")
except OSError as e:
    assert e.errno in (errno.EPERM,errno.EACCES), repr(e)
try:
    with socket.create_connection(("127.0.0.1",int(os.environ["GE_TERMINAL_SANDBOX_PORT"])),timeout=2):
        raise AssertionError("sandbox allowed loopback")
except OSError as e:
    assert e.errno in (errno.EPERM,errno.EACCES), repr(e)
print("GE_MACOS_SANDBOX_PROBE_OK")
"""


def prepare(args):
    assert sys.platform == "darwin" and platform.machine() == "x86_64"
    assert os.getuid() != 0 and os.getuid() == os.geteuid() and os.getgid() == os.getegid()
    for p in (SANDBOX, PYTHON, Path("/usr/bin/git"), Path("/bin/bash"), Path("/usr/bin/true")):
        system_binary(p)
    runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    expected_name = f"ge458-macos-native-{os.environ['GITHUB_RUN_ID']}-{os.environ['GITHUB_RUN_ATTEMPT']}-"
    expected_name += "preflight" if args.preflight_only else "runtime"
    root = Path(args.root)
    assert root.is_absolute()
    if args.preflight_only:
        assert root == runner_temp / expected_name
        root.mkdir(mode=0o700)
        assert not list(root.iterdir())
    else:
        # Only the separately qualified private canonical parent reported by
        # the exact old/new Cargo differential, never a broad /private/tmp
        # sandbox grant. Runtime remains fresh and separate from the build.
        isolation = Path(os.environ["GE_ISOLATION_ROOT"])
        temp = Path("/private/tmp").resolve(strict=True)
        prefix = f"ge458-macos-isolation-{os.environ['GITHUB_RUN_ID']}-{os.environ['GITHUB_RUN_ATTEMPT']}-"
        assert temp == Path("/private/tmp") and isolation.parent == temp
        assert re.fullmatch(re.escape(prefix) + r"[a-z0-9_]{8}", isolation.name)
        owned_dir(isolation)
        assert not isolation.is_relative_to(Path(os.environ["HOME"]).resolve(strict=True))
        assert root == isolation / expected_name
        owned_dir(root)
        assert sorted(p.name for p in root.iterdir()) == ["program"]
        program = root / "program"
        owned_dir(program)
        assert sorted(p.name for p in program.iterdir()) == ["terminal-test"]
        binary = program / "terminal-test"
        s = binary.lstat()
        assert stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid() and s.st_gid == os.getgid()
        assert stat.S_IMODE(s.st_mode) == 0o500 and binary.resolve(strict=True) == binary
        assert re.fullmatch(r"[0-9a-f]{64}", args.binary_sha256 or "")
        assert digest(binary) == args.binary_sha256
    owned_dir(root)
    fixture = root / "fixture"
    fixture.mkdir(mode=0o700)
    for child in ("home", "config", "data", "cache", "runtime", "tmp"):
        (fixture / child).mkdir(mode=0o700)
        owned_dir(fixture / child)
    owned_dir(fixture)
    sentinel = root / "denied-write-sentinel"
    sentinel.write_bytes(b"synthetic guard sentinel")
    sentinel.chmod(0o600)
    real_home = Path(os.environ["HOME"]).resolve(strict=True)
    assert real_home != Path("/") and real_home.stat().st_uid == os.getuid()
    assert fixture != real_home
    policy = root / "sandbox.sb"
    policy.write_text(profile(root, fixture, real_home))
    policy.chmod(0o600)
    return root, fixture, sentinel, policy


def isolate_env(fixture, sentinel, port):
    return dict(
        PATH="/usr/bin:/bin", HOME=str(fixture / "home"), SHELL="/bin/bash",
        LANG="C", LC_ALL="C", TMPDIR=str(fixture / "tmp"),
        XDG_CONFIG_HOME=str(fixture / "config"), XDG_DATA_HOME=str(fixture / "data"),
        XDG_CACHE_HOME=str(fixture / "cache"), XDG_RUNTIME_DIR=str(fixture / "runtime"),
        GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL="/dev/null", GIT_ALLOW_PROTOCOL="file",
        GIT_TERMINAL_PROMPT="0", GE_TERMINAL_NATIVE_FIXTURE="offline-owned-macos-v1",
        GE_TERMINAL_FIXTURE_ROOT=str(fixture), GE_TERMINAL_DENIED_SENTINEL=str(sentinel),
        GE_TERMINAL_SANDBOX_PORT=str(port),
    )


def sandbox_run(policy, command, fixture, env, timeout):
    # No retry with altered sandbox flags, no alternate PTY or inherited
    # credentials. A timeout is failure; cleanup of hosted VM is not evidence.
    try:
        result = subprocess.run(
            [str(SANDBOX), "-f", str(policy), *map(str, command)],
            cwd=fixture, env=env, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout, check=False,
        )
    except subprocess.TimeoutExpired as e:
        if e.output:
            sys.stdout.buffer.write(e.output)
            sys.stdout.flush()
        raise
    sys.stdout.buffer.write(result.stdout)
    sys.stdout.flush()
    assert result.returncode == 0, f"sandboxed process exit {result.returncode}"
    return result.stdout


def strict_empty_fixture(fixture):
    expected = ["cache", "config", "data", "home", "runtime", "tmp"]
    assert sorted(p.name for p in fixture.iterdir()) == expected
    for name in expected:
        child = fixture / name
        owned_dir(child)
        assert next(child.iterdir(), None) is None, "native fixture not pristine"


def probe_cache_roster(fixture):
    # Diagnostic ONLY: the probe tree is permanently retired, never reused or
    # cleaned. Do not follow it farther than these fixed bounds. A deeper/larger
    # synthetic cache is not a sandbox failure; explicitly report truncation
    # and make no claim about uninspected descendants.
    result = []
    truncated = False
    stack = [(fixture, 0)]
    while stack:
        if len(result) >= 128:
            truncated = True
            break
        parent, depth = stack.pop()
        if depth >= 6:
            truncated = True
            continue
        with os.scandir(parent) as entries:
            for entry in entries:
                if len(result) >= 128:
                    truncated = True
                    break
                p = Path(entry.path)
                rel = p.relative_to(fixture)
                assert len(str(rel)) <= 240 and all(part not in (".", "..") and re.fullmatch(r"[A-Za-z0-9._ -]+", part) for part in rel.parts)
                s = entry.stat(follow_symlinks=False)
                assert s.st_uid == os.getuid() and s.st_gid == os.getgid() and not s.st_mode & 0o022
                assert stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode), "probe cache nonregular entry"
                assert p.resolve(strict=True) == p, "probe cache must not redirect"
                if stat.S_ISDIR(s.st_mode):
                    kind = "directory"
                    stack.append((p, depth + 1))
                else:
                    kind = "file"
                result.append({"path": rel.as_posix(), "kind": kind})
    for child in ("home", "config", "data", "cache", "runtime", "tmp"):
        owned_dir(fixture / child)
    return sorted(result, key=lambda row: row["path"]), truncated


def run(args):
    os.umask(0o077)
    root, fixture, sentinel, policy = prepare(args)
    strict_empty_fixture(fixture)
    sentinel_before = digest(sentinel)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(2)
        listener.settimeout(2)
        port = listener.getsockname()[1]
        assert port > 1023
        with socket.create_connection(("127.0.0.1", port), timeout=2):
            peer, addr = listener.accept()
            with peer:
                assert addr[0] == "127.0.0.1"
        with sentinel.open("r+b"):
            pass
        env = isolate_env(fixture, sentinel, port)
        receipt = {
            "actualMacSandboxPreflight": True, "standardUser": True, "networkDenied": True,
            "outsideWriteDenied": True, "insideFixtureWriteVerified": True, "outsideLoopbackListenerVerified": True,
            "sandboxSha256": digest(policy), "hostArchitecture": platform.machine(),
            "hostOS": platform.mac_ver()[0], "fixture": str(fixture),
            "runId": os.environ["GITHUB_RUN_ID"], "attempt": os.environ["GITHUB_RUN_ATTEMPT"],
            "sourceSha": os.environ["GITHUB_SHA"], "preflightOnly": args.preflight_only,
            "caseAdmitted": False,
        }
        if args.preflight_only:
            # Only this early disposable tree runs the system Python probe.
            proof = sandbox_run(policy, [PYTHON, "-c", PROBE], fixture, env, 20)
            assert proof.decode().splitlines().count("GE_MACOS_SANDBOX_PROBE_OK") == 1
            assert digest(sentinel) == sentinel_before
            roster, truncated = probe_cache_roster(fixture)
            receipt.update(probeFixtureRetired=True, probeCacheRoster=roster, probeCacheRosterTruncated=truncated,
                           probeCacheRosterDiagnosticOnly=True,
                           strictFreshNativeFixture=False, actualNativeProcessSandboxProbe=False)
            print("GE_MACOS_SANDBOX_RECEIPT " + json.dumps(receipt, sort_keys=True))
            return
        # Deliberately never run Python in the native runtime tree. Rust first
        # proves entirely pristine fixture, positive own write, and actual
        # EPERM/EACCES sibling write and loopback denial in its own process.
        # Same policy template and still-controlled synthetic listener, no
        # relaxation or cleanup of unknown files.
        strict_empty_fixture(fixture)
        binary = root / "program" / "terminal-test"
        assert digest(binary) == args.binary_sha256
        print("Held macOS qualification binary SHA256: " + args.binary_sha256, flush=True)
        log = sandbox_run(policy, [binary, "--exact", TEST, "--ignored", "--test-threads=1", "--nocapture"],
                          fixture, env, 180)
        text = log.decode()
        assert MARKER in text and "test result: ok. 1 passed; 0 failed; 0 ignored;" in text
        stages = [json.loads(line.split("GE_NATIVE_TERMINAL_CHECK ", 1)[1])
                  for line in text.splitlines() if "GE_NATIVE_TERMINAL_CHECK " in line]
        assert stages and stages[0]["stage"] == "held-checkout-and-receipt-primitives"
        assert all(stages[0]["observed"][key] is True for key in (
            "macosInitialFixtureEmpty", "macosSandboxInsideWriteVerified",
            "macosSandboxNetworkDenied", "macosSandboxWriteDenied", "macosZombieObserverCalibrated"))
        assert digest(binary) == args.binary_sha256 and digest(sentinel) == sentinel_before
        receipt.update(probeFixtureRetired=False, probeCacheRoster=[], probeCacheRosterTruncated=False,
                       probeCacheRosterDiagnosticOnly=False,
                       strictFreshNativeFixture=True, actualNativeProcessSandboxProbe=True)
        print("GE_MACOS_SANDBOX_RECEIPT " + json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--preflight-only", action="store_true")
    parser.add_argument("--binary-sha256")
    options = parser.parse_args()
    assert options.preflight_only == (options.binary_sha256 is None)
    run(options)
