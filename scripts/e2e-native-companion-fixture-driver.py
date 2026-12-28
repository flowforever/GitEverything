#!/usr/bin/env python3
"""Actual Linux AT-SPI native consent for dedicated synthetic fixture binaries.
Run only in a private hosted Xvfb/D-Bus session. No renderer, OCR or injected
decision. No provider or credential; no stable app data. Fail closed.
"""
import argparse
import hashlib
import json
import os
import re
import signal
import stat
import subprocess
import time
from pathlib import Path

if not __debug__:
    raise RuntimeError("fixture validation must not run with optimized assertions disabled")

HOST = "ge-native-companion-fixture"
PEER = "ge-native-companion-fixture-peer"
PLAN_PREFIX = "GE_NATIVE_COMPANION_FIXTURE_PLAN "
HOST_DONE = "GE_NATIVE_COMPANION_FIXTURE_COMPLETED actual-native-consent-kernel-peer-synthetic-protocol"
DENIED = "GE_NATIVE_COMPANION_FIXTURE_DENIED fixture native consent denied, closed or expired"
PEER_DONE = "GE_NATIVE_COMPANION_FIXTURE_PEER_COMPLETED kernel-mutual-auth-synthetic-protocol"
RECEIPT_PREFIX = "GE_NATIVE_COMPANION_FIXTURE_RECEIPT "
RECEIPT_TRUE = {"authenticated", "subscribed", "started", "receivedDelta", "cancelAcknowledged",
                "cancelledTerminal", "unsupportedUsage", "closed", "syntheticFixtureOnly"}
HEX = re.compile(r"[0-9a-f]{64}\Z")
MAX_ELF = 256 * 1024 * 1024
PLAN_KEYS = {"peer", "peerSha256", "endpoint", "host", "hostPid", "hostSha256", "bindingSha256"}


def exact_hash(path, expected):
    assert HEX.fullmatch(expected), "noncanonical SHA"
    fd = os.open(path, os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW)
    try:
        before = os.fstat(fd)
        assert stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and before.st_mode & 0o111
        assert 0 < before.st_size <= MAX_ELF
        h = hashlib.sha256()
        size = 0
        with os.fdopen(os.dup(fd), "rb") as stream:
            for block in iter(lambda: stream.read(128 * 1024), b""):
                size += len(block)
                assert size <= MAX_ELF
                h.update(block)
        after = os.fstat(fd)
        named = os.lstat(path)
        assert (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) == (
            after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns)
        assert (named.st_dev, named.st_ino, named.st_size) == (before.st_dev, before.st_ino, before.st_size)
        assert size == before.st_size and h.hexdigest() == expected, "exact binary SHA differs"
    finally:
        os.close(fd)


def private_root(path):
    p = Path(path)
    m = p.lstat()
    assert p.is_absolute() and p.resolve(strict=True) == p
    assert stat.S_ISDIR(m.st_mode) and m.st_uid == os.geteuid() and stat.S_IMODE(m.st_mode) == 0o700
    return p


def validate_plan(plan, host, host_sha, peer_sha, pid):
    assert type(plan) is dict and set(plan) == PLAN_KEYS
    assert type(plan["hostPid"]) is int and plan["hostPid"] == pid
    assert plan["host"] == str(host) and plan["hostSha256"] == host_sha
    assert plan["peerSha256"] == peer_sha and HEX.fullmatch(plan["bindingSha256"])
    peer = Path(plan["peer"])
    root = private_root(peer.parent)
    assert root.parent == Path("/tmp") and root.name.startswith("ge-native-companion-fixture-")
    assert peer == root / PEER and peer.resolve(strict=True) == peer
    endpoint = root / "peer-slot" / "peer.sock"
    assert plan["endpoint"] == str(endpoint)
    private_root(endpoint.parent)
    m = endpoint.lstat()
    assert stat.S_ISSOCK(m.st_mode) and m.st_uid == os.geteuid() and stat.S_IMODE(m.st_mode) == 0o600
    exact_hash(peer, peer_sha)
    assert Path(os.readlink(f"/proc/{pid}/exe")) == host
    exact_hash(host, host_sha)
    return peer, endpoint


def command(args, timeout=7):
    return subprocess.check_output(args, text=True, stderr=subprocess.STDOUT, timeout=timeout).strip()


def walk(node, depth=0):
    assert depth <= 16, "unexpected AX depth"
    yield node
    count = node.get_child_count()
    assert 0 <= count <= 250, "unexpected AX tree width"
    for i in range(count):
        child = node.get_child_at_index(i)
        if child is not None:
            yield from walk(child, depth + 1)


