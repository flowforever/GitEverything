#!/usr/bin/env python3
"""Explicit AX-first signed release core candidates.

No OCR, WebDriver, DOM or AX mutation. Native X11 acts only on a unique,
reobserved app-owned accessible control in the real signed package window.
Roles are source-derived candidates; actual AT-SPI exposure is unverified.
The existing Git fixture and independent Git outcomes are reused unchanged.
"""
from __future__ import annotations
from dataclasses import asdict
import importlib.util
import json
import os
from pathlib import Path
import sys
import time
from urllib.parse import quote

LANES={"core-git":"GE-GIT-001","core-repo":"GE-REP-001",
       "core-worktree":"GE-WT-001","core-local-diff":"diff-core"}
NAV={"page tab","tab","push button","toggle button","radio button","link"}
TABS={"page tab","tab","radio button"}
BUTTON={"push button","toggle button","button"}
TEXT={"heading","label","static","text","paragraph","section"}
ENTRY={"entry","text"}
OPTION={"option","list item","list box option"}
LIST={"list box","listbox","list"}
TREE={"tree","tree table"}
TREEITEM={"tree item","treeitem"}
GROUP={"grouping","panel","section","group","landmark"}
DIALOG={"dialog","alert"}
READONLY=TEXT|GROUP
FILENAME={"Alpha.txt","Beta.txt"}
class CoreUnavailable(RuntimeError):pass

def require(ok,msg):
    if not ok:raise CoreUnavailable(msg)

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec);sys.modules[name]=module
    spec.loader.exec_module(module);return module

def bbox(n):
    x,y,w,h=n.rect
    return (x,y,x+w,y+h)

def eligible(n,roles,region=None,positive=(),negative=()):
    if n.role not in roles or n.rect is None:return False
    if not all(n.states.get(k) is True for k in ("VISIBLE","SHOWING",*positive)):return False
    if not all(n.states.get(k) is False for k in ("DEFUNCT",*negative)):return False
    x0,y0,x1,y1=bbox(n)
    return x0<x1 and y0<y1 and (region is None or
       region[0]<=x0 and region[1]<=y0 and x1<=region[2] and y1<=region[3])

def ancestry_has(n,roles,names):
    return any(role in roles and name in names for role,name in n.ancestry)

def exact_matches(nodes,names,roles,region=None,positive=(),negative=(),ancestor=None,placeholder=False,description=None,value=None):
    """Never fuzzy matching, normalization, substring label selectors or OCR."""
    result=[]
    for n in nodes:
        if not eligible(n,roles,region,positive,negative):continue
        matched=n.name in names
        if placeholder:
            # Whitelisted accessibility placeholder/description fields only.
            # No searching arbitrary attributes for a matching value.
            matched=matched or any(n.attrs.get(k) in names for k in ("placeholder-text","placeholder")) or n.description in names
        if not matched:continue
        if description is not None and n.description!=description:continue
        if ancestor and not ancestry_has(n,*ancestor):continue
        if value is not None and n.text!=value:continue
        result.append(n)
    return result

def encode_component(value):
    # Exact JavaScript encodeURIComponent alphabet. Repository grid option IDs
    # are injective path encodings, unlike the old punctuation-folding list ID.
    return quote(value,safe="~!*'()")

def repo_grid_option_id(path):
    return "repo-grid-"+encode_component(str(path))

def work_document_tab_id(identity):
    return "work-tab-"+encode_component(json.dumps(identity,ensure_ascii=False,separators=(",",":")))

def id_matches(nodes,dom_id,computed_role,region=None,positive=(),ancestor=None,tag="button"):
    # Actual raw 0.15.111 AX notes exposed id, computed-role, xml-roles and
    # toolkit on owned WebKit nodes. Match only exact declared ARIA role and
    # source-derived stable ID, NOT role-name guesses or substring labels.
    out=[]
    for n in nodes:
        if not eligible(n,{n.role},region,positive):continue
        if n.attrs.get("id")!=dom_id or n.attrs.get("computed-role")!=computed_role:continue
        if n.attrs.get("xml-roles")!=computed_role or n.attrs.get("toolkit")!="WebKitGTK":continue
        if n.attrs.get("tag")!=tag:continue
        if ancestor and not ancestry_has(n,*ancestor):continue
        out.append(n)
    return out

