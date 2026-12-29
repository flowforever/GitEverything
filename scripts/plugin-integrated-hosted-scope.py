#!/usr/bin/env python3
"""Exact manual hosted integrated-plugin source test gate. No app packaging."""
import hashlib,json,os,pathlib,re,subprocess,sys,urllib.request,tomllib
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-integrated-hosted-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
GUARD="scripts/plugin-integrated-hosted-scope.py"
RUN="scripts/plugin-integrated-hosted-run.py"
TEST="scripts/plugin-integrated-hosted-run.test.py"
FILES={PLAN,WORKFLOW,GUARD,RUN,TEST}
def need(v,m):
    if not v:raise ValueError(m)
def roster_sha(rows):
    return hashlib.sha256(("\n".join(sorted(rows))+"\n").encode()).hexdigest()
def validate_plan(p):
    for k in ("productParent","productTree"):need(re.fullmatch("[0-9a-f]{40}",p.get(k,"")) is not None,"final integrated source pin missing")
    need(p["schemaVersion"]==12 and p["branch"]=="test/plugin-integrated-native-windows-manifest-reuse" and p["profile"]=="refactor-baseline" and p["rust"]=="1.98.0","wrong dedicated source profile")
    need(p["oldProductSha"]=="a2843b71574b715a4d2bcec425f0d2eeeeb2ce33" and p["oldProductTree"]=="39ca9cf572173c7e79bd558716a46cee09919193","wrong prior integrated source")
    need(p["nativePlatforms"]==["windows"] and p["testPrefixes"]==["extensions::","diagnostics::tests::","agent::tests::","agent::child_env_tests::","agent::agent_control::tests::","agent::codex_live::tests::","state::","git::status::tests::"] and p["runWorkerSynthetic"] is False and p["exactExtraTests"]==["agent_progress::tests::external_harness_snapshot_correlates_only_same_checkout_metadata","agent_progress::tests::external_harness_git_output_bounded_before_allocation"],"wrong complete software source cohort")
    need(p["priorNativeRun"]==52447310176 and p["priorNativeSource"]=="18fef51d99671d5247231e7b2e5d63db352dc565" and p["priorNativeTree"]=="064dd5561b6374b27a61f79c93055902f2507bbd","wrong prior native evidence")
    need(all(p[k] is False for k in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission")),"wrong product authority")
    need(set(p["files"])==FILES-{PLAN} and all(re.fullmatch("[0-9a-f]{64}",x) for x in p["files"].values()),"wrong exact workflow source pins")
    for k in ("helperOnly","mustRunCommon","mustRunLinux","mustRunWindows","mustRunMacosIntel"):
        rows=p[k];need(isinstance(rows,list) and len(rows)==len(set(rows)) and all(re.fullmatch("[A-Za-z0-9_:]+",x) for x in rows),"invalid mandatory test roster")
    need(set(p["newTestMandatory"])=={"common","linux","windows","macos-intel"} and p["newTestMandatory"]["common"] and set(p["newTestMandatory"]["common"])<=set(p["mustRunCommon"]),"missing authored common tests")
    for platform,key in (("linux","mustRunLinux"),("windows","mustRunWindows"),("macos-intel","mustRunMacosIntel")):
        need(set(p["newTestMandatory"][platform])<=set(p[key]),"missing authored platform tests")
    need(set(p["priorSelected"])=={"linux","windows","macos-intel"} and set(p["priorEvidence"])=={"linux","windows","macos-intel"},"missing exact prior native roster")
    fixed={"linux":(18113647752,304,"63cc6bd6ae1ddaedddc0f8e7e86ada13c5ea59b1d953fec76231427820767698"),
           "windows":(18114950287,262,"a754760f05faf992cf95eff96fd42bcc6944cf7fe11dffe100627c1c65335dad"),
           "macos-intel":(18115142517,267,"fbe0300cbb0c0dbbb253e3d5a9d3b4981b3be9e794e9919c56a73be85d13f351")}
    for platform,(artifact,count,sha) in fixed.items():
        rows=p["priorSelected"][platform]
        need(len(rows)==len(set(rows))==count and roster_sha(rows)==sha and p["priorEvidence"][platform]==artifact,"prior exact native roster drift")
    need(p["packagingExpected"]["nodeConfig"]>=8 and len(p["packagingExpected"]["pythonPolicy"])==3 and all(a>=b for a,b in zip(p["packagingExpected"]["pythonPolicy"],(3,6,5))),"missing packaging test roster")
    need(p["changedFrontendTests"] and p["changedFrontendTests"]==sorted(x for x in p["productChangedPaths"] if x.startswith("src/test/") and re.search(r"\.test\.tsx?$",x)),"missing changed frontend file roster")
    prior=p["retainedFrontendProof"]
    need(prior["run"]==52455675271 and prior["attempt"]==1 and prior["job"]==162272364079 and prior["source"]=="9d63cd12cd2d8d8f8b35efa56decf4ea68297fb5" and prior["sourceTree"]=="3329bfd4bf29cf069a1127a36227a7e2e5e132ac" and prior["product"]=="db5c3363593415af5084eb7e9160f27db152dc5f" and prior["productTree"]=="932832c3277b36a126312f4f17b7d2ef0078c11a","wrong prior actual frontend source")
    need(isinstance(prior["artifact"],int) and prior["artifact"]>0 and isinstance(prior["size"],int) and prior["size"]>0 and re.fullmatch("[0-9a-f]{64}",prior["sha256"]),"missing authenticated prior frontend raw archive")
    r=prior["receipt"]
    need(r["componentPassed"]>=6009 and r["componentSuitesPassed"]>=1274 and r["sdkPassed"]>=102 and r["packagingConfigPassed"]==8 and r["packagingPolicyPassed"]==14 and set(r["actualExits"])=={"sdkExit","componentExit","appTypeExit","testTypeExit","sdkTypeExit","packagingConfigExit","packagingPolicyExit"} and all(x==0 for x in r["actualExits"].values()) and r["changedFrontendTests"]==p["changedFrontendTests"] and r["applicationPackage"] is False and r["providerLaunch"] is False,"prior actual frontend proof incomplete")
    need(p["nativeOnlyDelta"]==["src-tauri/Cargo.toml","src-tauri/src/agent.rs","src-tauri/src/agent_control.rs"],"unreviewed change outside two native IPC files and test-only manifest")
    need(p["devManifestMove"]=={"priorProduct":"f6ba22dd6efee9b7e553c1e6a44cc7c0bcf91375","priorTree":"50de521ad0ebbf4c3cd37956e723bc352f4a06f5","oldBlob":"7de104ddd7931bacb7498cfa389fe3c99333a016","newBlob":"23ea0743b3ec9b6f7758e14d66e0b2b3fc07646e","lockBlob":"430fdd83159ea46a392586d8dc3e7900ea2e3b9e"},"wrong exact reviewed dev-only manifest move")
    mac=p["retainedNativeMac"];lin=p["retainedNativeLinux"]
    need(mac["run"]==52459194879 and mac["attempt"]==1 and mac["job"]==162283858823 and mac["source"]=="e7d23721fc9ceb49e00268c2601e1334009feea7" and mac["sourceTree"]=="338ed70f01bab27876295d443393ce3c1bf74378" and mac["artifact"]==18119988202 and mac["size"]==171573 and mac["sha256"]=="093b733cd5cf994fa0753ced0f35fa91af222808efa2d31e98de141c8c1636ba" and mac["passed"]==len(mac["selected"])==len(set(mac["selected"]))==590 and roster_sha(mac["selected"])=="ed7ba9d2688516d004a539551e232cfb65b4267bf5d22bb9846eef72c18c69f3" and set(p["priorSelected"]["macos-intel"])<=set(mac["selected"]) and all(sum(n.endswith("::"+x) for n in mac["selected"])==1 for x in p["mustRunCommon"]+p["mustRunMacosIntel"]) and mac["failed"]==mac["ignored"]==0,"prior actual Mac receipt differs")
    need(lin["run"]==52462601834 and lin["job"]==162295114372 and lin["source"]=="733ba0d326e6143ef252edbb59f1256a425e3ce2" and lin["tree"]=="bceaaa9018202b5df2f527527a7bd00687f817ad" and lin["parent"]==p["productParent"] and lin["artifact"]==18121056205 and lin["size"]==181400 and lin["sha256"]=="066742a28107089f569247f626dadaadf7282f39c81723a2ff3d0f4bae60585c" and lin["selected"]==626 and lin["compiled"]==5098 and lin["rosterSha256"]=="b98e4eb6a63b7cf5caf5eedb91d482277e629d4084668d48bbdd0e8695387e79","prior actual Linux receipt differs")
    need(p["reuseWindows"]=={"run":52465384414,"job":162304208686,"source":"51c9e3513a44b873dd179a6dafddf99f4f9e485c","tree":"27c3e3f8e7f39dfc78c5d86c2477381059e6e01a","product":"f7c9e501d2d8cf3caaa3145ad71871f920ef1016","image":"debug/deps/gitdesktop_lib-01f5bed8aa2d7838.exe","imageBytes":114528256,"imageSha256":"8be3cfad81b4a9e191601a16b7b6ad1f4d4ac3ab973281e0a08ebece5fd1d9df","artifact":18121403578,"artifactBytes":33722010,"artifactSha256":"05d3b9329229d0b55099425d59d577f0c39f78379918230ecaa2b6c041609918","rawArtifact":18120723938,"rawBytes":54773,"rawSha256":"0927d12c8508c7de24e1f1617ff661c3da7739c11d14d49f248dfebb3ec328f0"},"wrong exact authenticated compiled Windows image producer")
    need(p["priorLoaderFailure"]=={'run': 52467742685, 'job': 162312048033, 'source': '99860ce1e9acbc585cd1e9c663c89e6032129f4d', 'tree': '06ad15f47afb65342806be9f4e6dfb87ad118558', 'artifact': 18122222784, 'artifactBytes': 18945, 'artifactSha256': '36a302ee6fe0aa687c94a5766bfc0b692292b0db81599713136c4610cbc72b8b'} and p["externalManifestSha256"]=="9b815a8d4c30691d765464bb05d7f420bb469cb9cfcca8973832996eeab17b65","wrong exact prior loader failure or fixed sidecar identity")
    paths=p["productChangedPaths"]
    need(isinstance(paths,list) and paths and len(paths)==len(set(paths)) and roster_sha(paths)==p["productChangedPathsSha256"],"wrong reviewed product delta paths")
def validate_workflow(w,platforms):
    need(w.count("workflow_dispatch:")==1 and not any(x in w for x in ("  pull_request:","  schedule:","  push:","tauri build","pnpm build","cargo build","release:","windows-updater-driver","  worker-synthetic:")),"forbidden app/ordinary workflow route")
    need(set(re.findall(r"(?m)^  ([a-z-]+):$",w.split("jobs:\n",1)[1]))=={"scope","native","aggregate"},"wrong effective candidate job topology")
    for platform,runner in (("linux","ubuntu-24.04"),("windows","windows-2025"),("macos-intel","macos-26-intel")):
        need(w.count(f"          - os: {runner}\n            platform: {platform}")==int(platform in platforms),"wrong exact affected native host")
    need(not any(x in w for x in ("rustup toolchain install","Swatinem/rust-cache","cargo test","cargo build","Linux native Rust link","sudo apt-get")) and w.count("scripts/plugin-integrated-hosted-run.py reuse-fetch")==1 and w.count("scripts/plugin-integrated-hosted-run.py native-reuse")==1,"Windows-only authenticated image route must never compile")
    need(w.count("fail-fast: false")==1 and "scripts/plugin-integrated-hosted-run.py native-reuse" in w and 'scripts/plugin-integrated-hosted-run.py worker' not in w and "pnpm exec vitest run" not in w and "scripts/plugin-integrated-hosted-run.py frontend" not in w and "actions: read" in w and "GH_TOKEN: ${{ github.token }}" in w and "preview_worker_package.test.py" in w and "refactor-preview-config.test.mjs" in w,"wrong failure-only no-build native route")
    need('          test "$GATE" = success\n          test "$NATIVE" = success' in w,"aggregate can mask failure")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def api(path):
    need(path.startswith("/") and not path.startswith("//") and "\r" not in path and "\n" not in path,"wrong official GitHub API path")
    url="https://api.github.com/repos/flowforever/GitEverything"+path
    req=urllib.request.Request(url,headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"],"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"GitEverything-native-ipc-recovery"})
    with urllib.request.build_opener(NoRedirect).open(req,timeout=30) as response:
        raw=response.read(4*1024*1024+1);need(response.status==200 and len(raw)<=4*1024*1024,"GitHub result unavailable")
        return json.loads(raw)
def verify_prior_frontend(prior,request):
    run=request(f"/actions/runs/{prior['run']}")
    need(run.get("id")==prior["run"] and run.get("head_sha")==prior["source"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")=="test/plugin-integrated-full-software-source" and run.get("path")==".github/workflows/e2e-regression.yml" and run.get("run_attempt")==1 and run.get("status")=="completed","prior actual source CI run absent")
    job=request(f"/actions/jobs/{prior['job']}")
    need(job.get("id")==prior["job"] and job.get("name")=="frontend-sdk" and job.get("run_id")==prior["run"] and job.get("head_sha")==prior["source"] and job.get("status")=="completed" and job.get("conclusion")=="success" and job.get("steps") and all(x.get("status")=="completed" and x.get("conclusion") in ("success","skipped") for x in job["steps"]),"prior direct actual frontend job not successful")
    a=request(f"/actions/artifacts/{prior['artifact']}")
    need(a.get("id")==prior["artifact"] and a.get("name")==f"plugin-integrated-frontend-sdk-{prior['run']}-attempt-1" and a.get("size_in_bytes")==prior["size"] and a.get("digest")=="sha256:"+prior["sha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==prior["run"] and a.get("workflow_run",{}).get("head_sha")==prior["source"],"prior authenticated frontend archive identity differs")

def verify_manifest_move(old,new):
    a=tomllib.loads(old.decode("utf-8"));b=tomllib.loads(new.decode("utf-8"))
    key='cfg(target_os = "macos")'
    need(a["target"][key]["dev-dependencies"].pop("tauri")=={"version":"2","features":["test"]},"old exact Mac test feature missing")
    need(b.pop("dev-dependencies")=={"tauri":{"version":"2","features":["test"]}} and a==b,"normal dependencies or other manifest settings changed")
def verify_retained_native(p,platform,request):
    run=request(f"/actions/runs/{p['run']}")
    branch="test/plugin-integrated-full-source-native-recovery" if platform=="macos-intel" else "test/plugin-integrated-native-dev-linux-windows-recovery"
    need(run.get("id")==p["run"] and run.get("head_sha")==p["source"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")==branch and run.get("path")==".github/workflows/e2e-regression.yml" and run.get("run_attempt")==1 and run.get("status")=="completed","prior native exact source run absent")
    job=request(f"/actions/jobs/{p['job']}")
    need(job.get("id")==p["job"] and job.get("name")=="NON-ADMISSION integrated native Rust ("+platform+")" and job.get("run_id")==p["run"] and job.get("head_sha")==p["source"] and job.get("status")=="completed" and job.get("conclusion")=="success" and job.get("steps") and all(x.get("status")=="completed" and x.get("conclusion") in ("success","skipped") for x in job["steps"]),"prior direct native job not successful")
    a=request(f"/actions/artifacts/{p['artifact']}")
    need(a.get("id")==p["artifact"] and a.get("name")==f"plugin-integrated-native-{platform}-{p['run']}-attempt-1" and a.get("size_in_bytes")==p["size"] and a.get("digest")=="sha256:"+p["sha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==p["source"],"prior native authenticated artifact differs")
def verify_reuse_producer(p,request):
    run=request(f"/actions/runs/{p['run']}")
    need(run.get("id")==p["run"] and run.get("head_sha")==p["source"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")=="test/plugin-integrated-native-windows-runtime-recovery" and run.get("path")==".github/workflows/e2e-regression.yml" and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="failure","wrong actual failed preflight source run")
    job=request(f"/actions/jobs/{p['job']}")
    need(job.get("id")==p["job"] and job.get("name")=="NON-ADMISSION integrated native Rust (windows)" and job.get("run_id")==p["run"] and job.get("head_sha")==p["source"] and job.get("status")=="completed" and job.get("conclusion")=="failure" and job.get("steps") and len([x for x in job["steps"] if x.get("name")=="One Rust libtest compilation, actual full selected native contract roster" and x.get("status")=="completed" and x.get("conclusion")=="failure"])==1,"wrong exact failed preflight Windows job")
    for artifact,size,sha,name in ((p["artifact"],p["artifactBytes"],p["artifactSha256"],f"NONADMISSION-windows-compiled-libtest-reuse-{p['run']}-attempt-1"),(p["rawArtifact"],p["rawBytes"],p["rawSha256"],f"plugin-integrated-native-windows-{p['run']}-attempt-1")):
        a=request(f"/actions/artifacts/{artifact}")
        need(a.get("id")==artifact and a.get("name")==name and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+sha and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==p["source"],"prior exact image/raw artifact identity differs")
def verify_loader_failure(p,request):
    run=request(f"/actions/runs/{p['run']}")
    need(run.get("id")==p["run"] and run.get("head_sha")==p["source"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")=="test/plugin-integrated-native-windows-image-reuse" and run.get("path")==".github/workflows/e2e-regression.yml" and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="failure","wrong exact actual prior loader run")
    job=request(f"/actions/jobs/{p['job']}")
    need(job.get("id")==p["job"] and job.get("name")=="NON-ADMISSION integrated native Rust (windows)" and job.get("run_id")==p["run"] and job.get("head_sha")==p["source"] and job.get("status")=="completed" and job.get("conclusion")=="failure" and job.get("steps") and len([x for x in job["steps"] if x.get("name")=="Execute only authenticated prior compiled image, actual native selected roster" and x.get("status")=="completed" and x.get("conclusion")=="failure"])==1 and len([x for x in job["steps"] if x.get("name")=="Fetch exact authenticated previous test image and raw proof once" and x.get("status")=="completed" and x.get("conclusion")=="success"])==1,"wrong exact actual loader job or step")
    a=request(f"/actions/artifacts/{p['artifact']}")
    need(a.get("id")==p["artifact"] and a.get("name")==f"plugin-integrated-native-windows-{p['run']}-attempt-1" and a.get("size_in_bytes")==p["artifactBytes"] and a.get("digest")=="sha256:"+p["artifactSha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==p["source"],"prior exact loader failure artifact differs")
def canonical_bytes(path,raw,windows):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1 and path.resolve(strict=True)==path,"aliased reviewed source path")
    data=path.read_bytes()
    need(data==raw or (windows and b"\r" not in raw and data==raw.replace(b"\n",b"\r\n")),"reviewed worktree bytes not canonical")
    need(path.read_bytes()==data and path.lstat().st_mtime_ns==st.st_mtime_ns,"reviewed source changed during read")
def git(*a):return subprocess.check_output(["git","-C",str(ROOT),*a],timeout=45)
def source(phase,env):
    p=json.loads((ROOT/PLAN).read_text());validate_plan(p);validate_workflow((ROOT/WORKFLOW).read_text(),p["nativePlatforms"])
    def rev(*a):return git(*a).decode().strip()
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and rev("show","-s","--format=%P","HEAD")==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("rev-parse",p["oldProductSha"]+"^{tree}")==p["oldProductTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact integrated source parent/tree or dirty tracked source")
    git("merge-base","--is-ancestor",p["oldProductSha"],p["productParent"])
    changed=rev("diff","--name-only","--no-renames",p["productParent"],head).splitlines()
    need(len(changed)==len(set(changed)) and set(changed)==FILES,"unreviewed source or app change")
    product_changed=rev("diff","--name-only","--no-renames",p["oldProductSha"],p["productParent"]).splitlines()
    need(set(product_changed)==set(p["productChangedPaths"]) and roster_sha(product_changed)==p["productChangedPathsSha256"],"new product delta changed after review")
    for path in ("plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["oldProductSha"]+":"+path)==rev("rev-parse",p["productParent"]+":"+path),"standalone Worker Rust input changed; prior tests not reusable")
    prior=p["retainedFrontendProof"]
    need(rev("rev-parse",prior["source"]+"^{tree}")==prior["sourceTree"] and rev("show","-s","--format=%P",prior["source"])==prior["product"] and rev("rev-parse",prior["product"]+"^{tree}")==prior["productTree"],"prior frontend source ancestry differs")
    delta=rev("diff","--name-only","--no-renames",prior["product"],p["productParent"]).splitlines()
    need(delta==p["nativeOnlyDelta"],"frontend/SDK/packaging-policy inputs may have changed")
    dev=p["devManifestMove"]
    need(rev("rev-parse",dev["priorProduct"]+"^{tree}")==dev["priorTree"] and rev("show","-s","--format=%P",p["productParent"])==dev["priorProduct"] and rev("diff","--name-only","--no-renames",dev["priorProduct"],p["productParent"])=="src-tauri/Cargo.toml","wrong exact test-only recovery parent/delta")
    for commit,key in ((dev["priorProduct"],"oldBlob"),(p["productParent"],"newBlob")):
        need(rev("rev-parse",commit+":src-tauri/Cargo.toml")==dev[key] and rev("rev-parse",commit+":src-tauri/Cargo.lock")==dev["lockBlob"],"manifest or lock drift")
    old=git("cat-file","blob",dev["oldBlob"]);new=git("cat-file","blob",dev["newBlob"])
    verify_manifest_move(old,new)
    mac=p["retainedNativeMac"];lin=p["retainedNativeLinux"]
    need(rev("rev-parse",mac["source"]+"^{tree}")==mac["sourceTree"] and rev("show","-s","--format=%P",mac["source"])==dev["priorProduct"],"prior Mac source differs")
    need(rev("rev-parse",lin["source"]+"^{tree}")==lin["tree"] and rev("show","-s","--format=%P",lin["source"])==p["productParent"],"prior Linux source differs")
    reuse=p["reuseWindows"]
    need(rev("rev-parse",reuse["source"]+"^{tree}")==reuse["tree"] and rev("show","-s","--format=%P",reuse["source"])==p["productParent"],"previous compiled image source ancestry differs")
    old_loader=p["priorLoaderFailure"];need(rev("rev-parse",old_loader["source"]+"^{tree}")==old_loader["tree"] and rev("show","-s","--format=%P",old_loader["source"])==p["productParent"],"prior loader-failure source ancestry differs")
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
        verify_prior_frontend(p["retainedFrontendProof"],api)
        verify_retained_native(p["retainedNativeMac"],"macos-intel",api)
        verify_retained_native(p["retainedNativeLinux"],"linux",api)
        verify_reuse_producer(p["reuseWindows"],api)
        verify_loader_failure(p["priorLoaderFailure"],api)
        with pathlib.Path(env["GITHUB_OUTPUT"]).open("a",encoding="utf-8",newline="\n") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    return {"sourceSha":head,"sourceTree":tree,"integratedParent":p["productParent"],"integratedParentTree":p["productTree"],"oldProductSha":p["oldProductSha"],"oldProductTree":p["oldProductTree"],"scope":p["scope"],"priorNativeRun":p["priorNativeRun"],"priorNativeSource":p["priorNativeSource"],"newTestMandatory":p["newTestMandatory"],"retainedFrontendProof":p["retainedFrontendProof"],"retainedNativeMac":p["retainedNativeMac"],"retainedNativeLinux":p["retainedNativeLinux"],"fullSourceGate":False,"reuseWindows":p["reuseWindows"],"priorLoaderFailure":p["priorLoaderFailure"],"externalManifestSha256":p["externalManifestSha256"],"cargoCompile":False,"devManifestMove":p["devManifestMove"],"frontendReexecuted":False,"productionAppBuild":False,"releasePackaging":False,"providerAuthority":False,"caseAdmission":False}
def main():
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact gate phase")
    print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
if __name__=="__main__":main()
