#!/usr/bin/env python3
"""Drive the real GTK folder dialog through its accessibility tree.

Only the synthetic checkout path is permitted; never fill hidden controls or
guess acceptance from an X11 window title alone. All calls remain in the CI
private display and D-Bus session.
"""
import csv
import io
import os
import re
import subprocess
import sys
import time

import pyatspi
from PIL import Image

ROOT = os.environ.get("GE_NATIVE_DIR", "")
REPO = os.environ.get("GE_NATIVE_REPO", "")
assert os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("DISPLAY")
assert ROOT and REPO == os.path.join(ROOT, "home", "FixtureCheckout")
assert os.path.isdir(os.path.join(REPO, ".git"))
assert os.environ.get("RUNNER_OS") == "Linux"

def walk(node, depth=0):
    if depth > 14:
        return
    yield node
    try:
        count = min(node.childCount, 200)
        for i in range(count):
            child = node.getChildAtIndex(i)
            if child:
                yield from walk(child, depth + 1)
    except Exception:
        pass

def active(node):
    try:
        state = node.getState()
        return state.contains(pyatspi.STATE_SHOWING) and state.contains(pyatspi.STATE_ENABLED)
    except Exception:
        return False

def find_picker():
    desktop = pyatspi.Registry.getDesktop(0)
    dialogs = []
    for node in walk(desktop):
        try:
            if node.name == "Open repository" and node.getRole() in (pyatspi.ROLE_DIALOG, pyatspi.ROLE_FRAME, pyatspi.ROLE_WINDOW) and active(node):
                dialogs.append(node)
        except Exception:
            pass
    return dialogs[0] if len(dialogs) == 1 else None

def wait(fn, label, timeout=15):
    deadline = time.monotonic() + timeout
    err = None
    while time.monotonic() < deadline:
        try:
            found = fn()
            if found:
                return found
        except Exception as exc:
            err = str(exc)
        time.sleep(.15)
    raise RuntimeError("Timed out waiting for " + label + (": " + err if err else ""))

def location_entry():
    dialog = find_picker()
    if not dialog:
        return None
    for node in walk(dialog):
        try:
            state = node.getState()
            if node.getRole() in (pyatspi.ROLE_ENTRY, pyatspi.ROLE_TEXT) and active(node) and state.contains(pyatspi.STATE_EDITABLE) and state.contains(pyatspi.STATE_FOCUSED):
                return node
        except Exception:
            pass
    return None

def action_button(dialog):
    candidates = []
    for node in walk(dialog):
        try:
            if node.getRole() == pyatspi.ROLE_PUSH_BUTTON and node.name in ("Open", "Select", "Choose") and active(node):
                candidates.append(node)
        except Exception:
            pass
    return candidates[0] if len(candidates) == 1 else None

def exact_breadcrumb(dialog):
    # The isolated parent is randomly named and the repo folder is created
    # only beneath that parent. GTK may hide the path entry after navigating;
    # both breadcrumb buttons must be actually visible, not just text in the
    # directory contents.
    names = set()
    for node in walk(dialog):
        try:
            if node.getRole() in (pyatspi.ROLE_PUSH_BUTTON, pyatspi.ROLE_TOGGLE_BUTTON) and active(node):
                names.add(node.name)
        except Exception:
            pass
    return os.path.basename(os.path.dirname(REPO)) in names and os.path.basename(REPO) in names

def capture(name):
    # Bounded evidence of the actual isolated native desktop, not WebView-only.
    output = os.path.join(os.environ["GE_E2E_OUTPUT_DIR"], name)
    subprocess.run(["import", "-window", "root", output], check=False, timeout=10)

def key(*keys):
    subprocess.run(["xdotool", "key", "--clearmodifiers", *keys], check=True, timeout=10)

def native_window():
    result = subprocess.run(["xdotool", "search", "--onlyvisible", "--name", "^Open repository$"],
                            capture_output=True, text=True, timeout=5)
    matches = result.stdout.split()
    return matches[0] if result.returncode == 0 and len(matches) == 1 else None

