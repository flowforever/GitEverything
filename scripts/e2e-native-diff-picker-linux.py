#!/usr/bin/env python3
"""Select only DiffFixture in the isolated native GTK folder dialog.

The second picker may start in Recent with a lowercase 'home' file row.
Only an exact capitalized Home sidebar control, with its Desktop neighbor,
can initiate Home navigation. Crop and upscale the actual native screenshot
before OCR; require both exact sibling repos and then a verified breadcrumb
before accepting. All pointer actions remain bound to the exact native window.
"""
import csv
import io
import os
import re
import subprocess
import time
from dataclasses import dataclass


@dataclass(frozen=True)
class Crop:
    x: int
    y: int
    width: int
    height: int
    scale: int = 2

    def original_point(self, word):
        return (self.x + (word.x + word.width // 2) // self.scale,
                self.y + (word.y + word.height // 2) // self.scale)


@dataclass(frozen=True)
class Word:
    text: str
    x: int
    y: int
    width: int
    height: int
    confidence: float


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


def capture(out, name):
    file = os.path.join(out, "native-diff-picker-" + name + ".png")
    subprocess.run(["import", "-window", "root", file], check=True, timeout=10)
    return file


def fraction_crop(bounds, region):
    x, y, w, h = bounds
    assert x >= 0 and y >= 0 and w > 0 and h > 0
    left, top, right, bottom = region
    x1, y1, x2, y2 = int(w * left), int(h * top), int(w * right), int(h * bottom)
    assert x2 > x1 and y2 > y1
    return Crop(x + x1, y + y1, x2 - x1, y2 - y1)


def home_sidebar_crop(bounds):
    # GTK Recent's lowercase 'home' row is outside this left-only crop.
    # Screenshot regression: on run 52046479640, broad x<=25% matched the
    # Recent row at x299, y55, instead of the sidebar at x149, y79.
    return fraction_crop(bounds, (0, 0, .14, .30))


def home_rows_crop(bounds):
    # Name column rows below Home location breadcrumb. Explicitly exclude
    # sidebar, breadcrumb and footer. Require both exact known siblings.
    return fraction_crop(bounds, (.14, .075, .65, .45))


def breadcrumb_crop(bounds):
    # Root Home and exact child must be side-by-side in the top location bar,
    # not file list rows, Recent entries, or a search result.
    return fraction_crop(bounds, (.14, 0, .88, .085))


def breadcrumb_label_crops(bounds):
    # GTK path buttons have different background shades and icon/arrow
    # separators. In the seventh real #351 screenshot the broad crop
    # merged the house icon into '@tome' and missed the selected child.
    # These strips isolate only the SAME top location bar; frame and
    # client-origin geometry differ by the native titlebar height.
    return (
        fraction_crop(bounds, (.174, .033, .334, .067)),
        fraction_crop(bounds, (.174, .008, .334, .042)),
    )


def parse_words(tsv):
    words = []
    for row in csv.DictReader(io.StringIO(tsv), delimiter="\t"):
        text = row.get("text", "").strip()
        if not text:
            continue
        try:
            word = Word(text, int(row["left"]), int(row["top"]),
                        int(row["width"]), int(row["height"]), float(row["conf"]))
        except (KeyError, ValueError):
            continue
        if word.confidence >= 50 and word.width > 0 and word.height > 0:
            words.append(word)
    return words


def exact_words(words, labels, crop):
    # Case-sensitive and fully inside the captured crop. Never case-fold
    # Home into the unrelated lowercase Recent list entry.
    return [w for w in words if w.text in labels and w.confidence >= 50
            and w.x >= 0 and w.y >= 0
            and w.x + w.width <= crop.width * crop.scale
            and w.y + w.height <= crop.height * crop.scale]


def exact_word(words, label, crop):
    found = exact_words(words, (label,), crop)
    return found[0] if len(found) == 1 else None


def sidebar_home_point(words, crop):
    home = exact_word(words, "Home", crop)
    desktop = exact_word(words, "Desktop", crop)
    if home is None or desktop is None:
        return None
    # Neighbor identity and common left alignment certify these controls
    # belong to the fixed sidebar; do not use a lone OCR match as a target.
    if abs(home.x - desktop.x) > 8 * crop.scale:
        return None
    if max(home.x, desktop.x) > crop.width * crop.scale * .60:
        return None
    if not 12 * crop.scale <= desktop.y - home.y <= 85 * crop.scale:
        return None
    return crop.original_point(home)


def diff_home_row_point(words, crop):
    target = exact_word(words, "DiffFixture", crop)
    original = exact_word(words, "FixtureCheckout", crop)
    if target is None or original is None:
        return None
    # They are independent sibling rows in the same Name column, not a
    # breadcrumb/Recent row or ambiguous OCR word. Both must be visible.
    if abs(target.x - original.x) > 12 * crop.scale:
        return None
    if not 12 * crop.scale <= abs(original.y - target.y) <= crop.height * crop.scale:
        return None
    return crop.original_point(target)


def breadcrumb_confirmed(words, crop, child_name):
    # Upscaled GTK breadcrumbs sometimes OCR the house icon as a literal '@'
    # attached to the exact lowercase home word (observed in the original
    # successful FixtureCheckout artifact). This is not fuzzy matching:
    # only the exact token 'home' or icon-prefixed '@home' is accepted, in
    # the explicitly cropped location bar on the same row as the exact child.
    homes = exact_words(words, ("home", "@home"), crop)
    child = exact_word(words, child_name, crop)
    if len(homes) != 1 or child is None:
        return False
    home = homes[0]
    return (home.x + home.width < child.x
            and abs(home.y - child.y) <= 8 * crop.scale)


def diff_breadcrumb_confirmed(words, crop):
    return breadcrumb_confirmed(words, crop, "DiffFixture")


def crop_ocr(screenshot, crop, derivative, contrast=False):
    # Avoid OCR across both the dialog and the underlying application. The
    # untouched root screenshot is saved as evidence; this crop is diagnostic
    # only, used to read the exact visible controls at small GTK font sizes.
    subprocess.run(["convert", screenshot,
                    "-crop", f"{crop.width}x{crop.height}+{crop.x}+{crop.y}",
                    "+repage", "-resize", f"{crop.scale * 100}%",
                    *(["-colorspace", "gray", "-contrast-stretch", "1%x1%"] if contrast else []),
                    derivative],
                   check=True, timeout=10)
    result = subprocess.run(["tesseract", derivative, "stdout", "--psm", "11", "tsv"],
                            check=True, capture_output=True, text=True, timeout=15)
    return parse_words(result.stdout)


def full_ocr_in_crop(screenshot, crop):
    # Independent visual pass, never broaden the hit rectangle. Convert
    # absolute root-screenshot OCR coordinates to the SAME logical crop.
    result = subprocess.run(["tesseract", screenshot, "stdout", "--psm", "11", "tsv"],
                            check=True, capture_output=True, text=True, timeout=15)
    words = [Word(w.text, w.x-crop.x, w.y-crop.y, w.width, w.height, w.confidence)
             for w in parse_words(result.stdout)]
    return words, Crop(crop.x, crop.y, crop.width, crop.height, 1)


def read_cropped(window, out, name, crop_fn, probe, bounded_full_retry=False):
    bounds = geometry(window)
    screenshot = capture(out, name)
    if geometry(window) != bounds:
        return None
    crop = crop_fn(bounds)
    derivative = os.path.join(out, "native-diff-picker-" + name + "-ocr-crop.png")
    answer = probe(crop_ocr(screenshot, crop, derivative), crop)
    if not answer and bounded_full_retry:
        words, same_bounds = full_ocr_in_crop(screenshot, crop)
        answer = probe(words, same_bounds)
    return answer if geometry(window) == bounds else None


def read_breadcrumb_screenshot(screenshot, bounds, out):
    # Require the same exact words, confidence and geometry; never accept
    # visual resemblance, fuzzy OCR, an isolated child or file-list text.
    crop = breadcrumb_crop(bounds)
    derivative = os.path.join(out, "native-diff-picker-breadcrumb-ocr-crop.png")
    if diff_breadcrumb_confirmed(crop_ocr(screenshot, crop, derivative), crop):
        return True
    words, same_bounds = full_ocr_in_crop(screenshot, crop)
    if diff_breadcrumb_confirmed(words, same_bounds):
        return True
    for index, strip in enumerate(breadcrumb_label_crops(bounds)):
        derivative = os.path.join(out, f"native-diff-picker-breadcrumb-strip-{index}.png")
        if diff_breadcrumb_confirmed(
                crop_ocr(screenshot, strip, derivative, contrast=True), strip):
            return True
    return False


def read_breadcrumb(window, out):
    bounds = geometry(window)
    screenshot = capture(out, "breadcrumb")
    if geometry(window) != bounds:
        return None
    answer = read_breadcrumb_screenshot(screenshot, bounds, out)
    return answer if geometry(window) == bounds else None


def stable_click(window, label, probe, clicks=1, pre_accept=None):
    command("xdotool", "windowactivate", "--sync", window)
    assert command("xdotool", "getactivewindow") == window
    last = None
    since = 0

    def settled():
        nonlocal last, since
        current = probe(), geometry(window)
        point = current[0]
        now = time.monotonic()
        if point is None or current != last:
            last, since = current, now
            return None
        return point if now - since >= .45 else None

    x, y = wait(settled, "unique settled exact native " + label)
    assert picker_window() == window and command("xdotool", "getactivewindow") == window
    assert geometry(window) == last[1], "Native dialog moved after verified hit"
    if pre_accept is not None:
        assert pre_accept(), "Exact DiffFixture breadcrumb changed before accept"
        assert picker_window() == window and command("xdotool", "getactivewindow") == window
        assert geometry(window) == last[1], "Native dialog moved after verified hit"
    print("Exact visible target", label, x, y, flush=True)
    command("xdotool", "mousemove", "--sync", str(x), str(y), "click",
            "--repeat", str(clicks), "--delay", "100", "1")


def main():
    root = os.environ["GE_NATIVE_DIR"]
    repo = os.environ["GE_NATIVE_DIFF_REPO"]
    out = os.environ["GE_E2E_OUTPUT_DIR"]
    assert os.environ["GITHUB_ACTIONS"] == "true"
    assert os.environ["RUNNER_OS"] == "Linux" and os.environ.get("DISPLAY")
    assert repo == os.path.join(root, "home", "DiffFixture")
    assert os.path.realpath(repo) == repo
    assert os.path.realpath(os.environ["HOME"]) == os.path.join(root, "home")
    assert os.path.isdir(os.path.join(repo, ".git"))
    # The sibling row is part of the navigation proof, not incidental text.
    original = os.path.join(root, "home", "FixtureCheckout")
    assert os.path.realpath(original) == original
    assert os.path.isdir(os.path.join(original, ".git"))
    try:
        window = wait(picker_window, "unique GTK Open repository picker")
        home = lambda: read_cropped(window, out, "home", home_sidebar_crop, sidebar_home_point)
        rows = lambda: read_cropped(window, out, "checkout", home_rows_crop, diff_home_row_point, bounded_full_retry=True)
        breadcrumb = lambda: read_breadcrumb(window, out)
        stable_click(window, "Home sidebar", home)
        stable_click(window, "DiffFixture sibling row", rows, clicks=2)
        wait(breadcrumb, "exact Home / DiffFixture native breadcrumb")
        capture(out, "confirmed-path")
        def accept():
            return read_cropped(
                window, out, "accept", lambda bounds: fraction_crop(bounds, (.60, .80, 1, 1)),
                lambda words, crop: crop.original_point(exact_word(words, "Open", crop))
                if exact_word(words, "Open", crop) else None, bounded_full_retry=True)
        stable_click(window, "Open button", accept, pre_accept=breadcrumb)
        wait(lambda: picker_window() is None, "native picker dismissed")
        print("Selected exact second DiffFixture via actual GTK folder picker", flush=True)
    except Exception:
        capture(out, "failure")
        raise


if __name__ == "__main__":
    main()
