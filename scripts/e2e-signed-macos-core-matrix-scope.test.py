"""Exact grouped matrix source/dispatch, no application or native launch."""
import importlib.util,json,pathlib,unittest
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
    def test_exact_read_only_diagnostic_route(self):
        body=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        self.assertIn('["restart-process","window","ready","quit","retired"].contains(operation)',body)
        self.assertIn('env["GE_MAC_OWNER_DIAGNOSTIC"]=="1"',body)
        self.assertIn('env["GE_MAC_INDEX_ACTION_ONLY"]==nil',body)
        self.assertIn('attachmentProved=false',body)
        driver=(ROOT/"scripts/e2e-packaged-macos-owner-diagnostic.py").read_text()
        self.assertIn('GE_MAC_OWNER_DIAGNOSTIC="1"',driver)
        self.assertIn('outcome":"diagnostic-only","checks":[]',driver)
        self.assertIn('foreignAttachmentProved":False',driver)
        self.assertNotIn('verify.verify_receipts(out)',driver)
        for op in ('index-stage','index-unstage','index-title','index-commit','restart-repositories','restart-grid','restart-selected'):
            self.assertNotIn('"'+op+'"',driver)
        workflow=(ROOT/".github/workflows/e2e-regression.yml").read_text()
        self.assertEqual(workflow.count("- {scenario:"),1)
        self.assertEqual(workflow.count("run: python -B scripts/e2e-packaged-macos-owner-diagnostic.py"),1)
        self.assertNotIn("GE_MAC_INDEX_ACTION_ONLY:",workflow)
        self.assertNotIn("GLAB_ARCHIVE",workflow)
        self.assertNotRegex(workflow,r'cargo build|pnpm build|tauri build|pull_request:|schedule:')
    def test_exact_rejection_categorical_parser(self):
        driver=load("e2e-packaged-macos-owner-diagnostic")
        prefix="Blocked signed DMG delivery: AX_OWNER_REJECT "
        suffix=" parentContained=true status=0 observedPid=123 expectedPid=456 depth=2 admittedParentRole=AXGroup visited=6 prunedChrome=3"
        detailed="foreignKernel=stable-same-user parentClass=launchd pathClass=other appleWebContent=true signatureClass=extensionkit-standard startRelation=after attachmentProved=false"
        row=driver.rejection_categories(prefix+detailed+suffix,456)
        self.assertTrue(row["appleWebContent"]);self.assertFalse(row["attachmentProved"])
        self.assertIsNone(driver.rejection_categories(prefix+"foreignKernel=changed"+suffix,456)["signatureClass"])
        for bad in (detailed.replace("extensionkit-standard","evil"),detailed.replace("attachmentProved=false","attachmentProved=true"),detailed.replace("appleWebContent=true","appleWebContent=false"),detailed.replace("pathClass=other","pathClass=/Users/private"),"foreignKernel=stable-same-user",detailed+" extra=private"):
            with self.assertRaises(ValueError):driver.rejection_categories(prefix+bad+suffix,456)
        with self.assertRaises(ValueError):driver.rejection_categories(prefix+detailed+suffix,457)
        with self.assertRaises(ValueError):driver.rejection_categories(prefix+detailed+suffix.replace("depth=2","depth=3"),456)
    def test_typed_source_categories_and_no_stderr_interpretation(self):
        driver=load("e2e-packaged-macos-owner-diagnostic")
        base={"schemaVersion":1,"category":"owner-window-before","attachmentProved":False,"readOnly":True}
        self.assertEqual(driver.typed_failure(json.dumps(base).encode(),b"unretained arbitrary private framework line",1,456),{"failureCategory":"owner-window-before"})
        for patch in ({"category":"foreign"},{"category":[]},{"schemaVersion":True},{"attachmentProved":True},{"raw":"private"}):
            with self.assertRaises(ValueError):driver.typed_failure(json.dumps(dict(base,**patch)).encode(),b"",1,456)
        with self.assertRaises(ValueError):driver.typed_failure(b"private stdout",b"",1,456)
        with self.assertRaises(ValueError):driver.typed_failure(json.dumps(base).encode(),b"",0,456)
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        for cat in ("owner-window-before","owner-window-after","owner-parent-after","ax-root-owner","ax-root-geometry","repositories-control"):
            self.assertIn('"'+cat+'"',swift)
        self.assertIn('typedDiagnosticFailure("owner-rejection"',swift)
    def test_exact_failure_only_parent(self):
        self.assertEqual(m.PREVIOUS_GROUP,"3c8237afc90646bdcd1e1643ced12a0baa74d9cb")
        self.assertEqual(m.ORIGINAL_GROUP,"270abf1cb8b3bd14adf97f8d8746b29f73efc206")
        m.validate_recovery(m.RECOVERY)
        for bad in (m.RECOVERY[:-1],m.RECOVERY+[m.RECOVERY[0]],m.RECOVERY+["src/product.ts"]):
            with self.assertRaises(ValueError):m.validate_recovery(bad)
    def test_exact_prior_immutable_not_current(self):
        ctx=d.PRIOR_CONTEXT
        run={"id":ctx["run"],"run_attempt":ctx["attempt"],"repository":{"id":d.REPO_ID},"event":"workflow_dispatch","head_branch":d.HISTORICAL_BRANCH,"path":d.WORKFLOW,"head_sha":ctx["source"]}
        commit={"sha":ctx["source"],"tree":{"sha":d.PRIOR_TREE}}
        d.validate_prior_dispatch_run(run,commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_dispatch_run(run,commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_prior_dispatch_run({**run,"head_branch":d.BRANCH},commit,ctx,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,{**ctx,"ref":d.REF},d.PRIOR_TREE)
if __name__=="__main__":unittest.main()
