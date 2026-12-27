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
       "core-worktree":"GE-WT-001","core-local-diff":"diff-core",
       "core-sync":"GE-GIT-002","core-sync-push":"GE-GIT-002-push","core-sync-cancel":"GE-GIT-002-conflict"}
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

def contains_rect(parent,child):
    p=bbox(parent);c=bbox(child)
    return p[0]<=c[0] and p[1]<=c[1] and c[2]<=p[2] and c[3]<=p[3]

def same_descendant(row,child):
    prefix=row.ancestry+((row.role,row.name),)
    return child.ancestry[:len(prefix)]==prefix and contains_rect(row,child)

def readonly_values(n):
    # Plain HTML div/span can expose accessible text via name OR native Text
    # rather than a particular role-name string; exact complete readonly values.
    if not eligible(n,{n.role},negative=("EDITABLE",)):return set()
    return {v for v in (n.name,n.text) if isinstance(v,str) and v}

def merge_observed_nodes(*lists):
    found={}
    for nodes in lists:
        for n in nodes:
            key=(n.pid,n.executable,n.name,n.role,n.rect,n.ancestry)
            if key not in found or n.text is not None:found[key]=n
    return list(found.values())

def exact_readonly_matches(nodes,label,container):
    return [n for n in nodes if label in readonly_values(n) and
        n.states.get("FOCUSABLE") is False and ancestry_has(n,*container)]

def exact_sync_target(nodes,repo,action):
    # Source-derived, not inferred from OCR or nearby toolbar geometry.
    # Actual release's AX controls have not yet been observed in this lane:
    # unknown, ambiguous, disabled or wrong-scope controls fail closed.
    choices={"Fetch":("Fetch",{"button","push button"},"button","Sync actions",None),
      "Pull 1":("Pull — 1 commit to pull from origin/main",{"button","push button"},"button","Sync actions",None),
      "Repository tools":("Repository tools",{"button","push button","combo box"},"button",None,None),
      "Push 1":("Push",{"menu item","menuitem"},"menuitem","Repository tools","Push — 1 commit to push to origin/main")}
    require(action in choices,"unapproved sync action")
    name,roles,computed,group,description=choices[action]
    out=[]
    for n in nodes:
        if n.name!=name or not eligible(n,roles,positive=("ENABLED","SENSITIVE")):continue
        if n.attrs.get("toolkit")!="WebKitGTK" or n.attrs.get("computed-role")!=computed:continue
        if computed=="button" and n.attrs.get("tag")!="button":continue
        if computed=="menuitem" and n.attrs.get("xml-roles")!="menuitem":continue
        if not ancestry_has(n,{"scroll pane"},{repo}):continue
        if group and not ancestry_has(n,{"grouping","group","panel","menu"},{group}):continue
        if description is not None and n.description!=description:
            # Actual #138 WebKitGTK exposes Push without aria-description.
            # Only the exact observed scoped menu item shape may substitute;
            # git_push independently verifies sole file-only origin/main and
            # exactly one outgoing commit before entering this menu.
            if not (action=="Push 1" and n.description=="" and n.role=="menu item"
                    and n.attrs.get("tag")=="div" and n.attrs.get("keyshortcuts")=="Control+P"
                    and ancestry_has(n,{"panel"},{"Sync"}) and n.ancestry[-2:]==(("menu","Repository tools"),("panel","Sync"))
                    and not n.attrs.get("haspopup") and not n.attrs.get("busy")):continue
        out.append(n)
    return out

def exact_all_files_switch(nodes,repo,checked=None):
    # #130 actual linked Changes defaulted to All files, hiding clean state.
    # Bind only the observed source-declared switch in the exact repo pane.
    out=[]
    for n in nodes:
        if n.name!="All files" or not eligible(n,{"toggle button"},positive=("ENABLED","SENSITIVE")):continue
        if n.attrs.get("computed-role")!="switch" or n.attrs.get("xml-roles")!="switch" or n.attrs.get("tag")!="button" or n.attrs.get("toolkit")!="WebKitGTK":continue
        if not ancestry_has(n,{"scroll pane"},{repo}) or not ancestry_has(n,{"panel","grouping","group"},{"Working changes"}):continue
        state=n.states.get("CHECKED")
        if type(state) is not bool or (checked is not None and state is not checked):continue
        out.append(n)
    return out

