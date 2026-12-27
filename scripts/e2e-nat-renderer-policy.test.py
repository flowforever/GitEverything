import copy,importlib.util,json,pathlib,unittest
path=pathlib.Path(__file__).with_name("e2e-nat-renderer-policy.py")
spec=importlib.util.spec_from_file_location("policy",path);p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class Guards(unittest.TestCase):
    def test_raw_policy_exact_scope_and_negatives(self):
        for case,policy in p.POLICIES.items():
            env=dict(caseId=case,platform="linux",level="renderer-e2e")
            self.assertIsNone(p.nat_renderer_policy(dict(env,platform="windows")))
            self.assertIsNone(p.nat_renderer_policy(dict(env,level="contract")))
            self.assertIsNone(p.nat_renderer_policy(dict(env,caseId="GE-SEC-002")))
            for suite,entries in policy.items():
                markers=[dict(id=i,check=c,variant=v) for i,c,v in sorted(entries)]
                markers.append(dict(id="GE-SEC-002",check="markdown-preview-opted-out-explicit-handoff-only",variant="renderer-body"))
                log=lambda rows:"\n".join("GE_RENDERER_CHECK "+json.dumps(x) for x in rows)
                self.assertTrue(p.verify_nat_raw_renderer_log(env,suite,log(markers)))
                for mutate in (lambda a:a.pop(0),lambda a:a.append(a[0]),lambda a:a[0].update(variant="other"),lambda a:a[0].update(id="wrong"),
                    lambda a:a[0].update(extra="not allowed"),lambda a:a.append(dict(id=case,check="not-reviewed",variant="light"))):
                    bad=copy.deepcopy(markers);mutate(bad)
                    with self.assertRaises(AssertionError):p.verify_nat_raw_renderer_log(env,suite,log(bad))
                with self.assertRaises(AssertionError):p.verify_nat_raw_renderer_log(env,"wrong",log(markers))
if __name__=="__main__":unittest.main()
