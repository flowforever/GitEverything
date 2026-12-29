import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location("native",pathlib.Path(__file__).with_name("e2e-packaged-external-native-proof.py"))
native=importlib.util.module_from_spec(spec);spec.loader.exec_module(native)
pkg=native.pkg

ctx={"source":"a"*40,"head":"a"*40,"run":22,"attempt":3};tree="b"*40
manifest_sha="c"*64

def fixture(platform):
    proof={"platform":platform,"layer":"packaged-updater-signature","outcome":"subchecks-passed","sourceSha":ctx["source"],"sourceTree":tree,"githubRunId":str(ctx["run"]),"githubRunAttempt":ctx["attempt"],"sourceIdentity":{"productEquivalent":True},"platformsVerified":[platform],"releases":[{"version":v,"assets":[{"platform":platform,"payloadSignatureVerified":True,"trustedCommentSignatureVerified":True}]} for v in pkg.VERSIONS]}
    provenance={"scope":pkg.SCOPE,"platform":platform,"context":ctx,"tree":tree,"producer":{"name":pkg.artifact_name(platform,ctx),"jobName":pkg.job_name(platform),"artifactName":pkg.artifact_name(platform,ctx),"conclusion":"success","jobId":33,"artifactId":44},"manifestSha256":manifest_sha}
    manifest={"platform":platform,"context":ctx,"tree":tree,"producerJobId":33}
    return proof,provenance,manifest