def row_path_matches(nodes,full,branch,container=None):
    # PathText may expose as native Text rather than a named static leaf.
    # Exact path components (or full path) AND branch under same physical row.
    parts=Path(full);directory=str(parts.parent);tail="/"+parts.name
    literals={full,directory,tail,branch}
    leaves=[n for n in nodes if readonly_values(n)&literals]
    result=[]
    for row in nodes:
        if not eligible(row,{row.role}):continue
        if row.role!="list item" and row.attrs.get("computed-role")!="listitem":continue
        if row.attrs.get("tag") not in (None,"li"):continue
        if container and not ancestry_has(row,*container):continue
        values=set()
        for n in leaves:
            if same_descendant(row,n):values.update(readonly_values(n)&literals)
        # R9 real WebKitGTK exposes the full visible row through the native
        # Text interface instead of separate PathText leaves. Require exact
        # ordered field boundaries and corroborating full accessible name.
        fields=row.text.splitlines() if isinstance(row.text,str) else []
        aggregated=(
            eligible(row,{"list item"},positive=("ENABLED","SENSITIVE"),negative=("EDITABLE",))
            and row.attrs.get("tag")=="li"
            and row.attrs.get("computed-role")=="listitem"
            and row.attrs.get("toolkit")=="WebKitGTK"
            and len(fields)==8
            and fields[:3]==[branch,"Linked",full]
            and fields[3]=="Clean"
            and len(fields[4])==7 and all(c in "0123456789abcdef" for c in fields[4])
            and bool(fields[5].strip())
            and fields[6:]==["￼","￼"]
            and row.name==" ".join(fields[:6]))
        if aggregated or (branch in values and (full in values or {directory,tail}<=values)):
            result.append(row)
    return result

def worktrees_modal_matches(nodes,repo,path,branch):
    # Actual R8 WebKitGTK aggregates the branch, full PathText directory and
    # tail, and fresh activity in a single declared option accessible name.
    # Require exact path components + branch, exact modal/listbox ancestry,
    # and exact new activity, not arbitrary substring lookup.
    directory=str(Path(path).parent);tail="/"+Path(path).name
    names={branch+"\n"+directory+" "+tail+" Active just now",
           branch+"\n"+path+" Active just now"}
    dialogs=[n for n in nodes if eligible(n,DIALOG,positive=("ENABLED","SENSITIVE")) and n.name=="Worktrees" and
        ancestry_has(n,{"scroll pane"},{repo}) and n.attrs.get("computed-role")=="dialog"]
    result=[]
    for dialog in dialogs:
        for row in nodes:
            if (row.name in names and eligible(row,{row.role},positive=("ENABLED","SENSITIVE")) and
                row.attrs.get("computed-role")=="option" and row.attrs.get("xml-roles")=="option" and
                row.attrs.get("tag")=="button" and row.attrs.get("toolkit")=="WebKitGTK" and
                ancestry_has(row,{"list box"},{"Worktrees"}) and same_descendant(dialog,row)):
                result.append(row)
    return result

def changed_option_names(path,add,delete):
    require(path in FILENAME and type(add) is int and type(delete) is int and add>=0 and delete>=0,
        "exact known modified fixture path and counts required")
    # Released FileRow hides FileTreeName from AX; sr-only announces exact
    # Modified path, DiffStat announces exact counts, stage button exact path.
    # Finite complete source-derived names, no startswith/substring guessing.
    prefix="Modified "+path
    stat=f"{add} {'line' if add==1 else 'lines'} added, {delete} {'line' if delete==1 else 'lines'} deleted"
    stage="Stage "+path
    return {prefix,prefix+" "+stat,prefix+" "+stage,prefix+" "+stat+" "+stage}

