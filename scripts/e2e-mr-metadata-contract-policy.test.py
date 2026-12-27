import importlib.util,json,subprocess,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("mr_metadata",Path(__file__).with_name("e2e-mr-metadata-contract-policy.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
ROOT=Path(__file__).resolve().parent.parent
class PolicyTest(unittest.TestCase):
    def test_js_python_fixed_sets_match(self):
        code="import {MR_METADATA_CONTRACT_POLICIES} from './scripts/e2e-mr-metadata-contract-policy.mjs';console.log(JSON.stringify(MR_METADATA_CONTRACT_POLICIES))"
        js=json.loads(subprocess.check_output(["node","--input-type=module","-e",code],cwd=ROOT,text=True))
        self.assertEqual(set(js),set(m.MR_METADATA_CONTRACT_POLICY))
        for case,rows in js.items():
            self.assertEqual(set(map(tuple,rows)),m.MR_METADATA_CONTRACT_POLICY[case])
            self.assertEqual(len(rows),len(m.MR_METADATA_CONTRACT_POLICY[case]))
            self.assertEqual(m.mr_metadata_contract_policy({"caseId":case,"level":"contract","platform":"linux"}),m.MR_METADATA_CONTRACT_POLICY[case])
            for override in [{"platform":"windows"},{"level":"renderer-e2e"},{"level":"native"},{"caseId":"GE-MR-005"}]:
                self.assertIsNone(m.mr_metadata_contract_policy({**{"caseId":case,"level":"contract","platform":"linux"},**override}))
if __name__=="__main__":unittest.main()
