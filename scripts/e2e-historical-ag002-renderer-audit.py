#!/usr/bin/env python3
"""Independent exact old AG002 Renderer-only evidence, never native credit."""
import argparse
import hashlib
import importlib.util
import json
import pathlib
import subprocess
import tempfile

HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parent
KEY="GE-AG-002/renderer-e2e/linux"
RUN=52446456577
GUARD_JOB=162241761887
JOB=162241933825
ARTIFACT=18112124087
ARTIFACT_NAME="frozen-focused-renderer-52446456577-attempt-1"
SOURCE="e1d7e6ced41eea68263689ddc595731d0d135241"
TREE="a2fd695378b0c0258873b02bd544697d5ae74f57"
PARENT="d59db376d1ec5a54693bcd3202a8587c26940a19"
BRANCH="test/e2e-frozen-cr-focused-v2"
REPO_ID=1460836179
PROOF=ROOT/"test/e2e/catalog/historical-ag002-renderer-proof.json"
PROOF_SHA="32f73e0c5222e325742a82643ec213dbc8a92eabc5fdadc009d4e20ca4afe3dd"

def mod(name,path):
    s=importlib.util.spec_from_file_location(name,HERE/path)
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

remaining=mod("remaining","e2e-historical-renderer-remaining-audit.py")
req=remaining.req
sha=remaining.sha
parse=remaining.parse

def proof():
    raw=PROOF.read_bytes()
    req(sha(raw)==PROOF_SHA,"exact independent AG002 proof bytes changed")
    p=parse(raw)
    req(p["candidateKeys"]==[KEY] and p["candidateCount"]==1
        and p["candidateOnly"] is True and p["caseAdmitted"] is False
        and p["canonicalAdmissionChanged"] is False and p["nativeCredit"] is False
        and p["signedCredit"] is False and p["physicalCredit"] is False
        and p["contractCredit"] is False,"wrong exact renderer-only scope")
    return p

def source(repo,p):
    def git(*args):
        return subprocess.check_output(["git","-C",str(repo),*args],timeout=30)
    def text(*args):
        return git(*args).decode().strip()
    req(text("rev-parse",SOURCE+"^{tree}")==TREE
        and text("show","-s","--format=%P",SOURCE)==PARENT
        and text("rev-parse",remaining.BASE[0]+"^{tree}")==remaining.BASE[1],"exact frozen source lineage mismatch")
    # Exact full trees and direct reviewed parent are pinned; compare bytes
    # across the trees even in a deliberately shallow immutable-object checkout.
    delta=text("diff","--name-only","--no-renames",remaining.BASE[0],SOURCE,"--",
        "src","src-tauri","package.json","pnpm-lock.yaml","pnpm-workspace.yaml","vite.config.ts","vitest.config.ts",
        "index.html","Cargo.toml","Cargo.lock","tsconfig*.json",".node-version","patches","biome.json").splitlines()
    req(delta==p["exactProductGraphTestOnlyDelta"] and all(x.startswith("src/test/") for x in delta),"frozen product graph changed")
    for name,digest in p["sourcePins"].items():
        req(text("ls-tree",SOURCE,"--",name).startswith("100644 blob ")
            and sha(git("show",SOURCE+":"+name))==digest,"wrong pinned reviewed source: "+name)
        if name.startswith("src/") and not name.startswith("src/test/"):
            req(git("show",remaining.BASE[0]+":"+name)==git("show",SOURCE+":"+name),"changed frozen product: "+name)
    return len(p["sourcePins"])

def snapshot_check(repo):
    p=proof()
    baseline=p["snapshot"]
    def git(*args):
        return subprocess.check_output(["git","-C",str(repo),*args],timeout=30)
    req(git("rev-parse",baseline+"^{tree}").decode().strip()==p["snapshotTree"],"wrong exact prior merged historical snapshot")
    def data(name):
        return parse(git("show",baseline+":test/e2e/catalog/"+name+".json"))
    cases=data("cases")["cases"]
    required={f"{c['id']}/{z['level']}/{z['platform']}" for c in cases if c["scope"]=="existing-product" for z in c["required_matrix"]}
    canonical={f"{c['id']}/{z['level']}/{z['platform']}" for c in cases for z in c["verified_results"] if z.get("conclusion")=="passed" or z.get("status")=="passed"}
    native={f"{z['id']}/native/{z['platform']}" for z in data("historical-native")["verifiedResults"]}
    it={f"{z['caseId']}/{z['layer']}/{z['platform']}" for z in data("historical-business-it-153-candidates")["records"]}
    diff={f"{z['case']}/{z['level']}/{z['platform']}" for z in data("historical-diff-layers-candidates")["eligibleLayers"]}
    frozen=set(data("historical-frozen-layers-candidates")["candidateKeys"])
    extra=set(data("historical-359-additional-layers-candidates")["candidateKeys"])
    agent=set(data("historical-agent-progress-contract-candidates")["candidateKeys"])
    old=canonical|native|it|diff|frozen|extra|agent
    req(tuple(map(len,(required,canonical,native,it,diff,frozen,extra,agent,old)))==(288,15,31,3,25,89,9,1,173),"prior historical accounting changed")
    req(KEY in required-old and len(old|{KEY})==174,"AG002 Renderer already counted or absent")
    return {"priorHistoricalCells":173,"prospectiveHistoricalCells":174,"canonicalCells":15}

