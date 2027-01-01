#!/usr/bin/env python3
"""Proposed signed Linux History regression; no assertions from source alone.
Requires the root-reviewed public-release verification receipt and a normal,
already launched exact signed AppRun in the previously qualified offline runtime.
Do not run until public release verification and this source are approved.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from history_fixture import verify, owned_private

BASE_SHA = "555588b2826aa0714bfbf82f668235f4727b9a06d9992e2981994902d233919d"
CHANGE_SHA = "e7b6dfd24c77337a849c967b13f4526ad66dcae6"
MR_BLOCKED = [
    {"id":"remote-only-mr-close-shortcut", "result":"not-run-unavailable",
     "reason":"Real MR resolution requires configured GitLab host and API response; no authorized disposable forge/account. No store/IPC substitution."},
    {"id":"warm-mr-changes-file-scroll-focus", "result":"not-run-unavailable",
     "reason":"Real MR changes require a forge-backed MR and authenticated diff. Local commit Changes is not an MR surrogate."},
]

def need(value, message):
    if not value:
        raise RuntimeError(message)

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def rectangle(value):
    r = tuple(int(getattr(value, k)) for k in ("x","y","width","height"))
    need(r[0] >= 0 and r[1] >= 0 and 0 < r[2] <= 4096 and 0 < r[3] <= 4096,
         "invalid on-screen AX rectangle")
    return r

def contains(outer, inner):
    x,y,w,h=outer; a,b,c,d=inner
    return x <= a and y <= b and a+c <= x+w and b+d <= y+h

def same_rect(a,b):
    return all(abs(x-y) <= 4 for x,y in zip(a,b))

def source_gate(args):
    owned_private(args.root)
    out=args.output.stat()
    need(args.output.is_dir() and args.output.resolve(strict=True)==args.output and
         (out.st_uid,out.st_gid)==(os.getuid(),os.getgid()) and (out.st_mode&0o777)==0o700,
         "private output not owned")
    uid,gid=os.getuid(),os.getgid()
    need(uid>0 and gid>0 and os.getresuid()==(uid,)*3 and os.getresgid()==(gid,)*3,
         "not the matching nonroot runtime account")
    lines=Path(f"/proc/{args.pid}/status").read_text().splitlines()
    ids={k:tuple(int(x) for x in next(line for line in lines if line.startswith(k+":")).split()[1:])
         for k in ("Uid","Gid")}
    need(ids=={"Uid":(uid,)*4,"Gid":(gid,)*4},"App runtime account differs")
    need(args.app_root==args.root/"squashfs-root" and args.app_root.resolve(strict=True)==args.app_root,
         "wrong AppRun root")
    need(args.base_driver.is_file() and not args.base_driver.is_symlink() and
         sha(args.base_driver)==BASE_SHA and os.statvfs(args.base_driver).f_flag&os.ST_RDONLY,
         "qualified driver changed or not read-only")
    # Caller separately verifies release publication, signature and exact
    # inclusion of CHANGE_SHA. This guard consumes that sealed proof, never
    # looks up latest, fabricates a pin, or downloads a package.
    need(re.fullmatch(r"[0-9a-f]{64}",args.receipt_sha or "") and
         sha(args.published_receipt)==args.receipt_sha, "release receipt changed")
    r=json.loads(args.published_receipt.read_text())
    need(r.get("stableUpdaterSignatureVerified") is True and r.get("caseAdmitted") is False and
         r.get("sourceSha")==args.test_source_sha and r.get("runId")==os.environ.get("GITHUB_RUN_ID") and
         r.get("attempt")==os.environ.get("GITHUB_RUN_ATTEMPT") and
         r.get("stableSourceSha")==args.public_source_sha and
         r.get("releaseTag")==args.public_tag and
         r.get("asset")=="GitDesktop-Flowforever-linux-x86_64.AppImage",
         "release proof not exact")
    p=args.root/"app.AppImage"; a=r["assets"][r["asset"]]
    need(p.is_file() and not p.is_symlink() and p.stat().st_size==a["bytes"] and
         sha(p)==a["sha256"], "actual AppImage differs from verified public asset")
    interfaces={line.split(":")[0].strip() for line in Path("/proc/net/dev").read_text().splitlines()[2:]}
    need(os.environ.get("GE_POST_RELEASE_HISTORY")=="approved-offline-fixture" and interfaces=={"lo"},
         "outside offline synthetic runtime")
    return r

def load_base(path):
    spec=importlib.util.spec_from_file_location("published_ax_driver",path)
    need(spec is not None and spec.loader is not None,"qualified AX driver missing")
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m

def runner(m):
    class History(m.Driver):
        # Existing qualified V13 owner, XID, bounded AX traversal, synthetic
        # repo navigation and screenshot logic reused without changes.
        def __init__(self,a,A,r,f):
            super().__init__(a,A)
            self.release=r;self.fixture=f;self.stage="qualify"
            self.metrics=[];self.cases=[];self.hit_diagnostics={}
        def receipt(self,outcome,error=None):
            x={"schemaVersion":1,"layer":"signed-published-history-regression",
               "caseAdmitted":False,"scope":"one Linux extracted signed AppImage, real local Git, offline and synthetic; not physical, MR, other platforms or history admission",
               "changeCommit":CHANGE_SHA,"releaseTag":self.release["releaseTag"],
               "stableSourceSha":self.release["stableSourceSha"],"testSourceSha":self.a.test_source_sha,
               "assetSha256":self.release["assets"][self.release["asset"]]["sha256"],
               "runId":os.environ.get("GITHUB_RUN_ID"),"attempt":os.environ.get("GITHUB_RUN_ATTEMPT"),
               "fixtureHead":self.head,"outcome":outcome,"checks":self.cases,
               "unavailable":MR_BLOCKED,"scrollEvidence":self.metrics}
            if error: x.update(stage=self.stage,error=str(error)[:500])
            (self.output/"history-regression-result.json").write_text(json.dumps(x,indent=2)+"\n")
        def record_case(self,c):
            self.cases.append({"id":c,"result":"passed","evidence":self.shot(c)})
            self.receipt("running")
        def bounds(self):
            self.owns_xid(self.window)
            raw=m.command("xdotool","getwindowgeometry","--shell",self.window)
            fields=dict(line.split("=",1) for line in raw.splitlines() if "=" in line)
            return tuple(int(fields[k]) for k in ("X","Y","WIDTH","HEIGHT"))
        def live_nodes(self,roles,scope=None):
            root=scope or self.main()
            if root is None:return []
            return [n for n in self.descendants(root) if n.get_role() in roles and
                    self.showing(n) and self.owner(n.get_process_id())]
        def hit_chain(self,node,root):
            # Exact owned AX ancestry, not names or arbitrary nearby controls.
            chain=[]
            for _ in range(37):
                need(node is not None and self.owner(node.get_process_id()),"foreign or missing AX ancestry")
                chain.append(node)
                if node==root:return list(reversed(chain))
                node=node.get_parent()
            raise RuntimeError("AX ancestry does not reach owned main")
        def describe_hit(self,node):
            if node is None:return None
            try:return {"role":str(node.get_role()),"name":self.name(node)[:120],
                        "owned":self.owner(node.get_process_id())}
            except Exception:return {"unavailable":True}
        def keep_hit_diagnostic(self,node,trace):
            # Bounded only for already matched synthetic rows/markers; no
            # arbitrary accessible text collection, no screenshot inference.
            try:key=(self.stage,str(node.get_role()),self.name(node)[:120])
            except Exception:key=(self.stage,"unavailable","")
            if key not in self.hit_diagnostics and len(self.hit_diagnostics)>=80:return
            self.hit_diagnostics[key]=trace
        def hit_rect(self,node):
            # V1 actual owned role43 GE_HISTORY_120 + exact SHA was visible
            # but main-frame hit test never qualified. A native GTK frame can
            # report its WebKit ancestor rather than the deepest accessible.
            # Qualify only that actual chain and descend by *semantic* hits;
            # an unrelated sibling, null/foreign hit or unqualified leaf
            # remains a failure. No visual-coordinate fallback.
            trace={"stage":self.stage,"target":self.describe_hit(node),"steps":[]}
            try:
                need(self.owner(node.get_process_id()) and self.showing(node),"unowned/offscreen AX target")
                need(m.command("xdotool","getactivewindow")==self.window,"main not foreground")
                comp=node.get_component_iface()
                need(comp is not None,"AX target lacks component geometry")
                rect=rectangle(comp.get_extents(self.A.CoordType.SCREEN));trace["targetRect"]=rect
                bounds=self.bounds();trace["x11Client"]=bounds
                need(contains(bounds,rect),"AX target is outside exact owned client")
                x,y,w,h=rect;pt=(x+w//2,y+h//2);trace["point"]=pt
                need(comp.contains(*pt,self.A.CoordType.SCREEN),"AX target does not contain its own center")
                root=self.main();need(root is not None,"owned main unavailable")
                chain=self.hit_chain(node,root)
                need(len(chain)<=37,"AX hit chain bound exceeded")
                for ancestor in chain:
                    c=ancestor.get_component_iface()
                    if c is None:
                        # WebKit anonymous grouping may have no Component.
                        # It cannot supply a hit; only the next identified
                        # owned native component may refine the hit.
                        trace["steps"].append({"component":self.describe_hit(ancestor),"noComponent":True})
                        continue
                    need(self.owner(ancestor.get_process_id()) and self.showing(ancestor),"ancestor not visible/owned")
                    need(c.contains(*pt,self.A.CoordType.SCREEN),"ancestor does not contain exact point")
                    hit=c.get_accessible_at_point(*pt,self.A.CoordType.SCREEN)
                    trace["steps"].append({"component":self.describe_hit(ancestor),"hit":self.describe_hit(hit)})
                    need(hit is not None and self.owner(hit.get_process_id()),"actual AX hit unavailable or foreign")
                    hit_path=self.hit_chain(hit,root)
                    if node in hit_path:
                        # Target itself or an actual descendant of target.
                        need(self.showing(node) and self.owner(node.get_process_id()),"target changed during hit")
                        trace["qualified"]=True;self.keep_hit_diagnostic(node,trace);return rect
                    # An ancestor may report itself or another owned ancestor
                    # in the exact target chain. Any unrelated sibling is
                    # evidence the coordinate would hit the wrong control.
                    need(hit in chain and chain.index(hit)>=chain.index(ancestor),
                         "AX hit is not target/descendant or exact refining ancestor")
                raise RuntimeError("native AX hit did not reach exact target")
            except Exception as error:
                trace["errorType"]=type(error).__name__;trace["error"]=str(error)[:200]
                self.keep_hit_diagnostic(node,trace)
                raise
        def on_screen(self,node):
            try:return self.hit_rect(node)
            except RuntimeError:return None
        def rows(self,kind):
            if kind=="history":
                roles=(self.A.Role.PUSH_BUTTON,);scope=None
                pattern=r"\bGE_HISTORY_(\d{3})\b"
            elif kind=="overview":
                roles=(self.A.Role.PUSH_BUTTON,)
                scope=m.unique([n for n in self.live_nodes((self.A.Role.LANDMARK,))
                                if self.name(n)=="Commit details"],"owned Commit details",missing=True)
                if scope is None:return {}
                pattern=r"\bfixture-(\d{3})\.txt\b"
            elif kind=="tree":
                roles=(self.A.Role.TREE_ITEM,)
                scope=m.unique([n for n in self.live_nodes((self.A.Role.TREE,))
                                if self.name(n)=="Changed files"],"owned Changed files tree",missing=True)
                if scope is None:return {}
                pattern=r"\bfixture-(\d{3})\.txt\b"
            elif kind=="diff":
                # DiffSurface text rows are not guaranteed a native scroll
                # region role. Only exact visible synthetic leaf marker text
                # and an actual hit can qualify. Unavailable AX remains blocked.
                roles=(self.A.Role.STATIC,self.A.Role.LABEL,self.A.Role.TEXT)
                scope=None;pattern=r"\bGE_DIFF_(\d{3})_(\d{3})\b"
            else:raise RuntimeError("unknown scroll surface")
            found={}
            for n in self.live_nodes(roles,scope):
                name=self.name(n)
                if kind=="diff" and not name:
                    # Read only bounded text leaf. Never read a document.
                    if n.get_child_count()!=0:continue
                    name=self.content(n)
                matches=list(re.finditer(pattern,name))
                if not matches:continue
                matches={tuple(int(x) for x in r.groups()) for r in matches}
                if len(matches)!=1:continue
                key=next(iter(matches))
                if kind=="history":
                    subject=f"GE_HISTORY_{key[0]:03}"
                    # Require the actual displayed exact short SHA, not just
                    # a fixture-fed row label or a coincidentally titled control.
                    if self.fixture["commits"].get(subject,"")[:7] not in name:continue
                rect=self.on_screen(n)
                if rect is None:continue
                need(key not in found,"ambiguous visible synthetic row")
                found[key]=(n,rect)
            return found
        def anchor(self,kind,key):
            return m.wait(lambda:self.rows(kind).get(key),"actual visible "+kind+" "+str(key))
        def stable(self,kind,key,before):
            now=self.anchor(kind,key)[1]
            need(same_rect(now,before),"independent scroll anchor moved: "+kind)
            return now
        def scroll(self,kind,key,down,limit=60,anchor=None):
            need(kind in ("history","overview","tree","diff"),"unapproved scroll surface")
            history=[]
            for _ in range(limit):
                rows=self.rows(kind)
                if key in rows:return rows[key][1]
                need(rows,"no qualified visible synthetic wheel target: "+kind)
                available=sorted(rows, key=lambda k:rows[k][1][1])
                target_key=available[len(available)//2]
                n,r=rows[target_key]
                self.focus(self.window)
                # Requalify fresh node after focus and use only its center.
                fresh=self.rows(kind).get(target_key)
                need(fresh is not None and same_rect(fresh[1],r),"scroll target moved before input")
                x,y,w,h=self.hit_rect(fresh[0])
                need(m.command("xdotool","getactivewindow")==self.window,"focus changed")
                m.command("xdotool","mousemove","--sync",str(x+w//2),str(y+h//2))
                # Verify the actual pointer and the topmost X11 window.
                pointer=dict(line.split("=",1) for line in m.command("xdotool","getmouselocation","--shell").splitlines() if "=" in line)
                if not (pointer.get("X")==str(x+w//2) and pointer.get("Y")==str(y+h//2) and
                        pointer.get("WINDOW")==self.window):
                    self.keep_hit_diagnostic(fresh[0],{"stage":self.stage,"target":self.describe_hit(fresh[0]),
                        "targetRect":r,"expectedWindow":self.window,"pointer":{k:pointer.get(k) for k in ("X","Y","WINDOW")},
                        "error":"pointer/topmost native window differs"})
                    raise RuntimeError("pointer/topmost native window differs")
                # Hit binding checked again after move. One bounded wheel burst.
                need(same_rect(self.hit_rect(fresh[0]),r),"target changed after pointer move")
                m.command("xdotool","click","--repeat","8","5" if down else "4")
                time.sleep(.15)
                if anchor: self.stable(*anchor)
                snap=tuple((k,v[1]) for k,v in sorted(self.rows(kind).items()))
                history.append(snap)
                if len(history)>=3 and history[-1]==history[-2]==history[-3]:
                    raise RuntimeError("actual viewport failed to scroll: "+kind)
            raise RuntimeError("bounded wheel did not reach real synthetic end: "+kind)
        def activate(self,get,label,allow_keyboard=False):
            self.focus(self.window)
            n=m.wait(get,"actual unique "+label)
            need(self.owner(n.get_process_id()) and self.showing(n) and self.enabled(n),"not visible/enabled owner control")
            actions=n.get_action_iface()
            need(actions is not None and 1<=actions.get_n_actions()<=3,"no qualified action")
            names=[actions.get_action_name(i) for i in range(actions.get_n_actions())]
            if sum(v in ("press","click","activate") for v in names)==1:
                fresh=get();need(fresh==n and m.command("xdotool","getactivewindow")==self.window,"control changed")
                self.action(n);return
            need(allow_keyboard and names==[""] and self.states(n).contains(self.A.StateType.FOCUSABLE),
                 "unnamed or ambiguous action; no generic fallback")
            comp=n.get_component_iface();need(comp is not None and comp.grab_focus(),"focus unavailable")
            fresh=m.wait(lambda:(lambda z:z if z is not None and self.states(z).contains(self.A.StateType.FOCUSED) else None)(get()),
                         "fresh focused exact "+label)
            need(fresh==n and self.owner(fresh.get_process_id()) and self.showing(fresh) and
                 self.enabled(fresh) and m.command("xdotool","getactivewindow")==self.window,
                 "focus identity changed")
            iface=fresh.get_action_iface()
            need(iface is not None and iface.get_n_actions()==1 and iface.get_action_name(0)=="","action changed")
            if fresh.get_role()!=self.A.Role.PAGE_TAB or not self.states(fresh).contains(self.A.StateType.SELECTED):
                m.command("xdotool","key","--clearmodifiers","Return")
        def control(self,name,role):
            return m.unique([n for n in self.live_nodes((role,)) if self.name(n)==name and self.enabled(n)],
                            name,missing=True)
        def actual_run(self):
            self.stage="repository-entry"
            self.current="repository-dashboard" # required by the previously proven repo navigation only
            self.focus(self.window);m.wait(self.main,"owned signed AX main")
            self.open_repo()
            self.stage="history-entry"
            self.activate(lambda:self.control("View history",self.A.Role.PAGE_TAB),
                          "pinned repository View history",True)
            self.anchor("history",(120,))
            # Click exact latest commit row; real UI query, no IPC fixture.
            self.activate(lambda:(self.rows("history").get((120,)) or (None,))[0],
                          "latest synthetic commit",True)
            self.saw("Commit details","Files changed (240)")
            first=self.anchor("overview",(1,))[1]
            self.stage="history-list-wheel"
            bottom=self.scroll("history",(1,),True,anchor=("overview",(1,),first))
            need((120,) not in self.rows("history"),"history top remained visible at bottom")
            self.stable("overview",(1,),first)
            self.metrics.append({"surface":"History list","lastCommit":1,"rect":bottom,
                                 "independentAnchor":"overview file 001","anchorBefore":first,
                                 "anchorAfter":self.stable("overview",(1,),first),
                                 "screenshot":self.shot("history-list-end")})
            self.scroll("history",(120,),False,anchor=("overview",(1,),first))
            self.record_case("local-history-list-independent")
            self.stage="commit-overview-wheel"
            h=self.anchor("history",(120,))[1]
            end=self.scroll("overview",(240,),True,anchor=("history",(120,),h))
            need((1,) not in self.rows("overview"),"overview start remained visible at end")
            self.metrics.append({"surface":"Commit overview","lastFile":240,"rect":end,
                                 "independentAnchor":"history latest","anchorBefore":h,
                                 "anchorAfter":self.stable("history",(120,),h),
                                 "screenshot":self.shot("commit-overview-end")})
            self.record_case("local-commit-overview-independent")
            self.stage="commit-file-list-entry"
            self.activate(lambda:self.control("Open commit changes",self.A.Role.PUSH_BUTTON),
                          "Open commit changes",True)
            # The commit view may initially show a collapsed rail at small
            # width; only exact source's Expand file list button can open it.
            expand=self.control("Expand file list",self.A.Role.PUSH_BUTTON)
            if expand is not None:self.activate(lambda:self.control("Expand file list",self.A.Role.PUSH_BUTTON),"Expand file list",True)
            self.anchor("tree",(1,))
            difffirst=self.anchor("diff",(1,1))[1]
            self.stage="commit-changes-file-list-wheel"
            end=self.scroll("tree",(240,),True,anchor=("diff",(1,1),difffirst))
            need((1,) not in self.rows("tree"),"commit rail start remained visible at end")
            self.metrics.append({"surface":"Commit Changes files","lastFile":240,"rect":end,
                                 "independentAnchor":"first diff marker","anchorBefore":difffirst,
                                 "anchorAfter":self.stable("diff",(1,1),difffirst),
                                 "screenshot":self.shot("commit-file-list-end")})
            self.record_case("local-commit-changes-file-list-independent")
            self.stage="commit-diff-wheel"
            self.activate(lambda:(self.rows("tree").get((240,)) or (None,))[0],
                          "last changed file",True)
            self.anchor("diff",(240,1))
            rail=self.anchor("tree",(240,))[1]
            diffend=self.scroll("diff",(240,160),True,anchor=("tree",(240,),rail))
            need((240,1) not in self.rows("diff"),"diff start remained visible at end")
            self.metrics.append({"surface":"Commit Changes diff","lastLine":160,"rect":diffend,
                                 "independentAnchor":"last file rail","anchorBefore":rail,
                                 "anchorAfter":self.stable("tree",(240,),rail),
                                 "screenshot":self.shot("commit-diff-end")})
            self.record_case("local-commit-diff-independent")
            self.stage="back-and-integrity"
            self.activate(lambda:self.control("Back to commit details",self.A.Role.PUSH_BUTTON),"Back to commit details",True)
            self.saw("Commit details","Files changed (240)")
            need(verify(self.root)==self.fixture,"real synthetic Git checkout changed")
            self.record_case("local-history-state-preserved")
            self.save_hit_diagnostics()
            self.receipt("complete-feasible-only")
        def blocked(self,err):
            try:self.shot("history-failure-main")
            except Exception:pass
            try:
                root=self.main(); rows=[]
                for n in self.descendants(root):
                    if len(rows)>=160:break
                    if self.showing(n):
                        rows.append({"role":str(n.get_role()),"name":self.name(n)[:120]})
                (self.output/"history-failure-ax.json").write_text(json.dumps(rows,indent=2)+"\n")
            except Exception:pass
            self.save_hit_diagnostics()
            self.receipt("blocked-or-failed",err)
        def save_hit_diagnostics(self):
            (self.output/"history-hit-diagnostics.json").write_text(json.dumps(
                list(self.hit_diagnostics.values()),indent=2)+"\n")
    return History

def main():
    p=argparse.ArgumentParser()
    for k in ("root","app-root","output","base-driver","published-receipt"):
        p.add_argument("--"+k,type=Path,required=True)
    for k in ("xid","receipt-sha","test-source-sha","public-source-sha","public-tag"):
        p.add_argument("--"+k,required=True)
    p.add_argument("--pid",type=int,required=True)
    a=p.parse_args()
    r=source_gate(a); f=verify(a.root); m=load_base(a.base_driver)
    import gi
    gi.require_version("Atspi","2.0")
    from gi.repository import Atspi
    need(Atspi.init()==0,"AT-SPI unavailable")
    d=runner(m)(a,Atspi,r,f)
    try:d.actual_run()
    except Exception as e:d.blocked(e);raise

if __name__=="__main__":main()