def declared_changed_row(n,region):
    return eligible(n,{n.role},region,("ENABLED","SENSITIVE")) and (
        n.attrs.get("computed-role"),n.attrs.get("xml-roles"),n.attrs.get("tag"),n.attrs.get("toolkit")
    )==("option","option","div","WebKitGTK") and ancestry_has(n,{"list box"},{"Changed files"})

def changed_option_click_point(row,nodes,region):
    # Actual signed WebKitGTK 0.15.111 AX reports growing union rectangles
    # for FileRow's sr-only content: Alpha [8,244,384,78], next Beta starts
    # y272; old midpoint y283 physically clicked Beta. Use ONLY the visible
    # ordered same-parent and same-column row origins to bound the target
    # top strip. Never click overlapping nested actionable controls.
    x,y,w,h=row.rect
    siblings=[n for n in nodes if declared_changed_row(n,region) and
        n.ancestry==row.ancestry and n.rect[0]==x and n.rect[2]==w]
    if len([n for n in siblings if n.rect[1]==y])!=1:return None
    later=sorted({n.rect[1] for n in siblings if n.rect[1]>y})
    if later:
        height=min(h,later[0]-y)
    else:
        earlier=sorted({n.rect[1] for n in siblings if n.rect[1]<y})
        # Last row's union extent may likewise be inflated. Require a
        # measured previous-row pitch, or a bounded standalone row.
        height=min(h,y-earlier[-1]) if earlier else h
    if not 16<=height<=48:return None
    # Actual R8 screenshot after prior midpoint click shows the intended row
    # only hovered, no selected file. R7/R8 FileRow name text is in the
    # left 88px from row origin (observed Alpha x74–123 at width384).
    # Use the same measured strip, but target the name side of that row
    # instead of the blank flex area. No OCR or blind global coordinates.
    px,py=x+min(88,w//2),y+height//2
    if not (region[0]<=px<region[2] and region[1]<=py<region[3]):return None
    if any(n.attrs.get("computed-role")=="button" and eligible(n,BUTTON,region) and
        ancestry_has(n,{"list box"},{"Changed files"}) and
        bbox(n)[0]<=px<bbox(n)[2] and bbox(n)[1]<=py<bbox(n)[3] for n in nodes):return None
    return (px,py)

def read_registered_settings(path,timeout=5):
    # Tauri plugin-store saves the JSON file in place; observed actual R7
    # read during that save returned empty JSON. Only retry interrupted
    # JSON reads, never accept valid-but-wrong identity or traverse a link.
    deadline=time.monotonic()+timeout
    while True:
        require(path.is_file() and not path.is_symlink(),"exact private settings file required")
        try:return json.loads(path.read_text())
        except json.JSONDecodeError:
            if time.monotonic()>=deadline:raise CoreUnavailable("private settings JSON did not settle")
            time.sleep(.05)

def changed_option_matches(nodes,path,add,delete,region,selected=False):
    names=changed_option_names(path,add,delete)
    stage="Stage "+path
    result=[]
    for row in nodes:
        required=("ENABLED","SENSITIVE",*(("SELECTED",) if selected else ()))
        if not declared_changed_row(row,region) or not eligible(row,{row.role},region,required):continue
        buttons=[n for n in nodes if eligible(n,BUTTON,region) and n.attrs.get("computed-role")=="button" and same_descendant(row,n)]
        exact_child=any(n.name==stage for n in buttons)
        # Selected-state observation needs no pointer; for a click only use
        # the current measured row strip and reject unsafe nested actions.
        safe=selected or changed_option_click_point(row,nodes,region) is not None
        if safe and (row.name in names or exact_child):result.append(row)
    return result



class CoreAX:
    def __init__(self,driver,adapter,observer=None,root=None,profile=None):
        self.d=driver;self.adapter=adapter
        self.ax=observer if observer is not None else adapter.AccessibilityObserver(driver)
        self.root=root;self.profile=profile
        self.events=[];self.identity_notes={};self.semantic_notes={};self.current_repo=None;self.input_label=None;self.input_value=None
        self.linked_targets={}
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
    def _act(self,search,context,click=False,timeout=25,point=None):
        first=self._wait(search,context,timeout)
        if not click:
            self._record(first,context);return bbox(first)
        # Reverify exact semantic identity AND current geometry before native
        # input. Never click an arbitrary ancestor inferred from text alone.
        self.d.verify()
        first_point=point(first) if point else None
        if point:require(first_point is not None,"AX target has no safe native click point: "+context)
        proof=self._record(first,context)
        second=self._wait(search,context,timeout)
        require(first==second,"AX target changed before native click: "+context)
        self.d.verify()
        if point:
            next_point=point(second)
            require(first_point==next_point,"AX row geometry changed before native click: "+context)
            px,py=next_point
        else:
            x,y,w,h=second.rect;px=x+w//2;py=y+h//2
        ww,hh=self.d.geometry()
        require(0<=px<ww and 0<=py<hh,"native pointer outside verified window")
        if point:
            # Move and click separately. Native hover may mount the nested
            # Stage action or alter the union rect. Re-observe current owned
            # semantic identity and safe strip after the pointer settles.
            self.adapter.command("xdotool","mousemove","--window",str(self.d.window_id),str(px),str(py),timeout=15)
            time.sleep(.15)
            hovered=self._wait(search,context,timeout)
            require((hovered.name,hovered.role,hovered.pid,hovered.executable,hovered.ancestry)==
                (second.name,second.role,second.pid,second.executable,second.ancestry) and point(hovered)==(px,py),
                "AX row identity/point changed after native hover: "+context)
            self.d.verify()
            self.adapter.command("xdotool","click","1",timeout=15)
            proof["nativeHoverReobserved"]=asdict(hovered)
        else:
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
        rows=read_registered_settings(path)["settings"]["recentRepos"]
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
        repo=self.linked_targets.get(self.current_repo)
        if repo is None:repo=self._registered(self.current_repo)
        else:require(repo.resolve(strict=True)==repo and (repo/".git").is_file() and not (repo/".git").is_symlink(),"linked checkout identity changed")
        self.control_by_id(work_document_tab_id(["repository",str(repo)]),"tab",
            self.navigation_region(),positive=("SELECTED",),
            ancestor=({"page tab list"},{"Work documents"}))
    def open_linked_exact(self,name,primary,linked):
        # R9 proved both exact modal AX options and Git identities; click the
        # same real option rather than Escape followed by an unrelated row.
        # The signed source WorktreeList.handleOpen calls openWorktree(w.path),
        # and repositoryDocumentId binds the resulting tab to info.root.
        expected={"FixtureRepo":"FixtureLinkedAlpha","FixtureBeta":"FixtureLinkedBeta"}
        require(self.current_repo in expected and expected[self.current_repo]==name and name not in self.linked_targets,"wrong linked source or duplicate registration")
        require(self._registered(self.current_repo)==primary and linked==self.root/name and linked.resolve(strict=True)==linked and (linked/".git").is_file() and not (linked/".git").is_symlink(),"wrong independently verified linked destination")
        old=self.current_repo;path=str(linked)
        def search():
            nodes=self.ax.scan(None,None)
            self.semantic_notes["linked-activation:"+path]=[{"node":asdict(n)} for n in nodes if ancestry_has(n,DIALOG,{"Worktrees"}) and (n.attrs.get("computed-role")=="option" or n.name=="Close")][:32]
            return worktrees_modal_matches(nodes,old,path,"FixtureWorktree")
        self._act(search,"open exact linked option "+name,click=True)
        self.linked_targets[name]=linked;self.current_repo=name
        self._changes_only_clean()
    def switch_linked_exact(self,name):
        require(name in self.linked_targets,"unknown linked target")
        repo=self.linked_targets[name]
        require(repo.resolve(strict=True)==repo and (repo/".git").is_file() and not (repo/".git").is_symlink(),"linked checkout identity changed")
        self.control_by_id(work_document_tab_id(["repository",str(repo)]),"tab",
            self.navigation_region(),click=True,ancestor=({"page tab list"},{"Work documents"}))
        self.current_repo=name
        self._changes_only_clean()
    def _changes_only_clean(self):
        self.expect_text("Changes")
        repo=self.current_repo
        def search(checked=None):
            nodes=self.ax.scan(None,None)
            matches=exact_all_files_switch(nodes,repo,checked)
            self.semantic_notes["all-files:"+repo]=[{"node":asdict(n)} for n in exact_all_files_switch(nodes,repo)]
            return matches
        current=self._wait(search,"exact owned All files scope")
        self._record(current,"All files scope before clean Changes")
        if current.states["CHECKED"]:
            self._act(lambda:search(True),"switch actual All files off",click=True)
        self._act(lambda:search(False),"exact changed-only scope")
        self.expect_text("No local changes")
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
    def _copy_nodes(self,needles):
        exact=self.ax.scan(set(needles),None)
        text=self.ax.scan(set(),text_needles=tuple(needles),text_only=True)
        return merge_observed_nodes(exact,text)
    def readonly_copy(self,label):
        require(self.current_repo is not None,"exact current repo missing")
        self._active_repo()
        container=({"scroll pane"},{self.current_repo})
        def search():
            nodes=self._copy_nodes((label,))
            self.semantic_notes[label]=[{"node":asdict(n)} for n in nodes if label in readonly_values(n)][:32]
            return exact_readonly_matches(nodes,label,container)
        return self._act(search,label)
    def diff_source_copy(self,path,token):
        # The long group may extend below the native viewport. Require exact
        # group ancestry and visible readonly source leaf, not group geometry.
        def search():
            nodes=self._copy_nodes((token,))
            self.semantic_notes["source:"+token]=[{"node":asdict(n)} for n in nodes if token in readonly_values(n)][:32]
            return [n for n in nodes if token in readonly_values(n) and
                ancestry_has(n,GROUP,{"Diff of "+path}) and
                ancestry_has(n,{"scroll pane"},{self.current_repo})]
        return self._act(search,"Diff of "+path+": "+token)
    def changed_file(self,path,add,delete,region,click=False,selected=False):
        observed=[]
        def search():
            nodes=self.ax.scan(None,None)
            observed[:]=nodes
            self.semantic_notes["changed-option:"+path]=[{"node":asdict(n)} for n in nodes if
                ancestry_has(n,{"list box"},{"Changed files"}) and
                (n.attrs.get("computed-role") in {"option","button"} or n.role in OPTION)][:64]
            return changed_option_matches(nodes,path,add,delete,region,selected)
        return self._act(search,"exact changed file "+path,click,point=lambda row:changed_option_click_point(row,observed,region))
    def _linked_row(self,name):
        path=str(self.root/name)
        # New worktree transitions to the Worktrees manager dialog; the
        # underlying selected tab is inaccessible while it is modal. Confirm
        # actual exact linked option first without touching it, then dismiss
        # via the user's Escape key and retain the original page/path proof.
        require(self.current_repo is not None,"validated current repo missing")
        self._registered(self.current_repo)
        def modal_row():
            nodes=self.ax.scan(None,None)
            self.semantic_notes["linked-modal:"+path]=[{"node":asdict(n)} for n in nodes if
                ancestry_has(n,DIALOG,{"Worktrees"}) and (n.attrs.get("computed-role")=="option" or n.name=="Close")][:32]
            return worktrees_modal_matches(nodes,self.current_repo,path,"FixtureWorktree")
        self._act(modal_row,"exact new linked row in Worktrees dialog "+path)
        self.d.verify()
        self.d.keys("Escape")
        self._active_repo()
        self.control("Worktrees",TABS,self.navigation_region(),positive=("SELECTED",))
        container=({"scroll pane"},{self.current_repo})
        # Exact user-visible path search, actual input value, then a precise
        # visible linked row. Search alone is NOT sufficient path proof.
        self.control("Search worktrees",ENTRY,click=True,
            positive=("EDITABLE",),ancestor=container)
        self.control("Search worktrees",ENTRY,positive=("EDITABLE","FOCUSED"),ancestor=container)
        self.d.keys("ctrl+a");self.d.type_text(path)
        self.control("Search worktrees",ENTRY,positive=("EDITABLE","FOCUSED"),ancestor=container,value=path)
        dirname=str(Path(path).parent);tail="/"+Path(path).name
        def search():
            nodes=merge_observed_nodes(self.ax.scan(None,None),
                self._copy_nodes((path,dirname,tail,"FixtureWorktree")))
            self.semantic_notes["linked-row:"+path]=[{"node":asdict(n)} for n in nodes if
                ancestry_has(n,*container) and (n.role=="list item" or n.attrs.get("computed-role")=="listitem"
                  or bool(readonly_values(n)&{path,dirname,tail,"FixtureWorktree"}))][:64]
            return row_path_matches(nodes,path,"FixtureWorktree",container)
        return self._act(search,path)
    def git_observation(self,kind,proof):
        self.d.verify()
        shot=self.d.screenshot("observed-"+kind)
        with (self.d.evidence/"core-ax-unverified-git.jsonl").open("a") as output:
            output.write(json.dumps({"kind":kind,"proof":proof,"screenshot":shot.name,
                "screenshotSha256":self.adapter.sha(shot.read_bytes()),
                "scope":"bounded synthetic Git observation before oracle; no verdict inferred"})+"\n")
    def git_checkpoint(self,kind,proof):
        # Independent actual Git assertions already completed; this checkpoint
        # is NOT a completed UI marker. Keep exact post-action state even if
        # later UI confirmation fails.
        self.d.verify()
        shot=self.d.screenshot("post-"+kind)
        with (self.d.evidence/"core-ax-post-action-git.jsonl").open("a") as output:
            output.write(json.dumps({"kind":kind,"proof":proof,"screenshot":shot.name,
                "screenshotSha256":self.adapter.sha(shot.read_bytes()),
                "scope":"independent Git oracle passed; UI confirmation still required"})+"\n")
    def _sync_target(self,action):
        require(self.current_repo=="FixtureRepo","wrong exact sync checkout")
        self._active_repo()
        def search():
            nodes=self.ax.scan(None,None)
            self.semantic_notes["sync:"+action]=[{"node":asdict(n)} for n in nodes if
                ancestry_has(n,{"scroll pane"},{"FixtureRepo"}) and (n.name in {"Fetch","Repository tools","Push"} or n.name.startswith("Pull") or ancestry_has(n,{"menu"},{"Repository tools"}))][:64]
            return exact_sync_target(nodes,self.current_repo,action)
        return self._act(search,"exact signed sync "+action,click=True)
    def expect_text(self,name,timeout=25,region=None):
        # Compatibility facade only for enumerated existing core scenario
        # semantic labels; unsupported names fail immediately, never OCR.
        if name=="Local repositories":return self.expect_repositories_surface()
        if name=="Stash your changes and pull?":
            return self.control(name,DIALOG,positive=("ENABLED","SENSITIVE"))
        if name=="Stash and reapply":
            return self.control(name,BUTTON,ancestor=(DIALOG,{"Stash your changes and pull?"}),positive=("ENABLED","SENSITIVE"))

        if name=="Changes":
            self._active_repo()
            return self.control("Changes",TABS,self.navigation_region(),positive=("SELECTED",),aliases=("Changes 1",),timeout=timeout)
        if name in {"Stage all","Unstage all","Commit (1) to main","Create worktree"}:
            return self.control(name,BUTTON,region,positive=("ENABLED","SENSITIVE"),timeout=timeout)
        if name in {"Commit title","Branch name","Folder"}:return self._input(name)
        if name=="Based on":
            return self.control("Based on",{"combo box","push button","button"},ancestor=(DIALOG,{"New worktree"}),timeout=timeout)
        if name=="No local changes":
            self.readonly_copy("No local changes")
            return self.readonly_copy("Your working tree is clean.")
        if self.input_label and name==self.input_value:
            return self._input(self.input_label,value=name)
        if name in {"FixtureLinkedAlpha","FixtureLinkedBeta"}:return self._linked_row(name)
        raise CoreUnavailable("unimplemented exact core AX observation: "+name)
    def click_text(self,name,timeout=25,region=None):
        if name in {"Fetch","Pull 1"}:return self._sync_target(name)
        if name=="Push 1":
            self._sync_target("Repository tools")
            # Menu may suppress background tabs from AX. Do not requery a
            # hidden tab; the observed exact app-owned menu and exact upstream
            # description bind this one action to the verified source checkout.
            def search():
                nodes=self.ax.scan(None,None)
                self.semantic_notes["sync:Push 1"]=[{"node":asdict(n)} for n in nodes if ancestry_has(n,{"menu"},{"Repository tools"})][:64]
                return exact_sync_target(nodes,self.current_repo,"Push 1")
            return self._act(search,"exact signed sync Push 1",click=True)
        if name=="Cancel":
            return self.control(name,BUTTON,click=True,ancestor=(DIALOG,{"Stash your changes and pull?"}))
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
    pane=ui.control("Changed files",LIST)
    for path in ("Alpha.txt","Beta.txt"):
        # Exact independent Git numstat, not an AX text guess.
        diff=f.git(repo,"diff","--numstat","--",path).decode().strip().split("\t")
        require(len(diff)==3 and diff[2]==path,"exact changed path/numstat required")
        add,delete=map(int,diff[:2])
        ui.changed_file(path,add,delete,pane,click=True)
        ui.changed_file(path,add,delete,pane,selected=True)
        tokens=("BEFORE ALPHA ORANGE","AFTER ALPHA GREEN") if path=="Alpha.txt" else ("BEFORE BETA ORANGE","AFTER BETA GREEN")
        for token in tokens:ui.diff_source_copy(path,token)
        f.invariant(repo,manifest)
        ui.record("GE-DIF-001","actual signed local Repo Diff exact "+Path(path).stem+" old/new token through AX selected file",
            {"localRepo":str(repo),"head":manifest["head"],"sourceScope":"Repo Changes only; not MR or Commit"})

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
    region=ui.control("Changed files",TREE)
    ui.structural(Path(filename).name,TREEITEM,(TREE,{"Changed files"}),region=region,click=True)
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
            elif lane=="core-sync":g.git_sync(ui,root,repo)
            elif lane=="core-sync-push":g.git_push(ui,root,repo)
            elif lane=="core-sync-cancel":g.git_pull_conflict(ui,root,repo)

            elif lane=="core-repo":
                ui.record("GE-REP-001","actual signed registered checkout card and exact active repository Changes AX surface",
                          {"repo":str(repo),"head":g.head(repo),"fixtureGitUnchanged":True,"partialCase":True,
                           "remainingGap":"native picker, clone and error retry are distinct"})
    except Exception as err:
        # Last positive observation is pre-input. Capture actual post-failure
        # window and owned scoped AX node provenance (never a success marker).
        diagnostic={"error":str(err),"scope":"actual post-failure observation; no verdict inferred"}
        try:
            shot=d.screenshot("core-ax-failure-current")
            diagnostic.update({"screenshot":shot.name,"sha256":adapter.sha(shot.read_bytes())})
            nodes=ui.ax.scan(None,None)
            diagnostic["ownedNodes"]=[{"role":n.role,"name":n.name,"rect":n.rect,
              "states":n.states,"attrs":{k:n.attrs.get(k) for k in ("tag","computed-role","xml-roles","id","toolkit")},
              "ancestry":n.ancestry} for n in nodes if n.states.get("EDITABLE") is False and
              (ui.current_repo is None or ancestry_has(n,{"scroll pane"},{ui.current_repo}))][:256]
        except Exception as observe_error:
            diagnostic["observationError"]=str(observe_error)
        with (evidence/"core-ax-failure-diagnostic.json").open("x") as output:json.dump(diagnostic,output,indent=2)
        raise
    finally:
        # Preserve raw exact selected nodes and native clicks on failure as
        # well as success. Never output a synthetic positive marker.
        with (evidence/"core-ax-raw-controls.json").open("x") as output:
            json.dump(ui.events,output,indent=2)
        with (evidence/"core-ax-identity-diagnostics.json").open("x") as output:
            json.dump(ui.identity_notes,output,indent=2)
        with (evidence/"core-ax-semantic-diagnostics.json").open("x") as output:
            json.dump(ui.semantic_notes,output,indent=2)
if __name__=="__main__":main()
