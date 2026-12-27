"""Synthetic Git fixtures and scope checks only. No native UI claimed."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("case",Path(__file__).with_name("e2e-packaged-linux-git-case.py"))
case=importlib.util.module_from_spec(spec)
spec.loader.exec_module(case)


class Fixture(unittest.TestCase):
    def setUp(self):
        self.root=Path(subprocess.check_output(["mktemp","-d","/tmp/ge-packaged-ui.XXXXXX"],text=True).strip())
        self.addCleanup(shutil.rmtree,self.root)
        self.repo=self.root/"FixtureRepo"
        self.profile=self.root/"profile"
        self.profile.mkdir()
        (self.root/"gitconfig").touch()
        (self.profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"path":str(self.repo),"name":"FixtureRepo"}]}}))
        self.env=patch.dict(os.environ,{"GE_PACKAGED_CONTAINER":"offline-fixture","GE_UI_ROOT":str(self.root),"GE_UI_REPO":str(self.repo),"GE_UI_PROFILE":str(self.profile),"GIT_ALLOW_PROTOCOL":"file","GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":str(self.root/"gitconfig"),"GE_UI_CASE":"GE-GIT-001"})
        self.env.start()
        self.addCleanup(self.env.stop)
        with patch.object(sys,"argv",["case.py","--seed"]):
            case.init_repo(self.repo)
    def seed(self,scenario):
        with patch.object(sys,"argv",["case.py","--seed"]):
            case.seed(scenario,self.root,self.repo,self.profile)
    def test_stage_fixture_seed_exact_tracked_dirty_and_forbids_post_launch_mutations(self):
        self.seed("GE-GIT-001")
        self.assertEqual(case.git(self.repo,"show","HEAD:"+case.FILE),case.BASE)
        self.assertEqual((self.repo/case.FILE).read_bytes(),case.CHANGED)
        self.assertEqual(case.status(self.repo),"M "+case.FILE)
        self.assertEqual(case.branch(self.repo),"main")
        before=case.state(self.repo)
        for args in [("add","--",case.FILE),("commit","-m","bad"),("stash","push"),("worktree","remove","bad"),("branch","bad"),("remote","add","origin","file:///bad")]:
            with self.assertRaises(RuntimeError):
                case.git(self.repo,*args)
        with self.assertRaises(RuntimeError):
            case.write_fixture(self.repo,"add",case.FILE)
        self.assertEqual(case.state(self.repo),before)
    def test_distinct_same_branch_worktree_fixture_seeded_only_for_inventory(self):
        self.seed("GE-WT-002")
        a=self.root/"FixtureLinkedAlpha";b=self.root/"FixtureLinkedBeta";second=self.root/"FixtureBeta"
        self.assertEqual(case.branch(a),case.BRANCH)
        self.assertEqual(case.branch(b),case.BRANCH)
        self.assertNotEqual(case.git(a,"rev-parse","--absolute-git-dir"),case.git(b,"rev-parse","--absolute-git-dir"))
        self.assertEqual(case.branch(self.repo),"main")
        self.assertEqual(case.branch(second),"main")
        self.assertEqual(case.status(self.repo),"")
        self.assertEqual(case.status(second),"")
        self.assertEqual(len(json.loads((self.profile/"settings.json").read_text())["settings"]["recentRepos"]),2)
    def test_sync_fixture_is_file_only_exact_behind_tracking_and_no_dirty_repo(self):
        self.seed("GE-GIT-002")
        bare=self.root/"FixtureRemote.git"
        self.assertEqual(case.git(self.repo,"remote","get-url","origin").decode().strip(),bare.as_uri())
        self.assertEqual(case.git(self.repo,"rev-parse","refs/remotes/origin/main").decode().strip(),case.head(self.repo))
        self.assertNotEqual(case.head(bare),case.head(self.repo))
        self.assertEqual(case.git(bare,"show","HEAD:incoming.txt"),b"synthetic remote incoming\n")
        self.assertEqual(case.status(self.repo),"")
    def test_same_head_branch_dirty_seed_without_checkout_switch(self):
        self.seed("GE-GIT-003")
        self.assertEqual(case.git(self.repo,"rev-parse","refs/heads/FixtureBranch").decode().strip(),case.head(self.repo))
        self.assertEqual(case.branch(self.repo),"main")
        self.assertEqual(case.status(self.repo),"M "+case.FILE)
        self.assertEqual(case.stash(self.repo),[])
    def test_exact_fixture_scope_and_forbidden_env(self):
        self.assertEqual(case.paths(),(self.root,self.repo,self.profile))
        with patch.dict(os.environ,{"GIT_ALLOW_PROTOCOL":"https"}):
            with self.assertRaises(RuntimeError):case.paths()
        with patch.dict(os.environ,{"GE_UI_REPO":str(self.root)}):
            with self.assertRaises(RuntimeError):case.paths()
        with patch.dict(os.environ,{"GE_UI_CASE":"unknown"}):
            with self.assertRaises(RuntimeError):case.paths()


if __name__=="__main__":
    unittest.main()
