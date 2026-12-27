"""Guard tests only; no fake UI evidence or signed package claim."""
import importlib.util
import json
from pathlib import Path
import tempfile
import subprocess
import unittest

spec=importlib.util.spec_from_file_location("candidate",Path(__file__).with_name("e2e-packaged-forge-ui-candidate.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guards(unittest.TestCase):
    def test_read_observes_only_exact_fixture_watches_without_writing_profile(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();profile=root/"profile";profile.mkdir();p=profile/"settings.json"
            p.write_text(json.dumps({"settings":{"myWorkWatchedMergeRequests":[m.URL(4)],"unrelated":"synthetic ignored"}}))
            before=p.read_bytes()
            value,digest=m.exact_private_settings(root,profile)
            self.assertEqual(value,[m.URL(4)]);self.assertEqual(len(digest),64)
            self.assertEqual(p.read_bytes(),before)
            self.assertEqual(m.wait_watches(lambda:(value,digest),[m.URL(4)],timeout=0)["actualPersistedWatches"],[m.URL(4)])
            with self.assertRaisesRegex(ValueError,"did not match"):
                m.wait_watches(lambda:(value,digest),[],timeout=0)
    def test_refuses_nonfixture_or_duplicate_urls_and_symlink_profile(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();profile=root/"profile";profile.mkdir();p=profile/"settings.json"
            for values in [[m.URL(4),m.URL(4)],["https://example.invalid/not-fixture"]]:
                p.write_text(json.dumps({"settings":{"myWorkWatchedMergeRequests":values}}))
                with self.assertRaises(ValueError):m.exact_private_settings(root,profile)
            alias=root/"alias";alias.symlink_to(profile,target_is_directory=True)
            with self.assertRaisesRegex(ValueError,"noncanonical"):m.exact_private_settings(root,alias)
    def test_no_negative_OCR_or_ambiguous_duplicate_box_as_pass(self):
        with self.assertRaisesRegex(ValueError,"non-recognition"):
            m.wait_exact_count(None,"anything",0,None,timeout=0)
        class ObservationStub:
            def _observe(self,phrase,region):return [(1,2,3,4),(1,2,3,4)]
        with self.assertRaisesRegex(ValueError,"occurrence count differs"):
            m.wait_exact_count(ObservationStub(),"Synthetic change 257",2,None,timeout=0)

    def test_exact_provider_selection_refuses_wrong_choice_and_ambiguous_control(self):
        from types import SimpleNamespace as S
        node=S(name="Work provider",attrs={"tag":"select"},states={"VISIBLE":True,"SHOWING":True},rect=(478,50,113,32))
        ax=S(scan=lambda *a:[node])
        ui=S(ax=ax,events=[],d=S())
        def record(n,target):ui.events.append({"semanticTarget":target})
        ui._record=record
        def observe(label,region):
            self.assertEqual(region,(486,54,569,78))
            ui.d.last={"exactPhrase":label,"matches":[[490,57,558,70]]}
            return [(490,57,558,70)] if label=="GitHub" else []
        ui.d._observe=observe
        m.exact_provider_selection(ui,"GitHub",timeout=0)
        self.assertEqual(ui.events[-1]["selectedValueObservation"]["scope"],"exact visible native provider select content box")
        with self.assertRaisesRegex(ValueError,"not exposed"):
            m.exact_provider_selection(ui,"GitLab",timeout=0)
        ax.scan=lambda *a:[node,node]
        with self.assertRaisesRegex(ValueError,"ambiguous"):
            m.exact_provider_selection(ui,"GitHub",timeout=0)

    def test_real_immutable_git_comparison_requires_one_exact_path_and_line_counts(self):
        spec=importlib.util.spec_from_file_location("mr_core",Path(__file__).with_name("e2e-packaged-forge-mr-core.py"))
        mr=importlib.util.module_from_spec(spec);spec.loader.exec_module(mr)
        with tempfile.TemporaryDirectory(prefix="ge-mr-numstat-") as directory:
            root=Path(directory);repo=root/"FixtureCheckout";linked=root/"FixtureLinked";repo.mkdir()
            def cmd(p,*args):
                return subprocess.check_output(["git","-C",str(p),*args],stderr=subprocess.DEVNULL,timeout=10).strip().decode()
            cmd(repo,"init","-b","main");cmd(repo,"config","user.name","Synthetic Fixture")
            cmd(repo,"config","user.email","fixture@example.invalid")
            cmd(repo,"remote","add","origin",mr.ORIGIN)
            (repo/"fixture.txt").write_bytes(b"before\n")
            cmd(repo,"add","fixture.txt");cmd(repo,"commit","-m","base")
            base=cmd(repo,"rev-parse","HEAD");cmd(repo,"worktree","add","-b",mr.BRANCH,str(linked))
            (linked/"fixture.txt").write_bytes(b"after\n")
            cmd(linked,"add","fixture.txt");cmd(linked,"commit","-m","head")
            head=cmd(linked,"rev-parse","HEAD")
            (linked/"fixture.txt").write_bytes(b"local-staged\n");cmd(linked,"add","fixture.txt")
            (linked/"fixture.txt").write_bytes(b"local-unstaged\n")
            v={"repo":str(repo),"linked":str(linked),"base":base,"head":head}
            observed=mr.snapshot(v)
            self.assertEqual(len(observed),2)
            self.assertEqual(mr.snapshot(v),observed)
            # A second changed path would be hidden by a path-scoped numstat;
            # actual whole-comparison oracle must reject it.
            (linked/"extra.txt").write_bytes(b"unexpected\n")
            cmd(linked,"add","extra.txt");cmd(linked,"commit","--only","-m","extra","extra.txt")
            with self.assertRaisesRegex(ValueError,"line counts or path differ"):
                mr.snapshot({**v,"head":cmd(linked,"rev-parse","HEAD")})

    def test_scoped_mr_text_and_source_row_id(self):
        from types import SimpleNamespace as S
        spec=importlib.util.spec_from_file_location("mr_core",Path(__file__).with_name("e2e-packaged-forge-mr-core.py"))
        mr=importlib.util.module_from_spec(spec);spec.loader.exec_module(mr)
        self.assertEqual(mr.exact_mr_row_id(m.URL(4)),"my-work-https___gitlab_e2e_test_team_project_-_merge_requests_4")
        with self.assertRaises(ValueError):mr.exact_mr_row_id(m.URL(8))
        node=S(name="",text="Synthetic change 4",states={"VISIBLE":True,"SHOWING":True,"EDITABLE":False,"DEFUNCT":False},rect=(400,400,150,20),ancestry=[("dialog","Add Watch")])
        events=[]
        ui=S(ax=S(scan=lambda *a,**k:[node]),_record=lambda n,tag:events.append(tag))
        mr.observe_exact_visible_text(ui,("Synthetic change 4",),ancestor=({"dialog"},{"Add Watch"}),timeout=0)
        self.assertEqual(events,["Exact visible text: Synthetic change 4"])
        with self.assertRaisesRegex(ValueError,"not exposed"):
            mr.observe_exact_visible_text(ui,("Synthetic change 4",),ancestor=({"dialog"},{"Elsewhere"}),timeout=0)
        with self.assertRaisesRegex(ValueError,"not exposed"):
            mr.observe_exact_visible_text(ui,("Synthetic change",),ancestor=({"dialog"},{"Add Watch"}),timeout=0)
        # Exact source-adjacent spans may be one AX Text run, with no
        # whitespace. A different repository, IID or status never passes.
        node.text="team/project!4Open"
        mr.observe_exact_visible_text(ui,("team/project","team/project !4 Open"),ancestor=({"dialog"},{"Add Watch"}),repo_line=True,timeout=0)
        for bad in ("team/project-other!4Open","team/project!14Open","team/project!4Closed","https://gitlab.e2e.test/team/project!4Open"):
            node.text=bad
            with self.assertRaisesRegex(ValueError,"not exposed"):
                mr.observe_exact_visible_text(ui,("team/project",),ancestor=({"dialog"},{"Add Watch"}),repo_line=True,timeout=0)


if __name__=="__main__":unittest.main()
