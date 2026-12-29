"""Read-only Git oracle for an isolated released Windows index/commit journey.

No git mutation, checkout creation, network, app start or acceptance here.
The only fixture mutations during the native journey must be UI actions.
"""
import hashlib,importlib.util,json,os,pathlib,re,shutil,subprocess,sys
P=pathlib.Path
spec=importlib.util.spec_from_file_location("restartproof",P(__file__).with_name("e2e-signed-winmac-open-restart-proof.py"))
restartproof=importlib.util.module_from_spec(spec);spec.loader.exec_module(restartproof)
FILE="e2e-file.txt";BASE=b"base\n";CHANGED=b"base\nchanged\n"
MESSAGE="Released GUI commit fixture"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def blob(data):return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
def read_git(repo,args,gitexe):
    allowed={("rev-parse","HEAD"),("symbolic-ref","--short","HEAD"),("rev-list","--count","HEAD"),
             ("rev-list","--parents","-n1","HEAD"),("rev-parse","--show-toplevel"),
             ("rev-parse","--absolute-git-dir"),("show",":"+FILE),("show","HEAD:"+FILE),
             ("ls-files","--stage"),("status","--porcelain=v1","--untracked-files=all"),
             ("show-ref",),("remote",),("stash","list"),("log","-1","--format=%s"),
             ("ls-tree","HEAD"),("rev-parse","HEAD^{tree}")}
    need(tuple(args) in allowed,"non-readonly Git command refused")
    r=subprocess.run([gitexe,"--no-optional-locks","-C",str(repo),*args],capture_output=True,timeout=10,check=False)
    need(r.returncode==0,"fixture Git read failed: "+r.stderr.decode(errors="replace")[-500:])
    return r.stdout
def snapshot(repo,gitexe):
    def g(*args):return read_git(repo,args,gitexe)
    def t(*args):return g(*args).decode("utf8").rstrip("\r\n")
    need(P(t("rev-parse","--show-toplevel")).resolve()==repo and P(t("rev-parse","--absolute-git-dir")).resolve()==repo/".git","wrong synthetic local checkout")
    working=(repo/FILE).read_bytes()
    need(working==CHANGED and g("remote")==b"" and g("stash","list")==b"","fixture changed outside exact local index")
    return {"head":t("rev-parse","HEAD"),"branch":t("symbolic-ref","--short","HEAD"),"history":int(t("rev-list","--count","HEAD")),"parents":t("rev-list","--parents","-n1","HEAD").split(),
            "index":t("ls-files","--stage"),"status":t("status","--porcelain=v1","--untracked-files=all"),"refs":t("show-ref"),
            "indexBlob":hashlib.sha256(g("show",":"+FILE)).hexdigest(),"headBlob":hashlib.sha256(g("show","HEAD:"+FILE)).hexdigest(),
            "workingBlob":hashlib.sha256(working).hexdigest(),"tree":t("rev-parse","HEAD^{tree}"),"treeEntry":t("ls-tree","HEAD"),"message":t("log","-1","--format=%s"),"remoteEmpty":True,"stashEmpty":True}
def state_ok(s):
    need(set(s)=={"head","branch","history","parents","index","status","refs","indexBlob","headBlob","workingBlob","tree","treeEntry","message","remoteEmpty","stashEmpty"} and all(re.fullmatch(r"[a-f0-9]{40}",s[k]) for k in ("head","tree")) and s["branch"]=="main" and type(s["history"]) is int and s["history"]>0 and s["workingBlob"]==hashlib.sha256(CHANGED).hexdigest() and s["remoteEmpty"] is True and s["stashEmpty"] is True,"wrong exact local synthetic Git state")
    need(s["refs"]==s["head"]+" refs/heads/main","fixture contains extra refs")
def validate_baseline(before):
    state_ok(before)
    base_sha=hashlib.sha256(BASE).hexdigest()
    baseidx=f"100644 {blob(BASE)} 0\t{FILE}"
    need(before["history"]==1 and before["parents"]==[before["head"]] and before["status"]==" M "+FILE and before["index"]==baseidx and before["indexBlob"]==before["headBlob"]==base_sha and before["treeEntry"]==f"100644 blob {blob(BASE)}\t{FILE}","wrong dirty fixture baseline")
