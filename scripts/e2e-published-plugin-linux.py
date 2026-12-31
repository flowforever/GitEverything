#!/usr/bin/env python3
"""Actual semantic GUI inputs against exact published Linux portable package.

No devtools, WebDriver, injected DOM/IPC, OCR, direct worker invocation, profile
pre-enable or external account. Every UI action is bounded by the owned window.
If the packaged WebKit/AT-SPI tree cannot be qualified, fail and keep evidence.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time

PACKAGE_SHA="deea8fb001aa2b6c80788385fbe014fad747ad954a31ec3e4f8160ba27f06e01"
COMPONENT_SHA="33fbbce1b342c007f7d618b9807375257eab3e5fdd2e2a6184ca56261142c2eb"
SUMMARY="Synthetic checked status: staged=1 unstaged=1 untracked=1 conflicted=0"
PLUGIN="example.stable-status-smoke @ 1.0.0"
DASH="Repo Dashboard"
NEG="Synthetic permission denial"
NOTE="Permission grants are not available in this preview. Extensions requesting permissions cannot be enabled."
NATIVE_PICKERS={
    "Choose extension directory",
    "Select local user-mode WASM package directory",
    "Select exact local companion checkout",
}
NATIVE_CONSENTS={
    "Install disabled local user-mode plugin",
    "Enable user-mode WASM plugin",
    "Prepare local companion context",
    "Run user-mode WASM plugin",
    "Remove user-mode WASM package",
}

class Unqualified(RuntimeError):
    pass

def need(value,message):
    if not value: raise Unqualified(message)

def command(*args,timeout=10):
    return subprocess.check_output(args,text=True,stderr=subprocess.STDOUT,timeout=timeout).strip()

def wait(fn, label, timeout=25):
    end=time.monotonic()+timeout
    last=None
    while time.monotonic()<end:
        try:
            value=fn()
            if value is not None and value is not False: return value
        except (Unqualified,RuntimeError,ValueError) as exc:
            # A stale accessible is re-read from the verified root, never
            # reused or replaced by visual coordinates.
            last=str(exc)[:250]
        time.sleep(.25)
    raise Unqualified(f"Timed out: {label}" + (f"; {last}" if last else ""))

def normalize(value):
    return " ".join((value or "").split())

def children(node, maximum=1500):
    count=node.get_child_count()
    if not (type(count) is int and 0<=count<=maximum):
        # Preserve the exact original bound, but retain specific context for a
        # transient negative/invalid child count on a live owned accessible.
        try: identity=(node.get_role().value_nick,normalize(node.get_name())[:80])
        except Exception: identity=("unavailable","")
        raise Unqualified(f"unexpected accessibility child bound count={count!r} max={maximum} node={identity!r}")
    for i in range(count):
        child=node.get_child_at_index(i)
        if child is not None: yield child

def walk(node,max_nodes=7000,max_depth=36,prune=None):
    # No recursion into other applications. A bound violation is not absence.
    stack=[(node,0)]
    count=0
    while stack:
        row,depth=stack.pop()
        count+=1
        need(count<=max_nodes and depth<=max_depth,"accessibility traversal bound exceeded")
        yield row
        if prune is None or not prune(row):
            stack.extend((n,depth+1) for n in reversed(list(children(row))))

def pgroup(pid):
    # Linux /proc stat process name may contain spaces and parentheses.
    raw=Path(f"/proc/{pid}/stat").read_text()
    fields=raw.rsplit(")",1)[1].split()
    return int(fields[2])

def unique(rows, label, missing=False):
    need(len(rows)<=1,"ambiguous target: "+label)
    if rows: return rows[0]
    if missing: return None
    raise Unqualified("target unavailable: "+label)

class Driver:
    def __init__(self, a, atspi):
        self.a=a; self.A=atspi; self.pid=a.pid; self.window=a.xid
        self.root=a.root.resolve(strict=True); self.repo=self.root/"FixtureRepo"
        self.output=a.output; self.current="qualify"; self.steps=[]
        self.app_root=a.app_root.resolve(strict=True)
        need(self.root.is_dir() and self.root.name.startswith("ge-published-plugin."),"not private fixture")
        need(self.repo.is_dir() and (self.repo/".git").is_dir(),"no fixture repo")
        self.head=command("git","-C",str(self.repo),"rev-parse","HEAD")
        need(re.fullmatch("[a-f0-9]{40}",self.head),"unexpected fixture object format")
        need(pgroup(self.pid)==self.pid,"app not isolated process group")
    def owner(self,pid):
        try: return pid==self.pid or pgroup(pid)==self.pid
        except (FileNotFoundError,ValueError,IndexError): return False
    def owns_xid(self,xid,title=None):
        need(xid.isdecimal(),"invalid XID")
        pid=int(command("xdotool","getwindowpid",xid))
        need(pid==self.pid and self.owner(pid),"foreign window")
        exe=Path(os.readlink(f"/proc/{pid}/exe"))
        need(self.app_root in exe.parents,"X11 window not owned by pinned AppImage")
        if title is not None:
            need(command("xdotool","getwindowname",xid)==title,"window title changed")
        return xid
    def native_xid(self,title):
        need(title in NATIVE_PICKERS|NATIVE_CONSENTS,"unexpected expected native title")
        result=subprocess.run(["xdotool","search","--onlyvisible","--name","^"+re.escape(title)+"$"],
                              text=True,capture_output=True,timeout=7)
        if result.returncode==1 and not result.stdout.strip(): return None
        need(result.returncode==0,"cannot identify native dialog window")
        match=unique(result.stdout.splitlines(),title,missing=True)
        return self.owns_xid(match,title) if match else None
    def focus(self,xid):
        self.owns_xid(xid)
        if command("xdotool","getactivewindow")!=xid:
            command("xdotool","windowactivate","--sync",xid)
        need(command("xdotool","getactivewindow")==xid,"target not foreground")
    def main_title(self):
        self.owns_xid(self.window)
        title=command("xdotool","getwindowname",self.window)
        need(title in ("GitEverything","FixtureRepo — GitEverything","FixtureRepo • main — GitEverything"),"unexpected main window title")
        return title
    def application(self):
        desktop=self.A.get_desktop(0)
        return unique([a for a in children(desktop,64) if a.get_process_id()==self.pid],"exact AppImage AX application",missing=True)
    def top(self,title,native=False):
        app=self.application()
        if app is None:return None
        roles={self.A.Role.DIALOG,self.A.Role.FRAME,self.A.Role.WINDOW,self.A.Role.ALERT}
        match=[]
        for node in children(app,64):
            if not self.owner(node.get_process_id()): continue
            role=node.get_role(); name=node.get_name() or ""
            if role not in roles:continue
            if not native and name==title:match.append(node)
            elif native and (name==title or (title in NATIVE_CONSENTS and role==self.A.Role.ALERT and name=="Warning")):
                match.append(node)
        return unique(match,"exact owned top-level AX "+title,missing=True)
    def main(self):
        return self.top(self.main_title())
    def states(self,node):
        return node.get_state_set()
    def visible(self,node):
        s=self.states(node); return s.contains(self.A.StateType.VISIBLE) and not s.contains(self.A.StateType.DEFUNCT)
    def showing(self,node):
        return self.visible(node) and self.states(node).contains(self.A.StateType.SHOWING)
    def enabled(self,node):
        return self.states(node).contains(self.A.StateType.ENABLED)
    def descendants(self,root):
        need(root is not None,"AX root unavailable")
        out=[]
        def defunct(n):return self.states(n).contains(self.A.StateType.DEFUNCT)
        for n in walk(root,prune=defunct):
            # A defunct node cannot supply an action or count as evidence.
            # All live (even offscreen) descendants retain the original owner
            # and safety checks and the exact original node/depth/child bounds.
            if defunct(n):continue
            need(self.owner(n.get_process_id()),"foreign AX descendant in owned tree")
            if self.visible(n): out.append(n)
        return out
    def name(self,node):
        return normalize(node.get_name())
    def content(self,node):
        iface=node.get_text_iface()
        if iface is None: return ""
        length=self.A.Text.get_character_count(iface)
        need(type(length) is int and 0<=length<=32768,"unbounded AX text")
        return normalize(self.A.Text.get_text(iface,0,length))
    def text(self,root,showing=True):
        parts=[]
        for n in self.descendants(root):
            if showing and not self.showing(n):continue
            name=self.name(n)
            if name: parts.append(name)
            # Avoid reading a whole WebKit document as a single text range;
            # use semantic leaf/label nodes and bounded text interfaces.
            if n.get_role() in (self.A.Role.LABEL,self.A.Role.TEXT,self.A.Role.PARAGRAPH,self.A.Role.STATIC):
                v=self.content(n)
                if v and v!=name:parts.append(v)
        return normalize(" ".join(parts))
    def saw(self,*expected):
        def check():
            root=self.main()
            if root is None:return None
            text=self.text(root,showing=False)
            return text if all(normalize(x) in text for x in expected) else None
        return wait(check,"rendered AX text "+", ".join(expected))
    def scoped_description_text(self,node):
        # GTK AT-SPI roles 121/122/123: DESCRIPTION_LIST, DESCRIPTION_TERM,
        # DESCRIPTION_VALUE. Only use this from exact named synthetic
        # description scopes below, not general UI or native consent text.
        need(self.owner(node.get_process_id()) and self.visible(node)
             and node.get_role() in (self.A.Role.DESCRIPTION_LIST,self.A.Role.DESCRIPTION_TERM,self.A.Role.DESCRIPTION_VALUE),
             "unqualified description node")
        iface=node.get_text_iface()
        if iface is None:return ""
        length=self.A.Text.get_character_count(iface)
        need(type(length) is int and 0<=length<=1024,"description text bound")
        if not length:return ""
        return normalize(self.A.Text.get_text(iface,0,length))
    def scoped_description_pair(self,lists,label,value,exact_list_text=None):
        need(0<len(lists)<=8,"description-list scope unavailable or ambiguous")
        found=[];unreadable=0
        for dl in lists:
            need(self.owner(dl.get_process_id()) and self.visible(dl)
                 and dl.get_role()==self.A.Role.DESCRIPTION_LIST,"unqualified description-list scope")
            nodes=[n for n in self.descendants(dl) if n.get_role() in
                   (self.A.Role.DESCRIPTION_TERM,self.A.Role.DESCRIPTION_VALUE)]
            need(0<len(nodes)<=32 and len(nodes)%2==0,"description term/value structure unavailable")
            for term,description in zip(nodes[::2],nodes[1::2]):
                need(term.get_role()==self.A.Role.DESCRIPTION_TERM
                     and description.get_role()==self.A.Role.DESCRIPTION_VALUE,"description term/value order changed")
                actual_label=self.scoped_description_text(term)
                if not actual_label:
                    unreadable+=1
                elif actual_label==label:
                    actual_value=self.scoped_description_text(description)
                    if not actual_value:unreadable+=1
                    else:found.append(actual_value)
        need(len(found)<=1 and all(x==value for x in found),"exact description value differs/ambiguous")
        if unreadable==0:
            need(len(found)==1,"exact description label unavailable")
            return True
        # Some WebKit implementations expose the complete text on the list
        # rather than individual terms. Only the exact two-row synthetic
        # dashboard list has a fully pinned expected complete text. Accept it
        # only when a real nonempty bounded AT-SPI text interface matches the
        # entire expected list exactly; never infer absent text from fixture.
        if exact_list_text is not None:
            need(len(lists)==1 and len(nodes)==4,"unexpected Project guide description structure")
            whole=self.scoped_description_text(lists[0])
            need(bool(whole) and whole==exact_list_text,"exact complete description list text unavailable/differs")
            return True
        raise Unqualified("description term/value text interface unavailable")
    def verify_repository_dashboard(self):
        # Actual V7 screenshot and AX roles establish the rendered card; the
        # old generic text() omitted DESCRIPTION_TERM/DESCRIPTION_VALUE.
        # Source aac2 ExtensionDashboardPanel.tsx SHA ab54cb464112086acc4d33fb31ed1c38cffc0e8a1d32d95b72cb2a85e4285e23
        # renders Project guide h4 followed by dl/dt/dd inside Repo Dashboard.
        # Read only the exact visible synthetic card and its one h4-linked list.
        need(self.current=="repository-dashboard"
             and self.main_title() in ("FixtureRepo — GitEverything","FixtureRepo • main — GitEverything"),
             "dashboard description outside exact fixture view")
        self.verify_picker_fixture("Select exact local companion checkout",self.repo)
        def check():
            root=self.main()
            if root is None:return None
            region=unique([n for n in self.descendants(root) if n.get_role()==self.A.Role.LANDMARK
                           and self.name(n)=="Repository extensions" and self.showing(n)],
                          "visible Repository extensions",missing=True)
            if region is None:return None
            article=unique([n for n in self.descendants(region) if n.get_role()==self.A.Role.ARTICLE
                            and self.name(n)==DASH and self.showing(n)],
                           "visible exact Repo Dashboard article",missing=True)
            if article is None:return None
            rows=[n for n in self.descendants(article) if self.showing(n)]
            starts=[i for i,n in enumerate(rows) if n.get_role()==self.A.Role.HEADING and self.name(n)=="Project guide"]
            if len(starts)!=1:return None
            start=starts[0]
            end=next((i for i in range(start+1,len(rows)) if rows[i].get_role()==self.A.Role.HEADING),len(rows))
            dl=unique([n for n in rows[start+1:end] if n.get_role()==self.A.Role.DESCRIPTION_LIST],
                      "exact Project guide description list",missing=True)
            if dl is None:return None
            return self.scoped_description_pair([dl],"Review policy","Read-only review; publish only after confirmation",
                                                exact_list_text="Review policy Read-only review; publish only after confirmation Git workflow Inspect changes before staging or committing")
        wait(check,"actual Repo Dashboard Project guide description pair")
    def verify_user_mode_description(self,kind):
        # Exact source-known dl/dt/dd fields in UserModeWasmControls.tsx
        # (stable SHA a1ae999499ba7c4bb25b689b8014d2e4713c3edff1146c01baad4495aa7dbe4b).
        # Same observed WebKit description roles, but no new runtime claim
        # until these exact fields are actually readable. No arbitrary scope.
        spec={
            "component":({"typed-local-install","typed-enable-denial","typed-enable-approval","typed-run-denial","typed-revoke"},
                         "Verified user-mode package details","Component SHA-256",COMPONENT_SHA),
            "prepared":({"typed-prepare-exact-checkout","typed-run-denial"},
                        "User-mode WASM sandbox","Prepared native checkout","Observed - rechecked at run"),
            "revoked":({"typed-revoke"},"User-mode WASM sandbox","Prepared native checkout","Not prepared"),
            "revision":({"typed-run-status"},"User-mode worktree status result","Revision",self.head),
        }
        need(kind in spec,"unsupported description read")
        stages,section,label,value=spec[kind]
        need(self.current in stages,"description read outside exact typed stage")
        def check():
            root=self.main()
            if root is None:return None
            panel=unique([n for n in self.descendants(root) if n.get_role()==self.A.Role.LANDMARK
                          and self.name(n)=="User-mode executable plugins"],
                         "exact user-mode executable panel",missing=True)
            if panel is None:return None
            matching=[]
            for row in self.descendants(panel):
                if row.get_role()!=self.A.Role.LIST_ITEM:continue
                identity=self.text(row,showing=False)
                if PLUGIN in identity and PACKAGE_SHA in identity:matching.append(row)
            exact=unique(matching,"exact installed synthetic row with package digest",missing=True)
            if exact is None:return None
            scope=unique([n for n in self.descendants(exact) if n.get_role()==self.A.Role.LANDMARK
                          and self.name(n)==section],"exact typed description scope "+section,missing=True)
            if scope is None:return None
            rows=self.descendants(scope)
            if section=="User-mode WASM sandbox":
                # Its one own dl precedes the nested named inspection/result
                # sections. Do not read other nested description material.
                end=next((i for i,n in enumerate(rows) if self.name(n) in
                          ("Verified user-mode package details","User-mode worktree status result")
                          and n.get_role()==self.A.Role.LANDMARK),len(rows))
                rows=rows[:end]
            dl=unique([n for n in rows if n.get_role()==self.A.Role.DESCRIPTION_LIST],
                      "exact typed description list",missing=True)
            if dl is None:return None
            return self.scoped_description_pair([dl],label,value)
        wait(check,"actual typed description pair "+kind)
    def verify_user_mode_status(self,kind):
        # Actual V8 typed-install screenshot has visible "User-mode execution
        # disabled." and role54 STATUS_BAR with empty AX name. Stable
        # UserModeWasmControls.tsx SHA a1ae999499ba7c4bb25b689b8014d2e4713c3edff1146c01baad4495aa7dbe4b
        # and UserModeExecutablePanel.tsx SHA 638fe13e01fc0c664cd45475209c41c50a9496e053940a39ca26d9b86a157a24
        # identify exact p role=status/alert fields. Read only actual bounded
        # text interfaces inside the exact synthetic package and named scope.
        specs={
            "disabled":({"typed-local-install","typed-enable-denial","typed-revoke"},
                        "User-mode WASM sandbox",self.A.Role.STATUS_BAR,"User-mode execution disabled."),
            "enabled":({"typed-enable-approval"},"User-mode WASM sandbox",self.A.Role.STATUS_BAR,
                       "User-mode execution enabled. Each run requires native approval."),
            "summary":({"typed-run-status"},"User-mode worktree status result",self.A.Role.STATUS_BAR,SUMMARY),
            # V9 actual cancellation screenshot and AX roster (role101, name empty)
            # qualify WebKit GTK's NOTIFICATION mapping of the source role=alert.
            # Only this exact cancellation field uses NOTIFICATION, no fallback.
            "cancelled":({"typed-enable-denial","typed-run-denial"},"User-mode executable plugins",self.A.Role.NOTIFICATION,
                         "User-mode operation cancelled, unavailable or stale. Refresh the exact package before retrying."),
            "registry":({"typed-remove"},"User-mode executable plugins",self.A.Role.STATUS_BAR,
                        "Native registry read. Refresh an exact package status to check Worker availability."),
        }
        need(kind in specs,"unsupported typed status read")
        stages,section,role,expected=specs[kind]
        need(self.current in stages,"typed status read outside exact stage")
        def check():
            root=self.main()
            if root is None:return None
            panel=unique([n for n in self.descendants(root) if n.get_role()==self.A.Role.LANDMARK
                          and self.name(n)=="User-mode executable plugins"],
                         "exact user-mode executable panel",missing=True)
            if panel is None:return None
            if kind=="registry":
                # Source registry status belongs to the panel; after removal
                # the previous exact synthetic identity must no longer be present.
                need(PLUGIN not in self.text(panel,showing=False),"synthetic package still present after removal")
                scope=panel
            else:
                matching=[]
                for row in self.descendants(panel):
                    if row.get_role()!=self.A.Role.LIST_ITEM:continue
                    identity=self.text(row,showing=False)
                    if PLUGIN in identity and PACKAGE_SHA in identity:matching.append(row)
                exact=unique(matching,"exact installed synthetic row with package digest",missing=True)
                if exact is None:return None
                if kind=="cancelled":
                    # The exact source error is the enclosing panel alert,
                    # not inside a row; custody of the one package above is
                    # still required. No other alerts or result text allowed.
                    scope=panel
                else:
                    scope=unique([n for n in self.descendants(exact) if n.get_role()==self.A.Role.LANDMARK
                                  and self.name(n)==section],"exact typed status scope "+section,missing=True)
                    if scope is None:return None
            rows=self.descendants(scope)
            if section=="User-mode WASM sandbox":
                # The execution state status precedes the optional result;
                # never confuse it with the separately scoped result summary.
                end=next((i for i,n in enumerate(rows) if self.name(n)=="User-mode worktree status result"
                          and n.get_role()==self.A.Role.LANDMARK),len(rows))
                rows=rows[:end]
            # Visible semantic text may sit outside the current scrolling
            # viewport, like existing saw(..., showing=False) assertions.
            # Never scroll/click a status field or read hidden/defunct nodes.
            if kind=="cancelled":
                # Observed empty-name NOTIFICATION outside the exact package row.
                # The source places the alert after the row list in this panel.
                package_nodes=self.descendants(exact)
                rows=[n for n in rows if n!=exact and n not in package_nodes]
            nodes=[n for n in rows if n.get_role()==role and self.visible(n)
                   and (kind!="cancelled" or not self.name(n))]
            node=unique(nodes,"exact visible status field "+kind,missing=True)
            if node is None:return None
            need(self.owner(node.get_process_id()) and self.visible(node) and node.get_role()==role
                 and (kind!="cancelled" or not self.name(node)),
                 "unqualified typed status node")
            iface=node.get_text_iface()
            need(iface is not None,"typed status text interface unavailable")
            length=self.A.Text.get_character_count(iface)
            need(type(length) is int and 0<length<=1024,"typed status text unavailable/out of bounds")
            value=normalize(self.A.Text.get_text(iface,0,length))
            need(bool(value) and value==expected,"exact typed status text differs")
            return True
        wait(check,"actual exact typed status "+kind)
    def btn(self,root,name,roles=None,enabled=True,missing=False,prefix=False):
        if root is None:return None
        if roles is None:
            roles=(self.A.Role.PUSH_BUTTON,self.A.Role.TOGGLE_BUTTON,self.A.Role.PAGE_TAB)
        rows=[]
        for n in self.descendants(root):
            label=self.name(n)
            if n.get_role() in roles and (label.startswith(name) if prefix else label==name):
                if enabled and not self.enabled(n):continue
                rows.append(n)
        return unique(rows,name,missing=missing)
    def expose(self,node):
        if self.showing(node):return
        comp=node.get_component_iface()
        need(comp is not None and comp.scroll_to(self.A.ScrollType.ANYWHERE),"offscreen target cannot be exposed semantically")
    def action(self,node):
        need(self.owner(node.get_process_id()) and self.showing(node) and self.enabled(node),"target not visibly actionable")
        iface=node.get_action_iface(); need(iface is not None,"no semantic action interface")
        actions=[iface.get_action_name(i) for i in range(iface.get_n_actions())]
        # AT-SPI/WebKit may advertise press, click or activate; never choose arbitrary index.
        allowed=[i for i,a in enumerate(actions) if a in ("click","press","activate")]
        need(len(allowed)==1,"ambiguous accessibility action: "+str(actions))
        need(iface.do_action(allowed[0]),"semantic action failed")
    def click(self,name,roles=None,prefix=False,dialog_title=None):
        self.focus(self.window)
        def target():
            root=self.main()
            if dialog_title:
                root=self.web_modal(dialog_title)
            n=self.btn(root,name,roles=roles,missing=True,prefix=prefix)
            if n is not None and not self.showing(n):self.expose(n);return None
            return n
        n=wait(target,"unique visible "+name)
        need(command("xdotool","getactivewindow")==self.window,"main focus changed before action")
        self.action(n)
    def web_modal(self,title):
        root=self.main()
        if root is None:return None
        rows=[n for n in self.descendants(root) if n.get_role()==self.A.Role.DIALOG and self.name(n)==title]
        return unique(rows,title,missing=True)
    def key(self,xid,*keys):
        self.focus(xid); command("xdotool","key","--clearmodifiers",*keys)
    def shot(self,label,xid=None):
        xid=xid or self.window;self.owns_xid(xid)
        p=self.output/(label+".png")
        subprocess.run(["import","-window",xid,str(p)],check=True,timeout=10)
        need(p.stat().st_size>0,"empty screenshot")
        return {"name":p.name,"sha256":hashlib.sha256(p.read_bytes()).hexdigest()}
    def record(self,label,details=None):
        row={"id":label,"result":"passed","evidence":self.shot(label)}
        if details:row.update(details)
        self.steps.append(row);self.receipt("running")
    def receipt(self,outcome,error=None):
        r={"schemaVersion":1,"layer":"packaged-published-plugin-smoke","scope":"signed .112 AppImage extracted AppRun, offline isolated synthetic GUI; not physical, FUSE, external account or historical admission",
           "caseAdmitted":False,"sourceSha":os.environ["GITHUB_SHA"],"runId":os.environ["GITHUB_RUN_ID"],"attempt":os.environ["GITHUB_RUN_ATTEMPT"],
           "fixtureRevision":self.head,"outcome":outcome,"checks":self.steps}
        if error:r.update(stage=self.current,error=error)
        (self.output/"plugin-smoke-result.json").write_text(json.dumps(r,indent=2)+"\n")
    def picker_geometry(self,xid):
        raw=command("xdotool","getwindowgeometry","--shell",xid)
        fields=dict(line.split("=",1) for line in raw.splitlines() if "=" in line)
        need(all(k in fields and re.fullmatch(r"-?[0-9]+",fields[k])
                 for k in ("X","Y","WIDTH","HEIGHT")),"invalid picker X11 geometry")
        geometry=tuple(int(fields[k]) for k in ("X","Y","WIDTH","HEIGHT"))
        need(geometry[2]>0 and geometry[3]>0,"invalid picker client dimensions")
        return geometry
    def picker_extents(self,n):
        c=n.get_component_iface()
        need(c is not None,"picker AX component unavailable")
        r=c.get_extents(self.A.CoordType.SCREEN)
        return (r.x,r.y,r.width,r.height)
    def picker_root(self,title,xid):
        # Hosted diagnostic 53020265753: the exact owned GTK chooser root
        # is FILE_CHOOSER, not DIALOG/FRAME. Only this picker-specific
        # method recognizes that role; native consent top() is unchanged.
        need(title in NATIVE_PICKERS,"unexpected picker title")
        need(self.native_xid(title)==xid and command("xdotool","getactivewindow")==xid,
             "picker XID/title/owner/focus changed")
        app=self.application()
        if app is None:return None
        d=unique([n for n in children(app,64) if n.get_process_id()==self.pid
                  and n.get_role()==self.A.Role.FILE_CHOOSER and self.name(n)==title
                  and self.showing(n) and self.enabled(n)
                  and self.states(n).contains(self.A.StateType.ACTIVE)],
                 "owned active exact FILE_CHOOSER root",missing=True)
        if d is None:return None
        client=self.picker_geometry(xid)
        outer=self.picker_extents(d)
        x,y,w,h=client;ox,oy,ow,oh=outer
        need(ow>0 and oh>0 and ox<=x and oy<=y and x+w<=ox+ow and y+h<=oy+oh,
             "AX chooser bounds do not contain exact X11 client")
        # Both actual snapshots show one visible direct FILLER child whose
        # geometry is exactly the X11 client rectangle. Do not use guessed
        # decoration offsets or merely overlapping window rectangles.
        unique([n for n in children(d,64) if n.get_process_id()==self.pid
                and n.get_role()==self.A.Role.FILLER and self.showing(n)
                and self.picker_extents(n)==client],"exact AX chooser client rectangle")
        need(self.native_xid(title)==xid and command("xdotool","getactivewindow")==xid,
             "picker identity changed during qualification")
        return d
    def verify_picker_fixture(self,title,path):
        # Keep every existing smoke picker within its exact synthetic folder
        # and known title. This does not authorize another title or source.
        allowed={
            "Choose extension directory":{"dashboard","negative"},
            "Select local user-mode WASM package directory":{"status-consumer"},
            "Select exact local companion checkout":{"FixtureRepo"},
        }
        need(title in allowed and path.parent==self.root and path.name in allowed[title]
             and path.is_dir() and not path.is_symlink() and path.resolve(strict=True)==path,
             "nonfixture folder or mismatched picker title")
        pins={
            "dashboard":{"manifest.json":"c00c823b73ae88ec577a95e54a2cf352861444b631f85000fca1fec87c3e0fd2"},
            "negative":{"manifest.json":"8858aa58d3234c74407a0856640c0bc6808c9e6739886512565d2d0592797230"},
            "status-consumer":{"manifest.json":"0b876a0ca50d1187f6b3dcf9dacae2265ac39da411bfe46cb436eb4377903abf",
                               "component.wasm":COMPONENT_SHA},
        }
        if path.name=="FixtureRepo":
            need((path/".git").is_dir() and not (path/".git").is_symlink()
                 and command("git","-C",str(path),"rev-parse","HEAD")==self.head,
                 "synthetic companion checkout identity changed")
        else:
            expected=pins[path.name]
            need({p.name for p in path.iterdir()}==set(expected),"unexpected fixture package contents")
            for name,sha in expected.items():
                p=path/name
                need(p.is_file() and not p.is_symlink() and p.stat().st_size<=16384
                     and hashlib.sha256(p.read_bytes()).hexdigest()==sha,
                     "synthetic fixture package identity changed")
        return path
    def picker(self,title,path):
        path=self.verify_picker_fixture(title,path)
        xid=wait(lambda:self.native_xid(title),"owned native chooser "+title)
        self.focus(xid)
        dialog=wait(lambda:self.picker_root(title,xid),"qualified FILE_CHOOSER AX root")
        # The actual two snapshots exposed a single owned child
        # File Chooser Widget with one show_location action. This is the
        # only permitted special picker action, not a generic consent action.
        widget=unique([n for n in self.descendants(dialog) if n.get_process_id()==self.pid
                       and n.get_role()==self.A.Role.FILE_CHOOSER and self.name(n)=="File Chooser Widget"
                       and self.showing(n) and self.enabled(n)],"exact File Chooser Widget")
        iface=widget.get_action_iface()
        need(iface is not None and iface.get_n_actions()==1
             and iface.get_action_name(0)=="show_location","unexpected chooser widget action")
        need(self.picker_root(title,xid) is not None and widget.get_process_id()==self.pid
             and widget.get_role()==self.A.Role.FILE_CHOOSER and self.name(widget)=="File Chooser Widget"
             and self.showing(widget) and self.enabled(widget)
             and iface.get_n_actions()==1 and iface.get_action_name(0)=="show_location",
             "chooser widget changed before showing location")
        need(iface.do_action(0),"show_location action failed")
        def location():
            d=self.picker_root(title,xid)
            if d is None:return None
            return unique([n for n in self.descendants(d) if n.get_process_id()==self.pid
                           and n.get_role() in (self.A.Role.ENTRY,self.A.Role.TEXT)
                           and self.showing(n) and self.enabled(n) and self.states(n).contains(self.A.StateType.EDITABLE)
                           and self.states(n).contains(self.A.StateType.FOCUSED)],"editable focused picker path",missing=True)
        entry=wait(location,"focused location entry")
        edit=entry.get_editable_text_iface();need(edit is not None,"picker edit unavailable")
        need(self.picker_root(title,xid) is not None and entry.get_process_id()==self.pid
             and entry.get_role() in (self.A.Role.ENTRY,self.A.Role.TEXT) and self.showing(entry) and self.enabled(entry)
             and self.states(entry).contains(self.A.StateType.EDITABLE) and self.states(entry).contains(self.A.StateType.FOCUSED),
             "picker entry changed before exact synthetic path")
        need(edit.set_text_contents(str(path)),"picker path not written")
        def exact_path():
            fresh=location()
            return fresh if fresh is not None and self.content(fresh)==str(path) else None
        wait(exact_path,"exact synthetic path readback")
        self.shot("picker-"+path.name,xid)
        def accept():
            d=self.picker_root(title,xid)
            if d is None or exact_path() is None:return None
            return unique([n for n in self.descendants(d) if n.get_process_id()==self.pid
                           and n.get_role()==self.A.Role.PUSH_BUTTON and self.name(n)=="Open"
                           and self.showing(n) and self.enabled(n)],"exact enabled Open",missing=True)
        # Initial Open was visibly disabled in the actual diagnostic. Act
        # only if it becomes enabled while exact path is freshly confirmed.
        # Never press Return or infer a path from loose breadcrumb labels.
        button=wait(accept,"qualified enabled Open for exact synthetic path")
        action=button.get_action_iface()
        need(action is not None and action.get_n_actions()==1
             and action.get_action_name(0)=="click","unexpected picker Open action")
        self.verify_picker_fixture(title,path)
        need(self.picker_root(title,xid) is not None and exact_path() is not None
             and button.get_process_id()==self.pid and self.name(button)=="Open"
             and button.get_role()==self.A.Role.PUSH_BUTTON and self.showing(button) and self.enabled(button)
             and action.get_n_actions()==1 and action.get_action_name(0)=="click",
             "picker identity/path/button changed before Open")
        self.action(button)
        wait(lambda:self.native_xid(title) is None,"exact picker closed")
    def consent(self,title,button,required,shot):
        xid=wait(lambda:self.native_xid(title),"owned native consent "+title)
        self.focus(xid)
        def observed():
            d=self.top(title,True)
            if d is None:return None
            text=self.text(d)
            return d if all(normalize(x) in text for x in required) else None
        d=wait(observed,"exact native consent identity "+title)
        n=self.btn(d,button,roles=(self.A.Role.PUSH_BUTTON,),missing=False)
        need(self.showing(n) and self.native_xid(title)==xid and command("xdotool","getactivewindow")==xid,"native consent changed")
        evidence=self.shot(shot,xid)
        self.action(n)
        wait(lambda:self.native_xid(title) is None,"native consent dismissed")
        self.focus(self.window)
        return evidence
    def settings(self):
        # In hosted run 53016657539 Ctrl+, did not switch the actual AppImage
        # view; the captured owned AX tree had a Settings toolbar button.
        # Subsequent visits can use an existing Settings document page tab.
        if self.current=="declarative-disable-remove":
            self.navigate_known_nonconsent("settings-return")
        else:
            self.focus(self.window)
            def nav():
                root=self.main()
                if root is None:return None
                for role in (self.A.Role.PAGE_TAB,self.A.Role.PUSH_BUTTON):
                    n=self.btn(root,"Settings",roles=(role,),missing=True)
                    if n is not None:
                        if not self.showing(n):self.expose(n);return None
                        return n
                return None
            n=wait(nav,"owned visible Settings page tab or toolbar button")
            need(command("xdotool","getactivewindow")==self.window,"Settings navigation lost focus")
            self.action(n)
            self.saw("Settings sections","Personalize GitEverything and manage integrations")
        self.click("Extensions",roles=(self.A.Role.PUSH_BUTTON,self.A.Role.PAGE_TAB,self.A.Role.RADIO_BUTTON))
        self.saw("Extension platform","Developer mode")
    def open_repositories_tab(self):
        # Real V5 run 53021982855 stopped on the exact Repositories PAGE_TAB
        # with one unnamed AX action. Do not call an unnamed action. Exact
        # stable WorkDocumentBar.tsx (SHA256 f4527b7b0b78557b3778f19083df9cc140f86a90d2df2fff1c9c90ebf8bbe640)
        # defines this as a native HTML button type=button role=tab whose
        # onClick calls activateWorkTab("repositories"); normal Enter is
        # appropriate only after actual AX focus on this exact control.
        need(self.current=="repository-dashboard" and self.main_title()=="GitEverything",
             "repository navigation outside synthetic dashboard stage/main")
        self.focus(self.window)
        def target():
            root=self.main()
            if root is None:return None
            tabs=unique([n for n in self.descendants(root) if n.get_role()==self.A.Role.PAGE_TAB_LIST
                         and self.name(n)=="Work documents" and self.showing(n)],"exact visible Work documents",missing=True)
            if tabs is None:return None
            n=unique([n for n in self.descendants(tabs) if n.get_role()==self.A.Role.PAGE_TAB
                      and self.name(n)=="Repositories" and self.showing(n) and self.enabled(n)],
                     "visible Repositories tab",missing=True)
            return n
        n=wait(target,"owned Repositories tab in Work documents")
        def qualified(n):
            return (n is not None and self.owner(n.get_process_id()) and n.get_role()==self.A.Role.PAGE_TAB
                    and self.name(n)=="Repositories" and self.showing(n) and self.enabled(n)
                    and self.states(n).contains(self.A.StateType.FOCUSABLE)
                    and command("xdotool","getactivewindow")==self.window and self.main_title()=="GitEverything")
        need(qualified(n) and not self.states(n).contains(self.A.StateType.SELECTED),
             "unqualified inactive Repositories tab")
        a=n.get_action_iface()
        need(a is not None and a.get_n_actions()==1 and a.get_action_name(0)=="",
             "unexpected Repositories AX action; not the observed case")
        component=n.get_component_iface()
        need(component is not None and component.grab_focus(),"Repositories AX focus failed")
        def focused():
            fresh=target()
            return fresh if qualified(fresh) and self.states(fresh).contains(self.A.StateType.FOCUSED) else None
        fresh=wait(focused,"fresh focused Repositories tab")
        a=fresh.get_action_iface()
        need(qualified(fresh) and self.states(fresh).contains(self.A.StateType.FOCUSED)
             and not self.states(fresh).contains(self.A.StateType.SELECTED)
             and a is not None and a.get_n_actions()==1 and a.get_action_name(0)=="",
             "Repositories identity/focus/action changed before Enter")
        # One standard keyboard activation for this exact focused HTML
        # button. No generic key fallback, coordinate, or unnamed action.
        command("xdotool","key","--clearmodifiers","Return")
        wait(lambda:(lambda n:qualified(n) and self.states(n).contains(self.A.StateType.SELECTED))(target()),
             "Repositories selected after verified Enter")
        self.saw("Local repositories","FixtureRepo")
    def navigate_known_nonconsent(self,kind):
        # Only these three source-supported, read-only navigation controls.
        # The real V6 capture 53023376585 showed FixtureRepo main LIST_ITEM
        # and a sole unnamed action. Exact stable RepoList.tsx
        # (SHA d104d8409c88ec1ffd930efa10f41257981063032b0fd83ab82814c961cde131)
        # implements it as button role=option and handles Enter using its
        # concrete data-repo-path. Exact stable RepoWorkbenchTabs.tsx
        # (SHA c31fa011c8b8910789ec948bc5e3c8be8d38c7b4270c96854e4fef556b07ff9e)
        # renders Extensions within CORE tabs, via native Base UI 1.9.0
        # button role=tab. WorkDocumentBar UtilityWorkTab similarly renders
        # Settings as native HTML button role=tab with activateWorkTab.
        repo_titles={"FixtureRepo — GitEverything","FixtureRepo • main — GitEverything"}
        specs={
            "fixture-repo":("repository-dashboard",{"GitEverything"},"FixtureRepo main",self.A.Role.LIST_ITEM),
            "repo-extensions":("repository-dashboard",repo_titles,"Extensions",self.A.Role.PAGE_TAB),
            "settings-return":("declarative-disable-remove",repo_titles,"Settings",self.A.Role.PAGE_TAB),
        }
        need(kind in specs,"unapproved non-consent navigation")
        stage,titles,name,role=specs[kind]
        need(self.current==stage and self.main_title() in titles,"navigation stage/window mismatch")
        self.verify_picker_fixture("Select exact local companion checkout",self.repo)
        self.focus(self.window)
        def target():
            root=self.main()
            if root is None:return None
            if kind=="fixture-repo":
                group=unique([n for n in self.descendants(root) if n.get_role()==self.A.Role.LIST_BOX
                              and self.name(n)=="Repositories" and self.showing(n)],
                             "exact Repositories listbox",missing=True)
                if group is None:return None
                # Observed synthetic folder group has one repo and exact
                # parent path. Refuse a similarly-named repo elsewhere.
                folder_name=f"{self.root.name} 1 {self.root}"
                unique([n for n in self.descendants(group) if n.get_role()==self.A.Role.PUSH_BUTTON
                        and self.name(n)==folder_name and self.showing(n)],
                       "exact one-repo synthetic path group")
                candidates=[n for n in self.descendants(group) if n.get_role()==role and self.name(n)==name]
            elif kind=="settings-return":
                group=unique([n for n in self.descendants(root) if n.get_role()==self.A.Role.PAGE_TAB_LIST
                              and self.name(n)=="Work documents" and self.showing(n)],
                             "exact Work documents",missing=True)
                if group is None:return None
                candidates=[n for n in self.descendants(group) if n.get_role()==role and self.name(n)==name]
            else:
                groups=[]
                for g in self.descendants(root):
                    if g.get_role()!=self.A.Role.PAGE_TAB_LIST or not self.showing(g):continue
                    items=[n for n in self.descendants(g) if n.get_role()==self.A.Role.PAGE_TAB and self.showing(n)]
                    labels=[self.name(n) for n in items]
                    if all(labels.count(x)==1 for x in ("Changes","Merge Requests","Worktrees","Extensions")):
                        groups.append(g)
                group=unique(groups,"exact CORE repository tab group",missing=True)
                if group is None:return None
                candidates=[n for n in self.descendants(group) if n.get_role()==role and self.name(n)==name]
            return unique([n for n in candidates if self.showing(n) and self.enabled(n)],
                          "exact navigation "+kind,missing=True)
        def qualified(n):
            return (n is not None and self.current==stage and self.main_title() in titles
                    and self.owner(n.get_process_id()) and n.get_role()==role and self.name(n)==name
                    and self.showing(n) and self.enabled(n)
                    and command("xdotool","getactivewindow")==self.window)
        n=wait(target,"exact owned navigation "+kind)
        need(qualified(n),"navigation target changed")
        a=n.get_action_iface()
        need(a is not None and 1<=a.get_n_actions()<=3,"navigation action interface unqualified")
        actions=[a.get_action_name(i) for i in range(a.get_n_actions())]
        if sum(x in ("click","press","activate") for x in actions)==1:
            # Existing named action path, already permitted; no policy change.
            need(qualified(n),"named navigation identity changed")
            self.action(n)
        else:
            need(actions==[""] and self.states(n).contains(self.A.StateType.FOCUSABLE),
                 "unqualified action for known navigation")
            component=n.get_component_iface()
            need(component is not None and component.grab_focus(),"known navigation focus failed")
            def focused():
                fresh=target()
                return fresh if qualified(fresh) and self.states(fresh).contains(self.A.StateType.FOCUSED) else None
            fresh=wait(focused,"fresh focused "+kind)
            a=fresh.get_action_iface()
            need(qualified(fresh) and self.states(fresh).contains(self.A.StateType.FOCUSED)
                 and a is not None and a.get_n_actions()==1 and a.get_action_name(0)=="",
                 "known navigation identity/focus/action changed")
            # Base UI can activate a tab on focus. If so, do not activate
            # it again. No unnamed action is ever invoked.
            if role!=self.A.Role.PAGE_TAB or not self.states(fresh).contains(self.A.StateType.SELECTED):
                self.verify_picker_fixture("Select exact local companion checkout",self.repo)
                need(qualified(fresh) and self.states(fresh).contains(self.A.StateType.FOCUSED)
                     and a.get_n_actions()==1 and a.get_action_name(0)=="",
                     "navigation changed before Enter")
                command("xdotool","key","--clearmodifiers","Return")
        # User-visible readback only; all cases still guarded by existing
        # assertions. No install, consent, permission or execution fallback.
        if kind=="fixture-repo":
            wait(lambda:self.main_title() in repo_titles,"exact fixture repository title")
            self.saw("FixtureRepo")
        elif kind=="repo-extensions":
            wait(lambda:(lambda n:qualified(n) and self.states(n).contains(self.A.StateType.SELECTED))(target()),
                 "repository Extensions tab selected")
            self.saw("Repository extensions")
        else:
            # RepositoryView may remain mounted while Settings is selected.
            # Stable source resets the OS title only on repository unmount;
            # retain exact known title custody and prove selected Settings.
            def settings_selected():
                fresh=target()
                return (fresh is not None and self.owner(fresh.get_process_id())
                        and self.name(fresh)=="Settings" and fresh.get_role()==self.A.Role.PAGE_TAB
                        and self.showing(fresh) and self.enabled(fresh)
                        and self.states(fresh).contains(self.A.StateType.SELECTED)
                        and self.main_title() in repo_titles|{"GitEverything"}
                        and command("xdotool","getactivewindow")==self.window)
            wait(settings_selected,"owned selected Settings tab")
            self.saw("Settings sections","Personalize GitEverything and manage integrations")
    def open_repo(self):
        self.open_repositories_tab()
        self.navigate_known_nonconsent("fixture-repo")
    def enable_developer_mode(self):
        # Exact real role/action observed on signed 0.15.112 by hosted
        # 53017404170: unchecked toggle-button "Developer mode", ["check"].
        # This does not extend the generic action allowlist or native consent.
        self.focus(self.window)
        def toggle():
            root=self.main()
            if root is None:return None
            n=self.btn(root,"Developer mode",roles=(self.A.Role.TOGGLE_BUTTON,),missing=True)
            if n is not None and not self.showing(n):self.expose(n);return None
            return n
        n=wait(toggle,"exact visible Developer mode toggle")
        need(self.owner(n.get_process_id()) and self.name(n)=="Developer mode"
             and n.get_role()==self.A.Role.TOGGLE_BUTTON and self.showing(n) and self.enabled(n)
             and not self.states(n).contains(self.A.StateType.CHECKED)
             and command("xdotool","getactivewindow")==self.window,
             "Developer mode control/state/owner/focus changed")
        iface=n.get_action_iface()
        need(iface is not None and iface.get_n_actions()==1
             and iface.get_action_name(0)=="check","unexpected Developer mode action")
        need(iface.do_action(0),"Developer mode check action failed")
        def checked():
            root=self.main()
            if root is None:return None
            fresh=self.btn(root,"Developer mode",roles=(self.A.Role.TOGGLE_BUTTON,),missing=True)
            folder=self.btn(root,"Install from folder",missing=True)
            return (fresh is not None and folder is not None
                    and self.owner(fresh.get_process_id()) and self.showing(fresh)
                    and self.states(fresh).contains(self.A.StateType.CHECKED)
                    and self.enabled(folder))
        wait(checked,"Developer mode checked and folder install available")
    def package_status(self,inspection=False):
        if inspection:
            self.click("Inspect package")
            self.saw("Verified user-mode package details");self.verify_user_mode_description("component")
        self.click("Refresh user-mode status")
    def no_result(self):
        # Determine actual accessible absence only after a qualified main tree
        # and the exact status text are available.
        text=self.text(self.main(),showing=False)
        need(SUMMARY not in text and "User-mode worktree status result" not in text,"unexpected result after cancelled/revoked execution")
    def run(self):
        self.current="qualify-main-and-settings"
        self.focus(self.window)
        wait(self.main,"packaged WebKit AX main")
        self.settings()
        # Developer mode initially off: folder install disabled and switch available.
        s=self.btn(self.main(),"Developer mode",roles=(self.A.Role.TOGGLE_BUTTON,self.A.Role.CHECK_BOX,self.A.Role.SWITCH),missing=False)
        need(not self.states(s).contains(self.A.StateType.CHECKED),"developer mode unexpectedly pre-enabled")
        folder=self.btn(self.main(),"Install from folder",enabled=False)
        need(not self.enabled(folder),"installation unexpectedly enabled before consent")
        self.record("ax-qualified-and-developer-default-off")
        self.current="declarative-install"
        self.enable_developer_mode()
        self.click("Install from folder");self.picker("Choose extension directory",self.root/"dashboard")
        self.saw("Review extension before installing",DASH,"No permissions requested.")
        self.click("Install disabled",dialog_title="Review extension before installing")
        self.saw(DASH,"Disabled")
        self.record("declarative-installed-disabled")
        self.click("Enable");self.saw(DASH,"Enabled")
        self.record("declarative-enabled")
        self.current="repository-dashboard"
        self.open_repo();self.navigate_known_nonconsent("repo-extensions")
        self.verify_repository_dashboard()
        self.record("declarative-dashboard-rendered")
        self.current="declarative-disable-remove"
        self.settings();self.saw(DASH,"Enabled");self.click("Disable");self.saw(DASH,"Disabled")
        self.record("declarative-disabled")
        self.click("Uninstall");self.saw("Uninstall extension?",DASH);self.click("Uninstall",dialog_title="Uninstall extension?")
        self.saw("No extensions installed")
        self.record("declarative-confirmed-uninstall")
        self.current="declarative-permissions-negative"
        self.click("Install from folder");self.picker("Choose extension directory",self.root/"negative")
        self.saw("Review extension before installing",NEG,"snapshot.read",NOTE);self.click("Install disabled",dialog_title="Review extension before installing")
        self.saw(NEG,"Disabled",NOTE)
        need(not self.enabled(self.btn(self.main(),"Enable",enabled=False)),"permission-requesting plugin enabled")
        self.record("declarative-permissions-fail-closed")
        self.click("Uninstall");self.saw("Uninstall extension?",NEG);self.click("Uninstall",dialog_title="Uninstall extension?");self.saw("No extensions installed")
        self.current="typed-local-install"
        self.click("Choose local user-mode directory")
        self.picker("Select local user-mode WASM package directory",self.root/"status-consumer")
        ev=self.consent("Install disabled local user-mode plugin","Install disabled",(PLUGIN,PACKAGE_SHA,"Copy exact local material only","no source-directory execution or capability grant"),"typed-install-consent")
        self.saw(PLUGIN,PACKAGE_SHA);self.package_status(True);self.verify_user_mode_status("disabled")
        self.record("typed-installed-disabled",{"nativeConsent":ev})
        self.current="typed-enable-denial"
        self.click("Enable user-mode")
        ev=self.consent("Enable user-mode WASM plugin","Cancel",(PLUGIN,PACKAGE_SHA,"Declared typed permissions","Language sandbox only"),"typed-enable-denied-dialog")
        self.verify_user_mode_status("cancelled")
        self.package_status(True);self.verify_user_mode_status("disabled");self.no_result()
        self.record("typed-enable-denied",{"nativeConsent":ev})
        self.current="typed-enable-approval"
        self.click("Enable user-mode")
        ev=self.consent("Enable user-mode WASM plugin","Enable user mode",(PLUGIN,PACKAGE_SHA,"Declared typed permissions","Language sandbox only"),"typed-enable-approved-dialog")
        self.verify_user_mode_status("enabled")
        self.record("typed-enable-approved",{"nativeConsent":ev})
        self.package_status(True);self.verify_user_mode_status("enabled")
        self.current="typed-prepare-exact-checkout"
        self.click("Prepare exact checkout");self.picker("Select exact local companion checkout",self.repo)
        ev=self.consent("Prepare local companion context","Prepare only",(str(self.repo),self.head,"local context selection only","no connection or data access is granted"),"typed-prepare-checkout")
        self.verify_user_mode_description("prepared");self.record("typed-checkout-prepared",{"nativeConsent":ev})
        self.current="typed-run-denial"
        self.click("Run worktree status")
        required=(PLUGIN,PACKAGE_SHA,str(self.repo),self.head,"giteverything.worktree-status","read-status","No ambient filesystem","Language sandbox")
        ev=self.consent("Run user-mode WASM plugin","Cancel",required,"typed-run-cancel-dialog")
        self.verify_user_mode_status("cancelled")
        self.package_status(True);self.verify_user_mode_description("prepared");self.no_result()
        self.record("typed-run-cancelled-no-result",{"nativeConsent":ev})
        self.current="typed-run-status"
        self.click("Run worktree status")
        ev=self.consent("Run user-mode WASM plugin","Run once",required,"typed-run-approved-dialog")
        self.saw("User-mode worktree status result","Untrusted plugin summary");self.verify_user_mode_status("summary");self.verify_user_mode_description("revision")
        self.record("typed-worktree-status-executed",{"nativeConsent":ev})
        self.current="typed-revoke"
        self.click("Revoke prepared checkout");self.verify_user_mode_description("revoked")
        need(not self.enabled(self.btn(self.main(),"Run worktree status",enabled=False)),"run unexpectedly possible without target")
        self.no_result()
        self.click("Revoke user-mode");self.verify_user_mode_status("disabled")
        self.package_status(True);self.verify_user_mode_status("disabled")
        self.record("typed-revoke-removes-run-authority")
        self.current="typed-remove"
        self.click("Remove user-mode package")
        ev=self.consent("Remove user-mode WASM package","Remove",(PACKAGE_SHA,PLUGIN,"only this stored material is removed"),"typed-remove-confirm")
        self.verify_user_mode_status("registry")
        need(PLUGIN not in self.text(self.main(),showing=False),"removed package present")
        self.record("typed-confirmed-remove",{"nativeConsent":ev})
        self.current="fixture-integrity"
        self.package_integrity()
        self.receipt("complete")
    def package_integrity(self):
        # actual immutable git HEAD, staged/unstaged/untracked independently
        # checked outside the plugin; no user profile or provider access.
        need(command("git","-C",str(self.repo),"rev-parse","HEAD")==self.head,"synthetic HEAD changed")
        status=subprocess.check_output(["git","-C",str(self.repo),"status","--porcelain=v1"],text=True,timeout=10)
        need(status.splitlines()==[" M tracked.txt","A  staged.txt","?? untracked.txt"] or status.splitlines()==["A  staged.txt"," M tracked.txt","?? untracked.txt"],"synthetic worktree status unexpectedly changed")
        self.record("fixture-git-state-preserved")
    def diagnostics(self,error):
        try:self.shot("failure-main")
        except Exception:pass
        try:
            root=self.main(); rows=[]
            if root:
                for n in self.descendants(root):
                    if len(rows)>=120: break
                    if self.showing(n): rows.append({"role":str(n.get_role()),"name":self.name(n)[:160]})
            (self.output/"qualified-main-ax-last.json").write_text(json.dumps(rows,indent=2)+"\n")
        except Exception:pass
        self.receipt("blocked-or-failed",str(error)[:500])

def main():
    import gi
    gi.require_version("Atspi","2.0")
    from gi.repository import Atspi
    p=argparse.ArgumentParser()
    p.add_argument("--pid",type=int,required=True)
    p.add_argument("--xid",required=True)
    p.add_argument("--root",type=Path,required=True)
    p.add_argument("--app-root",type=Path,required=True)
    p.add_argument("--output",type=Path,required=True)
    a=p.parse_args()
    need(os.environ.get("GE_PLUGIN_SMOKE_CONTAINER")=="offline-fixture" and os.environ.get("GITHUB_JOB")=="smoke","outside published fixture runtime")
    need(Atspi.init()==0,"AT-SPI unavailable")
    d=Driver(a,Atspi)
    try:d.run()
    except Exception as exc:
        d.diagnostics(exc);raise
if __name__=="__main__":main()
