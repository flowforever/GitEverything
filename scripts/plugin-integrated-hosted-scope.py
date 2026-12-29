#!/usr/bin/env python3
"""Exact manual hosted integrated-plugin source test gate. No app packaging."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-integrated-hosted-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
GUARD="scripts/plugin-integrated-hosted-scope.py"
RUN="scripts/plugin-integrated-hosted-run.py"
TEST="scripts/plugin-integrated-hosted-run.test.py"
FILES={PLAN,WORKFLOW,GUARD,RUN,TEST}
def need(v,m):
    if not v:raise ValueError(m)
def validate_plan(p):
    for k in ("productParent","productTree"):need(re.fullmatch("[0-9a-f]{40}",p.get(k,"")) is not None,"final integrated source pin missing")
    need(p["schemaVersion"]==4 and p["branch"]=="test/plugin-integrated-native-recovery" and p["profile"]=="refactor-baseline" and p["rust"]=="1.98.0","wrong dedicated source profile")
    need(p["nativePlatforms"]==["linux","windows","macos-intel"] and p["testPrefixes"]==["extensions::","diagnostics::tests::"] and p["runWorkerSynthetic"] is True and p["workerPlatforms"]==p["nativePlatforms"] and p["workerKernelIgnored"]=="linux_bootstrap::tests::actual_kernel_landlock_and_syscall_sandbox_refuse_fixed_host_capabilities" and p["workerMacXpcTest"]=="macos_xpc_ffi::tests::xpc_ffi_exact_fixed_component_and_rejected_bad_frame" and p["workerMacXpcScript"]=="plugin-host/macos/build-check.sh" and p["exactExtraTests"]==["agent_progress::tests::external_harness_snapshot_correlates_only_same_checkout_metadata","agent_progress::tests::external_harness_git_output_bounded_before_allocation"],"wrong exact candidate cohort")
    need(p["priorWorkflowSha"]=="e3ab7b1b5cc31ec090958b17daa1df40ff165ef7" and p["priorWorkflowTree"]=="0bbd1860b9ecfc567f5d2f91901a0b0def9dbd91" and p["priorRun"]==52445288561 and p["failedJobs"]=={"native-macos-intel":162238151059,"native-windows":162238150981,"worker-macos-intel":162238151035} and p["supersededNativeLinuxJob"]==162238150948 and p["originalProductSha"]=="aea8225f5166e3a8601b6cf35848c75e41c34532" and p["originalProductTree"]=="d57d7c709d05349f826422796e0683df8c7af8ee","wrong exact previously failed native cohort")
    need(all(p[k] is False for k in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission")),"wrong product authority")
    need(set(p["files"])==FILES-{PLAN} and all(re.fullmatch("[0-9a-f]{64}",x) for x in p["files"].values()),"wrong exact workflow source pins")
    for k in ("helperOnly","mustRunCommon","mustRunLinux","mustRunWindows","mustRunMacosIntel"):
        rows=p[k];need(isinstance(rows,list) and len(rows)==len(set(rows)) and all(re.fullmatch("[A-Za-z0-9_:]+",x) for x in rows),"invalid mandatory test roster")
def validate_workflow(w):
    need(w.count("workflow_dispatch:")==1 and not any(x in w for x in ("  pull_request:","  schedule:","  push:","tauri build","pnpm build","cargo build","release:","windows-updater-driver")),"forbidden app/ordinary workflow route")
    need(set(re.findall(r"(?m)^  ([a-z-]+):$",w.split("jobs:\n",1)[1]))=={"scope","native","worker-synthetic","aggregate"},"wrong effective candidate job topology")
    for platform,runner in (("linux","ubuntu-24.04"),("windows","windows-2025"),("macos-intel","macos-26-intel")):
        need(w.count(f"          - os: {runner}\n            platform: {platform}")==(2 if platform=="macos-intel" else 1),"wrong failure-only hosted platform")
    need(w.count("fail-fast: false")==2 and "scripts/plugin-integrated-hosted-run.py native" in w and 'scripts/plugin-integrated-hosted-run.py worker "$PLATFORM"' in w and "frontend-sdk:" not in w,"wrong no-package regression topology")
def canonical_bytes(path,raw,windows):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1 and path.resolve(strict=True)==path,"aliased reviewed source path")
    data=path.read_bytes()
    need(data==raw or (windows and b"\r" not in raw and data==raw.replace(b"\n",b"\r\n")),"reviewed worktree bytes not canonical")
    need(path.read_bytes()==data and path.lstat().st_mtime_ns==st.st_mtime_ns,"reviewed source changed during read")
def git(*a):return subprocess.check_output(["git","-C",str(ROOT),*a],timeout=45)
def source(phase,env):
    p=json.loads((ROOT/PLAN).read_text());validate_plan(p);validate_workflow((ROOT/WORKFLOW).read_text())
    def rev(*a):return git(*a).decode().strip()
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and rev("show","-s","--format=%P","HEAD")==p["productParent"] and rev("rev-parse",p["priorWorkflowSha"]+"^{tree}")==p["priorWorkflowTree"] and rev("show","-s","--format=%P",p["priorWorkflowSha"])==p["originalProductSha"] and rev("rev-parse",p["originalProductSha"]+"^{tree}")==p["originalProductTree"] and rev("show","-s","--format=%P",p["productParent"])==p["originalProductSha"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact integrated source parent/tree or dirty tracked source")
    changed=rev("diff","--name-only","--no-renames",p["productParent"],head).splitlines()
    need(len(changed)==len(set(changed)) and set(changed)==FILES,"unreviewed source or app change")
    need(rev("diff","--name-only","--no-renames",p["originalProductSha"],p["productParent"]).splitlines()==["src-tauri/src/extensions/broker/harness_process.rs"],"unexpected corrected product source change")
    need(rev("rev-parse",p["originalProductSha"]+":plugin-host")==rev("rev-parse",p["productParent"]+":plugin-host"),"standalone Worker source changed; prior evidence not reusable")
    git("diff","--check",p["productParent"],head)
    for name,digest in p["files"].items():
        path=ROOT/name;raw=git("cat-file","blob",head+":"+name)
        canonical_bytes(path,raw,env.get("RUNNER_OS")=="Windows");need(hashlib.sha256(raw).hexdigest()==digest,"exact reviewed source changed: "+name)
    planpath=ROOT/PLAN;canonical_bytes(planpath,git("cat-file","blob",head+":"+PLAN),env.get("RUNNER_OS")=="Windows")
    need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")=="refs/heads/"+p["branch"] and env.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@refs/heads/"+p["branch"],"wrong isolated hosted workflow branch")
    event=pathlib.Path(env["GITHUB_EVENT_PATH"]);data=json.loads(event.read_text());need(data.get("repository",{}).get("id")==1460836179 and data.get("inputs")=={"profile":p["profile"]},"wrong exact manual profile")
    if phase=="consumer":need(head==env.get("EXPECTED_SHA") and tree==env.get("EXPECTED_TREE"),"consumer differs from exact scope gate")
    else:
        need(env.get("RUNNER_OS")=="Linux","scope host must be Linux")
        with pathlib.Path(env["GITHUB_OUTPUT"]).open("a",encoding="utf-8",newline="\n") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    return {"sourceSha":head,"sourceTree":tree,"integratedParent":p["productParent"],"integratedParentTree":p["productTree"],"scope":p["scope"],"priorRun":p["priorRun"],"priorWorkflowSha":p["priorWorkflowSha"],"failedJobs":p["failedJobs"],"supersededNativeLinuxJob":p["supersededNativeLinuxJob"],"productionAppBuild":False,"releasePackaging":False,"providerAuthority":False,"caseAdmission":False}
def main():
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact gate phase")
    print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
if __name__=="__main__":main()