def verify(before,staged,unstaged,restaged,draft,after):
    for s in (before,staged,unstaged,restaged,draft,after):state_ok(s)
    changed_sha=hashlib.sha256(CHANGED).hexdigest()
    changedidx=f"100644 {blob(CHANGED)} 0\t{FILE}"
    validate_baseline(before)
    need(staged=={**before,"index":changedidx,"indexBlob":changed_sha,"status":"M  "+FILE},"Stage must alter only exact index")
    need(unstaged==before and restaged==staged and draft==staged,"Unstage/Restage/draft changed protected Git state")
    need(after["head"]!=before["head"] and after["tree"]!=before["tree"] and after["history"]==2 and after["parents"]==[after["head"],before["head"]] and after["message"]==MESSAGE and
         after["index"]==changedidx and after["indexBlob"]==after["headBlob"]==changed_sha and after["status"]=="" and after["treeEntry"]==f"100644 blob {blob(CHANGED)}\t{FILE}","actual commit does not match exactly one staged file/parent/message")
    return {"indexCommitExact":True,"baselineAdmission":False,"oldHead":before["head"],"newHead":after["head"],"tree":after["tree"]}
def validate_phase(phase,before,actual,staged=None):
    validate_baseline(before);state_ok(actual)
    changedidx=f"100644 {blob(CHANGED)} 0\t{FILE}"
    expected={**before,"index":changedidx,"indexBlob":hashlib.sha256(CHANGED).hexdigest(),"status":"M  "+FILE}
    if phase in ("staged","restaged","draft"):need(actual==expected,"exact index state not yet observed")
    elif phase=="unstaged":need(actual==before,"exact original state not yet restored")
    elif phase=="committed":verify(before,expected,before,expected,expected,actual)
    else:raise ValueError("unexpected phase")
def verify_rosters(out,runtime,phases):
    path=out/"restart-window-rosters.jsonl"
    need(path.is_file() and not path.is_symlink() and path.resolve(strict=True)==path and path.stat().st_nlink==1 and 0<path.stat().st_size<=4_000_000,"missing/aliased/bounded native roster")
    def pairs(kv):
        row={}
        for k,v in kv:need(k not in row,"duplicate raw roster key");row[k]=v
        return row
    rows=[json.loads(line,object_pairs_hook=pairs) for line in path.read_text(encoding="utf-8-sig").splitlines()]
    expected=["index-"+phase+"-owner" for phase in phases]+["first-normal-close"]
    need(len(rows)==len(expected),"missing or extra actual owned action roster")
    frames={}
    for row,stage in zip(rows,expected):
        need(set(row)=={"stage","pid","expectedHwnd","desktop","windows","possibleOnscreen"} and row["stage"]==stage and row["pid"]==runtime["pid"] and row["expectedHwnd"]==runtime["window"],"wrong exact action roster stage/PID/window")
        desk=restartproof.win_rect(row["desktop"]);windows=row["windows"]
        need(restartproof.win_positive(desk) and isinstance(windows,list) and 0<len(windows)<=128 and len({w["hwnd"] for w in windows})==len(windows),"invalid/duplicate native roster")
        kinds=[restartproof.win_classify(w,desk) for w in windows]
        need(all(w["pid"]==runtime["pid"] and w["classification"]==kind for w,kind in zip(windows,kinds)) and all(kinds.count(k)<=1 for k in ("proven-helper-single-instance","proven-helper-tao-event-target")),"foreign or reclassified native HWND")
        possible=[w["hwnd"] for w,kind in zip(windows,kinds) if kind in ("onscreen","unknown")]
        primary=[w for w,kind in zip(windows,kinds) if w["hwnd"]==runtime["window"] and kind=="onscreen"]
        need(possible==row["possibleOnscreen"]==[runtime["window"]] and len(primary)==1,"additional or unproved actual onscreen HWND")
        frames[stage]=primary[0]["frame"]
    return frames
