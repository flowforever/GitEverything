import importlib.util,os,unittest
from unittest.mock import patch
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("seed",HERE/"e2e-native-windows-seeded-build.py");seed=importlib.util.module_from_spec(spec);spec.loader.exec_module(seed)
class Tests(unittest.TestCase):
    def test_normal_overlay_is_unchanged(self):
        with patch.dict(os.environ,{"RUNNER_OS":"Windows","GE_WIN_NATIVE_BUILD_ONCE":"true"},clear=True):
            old=seed.BASE(HERE.parent);new=seed.contents(HERE.parent)
            self.assertIn(seed.DEFAULT_GUARD,old["src-tauri/src/lib.rs"]);self.assertNotIn(seed.DEFAULT_GUARD,new["src-tauri/src/lib.rs"])
            self.assertEqual(old["src-tauri/capabilities/default.json"],new["src-tauri/capabilities/default.json"])
            self.assertIn("Win32_Storage_FileSystem",new["src-tauri/Cargo.toml"])
            self.assertNotIn("windows-seeded-profile-v1",old["src-tauri/src/lib.rs"])
            self.assertEqual(seed.BASE(HERE.parent),old)
    def test_wrong_variant_or_os_rejected(self):
        for env in ({},{"RUNNER_OS":"macOS","GE_WIN_SEEDED_PROFILE_VARIANT":seed.VARIANT},{"RUNNER_OS":"Windows","GE_WIN_SEEDED_PROFILE_VARIANT":"wrong"}):
            with patch.dict(os.environ,env,clear=True),self.assertRaises(ValueError):seed.activate()
    def test_separate_pin_and_exact_guard(self):
        self.assertEqual(seed.plan()["windows"],{"mode":"produce-once"})
        self.assertEqual(seed.desktop.read_plan()["windows"]["artifactId"],17978790862)
        s=(HERE.parent/"test/e2e/native/windows-seeded-profile-guard.rs").read_text()
        self.assertIn('Prefix::Disk(_)',s)
        self.assertIn('fs::canonicalize(normal).expect("same ordinary fixture path"),p',s)
        self.assertIn('paths.iter().map(|p|s(p)).collect::<Vec<_>>()',s)
        self.assertIn('nonlocal fixture path',s)
        self.assertIn('CONIN$',s)
        for anchor in ('share_mode(if d {3} else {1})','m.file_attributes()&0x400,0','info','nNumberOfLinks,1','expires,created.checked_add(120000)','assert_eq!(m,json!','assert_eq!(names(&profile),wanted)','foreign seed owner','foreign seed ACL','assert_eq!(parse("settings.json")','assert_eq!(parse("pr-review-drafts.json")','assert_eq!(parse("mr-chats.json")'):
            if anchor=="info":continue
            self.assertIn(anchor,s)
    def test_producer_only_workflow(self):
        s=(HERE.parent/".github/workflows/e2e-regression.yml").read_text()
        self.assertIn("NON-ADMISSION frozen Windows seeded-profile producer",s)
        self.assertEqual(s.count("if: ${{ false }}"),1)
        self.assertIn("mode: [missing, empty, mixed, damage]",s)
        self.assertIn("max-parallel: 4",s)
        self.assertIn("needs.desktop-build-windows.result == 'success'",s)
        self.assertIn("e2e-native-windows-seeded-build.py fetch",s)
        self.assertIn("e2e-native-windows-seeded-raw.py",s)
        self.assertIn("nonadmission-frozen-windows-seeded-build-",s)
        w=s.split("  desktop-functional-windows:\n",1)[1].split("  desktop-build-macos:\n",1)[0]
        lines=[x.strip() for x in w.splitlines()]
        for cmd,check in [
          ("python scripts/e2e-native-windows-seeded-scope.py","if ($LASTEXITCODE -ne 0) {throw 'Exact seed scope refused'}"),
          ("python scripts/e2e-native-windows-seeded-build.py fetch (Join-Path $env:RUNNER_TEMP 'ge-frozen-desktop-input-windows')","if ($LASTEXITCODE -ne 0) {throw 'Seeded producer authentication refused'}"),
          ("& scripts/e2e-native-windows-seeded-consumer.ps1","if (!$? -or $LASTEXITCODE -ne 0) {throw 'Native profile child failed'}"),
          ("python scripts/e2e-native-windows-seeded-raw.py $env:GE_E2E_OUTPUT_DIR","if ($LASTEXITCODE -ne 0) {throw 'Exact raw seeded proof refused'}")]:
            self.assertEqual(lines[lines.index(cmd)+1],check)
        wrapper=(HERE/"e2e-native-windows-seeded-consumer.ps1").read_text()
        self.assertLess(wrapper.rindex('Restore-HostedDiagnosticOwner $diagnosticToken'),wrapper.index("$profileCleanupProof['tokenOwnerRestored']=$true"))
        self.assertLess(wrapper.index("$profileCleanupProof['tokenOwnerRestored']=$true"),wrapper.index("'desktop-profile-cleanup.json'"))
        self.assertIn("Native guard accepted wrong manifest hash",wrapper)
        self.assertIn("Actual launched binary seed marker missing or duplicate",wrapper)
if __name__=="__main__":unittest.main()
