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


DIALOG_TITLE = "Connect local companion"
GTK_ALERT_NAME = "Warning"
FIXTURE_MAIN_TITLE = "GitEverything Synthetic Companion Fixture"


def direct_children(node, limit):
    count = node.get_child_count()
    assert 0 <= count <= limit, "unexpected direct AX child count"
    for i in range(count):
        child = node.get_child_at_index(i)
        if child is not None:
            yield child


def walk(node, depth=0, remaining=None):
    # Only called on the already identified genuine target modal. Never
    # recurse into the app's unrelated WebKit document/main window.
    if remaining is None:
        remaining = [250]
    assert depth <= 16 and remaining[0] > 0, "unexpected target modal AX bounds"
    remaining[0] -= 1
    yield node
    for child in direct_children(node, 250):
        yield from walk(child, depth + 1, remaining)


def active(node, Atspi):
    states = node.get_state_set()
    return states.contains(Atspi.StateType.SHOWING) and states.contains(Atspi.StateType.ENABLED)


def owned_x11_window(pid, title):
    # Inspect X11 ownership BEFORE reading the AX tree. No fuzzy title,
    # filtering away duplicate matches, or accepting an unowned window.
    assert title in (DIALOG_TITLE, FIXTURE_MAIN_TITLE), "unsupported diagnostic native title"
    try:
        raw = command(["xdotool", "search", "--onlyvisible", "--name", "^" + title + "$"])
    except subprocess.CalledProcessError as exc:
        if exc.returncode == 1 and not (exc.output or "").strip():
            return None
        raise
    matches = raw.splitlines()
    if not matches:
        return None
    assert len(matches) == 1, "native X11 title is ambiguous"
    xid = matches[0]
    assert xid.isascii() and xid.isdecimal(), "invalid native X11 window identity"
    assert command(["xdotool", "getwindowname", xid]) == title, "native X11 title changed"
    assert command(["xdotool", "getwindowpid", xid]) == str(pid), "foreign native dialog"
    return xid


def owned_modal(pid, activate):
    xid = owned_x11_window(pid, DIALOG_TITLE)
    if xid is None:
        return None
    if activate:
        command(["xdotool", "windowactivate", "--sync", xid])
    assert command(["xdotool", "getactivewindow"]) == xid, "native dialog not focused"
    return xid


def find_top_level_dialog(pid, Atspi, report):
    candidates = []
    roles = (Atspi.Role.DIALOG, Atspi.Role.FRAME, Atspi.Role.WINDOW)
    report["hostTopLevel"] = []
    report["skippedKnownMain"] = 0
    report["exactHostApplications"] = 0
    # Enumerate ONLY desktop applications and their direct windows. Do
    # not dereference stale WebKit descendant objects under the known
    # fixture main window. An unclassified/stale top-level object or any
    # error in the target modal remains fail-closed (retried by wait).
    desktop = Atspi.get_desktop(0)
    for app in direct_children(desktop, 32):
        if app.get_process_id() != pid:
            continue
        report["exactHostApplications"] += 1
        for node in direct_children(app, 64):
            role = node.get_role()
            name = node.get_name() or ""
            owner = node.get_process_id()
            assert len(report["hostTopLevel"]) < 128, "too many host top-level objects"
            report["hostTopLevel"].append({"role": str(role)[:100], "name": name[:160], "pid": owner})
            if role == Atspi.Role.ALERT or name in (GTK_ALERT_NAME, DIALOG_TITLE):
                # Actual GTK maps this warning message dialog to ALERT/name
                # Warning while the owned X11 window retains the exact title.
                # No alternative role/name, foreign or second alert is trusted.
                assert role == Atspi.Role.ALERT and name == GTK_ALERT_NAME and owner == pid, \
                    "foreign or invalid GTK warning AX modal"
                candidates.append(node)
            elif name == FIXTURE_MAIN_TITLE and role in roles and owner == pid:
                report["skippedKnownMain"] += 1
                # Known unrelated fixture main/WebKit branch; never walk it.
                continue
            # Other direct top-level windows are observed by title/role/PID
            # only. They are not candidates and no descendants are queried.
    report["exactModalCandidates"] = len(candidates)
    assert len(candidates) <= 1, "native AX warning modal is ambiguous"
    assert report["exactHostApplications"] <= 1, "native AX host application is ambiguous"
    if not candidates:
        return None
    target = candidates[0]
    assert active(target, Atspi), "exact native AX modal is not active"
    return target