def run_check(run,commit):
    req(run["id"]==RUN and run["event"]=="workflow_dispatch" and run["run_attempt"]==1
        and run["head_sha"]==SOURCE and run["head_branch"]==BRANCH
        and run["path"].split("@")[0]==".github/workflows/e2e-regression.yml"
        and run["repository"]["id"]==run["head_repository"]["id"]==REPO_ID
        and run["status"]=="completed" and run["conclusion"]=="failure","actual exact historical run scope")
    req(commit["sha"]==SOURCE and commit["tree"]["sha"]==TREE
        and [x["sha"] for x in commit["parents"]]==[PARENT],"actual immutable source commit")

def job_check(jobs):
    req(len(jobs)==2 and {j["id"] for j in jobs}=={GUARD_JOB,JOB},"exact two historical job roster")
    for jid,name,conclusion in ((GUARD_JOB,"frozen_guard","success"),(JOB,"focused_renderer","failure")):
        job=next(j for j in jobs if j["id"]==jid)
        req(job["run_id"]==RUN and job["run_attempt"]==1 and job["head_sha"]==SOURCE
            and job["status"]=="completed" and job["name"]==name and job["conclusion"]==conclusion,"actual job scope")
        req(job["started_at"] and job["completed_at"] and job["started_at"]<=job["completed_at"],"job chronology")
        steps={s["name"]:s for s in job["steps"]}
        req(len(steps)==len(job["steps"]),"ambiguous historical step")
        need={"Run python3 -B scripts/e2e-frozen-cr-focused.py":"success"}
        if jid==JOB:
            need.update({"Recheck frozen source after dependency install":"success",
              "Prepare exact private evidence path on allocated runner":"success",
              "One frozen fixture graph and parallel real Chromium suites":"failure",
              "Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9":"success"})
        for key,want in need.items():
            req(steps[key]["status"]=="completed" and steps[key]["conclusion"]==want,"actual required step: "+key)

def actual_log(log):
    s=log.decode("utf-8","strict")
    for text in ("agent-remaining-semantic complete candidate subchecks 4/4",
                 "config-handoff incomplete 0/1"):
        req(s.count(text)==1,"missing/duplicate completed AG002 vs failed sibling run-log witness")

def offline(repo,path):
    p=proof()
    count=source(repo,p)
    actual=remaining.verify(ARTIFACT,path)
    req(actual==p["actualArtifact"],"exact independently reviewed artifact semantics changed")
    expected={"id":"GE-AG-002","check":"actual-changes-checkout-duplicate-late-disconnect-recovery-original-session",
              "variant":"synthetic-IPC-real-Chromium"}
    req(actual["markersBySuite"]["agent-remaining-semantic"].count(expected)==1
        and "agent-remaining-semantic" in actual["completedSuites"]
        and "config-handoff" not in actual["completedSuites"],"AG002 actual complete suite versus unrelated failed sibling")
    return {"candidateOnly":True,"candidateCount":1,"candidateKeys":[KEY],"caseAdmitted":False,
            "canonicalAdmissionChanged":False,"nativeCredit":False,"signedCredit":False,
            "physicalCredit":False,"contractCredit":False,"exactSourcePins":count,
            "proofSha256":PROOF_SHA,"run":RUN,"attempt":1,"job":JOB,"artifact":ARTIFACT,
            "sourceSha":SOURCE,"sourceTree":TREE,"wholeWorkflowConclusion":"failure",
            "historicalRendererCompleteSuite":True}

def live(repo,get=None):
    h=mod("historical","e2e-historical-scope-audit.py")
    if get is None:get=h.old.github_get
    for ref in (SOURCE,remaining.BASE[0]):
        if subprocess.run(["git","-C",str(repo),"cat-file","-e",ref+"^{commit}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
            subprocess.run(["git","-C",str(repo),"fetch","--no-tags","https://github.com/flowforever/GitEverything.git",ref],check=True,timeout=120)
    snapshot_check(repo)
    run_check(parse(get(f"actions/runs/{RUN}")),parse(get("git/commits/"+SOURCE)))
    jobs=h.api.listed(get,f"actions/runs/{RUN}/attempts/1/jobs","jobs")
    job_check(jobs)
    _, size, digest, *_=remaining.PINS[ARTIFACT]
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,SOURCE,ARTIFACT,ARTIFACT_NAME,size,digest)
    h.upload_log(get,JOB,ARTIFACT_NAME,digest,ARTIFACT)
    actual_log(get(f"actions/jobs/{JOB}/logs"))
    raw=get(f"actions/artifacts/{ARTIFACT}/zip")
    with tempfile.TemporaryDirectory(prefix="ge-ag002-review-") as tmp:
        path=pathlib.Path(tmp)/"exact.zip";path.write_bytes(raw)
        return offline(repo,path)

if __name__=="__main__":
    a=argparse.ArgumentParser();a.add_argument("--repo",type=pathlib.Path,default=ROOT)
    a.add_argument("--local",type=pathlib.Path);a.add_argument("--ledger-repo",type=pathlib.Path);args=a.parse_args()
    result=offline(args.repo,args.local) if args.local else live(args.repo)
    if args.ledger_repo: result.update(snapshot_check(args.ledger_repo))
    print(json.dumps(result,indent=2))
