#!/usr/bin/env python3
"""Offline exact source/event/roster/result guard negatives; no compile or launch."""
import copy,importlib.util,json,pathlib,sys,unittest
D=pathlib.Path(__file__).resolve().parent
ROOT=D.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,D/path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
scope=load("scope","plugin-next-resource-wire-native-scope.py")
runner=load("runner","plugin-next-resource-wire-native-run.py")
plan=json.loads((ROOT/scope.PLAN).read_text())
class Test(unittest.TestCase):
    def test_event(self):
        ref="refs/heads/"+plan["branch"];sha="a"*40
        e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+ref,"GITHUB_SHA":sha,"GITHUB_WORKFLOW_SHA":sha}
        d={"ref":ref,"inputs":{"profile":"refactor-baseline"},"repository":{"id":1460836179,"owner":{"id":1191872}}}
        scope.verify_event(e,d,plan)
        for key,value in (("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_WORKFLOW_SHA","b"*40),("GITHUB_REPOSITORY_OWNER_ID","1"),("GITHUB_EVENT_NAME","push")):
            with self.subTest(key=key),self.assertRaises(ValueError):scope.verify_event({**e,key:value},d,plan)
        for changed in ({**d,"inputs":{"profile":"daily"}},{**d,"ref":"master"},{**d,"repository":{"id":1460836179,"owner":{"id":1}}}):
            with self.assertRaises(ValueError):scope.verify_event(e,changed,plan)
    def test_source_roster(self):
        files={"src-tauri/src/extensions/broker/worker_provenance.rs":b'#[cfg(all(target_os="linux", any(target_arch="x86_64",target_arch="aarch64")))]\nmod linux_image;'}
        def make(names):return "\n".join("#[test]\nfn "+n+"() {}" for n in names).encode()
        for prefix,path in plan["prefixFiles"].items():files[path]=make(n.removeprefix(prefix) for n in plan["rosters"]["linux"] if n.startswith(prefix))
        old={plan["parentFile"]:make(["unrelated_old_test"])}
        files[plan["parentFile"]]=old[plan["parentFile"]]+b"\n"+make(n.removeprefix(plan["parentPrefix"]) for n in plan["exactParentTests"])
        self.assertEqual(scope.roster(plan,files.__getitem__,old.__getitem__),{"linux":17,"windows":10,"macos-intel":10})
        bad=dict(files);bad[plan["parentFile"]]+=b"\n#[test]\nfn extra() {}"
        with self.assertRaises(ValueError):scope.roster(plan,bad.__getitem__,old.__getitem__)
        bad=dict(files);bad["src-tauri/src/extensions/broker/worker_provenance.rs"]=b"mod linux_image;"
        with self.assertRaises(ValueError):scope.roster(plan,bad.__getitem__,old.__getitem__)
    def test_compiled_roster(self):
        for platform,names in plan["rosters"].items():
            listing=names+["unrelated::was_not_run",plan["parentPrefix"]+"old_parent_test"]
            self.assertEqual(runner.select(plan,listing,platform),names)
            for bad in (listing+["extra"],listing[:-3],listing+[names[0]]):
                # an unrelated genuinely unselected compiled test is allowed;
                # missing/duplicated affected names are not.
                if bad==listing+["extra"]:self.assertEqual(runner.select(plan,bad,platform),names)
                else:
                    with self.assertRaises(ValueError):runner.select(plan,bad,platform)
            if platform!="linux":
                with self.assertRaises(ValueError):runner.select(plan,listing+[next(n for n in plan["rosters"]["linux"] if n.startswith(plan["linuxOnlyPrefix"]))],platform)
    def test_exact_result(self):
        names=plan["rosters"]["linux"];text="\n".join("test "+n+" ... ok" for n in names)+"\n\ntest result: ok. 17 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out"
        self.assertEqual(runner.parse_results(text,names)["passed"],17)
        for bad in (text.replace(" ... ok"," ... FAILED",1),text+"\n"+text,text.replace("17 passed","18 passed"),text.replace(names[0],"other::wrong",1)):
            with self.assertRaises(ValueError):runner.parse_results(bad,names)
    def test_historical_raw_negative(self):
        p=plan["priorProofs"]["linux"]
        with self.assertRaises(ValueError):scope.verify_prior_raw(b"wrong",p,"linux",plan)
        self.assertEqual(sum(p["passed"] for p in plan["priorProofs"].values()),115)
if __name__=="__main__":unittest.main()