def identity_diagnostics(nodes,dom_id,computed_role,ancestor=None,region=None):
    # Only exposed synthetic app semantic candidates, never arbitrary text
    # contents/values or unrelated applications. Retain bounded failure data.
    rows=[]
    for n in nodes:
        identity=n.attrs.get("id")
        if not (identity==dom_id or
            (n.attrs.get("computed-role")==computed_role and
             (ancestor is None or ancestry_has(n,*ancestor)))):continue
        if n.rect is None:continue
        rows.append({"role":n.role,"name":n.name,"rect":n.rect,
            "states":{k:n.states.get(k) for k in ("VISIBLE","SHOWING","ENABLED","SENSITIVE","DEFUNCT","SELECTED")},
            "attrs":{k:n.attrs.get(k) for k in ("id","computed-role","xml-roles","tag","toolkit")},
            "ancestor":n.ancestry,"inRegion":eligible(n,{n.role},region)})
        if len(rows)>=64:break
    return {"expectedId":dom_id,"expectedComputedRole":computed_role,"candidates":rows}

def structural_matches(nodes,name,target_roles,container,region=None,positive=()):
    """Match exact option name or an exact visible text leaf with its real
    ancestor. No text prefix, no neighboring row, no arbitrary geometry."""
    target=[n for n in nodes if eligible(n,target_roles,region,positive) and
        ancestry_has(n,*container)]
    leaf=[n for n in nodes if n.name==name and eligible(n,TEXT,region)]
    result=[]
    for n in target:
        if n.name==name or any(
            len(k.ancestry)>len(n.ancestry) and
            k.ancestry[:len(n.ancestry)+1]==n.ancestry+((n.role,n.name),)
            and bbox(n)[0]<=bbox(k)[0] and bbox(n)[1]<=bbox(k)[1]
            and bbox(k)[2]<=bbox(n)[2] and bbox(k)[3]<=bbox(n)[3]
            for k in leaf):
            result.append(n)
    return result

def declared_role(n,role,tag):
    # Source declares role=tree/treeitem (DetailRail/PrFilesTree). WebKitGTK
    # native role names may differ; require exact exposed ARIA semantics rather
    # than allowing a generic role based on geometry or a nearby label.
    # Authenticated #93 projects div[role=tree] as native section with
    # computed-role generic, but exact xml-roles tree. Preserve exact declared
    # role, source tag and owned toolkit. Only this scoped MR tree helper uses
    # the observed generic mapping; no arbitrary label or coordinate fallback.
    return (n.attrs.get("xml-roles"),n.attrs.get("tag"),n.attrs.get("toolkit"))==(role,tag,"WebKitGTK") and (
        n.attrs.get("computed-role") in {role,"generic"})

def exact_mr_aggregate_treeitem(n,tree,filename):
    # #105 raw: actual selected native button, computed-role button but exact
    # xml-roles treeitem; WebKitGTK exposes the full filename and exact
    # line-count summary as a single accessible name. Native role and both
    # attributes must match; do not broaden the generic role matcher.
    # The caller's actual immutable Git snapshot independently requires
    # exactly one file, one addition and one deletion before this helper.
    if tree is None or filename!="fixture.txt":return False
    if (n.role,n.attrs.get("computed-role"),n.attrs.get("xml-roles"),
        n.attrs.get("tag"),n.attrs.get("toolkit"))!=(
            "button","button","treeitem","button","WebKitGTK"):return False
    if (tree.role,tree.name,tree.attrs.get("computed-role"),tree.attrs.get("xml-roles"),
        tree.attrs.get("tag"),tree.attrs.get("toolkit"))!=(
            "section","Changed files","generic","tree","div","WebKitGTK"):return False
    if not ancestry_has(tree,{"landmark"},{"File list"}) or not ancestry_has(tree,{"scroll pane"},{"!4 Synthetic change 4"}):return False
    if n.ancestry!=tree.ancestry+((tree.role,tree.name),("section","")):return False
    if n.pid!=tree.pid or n.executable!=tree.executable:return False
    if not (bbox(tree)[0]<=bbox(n)[0] and bbox(tree)[1]<=bbox(n)[1] and
            bbox(n)[2]<=bbox(tree)[2] and bbox(n)[3]<=bbox(tree)[3]):return False
    # Exact complete first line, separator and independently pinned summary,
    # not a substring, prefix, or arbitrary accessible text. No other paths,
    # hidden local entries, alternative count, or additional label accepted.
    return n.name==filename+"\n\n1 line added, 1 line deleted"