def active(node, Atspi):
    states = node.get_state_set()
    return states.contains(Atspi.StateType.SHOWING) and states.contains(Atspi.StateType.ENABLED)


def dialog(pid, button_name, peer_sha, Atspi):
    candidates = []
    # Inspect exact kernel-associated AT-SPI application only.
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        if app is None or app.get_process_id() != pid:
            continue
        for node in walk(app):
            if (node.get_role() in (Atspi.Role.DIALOG, Atspi.Role.FRAME, Atspi.Role.WINDOW)
                    and node.get_name() == "Connect local companion" and active(node, Atspi)
                    and node.get_process_id() == pid):
                candidates.append(node)
    if len(candidates) != 1:
        return None
    target = candidates[0]
    dialogs = command(["xdotool", "search", "--onlyvisible", "--name", "^Connect local companion$"]).splitlines()
    assert len(dialogs) == 1 and command(["xdotool", "getwindowpid", dialogs[0]]) == str(pid), "foreign native dialog"
    xid = dialogs[0]
    command(["xdotool", "windowactivate", "--sync", xid])
    assert command(["xdotool", "getactivewindow"]) == xid, "native dialog not focused"
    nodes = list(walk(target))
    visible = []
    buttons = []
    for n in nodes:
        if n.get_process_id() != pid or not active(n, Atspi):
            continue
        name = n.get_name() or ""
        visible.append(name)
        text = n.get_text_iface()
        if text is not None:
            length = text.get_character_count()
            assert 0 <= length <= 8192
            visible.append(text.get_text(0, length))
        if n.get_role() == Atspi.Role.PUSH_BUTTON and name == button_name:
            buttons.append(n)
    text = "\n".join(visible)
    assert peer_sha in text and "fixture.companion" in text and "synthetic fixture account only" in text, "native consent exact synthetic identity text unavailable"
    assert len(buttons) == 1, "native decision button not unique"
    button = buttons[0]
    action = button.get_action_iface()
    assert action is not None
    actions = [action.get_action_name(i) for i in range(action.get_n_actions())]
    assert actions.count("click") == 1, "native action unavailable"
    # Only the exact active owned dialog and exact semantic button.
    assert button.get_process_id() == pid and active(button, Atspi)
    return action, actions.index("click"), xid


def wait(fn, timeout, label):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        try:
            result = fn()
            if result:
                return result
        except Exception as exc:
            last = str(exc)
        time.sleep(0.1)
    raise RuntimeError(f"Timed out {label}: {last}")


def strict_json(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate JSON field")
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=unique)


def log_plan(path):
    text = bounded_log(path)
    rows = [x[len(PLAN_PREFIX):] for x in text.splitlines() if x.startswith(PLAN_PREFIX)]
    assert len(rows) <= 1, "multiple fixture plans"
    return strict_json(rows[0]) if rows else None


def validate_receipt(lines, allow):
    rows = [x[len(RECEIPT_PREFIX):] for x in lines if x.startswith(RECEIPT_PREFIX)]
    if not allow:
        assert not rows, "cancel lane emitted unauthorized protocol receipt"
        return None
    assert len(rows) == 1, "positive fixture must emit exactly one protocol receipt"
    receipt = strict_json(rows[0])
    assert type(receipt) is dict and set(receipt) == RECEIPT_TRUE | {"productionAuthority"}
    assert all(receipt[k] is True for k in RECEIPT_TRUE) and receipt["productionAuthority"] is False
    return receipt


def bounded_log(path):
    with path.open("rb") as stream:
        data = stream.read(1024 * 1024 + 1)
    assert len(data) <= 1024 * 1024
    return data.decode("utf-8", errors="strict")


def stop_owned(p):
    if p is None or p.poll() is not None:
        return
    os.killpg(p.pid, signal.SIGTERM)
    try:
        p.wait(timeout=5)
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL)
        p.wait(timeout=5)


