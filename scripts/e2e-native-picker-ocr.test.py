"""Pure geometry/matching tests, not native picker proof."""
import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location("ocr",pathlib.Path(__file__).with_name("e2e-native-picker-ocr.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def row(text="Home",confidence="96.1",left=76,top=106,width=75,height=18):
    return dict(text=text,conf=confidence,left=left,top=top,width=width,height=height)

class Test(unittest.TestCase):
    def test_exact_crop_projection_and_unique_match(self):
        box=m.region_box((93,22,1095,820),(0,0,.13,.30),(1280,1024))
        self.assertEqual(box,(93,22,142,246))
        self.assertEqual(m.exact_scaled_center([row(),row("Recent")],"Home",box),(149,79))
        self.assertIsNone(m.exact_scaled_center([row("AMO","33.8")],"Home",box))
        self.assertIsNone(m.exact_scaled_center([row(),row("home")],"Home",box))
        self.assertIsNone(m.exact_scaled_center([row(confidence="49")],"Home",box))
    def test_fails_on_invalid_region_or_outside_screen_word(self):
        for g in [(-1,0,1095,820),(93,22,2000,820),(93,22,0,820)]:
            with self.assertRaises(AssertionError):m.region_box(g,(0,0,.13,.30),(1280,1024))
        with self.assertRaises(AssertionError):m.region_box((93,22,1095,820),(0,0,1.1,.30),(1280,1024))
        with self.assertRaises(AssertionError):m.exact_scaled_center([row(left=300)],"Home",(93,22,142,246))

if __name__=="__main__":unittest.main()
