"""Exact coordinated frozen instrumented native candidate matrix.
No new product build, native coverage admission, signed-package or physical claim.
"""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/coordinated-remaining-native.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
PARENT="7b17ef80a6d896cc3260eda14dc64cc16c3ae723"
PARENT_TREE="0d24747161e6b8207b25c1c466a9c5628ccba74e"
RETRY_PARENT="8293521f41191dad54faecc152bf8aa1d4967093"
RETRY_TREE="61ed97825fc8ce1e0a90ad80a434b1101210e5f9"
RETRY_PARENT_GUARD="3812501b28f8b14e50d9cb89b589eb15d94cee55"
RETRY_JOBS=1
LEDGER_MASTER="0239ca0ae7d945330c0ec2f26d6e601eda1e831b"
CATALOG="test/e2e/catalog/cases.json"
LEDGER="test/e2e/catalog/historical-native.json"
CATALOG_BLOB="a285c8641811859276d3b2496a2cd0fb0ca510f4"
LEDGER_BLOB="823ab9a526bb397812a5bf9a17fe854ad5eb39b3"
GUARD="scripts/e2e-native-coordinated-matrix.py"
PINS={"scripts/e2e-native-macos.mjs":"5887677fa742a05396b42b15a56151d61961ea4efc50bdc4b4631f3d93b2fdb5","scripts/e2e-native-frozen-desktop.py":"2584a36fd5e93a8d20dbf3b4995964daf9c8145084ebf3861bf22cba70b3dfea","scripts/e2e-native-windows.mjs":"dd9c3c126bee772d629f42ed21605e45db29813159a46e54a4b6543503319849","scripts/e2e-native-windows-frozen.ps1":"3b7fcca4f5ed94a1acd2e545d6eb4d2e71d35f7c581518e1285d8b1c3aa507d8","scripts/e2e-native-macos-frozen.sh":"fa952ed2bc1e4fb3f80d12a148e207bc2ac10a30f810dd020b9fbfa44675f49b","scripts/e2e-native-tools-local-task.mjs":"fa1138118f7995e3492e8b1c3ff516c0be496dfeb62dca02de61b6a79f148eed",".github/workflows/e2e-regression.yml":"d473f4d2042f012389ac7399ba74edd792a3c84d156fcde523f5acfef4bbfb90","scripts/e2e-native-frozen-reuse.test.py":"fe70d7e5f57c41b5e2f29ec2afd6379bb7ab96155daa7e1a54669c648e3070eb","test/e2e/native/coordinated-remaining-native.json":"608180a9a2d1b57b6157aafa5c2e8669c905a2f765e8f1fc691fe9514e5feaf6","scripts/e2e-native-frozen-reuse.py":"384c40c9082c5487b6ce67b1d0b43cf9b021f2b12cc4e0514aafb9bef4c24bc7","scripts/e2e-native-desktop-frozen-proof.mjs":"5ae47f49c9c751751abfd4f468f40b6977165608013062e90bf223e7e1c28f39","scripts/e2e-native-frozen-desktop.test.py":"abb9979fdd53a61ba8cefa2eccef1555e2f715c79c3b5ed90a4666788381834c","scripts/e2e-native-diagnostics-privacy.test.mjs":"729565e15adb2e1309c026aad76f0cd023e1a12b882d9150a2ae34c87bd4f30f"}
PLATFORMS={"Linux":"linux","Windows":"windows","macOS":"macos"}
JOB={"linux":"native-functional","windows":"desktop-functional-windows","macos":"desktop-functional-macos"}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def job(text,name):
    marker="  "+name+":\n";need(text.count(marker)==1,"ambiguous exact workflow job "+name)
    body=text.split(marker,1)[1]
    return re.split(r"(?m)^  [a-z-]+:\n",body,1)[0]
def matrix_rows(body):
    section=body.split("      matrix:\n",1)[1].split("    env:\n",1)[0]
    declared=re.findall(r"(?m)^        scenario: \[([^\n]+)\]$",section);need(len(declared)==1,"wrong exact base scenario axis")
    allrows=declared[0].split(", ");need(len(allrows)==len(set(allrows)),"duplicate declared matrix scenario")
    excluded=re.findall(r"(?m)^          - scenario: ([a-z-]+)$",section.split("        include:\n",1)[0])
    need(len(excluded)==len(set(excluded)) and set(excluded)<=set(allrows),"wrong exclusion roster")
    rows=[x for x in allrows if x not in excluded]
    include=section.split("        include:\n",1)
    if len(include)==2:
        entries=re.findall(r"(?m)^          - scenario: ([a-z-]+)\n            mode: ([a-z]+)$",include[1])
        need(len(entries)==include[1].count("          - scenario: ") and all(s=="desktop-app-profile-batch" and s in excluded and m in {"missing","empty","mixed","damage"} for s,m in entries),"wrong exact profile mode rows")
        rows.extend(s+":"+m for s,m in entries)
    need(len(rows)==len(set(rows)) and len(rows)>0,"duplicate or empty active matrix")
    return sorted(rows)
