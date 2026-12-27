from dataclasses import replace
import importlib.util
import hashlib
import json
import os
import zipfile
from pathlib import Path
import tempfile
import subprocess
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
    def test_exact_declared_mr_treeitem_and_local_same_path_never_confused(self):
        attrs=lambda role,tag: {"computed-role":role,"xml-roles":role,"tag":tag,"toolkit":"WebKitGTK"}
        anc=(("landmark","File list"),)
        tree=node("Changed files","unknown native role",anc,rect=(8,210,250,480),attrs=attrs("tree","div"))
        row=node("fixture.txt +1 -1","unknown native row",anc+((tree.role,tree.name),),
            rect=(8,240,250,30),attrs=attrs("treeitem","button"),
            states={"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"ENABLED":True,"SENSITIVE":True,"SELECTED":True})
        leaf=node("","paragraph",row.ancestry+((row.role,row.name),),rect=(28,247,80,16),text="fixture.txt")
        local=replace(row,ancestry=anc+(("section","Local Changes"),),name="fixture.txt")
        self.assertEqual(core.mr_changed_file_matches([tree,row,leaf,local],"fixture.txt",("SELECTED",)),[row])
        self.assertEqual(core.mr_changed_file_matches([row,leaf,local],"fixture.txt"),[])
        # A clipped exact native tree container can still be established by
        # real visible row ancestry; never accept a local/same-name generic parent.
        clipped=replace(row,ancestry=anc+(("tree","Changed files"),),name="fixture.txt")
        self.assertEqual(core.mr_changed_file_matches([clipped,local],"fixture.txt"),[clipped])
        for bad in [replace(row,attrs=attrs("button","button")),replace(row,attrs=attrs("treeitem","div")),
            replace(row,ancestry=anc+(("panel","Other"),)),replace(row,states={**row.states,"SELECTED":False})]:
            self.assertEqual(core.mr_changed_file_matches([tree,bad,leaf,local],"fixture.txt",("SELECTED",)),[])
        self.assertEqual(core.mr_changed_file_matches([tree,row,replace(leaf,text="fixture-other.txt"),local],"fixture.txt"),[])
        self.assertEqual(core.mr_changed_file_matches([tree,row,replace(leaf,rect=(900,230,50,20)),local],"fixture.txt"),[])
        self.assertEqual(len(core.mr_changed_file_matches([tree,row,row,leaf],"fixture.txt")),2)
        baseleaf=replace(leaf,text=None)
        merged=core.merge_mr_text_scan([tree,row,baseleaf],[leaf])
        self.assertEqual(merged,[tree,row,leaf])
        self.assertEqual(core.mr_changed_file_matches(merged,"fixture.txt"),[row])
        self.assertEqual(len(core.mr_changed_file_matches(core.merge_mr_text_scan([tree,row,row,baseleaf],[leaf]),"fixture.txt")),2)
        with self.assertRaises(core.CoreUnavailable):core.mr_changed_file_matches([tree,row,leaf],"other.txt")

    @unittest.skipUnless(os.environ.get("GE_AX_MR82_RAW"),"authenticated signed #82 raw artifact not supplied")
    def test_replay_actual_signed_mr82_partial_identity_not_tree_pass(self):
        p=Path(os.environ["GE_AX_MR82_RAW"])
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),
            "20a5e894a8441907f83d428b909502f68a37e9b023e5e5b1515fccd6d950e108")
        with zipfile.ZipFile(p) as z:
            identity=json.loads(z.read("source-identity.json"))
            self.assertEqual(identity["sourceSha"],"5c695b5cae6c745e7dbce16785f42ccfde8e7d23")
            self.assertEqual(identity["sourceTree"],"a5325c65d2bcf5f6c3e8afc68d18bf4b65640fe3")
            self.assertTrue(identity["productEquivalent"])
            raw=json.loads(z.read("signed-forge-mr-core-ax-controls.json"))
            for e in raw:
                self.assertFalse(e["ocrFallback"])
                self.assertEqual(hashlib.sha256(z.read(e["screenshot"])).hexdigest(),e["screenshotSha256"])
            self.assertTrue(any(e["node"]["attrs"].get("id")==core.work_document_tab_id(
                ["gitlab.e2e.test","team/project",4]) and e["node"]["states"]["SELECTED"] for e in raw))
            self.assertTrue(any(e["semanticTarget"]=="Changes (1)" and e["node"]["states"]["PRESSED"] for e in raw))
            self.assertFalse(any(e["node"]["name"]=="Changed files" for e in raw))
            self.assertFalse(any(e["node"]["attrs"].get("computed-role")=="treeitem" for e in raw))
            checks=[json.loads(l) for l in z.read("external-checks.jsonl").splitlines()]
            self.assertEqual([e["caseId"] for e in checks],["GE-MR-001"])
            report=json.loads(z.read("signed-forge-external-report.json"))
            self.assertEqual(report["outcome"],"failed")
            self.assertFalse(report["baselineAdmission"])
            self.assertEqual(report["beforeGit"],report["afterGit"])
            route="/api/v4/projects/team%2Fproject/merge_requests/4/changes"
            self.assertTrue(any(e["path"]==route and e["method"]=="GET" and e["processes"] for e in report["appTraces"]))
            self.assertTrue(any(e["path"]==route and e["status"]==200 and e["account"]=="fixture-user"
                for e in report["journal"] if e["stage"]=="released"))

    @unittest.skipUnless(os.environ.get("GE_AX_MR93_RAW"),"authenticated signed #93 raw artifact not supplied")
    def test_replay_actual_signed_mr93_generic_native_tree_mapping(self):
        p=Path(os.environ["GE_AX_MR93_RAW"])
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),
            "93dea8d17ae331a607ffc687b92da5ad889f2178f5fcea5d7cb5d2d0fdbd7b6c")
        with zipfile.ZipFile(p) as z:
            identity=json.loads(z.read("source-identity.json"))
            self.assertEqual(identity["sourceSha"],"0fa07da9f017452a830db19a56f2c5da6d8aea8e")
            self.assertEqual(identity["sourceTree"],"09a6b0aa0901c8183aacc9fc9436c3de724dd446")
            rows=json.loads(z.read("signed-forge-mr-core-identity-diagnostics.json"))["mr-changed-file"]["candidates"]
            self.assertEqual(len(rows),1)
            raw=rows[0]
            self.assertEqual((raw["name"],raw["role"],raw["attrs"]["computed-role"],raw["attrs"]["xml-roles"]),
                ("Changed files","section","generic","tree"))
            observed=node(raw["name"],raw["role"],tuple(tuple(x) for x in raw["ancestor"]),
                tuple(raw["rect"]),attrs=raw["attrs"],states=raw["states"])
            self.assertTrue(core.declared_role(observed,"tree","div"))
            self.assertFalse(core.declared_role(replace(observed,attrs={**observed.attrs,"xml-roles":"generic"}),"tree","div"))
            # The raw report has no observed treeitem or full Diff assertion.
            self.assertFalse(any(row["attrs"]["xml-roles"]=="treeitem" for row in rows))
            self.assertEqual(core.mr_changed_file_matches([observed],"fixture.txt"),[])
            report=json.loads(z.read("signed-forge-external-report.json"))
            self.assertEqual(report["outcome"],"failed");self.assertFalse(report["baselineAdmission"])
            self.assertEqual([json.loads(l)["caseId"] for l in z.read("external-checks.jsonl").splitlines()],["GE-MR-001"])

    def test_xml_roles_exact_even_with_observed_generic_projection(self):
        anc=(("landmark","File list"),)
        tree=node("Changed files","section",anc,rect=(8,210,250,480),
            attrs={"computed-role":"generic","xml-roles":"tree","tag":"div","toolkit":"WebKitGTK"})
        row=node("fixture.txt","section",anc+(("section","Changed files"),),rect=(8,240,250,30),
            attrs={"computed-role":"generic","xml-roles":"treeitem","tag":"button","toolkit":"WebKitGTK"})
        self.assertEqual(core.mr_changed_file_matches([tree,row],"fixture.txt"),[row])
        for bad in [replace(row,attrs={**row.attrs,"xml-roles":"generic"}),
                    replace(row,attrs={**row.attrs,"computed-role":"button"}),
                    replace(row,ancestry=anc+(("section","Local Changes"),))]:
            self.assertEqual(core.mr_changed_file_matches([tree,bad],"fixture.txt"),[])

    @unittest.skipUnless(os.environ.get("GE_AX_MR105_RAW"),"authenticated signed #105 raw artifact not supplied")
    def test_replay_actual_signed_mr105_selected_aggregate_with_exact_git_fixture(self):
        p=Path(os.environ["GE_AX_MR105_RAW"])
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),
            "5ab259b722930565e345786a2f063a1832f529e023fa55c05e407be0e5508eda")
        with zipfile.ZipFile(p) as z:
            self.assertIsNone(z.testzip())
            identity=json.loads(z.read("source-identity.json"))
            self.assertEqual(identity["sourceSha"],"4ab68803379771c32732f3260b037af67b63c918")
            self.assertEqual(identity["sourceTree"],"f7f73f4b3f2a277fd9af2c0e8e656f3dac88bd19")
            self.assertTrue(identity["productEquivalent"]);self.assertEqual(identity["nonTestChanges"],[])
            rows=json.loads(z.read("signed-forge-mr-core-identity-diagnostics.json"))["mr-changed-file"]["candidates"]
            self.assertEqual(len(rows),3)
            # Raw failure diagnostic omits process fields; only the same live
            # observer's semantic geometry/state/lineage is being replayed.
            # The actual match requires equal PID/executable in the live scan.
            def read(raw):
                return node(raw["name"],raw["role"],tuple(tuple(x) for x in raw["ancestor"]),
                    tuple(raw["rect"]),attrs=raw["attrs"],states=raw["states"])
            nodes=list(map(read,rows))
            tree=nodes[0];row=nodes[2]
            self.assertEqual((row.role,row.name,row.attrs["computed-role"],row.attrs["xml-roles"],
                 row.attrs["tag"],row.attrs["toolkit"]),("button","fixture.txt\n\n1 line added, 1 line deleted","button","treeitem","button","WebKitGTK"))
            self.assertTrue(row.states["SELECTED"])
            self.assertEqual(core.mr_changed_file_matches(nodes,"fixture.txt",("ENABLED","SENSITIVE","SELECTED")),[row])
            self.assertEqual(core.mr_changed_file_matches([*nodes,row],"fixture.txt",("SELECTED",)),[row,row])
            # Existing actual driver rejects multiple candidates before input.
            d=Mock();a=Mock();ax=Mock();ax.scan.return_value=[*nodes,row]
            with self.assertRaises(core.CoreUnavailable):
                core.CoreAX(d,a,ax).mr_changed_file("fixture.txt",click=True)
            a.command.assert_not_called();d.verify.assert_not_called()
            self.assertEqual(core.mr_changed_file_matches([nodes[1],row],"fixture.txt"),[])
            for bad in [
                replace(row,name="other.txt\n\n1 line added, 1 line deleted"),
                replace(row,name="fixture.txt.bak\n\n1 line added, 1 line deleted"),
                replace(row,name="x\nfixture.txt\n\n1 line added, 1 line deleted"),
                replace(row,name="fixture.txt\n\n2 lines added, 1 line deleted"),
                replace(row,name=row.name+"\nextra"),
                replace(row,attrs={**row.attrs,"xml-roles":"button"}),
                replace(row,attrs={**row.attrs,"computed-role":"generic"}),
                replace(row,attrs={**row.attrs,"tag":"div"}),
                replace(row,attrs={**row.attrs,"toolkit":"other"}),
                replace(row,role="section"),
                replace(row,ancestry=tree.ancestry+(("section","Local Changes"),)),
                replace(row,ancestry=tree.ancestry+((tree.role,tree.name),("section","Other"))),
                replace(row,pid=row.pid+1),
                replace(row,executable="/foreign/app"),
                replace(row,rect=(900,247,256,28)),
                replace(row,states={**row.states,"SELECTED":False}),
            ]:
                self.assertEqual(core.mr_changed_file_matches([tree,nodes[1],bad],"fixture.txt",("SELECTED",)),[])
            report=json.loads(z.read("signed-forge-external-report.json"))
            self.assertEqual(report["outcome"],"failed");self.assertFalse(report["baselineAdmission"])
            self.assertEqual(report["beforeGit"],report["afterGit"])
            self.assertEqual(report["beforeGit"][0]["file"],"before\n")
            self.assertEqual(report["beforeGit"][1]["file"],"local-unstaged\n")
            check=[json.loads(l) for l in z.read("external-checks.jsonl").splitlines()]
            self.assertEqual([e["caseId"] for e in check],["GE-MR-001"])
            raw=json.loads(z.read("signed-forge-mr-core-ax-controls.json"))
            self.assertEqual(len(raw),16)
            for e in raw:
                self.assertFalse(e["ocrFallback"])
                self.assertEqual(hashlib.sha256(z.read(e["screenshot"])).hexdigest(),e["screenshotSha256"])
            self.assertFalse(any(e["semanticTarget"]=="MR Changed files: fixture.txt" for e in raw))
            route="/api/v4/projects/team%2Fproject/merge_requests/4/changes"
            self.assertTrue(any(e["path"]==route and e["method"]=="GET" and e["processes"] for e in report["appTraces"]))
            self.assertTrue(any(e["path"]==route and e["status"]==200 and e["account"]=="fixture-user"
                for e in report["journal"] if e["stage"]=="released"))
        # Independently exercise Git's real numstat with the fixture source
        # contract, not a fabricated count inferred from the accessible name.
        with tempfile.TemporaryDirectory(prefix="ge-mr-count-replay-") as tmp:
            a=Path(tmp)/"before";b=Path(tmp)/"after"
            a.write_bytes(b"before\n");b.write_bytes(b"after\n")
            r=subprocess.run(["git","diff","--no-index","--numstat",str(a),str(b)],capture_output=True,check=False)
            self.assertEqual(r.returncode,1)
            self.assertEqual(r.stdout.split(b"\t")[:2],[b"1",b"1"])
        # Replay proves exact selected native candidate and fixture counts,
        # not the missing new click, Diff text or Review postcondition.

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
        self.assertEqual(ui.mr_changed_file.call_count,2)
        self.assertEqual(ui.mr_changed_file.call_args_list[0].kwargs,{"click":True})
        self.assertEqual(ui.mr_changed_file.call_args_list[1].kwargs,{"selected":True})
        with self.assertRaises(core.CoreUnavailable):core.mr_diff_path(ui,**args,changes_label="Changes")
    def test_scope_explicit_lanes_and_no_ocr_call(self):
        self.assertEqual(core.LANES,{"core-git":"GE-GIT-001","core-repo":"GE-REP-001",
            "core-worktree":"GE-WT-001","core-local-diff":"diff-core"})
        script=(here/"e2e-packaged-ax-core.py").read_text()
        for token in ("self.d.click_text(","self.d.expect_text(","execute_script","dispatchEvent","invoke_action","set_text_contents"):
            self.assertNotIn(token,script)
if __name__=="__main__":unittest.main()
