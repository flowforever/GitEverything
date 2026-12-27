#!/usr/bin/env python3
"""Inactive independent signed-package AX Diff candidate; partial external
observations, never Case admission. Shared launcher mounts /case.py,
/diff-fixture.py, /diff-ax.py and /ui-driver.py. No product rebuild.
"""
from __future__ import annotations
from importlib.machinery import SourceFileLoader
from importlib.util import spec_from_loader,module_from_spec
import json
import os
from pathlib import Path
import sys
def load(name,path):
    spec=spec_from_loader(name,SourceFileLoader(name,path))
    module=module_from_spec(spec);sys.modules[name]=module;spec.loader.exec_module(module);return module
def selected_state(ob):
    states=ob["node"]["states"]
    return states.get("CHECKED") is True or states.get("PRESSED") is True or states.get("SELECTED") is True
BUTTON={"push button","toggle button","button"}
RADIO={"radio button"}
SWITCH={"toggle button","check box","switch"}
def toggle_pair(ax,yes,no,roles=BUTTON,region=None):
    a=ax.expect(yes,roles,region=region);b=ax.expect(no,roles,region=region)
    if not selected_state(a) or selected_state(b):raise RuntimeError("exact selected preference state not exposed")
    return [a,b]
def layout(f,driver,ax,repo,m):
    tree,toolbar,entry=f.enter_repo(driver,repo)
    a=f.click(driver,"Alpha.txt",region=tree);old=f.observe(driver,"BEFORE ALPHA ORANGE");new=f.observe(driver,"AFTER ALPHA GREEN")
    # Only exact production accessible control names. No blind coordinates.
    clicked=ax.click("Full file",BUTTON,region=toolbar)
    active=toggle_pair(ax,"Full file","Diff",region=toolbar)
    b=f.click(driver,"Beta.txt",region=tree);beta=f.observe(driver,"AFTER BETA GREEN")
    persisted=toggle_pair(ax,"Full file","Diff",region=toolbar)
    f.partial(driver,repo,m,"GE-DIF-002","packed-ax-partial-full-view-selection-shared-across-files",dict(assertions=[a,old,new,clicked,active,b,beta,persisted]))
    clicked=ax.click("Diff",BUTTON,region=toolbar);state=toggle_pair(ax,"Diff","Full file",region=toolbar)
    f.partial(driver,repo,m,"GE-DIF-002","packed-ax-partial-return-diff-selected-state",dict(assertions=[clicked,state]))
    option=ax.click("Diff options",BUTTON,region=toolbar)
    split=ax.click("Split",RADIO)
    pair=toggle_pair(ax,"Split","Unified",RADIO)
    driver.keys("Escape")
    old=f.observe(driver,"BEFORE BETA ORANGE");new=f.observe(driver,"AFTER BETA GREEN")
    f.partial(driver,repo,m,"GE-DIF-002","packed-ax-partial-split-radio-and-exact-content",dict(assertions=[option,split,pair,old,new]))
    option=ax.click("Diff options",BUTTON,region=toolbar);unified=ax.click("Unified",RADIO);pair=toggle_pair(ax,"Unified","Split",RADIO)
    driver.keys("Escape")
    old=f.observe(driver,"BEFORE BETA ORANGE");new=f.observe(driver,"AFTER BETA GREEN")
    f.partial(driver,repo,m,"GE-DIF-002","packed-ax-partial-unified-radio-and-exact-content",dict(assertions=[option,unified,pair,old,new]))
