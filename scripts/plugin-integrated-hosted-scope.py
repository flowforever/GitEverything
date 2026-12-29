#!/usr/bin/env python3
"""Exact manual hosted integrated-plugin source test gate. No app packaging."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-integrated-hosted-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
GUARD="scripts/plugin-integrated-hosted-scope.py"
RUN="scripts/plugin-integrated-hosted-run.py"
TEST="scripts/plugin-integrated-hosted-run.test.py"
RUST_TEST="src-tauri/src/extensions/broker/harness_process/peer/adapter_packets.rs"
FILES={PLAN,WORKFLOW,GUARD,RUN,TEST,RUST_TEST}
def need(v,m):
    if not v:raise ValueError(m)
def validate_plan(p):
    for k in ("productParent","productTree"):need(re.fullmatch("[0-9a-f]{40}",p.get(k,"")) is not None,"final integrated source pin missing")
    need(p["schemaVersion"]==5 and p["branch"]=="test/plugin-integrated-native-negative-retry" and p["profile"]=="refactor-baseline" and p["rust"]=="1.98.0","wrong dedicated source profile")
    need(p["nativePlatforms"]==["linux","windows","macos-intel"] and p["testPrefixes"]==["extensions::","diagnostics::tests::"] and p["runWorkerSynthetic"] is True and p["workerPlatforms"]==p["nativePlatforms"] and p["workerKernelIgnored"]=="linux_bootstrap::tests::actual_kernel_landlock_and_syscall_sandbox_refuse_fixed_host_capabilities" and p["workerMacXpcTest"]=="macos_xpc_ffi::tests::xpc_ffi_exact_fixed_component_and_rejected_bad_frame" and p["workerMacXpcScript"]=="plugin-host/macos/build-check.sh" and p["exactExtraTests"]==["agent_progress::tests::external_harness_snapshot_correlates_only_same_checkout_metadata","agent_progress::tests::external_harness_git_output_bounded_before_allocation"],"wrong exact candidate cohort")
    need(p["priorWorkflowSha"]=="e3ab7b1b5cc31ec090958b17daa1df40ff165ef7" and p["priorWorkflowTree"]=="0bbd1860b9ecfc567f5d2f91901a0b0def9dbd91" and p["priorRun"]==52445288561 and p["failedJobs"]=={"native-macos-intel":162238151059,"native-windows":162238150981,"worker-macos-intel":162238151035} and p["supersededNativeLinuxJob"]==162238150948 and p["originalProductSha"]=="aea8225f5166e3a8601b6cf35848c75e41c34532" and p["originalProductTree"]=="d57d7c709d05349f826422796e0683df8c7af8ee","wrong exact previously failed native cohort")
    need(p["retryPriorRun"]==52447310176 and p["retryPriorSource"]=="18fef51d99671d5247231e7b2e5d63db352dc565" and p["retryPriorTree"]=="064dd5561b6374b27a61f79c93055902f2507bbd" and p["retryTest"]=="extensions::broker::harness_process::peer::adapter_packets::tests::native_adapter_authenticated_packets_foreign_scope_and_truncated_reply_fail_closed","wrong exact retry source or test")
    need(set(p["retryPlatforms"])=={"linux","windows","macos-intel"},"only proven failed platforms allowed")
    rosters={'windows': ('a754760f05faf992cf95eff96fd42bcc6944cf7fe11dffe100627c1c65335dad', '950b9f134c67734067cff63658cafa0cce84009a7b9b075ca1d642780f391719'), 'linux': ('63cc6bd6ae1ddaedddc0f8e7e86ada13c5ea59b1d953fec76231427820767698', 'cd821528ef21eeb2bf51634ebcd319e00f2ffef126e6ff65f98840a8e0aa4630'), 'macos-intel': ('fbe0300cbb0c0dbbb253e3d5a9d3b4981b3be9e794e9919c56a73be85d13f351', '2ce09439009ab2116d498c27b078d206128ec9432038ddfc72f2b46c8f76a0aa')}
    for key,expected in (("linux",(18113647752,155433,"62d8474973c0335320e20b95082386780e95c7612bd59baad1b1072b39ec7899",304,303,5048)),("windows",(18114950287,145461,"41dc5a700a66f2abb531e9c5cd62d66370f460c066f04ea109a7746f83a74164",262,261,5031)),("macos-intel",(18115142517,146297,"35d21d4b4e62973e303ce0c009a2c1ca23bad5f511742a778f4f2dfa9a95fe73",267,266,5020))):
        x=p["retryPlatforms"][key]
        need(tuple(x[k] for k in ("artifactId","archiveSize","archiveSha256","selectedCount","retainedPassedCount","priorCompiledTotal"))==expected and x["priorFailedName"]==p["retryTest"] and (x["selectedSha256"],x["retainedPassedSha256"])==rosters[key],"wrong actual prior raw evidence")
    need(all(p[k] is False for k in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission")),"wrong product authority")
    need(set(p["files"])==FILES-{PLAN} and all(re.fullmatch("[0-9a-f]{64}",x) for x in p["files"].values()),"wrong exact workflow source pins")
    for k in ("helperOnly","mustRunCommon","mustRunLinux","mustRunWindows","mustRunMacosIntel"):
        rows=p[k];need(isinstance(rows,list) and len(rows)==len(set(rows)) and all(re.fullmatch("[A-Za-z0-9_:]+",x) for x in rows),"invalid mandatory test roster")
def validate_workflow(w):
    need(w.count("workflow_dispatch:")==1 and not any(x in w for x in ("  pull_request:","  schedule:","  push:","tauri build","pnpm build","cargo build","release:","windows-updater-driver")),"forbidden app/ordinary workflow route")
    need(set(re.findall(r"(?m)^  ([a-z-]+):$",w.split("jobs:\n",1)[1]))=={"scope","native","aggregate"},"wrong effective retry topology")
    for platform,runner in (("linux","ubuntu-24.04"),("windows","windows-2025"),("macos-intel","macos-26-intel")):
        need(w.count(f"          - os: {runner}\n            platform: {platform}")==1,"wrong actual failure-only hosted platform")
    need(w.count("fail-fast: false")==1 and "scripts/plugin-integrated-hosted-run.py native" in w and "worker-synthetic:" not in w and "frontend-sdk:" not in w,"wrong no-package retry topology")
def verify_test_only(old,new):
    target=b"            receiver.bind_run(run).unwrap();receiver.expect_reply(request,&[ReplyKind::Prompt]).unwrap();"
    insertion=b"            assert!(matches!(receiver.bind_run(run),Err(Error::Denied)));\n            let proof=receiver.issue_receipt().unwrap();assert!(receiver.matches_proof(&proof));\n"
    need(old.count(target)==1 and new==old.replace(target,insertion+target),"only authenticated negative-test fixture correction allowed")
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
    need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and rev("show","-s","--format=%P","HEAD")==p["retryPriorSource"] and rev("rev-parse",p["retryPriorSource"]+"^{tree}")==p["retryPriorTree"] and rev("show","-s","--format=%P",p["retryPriorSource"])==p["productParent"] and rev("rev-parse",p["priorWorkflowSha"]+"^{tree}")==p["priorWorkflowTree"] and rev("show","-s","--format=%P",p["priorWorkflowSha"])==p["originalProductSha"] and rev("rev-parse",p["originalProductSha"]+"^{tree}")==p["originalProductTree"] and rev("show","-s","--format=%P",p["productParent"])==p["originalProductSha"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact integrated source parent/tree or dirty tracked source")
    changed=rev("diff","--name-only","--no-renames",p["retryPriorSource"],head).splitlines()
    need(len(changed)==len(set(changed)) and set(changed)==FILES,"unreviewed source or app change")
    need(rev("diff","--name-only","--no-renames",p["originalProductSha"],p["productParent"]).splitlines()==["src-tauri/src/extensions/broker/harness_process.rs"],"unexpected corrected product source change")
    need(rev("rev-parse",p["originalProductSha"]+":plugin-host")==rev("rev-parse",p["productParent"]+":plugin-host"),"standalone Worker source changed; prior evidence not reusable")
    verify_test_only(git("cat-file","blob",p["retryPriorSource"]+":"+RUST_TEST),git("cat-file","blob",head+":"+RUST_TEST))
    need(rev("rev-parse",p["retryPriorSource"]+":plugin-host")==rev("rev-parse",head+":plugin-host"),"standalone Worker source changed")
    git("diff","--check",p["retryPriorSource"],head)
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
    return {"sourceSha":head,"sourceTree":tree,"integratedParent":p["productParent"],"integratedParentTree":p["productTree"],"scope":p["scope"],"retryPriorRun":p["retryPriorRun"],"retryPriorSource":p["retryPriorSource"],"retryPlatforms":p["retryPlatforms"],"priorRun":p["priorRun"],"priorWorkflowSha":p["priorWorkflowSha"],"failedJobs":p["failedJobs"],"supersededNativeLinuxJob":p["supersededNativeLinuxJob"],"productionAppBuild":False,"releasePackaging":False,"providerAuthority":False,"caseAdmission":False}
def main():
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact gate phase")
    print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
if __name__=="__main__":main()
