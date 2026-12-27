#!/usr/bin/env python3
"""Exact private GTK folder chooser for the native Auto Scan supplemental case.
No external window focus forcing; real AT-SPI selection and native keys only.
"""
import csv
import io
import os
import re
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
# Both independent jobs use the same proven, unambiguous OCR folder label;
# their private roots and repository identities remain entirely separate.
TARGET=ROOT/"home"/"FixtureScanParent"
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
def native_window():
    r=subprocess.run(["xdotool","search","--onlyvisible","--name","^"+TITLE+"$"],capture_output=True,text=True,timeout=5)
    assert r.returncode in (0,1),"Native chooser discovery failed"
    if r.returncode==1:
        assert not r.stdout.strip() and not r.stderr.strip(),"Native chooser discovery error"
        return None
    wins=r.stdout.split()
    assert len(wins)<=1,"Ambiguous visible scan choosers"
    return wins[0] if wins else None
def owned_window():
    wins=cmd("xdotool","search","--onlyvisible","--name","^"+TITLE+"$").split()
    assert len(wins)==1 and cmd("xdotool","getactivewindow")==wins[0],"Exact active scan chooser required"
    pid=int(cmd("xdotool","getwindowpid",wins[0]))
    assert pathlib.Path(f"/proc/{pid}/exe").resolve(strict=True)==BIN,"Wrong chooser executable"
    data=dict(x.split(b"=",1) for x in pathlib.Path(f"/proc/{pid}/environ").read_bytes().split(b"\0") if b"=" in x)
    assert data.get(b"HOME")==str(ROOT/"home").encode() and data.get(b"XDG_DATA_HOME")==str(ROOT/"data").encode()
    return pid,wins[0]
def verify():
    pid,w=owned_window()
    d=dialog()
    assert d is not None and int(d.getApplication().get_process_id())==pid,"Wrong AT-SPI owner"
    return d,w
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
def bounds(w):
    info=cmd("xwininfo","-id",w)
    vals=[re.search(r"^\s*"+re.escape(k)+r":\s*(-?\d+)",info,re.M) for k in
          ("Absolute upper-left X","Absolute upper-left Y","Width","Height")]
    assert all(vals),"Missing exact chooser geometry"
    return tuple(int(m.group(1)) for m in vals)
def visible_target(w,label,region):
    assert owned_window()[1]==w
    outfile=OUT/f"native-auto-scan-{MODE}-visible-{label}.png"
    # Capture the owned active client itself, not arbitrary desktop pixels.
    subprocess.run(["import","-window",w,str(outfile)],check=True,timeout=10)
    x,y,width,height=bounds(w)
    assert width>0 and height>0
    def exact_matches(image):
        result=subprocess.run(["tesseract",str(image),"stdout","--psm","11","tsv"],
                              capture_output=True,text=True,check=True,timeout=12)
        matches=[]
        for row in csv.DictReader(io.StringIO(result.stdout),delimiter="\t"):
            if row.get("text","").casefold()!=label.casefold():continue
            cx=int(row["left"])+int(row["width"])//2
            cy=int(row["top"])+int(row["height"])//2
            if region[0]<=cx/width<=region[2] and region[1]<=cy/height<=region[3]:
                matches.append((cx,cy,float(row["conf"])))
        return matches
    matches=exact_matches(outfile)
    if len(matches)!=1:return None
    cx,cy,conf=matches[0]
    if conf<50:
        # Actual run #70 showed the exact FixtureIdentityParent text at
        # confidence 48.9. Replay at grayscale 85% threshold read the SAME
        # text, SAME bounds with 78.6 confidence. Never accept the low score
        # alone, a different name, or a shifted/ambiguous candidate.
        contrast=outfile.with_name(outfile.stem+"-contrast.png")
        subprocess.run(["convert",str(outfile),"-colorspace","Gray","-threshold","85%",str(contrast)],
                       check=True,timeout=10)
        checked=exact_matches(contrast)
        if len(checked)!=1:return None
        px,py,score=checked[0]
        if score<50 or abs(px-cx)>2 or abs(py-cy)>2:return None
        print("Exact chooser contrast confirmation",label,conf,score,(cx,cy),flush=True)
    return ((x+cx,y+cy),(x,y,width,height))
def stable_target(w,label,region):
    last=None
    since=0
    def match():
        nonlocal last,since
        value=visible_target(w,label,region)
        now=time.monotonic()
        if value is None or value!=last:
            last,since=value,now
            return None
        return value if now-since>=.45 else None
    return wait(match,"stable exact visible chooser "+label,timeout=15)
def click_visible(w,label,region,clicks=1):
    target,geom=stable_target(w,label,region)
    assert owned_window()[1]==w and bounds(w)==geom,"Chooser ownership or geometry changed"
    print("Stable exact scan chooser target",label,target,flush=True)
    subprocess.run(["xdotool","mousemove","--sync",str(target[0]),str(target[1]),
                    "click","--repeat",str(clicks),"--delay","100","1"],check=True,timeout=10)
def visible_picker():
    _,w=owned_window()
    if MODE=="cancel":
        click_visible(w,"Cancel",(.50,.8,1,1))
    else:
        # Same real GTK Home -> unique fixture folder -> breadcrumb -> Open
        # sequence as the existing verified initial checkout picker. HOME is
        # proven above to be the private fixture path of this exact owner.
        # Exact raw chooser screenshots show both sidebar "Home" and a
        # lowercase recent-file "home" row. The latter is at x=.19; only
        # target the actual sidebar (right edge x=.142 on this GTK layout).
        click_visible(w,"Home",(0,0,.14,.30))
        click_visible(w,TARGET.name,(.14,.045,.99,.85),clicks=2)
        stable_target(w,TARGET.name,(.14,0,.99,.06))
        # Confirm folder from the actual visible breadcrumb again immediately
        # before the real accept gesture, never use a guessed location.
        accept,geom=stable_target(w,"Open",(.60,.8,1,1))
        breadcrumb=visible_target(w,TARGET.name,(.14,0,.99,.06))
        assert breadcrumb is not None and breadcrumb[1]==geom
        assert owned_window()[1]==w and bounds(w)==geom
        subprocess.run(["xdotool","mousemove","--sync",str(accept[0]),str(accept[1]),"click","1"],check=True,timeout=10)
    wait(lambda:native_window() is None,"actual owned scan chooser closed")
    print("Exact isolated native visible scan chooser "+MODE,flush=True)

wait(native_window,"unique visible native X11 scan chooser")
owned_window()
try:
    wait(dialog,"visible named chooser",timeout=5)
except RuntimeError:
    print("GTK accessibility chooser unavailable; using exact owned visible native selection",flush=True)
    visible_picker()
    raise SystemExit(0)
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
wait(lambda:native_window() is None,"actual native chooser closed")
print("Exact isolated native scan chooser "+MODE)
