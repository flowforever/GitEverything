import importlib.util
import pathlib
import tempfile
import unittest
import json
import subprocess
p=pathlib.Path(__file__).parent
spec=importlib.util.spec_from_file_location("mod",p/"e2e-packaged-diff-external.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class FixtureTests(unittest.TestCase):
    def fixture(self,flavor):
        root=pathlib.Path(tempfile.mkdtemp(prefix="ge-diff-fixture-"))
        self.addCleanup(__import__("shutil").rmtree,root)
        repo=root/m.FIXTURE_NAMES[flavor];repo.mkdir()
        return root,repo,m.prepare(root,repo,flavor)
    def test_exact_core(self):
        root,repo,x=self.fixture("core")
        self.assertNotEqual(x["base"],x["head"])
        self.assertEqual(set(m.git(repo,"diff","--name-status","-M",x["base"],x["head"]).decode().splitlines()),{"A\tAdd.txt","D\tDelete.txt","M\tHistory.txt","R100\tRenameOld.txt\tRenameNew.txt"})
        for name,rows in m.MARKERS.items():
            old=m.git(repo,"show",x["head"]+":"+name).decode();new=(repo/name).read_text()
            for a,b in rows:self.assertIn(a,old);self.assertIn(b,new);self.assertNotIn(b,old)
        self.assertEqual(sum(l.startswith("@@ ") for l in m.git(repo,"diff","--unified=0","--","Alpha.txt").decode().splitlines()),2)
        m.invariant(repo,x)
        (repo/"Alpha.txt").write_text("unexpected external write")
        with self.assertRaises(RuntimeError):m.invariant(repo,x)
    def test_media_exact_bytes(self):
        _,repo,x=self.fixture("media")
        self.assertTrue((repo/"Photo.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertNotEqual(m.git(repo,"show",x["head"]+":Photo.png"),(repo/"Photo.png").read_bytes())
        self.assertIn(b"\r\n",(repo/"Unicode.txt").read_bytes())
        self.assertIn("日本語".encode(),(repo/"Unicode.txt").read_bytes())
        self.assertIn(b"\x00",(repo/"Binary.dat").read_bytes())
        with self.assertRaises(UnicodeDecodeError):(repo/"BadEncoding.txt").read_bytes().decode()
        self.assertEqual(len((repo/"Huge.txt").read_text().splitlines()),6000)
        m.invariant(repo,x)
    def test_bulk_exact_members(self):
        _,repo,x=self.fixture("bulk")
        self.assertEqual(len(m.git(repo,"diff","--name-only","-z").split(b"\0"))-1,120)
        self.assertEqual(len(x["snapshot"]["files"]),121)
        m.invariant(repo,x)
    def test_navigation_exact_unchanged_target(self):
        _,repo,x=self.fixture("navigation")
        self.assertEqual(m.git(repo,"diff","--name-only").decode().strip(),"packages/app/src/main.ts")
        p="packages/core/src/index.ts"
        self.assertEqual(m.git(repo,"show",x["head"]+":"+p),(repo/p).read_bytes())
        self.assertIn(b"computeFixture", (repo/p).read_bytes())
        m.invariant(repo,x)
    def test_refuses_nonempty_and_aliased_and_remote(self):
        root=pathlib.Path(tempfile.mkdtemp(prefix="ge-diff-fixture-"));self.addCleanup(__import__("shutil").rmtree,root)
        repo=root/"DiffFixture";repo.mkdir();(repo/"not-fixture.txt").write_text("do not touch")
        with self.assertRaises(RuntimeError):m.prepare(root,repo,"core")
        self.assertEqual((repo/"not-fixture.txt").read_text(),"do not touch")
        alias=root/"DiffMediaFixture";alias.symlink_to(repo,target_is_directory=True)
        with self.assertRaises(RuntimeError):m.prepare(root,alias,"media")
        (repo/"not-fixture.txt").unlink();m.git(repo,"init","-b","main","--template=");m.git(repo,"remote","add","origin","https://synthetic.invalid/repo.git")
        with self.assertRaises(RuntimeError):m.prepare(root,repo,"core")
    def test_shared_launcher_empty_commit_seed_and_pixel_oracle(self):
        root=pathlib.Path(tempfile.mkdtemp(prefix="ge-diff-fixture-"));self.addCleanup(__import__("shutil").rmtree,root)
        repo=root/"DiffFixture";repo.mkdir();m.git(repo,"init","-b","main","--template=")
        m.git(repo,"-c","commit.gpgsign=false","commit","--allow-empty","-m","fixture baseline")
        initial=m.git(repo,"rev-parse","HEAD").decode().strip()
        manifest=m.prepare(root,repo,"core")
        self.assertEqual(m.git(repo,"rev-parse",manifest["base"]+"^").decode().strip(),initial)
        m.invariant(repo,manifest)
        png=root/"synthetic-not-ui.png";png.write_bytes(m.seed_png((210,20,30)))
        self.assertEqual(m.count_color(png,(0,0,8,8),"D2141E"),64)
        self.assertEqual(m.count_color(png,(0,0,4,4),"D2141E"),16)
        self.assertEqual(m.count_color(png,(0,0,8,8),"1EC86E"),0)
    def test_external_entry_requires_shared_surface_and_exact_fixture(self):
        from unittest.mock import Mock
        d=Mock()
        d.geometry.return_value=(1280,800)
        d.expect_repositories_surface.return_value=(25,110,133,123)
        d.expect_text.side_effect=[(200,21,254,34),(26,140,51,152)]
        d.click_text.return_value=(78,196,139,208)
        d.last={"ocr":"actual-scoped-evidence.tsv"}
        repo=pathlib.Path("DiffFixture")
        tree,toolbar,entry=m.enter_repo(d,repo)
        d.open_repositories.assert_called_once_with()
        d.expect_repositories_surface.assert_called_once_with()
        d.keys.assert_not_called()
        d.click_text.assert_called_once_with("DiffFixture",timeout=25,region=(13,123,946,800))
        self.assertEqual(entry[0]["bounds"],[25,110,133,123])
        self.assertEqual(d.expect_text.call_args_list[0].args,("Changes",))
        self.assertEqual(d.expect_text.call_args_list[1].args,("Filter",))
        d.expect_repositories_surface.side_effect=ValueError("independent destination anchor missing")
        d.click_text.reset_mock()
        with self.assertRaises(ValueError):m.enter_repo(d,repo)
        d.click_text.assert_not_called()
    def test_package_guard_refuses_nonisolated(self):
        from unittest.mock import patch
        with patch.dict(m.os.environ,{},clear=True):
            with self.assertRaises(RuntimeError):m.check_package_proof(pathlib.Path("/"),pathlib.Path("/"))
    def test_no_edit_or_unsafe_ui_fallback(self):
        code=(p/"e2e-packaged-diff-external.py").read_text()
        self.assertNotIn("execute_script",code)
        self.assertNotIn("GE_RENDERER_CHECK",code)
        self.assertIn("partial external packaged UI observation only",code)
if __name__=="__main__":unittest.main()