def mr_changed_file_matches(nodes,filename,positive=()):
    require(filename=="fixture.txt","exact one-file synthetic MR fixture required")
    trees=[n for n in nodes if n.name=="Changed files" and
        eligible(n,{n.role}) and declared_role(n,"tree","div")]
    require(len(trees)<=1,"ambiguous exact MR Changed files tree")
    def in_tree(n):
        if trees:
            tree=trees[0]
            prefix=tree.ancestry+((tree.role,tree.name),)
            return n.ancestry[:len(prefix)]==prefix
        # A container may have clipped/empty geometry and thus no visible
        # Component record. An actually exposed exact tree ancestor is still
        # required in the owned row's AX lineage, never an arbitrary parent.
        return ancestry_has(n,TREE,{"Changed files"})
    def in_local(n):
        return any(name in {"Local Changes","Local changed files"} for _,name in n.ancestry)
    matches=[]
    for n in nodes:
        if not (eligible(n,{n.role},positive=positive) and in_tree(n) and not in_local(n)):continue
        if exact_mr_aggregate_treeitem(n,trees[0] if trees else None,filename):
            matches.append(n);continue
        if not declared_role(n,"treeitem","button"):continue
        prefix=n.ancestry+((n.role,n.name),)
        leaves=[k for k in nodes if k.ancestry[:len(prefix)]==prefix and
            eligible(k,TEXT) and (k.name==filename or k.text==filename) and
            k.states.get("EDITABLE") is not True and bbox(n)[0]<=bbox(k)[0] and
            bbox(n)[1]<=bbox(k)[1] and bbox(k)[2]<=bbox(n)[2] and bbox(k)[3]<=bbox(n)[3]]
        if n.name==filename or n.text==filename or leaves:matches.append(n)
    return matches

def merge_mr_text_scan(nodes,text):
    # Two independent scans of the same verified app may return one node with
    # and without Text. Preserve simultaneous duplicate native rows as
    # ambiguity; enrich only a unique identity, never collapse duplicates.
    out=list(nodes)
    def key(n):return (n.name,n.role,n.pid,n.executable,n.rect,n.ancestry)
    for n in text:
        found=[i for i,base in enumerate(out) if key(n)==key(base)]
        if len(found)==1:
            if n.attrs==out[found[0]].attrs and n.states==out[found[0]].states:
                out[found[0]]=n
        elif not found:out.append(n)
    return out

def mr_tree_diagnostics(nodes,filename):
    # Only synthetic exact named container or source-declared treeitem and
    # exact basename candidates. No raw application text dump.
    rows=[]
    for n in nodes:
        if not (n.name=="Changed files" or n.attrs.get("xml-roles")=="treeitem"
                or ancestry_has(n,{r for r,_ in n.ancestry},{"Changed files"})
                or n.name==filename or n.text==filename):continue
        rows.append({"role":n.role,"name":n.name,"rect":n.rect,
            "states":{k:n.states.get(k) for k in ("VISIBLE","SHOWING","ENABLED","SENSITIVE","DEFUNCT","SELECTED")},
            "attrs":{k:n.attrs.get(k) for k in ("computed-role","xml-roles","tag","toolkit")},
            "ancestor":n.ancestry})
        if len(rows)>=64:break
    return {"expectedTree":"Changed files","expectedFile":filename,"candidates":rows}

