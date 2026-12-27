"""Check independent JS/Python fixed policies and deny malformed raw log proof."""
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest

spec=importlib.util.spec_from_file_location("app_layer",Path(__file__).with_name("e2e-app-layer-policy.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
ROOT=Path(__file__).resolve().parent.parent

class AppLayerPolicyTest(unittest.TestCase):
    def test_independent_js_and_python_maps_exactly_match(self):
        code="import {APP_LAYER_RENDERER_POLICIES,APP_LAYER_CONTRACT_POLICIES} from './scripts/e2e-app-layer-policy.mjs'; console.log(JSON.stringify([APP_LAYER_RENDERER_POLICIES,APP_LAYER_CONTRACT_POLICIES]))"
        renderer,contract=json.loads(subprocess.check_output(["node","--input-type=module","-e",code],cwd=ROOT,text=True))
        self.assertEqual(set(renderer),set(m.APP_LAYER_RENDERER_POLICY))
        self.assertEqual(set(contract),set(m.APP_LAYER_CONTRACT_POLICY))
        for case, rows in renderer.items():
            expected={}
            for row in rows:
                expected.setdefault(row["suite"],set()).add((row["id"],row["check"],row["variant"]))
            self.assertEqual(expected,m.APP_LAYER_RENDERER_POLICY[case])
            self.assertEqual(len(rows),sum(map(len,expected.values())))
        for case, rows in contract.items():
            self.assertEqual(set(map(tuple,rows)),m.APP_LAYER_CONTRACT_POLICY[case])
            self.assertEqual(len(rows),len(m.APP_LAYER_CONTRACT_POLICY[case]))

    def test_actual_raw_expected_markers_are_required_once(self):
        for case,policy in m.APP_LAYER_RENDERER_POLICY.items():
            env={"caseId":case,"platform":"linux","level":"renderer-e2e"}
            self.assertEqual(m.app_layer_renderer_policy(env),policy)
            for suite,rows in policy.items():
                log=["GE_RENDERER_CHECK "+json.dumps({"id":i,"check":c,"variant":v}) for i,c,v in sorted(rows)]
                verify=lambda lines: m.verify_app_layer_raw_renderer_log(env,suite,"\n".join(lines))
                verify(log)
                verify(log+["GE_RENDERER_CHECK "+json.dumps({"id":"GE-SEC-003","check":"unrelated","variant":"x"})])
                for bad in [log[:-1],log+[log[0]],log[:-1]+[log[-1].replace('"check":','"not_check":')],log[:-1]+["GE_RENDERER_CHECK "+json.dumps({"id":case,"check":"wrong","variant":"wrong"})]]:
                    with self.assertRaises(AssertionError):verify(bad)
                with self.assertRaises(AssertionError):m.verify_app_layer_raw_renderer_log(env,"wrong-suite","\n".join(log))
            self.assertIsNone(m.app_layer_renderer_policy({**env,"platform":"windows"}))
            self.assertIsNone(m.app_layer_renderer_policy({**env,"level":"native"}))
        self.assertIsNone(m.app_layer_renderer_policy({"caseId":"GE-SEC-001","platform":"linux","level":"renderer-e2e"}))
        self.assertIsNone(m.app_layer_contract_policy({"caseId":"GE-APP-002","platform":"linux","level":"native"}))
        self.assertIsNotNone(m.app_layer_contract_policy({"caseId":"GE-APP-002","platform":"linux","level":"contract"}))

if __name__=="__main__":unittest.main()
