#!/usr/bin/env python3
"""Exact private GTK folder chooser for the native Auto Scan supplemental case.
No external window focus forcing; real AT-SPI selection and native keys only.
"""
import os
import pathlib
import subprocess
import time
import pyatspi

ROOT=pathlib.Path(os.environ["GE_NATIVE_DIR"]).resolve(strict=True)
assert os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_OS")=="Linux"
SCENARIO=os.environ.get("GE_NATIVE_SCENARIO")
assert os.environ.get("GE_NATIVE_NETWORK_ISOLATED")=="1" and SCENARIO in ("repo-auto-scan","repo-identity")
assert os.environ.get("HOME")==str(ROOT/"home") and os.environ.get("DISPLAY")
BIN=pathlib.Path(os.environ["GE_NATIVE_BIN"]).resolve(strict=True)
assert ROOT in BIN.parents
TARGET=ROOT/"home"/("FixtureScanParent" if SCENARIO=="repo-auto-scan" else "FixtureIdentityParent")
assert TARGET.resolve(strict=True)==TARGET and TARGET.is_dir()
TITLE="Choose a folder to scan for Git repositories"
MODE=os.environ.get("GE_NATIVE_SCAN_PICKER_MODE")
assert MODE in ("cancel","select","rescan")
OUT=pathlib.Path(os.environ["GE_E2E_OUTPUT_DIR"])

def cmd(*args):return subprocess.check_output(args,text=True,timeout=10).strip()
def walk(n,d=0):
    if d>14:return
    yield n
    try:
        for i in range(min(n.childCount,200)):
            child=n.getChildAtIndex(i)
            if child:yield from walk(child,d+1)
    except Exception:pass
def active(n):
    try:
        s=n.getState()
        return s.contains(pyatspi.STATE_SHOWING) and s.contains(pyatspi.STATE_ENABLED)
    except Exception:return False
def wait(fn,what,timeout=15):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        r=fn()
        if r:return r
        time.sleep(.15)
    raise RuntimeError("Timed out native scan chooser: "+what)
def dialog():
    found=[n for n in walk(pyatspi.Registry.getDesktop(0)) if active(n) and n.name==TITLE and n.getRole() in (pyatspi.ROLE_DIALOG,pyatspi.ROLE_FRAME,pyatspi.ROLE_WINDOW)]
    return found[0] if len(found)==1 else None
def verify():
    wins=cmd("xdotool","search","--onlyvisible","--name","^"+TITLE+"$").split()
    assert len(wins)==1 and cmd("xdotool","getactivewindow")==wins[0],"Exact active scan chooser required"
    pid=int(cmd("xdotool","getwindowpid",wins[0]))
    assert pathlib.Path(f"/proc/{pid}/exe").resolve(strict=True)==BIN,"Wrong chooser executable"
    data=dict(x.split(b"=",1) for x in pathlib.Path(f"/proc/{pid}/environ").read_bytes().split(b"\0") if b"=" in x)
    assert data.get(b"HOME")==str(ROOT/"home").encode() and data.get(b"XDG_DATA_HOME")==str(ROOT/"data").encode()
    d=dialog()
    assert d is not None and int(d.getApplication().get_process_id())==pid,"Wrong AT-SPI owner"
    return d,wins[0]
def key(*names):
    verify();subprocess.run(["xdotool","key","--clearmodifiers",*names],check=True,timeout=10)
def screenshot(label):
    d,w=verify()
    p=OUT/f"native-auto-scan-{MODE}-{label}.png"
    assert not p.exists()
    subprocess.run(["import","-window",w,str(p)],check=True,timeout=10)
def focused_entry():
    d,_=verify()
    matches=[n for n in walk(d) if active(n) and n.getRole() in (pyatspi.ROLE_ENTRY,pyatspi.ROLE_TEXT) and n.getState().contains(pyatspi.STATE_FOCUSED) and n.getState().contains(pyatspi.STATE_EDITABLE)]
    return matches[0] if len(matches)==1 else None
def button(labels):
    d,_=verify()
    matches=[n for n in walk(d) if active(n) and n.getRole()==pyatspi.ROLE_PUSH_BUTTON and n.name in labels]
    assert len(matches)==1,"Exact unique native chooser action required"
    return matches[0]
wait(dialog,"visible named chooser")
verify();screenshot("open")
if MODE=="cancel":
    button(("Cancel",)).queryAction().doAction(0)
else:
    key("ctrl+l")
    entry=wait(focused_entry,"focused actual GTK location")
    entry.queryEditableText().setTextContents(str(TARGET))
    assert entry.queryText().getText(0,-1)==str(TARGET)
    screenshot("typed")
    key("Return")
    time.sleep(.6)
    if dialog():
        d,_=verify()
        names={n.name for n in walk(d) if active(n) and n.getRole() in (pyatspi.ROLE_PUSH_BUTTON,pyatspi.ROLE_TOGGLE_BUTTON)}
        e=focused_entry()
        assert (e and e.queryText().getText(0,-1)==str(TARGET)) or {"home",TARGET.name}<=names or {"Home",TARGET.name}<=names,"Exact entered folder cannot be verified"
        screenshot("confirm")
        button(("Open","Select","Choose")).queryAction().doAction(0)
wait(lambda:dialog() is None,"actual native chooser closed")
print("Exact isolated native scan chooser "+MODE)
