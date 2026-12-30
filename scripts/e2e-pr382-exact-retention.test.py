"""Pure exact-scope negative tests; never downloads, deploys or builds."""
import importlib.util, pathlib, unittest
from unittest.mock import patch

p=pathlib.Path(__file__).with_name("e2e-pr382-exact-retention.py")
spec=importlib.util.spec_from_file_location("gate",p)
g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)

class ExactScope(unittest.TestCase):
    def maps(self):
        old={f"unchanged/{i}":("100644","a"*40) for i in range(4278-len(g.SOURCE_DELTA)-1)}
        old[g.WORKFLOW]=("100644",g.OLD_WORKFLOW)
        for p,(before,_,_,_) in g.SOURCE_DELTA.items():old[p]=("100644",before)
        new=dict(old)
        for p,(_,after,_,_) in g.SOURCE_DELTA.items():new[p]=("100644",after)
        for p in (g.WORKFLOW,g.SCRIPT,g.TEST,g.PINS):new[p]=("100644","b"*40)
        return old,new
    def test_exact_delta_and_all_other_tree_rows(self):
        old,new=self.maps();self.assertEqual(g.exact_delta(old,new,new),g.DIRECT)
        for bad in ({**new,"unchanged/12":("100644","c"*40)}, {**new,g.LINUX:("100755",new[g.LINUX][1])}, {**new,g.LINUX:old[g.LINUX]}):
            with self.assertRaises(ValueError):g.exact_delta(old,bad,bad)
        with self.assertRaises(ValueError):g.exact_delta(old,new,{**new,"unchanged/12":("100644","c"*40)})
    def test_sole_test_prefix_and_module(self):
        a=b"exact prod bytes\n";marker=g.MARK
        with patch.object(g,"PREFIX_BYTES",len(a)),patch.object(g,"PREFIX_SHA",g.digest(a)):
            g.linux_test_only(a+marker+b"old }",a+marker+b"new }")
            for bad in (b"changed"+marker+b"new }",a+marker+b"new "+marker+b"}",a+marker+b"new"):
                with self.assertRaises(ValueError):g.linux_test_only(a+marker+b"old }",bad)
    def event(self):
        h="f"*40;s="9"*40;repo={"id":g.REPO_ID,"full_name":g.REPO,"owner":{"id":g.OWNER}}
        e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_EVENT_NAME":"pull_request","GITHUB_JOB":"pr382_exact_retention","GITHUB_REPOSITORY":g.REPO,"GITHUB_REPOSITORY_ID":str(g.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":str(g.OWNER),"GITHUB_HEAD_REF":g.BRANCH,"GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/382/merge","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":g.REPO+"/"+g.WORKFLOW+"@refs/pull/382/merge","GITHUB_WORKFLOW_SHA":s,"RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_SHA":s,"GITHUB_RUN_ID":"1"}
        event={"number":g.PR,"repository":repo,"pull_request":{"number":g.PR,"merged":False,"state":"open","head":{"ref":g.BRANCH,"sha":h,"repo":repo},"base":{"ref":"master","sha":g.BASE,"repo":repo}}}
        return e,event,h,s
    def test_exact_event_rejects_foreign_and_retry(self):
        e,event,h,s=self.event();self.assertEqual(g.exact_event(e,event),(h,s))
        for k,v in (("GITHUB_RUN_ATTEMPT","2"),("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_WORKFLOW_REF","other"),("GITHUB_WORKFLOW_SHA","0"*40),("GITHUB_REPOSITORY_ID","1"),("OPENAI_API_KEY","synthetic-denied")):
            with self.assertRaises(ValueError):g.exact_event({**e,k:v},event)
        event["pull_request"]["base"]["sha"]="1"*40
        with self.assertRaises(ValueError):g.exact_event(e,event)
    def test_one_reciprocal_workflow_pin(self):
        own=b"x"*64;a=b"before "+own+b" after"
        self.assertEqual(g.normalized_workflow(a,own),g.digest(b"before __PR382_GUARD_SHA__ after"))
        for bad in (b"absent",a+own):
            with self.assertRaises(ValueError):g.normalized_workflow(bad,own)
    def test_prior_run_must_match_failed_mac_boundary(self):
        for r in ({}, {"id":g.RUN,"run_attempt":1,"head_sha":g.PRIOR_HEAD,"head_branch":g.BRANCH,"event":"pull_request","path":g.WORKFLOW,"status":"completed","conclusion":"success"}):
            with self.assertRaises((ValueError,KeyError)):g.verify_prior({},None,None,None,lambda endpoint:__import__("json").dumps(r),None)
    def test_prior_mac_failure_is_never_retained(self):
        a={"number":14,"name":"Actual WKWebView GUI with isolated fixture and Git index","status":"in_progress","conclusion":None,"started_at":"2026-12-30T11:13:18Z","completed_at":None}
        b={"number":15,"name":"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","status":"pending","conclusion":None,"started_at":None,"completed_at":None}
        j={"id":163220710007,"name":"native-macos","head_sha":g.PRIOR_HEAD,"started_at":"2026-12-30T11:11:17Z","completed_at":"2026-12-30T12:00:19Z","runner_name":"GitHub Actions 1000014578","steps":[a,b]}
        g.failed_native_boundary(j)
        for bad in ([{**a,"completed_at":"2026-12-30T12:00:18Z","conclusion":"success","status":"completed"},b],[a,{**b,"status":"completed","conclusion":"success"}],[a,b,b]):
            with self.assertRaises(ValueError):g.failed_native_boundary({**j,"steps":bad})
        self.assertNotIn("native-macos",g.SLOTS)

if __name__=="__main__":unittest.main()