def row_path_matches(nodes,full,branch):
    # PathText renders directory and slash+basename as two adjacent spans.
    # Require the exact two parts (or single full path) AND exact branch under
    # one accessible list item; do not search an arbitrary tail occurrence.
    parts=Path(full);directory=str(parts.parent);tail="/"+parts.name
    leaves=[n for n in nodes if eligible(n,TEXT|LIST) and n.name in {full,directory,tail,branch}]
    result=[]
    for row in nodes:
        if not eligible(row,OPTION):continue
        prefix=row.ancestry+((row.role,row.name),)
        rr=bbox(row)
        values={n.name for n in leaves if n.ancestry[:len(prefix)]==prefix and
            rr[0]<=bbox(n)[0] and rr[1]<=bbox(n)[1] and
            bbox(n)[2]<=rr[2] and bbox(n)[3]<=rr[3]}
        if branch in values and (full in values or {directory,tail}<=values):result.append(row)
    return result


class CoreAX:
    def __init__(self,driver,adapter,observer=None,root=None,profile=None):
        self.d=driver;self.adapter=adapter
        self.ax=observer if observer is not None else adapter.AccessibilityObserver(driver)
        self.root=root;self.profile=profile
        self.events=[];self.identity_notes={};self.current_repo=None;self.input_label=None;self.input_value=None
    @property
    def last(self):return self.d.last
    def geometry(self):return self.d.geometry()
    def navigation_region(self):return self.d.navigation_region()
    def _wait(self,search,context,timeout=25):
        deadline=time.monotonic()+timeout
        while True:
            result=search()
            require(len(result)<=1,"ambiguous owned visible AX control: "+context)
            if result:return result[0]
            if time.monotonic()>=deadline:raise CoreUnavailable("unavailable exact AX control: "+context)
            time.sleep(.3)
    def _record(self,node,context,native=None):
        shot=self.d.screenshot("core-ax-observation")
        proof={"semanticTarget":context,"node":asdict(node),"screenshot":shot.name,
               "screenshotSha256":self.adapter.sha(shot.read_bytes()),"ocrFallback":False}
        if native is not None:proof["nativeClick"]=native
        self.events.append(proof)
        require(len(self.events)<=384,"too many core AX observations")
        self.d.last.update({"axObservation":proof,"ocrFallback":False})
        return proof
    def _act(self,search,context,click=False,timeout=25):
        first=self._wait(search,context,timeout)
        if not click:
            self._record(first,context);return bbox(first)
        # Reverify exact semantic identity AND current geometry before native
        # input. Never click an arbitrary ancestor inferred from text alone.
        self.d.verify()
        proof=self._record(first,context)
        second=self._wait(search,context,timeout)
        require(first==second,"AX target changed before native click: "+context)
        self.d.verify()
        x,y,w,h=second.rect;px=x+w//2;py=y+h//2
        ww,hh=self.d.geometry()
        require(0<=px<ww and 0<=py<hh,"native pointer outside verified window")
        self.adapter.command("xdotool","mousemove","--window",str(self.d.window_id),
            str(px),str(py),"click","1",timeout=15)
        self.d.verify()
        proof["nativeClick"]=[px,py]
        return bbox(second)
    def control(self,name,roles,region=None,click=False,positive=(),negative=(),ancestor=None,
                placeholder=False,description=None,value=None,aliases=(),timeout=25):
        names={name,*aliases}
        required=tuple(dict.fromkeys((*positive,*(("ENABLED","SENSITIVE") if click else ()))))
        def search():
            # Placeholder identity can be exposed only via AX attribute. Scan
            # role-filtered nodes in already isolated synthetic app; retain
            # solely the exact matched node and no arbitrary input values.
            scoped=None if placeholder else names
            nodes=self.ax.scan(scoped,roles,text_only=value is not None)
            return exact_matches(nodes,names,roles,region,required,negative,ancestor,
                                 placeholder,description,value)
        return self._act(search,name,click,timeout)
    def control_by_id(self,dom_id,computed_role,region=None,click=False,positive=(),
                      ancestor=None,tag="button",timeout=25):
        required=tuple(dict.fromkeys((*positive,*(("ENABLED","SENSITIVE") if click else ()))))
        def search():
            # No role-name filter: actual WebKitGTK names "button" vs "push
            # button"; the exact AX ID and declared ARIA role bind identity.
            # scan only already verified owned app; no DOM query/AX actions.
            nodes=self.ax.scan(None,None)
            result=id_matches(nodes,dom_id,computed_role,region,required,ancestor,tag)
            self.identity_notes[dom_id]=identity_diagnostics(nodes,dom_id,computed_role,ancestor,region)
            return result
        return self._act(search,dom_id,click,timeout)
    def structural(self,name,roles,container,region=None,click=False,positive=(),timeout=25):
        required=tuple(dict.fromkeys((*positive,*(("ENABLED","SENSITIVE") if click else ()))))
        def search():
            nodes=self.ax.scan(None,roles|TEXT)
            return structural_matches(nodes,name,roles,container,region,required)
        return self._act(search,name,click,timeout)
    def mr_changed_file(self,filename,click=False,selected=False,timeout=25):
        required=tuple(dict.fromkeys((*(("ENABLED","SENSITIVE") if click else ()),
                                    *(("SELECTED",) if selected else ()))))
        def search():
            nodes=self.ax.scan(None,None)
            # Exact read-only Text leaf may be exposed with empty accessible
            # name, as confirmed by prior signed MR title observations.
            text=self.ax.scan(set(),text_needles=(filename,),text_only=True)
            nodes=merge_mr_text_scan(nodes,text)
            self.identity_notes["mr-changed-file"]=mr_tree_diagnostics(nodes,filename)
            return mr_changed_file_matches(nodes,filename,required)
        return self._act(search,"MR Changed files: "+filename,click,timeout)

    def wait_ready(self,timeout=45):
        return self.control_by_id("work-tab-repositories","tab",self.navigation_region(),
            positive=("ENABLED","SENSITIVE"),ancestor=({"page tab list"},{"Work documents"}),timeout=timeout)
    def open_repositories(self):
        self.wait_ready()
        self.current_repo=None
        return self.control_by_id("work-tab-repositories","tab",self.navigation_region(),
            click=True,ancestor=({"page tab list"},{"Work documents"}))
    def expect_repositories_surface(self):
        self.control("Open repository",BUTTON,self.navigation_region(),positive=("ENABLED","SENSITIVE"))
        self.control("All worktrees",TEXT)
        heading=self.control("Local repositories",TEXT)
        self.control_by_id("repo-list-listbox","listbox",tag="div")
        return heading
    def _registered(self,name):
        require(self.root is not None and self.profile is not None,"fixture registry unavailable")
        require(name in {"FixtureRepo","FixtureBeta","DiffFixture"},"unexpected synthetic checkout")
        repo=self.root/name; path=self.profile/"settings.json"
        require(repo.resolve(strict=True)==repo and repo.is_dir() and
                path.is_file() and not path.is_symlink(),"exact private fixture path required")
        rows=json.loads(path.read_text())["settings"]["recentRepos"]
        matching=[r for r in rows if r.get("name")==name]
        require(len(matching)==1 and matching[0]["path"]==str(repo),"ambiguous configured checkout")
        return repo
    def repo_card(self,name):
        repo=self._registered(name)
        # Raw hosted signed Repositories shows Grid selected (no list-mode
        # fallback) and exact AX listbox ID/role. The released RepoList.tsx
        # gives each grid option an injective encoded path accessibility ID.
        # The option's accessible name may aggregate path/branch, and child
        # static text can be flattened by native AX. Do not guess a label or
        # click a nearby coordinate. Validate path ID + declared role in
        # live owned AX, then exact selected workspace tab by source ID.
        area=self.control_by_id("repo-list-listbox","listbox",tag="div")
        bounds=self.control_by_id(repo_grid_option_id(repo),"option",region=area,
            click=True,ancestor=({"list box"},{"Repositories"}))
        self.current_repo=name
        self._active_repo()
        return bounds
    def _active_repo(self):
        require(self.current_repo is not None,"no validated exact checkout")
        repo=self._registered(self.current_repo)
        self.control_by_id(work_document_tab_id(["repository",str(repo)]),"tab",
            self.navigation_region(),positive=("SELECTED",),
            ancestor=({"page tab list"},{"Work documents"}))
    def _input(self,name,click=False,value=None,focused=False):
        require(name in {"Commit title","Branch name","Folder"},"unexpected input")
        region=None
        ancestor=(GROUP,{"Commit form"}) if name=="Commit title" else (DIALOG,{"New worktree"})
        # Only Commit title has placeholder-based name in production. Worktree
        # inputs have explicit label association; require exact input name.
        positive=("EDITABLE","ENABLED","SENSITIVE",*(("FOCUSED",) if value is not None or focused else ()))
        return self.control(name,ENTRY,region,click,positive,ancestor=ancestor,
            placeholder=name=="Commit title",value=value)
    def _commit_disclosure(self,click):
        # Source has aria-label Commit and aria-describedby "1 staged file".
        # The text count alone is not a clickable control.
        def search():
            nodes=self.ax.scan({"Commit"},BUTTON)
            return exact_matches(nodes,{"Commit"},BUTTON,positive=("ENABLED","SENSITIVE"),
                ancestor=(GROUP,{"Commit form"}),description="1 staged file")
        found=self._wait(search,"Commit disclosure")
        if found.states.get("EXPANDED") is True:
            self._record(found,"Commit form already expanded");return bbox(found)
        require(found.states.get("EXPANDED") is False or found.states.get("COLLAPSED") is True,
                "Commit disclosure expanded state unavailable")
        return self._act(search,"Commit disclosure",click)
    def _linked_row(self,name):
        path=str(self.root/name)
        def search():
            nodes=self.ax.scan(None,TEXT|OPTION|LIST)
            return row_path_matches(nodes,path,"FixtureWorktree")
        return self._act(search,path)
    def expect_text(self,name,timeout=25,region=None):
        # Compatibility facade only for enumerated existing core scenario
        # semantic labels; unsupported names fail immediately, never OCR.
        if name=="Local repositories":return self.expect_repositories_surface()
        if name=="Changes":
            self._active_repo()
            return self.control("Changes",TABS,self.navigation_region(),positive=("SELECTED",),aliases=("Changes 1",),timeout=timeout)
        if name in {"Stage all","Unstage all","Commit (1) to main","Create worktree"}:
            return self.control(name,BUTTON,region,positive=("ENABLED","SENSITIVE"),timeout=timeout)
        if name in {"Commit title","Branch name","Folder"}:return self._input(name)
        if name=="Based on":
            return self.control("Based on",{"combo box","push button","button"},ancestor=(DIALOG,{"New worktree"}),timeout=timeout)
        if name=="No local changes":return self.control(name,TEXT,timeout=timeout)
        if self.input_label and name==self.input_value:
            return self._input(self.input_label,value=name)
        if name in {"FixtureLinkedAlpha","FixtureLinkedBeta"}:return self._linked_row(name)
        raise CoreUnavailable("unimplemented exact core AX observation: "+name)
    def click_text(self,name,timeout=25,region=None):
        if name in {"FixtureRepo","FixtureBeta","DiffFixture"}:return self.repo_card(name)
        if name=="1 staged file":
            self._active_repo();return self._commit_disclosure(True)
        if name in {"Commit title","Branch name","Folder"}:
            self.input_label=name;self.input_value=None
            return self._input(name,click=True)
        if name=="Worktrees":
            self._active_repo()
            return self.control(name,TABS,region or self.navigation_region(),click=True,timeout=timeout)
        if name=="Create worktree":
            # Modal may intentionally remove background tab from AX tree.
            # Require the exact prior repo identity, dialog and verified input.
            require(self.current_repo in {"FixtureRepo","FixtureBeta"} and self.input_label=="Folder",
                    "no exact source checkout/worktree dialog")
            expected=str(self.root/("FixtureLinkedAlpha" if self.current_repo=="FixtureRepo" else "FixtureLinkedBeta"))
            require(self.input_value==expected,"wrong synthetic linked destination")
            self._input("Folder",value=expected)
            result=self.control(name,BUTTON,region,click=True,ancestor=(DIALOG,{"New worktree"}),timeout=timeout)
            self.input_label=None;self.input_value=None
            return result
        if name in {"Stage all","Unstage all","Commit (1) to main","New worktree"}:
            self._active_repo()
            result=self.control(name,BUTTON,region,click=True,timeout=timeout)
            if name=="Commit (1) to main":
                self.input_label=None;self.input_value=None
            return result
        raise CoreUnavailable("unimplemented exact core AX click: "+name)
    def type_text(self,value):
        require(self.input_label is not None,"unscoped native text input refused")
        self._input(self.input_label,focused=True)
        self.d.type_text(value);self.input_value=value
    def keys(self,*values):
        require(values==("ctrl+a",) and self.input_label is not None,"unsupported core native key sequence")
        self._input(self.input_label,focused=True)
        self.d.keys(*values)
    def screenshot(self,label):
        path=self.d.screenshot(label)
        if self.events:self.d.last.update({"lastAXObservation":self.events[-1],"ocrFallback":False})
        return path
    def record(self,case,check,details):
        require(self.events,"native AX proof missing")
        self.d.record(case,check,dict(details,interaction="AX-targeted native X11; no OCR",
            AXObservations=list(self.events),scope="signed production package non-admission partial subcheck"))

