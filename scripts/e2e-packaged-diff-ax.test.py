"""Synthetic guard tests, never actual GUI/evidence."""
import importlib.util
from pathlib import Path
import os
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
p=Path(__file__).with_name("e2e-packaged-diff-ax.py")
spec=importlib.util.spec_from_file_location("signed_diff_ax",p)
m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)
def node(name="Full file",role="push button",rect=(10,12,30,20),**states):
    return m.Node(name,role,123,"/synthetic/fixture.exe",rect,dict(VISIBLE=True,SHOWING=True,DEFUNCT=False,ENABLED=True,SENSITIVE=True,**states),(),"",{},None,None,None,None)
class Guards(unittest.TestCase):
    def test_screen_extent_strict_client(self):
        self.assertEqual(m.pixel_rect((110,60,30,25),(100,50,400,300)),(10,10,30,25))
        for r in ((99,60,30,25),(110,49,20,20),(490,70,11,25),(110,340,20,11),(110,60,0,20),(110,60,True,20)):
            with self.assertRaises(m.Unavailable):m.pixel_rect(r,(100,50,400,300))
    def test_exact_name_role_and_unique_only(self):
        good=node(PRESSED=True)
        self.assertIs(m.unique([good,node("Not Full file",PRESSED=True),node(role="label",PRESSED=True)],"Full file",{"push button"},positive=("PRESSED",)),good)
        for candidates in ([],[good,good],[node("full file",PRESSED=True)],[node(PRESSED=False)],[node()]):
            with self.assertRaises(m.Unavailable):m.unique(candidates,"Full file",{"push button"},positive=("PRESSED",))
        with self.assertRaises(m.Unavailable):m.unique([good],"Full file",{"push button"},region=(11,0,100,100))
    def test_missing_negative_state_not_a_proof(self):
        self.assertFalse(m.exact_state({"VISIBLE":True,"SHOWING":True},("VISIBLE","SHOWING"),("EDITABLE",)))
        self.assertFalse(m.exact_state({"VISIBLE":True},("VISIBLE","SHOWING")))
        self.assertTrue(m.exact_state({"VISIBLE":True,"EDITABLE":False},("VISIBLE",),("EDITABLE",)))
    def test_unicode_scalar_range_exact(self):
        text="café Ω 中文"
        self.assertEqual(m.safe_text_range(text,0,4),"café")
        self.assertEqual(m.safe_text_range(text,5,6),"Ω")
        self.assertEqual(m.safe_text_range(text,7,9),"中文")
        for a,b in ((-1,4),(3,2),(0,10),(True,1)):
            with self.assertRaises(m.Unavailable):m.safe_text_range(text,a,b)
    def test_clipboard_exact_bytes_not_trim_or_sentinel(self):
        fake=types.SimpleNamespace(verify=lambda:None)
        with patch.object(m,"isolated",return_value=Path("/tmp/ge-packaged-ui.Fixtur")):
            c=m.IsolatedClipboard(fake)
        expected="café Ω 中文\r\n".encode()
        with patch.object(c,"read",return_value=expected):
            self.assertEqual(c.assert_copied(expected)["exactHex"],expected.hex())
        for bad in (expected.rstrip(),expected.replace(b"\r\n",b"\n"),c.sentinel,b"other"):
            with patch.object(c,"read",return_value=bad):
                with self.assertRaises(m.Unavailable):c.assert_copied(expected,timeout=0)
        with self.assertRaises(m.Unavailable):c.assert_copied(c.sentinel,timeout=0)
    def test_clipboard_seed_before_real_input_requires_readback(self):
        fake=types.SimpleNamespace(verify=lambda:None)
        with patch.object(m,"isolated",return_value=Path("/tmp/ge-packaged-ui.Fixtur")):
            c=m.IsolatedClipboard(fake)
            with patch.object(m,"command",return_value=b"") as cmd,patch.object(c,"read",return_value=c.sentinel):
                c.seed();args,kw=cmd.call_args
                self.assertEqual(args[:4],("xclip","-selection","clipboard","-in"))
                self.assertEqual(kw["input"],c.sentinel)
            with patch.object(m,"command",return_value=b""),patch.object(c,"read",return_value=b"wrong"):
                with self.assertRaises(m.Unavailable):c.seed()
    def test_other_process_not_allowed_and_unknown_geometry(self):
        fake=types.SimpleNamespace(verify=lambda:None,pid=os.getpid(),exe=Path("/proc/self/exe").resolve())
        self.assertEqual(m.guarded_pid(os.getpid(),fake),str(fake.exe))
        with self.assertRaises(m.Unavailable):m.guarded_pid(0,fake)
        with patch.object(m.os,"getpgid",side_effect=[999,111]):
            with self.assertRaises((m.Unavailable,FileNotFoundError,PermissionError)):m.guarded_pid(1,fake)
        fake.window_id=1;fake.geometry=lambda:(1440,900)
        with patch.object(m,"command",return_value=b"Absolute upper-left X: 10\nAbsolute upper-left Y: 20\nWidth: 1440\nHeight: 900\n"):
            self.assertEqual(m.read_window(fake),(10,20,1440,900))
        with patch.object(m,"command",return_value=b"Absolute upper-left X: 10\nAbsolute upper-left Y: 20\nWidth: 1440\nHeight: 768\n"):
            with self.assertRaises(m.Unavailable):m.read_window(fake)
    def test_adapter_contains_no_ax_action_or_text_mutation(self):
        import ast
        parsed=ast.parse(p.read_text())
        calls={n.func.attr for n in ast.walk(parsed) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute)}
        forbidden={"do_action","grab_focus","set_caret_offset","set_selection","add_selection","remove_selection","set_text_contents","insert_text","delete_text","scroll_to","scroll_substring_to","set_value"}
        self.assertFalse(calls&forbidden)
        # GI Accessible and Text have colliding get_text names. Require
        # explicit Text interface dispatch at every read, never a call on
        # the Accessible wrapper with range args.
        get_text_calls=[n for n in ast.walk(parsed) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr=="get_text"]
        self.assertEqual(len(get_text_calls),3)
        self.assertTrue(all(isinstance(n.func.value,ast.Attribute) and n.func.value.attr=="Text" for n in get_text_calls))
        case=(p.parent/"e2e-packaged-diff-ax-case.py").read_text()
        self.assertNotIn("GE_RENDERER_CHECK",case)
        self.assertIn("f.invariant(repo,manifest)",case)


class ModalTransitionRetryTests(unittest.TestCase):
    def test_exact_stale_gerror_retries_entire_scan_only(self):
        from types import SimpleNamespace
        from unittest.mock import Mock,patch
        class FakeGError(Exception): pass
        observer=m.AccessibilityObserver.__new__(m.AccessibilityObserver)
        observer.glib=SimpleNamespace(GError=FakeGError)
        observer.driver=Mock()
        observer._scan_once=Mock(side_effect=[FakeGError("atspi_error: The application no longer exists (0)"),["fresh"]])
        with patch.object(m.time,"sleep"):
            self.assertEqual(observer.scan(),["fresh"])
        self.assertEqual(observer._scan_once.call_count,2)
        observer.driver.verify.assert_called_once()
        observer._scan_once=Mock(side_effect=FakeGError("different failure"))
        with self.assertRaises(FakeGError):observer.scan()
        observer._scan_once.assert_called_once()
        observer._scan_once=Mock(side_effect=FakeGError("atspi_error: The application no longer exists (0)"))
        with patch.object(m.time,"sleep"):
            with self.assertRaises(FakeGError):observer.scan()
        self.assertEqual(observer._scan_once.call_count,3)

if __name__=="__main__":unittest.main()