def verify_receipts(out):
    """Non-admitting structural and exact Git readback evidence only."""
    def read(n):return restartproof.read(out/n)
    before,staged,unstaged,restaged,draft,after=[read("index-"+p+".json") for p in ("baseline","staged","unstaged","restaged","draft","committed")]
    result=verify(before,staged,unstaged,restaged,draft,after)
    ingress=read("index-actual-ingress.json");runtime=ingress["runtime"];selected=ingress["selected"]
    need(runtime["platform"]=="windows" and runtime["version"]=="0.15.111" and runtime["packageUnchanged"] is True and selected["selected"] is True and selected["foregroundOwned"] is True and selected["nativeAccessibility"] is True and selected["pid"]==runtime["pid"] and selected["window"]==runtime["window"] and ingress["baselineAdmission"] is False,"wrong actual signed checkout identity")
    registered=ingress["registered"]
    need(isinstance(registered,str) and re.fullmatch(r"[A-Za-z]:[\\/].*[\\/]ge-signed-win-ui-[a-f0-9]{32}[\\/]FixtureRepo",registered) and
         selected["id"]==restartproof.ids(registered,"windows")["tab"] and selected["role"]=="ControlType.TabItem","wrong selected exact registered checkout")
    package=read("native-ui-package-proof.json")
    asset_name,asset_size,asset_digest=restartproof.SLOTS["windows"]
    need(package["platform"]=="windows" and package["version"]=="0.15.111" and package["releaseCommit"]==restartproof.BASE and
         package["asset"]=={"name":asset_name,"bytes":asset_size,"digest":asset_digest} and
         package["asset"]["digest"]=="sha256:"+runtime["sourceAssetSha256"] and re.fullmatch(r"[a-f0-9]{64}",runtime["sourceAssetSha256"]) and
         package["producer"]["jobId"]==161099105479 and package["producer"]["artifactId"]==17971993640 and package["producer"]["metadataSize"]==41310084 and
         package["producer"]["sha256"]=="b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1","wrong exact signed package identity")
    owners=set(runtime["webviewDescendantIds"])|{runtime["pid"]}
    need(selected["uiaPid"] in owners and selected["runtimeId"] and all(type(x) is int for x in selected["runtimeId"]),"foreign selected native element")
    disclose=(out/"index-disclose-commit-action.json").is_file()
    need(disclose==(out/"index-disclose-commit-locator.json").is_file(),"incomplete native disclosure receipt")
    phases=["staged","unstaged","restaged"]+(["disclose-commit","disclose-commit-expanded"] if disclose else [])+["title","committed"]
    frames=verify_rosters(out,runtime,phases)
    def control(row,label,role,phase):
        need(row["name"]==label and row["role"]==role and row["pid"]==runtime["pid"] and row["window"]==runtime["window"] and row["uiaPid"] in owners and row["enabled"] is True and isinstance(row["runtimeId"],list) and 0<len(row["runtimeId"])<=32 and all(type(x) is int for x in row["runtimeId"]) and len(row["bounds"])==4 and row["bounds"][0]<row["bounds"][2] and row["bounds"][1]<row["bounds"][3],"foreign or unproved native control")
        frame=frames["index-"+phase+"-owner"];bounds=row["bounds"]
        need(all(type(v) in (int,float) for v in bounds) and frame["left"]<=bounds[0]<bounds[2]<=frame["right"] and frame["top"]<=bounds[1]<bounds[3]<=frame["bottom"],"native control outside actual owned frame")
    for phase,label in [("staged","Stage all"),("unstaged","Unstage all"),("restaged","Stage all")]+[("committed","Commit (1) to main")]:
        loc=read("index-"+phase+"-locator.json");action=read("index-"+phase+"-action.json")
        control(loc,label,"ControlType.Button",phase)
        need(action=={"control":loc,"operation":"InvokePattern","once":True,"noFallback":True},"wrong one-shot native action")
    loc=read("index-title-locator.json");control(loc,"Commit title","ControlType.Edit","title")
    need(read("index-title-action.json")=={"control":loc,"operation":"focused-native-text","once":True,"value":MESSAGE,"noFallback":True},"actual native text action not proved")
    if disclose:
        before_control=read("index-disclose-commit-locator.json")
        action=read("index-disclose-commit-action.json")
        need(set(action)=={"control","operation","once","noFallback","beforeState","afterState","afterControl","beforeForm","afterForm","titleControl","titleForm","postRestagedGit"} and action["control"]==before_control and action["operation"]=="ExpandCollapsePattern" and action["once"] is True and action["noFallback"] is True and action["beforeState"]=="Collapsed" and action["afterState"]=="Expanded" and action["postRestagedGit"]==restaged,"wrong exact one-shot native disclosure proof")
        control(before_control,"Commit","ControlType.Button","disclose-commit")
        control(action["afterControl"],"Commit","ControlType.Button","disclose-commit-expanded")
        control(action["titleControl"],"Commit title","ControlType.Edit","disclose-commit-expanded")
        def stable(a,b):
            return all(a[k]==b[k] for k in ("pid","window","uiaPid","name","role","runtimeId","enabled"))
        need(stable(before_control,action["afterControl"]) and stable(action["titleControl"],loc),"native disclosure or title changed runtime identity")
        form=action["beforeForm"]
        need(form==action["afterForm"]==action["titleForm"] and set(form)=={"name","role","uiaPid","runtimeId"} and form["name"]=="Commit form" and form["uiaPid"] in owners and isinstance(form["runtimeId"],list) and 0<len(form["runtimeId"])<=32 and all(type(x) is int for x in form["runtimeId"]) and isinstance(form["role"],str) and re.fullmatch(r"ControlType\.[A-Za-z]{1,40}",form["role"]) and form["runtimeId"] not in (before_control["runtimeId"],action["titleControl"]["runtimeId"]),"wrong same native Commit form identity")

    def screen(name,hashvalue):
        need(isinstance(name,str) and P(name).name==name and name.endswith(".png"),"foreign screenshot name");p=out/name;need(p.is_file() and not p.is_symlink() and p.parent==out and p.name==name,"missing exact screenshot")
        need(p.resolve(strict=True)==p and p.stat().st_nlink==1 and restartproof.png(p)["sha256"]==hashvalue,"screenshot CRC/hash mismatch")
    screen(selected["screenshot"],selected["screenshotSha256"])
    for phase in ("staged","unstaged","draft","committed"):
        shot=read("index-"+phase+"-screenshot.json")
        need(shot["pid"]==runtime["pid"] and shot["hwnd"]==runtime["window"] and shot["file"]=="index-"+phase+".png","foreign snapshot")
        screen(shot["file"],shot["sha256"])
    stop=read("index-exit.json");ex=stop["exit"]
    need(stop["runtime"]==runtime and stop["actualPostExitGit"]==after and stop["signedPackageUnchanged"] is True and ex["exitCode"]==0 and ex["pid"]==runtime["pid"] and ex["window"]==runtime["window"] and ex["normalRequest"]=="CloseMainWindow" and ex["forcedTermination"] is False and all(ex[k] is True for k in ("exactPidAbsent","exactWindowAbsent","ownedInstanceAbsent")),"actual normal app exit not proved")
    cleanup=read("index-cleanup.json")
    need(cleanup=={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"baselineAdmission":False},"owned cleanup not proved")
    return {**result,"nativeReceiptsVerified":True,"signedAssetSha256":runtime["sourceAssetSha256"]}
