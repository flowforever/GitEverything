#!/usr/bin/env python3
"""Focused picker exact published .112 asset; reuse reviewed prior smoke verifier.

No runtime authority, package installation, historical admission, or app build.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys

SOURCE="aac2f540665f6c282ac2887d21b29e463c2ac0cd"
PRIOR="90ddf265096a44ac1ca567ff7c485cdd20c32d48"
HELPER={"scripts/e2e-published-smoke.py":"51973d94af615504d4ad361f999493a76a3b042b",
        "scripts/e2e-published-smoke-pins.json":"ebfb1198b5e92dc8c9173b98dbaf5301fb8cd6c1"}
BRANCH="refs/heads/test/e2e-published-plugin-picker-qualification-015112"
def need(value,message):
    if not value: raise RuntimeError(message)
def git(root,*args):
    return subprocess.check_output(["git","-C",str(root),*args],text=True,timeout=15).strip()
def check_context(env):
    need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_OS")=="Linux"
         and env.get("RUNNER_ENVIRONMENT")=="github-hosted"
         and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything"
         and env.get("GITHUB_REPOSITORY_ID")=="1460836179"
         and env.get("GITHUB_EVENT_NAME")=="push" and env.get("GITHUB_REF")==BRANCH
         and env.get("GITHUB_JOB")=="smoke","not exact published plugin smoke context")
def main():
    check_context(os.environ)
    root=Path(sys.argv[1]).resolve(strict=True)
    need(git(root,"rev-parse","HEAD")==PRIOR,"prior reviewed verifier source differs")
    for name,digest in HELPER.items():
        f=root/name; need(f.resolve(strict=True)==f and f.is_file(),"helper path differs")
        need(git(root,"hash-object","--no-filters",str(f))==digest,"helper exact bytes differ")
    s=importlib.util.spec_from_file_location("stable_asset_verifier",root/"scripts/e2e-published-smoke.py")
    m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
    target=m.pins()["0.15.112"]; need(target["commit"]==SOURCE,"stable source differs")
    out=Path(sys.argv[2]).resolve()
    temp=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(out.parent==temp and out.name=="ge-published-plugin-input" and not out.exists(),"nonisolated input")
    out.mkdir(mode=0o700)
    for name in m.selected_names("linux"):
        m.download_asset(target,name,out/name)
        m.check_file(out/name,target["assets"][name])
    m.validate_manifest(out,"0.15.112",target,"linux")
    m.verify_signature(out/m.LAYOUT["linux"])
    print(json.dumps({"schemaVersion":1,"releaseTag":target["tag"],"releaseId":target["releaseId"],
        "stableSourceSha":SOURCE,"asset":m.LAYOUT["linux"],"assets":{n:target["assets"][n] for n in m.selected_names("linux")},
        "stableUpdaterSignatureVerified":True,"caseAdmitted":False,"runId":os.environ["GITHUB_RUN_ID"],
        "attempt":os.environ["GITHUB_RUN_ATTEMPT"],"sourceSha":os.environ["GITHUB_SHA"]},indent=2))
if __name__=="__main__": main()
