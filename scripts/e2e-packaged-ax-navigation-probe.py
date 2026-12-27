#!/usr/bin/env python3
"""Single external signed-package AT-SPI capability probe. No product rebuild,
DOM, AX action invocation, OCR fallback or formal Case admission.
"""
import importlib.util
import json
import os
from pathlib import Path
import sys
import time

NAV_ROLES=("push button","toggle button","radio button","page tab","tab","link")
TEXT_ROLES=("heading","label","static","text","paragraph","section")
LABELS={"Repositories","Open repository","All worktrees","Local repositories"}

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec);sys.modules[name]=module
    spec.loader.exec_module(module);return module

def write_new(path,record):
    with path.open("x",encoding="utf-8") as f:json.dump(record,f,indent=2)

def describe_candidates(ax):
    # Only exact expected label names from verified owned accessible tree;
    # never dump arbitrary AX contents, descriptions, input values or secrets.
    return [{"name":n.name,"role":n.role,"pid":n.pid,"rect":n.rect,"states":n.states}
            for n in ax.scan(LABELS)]

def bounded_ready(ax,d):
    end=time.monotonic()+45
    while True:
        try:return ax.expect("Repositories",NAV_ROLES,region=d.navigation_region(),positive=("ENABLED","SENSITIVE"))
        except Exception:
            if time.monotonic()>=end:raise
            time.sleep(.4)

def probe(ax,d):
    result={"scope":"actual owned signed-package AT-SPI capability, not E2E admission","baselineAdmission":False,"ocrFallback":False,"stages":[]}
    out=d.evidence
    def stage(name,observation):
        result["stages"].append({"stage":name,"observation":observation})
        write_new(out/("ax-"+name+".json"),observation)
    try:
        stage("before",describe_candidates(ax))
        stage("navigate",ax.click("Repositories",NAV_ROLES,region=d.navigation_region()))
        stage("open",ax.expect("Open repository",("push button",),region=d.navigation_region(),positive=("ENABLED","SENSITIVE")))
        stage("worktrees",ax.expect("All worktrees",TEXT_ROLES))
        stage("heading",ax.expect("Local repositories",TEXT_ROLES))
        result["outcome"]="capability-observed"
        d.record("GE-APP-001","actual read-only accessibility nav capability: owned Repositories click and three exact destination controls",{"scope":"capability only; not complete application Case","ocrFallback":False,"observations":result["stages"]})
    except Exception as ex:
        result["outcome"]="capability-unavailable";result["error"]=str(ex)
        try:result["failureCandidates"]=describe_candidates(ax)
        except Exception as diagnostic:result["candidateObservationError"]=str(diagnostic)
        raise
    finally:write_new(out/"ax-navigation-capability.json",result)

def main():
    assert os.environ["GE_UI_CASE"]=="ax-navigation-probe" and os.environ["GE_UI_AX_SCENARIO"]=="navigation-probe"
    if sys.argv[1:]==["--seed"]:return
    ui=load("signed_ui_driver","/ui-driver.py");adapter=load("signed_diff_ax","/diff-ax.py")
    if sys.argv[1:]==["--ready"]:
        d=ui.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],"/evidence/startup","startup")
        ax=adapter.AccessibilityObserver(d)
        ready=bounded_ready(ax,d)
        write_new(d.evidence/"ready.json",{"scope":"actual positive owned AT-SPI nav before first case input","ocrFallback":False,"observation":ready})
        return
    assert not sys.argv[1:]
    d=ui.ExternalUIDriver.from_env();ax=adapter.AccessibilityObserver(d);probe(ax,d)

if __name__=="__main__":main()
