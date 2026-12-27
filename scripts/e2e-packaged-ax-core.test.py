from dataclasses import replace
import importlib.util
import hashlib
import json
import os
import zipfile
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
      states={"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"ENABLED":True,"SENSITIVE":True,"EDITABLE":False,"FOCUSABLE":False},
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
    def test_exact_accessibility_metadata_identity_not_role_label_or_fuzzy_name(self):
        target="/tmp/ge-packaged-ui.ABCDEF/FixtureRepo"
        id_=core.repo_grid_option_id(target)
        self.assertEqual(id_,"repo-grid-%2Ftmp%2Fge-packaged-ui.ABCDEF%2FFixtureRepo")
        self.assertNotEqual(id_,core.repo_grid_option_id(target.replace(".","_")))
        self.assertEqual(core.work_document_tab_id(["gitlab.e2e.test","team/project",4]),
            "work-tab-%5B%22gitlab.e2e.test%22%2C%22team%2Fproject%22%2C4%5D")
        anc=(("list box","Repositories"),)
        n=node("FixtureRepo main aggregate","unknown native role",anc,
          attrs={"id":id_,"computed-role":"option","xml-roles":"option","tag":"button","toolkit":"WebKitGTK"})
        kw=dict(ancestor=({"list box"},{"Repositories"}),region=(0,0,800,600),
                positive=("ENABLED","SENSITIVE"))
        self.assertEqual(core.id_matches([n],id_,"option",**kw),[n])
        for k,v in [("id",id_+"-wrong"),("computed-role","button"),("xml-roles","listitem"),
                    ("tag","div"),("toolkit","other")]:
            wrong=replace(n,attrs={**n.attrs,k:v})
            self.assertEqual(core.id_matches([wrong],id_,"option",**kw),[])
        self.assertEqual(core.id_matches([replace(n,ancestry=(("list box","Other"),))],id_,"option",**kw),[])
        self.assertEqual(core.id_matches([replace(n,rect=(900,20,50,20))],id_,"option",**kw),[])
        self.assertEqual(core.id_matches([replace(n,states={**n.states,"ENABLED":False})],id_,"option",**kw),[])
        self.assertEqual(len(core.id_matches([n,n],id_,"option",**kw)),2)
        diag=core.identity_diagnostics([replace(n,attrs={**n.attrs,"computed-role":"button"})],id_,"option",
              ancestor=({"list box"},{"Repositories"}))
        self.assertEqual(diag["candidates"][0]["attrs"]["id"],id_)
    def test_identity_control_rejects_duplicate_before_native_input(self):
        id_="repo-grid-%2Ffixture"
        attrs={"id":id_,"computed-role":"option","xml-roles":"option","tag":"button","toolkit":"WebKitGTK"}
        n=node("same aggregate","unknown role",(("list box","Repositories"),),attrs=attrs)
        d=Mock();ad=Mock();ax=Mock();ax.scan.return_value=[n,replace(n,rect=(40,50,20,20))]
        c=core.CoreAX(d,ad,ax)
        with self.assertRaises(core.CoreUnavailable):
            c.control_by_id(id_,"option",click=True,ancestor=({"list box"},{"Repositories"}))
        ad.command.assert_not_called();d.click_text.assert_not_called()
        self.assertEqual(len(c.identity_notes[id_]["candidates"]),2)

    @unittest.skipUnless(os.environ.get("GE_AX_R5_RAW_DIR"),"authenticated hosted raw artifacts not supplied")
    def test_replay_actual_signed_r5_raw_observed_roles_and_ids(self):
        # Independent replay of actual raw package AX evidence. This does not
        # claim the missing option state. Exact archive digest and source pin.
        paths={
            17977334093:"3e5ac143faeda5bdcc5006930e780077d85688842f14f7e91ccf27f257876fb6",
            17978385567:"7e980bdf9dc348147a6bb4975b16d592e4681924166ee338b23b128b0c847c92",
            17978170995:"b713124c0ae14349bf17b7d7205d0e1f0baa1cb1a79d09236603d6404575fec4",
            17978300961:"c4d3da07f770c26e24566e7104cbd6486fb37d831128849416bab89cb089a0ec",
            17978042461:"0e7ddc71c591a384ae8d32bc5cadfcda043247be53dcd72ce7df8e1315427e5f"}
        for ident,digest in paths.items():
            p=Path(os.environ["GE_AX_R5_RAW_DIR"])/(str(ident)+".zip")
            self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),digest)
            with zipfile.ZipFile(p) as z:
                identity=json.loads(z.read("source-identity.json"))
                self.assertEqual(identity["sourceSha"],"8a566745f0160122592503f32e66f2a7f5e0d143")
                self.assertEqual(identity["sourceTree"],"51aa4ce3cef273ababa8d7a05a3d15fbcd6140c4")
                self.assertTrue(identity["productEquivalent"]);self.assertEqual(identity["nonTestChanges"],[])
                if ident==17978042461:
                    cap=json.loads(z.read("ax-navigation-capability.json"))
                    self.assertEqual(cap["outcome"],"capability-unavailable")
                    button=[n for n in cap["failureCandidates"] if n["name"]=="Open repository"]
                    self.assertEqual(len(button),1);self.assertEqual(button[0]["role"],"button")
                    self.assertTrue(button[0]["states"]["ENABLED"])
                    self.assertTrue(button[0]["states"]["SENSITIVE"])
                    continue
                observed=json.loads(z.read("core-ax-raw-controls.json"))
                def read(n):
                    n={**n,"rect":tuple(n["rect"]),"ancestry":tuple(tuple(x) for x in n["ancestry"])}
                    return adapter.Node(**n)
                nodes=[read(x["node"]) for x in observed]
                # 2 Repositories observations are distinct actual moments,
                # not simultaneous candidates. Replay exact first observation.
                self.assertEqual(len(core.id_matches(nodes[:1],"work-tab-repositories","tab",
                    region=(0,0,1280,120),ancestor=({"page tab list"},{"Work documents"}))),1)
                self.assertEqual(len(core.id_matches(nodes,"repo-list-listbox","listbox",tag="div")),1)
                self.assertEqual([n.role for n in nodes if n.name=="Open repository"],["button"])
                self.assertFalse(any(n.attrs.get("computed-role")=="option" for n in nodes),
                    "Do not claim actual repository option evidence from this artifact")
    def test_mr_helper_exact_loaded_count_and_pressed_section(self):
        ui=Mock();ui.navigation_region.return_value=(0,0,1280,120)
        ui.control.return_value=(0,0,900,600);ui.ax.text_observation.return_value={"native":"guard only"}
        proof=Mock()
        args=dict(mr_identity=["gitlab.e2e.test","team/project",4],filename="fixture.txt",
                  old_token="before",new_token="after",assert_fixture_identity=proof)
        core.mr_diff_path(ui,**args)
        self.assertEqual(proof.call_count,2)
        expected=[c for c in ui.control.call_args_list if c.args[0]=="Changes (1)"]
        self.assertEqual(len(expected),2)
        self.assertTrue(expected[0].kwargs["click"])
        self.assertEqual(expected[1].kwargs["positive"],("PRESSED",))
        with self.assertRaises(core.CoreUnavailable):core.mr_diff_path(ui,**args,changes_label="Changes")
    def test_exact_native_text_copies_scope_and_no_role_guess(self):
        scope=(("scroll pane","FixtureRepo"),)
        n=node("","unknown native generic",scope,text="No local changes")
        self.assertEqual(core.exact_readonly_matches([n],"No local changes",({"scroll pane"},{"FixtureRepo"})),[n])
        self.assertEqual(core.exact_readonly_matches([replace(n,text="No local changes here")],"No local changes",({"scroll pane"},{"FixtureRepo"})),[])
        self.assertEqual(core.exact_readonly_matches([replace(n,ancestry=(("scroll pane","Other"),))],"No local changes",({"scroll pane"},{"FixtureRepo"})),[])
        self.assertEqual(core.exact_readonly_matches([replace(n,states={**n.states,"EDITABLE":True})],"No local changes",({"scroll pane"},{"FixtureRepo"})),[])
        self.assertEqual(core.merge_observed_nodes([replace(n,text=None)],[n]),[n])
    def test_file_option_exact_source_names_or_exact_stage_child_no_mutation(self):
        a=(("list box","Changed files"),)
        attrs={"computed-role":"option","xml-roles":"option","tag":"div","toolkit":"WebKitGTK"}
        row=node("Modified Alpha.txt 2 lines added, 2 lines deleted","list item",a,rect=(10,20,350,30),attrs=attrs)
        region=(0,0,384,700)
        self.assertEqual(core.changed_option_matches([row],"Alpha.txt",2,2,region),[row])
        self.assertEqual(core.changed_option_matches([replace(row,name="Modified Alpha.txt.bak 2 lines added, 2 lines deleted")],"Alpha.txt",2,2,region),[])
        self.assertEqual(core.changed_option_matches([replace(row,name="Modified Alpha.txt 3 lines added, 2 lines deleted")],"Alpha.txt",2,2,region),[])
        self.assertEqual(core.changed_option_matches([replace(row,attrs={**attrs,"computed-role":"button"})],"Alpha.txt",2,2,region),[])
        self.assertEqual(core.changed_option_matches([row],"Alpha.txt",2,2,region,selected=True),[])
        selected=replace(row,states={**row.states,"SELECTED":True})
        self.assertEqual(core.changed_option_matches([selected],"Alpha.txt",2,2,region,selected=True),[selected])
        parent=replace(row,name="aggregate")
        child=node("Stage Alpha.txt","button",a+((parent.role,parent.name),),rect=(332,22,22,24),
                   attrs={"computed-role":"button"})
        self.assertEqual(core.changed_option_matches([parent,child],"Alpha.txt",2,2,region),[parent])
        self.assertEqual(core.changed_option_matches([parent,replace(child,name="Stage Beta.txt")],"Alpha.txt",2,2,region),[])
        self.assertEqual(core.changed_option_matches([parent,replace(child,rect=(90,20,25,30))],"Alpha.txt",2,2,region),[])
        self.assertEqual(core.changed_option_matches([parent,replace(child,ancestry=a)],"Alpha.txt",2,2,region),[])
    def test_registered_settings_transient_empty_then_exact_valid_and_invalid_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td);profile=root/"profile";profile.mkdir()
            repo=root/"FixtureRepo";repo.mkdir()
            path=profile/"settings.json";path.write_text("")
            exact={"settings":{"recentRepos":[{"name":"FixtureRepo","path":str(repo)}]}}
            c=core.CoreAX(Mock(),Mock(),Mock(),root,profile)
            from unittest.mock import patch
            with patch.object(core.time,"sleep",side_effect=lambda _:path.write_text(json.dumps(exact))):
                self.assertEqual(c._registered("FixtureRepo"),repo)
            path.write_text(json.dumps({"settings":{"recentRepos":[{"name":"FixtureRepo","path":str(root/"Other")}]}}))
            with patch.object(core.time,"sleep") as wait:
                with self.assertRaises(core.CoreUnavailable):c._registered("FixtureRepo")
                wait.assert_not_called()
            path.write_text("")
            with self.assertRaises(core.CoreUnavailable):core.read_registered_settings(path,timeout=0)
    @unittest.skipUnless(os.environ.get("GE_AX_R7_RAW_DIR"),"authenticated R7 raw artifact not supplied")
    def test_replay_r7_signed_actual_overlapping_rows_native_click(self):
        p=Path(os.environ["GE_AX_R7_RAW_DIR"])/"diff.zip"
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),
            "bb91aae6562a4ca7df535c0d1d8dba158214c44af19fe437a430356641973b19")
        with zipfile.ZipFile(p) as z:
            identity=json.loads(z.read("source-identity.json"))
            self.assertEqual(identity["sourceSha"],"8a01b3cc47e1ea9939a5ce00bca1386716981f93")
            self.assertEqual(identity["sourceTree"],"2c8973c5471bb6357319dffaa8c854462fe22e6a")
            self.assertTrue(identity["productEquivalent"])
            raw=json.loads(z.read("core-ax-raw-controls.json"))
            click=next(x for x in raw if x["semanticTarget"]=="exact changed file Alpha.txt")
            self.assertEqual(click["nativeClick"],[200,283])
            diag=json.loads(z.read("core-ax-semantic-diagnostics.json"))["changed-option:Alpha.txt"]
            rows=[adapter.Node(**{**x["node"],"rect":tuple(x["node"]["rect"]),
                "ancestry":tuple(tuple(y) for y in x["node"]["ancestry"])}) for x in diag]
            pane=(8,192,392,759)
            alpha,=core.changed_option_matches(rows,"Alpha.txt",2,2,pane)
            beta,=core.changed_option_matches(rows,"Beta.txt",1,1,pane,selected=True)
            self.assertEqual(alpha.rect,(8,244,384,78))
            self.assertEqual(beta.rect,(8,272,384,102))
            self.assertEqual(core.changed_option_click_point(alpha,rows,pane),(96,258))
            self.assertEqual(core.changed_option_click_point(beta,rows,pane),(96,286))
            self.assertEqual(core.changed_option_matches(rows,"Alpha.txt",2,2,pane,selected=True),[])
            # Duplicate ambiguous origin / nested button in proposed strip:
            self.assertIsNone(core.changed_option_click_point(alpha,rows+[replace(beta,rect=alpha.rect)],pane))
            action=node("Stage Alpha.txt","button",alpha.ancestry+((alpha.role,alpha.name),),
                rect=(80,250,40,20),attrs={"computed-role":"button"})
            self.assertIsNone(core.changed_option_click_point(alpha,rows+[action],pane))
    @unittest.skipUnless(os.environ.get("GE_AX_R8_RAW_DIR"),"authenticated R8 raw artifacts not supplied")
    def test_replay_r8_actual_hovered_alpha_not_selected_and_worktree_modal(self):
        paths={"diff":"9c6bf82411633758c4d11f2e558c9ada36451c7f30ca04ab65cb6765ca3d735d",
               "wt":"37b1599c4defa2e28ec3ac84b38a1ca7c4bb378bb95c53dbdb59b85980c8a477"}
        for lane,digest in paths.items():
            path=Path(os.environ["GE_AX_R8_RAW_DIR"])/(lane+".zip")
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),digest)
            with zipfile.ZipFile(path) as z:
                identity=json.loads(z.read("source-identity.json"))
                self.assertEqual(identity["sourceSha"],"3c5db86c2d3a34c1bcdf08f54fce75a7bf7d74ba")
                self.assertEqual(identity["sourceTree"],"8bee5e214cf755cd06b7905791a2e6a364909ccd")
                self.assertTrue(identity["productEquivalent"])
                diag=json.loads(z.read("core-ax-failure-diagnostic.json"))
                def load_row(x):
                    return node(x["name"],x["role"],tuple(tuple(y) for y in x["ancestry"]),
                        rect=tuple(x["rect"]),states=x["states"],attrs=x["attrs"])
                nodes=[load_row(x) for x in diag["ownedNodes"]]
                if lane=="diff":
                    raw=json.loads(z.read("core-ax-raw-controls.json"))
                    click=next(x for x in raw if x["semanticTarget"]=="exact changed file Alpha.txt")
                    self.assertEqual(click["nativeClick"],[200,258])
                    pane=(8,192,392,759)
                    alpha,=core.changed_option_matches(nodes,"Alpha.txt",2,2,pane)
                    self.assertEqual(core.changed_option_click_point(alpha,nodes,pane),(96,258))
                    self.assertEqual(core.changed_option_matches(nodes,"Alpha.txt",2,2,pane,selected=True),[])
                else:
                    self.assertEqual(diag["error"],"atspi_error: The application no longer exists (0)")
                    checkpoint=json.loads(z.read("core-ax-post-action-git.jsonl"))
                    proof=checkpoint["proof"]
                    linked=proof["linked"]
                    self.assertEqual(proof["linkedState"]["branch"],"FixtureWorktree")
                    self.assertEqual(proof["linkedState"]["head"],proof["expectedPrimaryHead"])
                    row,=core.worktrees_modal_matches(nodes,"FixtureRepo",linked,"FixtureWorktree")
                    self.assertEqual(row.rect,(369,418,506,50))
                    self.assertEqual(core.worktrees_modal_matches(nodes,"Other",linked,"FixtureWorktree"),[])
                    self.assertEqual(core.worktrees_modal_matches(nodes,"FixtureRepo",linked+"-other","FixtureWorktree"),[])
                    self.assertEqual(core.worktrees_modal_matches(nodes,"FixtureRepo",linked,"Other"),[])
    def test_native_changed_row_moves_then_reobserves_exact_point_before_click(self):
        d=Mock();d.geometry.return_value=(1280,800);d.window_id=7;d.last={}
        ad=Mock();ad.sha.return_value="sha";ax=Mock()
        anc=(("list box","Changed files"),)
        attrs={"computed-role":"option","xml-roles":"option","tag":"div","toolkit":"WebKitGTK"}
        a=node("Modified Alpha.txt 2 lines added, 2 lines deleted Stage Alpha.txt","list item",anc,rect=(8,244,384,78),attrs=attrs)
        b=node("Modified Beta.txt 1 line added, 1 line deleted Stage Beta.txt","list item",anc,rect=(8,272,384,102),attrs=attrs)
        with tempfile.TemporaryDirectory() as td:
            shot=Path(td)/"pointer.png";shot.write_bytes(b"guard fixture");d.screenshot.return_value=shot
            c=core.CoreAX(d,ad,ax)
            ax.scan.return_value=[a,b]
            c.changed_file("Alpha.txt",2,2,(8,192,392,759),click=True)
            self.assertEqual(ad.command.call_args_list[0].args,("xdotool","mousemove","--window","7","96","258"))
            self.assertEqual(ad.command.call_args_list[1].args,("xdotool","click","1"))
            self.assertTrue(c.events[-1]["nativeHoverReobserved"])
            ad.command.reset_mock()
            ax.scan.side_effect=[[a,b],[a,b],[a,replace(b,rect=(8,280,384,102))]]
            with self.assertRaises(core.CoreUnavailable):
                c.changed_file("Alpha.txt",2,2,(8,192,392,759),click=True)
            self.assertEqual(ad.command.call_count,1)
            self.assertEqual(ad.command.call_args.args[1],"mousemove")
    def test_worktree_exact_native_text_path_and_branch_same_row(self):
        scope=(("scroll pane","FixtureRepo"),)
        row=node("","list item",scope,rect=(0,0,400,100),attrs={"tag":"li","computed-role":"listitem"})
        anc=scope+((row.role,row.name),)
        directory=node("","unknown native generic",anc,text="/tmp/ge-packaged-ui.ABCDEF")
        tail=node("","unknown native generic",anc,text="/FixtureLinkedAlpha")
        branch=node("","unknown native generic",anc,text="FixtureWorktree")
        path="/tmp/ge-packaged-ui.ABCDEF/FixtureLinkedAlpha";container=({"scroll pane"},{"FixtureRepo"})
        self.assertEqual(core.row_path_matches([row,directory,tail,branch],path,"FixtureWorktree",container),[row])
        self.assertEqual(core.row_path_matches([row,directory,replace(tail,text="/FixtureLinkedBeta"),branch],path,"FixtureWorktree",container),[])
        self.assertEqual(core.row_path_matches([row,directory,replace(tail,rect=(20,110,80,20)),branch],path,"FixtureWorktree",container),[])
        self.assertEqual(core.row_path_matches([row,directory,tail,replace(branch,text="FixtureWorktree-copy")],path,"FixtureWorktree",container),[])
    @unittest.skipUnless(os.environ.get("GE_AX_R9_RAW_DIR"),"authenticated R9 artifacts not supplied")
    def test_replay_actual_r9_complete_worktree_row_and_diff_ax_gap(self):
        root=Path(os.environ["GE_AX_R9_RAW_DIR"])
        for name,digest in (
            ("wt","35f89e24d02c824fa5a56b86214d632190de30076209c91a12b73a3ade6ceea2"),
            ("diff","029f30c3830e8002309dad81cb5f2b4f4a4297aac74eb62d178f0150c72864ce")):
            archive=root/(name+".zip")
            self.assertEqual(hashlib.sha256(archive.read_bytes()).hexdigest(),digest)
            with zipfile.ZipFile(archive) as z:
                identity=json.loads(z.read("source-identity.json"))
                self.assertEqual(identity["sourceSha"],"e171e42a7270a54477f92471de6a75626cd5d514")
                self.assertEqual(identity["sourceTree"],"69abcb9b16e7d2c55a4fecb9774099931d855e0d")
                self.assertTrue(identity["productEquivalent"])
                diag=json.loads(z.read("core-ax-semantic-diagnostics.json"))
                self.assertNotIn("external-ui-report.json",z.namelist())
                if name=="diff":
                    self.assertEqual(diag["source:BEFORE ALPHA ORANGE"],[])
                    self.assertTrue(any(n["attrs"]["tag"]=="table" and n["name"]==""
                        for n in json.loads(z.read("core-ax-failure-diagnostic.json"))["ownedNodes"]))
                    continue
                key,= [k for k in diag if k.startswith("linked-row:")]
                path=key.removeprefix("linked-row:")
                nodes=[adapter.Node(**{**r["node"],"rect":tuple(r["node"]["rect"]),
                    "ancestry":tuple(tuple(a) for a in r["node"]["ancestry"])}) for r in diag[key]]
                container=({"scroll pane"},{"FixtureRepo"})
                row,=core.row_path_matches(nodes,path,"FixtureWorktree",container)
                self.assertEqual(row.rect,(18,166,1244,61))
                self.assertEqual(core.row_path_matches(nodes,path+"-other","FixtureWorktree",container),[])
                self.assertEqual(core.row_path_matches(nodes,path,"other",container),[])
                self.assertEqual(core.row_path_matches(nodes,path,"FixtureWorktree",({"scroll pane"},{"Other"})),[])
                for altered in (replace(row,text=row.text.replace("Linked","Main",1)),
                    replace(row,text=row.text.replace(path,path+"-other",1)),
                    replace(row,name=row.name+" Extra"),
                    replace(row,states={**row.states,"EDITABLE":True}),
                    replace(row,attrs={**row.attrs,"toolkit":"Other"})):
                    self.assertEqual(core.row_path_matches([altered],path,"FixtureWorktree",container),[])
    @unittest.skipUnless(os.environ.get("GE_AX_R92_RAW"),"authenticated R92 artifact not supplied")
    def test_replay_actual_r92_both_unique_modal_options_and_collision(self):
        archive=Path(os.environ["GE_AX_R92_RAW"])
        self.assertEqual(hashlib.sha256(archive.read_bytes()).hexdigest(),"35d7e4439e3eae5aff3bbec799e758075cd312755d60069b233411d82f784f2e")
        with zipfile.ZipFile(archive) as z:
            self.assertIsNone(z.testzip())
            identity=json.loads(z.read("source-identity.json"))
            self.assertEqual(identity["sourceSha"],"8037b7f320ae12065ef5442354ad3cf8171f5d48")
            self.assertTrue(identity["productEquivalent"])
            diag=json.loads(z.read("core-ax-semantic-diagnostics.json"))
            self.assertNotIn("external-ui-report.json",z.namelist())
            rows=[json.loads(x) for x in z.read("external-checks.jsonl").decode().splitlines()]
            # The actual journey reached both create checkpoints, but the
            # outer report refused equal (caseId,check) names.
            keys=[(x["caseId"],x["check"]) for x in rows]
            self.assertLess(len(set(keys)),len(keys))
            for source,target in (("FixtureRepo","FixtureLinkedAlpha"),("FixtureBeta","FixtureLinkedBeta")):
                key,=[k for k in diag if k.startswith("linked-modal:") and k.endswith("/"+target)]
                path=key.removeprefix("linked-modal:")
                nodes=[adapter.Node(**{**r["node"],"rect":tuple(r["node"]["rect"]),"ancestry":tuple(tuple(a) for a in r["node"]["ancestry"])}) for r in diag[key]]
                # R92 diagnostic deliberately retains descendant options,
                # not the parent dialog's independent rectangle. Replay the
                # actual option metadata, then separately exercise the whole
                # matcher with a synthetic enclosing-dialog guard fixture.
                actual_name="FixtureWorktree\n"+str(Path(path).parent)+" /"+Path(path).name+" Active just now"
                modal,=[n for n in nodes if n.name==actual_name and n.attrs.get("computed-role")=="option"]
                self.assertTrue(modal.states["ENABLED"] and modal.states["SENSITIVE"])
                self.assertTrue(core.ancestry_has(modal,{"scroll pane"},{source}))
                self.assertTrue(core.ancestry_has(modal,{"list box"},{"Worktrees"}))
                self.assertTrue(core.ancestry_has(modal,{"dialog"},{"Worktrees"}))
                self.assertEqual(core.worktrees_modal_matches(nodes,source,path,"FixtureWorktree"),[])
                dialog_ancestry=modal.ancestry[:modal.ancestry.index(("dialog","Worktrees"))]
                synthetic_dialog=node("Worktrees","dialog",dialog_ancestry,rect=(350,250,590,300),attrs={"computed-role":"dialog","toolkit":"WebKitGTK"})
                nodes=[*nodes,synthetic_dialog]
                self.assertEqual(core.worktrees_modal_matches(nodes,source,path,"FixtureWorktree"),[modal])
                self.assertEqual(core.worktrees_modal_matches(nodes,"Other",path,"FixtureWorktree"),[])
                self.assertEqual(core.worktrees_modal_matches(nodes,source,path+"-other","FixtureWorktree"),[])
                self.assertEqual(core.worktrees_modal_matches(nodes,source,path,"Other"),[])
                changed=[replace(n,states={**n.states,"ENABLED":False}) if n==modal else n for n in nodes]
                self.assertEqual(core.worktrees_modal_matches(changed,source,path,"FixtureWorktree"),[])
                self.assertNotEqual(core.work_document_tab_id(["repository",path]),core.work_document_tab_id(["repository",path+"-other"]))
    @unittest.skipUnless(os.environ.get("GE_AX_R130_RAW"),"authenticated R130 archive not supplied")
    def test_replay_r130_actual_linked_tab_and_all_files_switch(self):
        archive=Path(os.environ["GE_AX_R130_RAW"])
        self.assertEqual(hashlib.sha256(archive.read_bytes()).hexdigest(),"585b6b3be231314e859745bbfd92b8dfbd1384af4376201f4f7abffae297e87b")
        with zipfile.ZipFile(archive) as z:
            self.assertIsNone(z.testzip())
            identity=json.loads(z.read("source-identity.json"))
            self.assertEqual(identity["sourceSha"],"780ace4dd4632ad235b37d0ffe8f809dc1cd5b11")
            self.assertEqual(identity["sourceTree"],"8341598bdd429e99a1ff98c1575daf6305bd64bd")
            raw=json.loads(z.read("core-ax-raw-controls.json"))
            click,=[x for x in raw if x["semanticTarget"]=="open exact linked option FixtureLinkedAlpha"]
            self.assertEqual(click["node"]["attrs"]["computed-role"],"option")
            self.assertEqual(len(click["nativeClick"]),2)
            selected=[x for x in raw if x["node"]["name"]=="FixtureLinkedAlpha" and x["node"]["attrs"].get("computed-role")=="tab"]
            self.assertTrue(selected and all(x["node"]["states"]["SELECTED"] for x in selected))
            report=json.loads(z.read("core-ax-failure-diagnostic.json"))
            self.assertEqual(report["error"],"unavailable exact AX control: No local changes")
            actual,=[x for x in report["ownedNodes"] if x["name"]=="All files"]
            observed=node(actual["name"],actual["role"],tuple(tuple(a) for a in actual["ancestry"]),tuple(actual["rect"]),states=actual["states"],attrs={k:v for k,v in actual["attrs"].items() if v is not None})
            self.assertEqual(core.exact_all_files_switch([observed],"FixtureLinkedAlpha",True),[observed])
            self.assertEqual(core.exact_all_files_switch([observed],"FixtureLinkedAlpha",False),[])
            self.assertEqual(core.exact_all_files_switch([observed],"FixtureLinkedBeta",True),[])
            self.assertEqual(core.exact_all_files_switch([replace(observed,attrs={**observed.attrs,"computed-role":"button"})],"FixtureLinkedAlpha",True),[])
            self.assertEqual(core.exact_all_files_switch([replace(observed,states={**observed.states,"ENABLED":False})],"FixtureLinkedAlpha",True),[])
    def test_linked_target_rejects_wrong_source_and_unknown_switch_before_input(self):
        d=Mock();ad=Mock();ui=core.CoreAX(d,ad,Mock())
        ui.current_repo="FixtureRepo"
        with self.assertRaises(core.CoreUnavailable):ui.open_linked_exact("FixtureLinkedBeta",Path("/tmp/primary"),Path("/tmp/linked"))
        with self.assertRaises(core.CoreUnavailable):ui.switch_linked_exact("FixtureLinkedAlpha")
        ad.command.assert_not_called()
    def test_git_checkpoint_retains_post_action_screenshot_without_pass_marker(self):
        d=Mock();ad=Mock();ad.sha.return_value="sha"
        with tempfile.TemporaryDirectory() as td:
            d.evidence=Path(td);shot=Path(td)/"post-commit.png";shot.write_bytes(b"guard fixture")
            d.screenshot.return_value=shot
            ui=core.CoreAX(d,ad,Mock())
            ui.git_checkpoint("commit",{"newHead":"verified by caller"})
            row=json.loads((d.evidence/"core-ax-post-action-git.jsonl").read_text())
            self.assertEqual(row["scope"],"independent Git oracle passed; UI confirmation still required")
            self.assertEqual(row["proof"],{"newHead":"verified by caller"})
            d.record.assert_not_called()
    @unittest.skipUnless(os.environ.get("GE_AX_R6_RAW_DIR"),"authenticated hosted retry raw artifacts not supplied")
    def test_replay_actual_retry_signed_repo_selection_and_partial_failure_boundaries(self):
        paths={
            17979195722:"11968be5fba9ed03eb4238f52f372eb7cf853dbccb9e1cf0dc2fa060bd1b5013",
            17978424921:"04082b58e2fd75e9c20ee75d407ae8213924c6cab5eef09a9bc498e4f46e74e5",
            17978353816:"8277fc37a5740b007895f00a9825fbde9fffaa1060d658d3d41cc8b79f2b636e",
            17978094492:"7ba65b8bcc8b690fe39e5e14ca10576dd3e51446924574a55289a66e8638df23",
            17977739868:"d53310205a07f04ceb80fb98c3626727f590c40d17c996ec139c3fd2fba1995e"}
        for ident,digest in paths.items():
            p=Path(os.environ["GE_AX_R6_RAW_DIR"])/(str(ident)+".zip")
            self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),digest)
            with zipfile.ZipFile(p) as z:
                identity=json.loads(z.read("source-identity.json"))
                self.assertEqual(identity["sourceSha"],"0ad0d7b2a3b05ca4ad5c14116fe4f81b4211e438")
                self.assertEqual(identity["sourceTree"],"f53303c0cb9356927a2bfc55b57da7f1d46b38fc")
                self.assertTrue(identity["productEquivalent"])
                if ident==17978424921:
                    cap=json.loads(z.read("ax-navigation-capability.json"))
                    self.assertEqual(cap["outcome"],"capability-observed");continue
                rows=json.loads(z.read("core-ax-raw-controls.json"))
                option=[r for r in rows if r.get("semanticTarget","").startswith("repo-grid-")]
                self.assertEqual(len(option),1)
                n=option[0]["node"]
                self.assertEqual(n["role"],"list item");self.assertEqual(n["attrs"]["computed-role"],"option")
                self.assertEqual(n["attrs"]["xml-roles"],"option");self.assertEqual(n["attrs"]["tag"],"button")
                self.assertIn("nativeClick",option[0])
                if ident==17978094492:
                    self.assertIn("external-ui-report.json",z.namelist())
                else:
                    self.assertNotIn("external-ui-report.json",z.namelist())
                if ident==17978353816:
                    checks=[json.loads(l) for l in z.read("external-checks.jsonl").decode().splitlines()]
                    self.assertEqual(len(checks),2) # Stage and Unstage; no commit marker yet
                    self.assertEqual(rows[-1]["semanticTarget"],"Commit (1) to main")
                    self.assertIn("nativeClick",rows[-1]) # pre-action screenshot, not clean UI
                elif ident==17977739868:
                    self.assertEqual(rows[-1]["semanticTarget"],"Create worktree")
                    self.assertIn("nativeClick",rows[-1])
                elif ident==17979195722:
                    self.assertEqual(rows[-1]["semanticTarget"],"Changed files")
                    self.assertFalse(any(r.get("semanticTarget","").startswith("exact changed file") for r in rows))
    def test_sync_exact_source_labels_scope_roles_and_destination(self):
        a=(("scroll pane","FixtureRepo"),("panel","Sync actions"))
        base={"computed-role":"button","tag":"button","toolkit":"WebKitGTK"}
        fetch=node("Fetch","button",a,attrs=base)
        pull=node("Pull — 1 commit to pull from origin/main","button",a,attrs=base)
        self.assertEqual(core.exact_sync_target([fetch,pull],"FixtureRepo","Fetch"),[fetch])
        self.assertEqual(core.exact_sync_target([fetch,pull],"FixtureRepo","Pull 1"),[pull])
        for altered in (replace(pull,name="Pull"),replace(pull,name="Pull — 2 commits to pull from origin/main"),replace(pull,name="Pull — 1 commit to pull from origin/other"),replace(pull,ancestry=(("scroll pane","Other"),("panel","Sync actions"))),replace(pull,states={**pull.states,"ENABLED":False}),replace(pull,attrs={**base,"toolkit":"Other"})):
            self.assertEqual(core.exact_sync_target([altered],"FixtureRepo","Pull 1"),[])
        menu=(("scroll pane","FixtureRepo"),("menu","Repository tools"))
        push=node("Push","menu item",menu,attrs={"computed-role":"menuitem","xml-roles":"menuitem","toolkit":"WebKitGTK"},description="Push — 1 commit to push to origin/main")
        self.assertEqual(core.exact_sync_target([push],"FixtureRepo","Push 1"),[push])
        for altered in (replace(push,description="Push — 1 commit to push to origin/other"),replace(push,name="Force push"),replace(push,ancestry=(("scroll pane","FixtureRepo"),("menu","Other"))),replace(push,attrs={**push.attrs,"computed-role":"button"})):
            self.assertEqual(core.exact_sync_target([altered],"FixtureRepo","Push 1"),[])
        observed=replace(push,ancestry=menu+(("panel","Sync"),),description="",attrs={**push.attrs,"tag":"div","keyshortcuts":"Control+P"})
        self.assertEqual(core.exact_sync_target([observed],"FixtureRepo","Push 1"),[observed])
        for altered in (replace(observed,attrs={**observed.attrs,"keyshortcuts":"Control+X"}),
            replace(observed,attrs={**observed.attrs,"haspopup":"dialog"}),replace(observed,description="other"),
            replace(observed,ancestry=menu+(("panel","Other"),)),replace(observed,states={**observed.states,"ENABLED":False})):
            self.assertEqual(core.exact_sync_target([altered],"FixtureRepo","Push 1"),[])
        with self.assertRaises(core.CoreUnavailable):core.exact_sync_target([push],"FixtureRepo","Force push")
    def test_scope_explicit_lanes_and_no_ocr_call(self):
        self.assertEqual(core.LANES,{"core-git":"GE-GIT-001","core-repo":"GE-REP-001",
            "core-worktree":"GE-WT-001","core-local-diff":"diff-core",
            "core-sync":"GE-GIT-002","core-sync-push":"GE-GIT-002-push","core-sync-cancel":"GE-GIT-002-conflict"})
        script=(here/"e2e-packaged-ax-core.py").read_text()
        for token in ("self.d.click_text(","self.d.expect_text(","execute_script","dispatchEvent","invoke_action","set_text_contents"):
            self.assertNotIn(token,script)
if __name__=="__main__":unittest.main()