class Guard(unittest.TestCase):
    def test_independent_exact_signed_windows_and_mac_transfer_identity(self):
        for p in ("windows","macos"):
            proof,provenance,manifest=fixture(p)
            native.validate_records(p,ctx,tree,proof,provenance,manifest,manifest_sha)
            for changed in ({**provenance,"manifestSha256":"d"*64},{**provenance,"platform":"linux"},{**provenance,"tree":"d"*40},{**provenance,"context":{**ctx,"attempt":1}},{**provenance,"producer":{**provenance["producer"],"conclusion":"failure"}},{**provenance,"producer":{**provenance["producer"],"jobId":55}}):
                with self.assertRaises(ValueError):native.validate_records(p,ctx,tree,proof,changed,manifest,manifest_sha)
            proof["releases"][1]["assets"][0]["payloadSignatureVerified"]=False
            with self.assertRaises(ValueError):native.validate_records(p,ctx,tree,proof,provenance,manifest,manifest_sha)
    def test_reuse_prior_pinned_artifact_and_new_proof(self):
        for p in ("windows","macos"):
            proof,provenance,manifest=fixture(p)
            pin=pkg.PRIOR_PINS[p]
            artifact=pkg.artifact_name(p,pkg.PRIOR_CONTEXT)
            current_digest="e"*64
            provenance.update(reusePolicy=pkg.REUSE_POLICY,producerContext=pkg.PRIOR_CONTEXT,producerTree=pkg.PRIOR_TREE,caseResultsReused=False,consumerSignatureReverified=True,consumerSignatureProofSha256=current_digest,producerSourceIdentitySha256="1"*64,producerSignatureProofSha256="2"*64)
            provenance["producer"]={**pin,"name":artifact,"artifactName":artifact,"jobName":pkg.job_name(p),"conclusion":"success"}
            manifest.update(context=pkg.PRIOR_CONTEXT,tree=pkg.PRIOR_TREE,producerJobId=pin["jobId"],files={"source-identity.json":{"sha256":"1"*64},"updater-signature-verification.json":{"sha256":"2"*64}})
            native.validate_records(p,ctx,tree,proof,provenance,manifest,manifest_sha,current_digest)
            for altered in ({**provenance,"caseResultsReused":True},{**provenance,"consumerSignatureReverified":False},{**provenance,"consumerSignatureProofSha256":"f"*64},{**provenance,"producerContext":ctx},{**provenance,"producer":{**provenance["producer"],"artifactId":999}},{**provenance,"producer":{**provenance["producer"],"jobName":"other"}},{**provenance,"producer":{**provenance["producer"],"artifactName":"other"}}):
                with self.assertRaises(ValueError):native.validate_records(p,ctx,tree,proof,altered,manifest,manifest_sha,current_digest)
            with self.assertRaises(ValueError):native.validate_records(p,ctx,tree,proof,provenance,manifest,manifest_sha)
            old=dict(provenance);old["producer"]=dict(provenance["producer"]);old["producer"].pop("jobName")
            with self.assertRaises((ValueError,KeyError)):native.validate_records(p,ctx,tree,proof,old,manifest,manifest_sha,current_digest)
    def test_distinct_same_run_job_and_artifact_names(self):
        proof,provenance,manifest=fixture("windows")
        native.validate_records("windows",ctx,tree,proof,provenance,manifest,manifest_sha)
        for k,v in (("jobName","other job"),("artifactName","other artifact"),("name","wrong merged identity")):
            bad={**provenance,"producer":{**provenance["producer"],k:v}}
            with self.assertRaises(ValueError):native.validate_records("windows",ctx,tree,proof,bad,manifest,manifest_sha)
    def test_external_process_and_permission_scope_is_explicit(self):
        win=pathlib.Path("scripts/e2e-packaged-windows-ui.ps1").read_text()
        mac=pathlib.Path("test/e2e/packaged/signed-macos-external-ui.swift").read_text()
        launch=pathlib.Path("scripts/e2e-packaged-macos-ui.sh").read_text()
        for marker in ("FromHandle($app.MainWindowHandle)","GetForegroundWindow()","[OwnedSignedWindow]::Owner","$c.ProcessId -in $owners","InvokePattern","Wait-Theme","No"):
            if marker!="No":self.assertIn(marker,win)
        for marker in ("AXIsProcessTrusted()","CGPreflightPostEventAccess()","postToPid(pid)","AXUIElementGetPid","exact foreground","AXUIElementPerformAction"):
            self.assertIn(marker,mac)
        self.assertNotIn("CGRequestPostEventAccess(",mac);self.assertNotIn("AXIsProcessTrustedWithOptions(",mac)
        self.assertNotIn("post(tap:",mac)
        self.assertIn("hdiutil attach",launch);self.assertIn("-readonly",launch);self.assertIn("codesign --verify --deep --strict",launch)
        self.assertIn("blocked-native-permission-or-capability",launch)
        for file in (win,mac,launch):
            for text in ("tauri build","cargo build","WebDriver","__TAURI_INTERNALS__","tccutil","xattr -d"):
                self.assertNotIn(text,file)
    def test_observed_windows_frame_and_mac_editable_focus_corrections(self):
        win=pathlib.Path("scripts/e2e-packaged-windows-ui.ps1").read_text()
        mac=pathlib.Path("test/e2e/packaged/signed-macos-external-ui.swift").read_text()
        launch=pathlib.Path("scripts/e2e-packaged-macos-ui.sh").read_text()
        for marker in ("DwmGetWindowAttribute","SetThreadDpiAwarenessContext","ActualDesktop","VisibleFrame","SetWindowPos($app.MainWindowHandle","window-frame-before.json","window-frame-after.json","Frame-Contained"):
            self.assertIn(marker,win)
        self.assertIn("kAXFocusedUIElementAttribute",mac)
        self.assertIn("noneditable.contains(role)",mac)
        self.assertIn("AXUIElementIsAttributeSettable(target",mac)
        self.assertIn("AXUIElementSetAttributeValue(target",mac)
        self.assertIn("CFEqual(focused,target)",mac)
        self.assertIn("namesNow.contains(label)",mac)
        self.assertNotIn("kAXLinkRole as String",mac)
        self.assertIn("AXUIElementGetPid(focused",mac)
        self.assertIn("virtualKey:48",mac)
        self.assertIn("down.postToPid(pid)",mac)
        self.assertLess(launch.index("focus-noneditable 'Open repository'"),launch.index('key help >"$out/key-help.json"'))
        self.assertLess(launch.index("focus-noneditable 'Light'"),launch.index('key repositories >"$out/key-repositories.json"'))
    def test_actual_signed_retry_observer_and_foreground_scope(self):
        win=pathlib.Path("scripts/e2e-packaged-windows-ui.ps1").read_text()
        mac=pathlib.Path("test/e2e/packaged/signed-macos-external-ui.swift").read_text()
        launch=pathlib.Path("scripts/e2e-packaged-macos-ui.sh").read_text()
        self.assertIn('role=="AXHeading"',mac)
        self.assertIn('=="AXStaticText"',mac)
        self.assertIn('childOwner==pid',mac)
        self.assertIn('!guideHeading || rect.contains(box)',mac)
        self.assertIn("observe 'Welcome to GitEverything' 'help-article'",launch)
        self.assertIn('search control not verified',launch)
        self.assertNotIn("observe 'Search help'",launch)
        self.assertIn('test/e2e/packaged/signed-macos-external-ui.swift',launch)
        self.assertIn('$app.MainWindowHandle -ne $expectedHwnd',win)
        self.assertIn('Owner($expectedHwnd) -ne $app.Id',win)
        self.assertIn('SetForegroundWindow($expectedHwnd)',win)
        self.assertIn('$focusWindowProof.reactivationAttempted -or $step -eq 20',win)
        self.assertIn('foregroundTransitions=$focusWindowProof',win)
        self.assertLess(win.index('$focusWindowProof.afterReactivation='),win.index('if ($app.MainWindowHandle -ne $expectedHwnd)'))
    def test_windows_owned_focus_and_private_webview_cleanup(self):
        win=pathlib.Path("scripts/e2e-packaged-windows-ui.ps1").read_text()
        for marker in ("AutomationElement]::FocusedElement", "HasKeyboardFocus", "$target.SetFocus()", "GetRuntimeId()", "SendWait('{TAB}')", "Focus-Noneditable 'Open repository' 'focus-before-help'", "Focus-Noneditable 'Light' 'focus-before-repositories'", "Wait-OwnWebViewExit", "FileShare]::None", "Exact fixture WebView2 did not release its private data folder"):
            self.assertIn(marker,win)
        self.assertLess(win.index("Focus-Noneditable 'Open repository' 'focus-before-help'"),win.index("  Keys '{F1}'"))
        self.assertLess(win.index("Focus-Noneditable 'Light' 'focus-before-repositories'"),win.index("  Keys '^t'"))
        self.assertLess(win.index("if ($ownsProfile) {Wait-OwnWebViewExit}"),win.index("Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop"))
        self.assertNotIn("Stop-Process -Name msedgewebview2",win)
    def test_distinct_optional_platform_external_lanes(self):
        text=pathlib.Path(".github/workflows/e2e-regression.yml").read_text()
        self.assertIn("needs: [signed-pilot-scope]",text)
        if pkg.dispatch.BRANCH in ("test/e2e-signed-windows-git-core","test/e2e-signed-windows-git-sync"):
            self.assertEqual(text.count("- {platform:"),1)
            scenario="core-git-local-sync" if pkg.dispatch.BRANCH.endswith("git-sync") else "core-index-commit"
            self.assertIn("{platform: windows, runner: windows-2025, cryptography: '50.0.0', scenario: "+scenario+"}",text)
            self.assertIn("max-parallel: 1",text)
            self.assertIn("if: matrix.platform == 'windows' && runner.os == 'Windows'\n        shell: pwsh\n        env:\n          GE_SIGNED_NATIVE_UI: "+scenario+"\n        run: scripts/e2e-packaged-windows-ui.ps1",text)
            self.assertNotIn("platform: macos",text);self.assertNotIn("platform: linux",text);self.assertNotIn("run: python -B scripts/e2e-packaged-macos-open-restart.py",text)
        else:
            self.assertEqual(text.count("- {platform:"),2)
            self.assertIn("{platform: windows, runner: windows-2025, cryptography: '50.0.0', scenario: core-open-restart}",text)
            self.assertIn("{platform: macos, runner: macos-26-intel, cryptography: '48.0.1', scenario: core-open-restart}",text)
            self.assertIn("max-parallel: 2",text)
            self.assertIn("if: matrix.platform == 'windows' && runner.os == 'Windows'\n        shell: pwsh\n        env:\n          GE_SIGNED_NATIVE_UI: core-open-restart\n        run: scripts/e2e-packaged-windows-ui.ps1",text)
            self.assertIn("if: matrix.platform == 'macos' && runner.os == 'macOS'\n        env:\n          GE_SIGNED_NATIVE_UI: core-open-restart\n        run: python -B scripts/e2e-packaged-macos-open-restart.py",text)
        self.assertNotIn("scenario: global-app-external",text)
        self.assertNotIn("scenario: portable-delivery",text)
        self.assertNotIn("scenario: core-open-restart-diagnostic",text)
        self.assertNotIn("\n  baseline-readiness:",text)

if __name__=="__main__":unittest.main()
