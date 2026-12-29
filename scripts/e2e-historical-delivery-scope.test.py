"""Offline exact guard and performance arithmetic. No app/third-party launch."""
import copy,importlib.util,pathlib,sys,types,unittest
P=pathlib.Path
def load(name):
    path=P(__file__).with_name(name+".py");s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);sys.modules[name]=m;s.loader.exec_module(m);return m
g=load("e2e-historical-delivery-scope");d=load("e2e-packaged-pilot-dispatch");p=load("e2e-historical-performance-pair")
class Tests(unittest.TestCase):
    def test_exact_host_lane(self):
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_REPOSITORY_ID":str(d.REPO_ID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"9","GITHUB_RUN_ATTEMPT":"1","RUNNER_OS":"Linux"}
        event={"ref":d.BRANCH,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
        g.verify_env(env,d,event);g.verify_env({**env,"GE_DELIVERY_PERF_PLATFORM":"linux"},d,event);g.verify_env({**env,"RUNNER_OS":"macOS","GE_DELIVERY_PERF_PLATFORM":"macos"},d,event)
        for ch in ({"RUNNER_OS":"macOS"},{"RUNNER_OS":"Windows","GE_DELIVERY_PERF_PLATFORM":"windows"},{"RUNNER_OS":"macOS","GE_DELIVERY_PERF_PLATFORM":"linux"},{"GITHUB_REPOSITORY_ID":"2"},{"GITHUB_REF":d.HISTORICAL_REF},{"GE_DELIVERY_PERF_PLATFORM":"windows"}):
            with self.assertRaises(ValueError):g.verify_env({**env,**ch},d,event)
    def test_exact_path_scope(self):
        names=list(g.PINS)+[g.SELF];g.validate_paths(names)
        for x in (names[:-1],names+[names[0]],names+["src/product.ts"]):
            with self.assertRaises(ValueError):g.validate_paths(x)
    def test_workflow_exact_scoped_route(self):
        w=(P(__file__).resolve().parent.parent/".github/workflows/e2e-regression.yml").read_text()
        g.validate_workflow(w)
        for x in (w.replace("--network none","--network host"),w.replace("download-prior","download"),w+"\\n  schedule:\\n",w.replace("max-parallel: 2","max-parallel: 1"),w.replace("python3 -B /perf-pair.py","pnpm build")):
            with self.assertRaises(ValueError):g.validate_workflow(x)
    def test_owned_idle_math(self):
        row={"pid":12,"start":42,"exe":"/fixture","ppid":1,"pgid":12,"session":12,"uid":[0]*4,"cpuTicks":10,"rssPages":11}
        a={"timeNs":100,"rows":[row]};b={"timeNs":5000000100,"rows":[{**row,"cpuTicks":15,"rssPages":13}]}
        self.assertEqual(p.idle_metrics(a,b,100,4096),{"idleMs":5000.0,"idleCpuSeconds":.05,"peakSampledRssBytes":53248,"descendantCount":1})
        for bad in ({**b,"rows":[{**b["rows"][0],"pid":13}]},{**b,"rows":[{**b["rows"][0],"start":41}]},{**b,"rows":[{**b["rows"][0],"cpuTicks":2}]},{**b,"rows":[b["rows"][0],b["rows"][0]]},{**b,"timeNs":4}):
            with self.assertRaises(ValueError):p.idle_metrics(a,bad,100,4096)
    def test_exact_sample_roster(self):
        rows=[]
        for i in range(p.SAMPLES):
            for v in (p.VERSIONS if i%2==0 else reversed(p.VERSIONS)):
                rows.append({"version":v,"sample":i,"timesNs":{k:(j+1)*1000000 for j,k in enumerate(("start","visible","ready","repoReady","filesReady"))},"profileRepos":104,"dirtyFiles":104,"normalClose":{"exit":0},"metrics":{"idleCpuSeconds":.05,"peakSampledRssBytes":100}})
        r=p.summarize(rows);self.assertEqual(r[p.VERSIONS[0]]["processColdToVisibleMs"],{"p50":1.0,"p95":1.0,"samples":20})
        for bad in (rows[:-1],rows+[rows[-1]], [{**rows[0],"sample":99}]+rows[1:],[{**rows[0],"profileRepos":103}]+rows[1:]):
            with self.assertRaises(ValueError):p.summarize(bad)
    def test_real_local_git_ref_and_common_roster(self):
        import os,subprocess,tempfile
        with tempfile.TemporaryDirectory() as tmp:
            root=P(tmp);repo=root/"main";repo.mkdir();config=root/"gitconfig";config.touch()
            env={**os.environ,"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":str(config),"GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0"}
            for k in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS"):env.pop(k,None)
            def git(*a):subprocess.run(["git","-C",str(repo),*a],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
            git("init","-b","main");(repo/"fixture.txt").write_text("fixture\n");git("add","--","fixture.txt");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-m","baseline")
            original=p.git_snapshot(repo,env);self.assertEqual(original["common"],str(repo/".git"));self.assertEqual(original["refs"],"refs/heads/main "+original["head"])
            git("update-ref","refs/tags/unexpected",original["head"]);tagged=p.git_snapshot(repo,env);self.assertNotEqual(tagged["refs"],original["refs"]);self.assertEqual(tagged["worktrees"],original["worktrees"])
            git("update-ref","-d","refs/tags/unexpected");git("worktree","add","-b","unrelated",str(root/"linked"));linked=p.git_snapshot(repo,env);self.assertNotEqual(linked["refs"],original["refs"]);self.assertNotEqual(linked["worktrees"],original["worktrees"])
    def test_version_runtime_guard(self):
        q=P(p.__file__).read_text()
        self.assertIn('version_root=app.parent.parent.parent',q)
        self.assertIn('os.environ["GE_UI_ROOT"]=str(version_root)',q)
        self.assertIn('runtime=payloads(root,runtime_roots)',q)
        self.assertIn('runtime_roots.append(version_root)',q)
        self.assertIn('lifecycle.absent(x["pid"])',q)
        self.assertIn("if sample_clean:safe_remove(home,root)",q)
        self.assertLess(q.index("sample_clean=True"),q.index("if sample_clean:safe_remove(home,root)"))
        self.assertNotIn("click_text",q)
if __name__=="__main__":unittest.main()