def local_diff(f,ui,root,repo,manifest):
    ui.open_repositories();ui.expect_repositories_surface();ui.repo_card(repo.name)
    ui.expect_text("Changes")
    tree=(LIST,{"Changed files"})
    pane=ui.control("Changed files",LIST)
    ui.structural("Alpha.txt",OPTION,tree,region=pane,click=True)
    group=ui.control("Diff of Alpha.txt",GROUP)
    # Read actual accessible source exact marker only, scoped to selected Diff
    # group and verified synthetic Git snapshots. No OCR substitution.
    for token in ("BEFORE ALPHA ORANGE","AFTER ALPHA GREEN"):
        observed=ui.ax.text_observation(token,region=group)
        ui.events.append({"exactSourceToken":token,**observed})
    f.invariant(repo,manifest)
    ui.record("GE-DIF-001","actual signed local Repo Diff exact Alpha old/new token through AX selected file",
      {"localRepo":str(repo),"head":manifest["head"],"sourceScope":"Repo Changes only; not MR or Commit"})
    ui.structural("Beta.txt",OPTION,tree,region=pane,click=True)
    group=ui.control("Diff of Beta.txt",GROUP)
    for token in ("BEFORE BETA ORANGE","AFTER BETA GREEN"):
        observed=ui.ax.text_observation(token,region=group)
        ui.events.append({"exactSourceToken":token,**observed})
    f.invariant(repo,manifest)
    ui.record("GE-DIF-001","actual signed local Repo Diff exact Beta next file via accessible option",
      {"localRepo":str(repo),"head":manifest["head"],"sourceScope":"Repo Changes only; no MR or native keyboard edge claim"})