def source_copy(f,driver,ax,clip,repo,m):
    tree,toolbar,entry=f.enter_repo(driver,repo)
    switch=ax.click("All files",SWITCH)
    state=ax.expect("All files",SWITCH)
    if not selected_state(state):raise RuntimeError("All Files switch state not exposed")
    # All Files inventory exposes exact basename as actual row text; unique
    # scoped OCR click avoids ambiguous repo title/preview header.
    row=f.click(driver,"Unchanged.txt",region=tree)
    view=f.observe(driver,"UNCHANGED EXACT TOKEN")
    f.partial(driver,repo,m,"GE-DIF-005","packed-ax-partial-unchanged-content-and-checked-all-files",dict(assertions=[switch,state,row,view],expectedGitBlobSha=f.digest(f.git(repo,"show",m["head"]+":Unchanged.txt"))))
    sentinel=clip.seed()
    copied=ax.click("Copy file path",BUTTON)
    result=clip.assert_copied(b"Unchanged.txt")
    f.partial(driver,repo,m,"GE-DIF-014","packed-ax-partial-real-copy-file-path-exact-clipboard",dict(assertions=[copied,result],priorSentinel=sentinel,path="Unchanged.txt"))
    # Real external native selection and exact read-only clipboard text. If
    # OS accessibility does not expose selection, explicit failure/no proof.
    f.observe(driver,"UNCHANGED EXACT TOKEN")
    sentinel=clip.seed()
    select=ax.select_text_by_drag("UNCHANGED EXACT TOKEN")
    driver.keys("ctrl+c");result=clip.assert_copied(b"UNCHANGED EXACT TOKEN")
    f.partial(driver,repo,m,"GE-DIF-008","packed-ax-partial-readonly-source-native-select-copy-bytes",dict(assertions=[select,result],priorSentinel=sentinel))
def split_copy(f,driver,ax,clip,repo,m):
    tree,toolbar,entry=f.enter_repo(driver,repo)
    file=f.click(driver,"Alpha.txt",region=tree)
    button=ax.click("Diff options",BUTTON,region=toolbar);radio=ax.click("Split",RADIO);state=toggle_pair(ax,"Split","Unified",RADIO)
    driver.keys("Escape")
    for side,needle in (("before","BEFORE ALPHA ORANGE"),("after","AFTER ALPHA GREEN")):
        visible=f.observe(driver,needle);sentinel=clip.seed()
        selection=ax.select_text_by_drag(needle)
        driver.keys("ctrl+c");result=clip.assert_copied(needle.encode("utf8"))
        f.partial(driver,repo,m,"GE-DIF-008","packed-ax-partial-split-"+side+"-native-selection-copy-bytes",dict(assertions=[file,button,radio,state,visible,selection,result],priorSentinel=sentinel))