def verify_modal_geometry(target, Atspi, xid, report):
    # X11 client bounds, not decoration/frame-relative coordinates.
    # A target with no Component interface is explicitly recorded as such;
    # never invent bounds. If advertised, exact screen/client or actual
    # EWMH-decorated frame bounds must agree.
    component = target.get_component_iface()
    if component is None:
        report["geometry"] = {"componentSupported": False}
        return
    rect = component.get_extents(Atspi.CoordType.SCREEN)
    ax = [rect.x, rect.y, rect.width, rect.height]
    assert all(type(v) is int for v in ax) and ax[2] > 0 and ax[3] > 0, "invalid AX screen geometry"
    raw = command(["xwininfo", "-id", xid])
    labels = ["Absolute upper-left X", "Absolute upper-left Y", "Width", "Height"]
    bounds = []
    for label in labels:
        matches = re.findall(r"^\s*" + re.escape(label) + r":\s*(-?\d+)\s*$", raw, re.M)
        assert len(matches) == 1, "ambiguous X11 client geometry"
        bounds.append(int(matches[0]))
    report["geometry"] = {"componentSupported": True, "axScreen": ax, "x11Client": bounds}
    if ax == bounds:
        report["geometry"]["matched"] = "client"
        return
    # EWMH 5.17: the window manager publishes left/right/top/bottom
    # frame widths as CARDINAL[4]/32 on the *client* window. GTK may
    # expose the full decorated frame rather than the X11 client rect.
    # https://specifications.freedesktop.org/wm/1.5/ar01s05.html
    # Derive only from the actual same-XID property; no tolerance or
    # theme-specific guessed offsets.
    frame_raw = command(["xprop", "-id", xid, "_NET_FRAME_EXTENTS"])
    frame = re.fullmatch(r"_NET_FRAME_EXTENTS\(CARDINAL\) = "
                         r"([0-9]{1,5}), ([0-9]{1,5}), ([0-9]{1,5}), ([0-9]{1,5})", frame_raw)
    assert frame is not None, "native X11 frame extents missing or malformed"
    extents = [int(v) for v in frame.groups()]
    assert all(0 <= v <= 65535 for v in extents), "native X11 frame extents out of bounds"
    left, right, top, bottom = extents
    x, y, width, height = bounds
    assert 0 < width <= 65535 and 0 < height <= 65535, "invalid X11 client dimensions"
    framed = [x - left, y - top, width + left + right, height + top + bottom]
    report["geometry"].update({"frameExtents": extents, "x11Frame": framed})
    assert all(-(2**31) <= v < 2**31 for v in framed[:2]) and \
        all(0 < v <= 65535 for v in framed[2:]), "native X11 frame dimensions out of bounds"
    assert ax == framed, "native AX screen differs from exact owned X11 client and frame geometry"
    report["geometry"]["matched"] = "frame"


def consent_identity(text, peer_sha):
    assert HEX.fullmatch(peer_sha), "invalid expected peer SHA"
    return {
        "peerSha256": bool(re.search(r"Executable SHA-256:\s*" + re.escape(peer_sha) + r"(?![0-9a-fA-F])", text)),
        "fixturePackage": "Package: fixture.companion 1.0.0" in text,
        "fixtureAccount": "Account: synthetic fixture account only (" in text,
        "question": "Connect to the exact already-started local companion once?" in text,
        "checkout": "Checkout: private synthetic fixture checkout" in text,
        "noLaunchNotice": bool(re.search(r"Expires within 2 minutes\. Approval does not launch a process or establish\s+peer identity\.", text)),
    }


def visible_interface_text(node, Atspi):
    iface = node.get_text_iface()
    if iface is None:
        return None
    # Atspi.Accessible is a GI object implementing multiple interfaces.
    # Its get_text() is not the Text range call: dispatch explicitly to
    # Text, not the ambiguous method on the returned Accessible proxy.
    # https://gnome.pages.gitlab.gnome.org/at-spi2-core/libatspi/method.Text.get_text.html
    length = Atspi.Text.get_character_count(iface)
    assert type(length) is int and 0 <= length <= 8192, "invalid native text length"
    text = Atspi.Text.get_text(iface, 0, length)
    assert type(text) is str and len(text) == length, "incomplete native text range"
    return text