def validate_plan(plan,catalog=None,ledger=None):
    need(plan["schemaVersion"]==1 and plan["caseAdmission"] is False and plan["noProductBuild"] is True and plan["noReuseOfCaseResults"] is True and plan["productionRelease"]["signedCoreSeparate"] is True,"candidate scope changed")
    need(plan["frozenCandidateParent"]=={"sha":PARENT,"tree":PARENT_TREE},"wrong frozen source")
    need(plan["masterLedger"]=={"sourceSha":LEDGER_MASTER,"catalogBlob":CATALOG_BLOB,"ledgerBlob":LEDGER_BLOB,"requiredNative":96,"canonicalAccepted":3,"historicalAccepted":28,"remaining":65},"wrong accepted baseline roster")
    rows=plan["cells"];keys=[(r["id"],r["platform"]) for r in rows]
    need(len(keys)==len(set(keys))==65 and all(re.fullmatch(r"GE-[A-Z]+-\d{3}",x[0]) and x[1] in JOB for x in keys),"wrong exact remaining native cell roster")
    need([sum(x[1]==p for x in keys) for p in JOB]==[18,21,26],"wrong native platform counts")
    need(sum(bool(r["scenarioCandidates"]) for r in rows)==32 and sum(not r["scenarioCandidates"] for r in rows)==33,"wrong candidate/blocked roster")
    for p,count in zip(JOB,(20,8,18)):
        mapped={s for r in rows if r["platform"]==p for s in r["scenarioCandidates"]}
        active=plan["scenarioJobs"][p]
        need(len(active)==len(set(active))==count and mapped==set(active),"unmapped or missing candidate scenario")
    for r in rows:
        need(r["status"]==("candidate-not-admitted" if r["scenarioCandidates"] else "blocked-no-full-native-driver") and isinstance(r["reason"],str) and len(r["reason"])>=25,"missing honest case scope")
    if catalog is not None:
        cs=catalog["cases"];baseline=catalog["baseline"]["merged_sha"];universe={(c["id"],x["platform"]) for c in cs if c["scope"]=="existing-product" for x in c["required_matrix"] if x["level"]=="native"}
        canon={(c["id"],x["platform"]) for c in cs for x in c["verified_results"] if x["level"]=="native" and x["conclusion"]=="passed" and x["source_sha"]==baseline}
        historical={(x["id"],x["platform"]) for x in ledger["verifiedResults"] if x["conclusion"]=="passed" and x["scope"]=="historical-native-instrumented-functional"}
        need(len(universe)==96 and len(canon)==3 and len(historical)==28 and not canon&historical and canon|historical<=universe and set(keys)==universe-canon-historical,"actual merged historical/canonical roster differs")
def validate_workflow(text,plan):
    need("  pull_request:" not in text and "  schedule:" not in text and "  baseline-readiness:" not in text and "continue-on-error:" not in text and "signed-package-consumer-" not in text and text.count("workflow_dispatch:")==1,"not dedicated manual candidate workflow")
    need("description: daily = coordinated frozen native candidate journeys; no application builds" in text,"wrong coordinated dispatch profile")
    for p in JOB:
        b=job(text,JOB[p]);need(matrix_rows(b)==(["desktop-diagnostics"] if p=="macos" else plan["scenarioJobs"][p]),"wrong exact coordinated matrix "+p)
        need("fail-fast: false" in b and "actions: read" in b and "scripts/e2e-native-coordinated-matrix.py row" in b and "tauri build" not in b and "pnpm build" not in b and "cargo install" not in b,"consumer build or disabled matrix")
        if p=="macos":
            need("if: ${{ false" not in b and 'if test "$GE_FROZEN_DESKTOP_SCENARIO" = desktop-diagnostics || test "$GE_FROZEN_DESKTOP_SCENARIO" = desktop-diagnostics-export; then export GE_E2E_DESKTOP_DIAGNOSTIC_GUARD=required;' in b,"wrong exact Mac diagnostic guard")
            need(b.count("scripts/e2e-native-coordinated-matrix.py row")==2 and b.index("Exact read-only retry scope before fixture tests or acquisition")<b.index("Local desktop fixture guards")<b.index("Independently authenticate exact current or pinned historical raw build artifact"),"exact preflight must precede acquisition")
        else:
            need(b.count("    if: ${{ false && ")==1,"non-Mac candidate replay enabled")
        if p=="linux":
            need("e2e-native-frozen-reuse.py fetch" in b and "bash scripts/e2e-native-linux-frozen.sh" in b and "max-parallel: 41" in b,"wrong Linux immutable consumer")
        else:
            producer=job(text,"desktop-build-"+p)
            need("if: ${{ false && needs.scope.outputs."+p+"_build == 'true' }}" in producer and "needs.scope.outputs."+p+"_build == 'false'" in b and "desktop-build-"+p+".result == 'skipped'" in b and "e2e-native-frozen-desktop.py fetch "+p in b,"desktop producer not explicitly disabled")
        need("if: always()" in b and "if-no-files-found: error" in b,"raw candidate artifact missing")
    need("if: ${{ false &&" in job(text,"receipt"),"unrelated receipt route active")