def rail(f,driver,ax,repo,m):
    tree,toolbar,entry=f.enter_repo(driver,repo)
    row=f.click(driver,"Alpha.txt",region=tree);old=f.observe(driver,"BEFORE ALPHA ORANGE");new=f.observe(driver,"AFTER ALPHA GREEN")
    # Filter is an actual editable input, not a model-level change.
    w,h=driver.geometry()
    filt=f.click(driver,"Filter",region=(0,0,min(w,tree[2]),min(h,max(150,h//3))))
    driver.type_text("Alpha")
    observed=f.observe(driver,"Alpha",region=(0,0,min(w,tree[2]),min(h,max(150,h//3))))
    opened=ax.expect("Collapse file list",BUTTON)
    collapsed=ax.click("Collapse file list",BUTTON)
    trigger=ax.expect("Expand file list",BUTTON)
    hover=ax.hover("Expand file list",BUTTON)
    pin=ax.expect("Pin file list",BUTTON)
    retained=f.observe(driver,"Alpha")
    pin_click=ax.click("Pin file list",BUTTON)
    expanded=ax.expect("Collapse file list",BUTTON)
    still=f.observe(driver,"Alpha",region=(0,0,min(w,tree[2]),min(h,max(150,h//3))))
    old=f.observe(driver,"BEFORE ALPHA ORANGE");new=f.observe(driver,"AFTER ALPHA GREEN")
    f.partial(driver,repo,m,"GE-DIF-004","packed-ax-partial-filter-selection-hover-popover-pin-retained",dict(assertions=[row,filt,observed,opened,collapsed,trigger,hover,pin,retained,pin_click,expanded,still,old,new]))
    # Native resize keyboard interaction instead of arbitrary click or direct
    # state mutation. Measure actual file-list visual geometry before/after.
    before=ax.expect("Changed files",{"list box","listbox","list"})
    sep=ax.click("Resize file list",{"separator"},positive=("FOCUSABLE",))
    ax.expect("Resize file list",{"separator"},positive=("FOCUSED",))
    driver.keys("Right")
    after=ax.expect("Changed files",{"list box","listbox","list"})
    delta=after["node"]["rect"][2]-before["node"]["rect"][2]
    if not 12<=delta<=20:raise RuntimeError("actual resize width did not change by expected 16px step")
    f.partial(driver,repo,m,"GE-DIF-004","packed-ax-partial-native-resize-file-list-width",dict(assertions=[before,sep,after],widthDelta=delta))
def history(f,driver,ax,clip,repo,m):
    original_tree,toolbar,entry=f.enter_repo(driver,repo)
    tab=ax.click("View history",BUTTON)
    row=f.click(driver,"Synthetic Diff Revision")
    details=f.observe(driver,"Commit details")
    sentinel=clip.seed()
    copy=ax.click("Copy commit SHA",BUTTON)
    sha=clip.assert_copied(m["head"].encode("ascii"))
    files=f.observe(driver,"Files changed (4)")
    parent=f.observe(driver,"Synthetic Diff Base")
    f.partial(driver,repo,m,"GE-DIF-001","packed-ax-partial-history-exact-head-clipboard-and-four-files",dict(assertions=[tab,row,details,copy,sha,files,parent],priorSentinel=sentinel,base=m["base"],head=m["head"],gitNameStatus=f.git(repo,"diff","--name-status","-M",m["base"],m["head"]).decode()))
    # Select a visible exact commit-overview file, not the working Changes tab.
    change=f.click(driver,"History.txt")
    old=f.observe(driver,"HISTORY BEFORE TOKEN")
    new=f.observe(driver,"HISTORY AFTER TOKEN")
    opened=f.observe(driver,"Back to commit details")
    f.partial(driver,repo,m,"GE-DIF-001","packed-ax-partial-commit-modified-file-exact-before-after",dict(assertions=[change,old,new,opened],revision=m["head"],base=m["base"]))
    w,h=driver.geometry()
    filterbox=f.observe(driver,"Filter",region=(0,0,int(w*.55),max(150,h//3)))
    fx,fy,fr,fb=filterbox["bounds"]
    tree=(max(0,fx-130),fb,min(w,fx+max(180,int(w*.23))),h)
    for path,token,kind in (("Add.txt","ADD GREEN TOKEN","added"),("Delete.txt","DELETE ORANGE TOKEN","deleted")):
        selected=f.click(driver,path,region=tree)
        content=f.observe(driver,token)
        f.partial(driver,repo,m,"GE-DIF-001","packed-ax-partial-commit-"+kind+"-positive-token",dict(assertions=[selected,content],revision=m["head"],base=m["base"]))
    selected=f.click(driver,"RenameNew.txt",region=tree)
    f.partial(driver,repo,m,"GE-DIF-001","packed-ax-partial-commit-rename-new-basename-selected",dict(assertions=[selected],limitations="Visible new path only. Exact old rename path and zero line changes are not yet proved."))
    switch=ax.click("All files",SWITCH)
    state=ax.expect("All files",SWITCH)
    if not selected_state(state):raise RuntimeError("All Files switch state not exposed")
    selected=f.click(driver,"Alpha.txt",region=tree)
    old=f.observe(driver,"BEFORE ALPHA ORANGE")
    preview=ax.expect("Find in file",BUTTON)
    committed=f.git(repo,"show",m["head"]+":Alpha.txt")
    working=(repo/"Alpha.txt").read_bytes()
    if b"BEFORE ALPHA ORANGE" not in committed or b"AFTER ALPHA GREEN" not in working or committed==working:raise RuntimeError("immutable history oracle invalid")
    f.partial(driver,repo,m,"GE-DIF-005","packed-ax-partial-commit-all-files-immutable-vs-dirty-worktree",dict(assertions=[switch,state,selected,old,preview],commitBlobSha=f.digest(committed),workingBlobSha=f.digest(working)))
def keys(f,driver,ax,repo,m):
    tree,toolbar,entry=f.enter_repo(driver,repo)
    file=f.click(driver,"Alpha.txt",region=tree)
    clicked=ax.click("Full file",BUTTON,region=toolbar)
    state=toggle_pair(ax,"Full file","Diff",region=toolbar)
    old=f.observe(driver,"BEFORE ALPHA ORANGE")
    new=f.click(driver,"AFTER ALPHA GREEN")
    driver.keys("space")
    far=f.observe(driver,"AFTER ALPHA VIOLET")
    far_old=f.observe(driver,"BEFORE ALPHA PURPLE")
    driver.keys("shift+space")
    first=f.observe(driver,"AFTER ALPHA GREEN")
    f.partial(driver,repo,m,"GE-DIF-007","packed-ax-partial-native-space-and-shiftspace-visible-hunks",dict(assertions=[file,clicked,state,old,new,far,far_old,first],limitations="Exact visible source tokens in both directions; no renderer scroll/caret internals."))
    row=f.click(driver,"Alpha.txt",region=tree)
    driver.keys("Down")
    beta=f.observe(driver,"AFTER BETA GREEN")
    driver.keys("Up")
    alpha=f.observe(driver,"AFTER ALPHA GREEN")
    f.partial(driver,repo,m,"GE-DIF-007","packed-ax-partial-native-up-down-file-navigation",dict(assertions=[row,beta,alpha]))
def main():
    f=load("signed_diff_fixture","/diff-fixture.py")
    if "--seed" in sys.argv:
        f.main();return
    root,repo,evidence,flavor=f.runtime_paths()
    if flavor!="core":raise RuntimeError("AX core candidate needs exact core fixture")
    path=root/"diff-external-fixture.json"
    if not path.is_file() or path.is_symlink():raise RuntimeError("exact fixture manifest required")
    manifest=json.loads(path.read_text())
    if manifest["repo"]!=str(repo) or manifest["flavor"]!=flavor or manifest["releaseSource"]!=f.BASELINE or manifest["releaseTree"]!=f.BASELINE_TREE:raise RuntimeError("wrong exact signed fixture identity")
    f.invariant(repo,manifest);package=f.check_package_proof(root,evidence)
    (evidence/"diff-ax-package-identity.json").write_text(json.dumps(package,indent=2))
    driver=load("signed_ui_driver","/ui-driver.py").ExternalUIDriver.from_env()
    adapter=load("signed_diff_ax","/diff-ax.py")
    ax=adapter.AccessibilityObserver(driver)
    case=os.environ["GE_UI_AX_SCENARIO"]
    try:
        if case=="layout":layout(f,driver,ax,repo,manifest)
        elif case=="source-copy":source_copy(f,driver,ax,adapter.IsolatedClipboard(driver),repo,manifest)
        elif case=="split-copy":split_copy(f,driver,ax,adapter.IsolatedClipboard(driver),repo,manifest)
        elif case=="rail":rail(f,driver,ax,repo,manifest)
        elif case=="history":history(f,driver,ax,adapter.IsolatedClipboard(driver),repo,manifest)
        elif case=="keys":keys(f,driver,ax,repo,manifest)
        else:raise RuntimeError("unknown AX scenario")
    finally:
        f.invariant(repo,manifest)
        (evidence/"diff-ax-fixture-final.json").write_text(json.dumps(f.read_snapshot(repo),indent=2))
if __name__=="__main__":main()
