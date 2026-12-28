"""Offline scope/recipe checks only, never an actual native observation."""
import importlib.util, pathlib, unittest, ast
root=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("scope",root/"scripts/e2e-signed-winmac-open-restart-scope.py")
scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
class Tests(unittest.TestCase):
    def test_source_scope(self):
        files=list(scope.FILES)+[scope.SELF]
        scope.validate_delta(files)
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
        self.assertIn("platform: windows, runner: windows-2025, cryptography: '50.0.0', scenario: core-open-restart}",source)
        self.assertIn("platform: macos, runner: macos-26-intel, cryptography: '48.0.1', scenario: core-open-restart-diagnostic}",source)
        self.assertIn("if: matrix.platform == 'macos' && runner.os == 'macOS'\n        env:\n          GE_SIGNED_NATIVE_UI: core-open-restart-diagnostic\n        run: python -B scripts/e2e-packaged-macos-startup-diagnostic.py",source)
        self.assertNotIn("e2e-packaged-macos-open-restart.py",source)
        self.assertIn('download-prior',source)
        self.assertIn('e2e-packaged-macos-startup-diagnostic.py',source)
        self.assertNotIn('cargo',source)
if __name__=="__main__":unittest.main()
