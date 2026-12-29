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
        g.verify_env(env,d,event);g.verify_env({**env,"GE_DELIVERY_PERF_PLATFORM":"linux"},d,event)
        for ch in ({"RUNNER_OS":"macOS"},{"RUNNER_OS":"macOS","GE_DELIVERY_PERF_PLATFORM":"macos"},{"RUNNER_OS":"Windows","GE_DELIVERY_PERF_PLATFORM":"windows"},{"RUNNER_OS":"macOS","GE_DELIVERY_PERF_PLATFORM":"linux"},{"GITHUB_REPOSITORY_ID":"2"},{"GITHUB_REF":d.HISTORICAL_REF},{"GE_DELIVERY_PERF_PLATFORM":"windows"}):
            with self.assertRaises(ValueError):g.verify_env({**env,**ch},d,event)
    def test_exact_path_scope(self):
        names=list(g.PINS)+[g.SELF];g.validate_paths(names)
        for x in (names[:-1],names+[names[0]],names+["src/product.ts"]):
            with self.assertRaises(ValueError):g.validate_paths(x)
    def test_workflow_exact_scoped_route(self):
        w=(P(__file__).resolve().parent.parent/".github/workflows/e2e-regression.yml").read_text()
        g.validate_workflow(w)
        for x in (w.replace("--network none","--network host"),w.replace("download-prior","download"),w+"\\n  schedule:\\n",w.replace("max-parallel: 1","max-parallel: 2"),w.replace("--init ",""),w.replace("historical-performance-single","historical-performance-pair"),w.replace("python3 -B /perf-pair.py","pnpm build")):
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
    def test_categorical_group_stat(self):
        # comm deliberately contains close-parenthesis and secret-like text;
        # output contains only kernel numeric identities and state.
        def row(state="Z",pgid=42,session=42):
            return "51 (discard me ) path /tmp/private) "+" ".join([state,"1",str(pgid),str(session),*(["0"]*15),"900","0","0"])
        self.assertEqual(p.process_group_stat(51,row(),42),{"pid":51,"ppid":1,"startTicks":900,"state":"Z"});self.assertIsNone(p.process_group_stat(51,row(pgid=41),42))
        for bad in (row(session=43),row(state="?"),row().replace("900","0"),row().replace("51 (","52 (")):
            with self.assertRaises(ValueError):p.process_group_stat(51,bad,42)
    def test_single_mode(self):
        import unittest.mock,os
        with unittest.mock.patch.dict(os.environ,{"GE_UI_CASE":"historical-performance-single"}):self.assertEqual(p.sample_mode(),("0.15.110",))
        with unittest.mock.patch.dict(os.environ,{"GE_UI_CASE":"historical-performance-pair"}):
            with self.assertRaises(ValueError):p.sample_mode()
    def test_exact_cleanup_never_kills_after_retired_leader(self):
        import os,signal,subprocess,unittest.mock as mock
        proc=mock.Mock(pid=42);proc.poll.return_value=None
        proc.wait.side_effect=lambda *a,**k:setattr(proc.poll,"return_value",0)
        exact={"start":77,"ppid":os.getpid(),"pgid":42,"session":42}
        with mock.patch.object(p,"proc",return_value=exact),mock.patch.object(p.os,"killpg") as sig:
            p.cleanup_live_leader(proc,77);sig.assert_called_once_with(42,signal.SIGTERM)
        # Leader is gone but group still has a synthetic zombie: the helper
        # performs no KILL and strict group absence is still checked by caller.
        with mock.patch.object(p.os,"killpg") as sig:
            p.cleanup_live_leader(proc,77);sig.assert_not_called()
        proc.poll.return_value=None;proc.wait.side_effect=subprocess.TimeoutExpired('fixture',5)
        with mock.patch.object(p,"proc",side_effect=[exact,{**exact,"start":78}]),mock.patch.object(p.os,"killpg") as sig:
            with self.assertRaises(ValueError):p.cleanup_live_leader(proc,77)
            sig.assert_called_once_with(42,signal.SIGTERM)
    def test_sample_success_and_dual_failure_preserve_primary_repo(self):
        # Execute the Python orchestration with inert stand-ins, not app/UI proof.
        import contextlib,json,os,tempfile,unittest.mock as mock
        with tempfile.TemporaryDirectory(prefix="perf-unit-") as tmp:
            root=P(tmp);out=root/"evidence";out.mkdir();repo=root/"FixtureRepo";repo.mkdir();base={"FixtureRepo":{"git":"snapshot"},p.REPO_NAMES[-1]:{"git":"other-snapshot"}}
            app=P("/tmp/ge-packaged-ui.Abc123/release/squashfs-root/AppRun")
            def setup(root,home):
                profile=home/"profile";profile.mkdir();(profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"name":n,"path":str(root/n)} for n in p.REPO_NAMES]}}));return {},profile
            def snapshot(gitroot,env):self.assertIn(gitroot,(repo,root/p.REPO_NAMES[-1]));return base[gitroot.name]
            def make_process():
                proc=mock.Mock(pid=42);proc.poll.return_value=None;return proc
            def common(stack,proc,fail=False):
                life=mock.Mock();life.absent.return_value=True;life.request_normal_close.return_value={};life.wait_clean_exit.side_effect=lambda *a:(setattr(proc.poll,"return_value",0) or {"exit":0});life.cleanup_owned.side_effect=lambda *a:setattr(proc.poll,"return_value",0)
                drv=mock.Mock();driver=mock.Mock(ExternalUIDriver=mock.Mock(return_value=drv));core=mock.Mock();core.ENTRY=set();core.BUTTON=set();ui=core.CoreAX.return_value;ui._wait.return_value=types.SimpleNamespace(states={"CHECKED":False});ui.events=[]
                if fail:driver.ExternalUIDriver.side_effect=ValueError("first exact synthetic error")
                attrs={"OUT":out,"setup_env":setup,"git_snapshot":snapshot,"proc":lambda pid:{"start":77,"ppid":os.getpid(),"pgid":42,"session":42},"wait":lambda *a:(9,app),"owned_tree":lambda *a:{"rows":[],"timeNs":1},"idle_metrics":lambda *a:{},"digest":lambda *a:"fixture", "group_roster":mock.Mock(side_effect=RuntimeError("second exact synthetic cleanup error")) if fail else lambda *a:[]}
                for k,v in attrs.items():stack.enter_context(mock.patch.object(p,k,v))
                stack.enter_context(mock.patch.object(p,"focused_filter_census",return_value={"exactFocusedCount":1,"nodes":[],"textNodes":[],"readOnly":True}))
                stack.enter_context(mock.patch.object(p,"exact_filter_readback",return_value=True))
                stack.enter_context(mock.patch.object(p,"exact_focused_filter_readback",return_value=True))
                stack.enter_context(mock.patch.object(p,"exact_singleton_option",return_value={"visibleOptions":1,"exactExpectedOptions":1,"readOnly":True}))
                stack.enter_context(mock.patch.object(p.subprocess,"Popen",return_value=proc));stack.enter_context(mock.patch.object(p.subprocess,"run",return_value=mock.Mock(returncode=0)));stack.enter_context(mock.patch.object(p.time,"sleep",return_value=None));stack.enter_context(mock.patch.dict(os.environ,{},clear=False))
                return life,driver,core
            with contextlib.ExitStack() as st:
                proc=make_process();life,driver,core=common(st,proc)
                v=p.run_sample(root,p.VERSIONS[0],app,"pinned",0,base,100,4096,driver,mock.Mock(),core,life);self.assertEqual(v['normalClose']['exit'],0)
                receipt=json.loads((out/"perf001-00-0.15.110/sample-process-group.json").read_text());self.assertIsNone(receipt['primaryException']);self.assertTrue(receipt['groupAbsent'])
            with contextlib.ExitStack() as st:
                proc=make_process();life,driver,core=common(st,proc,True)
                with self.assertRaises(BaseExceptionGroup) as ex:p.run_sample(root,p.VERSIONS[0],app,"pinned",1,base,100,4096,driver,mock.Mock(),core,life)
                self.assertEqual([str(x) for x in ex.exception.exceptions],["first exact synthetic error","second exact synthetic cleanup error"])
                receipt=json.loads((out/"perf001-01-0.15.110/sample-process-group.json").read_text());self.assertEqual(receipt['primaryException'],'ValueError');self.assertEqual(receipt['cleanupException'],'RuntimeError');self.assertTrue((root/"profile-01-0.15.110").is_dir())
    def test_source_bound_list_grid_unique_search(self):
        root=P('/tmp/ge-signed-perf-pair.Ab123456')
        self.assertEqual(p.source_repo_option('0.15.110',root/'FixtureRepo'),'repo-list-_tmp_ge-signed-perf-pair_Ab123456_FixtureRepo');self.assertEqual(p.source_repo_option('0.15.111',root/'FixtureRepo'),'repo-grid-%2Ftmp%2Fge-signed-perf-pair.Ab123456%2FFixtureRepo');
        for version in p.VERSIONS:
            self.assertEqual(p.exact_search_roster(root,version,p.REPO_NAMES[-1]),p.source_repo_option(version,root/p.REPO_NAMES[-1]));self.assertEqual(p.exact_search_roster(root,version,'FixtureRepo'),p.source_repo_option(version,root/'FixtureRepo'))
        with self.assertRaises(ValueError):p.source_repo_option('0.15.109',root/'FixtureRepo')
        with self.assertRaises(ValueError):p.exact_search_roster(root,'0.15.110','Fixture')
        text=P(p.__file__).read_text();self.assertLess(text.index('filter_repo(text)\n            area='),text.index('repo_ready=time.monotonic_ns()'));self.assertIn('ui._active_repo()',text)
    def test_version_runtime_guard(self):
        q=P(p.__file__).read_text()
        self.assertIn('version_root=app.parent.parent.parent',q)
        self.assertIn('os.environ["GE_UI_ROOT"]=str(version_root)',q)
        self.assertIn('runtime=payloads(root,runtime_roots,versions)',q)
        self.assertIn('runtime_roots.append(version_root)',q)
        self.assertIn('lifecycle.absent(x["pid"])',q)
        self.assertIn("if sample_clean:safe_remove(home,root)",q)
        self.assertLess(q.index("sample_clean=True"),q.index("if sample_clean:safe_remove(home,root)"))
        self.assertNotIn("click_text",q)
    def test_exact_native_search_keys_no_generic_input(self):
        self.assertEqual(p.search_keysyms("FixtureRepo"),("shift+f","i","x","t","u","r","e","shift+r","e","p","o"))
        self.assertEqual(p.search_keysyms(p.REPO_NAMES[-1])[-3:],("1","0","3"))
        for value in ("Fixture","FixtureRepo;rm","fixtureRepo","FixturePerfRepo104"):
            with self.assertRaises(ValueError):p.search_keysyms(value)
        source=P(p.__file__).read_text()
        self.assertIn('d.keys(*keys)',source);self.assertNotIn('d.type_text(text)',source)
        self.assertIn('focused_filter_census(ui,core,text)',source)
        self.assertIn('value=text)',source)
    def test_post_input_blur_expected_text_strict_projection(self):
        row={"role":"combo box","exactName":True,"editable":True,"enabled":True,"sensitive":True,"visible":True,"showing":True,"webkit":True,"declaredCombo":True,"inputTag":True,"focused":False,"textClass":"expected"}
        census={"readOnly":True,"nodes":[{**row,"textClass":"unavailable-or-empty"}],"textNodes":[row]}
        self.assertTrue(p.exact_filter_readback(census))
        self.assertTrue(p.exact_filter_readback({**census,"nodes":[{**census["nodes"][0],"focused":True}],"textNodes":[{**row,"focused":True}]}))
        for k,v in (("textClass","other"),("role","entry"),("exactName",False),("editable",False),("enabled",False),("visible",False),("webkit",False),("inputTag",False),("declaredCombo",False)):
            with self.assertRaises(ValueError):p.exact_filter_readback({**census,"textNodes":[{**row,k:v}]})
        for x in ({**census,"textNodes":[]},{**census,"nodes":census["nodes"]*2},{**census,"readOnly":False}):
            with self.assertRaises(ValueError):p.exact_filter_readback(x)
    def test_source_registered_second_focus_requires_exact_prior_and_native_focus(self):
        import tempfile,json
        from unittest.mock import Mock,patch
        row={"role":"combo box","exactName":True,"editable":True,"enabled":True,"sensitive":True,"visible":True,"showing":True,"webkit":True,"declaredCombo":True,"inputTag":True,"focused":False,"textClass":"expected"}
        before={"exactFocusedCount":0,"readOnly":True,"nodes":[{**row,"textClass":"unavailable-or-empty"}],"textNodes":[row]}
        after={**before,"exactFocusedCount":1,"nodes":[{**before["nodes"][0],"focused":True}],"textNodes":[{**row,"focused":True}]}
        self.assertTrue(p.exact_focused_filter_readback(after))
        for bad in (before,{**after,"exactFocusedCount":2},{**after,"textNodes":[{**after["textNodes"][0],"textClass":"other"}]},{**after,"nodes":[{**after["nodes"][0],"focused":False}]}):
            with self.assertRaises(ValueError):p.exact_focused_filter_readback(bad)
        with tempfile.TemporaryDirectory() as td:
            profile=P(td).resolve();settings=profile/"settings.json";settings.write_text(json.dumps({"settings":{}}))
            def attempt(censuses,ok,action):
                ui=Mock();core=Mock();core.ENTRY=set();d=Mock();receipt={}
                with patch.object(p,"focused_filter_census",side_effect=censuses):
                    if ok:self.assertEqual(p.reacquire_repository_filter(ui,core,d,profile,receipt),after)
                    else:
                        with self.assertRaises(ValueError):p.reacquire_repository_filter(ui,core,d,profile,receipt)
                self.assertEqual(receipt["focusReacquire"]["actionSent"],action)
                if action:d.keys.assert_called_once_with("ctrl+f");ui.expect_repositories_surface.assert_called_once()
                else:d.keys.assert_not_called()
            attempt([before,after],True,True)
            attempt([before,before],False,True)
            attempt([{**before,"textNodes":[{**row,"textClass":"other"}]}],False,False)
            settings.write_text(json.dumps({"settings":{"hotkeys":{"focus-filter":"alt+f"}}}))
            attempt([],False,False)
            settings.write_text(json.dumps({"settings":{"hotkeys":{}}}));self.assertTrue(p.default_filter_shortcut(profile))
        source=P(p.__file__).read_text()
        self.assertEqual(source.count('d.keys("ctrl+f")'),1)
        self.assertIn('receipt["before"]=reacquire_repository_filter',source)
        self.assertIn('exact_focused_filter_readback(receipt["afterSelect"])',source)
    def test_exact_singleton_option_requires_same_owned_identity(self):
        from types import SimpleNamespace
        from unittest.mock import Mock
        ui=Mock();core=Mock();a=SimpleNamespace(role="option",attrs={"computed-role":"option"});b=SimpleNamespace(role="option",attrs={"computed-role":"option","other":True})
        core.eligible.return_value=True;core.ancestry_has.return_value=True;core.id_matches.return_value=[a]
        ui.ax.scan.return_value=[a]
        self.assertEqual(p.exact_singleton_option(ui,core,(0,0,10,10),"fixture"),{"visibleOptions":1,"exactExpectedOptions":1,"readOnly":True})
        for nodes,matched in (([a,b],[a]),([a],[b]),([a],[])):
            ui.ax.scan.return_value=nodes;core.id_matches.return_value=matched
            with self.assertRaises(ValueError):p.exact_singleton_option(ui,core,(0,0,10,10),"fixture")
if __name__=="__main__":unittest.main()
