import copy
import importlib.util
import pathlib
import unittest

PATH = pathlib.Path(__file__).with_name("e2e-diff-renderer-policy.py")
SPEC = importlib.util.spec_from_file_location("policy", PATH)
P = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(P)


class DiffRendererPolicyTest(unittest.TestCase):
    def report(self):
        return {"platform": "linux", "layer": "renderer-e2e",
                "outcome": "subchecks-passed", "errors": [],
                "checks": [{"suite": suite, "id": cid, "check": check,
                            "variant": variant, "result": "passed"}
                           for suite, rows in P.DIFF_RENDERER_POLICY[P.CASE].items()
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


if __name__ == "__main__":
    unittest.main()
