"""Exact manual signed branch-protection lane; never merge this workflow."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="f39151bc84371196bb53b79e520cf946179209c9"
TREE="4eb9b9804b86354eb9a4747a32ecf23e16e15a8f"
CORRECTION="50ff3f1839bf4a8063ff54fd023bdbbe426a752f"
CORRECTION_TREE="a111ae8794ffcdbe7d0289e395af0406f7466e95"
DIAGNOSTIC_PARENT="065718997375fc235a84505fce8d94bf24381d2d"
DIAGNOSTIC_PARENT_TREE="35e3bbbe15850a7beab8f56a74aabd623ed73076"
DIAGNOSTIC_PARENT_PINS={"scripts/e2e-packaged-linux-branch-complete.py":"d6811b9c1621dbd412c0c285c2649ecc668b5a72","scripts/e2e-packaged-linux-branch-complete.test.py":"9a868af7543efddd65c1966ba74e026e038d6c9a","scripts/e2e-packaged-linux-branch-complete-scope.py":"546725047cfe86ba971e44aaa0d0abf79104d03b"}
CORRECTION_PINS={"scripts/e2e-packaged-linux-branch-complete.py":"e5dbc6245885204cf0177678daf6c7b7be2dfee8","scripts/e2e-packaged-linux-branch-complete.test.py":"2d5e77b4d77ed82a9bdda9209d8601f7bcf3e798","scripts/e2e-packaged-linux-branch-complete-scope.py":"31172d985a3611baa865488c5c253d1cfdc2588c"}
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520"
FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
GUARD="scripts/e2e-packaged-linux-branch-complete-scope.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
LAUNCHER="scripts/e2e-packaged-linux-ui.sh"
PINS={".github/workflows/e2e-regression.yml":"eb681451fee9123af8921365a162bc77c849cd93","scripts/e2e-packaged-linux-ui.sh":"8f481d11acbe85e513e4f0dc5288b21d3e8f08a8","scripts/e2e-packaged-linux-branch-complete.py":"2609fa86a1e9c35fe6932db7f25deb8cbf75a54e","scripts/e2e-packaged-linux-branch-complete.test.py":"e7b7af280a1d02d059d5a59ee00860a5146610f9"}
UNCHANGED={"test/e2e/packaged/fork-updater-public-key.b64":"68e4d0d14c4ab7de69fcca8db7fc6f17d3695b1e","scripts/e2e-packaged-ax-core.py":"ef6bf2d26424c956ef14443fff88dffcc7f2565d","scripts/e2e-packaged-linux-git-case.py":"d8e85f860a35b8ea20200de8531a80ed1930a4e3","scripts/e2e-packaged-diff-ax.py":"42355c3757aef8dba8f672ee516f2e0963a8f389","scripts/e2e-packaged-diff-external.py":"014804278747ce1d1cca729d831bf7d732879efa","scripts/e2e-packaged-ui-driver.py":"7c5e187ce477423916306d8e7ff671969c6daa65","scripts/e2e-packaged-pilot-dispatch.py":"19f8c9f526f41998347e237869696be990ea2b95","scripts/e2e-packaged-pilot-artifacts.py":"62dc195945a33b1e1615520fff7323bf6e59bb33","test/e2e/packaged/Dockerfile":"3b9d255c2067debbd54d608b936f298adc7ca473","test/e2e/packaged/releases.json":"c725fcdb6865e2e409dff6d20eaa21bb673b7ebf","test/e2e/catalog/cases.json":"c11c537cc1333fdee7203f2afdfd5ff7039f5edc"}
FROZEN_PINS={"src/features/repository/RepoHeader.tsx":"fbe10f4f55041962bc9a2c6ac590a4dd561ea803","src/features/repository/RepoWorktreeMenu.tsx":"38d76d6456d05c88a5f940eb0105443cc85419b8","src/components/workspace-toolbar.tsx":"ef31484932428a73b0a000d4957ad7300ecbda08","src/components/ui/checkbox.tsx":"833dc156d91356fd131710adb853f110aab96e9f","src/features/repository/BranchSwitcher.tsx":"1bb6f5fcce953b6acba460aa0e973cbfd8db8b7a","src/features/repository/SwitchWithChangesDialog.tsx":"cb511b7c37cd27ab7da41de4c77eee32f1d4baa7","src/features/history/HistoryPanel.tsx":"7db69ac9288303fb84f87258fca3c5b93e4805d8","src/features/history/commit-confirms.ts":"6bb19ada48dfdfe4fee7893172b33552cabec70d","src/components/relative-time.tsx":"9a4837feacf8e062bc0379ff158aefcd0e10f3e7","src/features/repository/RepoWorkbenchTabs.tsx":"92313629bb502e0db63cf9fa145961af6c977445","src/lib/time.ts":"0e23a44c7980263562f5b1d474e1c274b76534b9","src/components/disabled-reason-button.tsx":"29ec7391df1c6320ad7830a6a6c6dffa32942421"}
FILES=set(PINS)|{GUARD}
CHANGES=[["Exact reviewed Linux Agent Session scenario scope","Exact reviewed Linux whole branch candidate scope",1],["scripts/e2e-packaged-linux-agent-session-scope.py","scripts/e2e-packaged-linux-branch-complete-scope.py",2],["Local signed Linux Agent Session guard (UT only)","Local complete branch evidence guard (UT only)",1],["scripts/e2e-packaged-linux-agent-session.test.py","scripts/e2e-packaged-linux-branch-complete.test.py",1],["scenario: core-agent-session, caseFile: e2e-packaged-linux-agent-session.py, axScenario: core-agent-session","scenario: GE-GIT-003, caseFile: e2e-packaged-linux-branch-complete.py, axScenario: core-branch",1],["Recheck exact reviewed Linux Agent Session checkout before consumer","Recheck exact reviewed Linux whole branch candidate before consumer",1],["            -v \"$GITHUB_WORKSPACE/scripts/e2e-packaged-ai-provider.py:/ai-provider.py:ro\" \\\n","",1],["            -v \"$GITHUB_WORKSPACE/scripts/e2e-packaged-linux-git-case.py:/git-case.py:ro\" \\\n            ge-e2e-package-linux bash /test.sh\n","            -v \"$GITHUB_WORKSPACE/scripts/e2e-packaged-linux-git-case.py:/git-case.py:ro\" \\\n            ge-e2e-package-linux bash /test.sh\n      - name: Replay complete branch protection candidate from raw signed native evidence\n        run: python -B scripts/e2e-packaged-linux-branch-complete.py --validate-evidence \"$GE_E2E_OUTPUT_DIR\" > \"$GE_E2E_OUTPUT_DIR/signed-branch-complete-replay.json\"\n",1]]
LAUNCH_CHANGE=["    core-worktree) test \"$GE_UI_CASE\" = GE-WT-001 ;;","    core-worktree) test \"$GE_UI_CASE\" = GE-WT-001 ;;\n    core-branch) test \"$GE_UI_CASE\" = GE-GIT-003 ;;",1]
def need(v,msg):
    if not v:raise ValueError(msg)
def blob_hash(b):return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def expected_workflow(old):
    need(blob_hash(old.encode())=="d1e8904559bd0115409bd157900c6f084b245023","wrong exact original workflow")
    for a,b,n in CHANGES:
        need(old.count(a)==n,"unexpected exact workflow replacement")
        old=old.replace(a,b)
    return old
def expected_launcher(old):
    need(blob_hash(old.encode())=="9804a89ce6bd3abd239da7a6950d28ace80bcc4c","wrong exact original launcher")
    a,b,n=LAUNCH_CHANGE;need(old.count(a)==n,"unexpected exact launcher mapping")
    return old.replace(a,b)
def verify(root,env):
    def raw(*a):return subprocess.check_output(["git","-C",str(root),*a],timeout=45)
    def git(*a):return raw(*a).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    ctx=m.exact_dispatch(json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text()),env)
    need(git("rev-parse","HEAD")==ctx["source"] and git("rev-parse",BASE+"^{tree}")==TREE and git("show","-s","--format=%P","HEAD")==DIAGNOSTIC_PARENT and git("rev-parse",DIAGNOSTIC_PARENT+"^{tree}")==DIAGNOSTIC_PARENT_TREE and git("show","-s","--format=%P",DIAGNOSTIC_PARENT)==CORRECTION and git("rev-parse",CORRECTION+"^{tree}")==CORRECTION_TREE and git("show","-s","--format=%P",CORRECTION)==BASE and git("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE and not git("status","--porcelain","--untracked-files=no"),"wrong exact single-parent/frozen checkout")
    paths=git("diff","--no-renames","--name-only",BASE,"HEAD").splitlines();need(len(paths)==len(FILES) and set(paths)==FILES,"foreign test-only change")
    git("diff","--check",BASE,"HEAD")
    delta=git("diff","--no-renames","--name-only",DIAGNOSTIC_PARENT,"HEAD").splitlines();need(len(delta)==len(DIAGNOSTIC_PARENT_PINS) and set(delta)==set(DIAGNOSTIC_PARENT_PINS),"foreign diagnostic scope")
    earlier=git("diff","--no-renames","--name-only",CORRECTION,DIAGNOSTIC_PARENT).splitlines();need(len(earlier)==len(CORRECTION_PINS) and set(earlier)==set(CORRECTION_PINS),"foreign earlier correction scope")
    for p,h in DIAGNOSTIC_PARENT_PINS.items():need(blob_hash(raw("cat-file","blob",DIAGNOSTIC_PARENT+":"+p))==h,"wrong exact actual #299 source "+p)
    for p,h in CORRECTION_PINS.items():need(blob_hash(raw("cat-file","blob",CORRECTION+":"+p))==h,"wrong actual prior correction source "+p)
    for p,h in {**PINS,**UNCHANGED,**FROZEN_PINS}.items():
        canonical=raw("cat-file","blob","HEAD:"+p);path=root/p
        need(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink() and blob_hash(canonical)==h and path.read_bytes()==canonical,"exact tested source changed: "+p)
        if p in FROZEN_PINS:need(raw("cat-file","blob",FROZEN+":"+p)==canonical,"frozen release source discrepancy: "+p)
    p=root/GUARD;need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and p.read_bytes()==raw("cat-file","blob","HEAD:"+GUARD),"wrong exact guard bytes")
    for p,fn in ((WORKFLOW,expected_workflow),(LAUNCHER,expected_launcher)):
        need(raw("cat-file","blob","HEAD:"+p).decode()==fn(raw("cat-file","blob",BASE+":"+p).decode()),"foreign workflow/launcher scope")
    cat=json.loads((root/"test/e2e/catalog/cases.json").read_text());row=next(x for x in cat["cases"] if x["id"]=="GE-GIT-003")
    need(row["journey"]=="Checkout/branch switch/dirty/detached：保护未提交变更，取消无写入" and "native" in row["required_levels"] and "linux" in row["platforms"] and cat["baseline"]["merged_sha"]==FROZEN,"wrong exact frozen catalog")
    return {"sourceSha":ctx["source"],"sourceTree":git("rev-parse","HEAD^{tree}"),"parent":DIAGNOSTIC_PARENT,"parentTree":DIAGNOSTIC_PARENT_TREE,"originalParent":BASE,"originalParentTree":TREE,"scenario":"linux/GE-GIT-003","wholeAcceptanceCandidate":False,"diagnosticOnly":True,"branchInputIssued":False,"caseAdmitted":False,"productBuild":False,"realProvider":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
