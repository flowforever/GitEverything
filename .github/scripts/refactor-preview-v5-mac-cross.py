"""One target only: replace an actual zero-step cancelled ARM runner with Intel cross-compile.
No native ARM runtime claim; no product authority. Until live cancellation, scope must fail.
"""
import hashlib, importlib.util, json, os, pathlib, re, subprocess, sys, urllib.parse
ROOT=pathlib.Path(__file__).resolve().parents[2]
def module():
 s=importlib.util.spec_from_file_location("prior_gate",ROOT/".github/scripts/refactor-preview-v5-gate.py")
 m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
old=module()
PARENT="f1717812f69866f3964af6295fad5903d070853b"
TREE="fe0ea0cd1d9187ae893c6fbca8170d18b9d84bab"
GRAND="3b3f418daf4dc839735397c20acf4e74611de60c"
REF="refs/heads/experiment/plugin-refactor-worker-candidate-mac-arm-cross"
WORKFLOW=".github/workflows/push-preview.yml"
HOST="x86_64-apple-darwin"
TARGET="aarch64-apple-darwin"
TOKEN="mac-arm-cross-zero-step-52471913220"
RUN=52471913220
ARM=162325589914
SCOPE=162325381805
JOBS={SCOPE,162325589905,ARM,162325589915,162325589945}
ART={"artifact":18123986530,"name":"V5-linux-macos-partial-source-gate-52471913220","size":1060,"sha256":"839aa0661d438e377c1e47ecc5d72248632a04499e65063ebc024e9e4c85d3f0","members":1,"run":RUN,"source":PARENT}
FILES={WORKFLOW,".github/scripts/refactor-preview-v5-gate.test.py",".github/scripts/refactor-preview-v5-mac-cross.py",".github/scripts/refactor-preview-v5-mac-cross.test.py",".github/scripts/refactor-preview-config.mjs",".github/scripts/refactor-preview-config.test.mjs",".github/scripts/refactor-preview-artifact.mjs","plugin-host/ci/preview_worker_package.py","plugin-host/ci/preview_worker_package.test.py","plugin-host/ci/preview_worker_resources.py","plugin-host/ci/preview_worker_resources.test.py"}
# These exact prior verifier bytes remain unchanged on the fallback branch.
PRIOR_GATE_SHA="156d3121873174529a52f607ceea36f198c0a6a7dbe4ef4bf014a138ad389d30"
def need(v,msg):old.need(v,msg)
def git(*a):return old.git(*a)
def local(e):
 need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_REPOSITORY")==old.REPO and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==REF and e.get("GITHUB_WORKFLOW_REF")==old.REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong standalone ARM cross route")
 head,tree=git("rev-parse","HEAD"),git("rev-parse","HEAD^{tree}")
 need(re.fullmatch("[0-9a-f]{40}",head) and re.fullmatch("[0-9a-f]{40}",tree) and head==e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA")==e.get("GE_EXPECTED_SOURCE_SHA") and tree==e.get("GE_EXPECTED_SOURCE_TREE"),"wrong exact candidate checkout")
 need(git("show","-s","--format=%P","HEAD")==PARENT and git("rev-parse",PARENT+"^{tree}")==TREE and git("show","-s","--format=%P",PARENT)==GRAND and git("rev-parse",GRAND+"^{tree}")==old.PREVIOUS_TREE,"wrong exact package ancestry")
 need(set(git("diff","--name-only","--no-renames",PARENT,head).splitlines())==FILES and not git("status","--porcelain","--untracked-files=all"),"wrong cross delta or dirty working tree")
 git("diff","--check",PARENT,head)
 need(old.digest((ROOT/".github/scripts/refactor-preview-v5-gate.py").read_bytes())==PRIOR_GATE_SHA,"old source verifier changed")
 event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text())
 need(event.get("repository",{}).get("id")==1460836179 and event.get("repository",{}).get("owner",{}).get("id")==1191872 and event.get("inputs")=={"expected_source":head,"expected_tree":tree,"candidate_only":"true"},"wrong candidate inputs")
 return head,tree

