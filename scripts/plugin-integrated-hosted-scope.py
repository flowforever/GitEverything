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
def roster_sha(rows):
    return hashlib.sha256(("\n".join(sorted(rows))+"\n").encode()).hexdigest()
def validate_plan(p):
    for k in ("productParent","productTree"):need(re.fullmatch("[0-9a-f]{40}",p.get(k,"")) is not None,"final integrated source pin missing")
    need(p["schemaVersion"]==6 and p["branch"]=="test/plugin-integrated-full-software-source" and p["profile"]=="refactor-baseline" and p["rust"]=="1.98.0","wrong dedicated source profile")
    need(p["oldProductSha"]=="a2843b71574b715a4d2bcec425f0d2eeeeb2ce33" and p["oldProductTree"]=="39ca9cf572173c7e79bd558716a46cee09919193","wrong prior integrated source")
    need(p["nativePlatforms"]==["linux","windows","macos-intel"] and p["testPrefixes"]==["extensions::","diagnostics::tests::","agent::tests::","agent::child_env_tests::","agent::agent_control::tests::","agent::codex_live::tests::","state::","git::status::tests::"] and p["runWorkerSynthetic"] is False and p["exactExtraTests"]==["agent_progress::tests::external_harness_snapshot_correlates_only_same_checkout_metadata","agent_progress::tests::external_harness_git_output_bounded_before_allocation"],"wrong complete software source cohort")
    need(p["priorNativeRun"]==52447310176 and p["priorNativeSource"]=="18fef51d99671d5247231e7b2e5d63db352dc565" and p["priorNativeTree"]=="064dd5561b6374b27a61f79c93055902f2507bbd","wrong prior native evidence")
    need(all(p[k] is False for k in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission")),"wrong product authority")
    need(set(p["files"])==FILES-{PLAN} and all(re.fullmatch("[0-9a-f]{64}",x) for x in p["files"].values()),"wrong exact workflow source pins")
    for k in ("helperOnly","mustRunCommon","mustRunLinux","mustRunWindows","mustRunMacosIntel"):
        rows=p[k];need(isinstance(rows,list) and len(rows)==len(set(rows)) and all(re.fullmatch("[A-Za-z0-9_:]+",x) for x in rows),"invalid mandatory test roster")
    need(set(p["newTestMandatory"])=={"common","linux","windows","macos-intel"} and p["newTestMandatory"]["common"] and set(p["newTestMandatory"]["common"])<=set(p["mustRunCommon"]),"missing authored common tests")
    for platform,key in (("linux","mustRunLinux"),("windows","mustRunWindows"),("macos-intel","mustRunMacosIntel")):
        need(set(p["newTestMandatory"][platform])<=set(p[key]),"missing authored platform tests")
    need(set(p["priorSelected"])==set(p["nativePlatforms"]) and set(p["priorEvidence"])==set(p["nativePlatforms"]),"missing exact prior native roster")
    fixed={"linux":(18113647752,304,"63cc6bd6ae1ddaedddc0f8e7e86ada13c5ea59b1d953fec76231427820767698"),
           "windows":(18114950287,262,"a754760f05faf992cf95eff96fd42bcc6944cf7fe11dffe100627c1c65335dad"),
           "macos-intel":(18115142517,267,"fbe0300cbb0c0dbbb253e3d5a9d3b4981b3be9e794e9919c56a73be85d13f351")}
    for platform,(artifact,count,sha) in fixed.items():
        rows=p["priorSelected"][platform]
        need(len(rows)==len(set(rows))==count and roster_sha(rows)==sha and p["priorEvidence"][platform]==artifact,"prior exact native roster drift")
    need(p["packagingExpected"]["nodeConfig"]>=8 and len(p["packagingExpected"]["pythonPolicy"])==3 and all(a>=b for a,b in zip(p["packagingExpected"]["pythonPolicy"],(3,6,5))),"missing packaging test roster")
    need(p["changedFrontendTests"] and p["changedFrontendTests"]==sorted(x for x in p["productChangedPaths"] if x.startswith("src/test/") and re.search(r"\.test\.tsx?$",x)),"missing changed frontend file roster")
    paths=p["productChangedPaths"]
    need(isinstance(paths,list) and paths and len(paths)==len(set(paths)) and roster_sha(paths)==p["productChangedPathsSha256"],"wrong reviewed product delta paths")
def validate_workflow(w):
    need(w.count("workflow_dispatch:")==1 and not any(x in w for x in ("  pull_request:","  schedule:","  push:","tauri build","pnpm build","cargo build","release:","windows-updater-driver","  worker-synthetic:")),"forbidden app/ordinary workflow route")
    need(set(re.findall(r"(?m)^  ([a-z-]+):$",w.split("jobs:\n",1)[1]))=={"scope","native","frontend-sdk","aggregate"},"wrong effective candidate job topology")
    for platform,runner in (("linux","ubuntu-24.04"),("windows","windows-2025"),("macos-intel","macos-26-intel")):
        need(w.count(f"          - os: {runner}\n            platform: {platform}")==1,"wrong full software native host")
    need(w.count("fail-fast: false")==1 and "scripts/plugin-integrated-hosted-run.py native" in w and 'scripts/plugin-integrated-hosted-run.py worker' not in w and "pnpm exec vitest run" in w and "scripts/plugin-integrated-hosted-run.py frontend" in w and "plugin-host/ci/preview_worker_linux_static.test.py" in w and ".github/scripts/refactor-preview-config.test.mjs" in w,"wrong no-package regression topology")
    need('          test "$GATE" = success\n          test "$NATIVE" = success\n          test "$FRONTEND" = success' in w and all('          test "$'+x+'" = 0' in w for x in ("s","v","a","t","k","g","p")),"aggregate or frontend exit can mask failure")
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
    need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and rev("show","-s","--format=%P","HEAD")==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("rev-parse",p["oldProductSha"]+"^{tree}")==p["oldProductTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact integrated source parent/tree or dirty tracked source")
    git("merge-base","--is-ancestor",p["oldProductSha"],p["productParent"])
    changed=rev("diff","--name-only","--no-renames",p["productParent"],head).splitlines()
    need(len(changed)==len(set(changed)) and set(changed)==FILES,"unreviewed source or app change")
    product_changed=rev("diff","--name-only","--no-renames",p["oldProductSha"],p["productParent"]).splitlines()
    need(set(product_changed)==set(p["productChangedPaths"]) and roster_sha(product_changed)==p["productChangedPathsSha256"],"new product delta changed after review")
    for path in ("plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["oldProductSha"]+":"+path)==rev("rev-parse",p["productParent"]+":"+path),"standalone Worker Rust input changed; prior tests not reusable")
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
    return {"sourceSha":head,"sourceTree":tree,"integratedParent":p["productParent"],"integratedParentTree":p["productTree"],"oldProductSha":p["oldProductSha"],"oldProductTree":p["oldProductTree"],"scope":p["scope"],"priorNativeRun":p["priorNativeRun"],"priorNativeSource":p["priorNativeSource"],"newTestMandatory":p["newTestMandatory"],"productionAppBuild":False,"releasePackaging":False,"providerAuthority":False,"caseAdmission":False}
def main():
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact gate phase")
    print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
if __name__=="__main__":main()
