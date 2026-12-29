"""Exact grouped matrix source/dispatch, no application or native launch."""
import copy,importlib.util,json,pathlib,tempfile,types,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
m=load("e2e-signed-macos-core-matrix-scope");d=load("e2e-packaged-pilot-dispatch")
class Tests(unittest.TestCase):
    def test_exact_scenario_and_environment(self):
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_REPOSITORY_ID":str(d.REPO_ID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"9","GITHUB_RUN_ATTEMPT":"1","RUNNER_OS":"Linux"}
        event={"ref":d.BRANCH,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
        m.verify_env(env,d,event)
        for lane in m.SCENARIOS:m.verify_env({**env,"RUNNER_OS":"macOS","GE_MAC_MATRIX_SCENARIO":lane},d,event)
        for changes in ({"RUNNER_OS":"macOS"},{"RUNNER_OS":"macOS","GE_MAC_MATRIX_SCENARIO":"foreign"},{"RUNNER_OS":"macOS","GE_MAC_MATRIX_SCENARIO":"core-git-local-sync"},{"GE_MAC_MATRIX_SCENARIO":"core-agent-session"},{"GE_MAC_AGENT_ONLY":"1"},{"GITHUB_REPOSITORY_ID":"1"},{"GITHUB_REF":d.HISTORICAL_REF}):
            with self.assertRaises(ValueError):m.verify_env({**env,**changes},d,event)
    def test_exact_file_scope(self):
        paths=list(m.PINS)+[m.SELF];m.validate_paths(paths)
        for bad in (paths[:-1],paths+[paths[0]],paths+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_paths(bad)
    def test_stable_business_readiness_exact_source_and_negatives(self):
        common=load("e2e-packaged-macos-open-restart")
        K={"pid":"42","parentPid":"7","uid":"501","euid":"501","startSeconds":"1234","startMicroseconds":"3","binary":"/fixture/App/bin"}
        win={"pid":42,"window":8,"binary":K["binary"],"bundle":"/fixture/App","bundleId":common.b.BUNDLE_ID,"width":1000,"height":800,"kernelIdentity":K}
        ready={**win,"foregroundVerified":True,"ready":{"label":"Repositories","role":"AXRadioButton","domId":"work-tab-repositories","group":"Work documents","enabled":True,"existingGrant":True,"bounds":[20,20,80,40],"axTraversal":{"visited":4,"ownedNodes":4,"windowRect":[0,0,1000,800],"prunedNativeChrome":[],"foreignContentTraversed":False}}}
        absent={"schemaVersion":1,"category":"owned-repositories-not-ready","foreignContentTraversed":False,"readOnly":True}
        app=types.SimpleNamespace(pid=42)
        def probe(row,code):
            return types.SimpleNamespace(returncode=code,stdout=json.dumps(row).encode(),stderr=b"")
        def check(seq,ok,stale=False):
            with tempfile.TemporaryDirectory() as d:
                state={"now":0,"runs":0}
                def sleep(n):state["now"]+=n
                def observe(*a,**kw):return {**win,"window":9} if stale and state["runs"] else win
                def checked(r,w):
                    if r["window"]!=w["window"]:raise ValueError("stale window")
                    return r
                def run(*a,**kw):
                    state["runs"]+=1;return seq[min(state["runs"]-1,len(seq)-1)]
                call=lambda:common.strict_business_ready("helper",{},win,app,K,lambda:K,checked,pathlib.Path(d),"index",clock=lambda:state["now"],sleep=sleep,observe=observe,run=run)
                if ok:self.assertEqual(call(),ready)
                else:
                    with self.assertRaises(ValueError):call()
        check([probe(absent,1),probe(ready,0),probe(ready,0)],True)
        check([probe(absent,1)],False)
        check([probe({"category":"foreign-owner"},1)],False)
        check([probe(ready,0),probe(ready,0)],False,stale=True)
        contradictory=copy.deepcopy(ready);contradictory["ready"]["bounds"]=[21,20,80,40]
        check([probe(ready,0),probe(contradictory,0)],False)
        foreign=copy.deepcopy(ready);foreign["ready"]["axTraversal"]["foreignContentTraversed"]=True
        check([probe(foreign,0)],False)
    def test_exact_grouped_failure_only_recovery(self):
        self.assertEqual(m.PREVIOUS_GROUP,"270abf1cb8b3bd14adf97f8d8746b29f73efc206")
        m.validate_recovery(m.RECOVERY)
        for bad in (m.RECOVERY[:-1],m.RECOVERY+[m.RECOVERY[0]],m.RECOVERY+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_recovery(bad)
    def test_exact_native_mode_and_scenario_operations(self):
        body=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        gate=body.split("let matrixCommon:Set<String>",1)[1].split("operation outside exact grouped native scenario",1)[0]
        for forbidden in ("restart-create","restart-duplicate","restart-confirm-create","restart-grid-diagnostic","restart-identity"):
            self.assertNotIn(forbidden,gate)
        self.assertIn('env["GE_SIGNED_NATIVE_UI"] == "core-open-restart"',body)
        for lane in m.SCENARIOS:self.assertIn('"'+lane+'":[',gate)
        self.assertIn('matrixOperations[matrixLane]?.contains(operation)==true',gate)
    def test_exact_prior_immutable_not_current(self):
        ctx=d.PRIOR_CONTEXT
        run={"id":ctx["run"],"run_attempt":ctx["attempt"],"repository":{"id":d.REPO_ID},"event":"workflow_dispatch","head_branch":d.HISTORICAL_BRANCH,"path":d.WORKFLOW,"head_sha":ctx["source"]}
        commit={"sha":ctx["source"],"tree":{"sha":d.PRIOR_TREE}}
        d.validate_prior_dispatch_run(run,commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_dispatch_run(run,commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_prior_dispatch_run({**run,"head_branch":d.BRANCH},commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,{**ctx,"ref":d.REF},d.PRIOR_TREE)
    def test_agent_only_exact_readiness_and_census(self):
        agent=load("e2e-packaged-macos-agent-session")
        target="work-tab-synthetic"
        c={"exactId":True,"role":"AXRadioButton","selected":True,"positive":True,"contained":True,"bounds":[1,2,3,4]}
        def row(candidates):return {"operation":"agent-selected-census","expectedTabId":target,"readOnly":True,"globalInputPosted":False,"foreignContentTraversed":False,"ownedNodes":10,"candidates":candidates}
        result={"id":target,"selected":True,"role":"AXRadioButton","bounds":[1,2,3,4]}
        def run(seq,final=result):
            rows=iter(seq);records=[]
            out=agent.wait_selected_agent(lambda:next(rows),lambda:final,lambda i,v:records.append((i,v)),target,clock=lambda:0,sleep=lambda _:None)
            return out,records
        out,records=run([row([]),row([{**c,"selected":False}]),row([c]),row([c])])
        self.assertEqual(out,result);self.assertEqual(len(records),4)
        for seq in ([row([c,c])],[row([{**c,"role":"other"}])],[row([c]),row([])],[row([c]),row([{**c,"selected":False}])],[row([c]),row([{**c,"bounds":[2,2,3,4]}])],[{**row([]),"foreignContentTraversed":True}]):
            with self.assertRaises(ValueError):run(seq)
        with self.assertRaises(ValueError):run([row([c]),row([c])],{**result,"id":"foreign"})
        self.assertEqual(m.SCENARIOS,("core-agent-session",));m.validate_agent_recovery(m.AGENT_RECOVERY)
        with self.assertRaises(ValueError):m.validate_agent_recovery(m.AGENT_RECOVERY+["src/product.ts"])
        workflow=(ROOT/".github/workflows/e2e-regression.yml").read_text()
        self.assertEqual(workflow.count("- {scenario:"),1);self.assertNotIn("glab-darwin",workflow)
    def test_closed_apple_compiler_selection_and_inputs(self):
        a=load("e2e-packaged-macos-agent-session")
        good=b"/Applications/Xcode_26.0.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc\n"
        self.assertEqual(str(a.xcode_compiler_path(good)),good.decode().strip())
        self.assertEqual(str(a.xcode_compiler_path(good.replace(b"Xcode_26.0",b"Xcode"))),good.decode().strip().replace("Xcode_26.0","Xcode"))
        for bad in (good.replace(b"/Applications/",b"/tmp/"),good.replace(b"XcodeDefault",b"Custom"),good.replace(b"swiftc",b"swift"),good+b"extra\n",good.replace(b"/Contents",b"/../Contents")):
            with self.assertRaises(ValueError):a.xcode_compiler_path(bad)
        version=b"Apple Swift version 6.2.1 (swiftlang-6.2.1 clang-1700.6.3)\nTarget: x86_64-apple-macosx26.0\n"
        self.assertIn("Apple Swift version",a.swift_version(version))
        for bad in (version.replace(b"Apple Swift",b"Swift"),version.replace(b"apple-macosx",b"unknown-linux"),version+b"extra"):
            with self.assertRaises(ValueError):a.swift_version(bad)
        self.assertEqual(a.held_file_digest(ROOT/a.NATIVE_SOURCE,1024*1024)[0],a.NATIVE_SOURCE_SHA)
        self.assertEqual(a.held_file_digest(ROOT/a.NATIVE_HEADER,1024*1024)[0],a.NATIVE_HEADER_SHA)
        with tempfile.TemporaryDirectory() as td:
            d=pathlib.Path(td);p=d/"file";p.write_text("synthetic");link=d/"alias";link.symlink_to(p)
            with self.assertRaises(ValueError):a.held_file_digest(link,1024)
            with self.assertRaises(ValueError):a.held_file_digest(p,1)
            p.chmod(0o666)
            with self.assertRaises(ValueError):a.held_file_digest(p,1024,root_owned=True)
    def test_compiled_native_fixture_preflight_and_exact_scope(self):
        agent=load("e2e-packaged-macos-agent-session")
        row={"pid":42,"ppid":7,"pgid":42,"startSeconds":"1234","startMicroseconds":"3","executableExact":True,"fixtureSha256":"a"*64,"preflightOnly":True}
        agent.verify_native_preflight(row,42,7,"a"*64)
        for bad in ({**row,"pid":43},{**row,"ppid":8},{**row,"pgid":7},{**row,"startSeconds":"0"},{**row,"startMicroseconds":"1000000"},{**row,"executableExact":False},{**row,"fixtureSha256":"b"*64},{**row,"preflightOnly":False},{**row,"path":"private"}):
            with self.assertRaises(ValueError):agent.verify_native_preflight(bad,42,7,"a"*64)
        m.validate_native_fixture_recovery(m.NATIVE_FIXTURE_RECOVERY)
        for bad in (m.NATIVE_FIXTURE_RECOVERY[:-1],m.NATIVE_FIXTURE_RECOVERY+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_native_fixture_recovery(bad)
        src=(ROOT/"test/e2e/packaged/signed-macos-agent-fixture.swift").read_text()
        self.assertNotIn("URLSession",src);self.assertNotIn("Process()",src)
        self.assertIn("ge_diagnostic_identity",src);self.assertIn("O_EXCL|O_NOFOLLOW",src)
        c=(ROOT/"test/e2e/packaged/signed-macos-agent-kernel.c").read_text()
        self.assertNotIn("same-root-framework-layout",c);self.assertNotIn('"-I"',c)
        self.assertIn('argv[3],"exec"',c)
    def test_child_failed_identity_diagnostic_closed_categories(self):
        agent=load("e2e-packaged-macos-agent-session")
        row={"stage":"initial-kernel-identity","info":True,"pid":True,"parentPid":True,"pgid":True,"uid":True,"start":True,"childImage":"other","parentImage":"exact"}
        self.assertEqual(agent.kernel_child_diagnostic(json.dumps(row).encode()),row)
        for bad in ({**row,"childImage":"exact"},{**row,"childImage":"/private/sensitive/path"},{**row,"parentImage":"same-root-framework-layout"},{**row,"info":1},{**row,"path":"private"}):
            with self.assertRaises(ValueError):agent.kernel_child_diagnostic(json.dumps(bad).encode())
        m.validate_child_recovery(m.CHILD_RECOVERY)
        with self.assertRaises(ValueError):m.validate_child_recovery(m.CHILD_RECOVERY+["src/product.ts"])
if __name__=="__main__":unittest.main()