def mr_diff_path(ui,*,mr_identity,filename,old_token,new_token,assert_fixture_identity,changes_label="Changes (1)"):
    """Optional integration helper for signed synthetic Forge MR lane. Not a
    standalone runtime claim; caller must already have exact authenticated
    MR comparison and active synthetic fixture app, with Git read invariants."""
    require(callable(assert_fixture_identity),"independent synthetic MR fixture oracle required")
    assert_fixture_identity()
    require(mr_identity==["gitlab.e2e.test","team/project",4],"exact synthetic MR identity required")
    tab=work_document_tab_id(mr_identity)
    ui.control_by_id(tab,"tab",ui.navigation_region(),positive=("SELECTED",),
        ancestor=({"page tab list"},{"Work documents"}))
    # Released RemotePrView sectionTabs assigns aria-label "Changes (1)"
    # for the consolidated signed Forge fixture's single immutable diff file.
    # A bare Changes label is not a verified loaded-count control.
    require(changes_label=="Changes (1)","exact one-file synthetic MR section required")
    section=({"navigation","landmark","panel","section"},{"Review sections"})
    ui.control(changes_label,BUTTON,ui.navigation_region(),click=True,ancestor=section)
    ui.control(changes_label,BUTTON,ui.navigation_region(),positive=("PRESSED",),ancestor=section)
    ui.control_by_id(tab,"tab",ui.navigation_region(),positive=("SELECTED",),
        ancestor=({"page tab list"},{"Work documents"}))
    ui.mr_changed_file(filename,click=True)
    ui.mr_changed_file(filename,selected=True)
    group=ui.control("Diff of "+filename,GROUP)
    observations=[ui.ax.text_observation(t,region=group) for t in (old_token,new_token)]
    assert_fixture_identity()
    return {"scope":"actual signed MR source tokens only, not whole Case",
            "exactPath":filename,"observations":observations,"ocrFallback":False}

