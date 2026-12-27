"""Verify independent Python raw policies and exact parity with the JS gate."""
import copy
import importlib.util
import json
import pathlib
import subprocess
import unittest

spec = importlib.util.spec_from_file_location(
    "ai_integration_layer_policy",
    pathlib.Path(__file__).with_name("e2e-ai-integration-layer-policy.py"),
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
AI_INTEGRATION_CONTRACT_POLICIES = module.AI_INTEGRATION_CONTRACT_POLICIES
AI_INTEGRATION_RENDERER_POLICIES = module.AI_INTEGRATION_RENDERER_POLICIES
ai_integration_renderer_policy = module.ai_integration_renderer_policy
verify_ai_integration_raw_renderer_log = module.verify_ai_integration_raw_renderer_log


def envelope(case):
    return {"caseId": case, "level": "renderer-e2e", "platform": "linux"}


def marker(row):
    case, check, variant = row
    return {"id": case, "check": check, "variant": variant}


def log(rows):
    return "\n".join(["Unrelated output"] + [
        "GE_RENDERER_CHECK " + json.dumps(row) for row in rows
    ])


class AiIntegrationPolicy(unittest.TestCase):
    def test_static_python_and_js_policy_exact_parity(self):
        # JS is used only for test comparison, never as Python policy input.
        scripts = pathlib.Path(__file__).resolve().parent
        result = subprocess.check_output(["node", "--input-type=module", "-e", """
            import {
              AI_INTEGRATION_RENDERER_POLICIES as renderer,
              AI_INTEGRATION_CONTRACT_POLICIES as contract,
            } from './e2e-ai-integration-layer-policy.mjs';
            console.log(JSON.stringify({renderer,contract}));
        """], cwd=scripts, text=True)
        js = json.loads(result)
        expected_ids = {
            "GE-AI-001", "GE-AI-002", "GE-AI-004", "GE-AI-006",
            "GE-INT-001", "GE-INT-002",
        }
        self.assertEqual(set(js["renderer"]), expected_ids)
        self.assertEqual(set(AI_INTEGRATION_RENDERER_POLICIES), expected_ids)
        self.assertEqual(set(AI_INTEGRATION_CONTRACT_POLICIES), {"GE-AI-001", "GE-AI-006", "GE-INT-001", "GE-AI-002", "GE-AI-004", "GE-INT-002", "GE-INT-003"})
        self.assertEqual(set(js["contract"]), {"GE-AI-001", "GE-AI-006", "GE-INT-001", "GE-AI-002", "GE-AI-004", "GE-INT-002", "GE-INT-003"})
        for case, rows in js["contract"].items():
            self.assertEqual(frozenset(tuple(row) for row in rows), AI_INTEGRATION_CONTRACT_POLICIES[case])
        for case, rows in js["renderer"].items():
            flattened = [(suite, *row) for suite, suite_rows in
                         AI_INTEGRATION_RENDERER_POLICIES[case].items()
                         for row in suite_rows]
            self.assertCountEqual(flattened, [
                (r["suite"], r["id"], r["check"], r["variant"]) for r in rows
            ])
        self.assertEqual(sum(len(rows) for suites in AI_INTEGRATION_RENDERER_POLICIES.values()
                             for rows in suites.values()), 31)

    def test_contract_scope_and_exact_names(self):
        policy = module.ai_integration_contract_policy
        env = {"caseId":"GE-AI-001","level":"contract","platform":"linux"}
        self.assertEqual(policy(env), AI_INTEGRATION_CONTRACT_POLICIES["GE-AI-001"])
        self.assertEqual(len(policy(env)),4)
        for bad in (dict(env, platform="windows"),dict(env, level="native"),dict(env,caseId="GE-AG-005"),dict(env,caseId="GE-AI-003")):
            self.assertIsNone(policy(bad))

    def test_exact_raw_log_markers_are_mandatory_for_every_policy(self):
        for case, suites in AI_INTEGRATION_RENDERER_POLICIES.items():
            env = envelope(case)
            self.assertEqual(ai_integration_renderer_policy(env), suites)
            for suite_name, expected in suites.items():
                actual = [marker(row) for row in sorted(expected)]
                self.assertTrue(verify_ai_integration_raw_renderer_log(env, suite_name, log(actual)))
                for index in range(len(actual)):
                    for change in ("missing", "duplicate", "id", "check", "variant", "extra_field"):
                        with self.subTest(case=case, index=index, change=change):
                            bad = copy.deepcopy(actual)
                            if change == "missing":
                                bad.pop(index)
                            elif change == "duplicate":
                                bad.append(bad[index])
                            elif change == "extra_field":
                                bad[index]["unexpected"] = True
                            else:
                                bad[index][change] += "-wrong"
                            with self.assertRaises(AssertionError):
                                verify_ai_integration_raw_renderer_log(env, suite_name, log(bad))
                with self.assertRaises(AssertionError):
                    verify_ai_integration_raw_renderer_log(env, suite_name, log(
                        actual + [{"id": case, "check": "invented", "variant": "light"}]
                    ))
                with self.assertRaises(AssertionError):
                    verify_ai_integration_raw_renderer_log(env, "wrong-suite", log(actual))

    def test_cross_case_named_prerequisite_does_not_admit_or_reject_unrelated_ai003(self):
        env = envelope("GE-AI-002")
        suite = "ai-review"
        expected = AI_INTEGRATION_RENDERER_POLICIES[env["caseId"]][suite]
        prerequisite = ("GE-AI-003", "reloaded-current-finding-opens-exact-changes-head-line", "light")
        self.assertEqual({row for row in expected if row[0] == "GE-AI-003"}, {prerequisite})
        unrelated = {"id": "GE-AI-003", "check": "actual-inline-recheck-private-receipt-exact-comparison", "variant": "light"}
        actual = [marker(row) for row in expected] + [unrelated]
        self.assertTrue(verify_ai_integration_raw_renderer_log(env, suite, log(actual)))
        self.assertIsNone(ai_integration_renderer_policy(envelope("GE-AI-003")))
        for variant in ("light", "dark"):
            with self.assertRaises(AssertionError):
                verify_ai_integration_raw_renderer_log(env, suite, log(
                    actual + [{**marker(prerequisite), "variant": variant}]
                ))
        with self.assertRaises(AssertionError):
            verify_ai_integration_raw_renderer_log(env, suite, log(
                [row for row in actual if row != marker(prerequisite)]
            ))

    def test_no_native_contract_or_incomplete_case_admission(self):
        for case in ("GE-AI-003", "GE-AI-005", "GE-AG-001", "GE-AG-002",
                     "GE-AG-003", "GE-AG-004", "GE-AG-005", "GE-AG-006",
                     "GE-INT-003", "GE-INT-004", "__proto__", "constructor"):
            self.assertIsNone(ai_integration_renderer_policy(envelope(case)))
        for field, values in (("platform", ["macos", "windows"]),
                              ("level", ["contract", "native", "visual"])):
            for value in values:
                self.assertIsNone(ai_integration_renderer_policy(
                    {**envelope("GE-AI-001"), field: value}
                ))


if __name__ == "__main__":
    unittest.main()
