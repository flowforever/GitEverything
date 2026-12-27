"""Ensure the independent raw artifact audit map matches the JS admission map."""
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest

spec = importlib.util.spec_from_file_location("git_layer_policy", Path(__file__).with_name("e2e-git-layer-policy.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
GIT_LAYER_RENDERER_POLICY = module.GIT_LAYER_RENDERER_POLICY
GIT_LAYER_CONTRACT_POLICY = module.GIT_LAYER_CONTRACT_POLICY

ROOT = Path(__file__).resolve().parent.parent


class GitLayerPolicyTest(unittest.TestCase):
    def test_independent_both_language_maps_match_exactly(self):
        code = """
            import {GIT_LAYER_RENDERER_POLICIES, GIT_LAYER_CONTRACT_POLICIES} from './scripts/e2e-git-layer-policy.mjs';
            console.log(JSON.stringify([GIT_LAYER_RENDERER_POLICIES, GIT_LAYER_CONTRACT_POLICIES]));
        """
        out = subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=ROOT, text=True)
        js_renderer, js_contract = json.loads(out)
        self.assertEqual(set(js_renderer), set(GIT_LAYER_RENDERER_POLICY))
        self.assertEqual(set(js_contract), set(GIT_LAYER_CONTRACT_POLICY))
        for case, requirements in js_renderer.items():
            actual = {}
            for row in requirements:
                actual.setdefault(row["suite"], set()).add((row["id"], row["check"], row["variant"]))
            self.assertEqual(actual, GIT_LAYER_RENDERER_POLICY[case])
            self.assertEqual(len(requirements), sum(len(rows) for rows in actual.values()))
        for case, requirements in js_contract.items():
            actual = {tuple(row) for row in requirements}
            self.assertEqual(actual, GIT_LAYER_CONTRACT_POLICY[case])
            self.assertEqual(len(actual), len(requirements))


if __name__ == "__main__":
    unittest.main()
