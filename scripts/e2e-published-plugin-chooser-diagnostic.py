#!/usr/bin/env python3
"""Diagnostic-only real published .112 owned chooser accessibility roster.

Uses the unchanged exact V4 driver to open the known synthetic chooser.
No input into the chooser, path selection, accept action, cancellation action,
consent, package install, worker launch, OCR or private data. Exit via process
cleanup. A captured diagnostic is not a user-flow pass or permission.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import subprocess
import time

STABLE="aac2f540665f6c282ac2887d21b29e463c2ac0cd"
V4_DRIVER_SHA="fa19ee190785be050976831016fad6e72a9d857a3aa7ed40e91c306ae0228563"
TITLE="Choose extension directory"
MAX_NODES=1200
MAX_CHILDREN=128
MAX_DEPTH=26
MAX_ACTIONS=12

def need(value,message):
    if not value:raise RuntimeError(message)

def load_driver():
    file=pathlib.Path("/driver.py")
    need(file.is_file() and not file.is_symlink(),"missing sealed V4 driver")
    need(hashlib.sha256(file.read_bytes()).hexdigest()==V4_DRIVER_SHA,"V4 driver changed")
    spec=importlib.util.spec_from_file_location("sealed_v4",file)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m

def owned_roster(d,A,m):
    """Read owned AT-SPI applications only. Never act through any roster node."""
    rows=[];issues=[];app_roots=[];visited=0;foreign_skipped=0
    def issue(parent,message):
        if len(issues)<32:issues.append({"parent":parent,"error":str(message)[:240]})
    def extent(n):
        c=n.get_component_iface()
        if c is None:return None
        r=c.get_extents(A.CoordType.SCREEN)
        return {k:getattr(r,k) for k in ("x","y","width","height")}
    def metadata(n,parent,depth):
        nonlocal visited,foreign_skipped
        visited+=1
        if visited>MAX_NODES or depth>MAX_DEPTH:
            issue(parent,"roster bound exceeded");return
        try:
            pid=n.get_process_id()
            if not d.owner(pid):
                foreign_skipped+=1;return
            state=n.get_state_set()
            if state.contains(A.StateType.DEFUNCT):
                issue(parent,"defunct owned node");return
            role=n.get_role()
            row={"index":len(rows),"parent":parent,"depth":depth,"pid":pid,
                 "role":str(role),"roleName":role.value_nick,"name":m.normalize(n.get_name())[:160],
                 "states":{key:state.contains(getattr(A.StateType,key)) for key in (
                     "ACTIVE","VISIBLE","SHOWING","FOCUSED","ENABLED","MODAL","EDITABLE")}}
            rows.append(row)
            try:row["screenExtents"]=extent(n)
            except Exception as exc:issue(row["index"],"extent: "+str(exc))
            try:
                a=n.get_action_iface()
                if a is not None:
                    count=a.get_n_actions()
                    if type(count) is not int or not 0<=count<=MAX_ACTIONS:
                        issue(row["index"],f"action count {count!r} out of bounds")
                    else:row["actionNames"]=[a.get_action_name(i) for i in range(count)]
            except Exception as exc:issue(row["index"],"action metadata: "+str(exc))
            try:count=n.get_child_count()
            except Exception as exc:issue(row["index"],"child count: "+str(exc));return
            row["childCount"]=count
            if type(count) is not int or not 0<=count<=MAX_CHILDREN:
                issue(row["index"],f"child count {count!r} out of bounds");return
            for i in range(count):
                if visited>=MAX_NODES:
                    issue(row["index"],"node bound exceeded");break
                try:child=n.get_child_at_index(i)
                except Exception as exc:issue(row["index"],"child query: "+str(exc));continue
                if child is not None:metadata(child,row["index"],depth+1)
        except Exception as exc:issue(parent,"node metadata: "+str(exc))
    desktop=A.get_desktop(0)
    for app in m.children(desktop,64):
        pid=app.get_process_id()
        if not d.owner(pid):
            foreign_skipped+=1
            continue
        app_roots.append(pid)
        metadata(app,None,0)
    return {"ownedAppRootPids":app_roots,"rows":rows,"issues":issues,
            "foreignSkipped":foreign_skipped,"allOwnedTraversalComplete":not issues,
            "exactTitleMatches":[row["index"] for row in rows if row["name"]==TITLE]}

def main():
    import gi
    gi.require_version("Atspi","2.0")
    from gi.repository import Atspi
    p=argparse.ArgumentParser()
    p.add_argument("--pid",type=int,required=True)
    p.add_argument("--xid",required=True)
    p.add_argument("--root",type=pathlib.Path,required=True)
    p.add_argument("--app-root",type=pathlib.Path,required=True)
    p.add_argument("--output",type=pathlib.Path,required=True)
    a=p.parse_args()
    need(os.environ.get("GE_PLUGIN_SMOKE_CONTAINER")=="offline-fixture"
         and os.environ.get("GITHUB_JOB")=="smoke"
         and os.environ.get("GITHUB_REF")=="refs/heads/test/e2e-published-plugin-chooser-diagnostic-015112"
         and a.output.resolve()==pathlib.Path("/evidence"),"outside exact diagnostic")
    need(Atspi.init()==0,"AT-SPI unavailable")
    m=load_driver()
    d=m.Driver(a,Atspi)
    receipt={"schemaVersion":1,"layer":"packaged-published-plugin-chooser-diagnostic",
             "scope":"exact signed .112, offline synthetic data, owned chooser read-only diagnostics only",
             "stableSourceSha":STABLE,"sourceSha":os.environ["GITHUB_SHA"],"runId":os.environ["GITHUB_RUN_ID"],
             "attempt":os.environ["GITHUB_RUN_ATTEMPT"],"caseAdmitted":False,"checks":[],
             "pickerSelectionPerformed":False,"consentPerformed":False,"pluginInstalled":False}
    target=a.output/"chooser-diagnostic.json"
    try:
        # Same previously verified user-visible navigation and switch state.
        d.focus(d.window);m.wait(d.main,"packaged WebKit AX main")
        d.settings()
        n=d.btn(d.main(),"Developer mode",roles=(Atspi.Role.TOGGLE_BUTTON,),missing=False)
        folder=d.btn(d.main(),"Install from folder",enabled=False)
        need(not d.states(n).contains(Atspi.StateType.CHECKED) and not d.enabled(folder),
             "unexpected initial authority")
        d.enable_developer_mode()
        d.click("Install from folder")
        xid=m.wait(lambda:d.native_xid(TITLE),"exact owned native chooser")
        d.focus(xid)
        # Native XID title/PID/executable and focus are verified by the exact
        # existing driver; no chooser keypress or child action is performed.
        d.owns_xid(xid,TITLE)
        geometry=m.command("xdotool","getwindowgeometry","--shell",xid)
        parsed=dict(line.split("=",1) for line in geometry.splitlines() if "=" in line)
        need(all(k in parsed and re.fullmatch(r"-?[0-9]+",parsed[k]) for k in ("X","Y","WIDTH","HEIGHT","SCREEN")),
             "invalid chooser X11 geometry")
        receipt["ownedX11Chooser"]={"title":TITLE,"xid":xid,"pid":int(m.command("xdotool","getwindowpid",xid)),
                                   "executableUnderExtractedApp":True,"focus":True,
                                   "geometry":{k:int(parsed[k]) for k in ("X","Y","WIDTH","HEIGHT","SCREEN")}}
        receipt["chooserScreenshot"]=d.shot("owned-native-chooser",xid)
        snapshots=[]
        for _ in range(2):
            need(d.native_xid(TITLE)==xid and m.command("xdotool","getactivewindow")==xid,
                 "chooser changed during diagnostics")
            snapshots.append(owned_roster(d,Atspi,m))
            time.sleep(.4)
        need(d.native_xid(TITLE)==xid and m.command("xdotool","getactivewindow")==xid,
             "chooser changed after diagnostics")
        receipt["snapshots"]=snapshots
        receipt["outcome"]="diagnostic-captured"
        # No assertion that a matching AX name by itself proves safe selection;
        # review role, ownership, ancestry, screen geometry and visible children.
        target.write_text(json.dumps(receipt,indent=2)+"\n")
    except Exception as exc:
        receipt.update(outcome="diagnostic-blocked",error=str(exc)[:500])
        target.write_text(json.dumps(receipt,indent=2)+"\n")
        raise
if __name__=="__main__":main()
