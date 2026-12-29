"""Offline scope/recipe checks only, never an actual native observation."""
import importlib.util, pathlib, unittest, ast
root=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("scope",root/"scripts/e2e-signed-winmac-open-restart-scope.py")
scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
class Tests(unittest.TestCase):
    def test_kernel_identity_tuple_and_tampering(self):
        spec=importlib.util.spec_from_file_location("diagnostic",root/"scripts/e2e-packaged-macos-startup-diagnostic.py")
        d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
        k={"pid":"2996","parentPid":"123","uid":"501","euid":"501","startSeconds":"1788750051","startMicroseconds":"999999","binary":"/private/fixture/GitEverything.app/Contents/MacOS/gitdesktop-flowforever"}
        def check(x):return d.kernel_identity({"kernelIdentity":x},2996,123,501,501,k["binary"])
        self.assertEqual(check(k),k)
        for change in ({"pid":"2997"},{"parentPid":"124"},{"uid":"0"},{"euid":"0"},{"startSeconds":"0"},{"startSeconds":"0"+"1"*65},{"startSeconds":"0001"},{"startMicroseconds":"1000000"},{"startMicroseconds":"-1"},{"binary":"/other"},{"extra":"bad"}):
            with self.subTest(change=change),self.assertRaises(ValueError):check({**k,**change})
    def test_native_kernel_route_reuses_exact_diagnostic_bridge(self):
        header=(root/"test/e2e/packaged/signed-macos-diagnostic-identity.h").read_text()
        driver=(root/"scripts/e2e-packaged-macos-startup-diagnostic.py").read_text()
        swift=(root/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        for required in ("PROC_PIDTBSDINFO","== sizeof(*out)","pbi_ppid","pbi_uid == geteuid()","pbi_ruid == getuid()","pbi_start_tvusec < 1000000","proc_pidpath","path[n]","ge_bsd_identity(pid,parent,&b)"):
            self.assertIn(required,header)
        self.assertIn('"-D","GE_KERNEL_IDENTITY","-import-objc-header"',driver)
        self.assertIn('GE_MAC_DIAGNOSTIC_PARENT_PID',driver)
        self.assertIn('app.poll() is None and kernel_identity',driver)
        self.assertIn('diagnosticIdentity()==identity',swift)
        segment=swift.split('// Diagnostic-only operation:')[1].split('if operation == "ready"')[0]
        self.assertNotIn(".launchDate",segment)
        self.assertNotIn("NSWorkspace.shared.open",swift)

    def test_source_scope(self):
        files=list(scope.FILES)+[scope.SELF]
        scope.validate_delta(files)
        correction=list(scope.CORRECTION_PATHS)
        scope.validate_correction_delta(correction)
        mac=list(scope.MAC_CORRECTION_PATHS);scope.validate_mac_correction_delta(mac)
        for wrong in (mac+["src/App.tsx"],mac[:-1],mac+[mac[0]]):
            with self.assertRaises(ValueError):scope.validate_mac_correction_delta(wrong)
        for wrong in (correction+["src/App.tsx"],correction[:-1],correction+[correction[0]]):
            with self.assertRaises(ValueError):scope.validate_correction_delta(wrong)
        for wrong in (files+["src/App.tsx"],files[:-1],files+[files[0]]):
            with self.assertRaises(ValueError):scope.validate_delta(wrong)
    def test_diagnostic_does_not_execute_restart_actions(self):
        source=(root/"scripts/e2e-packaged-macos-startup-diagnostic.py").read_text()
        tree=ast.parse(source)
        self.assertIn('("startup-ax",timeout=25)',source)
        for forbidden in ("restart-create","restart-confirm-create","restart-repositories","restart-grid","prooflib.verify","restart-selected","AXPress","git init"):
            self.assertNotIn(forbidden,source)
        self.assertIn('registration(profile,repo,required=False)',source)
        self.assertIn('screencapture","-x","-l",str(init["window"])',source)
        self.assertIn('"checks":[],"baselineAdmission":False',source)
        self.assertIn('b.validate_exit(init,request,retired,status,cleanup_signal_used=False)',source)
        self.assertTrue(tree.body)
    def test_native_only_read(self):
        source=(root/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        segment=source.split('// Diagnostic-only operation:')[1].split('if operation == "ready"')[0]
        self.assertIn('["startup-activate", "startup-ax", "quit", "retired"]',segment)
        self.assertIn("owner==pid",segment)
        self.assertIn("childrenErrors==0",segment)
        self.assertIn('aw.count==1',segment)
        for forbidden in ("AXUIElementPerformAction","AXUIElementSetAttributeValue","postToPid","AXIsProcessTrustedWithOptions","CGRequestPostEventAccess"):
            self.assertNotIn(forbidden,segment)
    def test_workflow_only_mac(self):
        source=(root/".github/workflows/e2e-regression.yml").read_text()
        self.assertIn('runner: macos-26-intel',source)
        self.assertNotIn("platform: windows, runner: windows-2025, cryptography: '50.0.0', scenario: core-open-restart}",source)
        self.assertIn("platform: macos, runner: macos-26-intel, cryptography: '48.0.1', scenario: core-open-restart-grid-only}",source)
        self.assertIn("if: matrix.platform == 'macos' && runner.os == 'macOS'\n        env:\n          GE_SIGNED_NATIVE_UI: core-open-restart\n        run: python -B scripts/e2e-packaged-macos-open-restart.py --grid-only",source)
        self.assertNotIn("e2e-packaged-macos-startup-diagnostic.py",source)
        self.assertIn('download-prior',source)
        gate=source.split('  signed-pilot-scope:',1)[1].split('  signed-package-consumer:',1)[0]
        self.assertEqual(gate.count('python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0'),1)
        self.assertIn("run: 'python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0'\n",gate)
        self.assertNotIn("run: python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0\n",gate)
        self.assertLess(gate.index('cryptography==50.0.0'),gate.index('scripts/e2e-packaged-external-native-proof.test.py'))
        self.assertIn('e2e-signed-macos-core-kernel-proof.test.py',source)
        self.assertNotIn('cargo',source)
if __name__=="__main__":unittest.main()
