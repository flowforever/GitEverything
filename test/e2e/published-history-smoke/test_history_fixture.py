#!/usr/bin/env python3
"""Local deterministic fixture/geometry guards, not desktop E2E proof."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

from history_fixture import seed, verify, owned_private, git, COUNT, FILES
from history_driver import rectangle, contains, same_rect, MR_BLOCKED, BASE_SHA

class Fixture(unittest.TestCase):
    def test_real_git_fixture_and_read_only_verification(self):
        with tempfile.TemporaryDirectory(prefix="ge-published-plugin.", dir="/tmp") as directory:
            root=Path(directory)
            value=seed(root)
            self.assertEqual(verify(root),value)
            self.assertEqual(len(value["commits"]),COUNT)
            self.assertEqual(len(value["files"]),FILES)
            self.assertEqual(value["lastEnd"],"GE_DIFF_240_160")
            self.assertFalse(value["caseAdmitted"])
            self.assertEqual(git(root/"FixtureRepo","remote"),"")
            self.assertEqual(git(root/"FixtureRepo","status","--porcelain=v1"),"")
            with self.assertRaises(RuntimeError):
                seed(root)
            p=root/"FixtureRepo"/"fixture-240.txt"
            original=p.read_text();p.write_text("changed")
            with self.assertRaises(RuntimeError):
                verify(root)
            p.write_text(original)
            self.assertEqual(verify(root),value)
            root.chmod(0o755)
            try:
                with self.assertRaises(RuntimeError):owned_private(root)
            finally:root.chmod(0o700)
            with patch("os.getuid",return_value=0):
                with self.assertRaises(RuntimeError):owned_private(root)
    def test_bad_path(self):
        with tempfile.TemporaryDirectory(prefix="not-a-published-fixture.", dir="/tmp") as d:
            with self.assertRaises(RuntimeError):owned_private(Path(d))

class Geometry(unittest.TestCase):
    def test_exact_client_geometry_and_tolerance(self):
        a=rectangle(SimpleNamespace(x=100,y=200,width=50,height=30))
        self.assertTrue(contains((0,0,1440,900),a))
        self.assertFalse(contains((150,0,1440,900),a))
        self.assertTrue(same_rect(a,(103,200,50,31)))
        self.assertFalse(same_rect(a,(100,205,50,30)))
        for x,y,w,h in [(-1,0,1,1),(0,-1,1,1),(0,0,0,1),(0,0,1,4097)]:
            with self.assertRaises(RuntimeError):rectangle(SimpleNamespace(x=x,y=y,width=w,height=h))
    def test_mr_unavailable_not_passed(self):
        self.assertEqual(len(MR_BLOCKED),2)
        self.assertTrue(all(r["result"]=="not-run-unavailable" for r in MR_BLOCKED))
        self.assertRegex(BASE_SHA,r"^[a-f0-9]{64}$")

class ReleaseGuards(unittest.TestCase):
    def test_public_pin_and_metadata_strict(self):
        import copy
        from prepare_input import load_pins,verify_metadata,REPO,TAG
        p=load_pins(Path(__file__).with_name("release-pins.json"))
        valid={"id":p["releaseId"],"tag_name":TAG,"target_commitish":p["sourceSha"],
               "published_at":p["publishedAt"],"draft":False,"prerelease":False,
               "assets":[{"name":n,"size":a["bytes"],"state":"uploaded","digest":"sha256:"+a["sha256"],
                          "browser_download_url":f"https://github.com/{REPO}/releases/download/{TAG}/{n}"}
                         for n,a in p["assets"].items()]}
        verify_metadata(p,valid)
        for k,v in [("draft",True),("prerelease",True),("id",0),("tag_name","latest"),
                    ("target_commitish","0"*40),("published_at","unknown")]:
            with self.subTest(k=k):
                bad={**valid,k:v}
                with self.assertRaises(RuntimeError):verify_metadata(p,bad)
        mutations=[lambda x:x["assets"].pop(),lambda x:x["assets"].append(copy.deepcopy(x["assets"][0])),
                   lambda x:x["assets"][0].update(digest="sha256:"+"0"*64),
                   lambda x:x["assets"][0].update(size=1),
                   lambda x:x["assets"][0].update(browser_download_url="https://example.invalid/package"),
                   lambda x:x["assets"][0].update(state="new")]
        for alter in mutations:
            bad=copy.deepcopy(valid);alter(bad)
            with self.assertRaises(RuntimeError):verify_metadata(p,bad)
        with tempfile.TemporaryDirectory() as d:
            altered=Path(d)/"release-pins.json";altered.write_bytes(Path(__file__).with_name("release-pins.json").read_bytes()+b" ")
            with self.assertRaises(RuntimeError):load_pins(altered)
    def test_hosted_scope_denials(self):
        from prepare_input import check_context,BRANCH,REPO
        e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux",
           "GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_EVENT_NAME":"push",
           "GITHUB_REF":BRANCH,"GITHUB_JOB":"smoke","GITHUB_SHA":"1"*40,
           "GITHUB_RUN_ID":"1","GITHUB_RUN_ATTEMPT":"1"}
        check_context(e)
        for k,v in [("GITHUB_REF","refs/heads/master"),("GITHUB_REPOSITORY","other/project"),
                    ("GITHUB_REPOSITORY_ID","1"),("GITHUB_EVENT_NAME","workflow_dispatch"),
                    ("RUNNER_OS","Windows"),("RUNNER_ENVIRONMENT","self-hosted"),
                    ("GITHUB_ACTIONS","false"),("GITHUB_SHA","latest"),("GITHUB_RUN_ID","0")]:
            with self.subTest(k=k):
                with self.assertRaises(RuntimeError):check_context({**e,k:v})

if __name__=="__main__":
    unittest.main()
