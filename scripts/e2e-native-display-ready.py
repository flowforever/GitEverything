"""Fail closed before native GUI execution if the owned X display isn't ready."""
import os
import pathlib as P
import re
import stat
import subprocess
import sys
import time


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_proc(pid):
    d = P.Path("/proc") / str(pid)
    fields = (d / "stat").read_text().rsplit(")", 1)[1].split()
    argv = (d / "cmdline").read_bytes().rstrip(b"\0").decode().split("\0")
    return dict(pid=pid, state=fields[0], ppid=int(fields[1]), start=fields[19],
                uid=d.stat().st_uid, argv=argv)


def identity(proc):
    return tuple(proc[k] for k in ("pid", "ppid", "start", "uid", "argv"))


def alive(proc, reader=read_proc):
    now = reader(proc["pid"])
    require(identity(now) == identity(proc) and now["state"] not in ("Z", "X"),
            "owned process changed or died")


def paired(argv, key, val):
    return [argv[i + 1] for i, x in enumerate(argv[:-1]) if x == key] == [val]


def local_inputs(env, uid=None):
    display = env["DISPLAY"]
    require(re.fullmatch(r":[0-9]{1,5}", display), "nonlocal display")
    root = P.Path(env["GE_NATIVE_DIR"])
    tmp = root / "xvfb-tmp"
    auth = P.Path(env["XAUTHORITY"])
    uid = os.getuid() if uid is None else uid
    require(root.is_absolute() and root.resolve(strict=True) == root
            and tmp.resolve(strict=True) == tmp, "foreign fixture root")
    require(auth.is_absolute() and auth.parent.parent == tmp
            and auth.parent.name.startswith("xvfb-run.") and auth.name == "Xauthority"
            and auth.resolve(strict=True) == auth, "foreign auth path")
    for d in (root, tmp, auth.parent):
        st = d.stat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == uid and st.st_mode & 0o077 == 0,
                "unsafe private directory")
    require(stat.S_ISREG(auth.stat().st_mode) and auth.stat().st_uid == uid
            and auth.stat().st_mode & 0o077 == 0, "unsafe auth ownership/mode")
    return display, auth, uid


def validate_xvfb(proc, runner, display, auth, uid):
    argv = proc["argv"]
    require(proc["uid"] == uid and proc["ppid"] == runner["pid"] and len(argv) > 1
            and argv[1] == display and paired(argv, "-auth", str(auth))
            and paired(argv, "-nolisten", "tcp"), "owned Xvfb has wrong display/auth/transport")


def find_owned(display, auth, uid):
    pid = os.getppid()
    runner = None
    visited = set()
    while pid > 1 and pid not in visited:
        visited.add(pid)
        r = read_proc(pid)
        # Debian/Ubuntu xvfb-run is an actual /bin/sh script. Do not find a
        # matching string anywhere else in arbitrary argv.
        if r["uid"] == uid and len(r["argv"]) >= 3 and r["argv"][1] == "/usr/bin/xvfb-run" and "-a" in r["argv"][2:]:
            runner = r
            break
        pid = r["ppid"]
    require(runner is not None, "no exact owned xvfb-run ancestor")
    kids = (P.Path("/proc") / str(runner["pid"]) / "task" / str(runner["pid"]) / "children").read_text().split()
    matches = []
    for child in kids:
        try:
            r = read_proc(int(child))
            exe = (P.Path("/proc") / child / "exe").resolve(strict=True)
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
        if exe == P.Path("/usr/bin/Xvfb").resolve(strict=True):
            matches.append(r)
    require(len(matches) == 1, "missing or ambiguous owned Xvfb child")
    x = matches[0]
    validate_xvfb(x, runner, display, auth, uid)
    alive(x)
    return x


def command(args):
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=1.0,
                           env={**os.environ, "LC_ALL": "C"})
        return r.stdout if r.returncode == 0 else ""
    except subprocess.TimeoutExpired:
        return ""


def stable_ready(check, processes, limit=15, clock=time.monotonic, pause=time.sleep,
                 check_alive=alive):
    deadline = clock() + limit
    successes = attempts = 0
    while clock() < deadline:
        for proc in processes:
            check_alive(proc)
        ok = check()
        for proc in processes:
            check_alive(proc)
        attempts += 1
        successes = successes + 1 if ok else 0
        if successes >= 2:
            return attempts
        pause(.1)
    raise ValueError("timed out: actual X display/window manager not ready")


def x_display_ready(output, display):
    return re.search(r"^name of display:\s*" + re.escape(display) + r"(?:\.0)?\s*$",
                     output, re.M) is not None


def wm_window_id(root_property):
    m = re.search(r"window id # (0x[0-9a-fA-F]+)\s*$", root_property)
    return m[1] if m and int(m[1], 16) else None


def wm_properties_ready(window, properties):
    return (re.search(r"window id # " + re.escape(window) + r"\s*$", properties, re.M) is not None
            and re.search(r'_NET_WM_NAME\([^)]*\) = "Openbox"', properties) is not None)


def main(argv):
    require(os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_OS") == "Linux",
            "hosted Linux fixture only")
    display, auth, uid = local_inputs(os.environ)
    x = find_owned(display, auth, uid)
    def x_ready():
        return x_display_ready(command(["/usr/bin/xdpyinfo", "-display", display]), display)
    if not argv:
        attempts = stable_ready(x_ready, [x])
        print(f"Owned Xvfb display={display} pid={x['pid']} start={x['start']} ready after {attempts} observations")
        return
    require(len(argv) == 2 and argv[0] == "--wm" and argv[1].isdigit(), "invalid WM invocation")
    wm = read_proc(int(argv[1]))
    require(wm["ppid"] == os.getppid() and wm["uid"] == uid
            and (P.Path("/proc") / str(wm["pid"]) / "exe").resolve(strict=True)
            == P.Path("/usr/bin/openbox").resolve(strict=True), "foreign WM process")
    def wm_ready():
        if not x_ready():
            return False
        window = wm_window_id(command(["/usr/bin/xprop", "-root", "_NET_SUPPORTING_WM_CHECK"]))
        if not window:
            return False
        return wm_properties_ready(window, command(["/usr/bin/xprop", "-id", window,
                                                    "_NET_SUPPORTING_WM_CHECK", "_NET_WM_NAME"]))
    attempts = stable_ready(wm_ready, [x, wm])
    print(f"Owned Openbox pid={wm['pid']} display={display} ready after {attempts} observations")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (ValueError, OSError, KeyError, UnicodeError) as error:
        print("Native X startup FAILED:", error, file=sys.stderr)
        sys.exit(1)