def child_env(root):
    assert os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_OS") == "Linux"
    assert os.geteuid() != 0 and os.environ.get("DISPLAY") and os.environ.get("DBUS_SESSION_BUS_ADDRESS")
    # Existing fixture runner owns these directories, never pass real home,
    # tokens or arbitrary loader environment to host or peer.
    env = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8", "NO_AT_BRIDGE": "0"}
    for key in ("DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "XAUTHORITY"):
        if key in os.environ:
            env[key] = os.environ[key]
    for key in ("HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR"):
        d = private_root(os.environ[key])
        assert d.is_relative_to(root), f"non-private {key}"
        env[key] = str(d)
    return env


def run_lane(args, root, env, Atspi, allow):
    name = "allow" if allow else "cancel"
    out = root / (name + "-host.stdout.log")
    err = root / (name + "-host.stderr.log")
    peer_out = root / (name + "-peer.stdout.log")
    peer_err = root / (name + "-peer.stderr.log")
    host = peer = None
    plan = None
    try:
        with out.open("xb") as stdout, err.open("xb") as stderr:
            host = subprocess.Popen([str(args.host)], env=env, stdout=stdout, stderr=stderr, start_new_session=True)
        plan = wait(lambda: log_plan(out) if host.poll() is None else None, 35, "owned fixture plan")
        peer_path, endpoint = validate_plan(plan, args.host, args.host_sha, args.peer_sha, host.pid)
        # Verify exact visible native consent before starting any companion.
        button_name = "Allow once" if allow else "Cancel"
        action, index, xid = wait(lambda: dialog(host.pid, button_name, args.peer_sha, Atspi), 25, "owned native modal")
        screenshot = root / (name + "-native-consent.png")
        subprocess.run(["import", "-window", xid, str(screenshot)], check=True, timeout=10, env=env)
        assert screenshot.stat().st_size > 0
        # Genuine native semantic decision first, then independent
        # user-started fixed fixture peer. No connection/bootstrap on Cancel.
        action, index, xid = wait(lambda: dialog(host.pid, button_name, args.peer_sha, Atspi), 5, "owned native decision")
        assert not any(x.startswith(RECEIPT_PREFIX) or x == HOST_DONE for x in bounded_log(out).splitlines())
        assert action.do_action(index), "actual native AT-SPI action rejected"
        if allow:
            with peer_out.open("xb") as stdout, peer_err.open("xb") as stderr:
                peer = subprocess.Popen([str(peer_path), "--fixture-peer", str(endpoint), str(args.host),
                    str(host.pid), args.host_sha, plan["bindingSha256"]], env=env, stdout=stdout, stderr=stderr, start_new_session=True)
        host_code = host.wait(timeout=45)
        peer_code = peer.wait(timeout=15) if peer else None
        lines = bounded_log(out).splitlines()
        errors = bounded_log(err).splitlines()
        receipt = validate_receipt(lines, allow)
        if allow:
            assert host_code == 0 and peer_code == 0
            assert lines.count(HOST_DONE) == 1 and not any(x.startswith("GE_NATIVE_COMPANION_FIXTURE_DENIED") for x in errors)
            # The peer must separately emit its exact checked protocol marker.
            assert bounded_log(peer_out).splitlines().count(PEER_DONE) == 1
        else:
            assert host_code == 1 and peer is None and HOST_DONE not in lines and errors.count(DENIED) == 1
        return {"lane": name, "nativeDialog": "Connect local companion", "actualButton": button_name,
            "hostPid": host.pid, "nativeWindowId": xid, "hostExit": host_code, "peerExit": peer_code,
            "hostSha256": args.host_sha, "peerSha256": args.peer_sha, "bindingSha256": plan["bindingSha256"],
            "screenshotSha256": hashlib.sha256(screenshot.read_bytes()).hexdigest(), "protocolReceipt": receipt}
    finally:
        stop_owned(peer)
        stop_owned(host)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--host", type=Path, required=True)
    p.add_argument("--peer", type=Path, required=True)
    p.add_argument("--host-sha", required=True)
    p.add_argument("--peer-sha", required=True)
    p.add_argument("--output", type=Path, required=True)
    a = p.parse_args()
    assert a.host.name == HOST and a.peer == a.host.with_name(PEER)
    assert a.host.resolve(strict=True) == a.host and a.peer.resolve(strict=True) == a.peer
    exact_hash(a.host, a.host_sha)
    exact_hash(a.peer, a.peer_sha)
    root = private_root(a.output)
    assert root.is_relative_to(Path(os.environ["RUNNER_TEMP"]).resolve(strict=True))
    env = child_env(root)
    import gi
    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi
    Atspi.init()
    receipts = [run_lane(a, root, env, Atspi, allow) for allow in (False, True)]
    (root / "native-consent-receipt.json").write_text(json.dumps({"scope":"synthetic-fixture-only","lanes":receipts}, indent=2)+"\n")
    print("GE_NATIVE_COMPANION_FIXTURE_ACTUAL_NATIVE_CANCEL_AND_ALLOW 2/2")


if __name__ == "__main__":
    main()
