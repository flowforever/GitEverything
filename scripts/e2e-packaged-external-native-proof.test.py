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
    def test_job_and_artifact_names_independently_mandatory(self):
        proof,provenance,manifest=fixture("windows")
        for k in ("jobName","artifactName","name"):
            changed={**provenance,"producer":{**provenance["producer"],k:"wrong"}}
            with self.assertRaises(ValueError):native.validate_records("windows",ctx,tree,proof,changed,manifest,manifest_sha)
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
    def test_distinct_optional_platform_external_lanes(self):
        text=pathlib.Path(".github/workflows/e2e-regression.yml").read_text()
        for p,r in (("windows","windows-2025"),("macos","macos-26-intel")):
            self.assertIn(f"{{platform: {p}, runner: {r}, scenario: global-app-external}}",text)
            self.assertIn(f"scripts/e2e-packaged-{p}-ui.",text)
        self.assertNotIn("\n  baseline-readiness:",text)

if __name__=="__main__":unittest.main()