def canceled_arm(get):
 old.verify_commit(get,PARENT,TREE,GRAND)
 r=get(f"/actions/runs/{RUN}")
 need(r.get("id")==RUN and r.get("repository",{}).get("id")==1460836179 and r.get("head_repository",{}).get("id")==1460836179 and r.get("event")=="workflow_dispatch" and r.get("head_branch")==old.REF.removeprefix("refs/heads/") and r.get("head_sha")==PARENT and r.get("path")==WORKFLOW and r.get("run_attempt")==1 and ((r.get("status")=="in_progress" and r.get("conclusion") is None) or (r.get("status")=="completed" and r.get("conclusion") in ("failure","cancelled"))),"wrong prior exact package run")
 j=get(f"/actions/runs/{RUN}/jobs?filter=all&per_page=100")
 rows=j.get("jobs",[])
 need(j.get("total_count")==len(rows)==len(JOBS) and {x.get("id") for x in rows}==JOBS  ,"wrong exact prior job roster")
 arm=next(x for x in rows if x["id"]==ARM)
 need(arm.get("name")=="Partial Linux/macOS unsigned isolated Worker Preview V5 (aarch64-apple-darwin)" and arm.get("run_id")==RUN and arm.get("head_sha")==PARENT and arm.get("run_attempt")==1 and arm.get("status")=="completed" and arm.get("conclusion")=="cancelled" and arm.get("steps") in (None,[]),"ARM runner has not actually been cancelled at zero steps")
 source=next(x for x in rows if x["id"]==SCOPE)
 old.verify_job(source,RUN,PARENT,"source-gate",SCOPE)
 arts=get(f"/actions/runs/{RUN}/artifacts?per_page=100")
 allowed={ART["name"]}|{"PARTIAL-LINUX-MACOS-UNSIGNED-NONAUTHORITATIVE-GitEverything-Refactor-Preview-V5-Worker-"+t+"-"+PARENT for t in ("x86_64-apple-darwin","aarch64-unknown-linux-gnu","x86_64-unknown-linux-gnu")}
 items=arts.get("artifacts",[])
 need(arts.get("total_count")==len(items) and len(items)==len({x.get("name") for x in items}) and all(x.get("name") in allowed for x in items) and sum(x.get("id")==ART["artifact"] for x in items)==1,"unexpected previous package output, including ARM")
 old.verify_artifact(get,ART)
 return {"priorRun":RUN,"priorArmJob":ARM,"priorArmStatus":"cancelled","priorArmSteps":0,"priorArmArtifacts":0,"priorSourceGateArtifact":ART["artifact"],"priorSourceGateSha256":ART["sha256"]}

def no_other_cross_run(get,head,run):
    need(re.fullmatch("[0-9a-f]{40}",head) and type(run) is int and run>RUN,"wrong current fallback identity")
    branch=REF.removeprefix("refs/heads/")
    query=urllib.parse.urlencode({"branch":branch,"event":"workflow_dispatch","per_page":100})
    result=get("/actions/workflows/push-preview.yml/runs?"+query)
    rows=result.get("workflow_runs",[])
    need(result.get("total_count")==len(rows)==1,"another ARM fallback run already exists")
    r=rows[0]
    need(r.get("id")==run and r.get("run_attempt")==1 and r.get("head_sha")==head and r.get("head_branch")==branch and r.get("event")=="workflow_dispatch" and r.get("repository",{}).get("id")==1460836179 and r.get("head_repository",{}).get("id")==1460836179 and r.get("path")==WORKFLOW and r.get("status")=="in_progress","wrong actual current fallback run")
    return {"currentCrossRun":run,"otherCrossRuns":0}
def scope(head,run,get=old.api,download=old.archive):
 unique=no_other_cross_run(get,head,run)
 cancel=canceled_arm(get)
 receipt=old.verify_ci(get,download)
 receipt["priorPackageAttempt"]=old.verify_previous_no_build(get,receipt,download)
 with old.open_proof(download(ART),ART) as z:
  need(z.namelist()==["refactor-preview-v5-composite-source.json"] and json.loads(z.read(z.namelist()[0]))==receipt,"prior successful partial source gate receipt differs")
 need(canceled_arm(get)==cancel and no_other_cross_run(get,head,run)==unique,"ARM run/artifact state changed during proof replay")
 return {**cancel,**unique,"retainedPartialGate":receipt,"host":HOST,"packageTarget":TARGET,"crossCompiled":True,"armRuntimeVerified":False,"physicalCoexistenceVerified":False,"productionAuthority":False}

