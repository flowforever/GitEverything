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
    def test_real_git_fetch_alias_oracle_and_negative_mutations(self):
        self.seed("GE-GIT-002")
        bare=case.exact_remote(self.root,self.repo);before=case.state(self.repo)
        old=case.head(self.repo);new=case.head(bare);bare_before=case.refs(bare)
        before_alias=case.origin_head_target(self.repo)
        # Isolated test of Git behavior only; no native UI or evidence claim.
        case.git(self.repo,"fetch","--prune","--no-prune-tags",mutate=True)
        after=case.state(self.repo);after_alias=case.origin_head_target(self.repo)
        case.exact_fetch_transition(before,after,old,new,before_alias,after_alias,bare_before,case.refs(bare))
        # Exact optional symbolic HEAD row, never a direct/misdirected ref or
        # arbitrary changed index, branch, file, HEAD, stash or extra ref.
        for change in ({"index":"bad"},{"head":"bad"},{"status":"M fake.txt"},{"file":"00"},{"stashes":["bad"]},{"branch":"other"},{"refs":after["refs"]+"refs/heads/other "+new+"\n"}):
            with self.assertRaises(RuntimeError):case.exact_fetch_transition(before,{**after,**change},old,new,before_alias,after_alias,bare_before,bare_before)
        for invalid in ("refs/remotes/origin/other","refs/heads/main"):
            with self.assertRaises(RuntimeError):case.exact_fetch_transition(before,after,old,new,before_alias,invalid,bare_before,bare_before)
        if after_alias:
            with self.assertRaises(RuntimeError):case.exact_fetch_transition(before,after,old,new,before_alias,None,bare_before,bare_before)
        with self.assertRaises(RuntimeError):case.exact_fetch_transition(before,after,old,new,before_alias,after_alias,bare_before,bare_before+b"other")
    def test_same_head_branch_dirty_seed_without_checkout_switch(self):
        self.seed("GE-GIT-003")
        self.assertEqual(case.git(self.repo,"rev-parse","refs/heads/FixtureBranch").decode().strip(),case.head(self.repo))
        self.assertEqual(case.branch(self.repo),"main")
        self.assertEqual(case.status(self.repo),"M "+case.FILE)
        self.assertEqual(case.stash(self.repo),[])
    def test_outgoing_push_fixture_exact_file_only_remote_and_one_commit_ahead(self):
        self.seed("GE-GIT-002-push")
        bare=case.exact_remote(self.root,self.repo)
        self.assertEqual(case.git(self.repo,"rev-list","--parents","-n1",case.head(self.repo)).decode().split(),[case.head(self.repo),case.head(bare)])
        self.assertEqual(case.git(bare,"show","HEAD:"+case.FILE),case.BASE)
        self.assertEqual(case.git(self.repo,"show","HEAD:"+case.FILE),case.CHANGED)
        self.assertEqual(case.status(self.repo),"")
        # A changed push-only destination is rejected before any actual UI action.
        with patch.object(sys,"argv",["case.py","--seed"]):
            case.write_fixture(self.repo,"remote","set-url","--push","origin",(self.root/"Other.git").as_uri())
        with self.assertRaises(RuntimeError):
            case.exact_remote(self.root,self.repo)
    def test_overlapping_pull_fixture_has_exact_dirty_local_and_distinct_remote_revision(self):
        self.seed("GE-GIT-002-conflict")
        bare=case.exact_remote(self.root,self.repo)
        self.assertEqual(case.git(bare,"show","HEAD:"+case.FILE),b"remote overlap\n")
        self.assertEqual((self.repo/case.FILE).read_bytes(),case.CHANGED)
        self.assertEqual(case.status(self.repo),"M "+case.FILE)
        self.assertNotEqual(case.head(self.repo),case.head(bare))
        self.assertEqual(case.stash(self.repo),[])
    def test_overlapping_branch_fixture_needs_actual_checkout_refusal(self):
        self.seed("GE-GIT-003-overlap")
        self.assertEqual(case.git(self.repo,"show","FixtureOverlap:"+case.FILE),b"other branch overlap\n")
        self.assertEqual(case.git(self.repo,"show","HEAD:"+case.FILE),case.BASE)
        self.assertEqual((self.repo/case.FILE).read_bytes(),case.CHANGED)
        r=subprocess.run(["git","--no-optional-locks","-C",str(self.repo),"checkout","FixtureOverlap"],capture_output=True)
        self.assertNotEqual(r.returncode,0)
        self.assertEqual(case.branch(self.repo),"main")
        self.assertEqual((self.repo/case.FILE).read_bytes(),case.CHANGED)
    def test_clone_fixture_contains_only_empty_owned_destination_and_exact_file_remote(self):
        self.seed("GE-REP-001-clone")
        bare=case.exact_remote(self.root,self.repo)
        self.assertEqual(case.head(bare),case.head(self.repo))
        self.assertEqual(list((self.root/"FixtureCloneDest").iterdir()),[])
        self.assertFalse((self.root/"FixtureMissing.git").exists())
        self.assertEqual(case.recent_paths(self.profile),{str(self.repo)})
    def test_auto_scan_fixture_nested_repo_linked_bare_and_nonrepo_excluded_from_registry(self):
        self.seed("GE-REP-002")
        scan=self.root/"FixtureScanParent"
        first=scan/"FixtureScanAlpha"
        nested=first/"FixtureScanNested"
        linked=scan/"FixtureScanLinked"
        bare=scan/"FixtureScanBare.git"
        self.assertTrue((first/".git").is_dir() and (nested/".git").is_dir() and (linked/".git").is_file())
        self.assertEqual(case.git(bare,"rev-parse","--is-bare-repository"),b"true\n")
        self.assertEqual(case.git(linked,"rev-parse","--path-format=absolute","--git-common-dir").decode().strip(),str(first/".git"))
        self.assertEqual(case.recent_paths(self.profile),{str(self.repo)})
        self.assertFalse((scan/"FixtureScanNotRepo"/".git").exists())
    def test_picker_fixture_new_repo_not_registered_before_actual_action(self):
        self.seed("GE-REP-001-picker")
        other=self.root/"FixturePickerRepo"
        self.assertEqual(case.status(other),"")
        self.assertEqual(case.branch(other),"main")
        self.assertFalse((self.root/"FixtureNotRepo"/".git").exists())
        self.assertEqual(case.recent_paths(self.profile),{str(self.repo)})
    def test_detached_fixture_exact_historical_parent_and_distinct_working_file(self):
        self.seed("GE-GIT-003-detached")
        parent=case.git(self.repo,"rev-parse","HEAD^").decode().strip()
        self.assertNotEqual(case.head(self.repo),parent)
        self.assertEqual(case.git(self.repo,"show",parent+":"+case.FILE),case.BASE)
        self.assertEqual(case.git(self.repo,"show","HEAD:"+case.FILE),case.CHANGED)
        self.assertEqual(case.status(self.repo),"")
    def test_remove_fixture_exact_dirty_and_clean_two_linked_identities(self):
        self.seed("GE-WT-002-remove")
        first=self.root/"FixtureLinkedAlpha"
        second=self.root/"FixtureLinkedBeta"
        beta=self.root/"FixtureBeta"
        self.assertEqual(case.status(first),"M "+case.FILE)
        self.assertEqual(case.status(second),"")
        self.assertEqual(case.status(self.repo),"")
        self.assertEqual(case.status(beta),"")
        self.assertEqual(case.git(first,"rev-parse","--path-format=absolute","--git-common-dir").decode().strip(),str(self.repo/".git"))
        self.assertEqual(case.git(second,"rev-parse","--path-format=absolute","--git-common-dir").decode().strip(),str(beta/".git"))
    def test_removal_path_crop_is_anchored_and_refuses_wrong_geometry(self):
        self.assertEqual(case.path_crop_region(1280,800,(432,271,562,283),(432,394,541,406)),(425,330,850,390))
        for title,warning in [((10,10,100,20),(432,394,541,406)),((432,271,562,283),(432,295,541,307)),((900,271,1100,283),(900,394,1200,406))]:
            with self.assertRaises(RuntimeError):
                case.path_crop_region(1280,800,title,warning)
    def test_authenticated_raw_removal_crop_exact_without_expected_text_in_ocr(self):
        archive=os.environ.get("GE_RAW_REMOVAL_R2")
        if not archive:self.skipTest("optional independently authenticated hosted raw artifact")
        import hashlib,zipfile
        raw=Path(archive)
        with raw.open("rb") as f:self.assertEqual(hashlib.file_digest(f,"sha256").hexdigest(),"b5e375cd5fc3a3eb9c28dd2176cdf0a0b2567dda0985ff76e1162362a5ee3f8b")
        screenshot=self.root/"raw.png"
        with zipfile.ZipFile(raw) as z:screenshot.write_bytes(z.read("0024-ocr.png"))
        crop=case.path_crop_region(1280,800,(432,271,562,283),(432,394,541,406))
        self.assertEqual(case.read_path_pixels(screenshot,crop,self.root/"raw-crop.png"),"/tmp/ge-packaged-ui.acSWyM/FixtureLinkedAlpha")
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
