"""Offline immutable source tests, no app build, no external action."""
import hashlib, json, os, pathlib, runpy, subprocess, tempfile, unittest
from unittest.mock import patch

ROOT=pathlib.Path(__file__).resolve().parent.parent
guard=runpy.run_path(str(ROOT/"scripts/e2e-contract-closure-run.py"))
MANIFEST=guard["MANIFEST"]
CURRENT_TREE=guard["CURRENT_TREE"]


def git(*args,env=None,data=None):
    return subprocess.check_output(["git","-C",str(ROOT),*args],env=env,input=data,timeout=30).decode().strip()


def candidate_with_changes(candidate,changes):
    """Temporary synthetic index; leave working tree and real index unchanged."""
    with tempfile.TemporaryDirectory() as td:
        env=dict(os.environ,GIT_INDEX_FILE=str(pathlib.Path(td)/"index"))
        git("read-tree",candidate,env=env)
        for name,mode,raw in changes:
            blob=git("hash-object","-w","--stdin",data=raw)
            git("update-index","--add","--cacheinfo",mode,blob,name,env=env)
        return git("write-tree",env=env)


class ScopeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.candidate=git("write-tree")
        cls.raw=(ROOT/MANIFEST).read_bytes()

    def test_exact_reviewed_tree_and_manifest(self):
        guard["check_plan"]()
        self.assertEqual(guard["reconstruct_tests"](ROOT,self.candidate),guard["EXPECTED_TEST_TREE"])
        guard["verify_immutable_source"](ROOT,self.candidate)

    def test_changed_test_and_recomputed_mutable_manifest_refused(self):
        path="src/test/contract-agent-shared-activity.test.tsx"
        mutated=(ROOT/path).read_bytes()+b"\n// synthetic changed test\n"
        altered=json.loads(self.raw)
        altered["patchedFiles"][path]=hashlib.sha256(mutated).hexdigest()
        changed_manifest=(json.dumps(altered,indent=2,sort_keys=True)+"\n").encode()
        bad=candidate_with_changes(self.candidate,[(path,"100644",mutated),(MANIFEST,"100644",changed_manifest)])
        self.assertNotEqual(guard["reconstruct_tests"](ROOT,bad),guard["EXPECTED_TEST_TREE"])
        with self.assertRaisesRegex(ValueError,"manifest bytes changed"):
            guard["verify_immutable_source"](ROOT,bad)

    def test_changed_test_with_unmodified_manifest_refused(self):
        path="src/test/contract-agent-shared-activity.test.tsx"
        bad=candidate_with_changes(self.candidate,[(path,"100644",(ROOT/path).read_bytes()+b"\n")])
        with self.assertRaisesRegex(ValueError,"tree differs"):
            guard["verify_immutable_source"](ROOT,bad)

    def test_executable_test_mode_refused(self):
        path="src/test/contract-agent-shared-activity.test.tsx"
        bad=candidate_with_changes(self.candidate,[(path,"100755",(ROOT/path).read_bytes())])
        with self.assertRaisesRegex(ValueError,"non-regular"):
            guard["verify_immutable_source"](ROOT,bad)

    def test_changed_method_with_exact_manifest_refused(self):
        path="scripts/e2e-performance-metrics.mjs"
        bad=candidate_with_changes(self.candidate,[(path,"100644",(ROOT/path).read_bytes()+b"\n")])
        with self.assertRaisesRegex(ValueError,"wrong exact reviewed file bytes"):
            guard["verify_immutable_source"](ROOT,bad)


if __name__=="__main__":
    unittest.main(verbosity=2)
