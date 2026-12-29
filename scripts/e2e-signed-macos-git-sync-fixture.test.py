"""Local file-only fixture and oracle validation. CLI simulates expected phase
states solely to unit-test the oracle, never generates a native receipt."""
import copy,importlib.util,pathlib,tempfile,unittest
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("sync_fixture",HERE/"e2e-signed-macos-git-sync-fixture.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_complete_synthetic_git_phase_oracle(self):
        with tempfile.TemporaryDirectory(prefix="ge-signed-mac-delivery.") as tmp:
            root=pathlib.Path(tmp);repo=root/"FixtureRepo";repo.mkdir()
            m.git(repo,"init","-b","main");m.git(repo,"config","user.name","Fixture");m.git(repo,"config","user.email","test@example.invalid")
            (repo/m.FILE).write_bytes(m.BASE);m.git(repo,"add","--",m.FILE);m.git(repo,"commit","-m","fixture baseline")
            a=m.setup(root);b=m.seed(root,"incoming",a)
            m.git(repo,"fetch","origin");c=m.snapshot(root);m.phase_verify("fetched",b,c)
            m.git(repo,"merge","--ff-only","origin/main");d=m.snapshot(root);m.phase_verify("pulled",c,d)
            e=m.seed(root,"outgoing",d);m.git(repo,"push","origin","main");f=m.snapshot(root);m.phase_verify("pushed",e,f)
            g=m.seed(root,"conflict",f);m.git(repo,"fetch","origin");h=m.snapshot(root);m.phase_verify("conflict-fetched",g,h)
            m.phase_verify("cancelled",h,h);m.phase_verify("post-exit",h,h)
            for mutation in (lambda x:x["repo"].update(tree="0"*40),lambda x:x["repo"]["working"].update({m.FILE:m.sha(m.BASE)}),lambda x:x["bare"]["refs"].update({"refs/heads/foreign":"0"*40}),lambda x:x.update(remoteUri="https://example.invalid")):
                bad=copy.deepcopy(h);mutation(bad)
                with self.assertRaises(ValueError):m.phase_verify("cancelled",h,bad)
            self.assertRaises(ValueError,m.verify_receipts,root)
    def test_exact_darwin_init_default_only_and_categorical_unknown(self):
        base=["core.filemode","remote.origin.url"]
        self.assertEqual(m.config_roster(base,[],"linux")["precomposeUnicodeClass"],"absent")
        for value in ("true","false"):
            self.assertEqual(m.config_roster(base+["core.precomposeunicode"],[value],"darwin")["precomposeUnicodeClass"],value)
        for entries,values,platform in ((base+["core.precomposeunicode"],["arbitrary"],"darwin"),(base+["core.precomposeunicode"],["true"],"linux"),(base+["core.precomposeunicode","core.precomposeunicode"],["true","false"],"darwin"),(base+["include.path"],[],"darwin"),(base+["credential.helper"],[],"darwin"),(base+["url.evil.insteadof"],[],"darwin"),(base+[base[0]],[],"darwin")):
            with self.assertRaises(ValueError):m.config_roster(entries,values,platform)
            self.assertNotIn("evil",repr(m.last_config_diagnostic))
            self.assertNotIn("include.path",repr(m.last_config_diagnostic))
    def test_native_route_inert_and_no_mutation_retries(self):
        driver=(HERE/"e2e-packaged-macos-local-sync.py").read_text();swift=(HERE.parent/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        self.assertIn("refs/heads/test/e2e-signed-macos-core-matrix",driver)
        self.assertIn("refs/heads/test/e2e-signed-macos-core-matrix",swift)
        self.assertIn('"core-git-local-sync":"GE_MAC_SYNC_ONLY"',(HERE/"e2e-packaged-macos-portable-delivery.py").read_text())
        self.assertIn('need(operation != "sync-offer"',swift)
        self.assertIn("result=observe(op,ae)",driver)
        self.assertIn('verify.verify_receipts(out)',driver)
        self.assertIn("e2e-packaged-macos-local-sync.py",(HERE.parent/".github/workflows/e2e-regression.yml").read_text())
if __name__=="__main__":unittest.main()