def main():
    need(os.name=="nt" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GE_SIGNED_NATIVE_UI")=="core-index-commit" and os.environ.get("RUNNER_OS")=="Windows","signed Windows fixture only")
    if sys.argv[1]=="verify":
        need(len(sys.argv)==3,"unexpected receipt arguments")
        out=P(sys.argv[2]).resolve(strict=True)
        need(out==P(os.environ["GE_E2E_OUTPUT_DIR"]).resolve(strict=True) and out.is_dir() and not out.is_symlink(),"foreign output directory")
        package=json.loads((out/"native-ui-package-proof.json").read_bytes())
        ctx=package["context"]
        need(ctx["ref"]=="refs/heads/test/e2e-signed-windows-git-core" and ctx["source"]==ctx["head"]==os.environ["GITHUB_SHA"] and str(ctx["run"])==os.environ["GITHUB_RUN_ID"] and str(ctx["attempt"])==os.environ["GITHUB_RUN_ATTEMPT"] and ctx["profile"]=="daily","wrong current verified native package context")
        print(json.dumps(verify_receipts(out),sort_keys=True));return
    need(os.environ.get("GIT_ALLOW_PROTOCOL")=="file" and os.environ.get("GIT_CONFIG_NOSYSTEM")=="1","wrong Git isolation")
    for key in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GH_TOKEN","GITHUB_TOKEN","GITLAB_TOKEN","GLAB_TOKEN","SSH_AUTH_SOCK"):
        need(not os.environ.get(key),"unsafe external Git scope")
    repo=P(sys.argv[2]).resolve(strict=True);root=repo.parent;temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(repo.name=="FixtureRepo" and root.parent==temp and re.fullmatch(r"ge-signed-win-ui-[a-f0-9]{32}",root.name) and not repo.is_symlink() and not (repo/".git").is_symlink() and not (repo/FILE).is_symlink() and P(os.environ["GIT_CONFIG_GLOBAL"]).resolve(strict=True)==root/"gitconfig","unexpected synthetic Git checkout")
    gitexe=shutil.which("git")
    need(gitexe and P(gitexe).is_absolute(),"actual Git executable unavailable")
    if sys.argv[1] in ("snapshot","baseline"):
        need(len(sys.argv)==3,"unexpected snapshot arguments")
        state=snapshot(repo,gitexe)
        if sys.argv[1]=="baseline":validate_baseline(state)
        print(json.dumps(state,sort_keys=True))
    elif sys.argv[1]=="phase":
        need(len(sys.argv)==5,"unexpected phase arguments")
        before=json.loads(P(sys.argv[4]).read_text());state=snapshot(repo,gitexe);validate_phase(sys.argv[3],before,state);print(json.dumps(state,sort_keys=True))
    else:raise ValueError("unexpected oracle")
if __name__=="__main__":main()