def focus_window(window):
    subprocess.run(["xdotool", "windowactivate", "--sync", window], check=True, timeout=10)
    focused = subprocess.check_output(["xdotool", "getactivewindow"], text=True, timeout=5).strip()
    assert focused == window, "Native picker is not active"

def window_geometry(window):
    # Obtain absolute root coordinates; relative xdotool coordinates can land
    # above/below a GTK row when the window manager adds decorations.
    info = subprocess.check_output(["xwininfo", "-id", window], text=True, timeout=5)
    result = []
    for key_name in ("Absolute upper-left X", "Absolute upper-left Y", "Width", "Height"):
        value = re.search(r"^\s*" + re.escape(key_name) + r":\s*(-?\d+)", info, re.MULTILINE)
        assert value, "Missing native window geometry: " + key_name
        result.append(int(value.group(1)))
    return result

def owned_active_window(window):
    # Only the actual disposable app's exact process, never another app,
    # portal, or title-only window. Qualification failure is not a click.
    assert native_window() == window, "Native dialog changed"
    assert subprocess.check_output(["xdotool", "getactivewindow"], text=True, timeout=5).strip() == window, "Native picker lost focus"
    pid = int(subprocess.check_output(["xdotool", "getwindowpid", window], text=True, timeout=5).strip())
    binary = os.environ.get("GE_NATIVE_BIN", "")
    assert binary == os.path.join(ROOT, "gitdesktop") and os.path.isfile(binary) and not os.path.islink(binary), "Invalid fixture app binary"
    assert pid > 0 and os.stat(f"/proc/{pid}").st_uid == os.getuid() and os.readlink(f"/proc/{pid}/exe") == os.path.realpath(binary), "Native dialog is not owned by the exact fixture app"
    return pid


def text_matches(tsv, label, geometry, region, scale=1):
    assert scale in (1, 2)
    x, y, w, h = geometry
    assert w > 0 and h > 0
    rows = csv.DictReader(io.StringIO(tsv), delimiter="\t")
    matches = []
    for row in rows:
        if row.get("text", "").casefold() != label.casefold() or float(row.get("conf", "-1")) < 50:
            continue
        # OCR coordinates refer to the actual root screenshot. Scale back
        # exactly, then keep the original native semantic-region constraint.
        cx = (2 * int(row["left"]) + int(row["width"])) // (2 * scale)
        cy = (2 * int(row["top"]) + int(row["height"])) // (2 * scale)
        px, py = (cx - x) / w, (cy - y) / h
        if x <= cx < x + w and y <= cy < y + h and region[0] <= px <= region[2] and region[1] <= py <= region[3]:
            matches.append((cx, cy))
    return matches


