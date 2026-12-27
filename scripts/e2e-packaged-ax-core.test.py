from dataclasses import replace
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
import sys
here=Path(__file__).parent
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,here/file)
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod
core=load("core","e2e-packaged-ax-core.py")
adapter=load("adapter","e2e-packaged-diff-ax.py")
def node(name,role,ancestry=(),rect=(10,20,100,24),**changes):
    defaults=dict(name=name,role=role,pid=77,executable="/synthetic/AppRun",rect=rect,
      states={"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"ENABLED":True,"SENSITIVE":True},
      ancestry=ancestry,description="",attrs={},text=None,caret=None,selection=None,selected_text=None)
    defaults.update(changes);return adapter.Node(**defaults)
class CoreTests(unittest.TestCase):
    def test_repo_exact_leaf_and_unique_option_ancestor(self):
        ancestors=(("page tab","Repositories"),("list box","Repositories"))
        opt=node("FixtureRepo main","option",ancestors,(10,20,100,50))
        leaf=node("FixtureRepo","static",ancestors+((opt.role,opt.name),),(20,30,60,15))
        outside=node("FixtureRepo","static",(("panel","Other"),))
        self.assertEqual(core.structural_matches([opt,leaf,outside],"FixtureRepo",core.OPTION,(core.LIST,{"Repositories"}),positive=("ENABLED","SENSITIVE")),[opt])
        self.assertEqual(core.structural_matches([opt,outside],"FixtureRepo",core.OPTION,(core.LIST,{"Repositories"})),[])
        self.assertEqual(core.structural_matches([opt,replace(leaf,name="FixtureRepo2")],"FixtureRepo",core.OPTION,(core.LIST,{"Repositories"})),[])
        self.assertEqual(core.structural_matches([opt,leaf],"FixtureRepo",core.OPTION,(core.LIST,{"Wrong"})),[])
        self.assertEqual(core.structural_matches([replace(opt,states={**opt.states,"ENABLED":False}),leaf],"FixtureRepo",core.OPTION,(core.LIST,{"Repositories"}),positive=("ENABLED",)),[])
    def test_structural_leaf_requires_containment_and_exact_identity(self):
        anc=(("list box","Repositories"),)
        opt=node("Aggregate","list item",anc,(10,20,100,50))
        leaf=node("FixtureRepo","static",anc+((opt.role,opt.name),),(200,20,50,20))
        self.assertEqual(core.structural_matches([opt,leaf],"FixtureRepo",core.OPTION,(core.LIST,{"Repositories"})),[])
        self.assertEqual(core.structural_matches([replace(opt,name="FixtureRepo"),leaf],"FixtureRepo",core.OPTION,(core.LIST,{"Repositories"})),[replace(opt,name="FixtureRepo")])
    def test_exact_placeholder_and_value_requires_editable_focus(self):
        anc=(("section","Commit form"),)
        n=node("","entry",anc,attrs={"placeholder-text":"Commit title"},text="Synthetic",
               states={"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"EDITABLE":True,"FOCUSED":True,"ENABLED":True,"SENSITIVE":True})
        args=({"Commit title"},core.ENTRY)
        kw=dict(positive=("EDITABLE","FOCUSED"),ancestor=(core.GROUP,{"Commit form"}),placeholder=True,value="Synthetic")
        self.assertEqual(core.exact_matches([n],*args,**kw),[n])
        self.assertEqual(core.exact_matches([replace(n,attrs={"unrelated":"Commit title"})],*args,**kw),[])
        self.assertEqual(core.exact_matches([replace(n,text="Other")],*args,**kw),[])
        self.assertEqual(core.exact_matches([replace(n,states={**n.states,"FOCUSED":False})],*args,**kw),[])
        self.assertEqual(core.exact_matches([replace(n,ancestry=(("panel","Other"),))],*args,**kw),[])
    def test_commit_description_exact_and_no_substring(self):
        n=node("Commit","push button",(("panel","Commit form"),),description="1 staged file")
        self.assertEqual(core.exact_matches([n],{"Commit"},core.BUTTON,description="1 staged file"),[n])
        self.assertEqual(core.exact_matches([replace(n,description="11 staged files")],{"Commit"},core.BUTTON,description="1 staged file"),[])
    def test_exact_worktree_path_parts_and_branch_same_row(self):
        a=(("list","Worktrees"),("list item","Alpha Worktree"))
        b=(("list","Worktrees"),("list item","Beta Worktree"))
        row=node("Alpha Worktree","list item",a[:-1],rect=(0,0,400,100))
        directory=node("/tmp/ge-packaged-ui.ABCDEF","static",a)
        tail=node("/FixtureLinkedAlpha","static",a)
        branch=node("FixtureWorktree","static",a)
        self.assertEqual(core.row_path_matches([row,directory,tail,branch],"/tmp/ge-packaged-ui.ABCDEF/FixtureLinkedAlpha","FixtureWorktree"),[row])
        self.assertEqual(core.row_path_matches([row,directory,replace(tail,ancestry=b),branch],"/tmp/ge-packaged-ui.ABCDEF/FixtureLinkedAlpha","FixtureWorktree"),[])
        self.assertEqual(core.row_path_matches([row,directory,tail,replace(branch,name="main")],"/tmp/ge-packaged-ui.ABCDEF/FixtureLinkedAlpha","FixtureWorktree"),[])
        # Same accessible ancestry label across two rows is possible; never
        # combine a path tail from a different actual row's rectangle.
        foreign=replace(tail,rect=(20,110,80,20))
        self.assertEqual(core.row_path_matches([row,directory,foreign,branch],"/tmp/ge-packaged-ui.ABCDEF/FixtureLinkedAlpha","FixtureWorktree"),[])
    def test_changed_target_and_duplicate_fail_before_native_pointer(self):
        d=Mock();d.geometry.return_value=(800,600);d.last={};ad=Mock();ad.sha.return_value="sha"
        ax=Mock();n=node("Stage all","push button");other=replace(n,rect=(11,20,100,24))
        with tempfile.TemporaryDirectory() as td:
            shot=Path(td)/"actual.png";shot.write_bytes(b"guard fixture; not native evidence")
            d.screenshot.return_value=shot
            c=core.CoreAX(d,ad,ax)
            ax.scan.side_effect=[[n],[other]]
            with self.assertRaises(core.CoreUnavailable):c.control("Stage all",core.BUTTON,click=True)
            ad.command.assert_not_called()
            ax.scan.side_effect=None;ax.scan.return_value=[n,other]
            with self.assertRaises(core.CoreUnavailable):c.control("Stage all",core.BUTTON,click=True)
            ad.command.assert_not_called()
            with self.assertRaises(core.CoreUnavailable):c.click_text("Delete repository")
            with self.assertRaises(core.CoreUnavailable):c.expect_text("Unrelated")
            d.click_text.assert_not_called();d.expect_text.assert_not_called()
    def test_scope_explicit_lanes_and_no_ocr_call(self):
        self.assertEqual(core.LANES,{"core-git":"GE-GIT-001","core-repo":"GE-REP-001",
            "core-worktree":"GE-WT-001","core-local-diff":"diff-core"})
        script=(here/"e2e-packaged-ax-core.py").read_text()
        for token in ("self.d.click_text(","self.d.expect_text(","execute_script","dispatchEvent","invoke_action","set_text_contents"):
            self.assertNotIn(token,script)
if __name__=="__main__":unittest.main()
