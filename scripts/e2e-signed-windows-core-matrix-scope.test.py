"""Exact grouped three-scenario source route, no native execution."""
import importlib.util,pathlib,re,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
m=load("e2e-signed-windows-core-matrix-scope");d=load("e2e-packaged-pilot-dispatch")
class Tests(unittest.TestCase):
    def test_exact_scenario_and_environment(self):
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_REPOSITORY_ID":str(d.REPO_ID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"9","GITHUB_RUN_ATTEMPT":"1","RUNNER_OS":"Linux"}
        event={"ref":d.BRANCH,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
        m.verify_env(env,d,event)
        for lane in m.SCENARIOS:m.verify_env({**env,"RUNNER_OS":"Windows","GE_WIN_MATRIX_SCENARIO":lane},d,event)
        for changes in ({"RUNNER_OS":"Windows"},{"RUNNER_OS":"Windows","GE_WIN_MATRIX_SCENARIO":"foreign"},{"RUNNER_OS":"Windows","GE_WIN_MATRIX_SCENARIO":"core-worktree-repo"},{"GE_WIN_MATRIX_SCENARIO":"core-agent-session"},{"GE_SIGNED_NATIVE_UI":"core-agent-session"},{"GITHUB_REPOSITORY_ID":"1"},{"GITHUB_REF":d.HISTORICAL_REF}):
            with self.assertRaises(ValueError):m.verify_env({**env,**changes},d,event)
    def test_exact_file_scope(self):
        paths=list(m.PINS)+[m.SELF];m.validate_paths(paths)
        for bad in (paths[:-1],paths+[paths[0]],paths+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_paths(bad)
    def test_exact_failure_only_recovery(self):
        self.assertEqual(m.PREVIOUS_GROUP,"9bd33809e4627bb8c410c8f06a96d9363429800f")
        self.assertEqual(m.V2_GROUP,"ac1b8959baabb79b056101d26025bb1e910249f2")
        self.assertEqual(m.ORIGINAL_GROUP,"78e514b537af82cb138367b7b47f9eb316ecb926")
        m.validate_recovery(m.RECOVERY)
        self.assertEqual(m.V4_GROUP,"2559cdeffdd794dfb0de5bacf937e28f67a40d48")
        self.assertEqual(len(m.DIAGNOSTIC_RECOVERY),7)
        self.assertEqual(len(m.AGENT_RECOVERY),10)
        self.assertEqual(len(m.COMPOSER_RECOVERY),5)
        self.assertEqual(len(m.CREATION_RECOVERY),5)
        self.assertEqual(m.COMPOSER_PARENT,"c8514ac53998cda8ab67c85e80751cdafa9f968f")
        self.assertEqual(m.AGENT_PARENT,"c29a682e6cd109860337415773490ee91fe93309")
        self.assertEqual(m.SCENARIOS,("core-agent-session",))
        for bad in (m.RECOVERY[:-1],m.RECOVERY+[m.RECOVERY[0]],m.RECOVERY+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_recovery(bad)
    def test_exact_prior_immutable_not_current(self):
        ctx=d.PRIOR_CONTEXT
        run={"id":ctx["run"],"run_attempt":ctx["attempt"],"repository":{"id":d.REPO_ID},"event":"workflow_dispatch","head_branch":d.HISTORICAL_BRANCH,"path":d.WORKFLOW,"head_sha":ctx["source"]}
        commit={"sha":ctx["source"],"tree":{"sha":d.PRIOR_TREE}}
        d.validate_prior_dispatch_run(run,commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_dispatch_run(run,commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_prior_dispatch_run({**run,"head_branch":d.BRANCH},commit,ctx,d.PRIOR_TREE)
    def test_exact_grouped_native_mode_and_stage_rosters(self):
        body=(ROOT/"scripts/e2e-packaged-windows-ui.ps1").read_text()
        gate=body.split("python -B scripts/e2e-packaged-external-native-proof.py",1)[0]
        self.assertIn("$env:GE_WIN_MATRIX_SCENARIO -cne $env:GE_SIGNED_NATIVE_UI",gate)
        self.assertIn("$env:GE_SIGNED_NATIVE_UI -cne 'core-agent-session'",gate)
        stages=body.split("function Restart-WindowRoster",1)[1].split("$desktop=Frame-Record",1)[0]
        for forbidden in ("pre-duplicate","index-staged-owner","duplicate-poll-primary"):
            self.assertNotIn(forbidden,stages)
        for label in ("wt-alpha-open","wt-beta-selected","mr-native-owner","agent-tools","agent-agent-menu","agent-first-send","agent-resume-send","agent-child-0","agent-child-1"):
            self.assertIn("'"+label+"'",stages)
        workflow=(ROOT/".github/workflows/e2e-regression.yml").read_text()
        self.assertIn("fail-fast: false",workflow);self.assertIn("max-parallel: 1",workflow)
        self.assertEqual(workflow.count("run: scripts/e2e-packaged-windows-ui.ps1"),1)
        self.assertEqual(workflow.count("download-prior windows"),1)
        self.assertNotIn("scenario: core-mr-review-diff",workflow)
        self.assertNotIn("scenario: core-worktree-repo",workflow)
        self.assertNotRegex(workflow,r"tauri build|cargo build|pnpm build|pull_request:|schedule:")
        cleanup=body.split("}elseif($worktreeMode){",1)[1].split("}else{",1)[0]
        for marker in ("$app.SafeHandle","$app.Kill()","Worktree process absence not established","Worktree WebView release not established","Worktree post-uninstall absence not established","unsafe destructive cleanup withheld"):
            self.assertIn(marker,cleanup)
if __name__=="__main__":unittest.main()