def scaled_ocr(screenshot):
    # Native 100% PSM11 missed the visibly rendered Home label in the exact
    # #457 failure image. The same captured pixels at 200% recover the
    # exact label (not fuzzy text, no new click coordinates or screenshot).
    with Image.open(screenshot) as im:
        assert im.width > 0 and im.height > 0 and im.width * im.height <= 4_000_000
        enlarged = im.resize((im.width * 2, im.height * 2), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        enlarged.save(buf, format="PNG")
    ocr = subprocess.run(["tesseract", "stdin", "stdout", "--psm", "11", "tsv"],
                         input=buf.getvalue(), capture_output=True, check=True, timeout=12)
    return ocr.stdout.decode("utf8")


def visible_text(window, label, name, region):
    # OCR the same actual root screenshot in the exact current owned native
    # dialog. Never use a stale image, merge matches, or retry ambiguity.
    owner = owned_active_window(window)
    geometry = tuple(window_geometry(window))
    screenshot = os.path.join(os.environ["GE_E2E_OUTPUT_DIR"], name)
    subprocess.run(["import", "-window", "root", screenshot], check=True, timeout=10)
    ocr = subprocess.run(["tesseract", screenshot, "stdout", "--psm", "11", "tsv"],
                         capture_output=True, text=True, check=True, timeout=12)
    matches = text_matches(ocr.stdout, label, geometry, region)
    if not matches:
        matches = text_matches(scaled_ocr(screenshot), label, geometry, region, scale=2)
    assert owned_active_window(window) == owner and tuple(window_geometry(window)) == geometry, "Native dialog geometry or owner changed during recognition"
    return matches[0] if len(matches) == 1 else None

def click_text(window, label, name, region, clicks=1):
    owned_active_window(window)
    # GTK animates the breadcrumb and header after Home navigation. An OCR
    # result during this animation was 19px above the settled checkout row
    # (observed failed native-picker-checkout/failure screenshots); clicking
    # that stale point hit the header. Require several settled observations.
    last = None
    since = 0.0
    def settled_text():
        nonlocal last, since
        current = visible_text(window, label, name, region)
        geometry = tuple(window_geometry(window))
        observed = (current, geometry, owned_active_window(window))
        now = time.monotonic()
        if current is None or observed != last:
            last, since = observed, now
            return None
        return current if now - since >= .45 else None
    target = wait(settled_text, "stable unique visible text " + label)
    assert owned_active_window(window) == last[2] and tuple(window_geometry(window)) == last[1], "Native dialog owner or geometry changed after stable text recognition"
    print("Stable native target", label, target, flush=True)
    subprocess.run(["xdotool", "mousemove", "--sync", str(target[0]), str(target[1]),
                    "click", "--repeat", str(clicks), "--delay", "100", "1"],
                   check=True, timeout=10)

def keyboard_picker(window):
    # Navigate to the real folder first and require the actual new breadcrumb
    # before accepting. The previous screenshot showed the row still white
    # and Open enabled for Home; merely dismissing did not prove selection.
    click_text(window, "Home", "native-picker-home.png", (0, 0, .25, .30))
    click_text(window, os.path.basename(REPO), "native-picker-checkout.png", (.14, .045, .99, .85), clicks=2)
    wait(lambda: visible_text(window, os.path.basename(REPO), "native-picker-breadcrumb.png", (.14, 0, .99, .06)),
         "exact fixture checkout breadcrumb after navigating into folder")
    capture("native-picker-confirm.png")
    click_text(window, "Open", "native-picker-open-button.png", (.6, .8, 1, 1))
    wait(lambda: native_window() is None, "native picker dismissed after entering exact fixture folder")
    print("Native picker navigated to and verified the exact isolated checkout breadcrumb", flush=True)

try:
    window = wait(native_window, "unique visible native GTK X11 dialog")
    focus_window(window)
    try:
        picker = wait(find_picker, "visible native GTK accessibility dialog", timeout=5)
    except RuntimeError:
        print("GTK accessibility dialog unavailable; using verified visible native folder selection", flush=True)
        keyboard_picker(window)
        sys.exit(0)
    capture("native-picker-open.png")
    key("ctrl+l")
    entry = wait(location_entry, "focused editable location control")
    entry.queryEditableText().setTextContents(REPO)
    actual = entry.queryText().getText(0, -1)
    assert os.path.normpath(actual) == REPO, "Location entry does not match fixture"
    capture("native-picker-path.png")
    # Enter submits the explicit verified absolute path. GTK may either return
    # the folder or navigate into it; if it stays open, only accept the folder
    # when the visible location entry still points at the exact intended path.
    key("Return")
    time.sleep(.6)
    dialog = find_picker()
    if dialog:
        entry = location_entry()
        if (entry and os.path.normpath(entry.queryText().getText(0, -1)) == REPO) or exact_breadcrumb(dialog):
            button = wait(lambda: action_button(find_picker()) if find_picker() else None, "single enabled accept button")
            capture("native-picker-confirm.png")
            button.queryAction().doAction(0)
        else:
            capture("native-picker-navigation.png")
            raise RuntimeError("GTK navigated but exact current location was no longer verifiable")
    wait(lambda: find_picker() is None, "picker dismissed after exact path confirmation")
    print("Native picker confirmed exact isolated checkout path", flush=True)
except Exception as exc:
    capture("native-picker-failure.png")
    dialog = find_picker()
    if dialog:
        print("Native picker accessible controls:", flush=True)
        for node in walk(dialog):
            try:
                if active(node):
                    print(node.getRoleName(), repr(node.name), flush=True)
            except Exception:
                pass
    print(str(exc), file=sys.stderr, flush=True)
    sys.exit(1)
