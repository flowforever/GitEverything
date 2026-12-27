import importlib.util,json,subprocess,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("mr_entry",Path(__file__).with_name("e2e-mr-entry-layer-policy.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
ROOT=Path(__file__).resolve().parent.parent
class MrEntryPolicyTest(unittest.TestCase):
    def test_fixed_js_python_parity(self):
        code="import {MR_ENTRY_RENDERER_POLICIES} from './scripts/e2e-mr-entry-layer-policy.mjs';console.log(JSON.stringify(MR_ENTRY_RENDERER_POLICIES))"
        js=json.loads(subprocess.check_output(["node","--input-type=module","-e",code],cwd=ROOT,text=True))
        self.assertEqual(set(js),set(m.MR_ENTRY_RENDERER_POLICY))
        for case,rows in js.items():
            suites={}
            for r in rows:suites.setdefault(r["suite"],set()).add((r["id"],r["check"],r["variant"]))
            self.assertEqual(suites,m.MR_ENTRY_RENDERER_POLICY[case])
            self.assertEqual(len(rows),9)
    def test_exact_raw_suite_membership_and_negative(self):
        env={"caseId":"GE-MR-001","platform":"linux","level":"renderer-e2e"}
        policy=m.mr_entry_renderer_policy(env)
        for suite,rows in policy.items():
            log=["GE_RENDERER_CHECK "+json.dumps(dict(id=i,check=c,variant=v)) for i,c,v in sorted(rows)]
            verify=lambda lines:m.verify_mr_entry_raw_renderer_log(env,suite,"\n".join(lines))
            verify(log)
            verify(log+["GE_RENDERER_CHECK "+json.dumps(dict(id="GE-MR-010",check="unrelated",variant="light"))])
            for invalid in [log[:-1],log+[log[0]],log[:-1]+[log[-1].replace('"check":','"extra":')],log[:-1]+["GE_RENDERER_CHECK "+json.dumps(dict(id=m.CASE,check="wrong",variant="light"))]]:
                with self.assertRaises(AssertionError):verify(invalid)
        for override in [{"platform":"windows"},{"level":"contract"},{"level":"native"},{"caseId":"GE-MR-010"}]:
            self.assertIsNone(m.mr_entry_renderer_policy({**env,**override}))
if __name__=="__main__":unittest.main()
