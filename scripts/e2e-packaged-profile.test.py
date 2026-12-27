import importlib.util
import json
import pathlib
import subprocess
import tempfile
import unittest
spec=importlib.util.spec_from_file_location("fixture",pathlib.Path(__file__).with_name("e2e-packaged-profile.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class FixtureProfile(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="ge-profile-unit-")
        self.root=pathlib.Path(self.tmp.name).resolve()
        self.repo=self.root/"FixtureRepo";self.repo.mkdir()
        self.profile=self.root/m.PROFILE_NAME;self.profile.mkdir()
        self.evidence=self.root/"evidence";self.evidence.mkdir()
        for args in [("init","-b","main"),("config","user.name","Fixture"),("config","user.email","test@example.invalid"),("commit","--allow-empty","-m","fixture")]:
            subprocess.run(["git","-C",str(self.repo),"-c","commit.gpgsign=false",*args],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        self.write_settings({"analyticsEnabled":False,"autoFetch":False,"recentRepos":[{"path":str(self.repo),"name":"FixtureRepo","lastOpenedAt":"2026-12-25T00:00:00Z"}]})
    def tearDown(self):
        self.tmp.cleanup()
    def write_settings(self, settings):
        (self.profile/"settings.json").write_text(json.dumps({"settings":settings}))
    def seed(self):
        m.seed(self.root,self.profile,self.repo,self.evidence)
    def verify(self,phase):
        m.verify(self.root,self.profile,self.repo,self.evidence,phase)
    def test_real_fixture_seed_preserves_exact_data_and_refuses_reseed(self):
        self.seed()
        self.verify("old")
        self.verify("upgrade")
        self.verify("rollback")
        self.assertEqual(len(list(self.evidence.glob("profile-preservation-*.json"))),3)
        with self.assertRaises(AssertionError):self.seed()
    def test_duplicate_draft_or_changed_session_rejected(self):
        self.seed()
        p=self.profile/"pr-review-drafts.json";d=m.json_read(p);d[str(self.repo)]["271"].append(m.DRAFT);p.write_text(json.dumps(d))
        with self.assertRaisesRegex(AssertionError,"Draft"):self.verify("old")
        d[str(self.repo)]["271"].pop();p.write_text(json.dumps(d))
        p=self.profile/"sessions"/(m.SESSION+".jsonl");p.write_text(p.read_text()+"\n")
        with self.assertRaisesRegex(AssertionError,"session"):self.verify("old")
    def test_missing_watch_or_wrong_checkout_rejected(self):
        self.seed();d=m.json_read(self.profile/"settings.json")["settings"];d["myWorkWatchedMergeRequests"]=[];self.write_settings(d)
        with self.assertRaisesRegex(AssertionError,"myWorkWatched"):self.verify("old")
        with self.assertRaises(AssertionError):m.seed(self.root,self.profile,self.root/"other",self.evidence)
    def test_windows_shell_populates_empty_recent_list_then_pin_alias(self):
        self.write_settings({"analyticsEnabled":False,"autoFetch":False,"recentRepos":[]})
        self.seed()
        d=m.json_read(self.profile/"settings.json")["settings"];d["recentRepos"]=[{"path":str(self.repo),"name":"FixtureRepo","lastOpenedAt":"2026-12-25T00:00:00Z"}];self.write_settings(d)
        m.mark_old_repo(self.root,self.profile,self.repo,self.evidence)
        self.verify("old")

if __name__=="__main__":unittest.main()
