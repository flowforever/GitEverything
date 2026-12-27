import copy
import importlib.util
import pathlib
import unittest

PATH = pathlib.Path(__file__).with_name("e2e-diff-renderer-policy.py")
SPEC = importlib.util.spec_from_file_location("policy", PATH)
P = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(P)


class DiffRendererPolicyTest(unittest.TestCase):
    def report(self, case=P.CASE):
        return {"platform": "linux", "layer": "renderer-e2e",
                "outcome": "subchecks-passed", "errors": [],
                "checks": [{"suite": suite, "id": cid, "check": check,
                            "variant": variant, "result": "passed"}
                           for suite, rows in P.DIFF_RENDERER_POLICY[case].items()
                           for cid, check, variant in rows]}

    def test_complete_and_fail_closed(self):
        report = self.report()
        self.assertEqual(len(report["checks"]), 11)
        P.verify_diff_renderer_case(report, "linux", P.CASE)
        for row in report["checks"]:
            missing = self.report()
            missing["checks"].remove(row)
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing, "linux", P.CASE)
            dup = copy.deepcopy(missing)
            dup["checks"].append(copy.deepcopy(dup["checks"][0]))
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(dup, "linux", P.CASE)
        for field, bad in [("suite","wrong"),("variant","wrong"),("result","skipped")]:
            changed = self.report()
            changed["checks"][0][field] = bad
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(changed, "linux", P.CASE)
        for field, bad in [("layer","native"),("outcome","failed"),("errors",["error"]),("platform","windows")]:
            changed = self.report()
            changed[field] = bad
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(changed, "linux", P.CASE)


    def test_semantic_renderer_complete_and_fail_closed(self):
        report=self.report(P.SEMANTIC)
        self.assertEqual(len(report["checks"]),6)
        P.verify_diff_renderer_case(report,"linux",P.SEMANTIC)
        for row in report["checks"]:
            missing=self.report(P.SEMANTIC)
            missing["checks"].remove(row)
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing,"linux",P.SEMANTIC)
            missing["checks"].append(copy.deepcopy(missing["checks"][0]))
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing,"linux",P.SEMANTIC)
        for key,value in [("suite","preferences"),("variant","split/dark"),("result","skipped")]:
            bad=self.report(P.SEMANTIC)
            bad["checks"][0][key]=value
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(bad,"linux",P.SEMANTIC)


    def test_reference_renderer_complete_and_fail_closed(self):
        report=self.report(P.REFERENCE)
        self.assertEqual(len(report["checks"]),3)
        P.verify_diff_renderer_case(report,"linux",P.REFERENCE)
        for row in report["checks"]:
            missing=self.report(P.REFERENCE)
            missing["checks"].remove(row)
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing,"linux",P.REFERENCE)
            missing["checks"].append(copy.deepcopy(missing["checks"][0]))
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing,"linux",P.REFERENCE)
        for key,value in [("suite","preferences"),("variant","split/dark"),("result","skipped")]:
            bad=self.report(P.REFERENCE)
            bad["checks"][0][key]=value
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(bad,"linux",P.REFERENCE)


    def test_toolbar_renderer_complete_and_fail_closed(self):
        report=self.report(P.TOOLBAR)
        self.assertEqual(len(report["checks"]),3)
        P.verify_diff_renderer_case(report,"linux",P.TOOLBAR)
        for row in report["checks"]:
            missing=self.report(P.TOOLBAR)
            missing["checks"].remove(row)
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing,"linux",P.TOOLBAR)
            missing["checks"].append(copy.deepcopy(missing["checks"][0]))
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(missing,"linux",P.TOOLBAR)
        for key,value in [("suite","preferences"),("variant","split/dark"),("result","skipped")]:
            bad=self.report(P.TOOLBAR)
            bad["checks"][0][key]=value
            with self.assertRaises(AssertionError):
                P.verify_diff_renderer_case(bad,"linux",P.TOOLBAR)


if __name__ == "__main__":
    unittest.main()