def git(*a):return subprocess.check_output(["git","-C",str(ROOT),*a],timeout=45)
def actual_source():
    plan=json.loads((ROOT/PLAN).read_text());validate_plan(plan)
    text=(ROOT/WORKFLOW).read_text();validate_workflow(text,plan)
    def rev(*a):return git(*a).decode().strip()
    need(rev("rev-parse","HEAD")==os.environ.get("GITHUB_SHA")==os.environ.get("GITHUB_WORKFLOW_SHA") and rev("show","-s","--format=%P","HEAD")==RETRY_PARENT and rev("rev-parse",RETRY_PARENT+"^{tree}")==RETRY_TREE and rev("show","-s","--format=%P",RETRY_PARENT)==PARENT and rev("rev-parse",PARENT+"^{tree}")==PARENT_TREE and rev("rev-parse",RETRY_PARENT+":"+GUARD)==RETRY_PARENT_GUARD and not rev("status","--porcelain","--untracked-files=all"),"wrong current exact source/parent or dirty tracked source")
    retry_delta=rev("diff","--name-only","--no-renames",RETRY_PARENT,"HEAD").splitlines()
    need(len(retry_delta)==len(set(retry_delta)) and set(retry_delta)=={'.github/workflows/e2e-regression.yml','scripts/e2e-native-coordinated-matrix.py','scripts/e2e-native-desktop-frozen-proof.mjs','scripts/e2e-native-diagnostics-privacy.test.mjs','scripts/e2e-native-frozen-desktop.py','scripts/e2e-native-frozen-desktop.test.py','scripts/e2e-native-frozen-reuse.py','scripts/e2e-native-frozen-reuse.test.py','scripts/e2e-native-macos-frozen.sh'},"unexpected retry-only delta")
    changed=rev("diff","--name-only","--no-renames",PARENT,"HEAD").splitlines()
    need(len(changed)==len(set(changed)) and set(changed)==set(PINS)|{GUARD},"unexpected coordinated candidate changes")
    git("diff","--check",PARENT,"HEAD")
    for name,digest in PINS.items():
        p=ROOT/name;raw=git("cat-file","blob","HEAD:"+name)
        need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and p.read_bytes()==raw and hashlib.sha256(raw).hexdigest()==digest,"wrong reviewed source "+name)
    need(rev("rev-parse",LEDGER_MASTER+":"+CATALOG)==CATALOG_BLOB and rev("rev-parse",LEDGER_MASTER+":"+LEDGER)==LEDGER_BLOB,"exact prior merged ledger unavailable")
    validate_plan(plan,json.loads(git("cat-file","blob",LEDGER_MASTER+":"+CATALOG)),json.loads(git("cat-file","blob",LEDGER_MASTER+":"+LEDGER)))
    pins=json.loads((ROOT/"test/e2e/native/frozen-desktop-build-pins.json").read_text())
    need(pins["windows"]["mode"]==pins["macos"]["mode"]=="reuse" and pins["windows"]["artifactId"]==17978790862 and pins["macos"]["artifactId"]==17978399962,"exact immutable desktop producers required")
    need(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and os.environ.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and os.environ.get("GITHUB_REF")=="refs/heads/test/e2e-native-functional-frozen-macos-diagnostics-retry","wrong dedicated actual runner")
    event=json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_text());need(event.get("inputs")=={"profile":"daily"},"wrong manual profile")
    return plan
def main():
    need(sys.argv[1:] in (["scope"],["row"]),"exact guard phase required")
    plan=actual_source();platform=PLATFORMS.get(os.environ.get("RUNNER_OS"));need(platform in JOB,"wrong native OS")
    if sys.argv[1]=="scope":
        need(platform=="linux" and not os.environ.get("GE_NATIVE_SCENARIO") and not os.environ.get("GE_FROZEN_DESKTOP_SCENARIO"),"wrong matrix scope gate")
    else:
        need(platform=="macos" and not os.environ.get("GE_NATIVE_SCENARIO") and not os.environ.get("GE_APP_PROFILE_MODE") and os.environ.get("GE_FROZEN_DESKTOP_SCENARIO")=="desktop-diagnostics" and "desktop-diagnostics" in plan["scenarioJobs"]["macos"],"only exact failed Mac diagnostics row allowed")
    print(json.dumps({"phase":sys.argv[1],"candidateJobs":RETRY_JOBS,"originalCandidateJobs":46,"originalRun":52445287496,"remainingNativeCells":65,"candidateMappedCells":32,"blockedCells":33,"caseAdmitted":False,"productBuild":False}))
if __name__=="__main__":main()
