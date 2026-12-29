"""Exact grouped matrix source/dispatch, no application or native launch."""
import importlib.util,pathlib,unittest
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
        for changes in ({"RUNNER_OS":"macOS"},{"RUNNER_OS":"macOS","GE_MAC_MATRIX_SCENARIO":"foreign"},{"GE_MAC_MATRIX_SCENARIO":"core-agent-session"},{"GE_MAC_AGENT_ONLY":"1"},{"GITHUB_REPOSITORY_ID":"1"},{"GITHUB_REF":d.HISTORICAL_REF}):
            with self.assertRaises(ValueError):m.verify_env({**env,**changes},d,event)
    def test_exact_file_scope(self):
        paths=list(m.PINS)+[m.SELF];m.validate_paths(paths)
        for bad in (paths[:-1],paths+[paths[0]],paths+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_paths(bad)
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
if __name__=="__main__":unittest.main()
