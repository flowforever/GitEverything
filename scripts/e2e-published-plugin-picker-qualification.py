#!/usr/bin/env python3
"""Focused published .112 picker-only qualification. No plugin install/consent.

Reuses sealed V4 navigation and read-only diagnostic roster, and qualifies
only the actual observed GTK chooser. Selects only the exact local synthetic
dashboard folder, then verifies the known review dialog and stops.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import time

STABLE="aac2f540665f6c282ac2887d21b29e463c2ac0cd"
DRIVER_SHA="fa19ee190785be050976831016fad6e72a9d857a3aa7ed40e91c306ae0228563"
DIAGNOSTIC_SHA="46c8d20a78d3861fb38ea129776bff3cf2a0ece16e538e7606b52bb7fc3c6274"
BRANCH="refs/heads/test/e2e-published-plugin-picker-qualification-015112"
TITLE="Choose extension directory"
REVIEW="Review extension before installing"

def need(value,message):
    if not value:raise RuntimeError(message)

def load_module(file,sha,name):
    p=pathlib.Path(file)
    need(p.is_file() and not p.is_symlink(),"missing sealed dependency")
    need(hashlib.sha256(p.read_bytes()).hexdigest()==sha,"sealed dependency changed")
    spec=importlib.util.spec_from_file_location(name,p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m

def build_driver(m):
    # These exact picker-root helpers derive solely from the independently
    # captured real owner/role/geometry evidence and staged V5 correction.
    command,unique,children,wait=m.command,m.unique,m.children,m.wait
    NATIVE_PICKERS=m.NATIVE_PICKERS
    class PickerDriver(m.Driver):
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
        # This class has no full-smoke route.
        def run(self):raise RuntimeError("full smoke prohibited by picker qualification")
    return PickerDriver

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
         and os.environ.get("GITHUB_REF")==BRANCH
         and a.output.resolve()==pathlib.Path("/evidence"),"outside exact picker qualification")
    need(Atspi.init()==0,"AT-SPI unavailable")
    m=load_module("/driver.py",DRIVER_SHA,"sealed_v4")
    diag=load_module("/diagnostic.py",DIAGNOSTIC_SHA,"sealed_diagnostic")
    d=build_driver(m)(a,Atspi)
    path=(d.root/"dashboard").resolve(strict=True)
    need(path.parent==d.root and path.name=="dashboard" and path.is_dir()
         and hashlib.sha256((path/"manifest.json").read_bytes()).hexdigest()=="c00c823b73ae88ec577a95e54a2cf352861444b631f85000fca1fec87c3e0fd2",
         "not exact synthetic dashboard fixture")
    receipt={"schemaVersion":1,"layer":"packaged-published-plugin-picker-qualification",
             "scope":"exact signed .112, synthetic local dashboard only, stop at review before installing",
             "stableSourceSha":STABLE,"sourceSha":os.environ["GITHUB_SHA"],"runId":os.environ["GITHUB_RUN_ID"],
             "attempt":os.environ["GITHUB_RUN_ATTEMPT"],"caseAdmitted":False,"checks":[],
             "pickerSelectionPerformed":False,"openActionPerformed":False,"consentPerformed":False,
             "pluginInstalled":False,"reviewReached":False,"captures":[]}
    target=a.output/"picker-qualification.json"
    stage="prepare"
    xid=None
    def persist():
        receipt["stage"]=stage
        target.write_text(json.dumps(receipt,indent=2)+"\n")
    def capture(label,target_xid):
        # Snapshot only, no focus changes or actions. Even an AX qualification
        # failure retains the real owned XID screenshot and bounded roster
        # if still available; never read other applications.
        row={"label":label}
        try:
            d.owns_xid(target_xid,TITLE if target_xid==xid else None)
            row["focused"]=m.command("xdotool","getactivewindow")==target_xid
            row["screenshot"]=d.shot(label,target_xid)
        except Exception as exc:row["screenshotError"]=str(exc)[:250]
        try:row["roster"]=diag.owned_roster(d,Atspi,m)
        except Exception as exc:row["rosterError"]=str(exc)[:250]
        receipt["captures"].append(row)
        persist()
    try:
        persist()
        d.focus(d.window);m.wait(d.main,"packaged WebKit AX main")
        d.settings()
        n=d.btn(d.main(),"Developer mode",roles=(Atspi.Role.TOGGLE_BUTTON,),missing=False)
        folder=d.btn(d.main(),"Install from folder",enabled=False)
        need(not d.states(n).contains(Atspi.StateType.CHECKED) and not d.enabled(folder),
             "unexpected initial authority")
        d.saw("No extensions installed")
        d.enable_developer_mode()
        d.click("Install from folder")
        stage="owned-chooser"
        xid=m.wait(lambda:d.native_xid(TITLE),"exact owned native chooser")
        d.focus(xid)
        dialog=m.wait(lambda:d.picker_root(TITLE,xid),"qualified FILE_CHOOSER AX root")
        client=d.picker_geometry(xid);outer=d.picker_extents(dialog)
        receipt["ownedChooser"]={"title":TITLE,"xid":xid,"pid":d.pid,"client":client,"outer":outer}
        capture("owned-chooser-before-location",xid)
        stage="show-location"
        # Exactly one observed File Chooser Widget and its exact read-only
        # show_location action. No fallback to keyboard or coordinates.
        dialog=d.picker_root(TITLE,xid)
        widget=m.unique([n for n in d.descendants(dialog) if n.get_process_id()==d.pid
                         and n.get_role()==Atspi.Role.FILE_CHOOSER and d.name(n)=="File Chooser Widget"
                         and d.showing(n) and d.enabled(n)],"exact File Chooser Widget")
        iface=widget.get_action_iface()
        need(d.picker_root(TITLE,xid) is not None and widget.get_process_id()==d.pid
             and widget.get_role()==Atspi.Role.FILE_CHOOSER and d.name(widget)=="File Chooser Widget"
             and d.showing(widget) and d.enabled(widget)
             and iface is not None and iface.get_n_actions()==1 and iface.get_action_name(0)=="show_location",
             "unqualified location widget/action")
        need(iface.do_action(0),"show_location action failed")
        receipt["showLocationPerformed"]=True
        persist()
        def location():
            dialog=d.picker_root(TITLE,xid)
            if dialog is None:return None
            return m.unique([n for n in d.descendants(dialog) if n.get_process_id()==d.pid
                             and n.get_role() in (Atspi.Role.ENTRY,Atspi.Role.TEXT)
                             and d.showing(n) and d.enabled(n) and d.states(n).contains(Atspi.StateType.EDITABLE)
                             and d.states(n).contains(Atspi.StateType.FOCUSED)],"unique focused editable path",missing=True)
        stage="qualified-path-field"
        entry=m.wait(location,"fresh visible focused editable path field")
        receipt["entryQualified"]={"name":d.name(entry),"role":entry.get_role().value_nick,
                                   "pid":entry.get_process_id(),"screenExtents":d.picker_extents(entry)}
        capture("qualified-path-field-before-input",xid)
        # Refresh exact node after read-only capture; no stale node input.
        entry=m.wait(location,"fresh exact focused editable path field after capture")
        edit=entry.get_editable_text_iface()
        need(edit is not None and d.picker_root(TITLE,xid) is not None and entry.get_process_id()==d.pid
             and entry.get_role() in (Atspi.Role.ENTRY,Atspi.Role.TEXT) and d.showing(entry) and d.enabled(entry)
             and d.states(entry).contains(Atspi.StateType.EDITABLE) and d.states(entry).contains(Atspi.StateType.FOCUSED),
             "path entry not freshly qualified")
        stage="exact-synthetic-path"
        need(edit.set_text_contents(str(path)),"picker path not written")
        receipt["syntheticPathInputPerformed"]=True
        def exact_path():
            fresh=location()
            return fresh if fresh is not None and d.content(fresh)==str(path) else None
        m.wait(exact_path,"exact synthetic dashboard path readback")
        receipt["exactPathVerified"]=True
        capture("exact-synthetic-path-readback",xid)
        stage="qualified-open"
        def accept():
            dialog=d.picker_root(TITLE,xid)
            if dialog is None or exact_path() is None:return None
            return m.unique([n for n in d.descendants(dialog) if n.get_process_id()==d.pid
                             and n.get_role()==Atspi.Role.PUSH_BUTTON and d.name(n)=="Open"
                             and d.showing(n) and d.enabled(n)],"exact enabled Open",missing=True)
        button=m.wait(accept,"unique enabled exact Open after readback")
        action=button.get_action_iface()
        need(d.picker_root(TITLE,xid) is not None and exact_path() is not None
             and button.get_process_id()==d.pid and d.name(button)=="Open"
             and button.get_role()==Atspi.Role.PUSH_BUTTON and d.showing(button) and d.enabled(button)
             and action is not None and action.get_n_actions()==1 and action.get_action_name(0)=="click",
             "Open action/path/identity not freshly qualified")
        receipt["qualifiedOpen"]={"name":"Open","role":button.get_role().value_nick,"action":"click",
                                  "pid":button.get_process_id(),"screenExtents":d.picker_extents(button)}
        persist()
        d.action(button)
        receipt["openActionPerformed"]=True
        persist()
        m.wait(lambda:d.native_xid(TITLE) is None,"exact picker closes")
        receipt["pickerSelectionPerformed"]=True
        stage="verify-review-stop"
        d.focus(d.window)
        d.saw(REVIEW,"Repo Dashboard","No permissions requested.")
        modal=m.wait(lambda:d.web_modal(REVIEW),"exact named review dialog")
        install=d.btn(modal,"Install disabled",missing=False)
        need(d.showing(install) and d.owner(install.get_process_id()),"review Install disabled not qualified")
        receipt["reviewReached"]=True
        receipt["reviewInstallDisabledControlPresent"]=True
        capture("review-before-install-stop",d.window)
        receipt["outcome"]="focused-picker-qualified"
        persist()
        # Stop; no click, keypress, consent or install after the review.
    except Exception as exc:
        receipt["outcome"]="focused-picker-blocked"
        receipt["error"]=str(exc)[:500]
        persist()
        try:
            if xid is not None and d.native_xid(TITLE)==xid:
                capture("blocked-chooser-"+stage,xid)
            else:
                capture("blocked-main-"+stage,d.window)
        except Exception as diag_exc:
            receipt["captureError"]=str(diag_exc)[:250];persist()
        raise
if __name__=="__main__":main()
