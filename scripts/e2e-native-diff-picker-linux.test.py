"""Native picker visual identification guards (not a hosted native pass).

Optional artifact regression: supply GE_NATIVE_DIFF_PICKER_SCREENSHOT_DIR
containing the genuine sixth #351 root screenshots. No test here performs a
native pointer action or fabricates a screenshot.
"""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest

PATH = Path(__file__).with_name("e2e-native-diff-picker-linux.py")
spec = importlib.util.spec_from_file_location("picker", PATH)
p = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = p
spec.loader.exec_module(p)

# Root screenshot geometry from sixth attempt; also test client-origin geometry
# (the X11 decoration offset is not guaranteed to be identical on every host).
BOUNDS = [(91, 0, 1098, 846), (92, 21, 1096, 824)]


def word(text, x, y, width=50, height=18, confidence=96):
    return p.Word(text, x, y, width, height, confidence)


class NativeDiffPickerTest(unittest.TestCase):
    def test_initial_full_ocr_lowercase_recent_home_cannot_trigger_sidebar(self):
        # From genuine #351 screenshot OCR: only lowercase 'home' in Recent
        # matched the old x<=25% selector; 'Home' was merged with its icon.
        crop = p.home_sidebar_crop(BOUNDS[0])
        words = [word("home", (282-crop.x)*2, 100),
                 word("AMO", 32, 146, confidence=34),
                 word("Desktop", 80, 222)]
        self.assertIsNone(p.sidebar_home_point(words, crop))
        # Even an uppercase word in the main content beyond the left crop is
        # not a valid sidebar target.
        self.assertIsNone(p.sidebar_home_point(
            [word("Home", (282-crop.x)*2, 100), word("Desktop", 80, 222)], crop))

    def test_exact_sidebar_neighbor_required_and_duplicate_refused(self):
        crop = p.home_sidebar_crop(BOUNDS[0])
        good = [word("Home", 80, 150, 75), word("Desktop", 80, 222, 106)]
        self.assertEqual(p.sidebar_home_point(good, crop), (149, 79))
        for bad in ([good[0]], [good[1]], [*good,good[0]],
                    [word("home",80,150,75),good[1]],
                    [good[0],word("Desktop",120,222,106)],
                    [good[0],word("Desktop",80,100,106)],
                    [word("Home",220,150,75),word("Desktop",220,222,70)]):
            self.assertIsNone(p.sidebar_home_point(bad,crop))

    def test_home_navigation_requires_both_distinct_exact_sibling_rows(self):
        crop = p.home_rows_crop(BOUNDS[0])
        target = word("DiffFixture", 72, 60, 130)
        sibling = word("FixtureCheckout",72,108,208)
        self.assertEqual(p.diff_home_row_point([target,sibling],crop),crop.original_point(target))
        for bad in ([target],[sibling],[word("home",72,60)],
                    [target, target, sibling],
                    [word("difffixture",72,60),sibling],
                    [target,word("FixtureCheckout",200,108,208)],
                    [target,word("FixtureCheckout",72,62,208)]):
            self.assertIsNone(p.diff_home_row_point(bad,crop))

    def test_breadcrumb_needs_exact_home_and_diff_child_on_same_top_row(self):
        crop = p.breadcrumb_crop(BOUNDS[0])
        child = word("DiffFixture",250,30,135)
        for parent in ("home","@home"):
            self.assertTrue(p.diff_breadcrumb_confirmed([word(parent,80,30,80),child],crop))
        for bad in ([child],
                    [word("home",80,30),word("FixtureCheckout",250,30,180)],
                    [word("@tome",80,30),child],
                    [word("home",80,30),word("Home",120,30)],
                    [word("home",80,30),word("@home",90,30),child],
                    [word("home",300,30),child],
                    [word("home",80,30),word("DiffFixture",250,90,135)],
                    [word("home",80,30),child,child]):
            self.assertFalse(p.diff_breadcrumb_confirmed(bad,crop))

    def test_ocr_filters_confidence_and_invalid_coordinates(self):
        tsv="left\ttop\twidth\theight\tconf\ttext\n80\t150\t75\t18\t96\tHome\n90\t151\t75\t18\t33\tHome\nno\t150\t75\t18\t96\tHome\n"
        self.assertEqual(p.parse_words(tsv),[word("Home",80,150,75)])
        crop=p.home_sidebar_crop(BOUNDS[0])
        self.assertIsNone(p.exact_word([word("Home",-1,20)],"Home",crop))
        self.assertIsNone(p.exact_word([word("Home",crop.width*crop.scale-1,20)],"Home",crop))

    def test_breadcrumb_label_strips_do_not_include_name_rows_or_sidebar(self):
        for bounds in BOUNDS:
            broad = p.breadcrumb_crop(bounds)
            for strip in p.breadcrumb_label_crops(bounds):
                self.assertGreaterEqual(strip.x, broad.x)
                self.assertGreaterEqual(strip.y, broad.y)
                self.assertLessEqual(strip.x + strip.width, broad.x + broad.width)
                self.assertLessEqual(strip.y + strip.height, broad.y + broad.height)
                self.assertLess(strip.height, broad.height)
                self.assertFalse(p.diff_breadcrumb_confirmed([
                    word("home", 20, 10), word("DiffFixture", 100, strip.height * 2 + 1)
                ], strip))

    @unittest.skipUnless(os.environ.get("GE_NATIVE_DIFF_PICKER_SEVENTH_SCREENSHOT_DIR"),
                         "optional exact seventh artifact screenshot regression")
    def test_actual_seventh_breadcrumb_correct_and_wrong_directory_refused(self):
        raw=Path(os.environ["GE_NATIVE_DIFF_PICKER_SEVENTH_SCREENSHOT_DIR"])
        with tempfile.TemporaryDirectory() as temp:
            derivative=str(Path(temp)/"ocr.png")
            for bounds in BOUNDS:
                accepted=str(raw/"native-diff-picker-breadcrumb.png")
                # Prove the previous actual broad OCR paths stayed red.
                crop=p.breadcrumb_crop(bounds)
                # The client-origin geometry reproduces the failed hosted
                # broad crop; frame geometry happens to be recognized.
                prior=p.diff_breadcrumb_confirmed(
                    p.crop_ocr(accepted,crop,derivative),crop)
                if bounds == BOUNDS[1]:
                    self.assertFalse(prior)
                words,bounded=p.full_ocr_in_crop(accepted,crop)
                self.assertFalse(p.diff_breadcrumb_confirmed(words,bounded))
                # Exact genuine screenshot: home / DiffFixture, both words
                # faithfully recognized in a bounded contrast-enhanced strip.
                exact = [p.diff_breadcrumb_confirmed(
                    p.crop_ocr(accepted, strip, derivative, contrast=True), strip)
                    for strip in p.breadcrumb_label_crops(bounds)]
                self.assertEqual(exact,[True,False] if bounds==BOUNDS[0] else [False,True])
                self.assertTrue(p.read_breadcrumb_screenshot(accepted,bounds,temp))
                self.assertTrue(p.read_breadcrumb_screenshot(
                    str(raw/"native-diff-picker-failure.png"),bounds,temp))
                # Same exact actual dialog before directory selection or in
                # the other checkout cannot be accepted by the new path.
                for name in ("native-diff-picker-home.png",
                             "native-diff-picker-checkout.png",
                             "native-picker-breadcrumb.png"):
                    self.assertFalse(p.read_breadcrumb_screenshot(str(raw/name),bounds,temp),
                                     f"wrong actual directory {name}, {bounds}")

    @unittest.skipUnless(os.environ.get("GE_NATIVE_DIFF_PICKER_SCREENSHOT_DIR"),
                         "optional exact artifact screenshot regression")
    def test_actual_failed_and_successful_sibling_screenshots(self):
        raw=Path(os.environ["GE_NATIVE_DIFF_PICKER_SCREENSHOT_DIR"])
        with tempfile.TemporaryDirectory() as temp:
            derivative=str(Path(temp)/"ocr.png")
            for bounds in BOUNDS:
                # Reproduce the actual red control: the former whole-screen
                # OCR with broad case-insensitive region matched the Recent
                # row at (299,55), not the sidebar. No synthetic screenshot.
                old_crop=p.fraction_crop(bounds,(0,0,.25,.30))
                old_words, bounded=p.full_ocr_in_crop(str(raw/"native-diff-picker-home.png"),old_crop)
                old_matches=p.exact_words(old_words,("Home","home"),bounded)
                self.assertEqual([w.text for w in old_matches],["home"])
                self.assertEqual(bounded.original_point(old_matches[0]),(299,55))
                crop=p.home_sidebar_crop(bounds)
                for name in ("native-diff-picker-home.png",
                             "native-diff-picker-checkout.png",
                             "native-diff-picker-failure.png"):
                    screenshot=str(raw/name)
                    self.assertTrue(Path(screenshot).is_file())
                    words=p.crop_ocr(screenshot,crop,derivative)
                    self.assertEqual(p.sidebar_home_point(words,crop),(149,79),
                        f"actual failed artifact {name}, {bounds}")
                # Real successful regular picker reached the original sibling;
                # it must still NOT provide proof of the second DiffFixture.
                crop=p.home_rows_crop(bounds)
                words=p.crop_ocr(str(raw/"native-picker-checkout.png"),crop,derivative)
                self.assertIsNotNone(p.exact_word(words,"FixtureCheckout",crop))
                self.assertIsNone(p.diff_home_row_point(words,crop))
                crop=p.breadcrumb_crop(bounds)
                accepted=str(raw/"native-picker-breadcrumb.png")
                words, bounded=p.full_ocr_in_crop(accepted,crop)
                self.assertTrue(p.breadcrumb_confirmed(words,bounded,"FixtureCheckout"))
                self.assertFalse(p.diff_breadcrumb_confirmed(words,bounded))
                # Actual visible regular picker Open button stays recognizable.
                crop=p.fraction_crop(bounds,(.60,.80,1,1))
                words=p.crop_ocr(str(raw/"native-picker-open-button.png"),crop,derivative)
                self.assertIsNotNone(p.exact_word(words,"Open",crop))


if __name__ == "__main__":
    unittest.main()
