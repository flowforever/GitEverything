#!/usr/bin/env python3
"""Exact owned GTK save dialog only; private hosted namespace; no blind keys."""
import os
import pathlib
import re
import stat
import subprocess
import sys
import time

def unique(items, label):
    if len(items) != 1:
        raise RuntimeError("Expected unique " + label)
    return items[0]

def validate_target(root, runner, home, data):
    root = pathlib.Path(root)
    if root.resolve(strict=True) != root or root.parent != pathlib.Path(runner).resolve(strict=True):
        raise RuntimeError("Unexpected fixture root")
    if not re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+", root.name):
        raise RuntimeError("Unexpected fixture name")
    for p in (root, root / "home", root / "data", root / "diagnostic-export"):
        s = p.lstat()
        if p.resolve(strict=True) != p or not stat.S_ISDIR(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077:
            raise RuntimeError("Not a private fixture directory")
    if pathlib.Path(home) != root / "home" or pathlib.Path(data) != root / "data":
        raise RuntimeError("Wrong fixture profile")
    target = root / "diagnostic-export" / "fixture-report.txt"
    if os.path.lexists(target):
        raise RuntimeError("Existing target must never be overwritten")
    return target

def main(mode):
    if mode not in ("cancel", "save"):
        raise RuntimeError("Unapproved action")
    for k,v in {"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux",
                "GE_NATIVE_NETWORK_ISOLATED":"1","GE_NATIVE_SCENARIO":"diagnostics-export"}.items():
        if os.environ.get(k) != v:
            raise RuntimeError("Not the isolated diagnostics export lane")
    if not os.environ.get("DISPLAY"):
        raise RuntimeError("No private display")
    target = validate_target(os.environ["GE_NATIVE_DIR"],os.environ["RUNNER_TEMP"],os.environ["HOME"],os.environ["XDG_DATA_HOME"])
    import pyatspi
    def xdo(*args):
        return subprocess.check_output(["xdotool",*args],text=True,timeout=5).strip()
    def active_owner():
        win=xdo("getactivewindow")
        pid=int(xdo("getwindowpid",win))
        binary=pathlib.Path("/proc")/str(pid)/"exe"
        if binary.resolve(strict=True)!=pathlib.Path(os.environ["GE_NATIVE_BIN"]).resolve(strict=True):
            raise RuntimeError("Active window not exact native binary")
        if xdo("getwindowname",win) not in ("Save As","Save File","Save"):
            raise RuntimeError("Active native window not known save dialog")
        return win,pid
    def walk(node,depth=0):
        if depth>16:return
        yield node
        for i in range(min(node.childCount,200)):
            yield from walk(node.getChildAtIndex(i),depth+1)
    def visible(node):
        s=node.getState()
        return s.contains(pyatspi.STATE_SHOWING) and s.contains(pyatspi.STATE_ENABLED)
    def inspect():
        win,pid=active_owner()
        desktop=pyatspi.Registry.getDesktop(0)
        apps=[a for a in (desktop.getChildAtIndex(i) for i in range(desktop.childCount)) if a.get_process_id()==pid]
        app=unique(apps,"owned accessible app")
        dialogs=[n for n in walk(app) if n.getRole() in (pyatspi.ROLE_DIALOG,pyatspi.ROLE_FILE_CHOOSER,pyatspi.ROLE_FRAME,pyatspi.ROLE_WINDOW) and visible(n) and n.name in ("Save As","Save File","Save")]
        dialog=unique(dialogs,"owned accessible save dialog")
        if not dialog.getState().contains(pyatspi.STATE_ACTIVE):
            raise RuntimeError("Save dialog not active")
        return win,pid,dialog
    deadline=time.monotonic()+20
    while True:
        try:
            win,pid,dialog=inspect();break
        except Exception:
            if time.monotonic()>deadline:raise RuntimeError("Exact owned accessible Save dialog unavailable")
            time.sleep(.2)
    def button(name):
        return unique([n for n in walk(dialog) if n.getRole()==pyatspi.ROLE_PUSH_BUTTON and visible(n) and n.name==name],name)
    button("Cancel")
    button("Save")
    def text(n):return n.queryText().getText(0,-1)
    entries=[n for n in walk(dialog) if n.getRole() in (pyatspi.ROLE_ENTRY,pyatspi.ROLE_TEXT) and visible(n) and n.getState().contains(pyatspi.STATE_EDITABLE)]
    field=unique([n for n in entries if text(n)=="GitEverything-diagnostics.txt"],"default filename")
    if mode=="save":
        if not field.queryEditableText().setTextContents(str(target)) or text(field)!=str(target):
            raise RuntimeError("Exact filename path not reflected by native dialog")
    if active_owner()!=(win,pid) or dialog.getState().contains(pyatspi.STATE_ACTIVE) is False:
        raise RuntimeError("Dialog ownership/focus changed")
    if mode=="save" and text(field)!=str(target):raise RuntimeError("Filename changed")
    action=button("Save" if mode=="save" else "Cancel").queryAction()
    index=unique([i for i in range(action.nActions) if action.getName(i) in ("click","press","activate")],"native button action")
    if not action.doAction(index):raise RuntimeError("Native dialog action refused")
    while time.monotonic()<deadline:
        try:
            if xdo("getactivewindow")!=win:break
        except subprocess.CalledProcessError:pass
        time.sleep(.1)
    else:raise RuntimeError("Owned save dialog remained active")
    print("ACTUAL_OWNED_SAVE_DIALOG_"+mode.upper())

if __name__=="__main__":
    if len(sys.argv)!=2:raise SystemExit("Expected one fixed mode")
    main(sys.argv[1])