def invoke(*a):return subprocess.check_output(a,timeout=120,text=True).strip()
def toolchain(e):
 local(e)
 need(e.get("RUNNER_OS")=="macOS" and e.get("RUNNER_ARCH")=="X64" and sys.platform=="darwin" and invoke("/usr/bin/uname","-m")=="x86_64" and e.get("GE_V5_CROSS_GATE")==TOKEN and e.get("GE_PREVIEW_WORKER_CROSS_TARGET")==TARGET,"wrong actual Intel cross toolchain host")
 rust=invoke("rustc","+1.98.0","-vV")
 need("release: 1.98.0" in rust.splitlines() and f"host: {HOST}" in rust.splitlines(),"wrong Intel Rust")
 targets=invoke("rustup","target","list","--installed","--toolchain","1.98.0").splitlines()
 need(TARGET in targets and HOST in targets,"missing exact Rust ARM target")
 sdk=pathlib.Path(invoke("/usr/bin/xcrun","--sdk","macosx","--show-sdk-path")).resolve(strict=True)
 need(sdk.is_dir() and str(sdk).startswith("/Applications/Xcode_") and "/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/" in str(sdk),"wrong Apple macOS SDK")
 temp=pathlib.Path(e["RUNNER_TEMP"]).resolve(strict=True)/"v5-arm-cross-toolchain"
 temp.mkdir(mode=0o700)
 src=temp/"arm-probe.rs";src.write_text("fn main() {}\n")
 exe=temp/"arm-probe"
 invoke("rustc","+1.98.0","--target",TARGET,str(src),"-o",str(exe))
 finder=ROOT/"src-tauri/native/finder-service.m";obj=temp/"finder-service.o"
 invoke("/usr/bin/xcrun","--sdk","macosx","clang","-target","arm64-apple-macos11.0","-isysroot",str(sdk),"-fobjc-arc","-c",str(finder),"-o",str(obj))
 need(invoke("/usr/bin/lipo","-archs",str(exe))==invoke("/usr/bin/lipo","-archs",str(obj))=="arm64","cross probe not thin arm64")
 result={"host":HOST,"target":TARGET,"rustc":rust,"sdk":str(sdk),"sdkVersion":invoke("/usr/bin/xcrun","--sdk","macosx","--show-sdk-version"),"clang":invoke("/usr/bin/xcrun","--sdk","macosx","clang","--version"),"rustProbeSha256":old.digest(exe.read_bytes()),"finderSourceSha256":old.digest(finder.read_bytes()),"finderObjectSha256":old.digest(obj.read_bytes()),"rustProbeArchitectures":["arm64"],"finderObjectArchitectures":["arm64"],"targetExecuted":False,"armRuntimeVerified":False}
 (temp.parent/"v5-arm-cross-toolchain.json").write_text(json.dumps(result,sort_keys=True)+"\n")
 return result

def main():
 e=os.environ;head,tree=local(e)
 need(sys.argv[1:] in (["scope"],["consumer"],["toolchain"],["identity"]),"wrong cross phase")
 if sys.argv[1:]==["scope"]:
  result=scope(head,int(e["GITHUB_RUN_ID"]))
  with pathlib.Path(e["GITHUB_OUTPUT"]).open("a") as f:f.write("source_gate="+old.PARTIAL_TOKEN+"\ncross_gate="+TOKEN+"\n")
 elif sys.argv[1:]==["toolchain"]:result=toolchain(e)
 else:
  need(e.get("GE_V5_SOURCE_GATE")==old.PARTIAL_TOKEN and e.get("GE_V5_CROSS_GATE")==TOKEN and e.get("RUNNER_OS")=="macOS" and e.get("RUNNER_ARCH")=="X64" and e.get("GE_PREVIEW_WORKER_CROSS_TARGET")==TARGET,"wrong cross gate handoff")
  if sys.argv[1:]==["identity"]:old.identity_probe()
  result={"host":HOST,"target":TARGET,"armRuntimeVerified":False}
 print(json.dumps(result,sort_keys=True))
if __name__=="__main__":main()
