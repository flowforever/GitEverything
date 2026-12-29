import importlib.util,io,os,pathlib,unittest,urllib.error,subprocess
from unittest.mock import patch
R=pathlib.Path(__file__).resolve().parent.parent
def load(n):
    s=importlib.util.spec_from_file_location(n,R/"scripts"/(n+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
scope=load("e2e-signed-macos-index-auth-scope")
pkg=load("e2e-packaged-pilot-artifacts")
class Guard(unittest.TestCase):
    def env(self):
        return {"GITHUB_REF":pkg.dispatch.REF,"GE_MAC_MATRIX_SCENARIO":"core-git-index-commit","RUNNER_OS":"macOS","GITHUB_RUN_ID":"123","GITHUB_SHA":"1"*40,"GH_TOKEN":"fixture-token"}
    def test_narrow_metadata_retry_and_auth_denied(self):
        class Fake:
            def __init__(self,codes):self.codes=list(codes);self.requests=[]
            def open(self,r,timeout):
                self.requests.append(r);code=self.codes.pop(0)
                if code!=200:raise urllib.error.HTTPError(r.full_url,code,"omitted",{},io.BytesIO())
                result=io.BytesIO(b"{}");result.code=200;return result
        env=self.env();f=Fake([404,429,503,200]);s=[]
        self.assertEqual(pkg.recovery_get("actions/runs/123",f,s.append,env),b"{}");self.assertEqual(s,[1,2,4]);self.assertEqual(len(f.requests),4)
        for code in (401,403,400):
            f=Fake([code]);s=[]
            with self.assertRaises(ValueError):pkg.recovery_get("actions/runs/123",f,s.append,env)
            self.assertEqual(len(f.requests),1);self.assertFalse(s)
        for endpoint in ("actions/artifacts/1/zip","actions/runs/124","git/commits/"+"2"*40,"actions/jobs/1/logs"):
            f=Fake([])
            with self.assertRaises(ValueError):pkg.recovery_get(endpoint,f,lambda _:None,env)
            self.assertFalse(f.requests)
    def test_wrong_lane_refuses_before_get(self):
        for k,v in (("RUNNER_OS","Linux"),("GITHUB_REF","refs/heads/master"),("GE_MAC_MATRIX_SCENARIO","core-agent-session")):
            env=self.env();env[k]=v
            with self.assertRaises(ValueError):pkg.recovery_get("actions/runs/123",env=env)
    def test_signed_redirect_no_token_and_exact_bytes(self):
        payload=b"synthetic-archive-bytes"
        class Fake:
            def __init__(self,body,location="https://producer-storage.example.invalid/signed"):self.body=body;self.location=location;self.requests=[]
            def open(self,r,timeout):
                self.requests.append(r)
                if len(self.requests)==1:raise urllib.error.HTTPError(r.full_url,302,"redirect",{"Location":self.location},io.BytesIO())
                result=io.BytesIO(self.body);result.code=200;return result
        pin={**pkg.PRIOR_PINS["macos"],"metadataSize":len(payload),"sha256":pkg.shared.digest(payload)}
        with patch.dict(pkg.PRIOR_PINS,{"macos":pin}):
            f=Fake(payload)
            self.assertEqual(pkg.recovery_get("actions/artifacts/17972436745/zip",f,lambda _:None,self.env()),payload)
            self.assertIsNotNone(f.requests[0].get_header("Authorization"));self.assertIsNone(f.requests[1].get_header("Authorization"))
            for bad in (Fake(payload+b"x"),Fake(payload,"http://producer-storage.example.invalid/signed"),Fake(payload,"https://user:password@example.invalid/signed")):
                with self.assertRaises(ValueError):pkg.recovery_get("actions/artifacts/17972436745/zip",bad,lambda _:None,self.env())
    def test_exact_scope_event_and_flags(self):
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":pkg.dispatch.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":pkg.dispatch.REF,"GITHUB_REF_NAME":pkg.dispatch.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":pkg.dispatch.REPO+"/"+pkg.dispatch.WORKFLOW+"@"+pkg.dispatch.REF,"GITHUB_WORKFLOW_SHA":"1"*40,"GITHUB_SHA":"1"*40,"GITHUB_RUN_ID":"123","GITHUB_RUN_ATTEMPT":"1"}
        event={"ref":pkg.dispatch.BRANCH,"repository":{"id":1460836179,"full_name":pkg.dispatch.REPO},"inputs":{"profile":"daily"}}
        self.assertEqual(scope.verify_env(env,pkg.dispatch,event)["run"],123)
        for k,v in (("GITHUB_REPOSITORY_OWNER_ID","1"),("GITHUB_RUN_ATTEMPT","2"),("GE_MAC_INDEX_ACTION_ONLY","1"),("GE_MAC_MATRIX_SCENARIO","core-agent-session")):
            with self.assertRaises(ValueError):scope.verify_env({**env,k:v},pkg.dispatch,event)
    def test_only_index_and_no_build(self):
        w=(R/scope.WORKFLOW).read_text()
        self.assertEqual(w.count("    runs-on: macos-26-intel"),1)
        self.assertNotIn("pnpm tauri",w);self.assertNotIn("cargo build",w)
        self.assertNotIn("core-git-local-sync",w);self.assertNotIn("core-agent-session",w)
        self.assertIn("download-prior macos",w);self.assertIn("e2e-packaged-macos-index-commit.py",w)
        self.assertEqual(w.count("python -B scripts/e2e-signed-macos-index-auth-scope.py"),2)
        self.assertIn('GE_MAC_INDEX_ONLY: "1"',w);self.assertIn('GE_MAC_INDEX_ACTION_ONLY: "1"',w);self.assertNotIn("--census",w)
if __name__=="__main__":unittest.main()
