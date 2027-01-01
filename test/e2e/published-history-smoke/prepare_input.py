#!/usr/bin/env python3
"""Download only the exact independently verified published .114 Linux subset.
No credentials, latest, package launch, rebuild or historical admission.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.request

SOURCE="e7b6dfd24c77337a849c967b13f4526ad66dcae6"
TREE="0476e948c0ac13e502f037bdab42c18a9a880438"
RELEASE_ID=506091922
RELEASE_RUN=53060361693
TAG="fork-v0.15.114"
VERSION="0.15.114"
PIN_SHA="06139e86d3112402db3edd63bb393075966b05a8b8222a34c446348a112a7f3e"
REPO="flowforever/GitEverything"
BRANCH="refs/heads/test/e2e-published-history-smoke-015114"
PRIOR="90ddf265096a44ac1ca567ff7c485cdd20c32d48"
HELPER={"scripts/e2e-published-smoke.py":"51973d94af615504d4ad361f999493a76a3b042b",
        "scripts/e2e-published-smoke-pins.json":"ebfb1198b5e92dc8c9173b98dbaf5301fb8cd6c1"}
ASSET="GitDesktop-Flowforever-linux-x86_64.AppImage"
NAMES={"BUILD.json","fork-stable.json",ASSET,ASSET+".sig"}

def need(v,msg):
    if not v:raise RuntimeError(msg)
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def git(root,*args):
    return subprocess.check_output(["git","-C",str(root),*args],text=True,timeout=15).strip()
def load_pins(path):
    need(path.is_file() and not path.is_symlink() and sha(path)==PIN_SHA,"release pin seal changed")
    r=json.loads(path.read_text())
    need(r["releaseId"]==RELEASE_ID and r["sourceSha"]==SOURCE and r["sourceTree"]==TREE and
         r["tag"]==TAG and r["runId"]==RELEASE_RUN and r["publishedAt"]=="2027-01-01T03:35:32Z" and
         r["all8BytesVerified"] is True and r["threeDetachedUpdaterSignaturesVerified"] is True and
         r["workerPackageInclusionVerified3Platforms"] is True and r["legacyUpdaterBytesVerified"] is True
         and r["aliasesVerified"]==8 and len(r["assets"])==8 and NAMES<=set(r["assets"]),
         "public release proof differs")
    for a in r["assets"].values():
        need(set(a)=={"bytes","sha256"} and type(a["bytes"]) is int and 0<a["bytes"]<=200*1024*1024
             and re.fullmatch("[a-f0-9]{64}",a["sha256"]),"malformed public asset pin")
    return r

def release_target(p):
    return {"tag":p["tag"],"releaseId":p["releaseId"],"commit":p["sourceSha"],"assets":p["assets"]}

def verify_metadata(p,data):
    need(data["id"]==p["releaseId"] and data["tag_name"]==p["tag"] and
         data["target_commitish"]==p["sourceSha"] and data["published_at"]==p["publishedAt"] and
         data["draft"] is False and data["prerelease"] is False,"not exact published stable release")
    seen={}
    for a in data["assets"]:
        name=a["name"]
        need(name not in seen and a["state"]=="uploaded" and
             a["browser_download_url"]==f"https://github.com/{REPO}/releases/download/{TAG}/{name}",
             "unqualified release asset")
        seen[name]={"bytes":a["size"],"sha256":a["digest"].removeprefix("sha256:")}
        need(a["digest"]=="sha256:"+seen[name]["sha256"],"unqualified digest")
    need(seen==p["assets"],"public release asset roster/digest changed")

def fetch_public_metadata():
    # Exact canonical release ID, never latest, token or alternate source.
    url=f"https://api.github.com/repos/{REPO}/releases/{RELEASE_ID}"
    with urllib.request.urlopen(urllib.request.Request(url,headers={
            "Accept":"application/vnd.github+json","User-Agent":"GitEverything-signed-history-verifier"
        }),timeout=35) as resp:
        need(resp.status==200 and resp.geturl()==url,"unexpected public release response")
        raw=resp.read(256*1024+1)
        need(len(raw)<=256*1024,"oversized release metadata")
        return json.loads(raw)

def load_helper(root, verify_checkout=True):
    root=root.resolve(strict=True)
    if verify_checkout:need(git(root,"rev-parse","HEAD")==PRIOR,"prior verifier checkout changed")
    for rel,digest in HELPER.items():
        f=root/rel
        need(f.is_file() and not f.is_symlink() and f.resolve(strict=True)==f and
             git_hash(f)==digest,"prior verifier bytes changed")
    spec=importlib.util.spec_from_file_location("exact_release_verifier",root/"scripts/e2e-published-smoke.py")
    need(spec is not None and spec.loader is not None,"verifier unavailable")
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m

def git_hash(f):
    b=f.read_bytes();return hashlib.sha1(f"blob {len(b)}\0".encode()+b).hexdigest()

def verify_local(p,folder,m):
    for n in sorted(NAMES):m.check_file(folder/n,p["assets"][n])
    m.validate_manifest(folder,VERSION,release_target(p),"linux")
    m.verify_signature(folder/ASSET)
    build=json.loads((folder/"BUILD.json").read_text())
    need(set(build["workers"])=={"linux","macos","windows"},"BUILD worker roster changed")
    for platform,n in m.LAYOUT.items():
        w=build["workers"][platform]
        need(w["runId"]==RELEASE_RUN and w["sourceSha"]==SOURCE and w["sourceTree"]==TREE and
             w["version"]==VERSION and w["packageInclusionVerified"] is True and
             w["compileInputPinsVerified"] is True and
             w["installerBytes"]==p["assets"][n]["bytes"] and
             w["installerSha256"]==p["assets"][n]["sha256"],"BUILD provenance mismatch")
    return True

def check_context(e):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and
         e.get("RUNNER_OS")=="Linux" and e.get("GITHUB_REPOSITORY")==REPO and
         e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_EVENT_NAME")=="push" and
         e.get("GITHUB_REF")==BRANCH and e.get("GITHUB_JOB")=="smoke" and
         re.fullmatch("[a-f0-9]{40}",e.get("GITHUB_SHA","")) and e["GITHUB_SHA"]!=SOURCE and
         all(re.fullmatch("[1-9][0-9]*",e.get(k,"")) for k in ("GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT")),
         "outside canonical hosted signed package check")

def main():
    a=argparse.ArgumentParser()
    a.add_argument("helper",type=Path);a.add_argument("output",type=Path)
    args=a.parse_args()
    check_context(os.environ)
    m=load_helper(args.helper); p=load_pins(Path(__file__).with_name("release-pins.json"))
    verify_metadata(p,fetch_public_metadata())
    out=args.output.resolve()
    need(out.parent==Path(os.environ["RUNNER_TEMP"]).resolve(strict=True) and
         out.name=="ge-published-history-input" and not out.exists(),"not a fresh private input directory")
    out.mkdir(mode=0o700)
    for n in sorted(NAMES):m.download_asset(release_target(p),n,out/n)
    need({x.name for x in out.iterdir()}==NAMES,"unexpected local asset roster")
    verify_local(p,out,m)
    print(json.dumps({"schemaVersion":1,"releaseTag":TAG,"releaseId":RELEASE_ID,
        "stableSourceSha":SOURCE,"stableSourceTree":TREE,"releaseRunId":RELEASE_RUN,
        "publicPinSha256":PIN_SHA,"asset":ASSET,"assets":{n:p["assets"][n] for n in sorted(NAMES)},
        "stableUpdaterSignatureVerified":True,"caseAdmitted":False,
        "runId":os.environ["GITHUB_RUN_ID"],"attempt":os.environ["GITHUB_RUN_ATTEMPT"],
        "sourceSha":os.environ["GITHUB_SHA"]},indent=2))

if __name__=="__main__":main()