def dialog(pid, button_name, peer_sha, Atspi, diagnostics):
    report = {"stage": "owned-x11", "button": button_name}
    try:
        xid = owned_modal(pid, True)
        if xid is None:
            return None
        report["xid"] = xid
        report["stage"] = "direct-host-windows"
        target = find_top_level_dialog(pid, Atspi, report)
        if target is None:
            return None
        report["stage"] = "exact-target-modal-geometry"
        verify_modal_geometry(target, Atspi, xid, report)
        report["stage"] = "exact-target-modal-tree"
        nodes = list(walk(target))
        visible = []
        buttons = []
        report["visibleTargetNodes"] = []
        for n in nodes:
            if n.get_process_id() != pid or not active(n, Atspi):
                continue
            name = n.get_name() or ""
            role = n.get_role()
            visible.append(name)
            if len(report["visibleTargetNodes"]) < 80:
                report["visibleTargetNodes"].append({"role": str(role)[:100], "name": name[:160]})
            text = visible_interface_text(n, Atspi)
            if text is not None:
                visible.append(text)
            if role == Atspi.Role.PUSH_BUTTON and name == button_name:
                buttons.append(n)
        text = "\n".join(visible)
        report["stage"] = "exact-visible-consent-identity"
        report["identityChecks"] = consent_identity(text, peer_sha)
        assert all(report["identityChecks"].values()), "native consent exact synthetic identity text unavailable"
        report["stage"] = "exact-native-button"
        report["buttonCandidates"] = len(buttons)
        assert len(buttons) == 1, "native decision button not unique"
        button = buttons[0]
        action = button.get_action_iface()
        assert action is not None
        n_actions = action.get_n_actions()
        assert 0 <= n_actions <= 16, "unexpected native action count"
        actions = [action.get_action_name(i) for i in range(n_actions)]
        report["actions"] = [str(a)[:80] for a in actions]
        assert actions.count("click") == 1, "native action unavailable"
        assert button.get_process_id() == pid and active(button, Atspi)
        assert owned_modal(pid, False) == xid, "native modal changed before semantic action"
        report["stage"] = "exact-owned-native-action-ready"
        return action, actions.index("click"), xid
    except Exception as exc:
        report["error"] = str(exc)[:512]
        raise
    finally:
        diagnostics.append(report)
        del diagnostics[:-8]  # bounded last attempts, synthetic target only


def capture_modal_failure(root, name, host, diagnostics, original, env):
    # Diagnostics are best effort only and never turn failure into success.
    # Screenshot only an independently owned exact target or known main
    # window; never capture an arbitrary desktop or unknown X11 window.
    report = {"scope": "synthetic-fixture-only", "hostPid": host.pid, "attempts": diagnostics,
              "failure": str(original)[:512]}
    screenshot = root / (name + "-native-modal-failure.png")
    try:
        if host.poll() is None:
            xid = owned_x11_window(host.pid, DIALOG_TITLE)
            title = DIALOG_TITLE
            if xid is None:
                xid = owned_x11_window(host.pid, FIXTURE_MAIN_TITLE)
                title = FIXTURE_MAIN_TITLE
            if xid is not None:
                subprocess.run(["import", "-window", xid, str(screenshot)], check=True, timeout=10, env=env)
                assert screenshot.stat().st_size > 0
                report["screenshot"] = {"title": title, "xid": xid,
                    "sha256": hashlib.sha256(screenshot.read_bytes()).hexdigest()}
    except Exception as exc:
        report["screenshotFailure"] = str(exc)[:512]
    try:
        (root / (name + "-native-modal-diagnostics.json")).write_text(json.dumps(report, indent=2) + "\n")
    except Exception as exc:
        print("GE_NATIVE_COMPANION_FIXTURE_DIAGNOSTIC_WRITE_FAILED", type(exc).__name__, file=__import__("sys").stderr)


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
    plan_validated = False
    diagnostics = []
    try:
        with out.open("xb") as stdout, err.open("xb") as stderr:
            host = subprocess.Popen([str(args.host)], env=env, stdout=stdout, stderr=stderr, start_new_session=True)
        plan = wait(lambda: log_plan(out) if host.poll() is None else None, 35, "owned fixture plan")
        peer_path, endpoint = validate_plan(plan, args.host, args.host_sha, args.peer_sha, host.pid)
        plan_validated = True
        # Verify exact visible native consent before starting any companion.
        button_name = "Allow once" if allow else "Cancel"
        action, index, xid = wait(lambda: dialog(host.pid, button_name, args.peer_sha, Atspi, diagnostics), 25, "owned native modal")
        screenshot = root / (name + "-native-consent.png")
        subprocess.run(["import", "-window", xid, str(screenshot)], check=True, timeout=10, env=env)
        assert screenshot.stat().st_size > 0
        # Genuine native semantic decision first, then independent
        # user-started fixed fixture peer. No connection/bootstrap on Cancel.
        action, index, xid = wait(lambda: dialog(host.pid, button_name, args.peer_sha, Atspi, diagnostics), 5, "owned native decision")
        assert not any(x.startswith(RECEIPT_PREFIX) or x == HOST_DONE for x in bounded_log(out).splitlines())
        assert owned_modal(host.pid, False) == xid, "native modal changed before exact action"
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
    except Exception as exc:
        if plan_validated and host is not None:
            capture_modal_failure(root, name, host, diagnostics, exc, env)
        raise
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
