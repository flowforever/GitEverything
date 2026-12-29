"""Local real Git same-branch fixture and independent oracle; no GUI proof."""
import copy,importlib.util,os,pathlib,tempfile,unittest
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("w",HERE/"e2e-signed-macos-worktree-fixture.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_same_branch_distinct_exact_common_and_links(self):
        with tempfile.TemporaryDirectory(prefix="ge-signed-mac-delivery.") as tmp:
            root=pathlib.Path(tmp);env={"PATH":os.environ["PATH"],"HOME":tmp,"RUNNER_TEMP":str(root.parent),"GIT_CONFIG_GLOBAL":os.devnull,"GIT_CONFIG_NOSYSTEM":"1","GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0"}
            a=m.setup(root,env);self.assertEqual(m.snapshot(root,env),a)
            for mutate in (lambda x:x[m.NAMES[2]].update(common=x[m.NAMES[1]]["common"]),lambda x:x[m.NAMES[2]].update(tree=x[m.NAMES[3]]["tree"]),lambda x:x[m.NAMES[2]].update(root=x[m.NAMES[3]]["root"]),lambda x:x[m.NAMES[2]].update(status=" M fixture.txt")):
                bad=copy.deepcopy(a);mutate(bad)
                with self.assertRaises(ValueError):m.validate_git(bad,str(root))
            with self.assertRaises(ValueError):m.verify_receipts(root)
    def test_inert_source_exact_native_scope_and_no_ocr(self):
        body=(HERE/"e2e-packaged-macos-worktree.py").read_text();swift=(HERE.parent/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        self.assertIn("refs/heads/test/e2e-signed-macos-core-matrix",body);self.assertIn("refs/heads/test/e2e-signed-macos-core-matrix",swift)
        self.assertIn("other same-branch linked tab not conclusively unselected",swift)
        self.assertIn("verify.verify_receipts(out)",body)
        self.assertIn("e2e-packaged-macos-worktree.py",(HERE.parent/".github/workflows/e2e-regression.yml").read_text())
if __name__=="__main__":unittest.main()
