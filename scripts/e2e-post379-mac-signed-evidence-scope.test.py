import hashlib,importlib.util,json,pathlib,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("scope",ROOT/"scripts/e2e-post379-mac-signed-evidence-scope.py")
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
class Tests(unittest.TestCase):
    def test_exact_roster_and_all_payload_hashes(self):
        head=s.git(ROOT,"rev-parse","HEAD").decode().strip()
        if head==s.BASE:self.skipTest("candidate not committed")
        if s.paths(ROOT,s.BASE,head)!=set(s.PINS)|{s.SELF}:return
        s.payload(ROOT,s.BASE,head)
        own=hashlib.sha256((ROOT/s.SELF).read_bytes()).hexdigest()
        for name in s.WORKFLOWS:
            data=(ROOT/name).read_bytes()
            self.assertEqual(hashlib.sha256(s.normalized(name,data,own)).hexdigest(),s.PINS[name])
    def test_normalized_workflow_checksum_cannot_be_omitted_or_duplicated(self):
        name=sorted(s.WORKFLOWS)[0];d="a"*64;line=d.encode()+b"  "+s.SELF.encode()
        self.assertEqual(s.normalized(name,line,d),s.MARKER+b"  "+s.SELF.encode())
        for invalid in (b"missing",line+b" "+line):
            with self.assertRaises(ValueError):s.normalized(name,invalid,d)
    def test_manual_and_foreign_route_denied(self):
        self.assertFalse(s.classify(ROOT,{"GITHUB_EVENT_NAME":"workflow_dispatch"}))
        with self.assertRaises(ValueError):s.classify(ROOT,{"GITHUB_EVENT_NAME":"pull_request","GITHUB_REPOSITORY":"foreign"})
    def test_exact_branch_failure_does_not_fall_back_to_build(self):
        wf=(ROOT/".github/workflows/e2e-regression.yml").read_text()
        exclusion=f"(github.event_name != 'pull_request' || github.head_ref != '{s.BRANCH}')"
        for job in ("native-linux","native-windows","native-macos","packaged-linux","packaged-windows","packaged-macos","contract","renderer"):
            block=wf.split("  "+job+":\n",1)[1].split("\n    runs-on:",1)[0]
            self.assertIn(exclusion,block,job)
        self.assertIn('python3 -B scripts/e2e-post379-mac-signed-retained-regression.py\n',wf)
        self.assertIn('    if: ${{ false }}\n',wf.split("  native-macos-seal:\n",1)[1].split("\n  native-macos:\n",1)[0])
    def event(self):
        head="a"*40;child="b"*40;repo={"id":s.REPO_ID,"full_name":s.REPO,"owner":{"id":1191872}}
        event={"number":381,"repository":repo,"pull_request":{"number":381,"base":{"sha":s.BASE,"ref":"master","repo":repo},"head":{"sha":child,"ref":s.BRANCH,"repo":repo}}}
        env={"GITHUB_EVENT_NAME":"pull_request","GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":s.REPO,"GITHUB_REPOSITORY_ID":str(s.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_SHA":head,"GITHUB_HEAD_REF":s.BRANCH,"GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/381/merge","GE_E2E_PR_BASE":s.BASE,"GITHUB_EVENT_PATH":"/exact-event.json"}
        return head,child,repo,event,env
    def test_exact_ordered_independent_pr_ancestry_only(self):
        head,child,repo,event,env=self.event();exact=[head.encode(),(s.BASE+" "+child).encode(),s.PRIOR_HEAD.encode(),s.BASE.encode(),s.PRIOR_TREE.encode(),b"tree",b"tree"]
        with patch.object(pathlib.Path,"read_text",return_value=json.dumps(event)),patch.object(s,"git",side_effect=exact),patch.object(s,"payload") as body:
            self.assertTrue(s.classify(ROOT,env));body.assert_called_once_with(ROOT,s.BASE,head)
        for at,val in ((1,b"foreign"),(1,(child+" "+s.BASE).encode()),(2,b"foreign"),(2,s.BASE.encode()),(2,(s.BASE+" "+head).encode()),(3,b"foreign"),(4,b"foreign-prior-tree"),(6,b"foreign-tree")):
            invalid=list(exact);invalid[at]=val
            with patch.object(pathlib.Path,"read_text",return_value=json.dumps(event)),patch.object(s,"git",side_effect=invalid),patch.object(s,"payload") as body:
                with self.assertRaises(ValueError):s.classify(ROOT,env)
                body.assert_not_called()
    def test_wrong_hosted_pr_context_is_rejected(self):
        head,child,repo,event,env=self.event()
        for field,value in (("GITHUB_REF","refs/heads/master"),("GITHUB_HEAD_REF","foreign"),("GITHUB_BASE_REF","foreign"),("RUNNER_ENVIRONMENT","self-hosted")):
            with patch.object(pathlib.Path,"read_text",return_value=json.dumps(event)),patch.object(s,"git",side_effect=[head.encode(),(s.BASE+" "+child).encode()]),patch.object(s,"payload") as p:
                with self.assertRaises(ValueError):s.classify(ROOT,{**env,field:value})
                p.assert_not_called()
    def test_mixed_push_does_not_claim_no_build(self):
        head,child,repo,event,env=self.event()
        event={"repository":repo,"ref":"refs/heads/master","before":s.BASE,"after":head}
        env.update(GITHUB_EVENT_NAME="push",GITHUB_REF="refs/heads/master")
        for paths,expect in (({"src/changed.ts"},False),(set(s.PINS)|{s.SELF},True)):
            with patch.object(pathlib.Path,"read_text",return_value=json.dumps(event)),patch.object(s,"git",side_effect=[head.encode(),s.BASE.encode()]),patch.object(s,"paths",return_value=paths),patch.object(s,"payload") as p:
                self.assertEqual(s.classify(ROOT,env),expect)
                self.assertEqual(p.called,expect)
if __name__=="__main__":unittest.main(verbosity=2)
