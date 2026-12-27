"""The independent Python raw-artifact map must match the exact JS policy."""
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest

spec = importlib.util.spec_from_file_location("diff_layer_policy", Path(__file__).with_name("e2e-diff-layer-policy.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
ROOT = Path(__file__).resolve().parent.parent


class DiffLayerPolicyTest(unittest.TestCase):
    def test_exact_independent_maps(self):
        code = """
            import {DIFF_LAYER_CONTRACT_POLICIES} from './scripts/e2e-diff-layer-policy.mjs';
            console.log(JSON.stringify(DIFF_LAYER_CONTRACT_POLICIES));
        """
        js_contract = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=ROOT, text=True))
        self.assertEqual(set(js_contract), {"GE-DIF-014", "GE-DIF-004", "GE-DIF-008", "GE-DIF-001", "GE-DIF-015", "GE-DIF-006", "GE-DIF-005", "GE-DIF-010", "GE-DIF-002", "GE-DIF-003", "GE-DIF-012", "GE-DIF-011", "GE-DIF-013"})
        self.assertEqual(set(js_contract), set(module.DIFF_LAYER_CONTRACT_POLICY))
        for case, requirements in js_contract.items():
            actual = {tuple(row) for row in requirements}
            self.assertEqual(actual, module.DIFF_LAYER_CONTRACT_POLICY[case])
            self.assertEqual(len(actual), len(requirements))
            self.assertEqual(len(actual), {"GE-DIF-014": 21, "GE-DIF-004": 9, "GE-DIF-008": 10, "GE-DIF-001": 21, "GE-DIF-015": 8, "GE-DIF-006": 16, "GE-DIF-005": 11, "GE-DIF-010": 18, "GE-DIF-002": 13, "GE-DIF-003": 10, "GE-DIF-012": 18, "GE-DIF-011": 17, "GE-DIF-013": 14}[case])


if __name__ == "__main__":
    unittest.main()