def main():
    lane=os.environ["GE_UI_AX_SCENARIO"];case=os.environ["GE_UI_CASE"]
    require(LANES.get(lane)==case,"exact AX core scenario mapping required")
    f=load("core_diff_fixture","/diff-fixture.py")
    if lane=="core-local-diff":
        if sys.argv[1:]==["--seed"]:f.main();return
        root,repo,evidence,flavor=f.runtime_paths()
        require(flavor=="core","exact local diff fixture required")
        profile=Path(os.environ["GE_UI_PROFILE"])
    else:
        g=load("core_git_fixture","/git-case.py")
        root,repo,profile=g.paths();evidence=Path(os.environ["GE_UI_EVIDENCE"])
        if sys.argv[1:]==["--seed"]:g.seed(case,root,repo,profile);return
    dmod=load("release_ui","/ui-driver.py");adapter=load("signed_ax","/diff-ax.py")
    if sys.argv[1:]==["--ready"]:
        d=dmod.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],
            os.environ["GE_UI_EXE"],"/evidence/startup","startup")
        ui=CoreAX(d,adapter,root=root,profile=profile)
        try:
            ui.wait_ready()
            with (d.evidence/"ready.json").open("x") as output:
                json.dump({"scope":"actual owned AX startup; no OCR fallback","observation":ui.last},output)
        finally:
            with (d.evidence/"startup-ax-identity-diagnostics.json").open("x") as output:
                json.dump(ui.identity_notes,output,indent=2)
        return
    require(not sys.argv[1:],"unexpected arguments")
    package=f.check_package_proof(root,evidence)
    with (evidence/"core-ax-package.json").open("x") as output:json.dump(package,output)
    d=dmod.ExternalUIDriver.from_env();ui=CoreAX(d,adapter,root=root,profile=profile)
    try:
        if lane=="core-local-diff":
            path=root/"diff-external-fixture.json"
            require(path.is_file() and not path.is_symlink(),"real fixture manifest missing")
            manifest=json.loads(path.read_text())
            require(manifest["repo"]==str(repo) and manifest["releaseSource"]==f.BASELINE and
                    manifest["releaseTree"]==f.BASELINE_TREE and manifest["flavor"]=="core","wrong exact fixture")
            f.invariant(repo,manifest)
            try:local_diff(f,ui,root,repo,manifest)
            finally:f.invariant(repo,manifest)
        else:
            before=g.state(repo)
            g.open_repo(ui,repo.name)
            require(g.state(repo)==before,"opening registered checkout changed exact Git state")
            if lane=="core-git":g.git_commit(ui,repo)
            elif lane=="core-worktree":g.worktree_create(ui,root,repo)
            elif lane=="core-repo":
                ui.record("GE-REP-001","actual signed registered checkout card and exact active repository Changes AX surface",
                          {"repo":str(repo),"head":g.head(repo),"fixtureGitUnchanged":True,"partialCase":True,
                           "remainingGap":"native picker, clone and error retry are distinct"})
    finally:
        # Preserve raw exact selected nodes and native clicks on failure as
        # well as success. Never output a synthetic positive marker.
        with (evidence/"core-ax-raw-controls.json").open("x") as output:
            json.dump(ui.events,output,indent=2)
        with (evidence/"core-ax-identity-diagnostics.json").open("x") as output:
            json.dump(ui.identity_notes,output,indent=2)
if __name__=="__main__":main()
