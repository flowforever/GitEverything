"""Pure unit guards for the portable delivery candidate, not an app pass."""
import copy,importlib.util,pathlib,tempfile,unittest
p=pathlib.Path(__file__).with_name("e2e-packaged-linux-portable-delivery.py")
s=importlib.util.spec_from_file_location("portable",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Guards(unittest.TestCase):
    def test_exact_normal_exit_only(self):
        before={"pid":51,"pgid":51,"nativeClose":"Alt+F4","forcedTermination":False}
        self.assertTrue(m.termination_ok(before,0,True,True,True))
        for status in (1,-15,137,143,True,False,"0"):
            self.assertFalse(m.termination_ok(before,status,True,True,True))
        for a,b,c in ((False,True,True),(True,False,True),(True,True,False)):
            self.assertFalse(m.termination_ok(before,0,a,b,c))
        for change in ({"pid":1,"pgid":1},{"pgid":52},{"nativeClose":"SIGTERM"},{"forcedTermination":True},{"forcedTermination":None}):
            self.assertFalse(m.termination_ok(dict(before,**change),0,True,True,True))
    def test_registration_read_only_exact_private_paths(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);before=m.registration(root);self.assertTrue(m.zero_registration(before))
            p=root/"data/applications";p.mkdir(parents=True)
            self.assertEqual(m.registration(root),before)
            (p/"gitdesktop.desktop").write_text("synthetic")
            self.assertFalse(m.zero_registration(m.registration(root)))
            (p/"gitdesktop.desktop").unlink();(p/"linked").symlink_to(root/"outside")
            with self.assertRaises(RuntimeError):m.registration(root)
    def test_portable_removal_boundaries(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);release=root/"release";release.mkdir();private=release/"app.AppImage";private.write_text("synthetic");extracted=release/"squashfs-root";extracted.mkdir()
            unrelated=root/"keep";unrelated.write_text("must retain")
            (extracted/"inside").write_text("embedded")
            with self.assertRaises(RuntimeError):m.remove_portable(root,unrelated,extracted)
            extra=release/"extra";extra.write_text("unexpected")
            with self.assertRaises(RuntimeError):m.remove_portable(root,private,extracted)
            self.assertTrue(extra.exists());extra.unlink()
            m.remove_portable(root,private,extracted);self.assertFalse(release.exists());self.assertEqual(unrelated.read_text(),"must retain")
    def test_wrong_scope_rejected(self):
        for env in ({},{"GE_UI_CASE":"portable-delivery"},{"GE_PACKAGED_CONTAINER":"offline-fixture","GE_UI_CASE":"other"}):
            with self.assertRaises(RuntimeError):m.paths(env)
    def test_portable_workflow_only_lane(self):
        root=p.parent.parent;workflow=(root/".github/workflows/e2e-regression.yml").read_text()
        matrix=workflow.split("signed-package-consumer-linux:",1)[1].split("runs-on: ${{ matrix.runner }}",1)[0]
        self.assertEqual(matrix.count("- {platform: linux,"),1)
        self.assertIn("scenario: portable-delivery, caseFile: e2e-packaged-linux-portable-delivery.py, axScenario: portable-delivery",matrix)
        self.assertIn("--network none",workflow)
        self.assertIn("download-prior",workflow);self.assertNotIn("signed-package-producer:",workflow)
        self.assertIn("e2e-packaged-ax-core.py:/core-ax.py:ro",workflow)
        shell=(root/"scripts/e2e-packaged-linux-ui.sh").read_text()
        self.assertIn('wait "$app" || code=$?',shell);self.assertIn('test "$code" = 0',shell)
        self.assertIn('app=""\n  python3 /case.py --finish',shell)
if __name__=="__main__":unittest.main()
