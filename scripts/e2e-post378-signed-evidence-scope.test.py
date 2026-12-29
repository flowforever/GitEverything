import hashlib,importlib.util,json,pathlib,subprocess,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("scope",ROOT/"scripts/e2e-post378-signed-evidence-scope.py")
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
class Tests(unittest.TestCase):
    def test_exact_roster_and_all_payload_hashes(self):
        head=s.git(ROOT,"rev-parse","HEAD").decode().strip()
        if head==s.BASE:self.skipTest("candidate not committed")
        # On later independent PRs, this reviewed one-time scope is not an
        # exception. Historical scope bytes may still be validated offline.
        if s.paths(ROOT,s.BASE,head)!=set(s.PINS)|{s.SELF}:return
        s.payload(ROOT,s.BASE,head)
        own=hashlib.sha256((ROOT/s.SELF).read_bytes()).hexdigest()
        for name in s.WORKFLOWS:
            data=(ROOT/name).read_bytes()
            self.assertEqual(hashlib.sha256(s.normalized(name,data,own)).hexdigest(),s.PINS[name])
    def test_normalized_workflow_checksum_cannot_be_omitted_or_duplicated(self):
        name=next(iter(s.WORKFLOWS));d="a"*64;line=d.encode()+b"  "+s.SELF.encode()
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
        self.assertIn('python3 -B scripts/e2e-post378-signed-retained-regression.py\n',wf)
    def test_exact_nonforce_correction_ancestry_only(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as t:
            p=pathlib.Path(t)/"event.json";head="a"*40;child="b"*40
            repo={"id":s.REPO_ID,"full_name":s.REPO,"owner":{"id":1191872}}
            p.write_text(json.dumps({"number":s.PRIOR_PR,"repository":repo,"pull_request":{"number":s.PRIOR_PR,"base":{"sha":s.BASE,"ref":"master","repo":repo},"head":{"sha":child,"ref":s.BRANCH,"repo":repo}}}))
            env={"GITHUB_EVENT_NAME":"pull_request","GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":s.REPO,"GITHUB_REPOSITORY_ID":str(s.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_SHA":head,"GE_E2E_PR_BASE":s.BASE,"GITHUB_EVENT_PATH":str(p)}
            exact=[head.encode(),(s.BASE+" "+child).encode(),s.PRIOR_TREE.encode(),s.BASE.encode(),s.PRIOR_HEAD.encode()]
            with patch.object(s,"git",side_effect=exact),patch.object(s,"payload") as body:
                self.assertTrue(s.classify(ROOT,env));body.assert_called_once_with(ROOT,s.BASE,head)
            for at,value in ((1,b"foreign"),(2,b"foreign"),(3,b"foreign"),(4,s.BASE.encode())):
                bad=list(exact);bad[at]=value
                with patch.object(s,"git",side_effect=bad),patch.object(s,"payload") as body:
                    with self.assertRaises(ValueError):s.classify(ROOT,env)
                    body.assert_not_called()
    def test_mixed_push_does_not_claim_no_build(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as t:
            p=pathlib.Path(t)/"event.json";head="a"*40
            p.write_text(json.dumps({"repository":{"id":s.REPO_ID,"full_name":s.REPO,"owner":{"id":1191872}},"ref":"refs/heads/master","before":s.BASE,"after":head}))
            env={"GITHUB_EVENT_NAME":"push","GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":s.REPO,"GITHUB_REPOSITORY_ID":str(s.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_SHA":head,"GITHUB_REF":"refs/heads/master","GITHUB_EVENT_PATH":str(p)}
            with patch.object(s,"git",side_effect=[head.encode(),s.BASE.encode()]),patch.object(s,"paths",return_value={"src/changed.ts"}):
                self.assertFalse(s.classify(ROOT,env))
if __name__=="__main__":unittest.main(verbosity=2)
