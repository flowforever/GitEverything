#!/usr/bin/env python3
"""Select only DiffFixture using the actual isolated native GTK file dialog.

Uses the same conservative visual OCR path as the proven regular native
picker, with a different exact folder name and evidence names. No production
state mutation, injected dialog paths, or broad native desktop introspection.
"""
import csv
import io
import os
import re
import subprocess
import time

ROOT = os.environ["GE_NATIVE_DIR"]
REPO = os.environ["GE_NATIVE_DIFF_REPO"]
OUT = os.environ["GE_E2E_OUTPUT_DIR"]
assert os.environ["GITHUB_ACTIONS"] == "true"
assert os.environ["RUNNER_OS"] == "Linux" and os.environ.get("DISPLAY")
assert REPO == os.path.join(ROOT, "home", "DiffFixture")
assert os.path.realpath(REPO) == REPO
assert os.path.realpath(os.environ["HOME"]) == os.path.join(ROOT, "home")
assert os.path.isdir(os.path.join(REPO, ".git"))


def command(*args):
    return subprocess.check_output(args, text=True, timeout=15).strip()


def wait(fn, label, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = fn()
        if value:
            return value
        time.sleep(.15)
    raise RuntimeError("Timed out waiting for " + label)


def picker_window():
    result = subprocess.run(
        ["xdotool", "search", "--onlyvisible", "--name", "^Open repository$"],
        capture_output=True, text=True, timeout=5)
    matches = result.stdout.split()
    return matches[0] if result.returncode == 0 and len(matches) == 1 else None


def geometry(window):
    info = command("xwininfo", "-id", window)
    result = []
    for key in ("Absolute upper-left X", "Absolute upper-left Y", "Width", "Height"):
        found = re.search(r"^\s*" + re.escape(key) + r":\s*(-?\d+)", info, re.MULTILINE)
        assert found, "Missing native geometry: " + key
        result.append(int(found.group(1)))
    return tuple(result)


def capture(name):
    file = os.path.join(OUT, "native-diff-picker-" + name + ".png")
    subprocess.run(["import", "-window", "root", file], check=True, timeout=10)
    return file


def visible(window, label, name, region):
    screenshot = capture(name)
    x, y, w, h = geometry(window)
    text = command("tesseract", screenshot, "stdout", "--psm", "11", "tsv")
    matches = []
    for row in csv.DictReader(io.StringIO(text), delimiter="\t"):
        if row.get("text", "").casefold() != label.casefold() or float(row.get("conf", "-1")) < 50:
            continue
        cx = int(row["left"]) + int(row["width"]) // 2
        cy = int(row["top"]) + int(row["height"]) // 2
        px, py = (cx - x) / w, (cy - y) / h
        if region[0] <= px <= region[2] and region[1] <= py <= region[3]:
            matches.append((cx, cy))
    return matches[0] if len(matches) == 1 else None


def click_visible(window, label, name, region, clicks=1):
    command("xdotool", "windowactivate", "--sync", window)
    assert command("xdotool", "getactivewindow") == window
    last = None
    since = 0

    def settled():
        nonlocal last, since
        point = visible(window, label, name, region)
        current = point, geometry(window)
        now = time.monotonic()
        if point is None or current != last:
            last, since = current, now
            return None
        return point if now - since >= .45 else None

    x, y = wait(settled, "unique settled native text " + label)
    assert picker_window() == window and command("xdotool", "getactivewindow") == window
    print("Exact visible target", label, x, y, flush=True)
    command("xdotool", "mousemove", "--sync", str(x), str(y), "click",
            "--repeat", str(clicks), "--delay", "100", "1")


try:
    window = wait(picker_window, "unique GTK Open repository picker")
    # The native picker may start at Recent or the previously opened original
    # fixture. Navigate Home explicitly before using the *second* exact row.
    click_visible(window, "Home", "home", (0, 0, .25, .30))
    click_visible(window, os.path.basename(REPO), "checkout", (.14, .045, .99, .85), clicks=2)
    wait(lambda: visible(window, os.path.basename(REPO), "breadcrumb", (.14, 0, .99, .06)),
         "exact DiffFixture breadcrumb")
    capture("confirmed-path")
    click_visible(window, "Open", "accept", (.6, .8, 1, 1))
    wait(lambda: picker_window() is None, "native picker dismissed")
    print("Selected exact second DiffFixture via actual GTK folder picker", flush=True)
except Exception:
    capture("failure")
    raise
