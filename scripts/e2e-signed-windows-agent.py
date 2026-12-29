#!/usr/bin/env python3
"""Strict synthetic Windows Agent Git/actual transcript and raw receipt oracle."""
import hashlib,importlib.util,json,math,ntpath,os,pathlib,re,subprocess,sys
P=pathlib.Path
FIRST="FIXTURE_AGENT_START Inspect the private checkout without editing."
NEXT="FIXTURE_AGENT_CONTINUE Resume the exact prior session without editing."
THREAD="fixture-isolated-agent-thread"
MODEL="fixture-model"
RESULTS=("Fixture first native session response","Fixture exact resumed native session response")
TRACKED=b"FIXTURE_PRIVATE_TRACKED_BYTES\n"
PREFIX=["exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true","-c",'windows.sandbox="unelevated"']
TAIL=["--skip-git-repo-check","--json","-c",'model_reasoning_effort="low"',"-m",MODEL,"-"]
def need(ok,msg):
    if not ok:raise ValueError(msg)
def same(a,b):return str(a).replace("\\","/").rstrip("/").casefold()==str(b).replace("\\","/").rstrip("/").casefold()
def digest(data):return hashlib.sha256(data).hexdigest()
def sha(p):return digest(p.read_bytes())
def hex40(s):return re.fullmatch(r"[0-9a-f]{40}",s) is not None
def hex64(s):return re.fullmatch(r"[0-9a-f]{64}",s) is not None
def plain(p,kind):
    st=p.lstat();need(not p.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and ((p.is_file() if kind=="file" else p.is_dir())),"foreign/reparse fixture")
    return p
def git(p,*args):
    need(args[0] in {"rev-parse","for-each-ref","ls-files","status","remote","worktree","show","branch"} and (args[0]!="worktree" or args==("worktree","list","--porcelain")) and (args[0]!="remote" or len(args)==1) and (args[0]!="branch" or args==("branch","--show-current")),"post-seed Git mutation refused")
    return subprocess.check_output(["git","--no-optional-locks","-C",str(p),*args],timeout=15).decode("utf-8").replace("\r\n","\n").strip()
def snapshot(repo):
    plain(repo,"dir");file=plain(repo/"fixture.txt","file");need(file.read_bytes()==TRACKED and git(repo,"show","HEAD:fixture.txt")==TRACKED.decode().strip(),"actual fixture bytes changed")
    d={k:git(repo,*a) for k,a in {"head":("rev-parse","HEAD"),"tree":("rev-parse","HEAD^{tree}"),"branch":("branch","--show-current"),"index":("ls-files","--stage"),"status":("status","--porcelain=v1","--untracked-files=all"),"remote":("remote",),"refs":("for-each-ref","--format=%(refname) %(objectname)"),"worktrees":("worktree","list","--porcelain"),"common":("rev-parse","--path-format=absolute","--git-common-dir")}.items()}
    d["trackedSha256"]=sha(file);need(hex40(d["head"]) and hex40(d["tree"]),"wrong exact Git object IDs");return d
def verify_worktree_rows(main,child,repo,wt,branch,head):
    rows=main["worktrees"].split("\n\n");need(rows==child["worktrees"].split("\n\n") and len(rows)==2,"duplicate actual Worktree")
    roster={}
    for row in rows:
        a=row.splitlines();need(len(a)==3 and a[0].startswith("worktree ") and a[1]=="HEAD "+head and a[2].startswith("branch refs/heads/"),"wrong actual Worktree state");key=a[2][len("branch refs/heads/"):];need(key not in roster,"duplicate branch");roster[key]=a[0][9:]
    need(set(roster)=={"main",branch} and same(roster["main"],repo) and same(roster[branch],wt),"wrong exact worktree paths")
def linked(repo,wt,profile,before):
    plain(profile,"dir");plain(wt,"dir");plain(wt/".git","file");plain(repo/".git","dir")
    need(wt.parent.parent==profile/"worktrees" and re.fullmatch("[a-f0-9]{16}",wt.parent.name) and re.fullmatch("[a-f0-9]+",wt.name),"foreign session checkout")
    main=snapshot(repo);child=snapshot(wt);branch="gd/session/"+wt.name
    need(main["head"]==child["head"]==before and main["tree"]==child["tree"] and main["index"]==child["index"] and main["status"]==child["status"]==main["remote"]==child["remote"]=="" and main["branch"]=="main" and child["branch"]==branch and main["trackedSha256"]==child["trackedSha256"]==digest(TRACKED),"actual Git/bytes changed")
    need(same(main["common"],repo/".git") and same(child["common"],repo/".git") and main["refs"]==child["refs"]=="refs/heads/"+branch+" "+before+"\nrefs/heads/main "+before,"foreign ref or common dir")
    verify_worktree_rows(main,child,repo,wt,branch,before)
    return {"main":main,"linked":child,"sessionId":wt.name,"worktreePath":str(wt),"repoPath":str(repo)}
def transcript(rows,repo,wt,count,before):
    need(count in (1,2) and rows and rows[0]["t"]=="session","actual session header absent")
    h=rows[0];sid=h["id"];need(re.fullmatch("[a-f0-9]+",sid) and sid==ntpath.basename(str(wt)) and same(h["repoPath"],repo) and same(h["worktreePath"],wt) and h["base"]==before and h["agent"]=="codex" and h["isolation"]=="worktree" and h["model"]==MODEL and h["effort"]=="low" and h["branch"]=="gd/session/"+sid and not h.get("mcpServers"),"wrong actual app session scope")
    need(sum(r["t"]=="session" for r in rows)==1 and all(r["t"] in ("session","meta","turn","result") for r in rows),"foreign/duplicate session rows")
    need([r["nativeSessionId"] for r in rows if r.get("nativeSessionId") is not None]==[THREAD],"wrong original native thread binding")
    turns=[r for r in rows if r["t"]=="turn"];results=[r for r in rows if r["t"]=="result"]
    need(len(turns)==len(results)==count,"extra or missing actual turn")
    for i,(turn,result) in enumerate(zip(turns,results)):
        need(turn["seq"]==result["seq"]==i and turn["prompt"]==[FIRST,NEXT][i] and turn["model"]==MODEL and result["status"]=="done" and result["narration"]==RESULTS[i] and result["commitHash"] is None and result["costUsd"] is None and result["error"] is None,"actual terminal or prompt differs")
    return {"sessionId":sid,"thread":THREAD,"turnCount":count,"noToolOrCommit":True}
def unique(pairs):
    r={}
    for k,v in pairs:
        need(k not in r,"duplicate evidence key");r[k]=v
    return r
def read(p):
    plain(p,"file");need(p.stat().st_nlink==1 and p.stat().st_size<=2_000_000,"aliased/oversized evidence");return json.loads(p.read_text(encoding="utf-8-sig"),object_pairs_hook=unique)
def utc_ticks(value):
    import datetime
    need(type(value) is str and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z",value),"wrong exact UTC process stamp")
    dt=datetime.datetime.strptime(value[:19],"%Y-%m-%dT%H:%M:%S")
    delta=dt-datetime.datetime(1,1,1)
    return (delta.days*86400+delta.seconds)*10_000_000+int(value[20:27])
def process(j,a,launch,seed,seq):
    p=a["creationProof"];need(type(p) is dict and set(p)=={"journalTypeString","utcRoundtrip","selfExact","cimWithinOriginalBound"} and all(v is True for v in p.values()),"actual creation stamp predicates missing")
    need(utc_ticks(j["procStart"])==utc_ticks(a["creation"]) and abs(utc_ticks(a["cimCreation"])-utc_ticks(a["creation"]))<=100000,"exact native process creation differs")

    need(j["seq"]==seq and j["thread"]==THREAD and j["argv"]==PREFIX+(["resume",THREAD] if seq else [])+TAIL,"wrong actual exact CLI args")
    need(a["argv"][1:]==j["argv"] and same(a["argv"][0],j["exe"]) and same(a["exe"],j["exe"]) and a["pid"]==j["pid"]!=launch["pid"] and a["ppid"]==a["appPid"]==launch["pid"] and a["appStart"]==launch["start"] and a["creation"]==j["procStart"] and a["stableReread"] is True and a["exactSingleProcess"] is True and a["heldProcessHandle"] is True and a["cwdAuthority"]=="closed-fixture-self-read-plus-independent-git-not-kernel-cwd" and a["exeSha256"]==seed["fixtureExeSha256"] and hex64(j["promptSha256"]) and (seq==0 or j["promptSha256"]==digest(NEXT.encode())) and j["trackedSha256"]==seed["snapshot"]["trackedSha256"]==digest(TRACKED),"native child executable/parent/actual exact argv differs")
def control(b,name,role,launch,enabled=True):
    need(b["name"]==name and b["role"]==role and (not enabled or b["enabled"] is True) and b["visible"] is True and b["pid"]==launch["pid"] and b["window"]==launch["window"] and b["uiaPid"] in launch["webviewDescendantIds"] and b["uiaPid"] in b["ownedPids"] and launch["pid"] in b["ownedPids"] and len(b["ownedPids"])==len(set(b["ownedPids"])) and 0<len(b["runtimeId"])<=32,"wrong exact owned control")
    q=b["bounds"];w=b["windowBounds"];need(len(q)==len(w)==4 and all(type(x) in (int,float) and math.isfinite(x) for x in q+w) and w[0]<=q[0]<q[2]<=w[2] and w[1]<=q[1]<q[3]<=w[3],"foreign or unbounded control geometry")
def selected_scope(row,launch,tab):
    b=row["control"];control(b,b["name"],"ControlType.TabItem",launch);need(row["selected"] is True and b["automationId"]==tab,"wrong actual selected repo context")
def compared_identity(before,after,proof,launch,require_same_bounds=False):
    need(type(proof) is dict and set(proof)=={"sameNativeControl","sameRuntime","sameRoute","sameOwner","sameBounds","currentGeometry","identityExact"} and all(type(x) is bool for x in proof.values()),"wrong exact semantic comparison receipt")
    control(before,before["name"],before["role"],launch);control(after,after["name"],after["role"],launch)
    expected={"sameNativeControl":True,"sameRuntime":before["runtimeId"]==after["runtimeId"],"sameRoute":all(before[k]==after[k] for k in ("name","role","automationId")),"sameOwner":all(before[k]==after[k] for k in ("pid","window","uiaPid")),"sameBounds":before["bounds"]==after["bounds"],"currentGeometry":True}
    expected["identityExact"]=all(expected[k] for k in ("sameNativeControl","sameRuntime","sameRoute","sameOwner","currentGeometry"))
    need(proof==expected and expected["identityExact"] and (not require_same_bounds or expected["sameBounds"]),"exact native identity/owner/route/span changed")
def action(a,name,launch,role,tab,menu=False):
    b=a["before"];expected="ExpandCollapsePattern" if name=="Repository tools" else "InvokePattern"
    need(a["operation"]==expected and a["once"] is a["noFallback"] is True and a["repositoryToolsMenu"] is menu,"unbound action")
    need((a["beforeState"],a["afterState"])==(("Collapsed","Expanded") if expected=="ExpandCollapsePattern" else (None,None)),"wrong exact action state")
    control(b,name,role,launch);control(a["after"],name,role,launch);selected_scope(a["repoScope"],launch,tab)
    if expected=="ExpandCollapsePattern":
        p=a["identityProof"];need(type(p) is dict and set(p)=={"runBefore","runAfter","sameRun","tools","repo"} and p["sameRun"] is True,"missing exact held run comparison")
        held={"pid":launch["pid"],"start":launch["start"],"window":launch["window"],"heldOriginal":True}
        need(p["runBefore"]==p["runAfter"]==held and all(type(x["pid"]) is int and type(x["window"]) is int and x["pid"]>0 and x["window"]>0 and type(x["start"]) is str and x["heldOriginal"] is True for x in (p["runBefore"],p["runAfter"])),"different held Agent run")
        selected_scope(a["repoAfter"],launch,tab)
        compared_identity(b,a["after"],p["tools"],launch,True)
        compared_identity(a["repoScope"]["control"],a["repoAfter"]["control"],p["repo"],launch)
    else:
        need(b==a["after"] and a.get("repoAfter") is None and a.get("identityProof") is None,"unexpected invoke comparison or changed target")
    if menu:control(a["menuAncestor"],"Repository tools","ControlType.Menu",launch,False)
    else:need(a["menuAncestor"] is None,"unexpected menu owner witness")
def composer_input(inp,launch,tab,label,value):
    need(inp["focused"] is inp["once"] is inp["noFallback"] is inp["finalFocus"] is inp["postFocus"] is True and inp["value"]==value and inp["inputMethod"]=="focus-targeted-native-keyboard-readback","actual exact composer input not proved")
    b=inp["before"];p=inp["focusProof"];need(type(p) is dict and set(p)=={"runBefore","runAfter","sameRun","composer","repo","originalOwner","repoOriginalOwner","nativeFocusCompare","keyboardFocus","writable","empty"} and all(p[k] is True for k in ("sameRun","originalOwner","repoOriginalOwner","nativeFocusCompare","keyboardFocus","writable","empty")),"actual native focus/writable empty proof absent")
    run={"pid":launch["pid"],"start":launch["start"],"window":launch["window"],"heldOriginal":True}
    need(p["runBefore"]==p["runAfter"]==inp["runFinal"]==run and all(type(x["pid"]) is int and type(x["window"]) is int and x["heldOriginal"] is True for x in (p["runBefore"],p["runAfter"],inp["runFinal"])),"exact held composer run changed")
    for c in (b,inp["focusWitness"],inp["finalBeforeInput"],inp["after"]):control(c,label,"ControlType.Edit",launch)
    for r in (inp["repoScope"],inp["repoAfterFocus"],inp["finalRepoBeforeInput"],inp["postRepo"]):selected_scope(r,launch,tab)
    compared_identity(b,inp["focusWitness"],p["composer"],launch,True);compared_identity(inp["repoScope"]["control"],inp["repoAfterFocus"]["control"],p["repo"],launch)
    compared_identity(b,inp["finalBeforeInput"],inp["finalControlProof"],launch,True);compared_identity(inp["repoScope"]["control"],inp["finalRepoBeforeInput"]["control"],inp["finalRepoProof"],launch)
    compared_identity(b,inp["after"],inp["postIdentity"],launch,True);compared_identity(inp["repoScope"]["control"],inp["postRepo"]["control"],inp["postRepoIdentity"],launch)
def validate(d):
    r=lambda n:read(d/("agent-"+n+".json"))
    seed=r("seed");launch=r("launch");final=r("final");cleanup=r("cleanup")
    need(seed["syntheticOnly"] is seed["noRealAccount"] is seed["noExternalProvider"] is True and seed["productBuild"] is False and seed["compiledSelfTest"]=={"scope":"closed-compiled-fixture-only","fixtureSelfTest":True,"noSession":True,"noNetwork":True} and hex64(seed["fixtureExeSha256"]) and hex64(seed["fixtureSourceSha256"]) and hex64(seed["fixtureCompilerSha256"]),"fixture authority not exact")
    need(seed["hostedHomePreflight"]=={"privateProviderLocationsAbsent":True,"originalUserProfilePreserved":True,"privateForgeConfigEmpty":True,"fileOnlyGit":True},"exact hosted home/config preflight absent")
    need(launch["version"]=="0.15.111" and launch["packageUnchanged"] is True and hex64(launch["sourceAssetSha256"]) and hex64(launch["exeSha256"]),"wrong actual signed launch")
    before=seed["snapshot"];need(before["branch"]=="main" and before["status"]==before["remote"]=="" and before["refs"]=="refs/heads/main "+before["head"] and before["trackedSha256"]==digest(TRACKED),"wrong clean seed")
    pre=r("pre-send");need(pre=={"git":before,"journalCount":0,"cliCount":0,"noAction":True},"actual pre-Send local state absent")
    repo=r("repo-selected");delegate=r("delegate-selected");tab=repo["id"]
    control(delegate["control"],"Delegate a task","ControlType.TabItem",launch)
    action(r("tools-action"),"Repository tools",launch,"ControlType.Button",tab);action(r("agent-menu-action"),"Agent",launch,"ControlType.MenuItem",tab,True)
    need(repo["selected"] is repo["foregroundOwned"] is repo["nativeAccessibility"] is True and repo["pid"]==launch["pid"] and repo["window"]==launch["window"] and repo["role"]=="ControlType.TabItem" and delegate["selected"] is True and delegate["control"]["name"]=="Delegate a task" and delegate["control"]["role"]=="ControlType.TabItem","actual source repo and delegate tab not selected")
    package=read(d/"native-ui-package-proof.json");need(package["platform"]=="windows" and package["version"]=="0.15.111" and package["asset"]["digest"]=="sha256:"+launch["sourceAssetSha256"] and package["producer"]["artifactId"]==17971993640 and package["producer"]["jobId"]==161099105479 and package["producer"]["conclusion"]=="success","actual signed artifact binding absent")
    gis=[];procs=[];trs=[]
    for seq,phase in enumerate(("first","resume")):
        inp=r(phase+"-input");composer_input(inp,launch,tab,["Describe a task for the agent","Reply to the agent"][seq],[FIRST,NEXT][seq]);action(r(phase+"-send-action"),"Send",launch,"ControlType.Button",tab)
        e=r(phase+"-exec");process(e["journal"],e["actualProcess"],launch,seed,seq);gis.append(e["linkedGit"]);procs.append(e["journal"])
        control(e["stopControl"],"Stop","ControlType.Button",launch)
        t=r(phase+"-terminal");need(t["localResult"]=={"thread":THREAD,"result":RESULTS[seq]} and t["exactChildExited"] is True and t["nativeResponse"]["name"]==RESULTS[seq] and t["nativeResponse"]["role"]=="ControlType.Text","actual native terminal response missing")
        control(t["nativeResponse"],RESULTS[seq],"ControlType.Text",launch)
        tr=t["transcript"];need(tr["receipt"]==transcript(tr["rows"],gis[-1]["repoPath"],gis[-1]["worktreePath"],seq+1,before["head"]) and tr["fileName"]==gis[-1]["sessionId"]+".jsonl","actual same session receipt differs");trs.append(tr)
    need(gis[0]==gis[1]==final["linkedGit"] and same(procs[0]["cwd"],procs[1]["cwd"]) and procs[0]["pid"]!=procs[1]["pid"] and procs[0]["procStart"]!=procs[1]["procStart"] and trs[0]["fileName"]==trs[1]["fileName"] and trs[1]["rows"][:len(trs[0]["rows"]) ]==trs[0]["rows"] and r("resume-exec")["originalExited"] is True,"same session/resume process or Git changed")
    g=gis[0];m=g["main"];c=g["linked"];branch="gd/session/"+g["sessionId"]
    verify_worktree_rows(m,c,g["repoPath"],g["worktreePath"],branch,before["head"])
    pre=r("pre-resume");need(pre=={"linkedGit":g,"cliCount":0,"originalExited":True,"noAction":True},"actual pre-resume session state absent")
    spec=importlib.util.spec_from_file_location("restart",P(__file__).with_name("e2e-signed-winmac-open-restart-proof.py"));mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    need(repo["id"]==mod.ids(g["repoPath"],"windows")["tab"] and repo["screenshot"]=="agent-repo-selected.png" and mod.png(d/repo["screenshot"])["sha256"]==repo["screenshotSha256"],"wrong exact native repo tab/screenshot")
    need(all(m[k]==before[k] for k in ("head","tree","branch","index","status","remote","common","trackedSha256")) and all(c[k]==before[k] for k in ("head","tree","index","status","remote","common","trackedSha256")) and c["branch"]==branch and m["refs"]==c["refs"]=="refs/heads/"+branch+" "+before["head"]+"\nrefs/heads/main "+before["head"],"raw exact Git state changed")
    need(final["assetUnchanged"] is final["syntheticOnly"] is final["noExternalProvider"] is final["noRealAccount"] is final["noUnapprovedGitWrite"] is True and final["baselineAdmission"] is False and final["normalExit"]["pid"]==launch["pid"] and final["normalExit"]["exitCode"]==0 and final["normalExit"]["forcedTermination"] is False,"wrong native exit/no-authority")
    need(all(cleanup[k] is True for k in ("fixtureRemoved","profileRemoved","bundleOrInstallRemoved","noFixtureAppRunning","noFixtureCliRunning")) and cleanup["forcedCleanup"] is cleanup["baselineAdmission"] is False,"cleanup not actual")
    return {"case":"core-agent-session","platform":"windows","criteria":["actual-local-synthetic-harness-session-identity","resume-exact-prior-session-context-no-extra-process","no-real-account-provider-or-unapproved-write"],"baselineAdmission":False,"actualSignedPackage":True,"productBuild":False}
def main():
    cmd=sys.argv[1];a=sys.argv[2:]
    if cmd=="snapshot" and len(a)==1:r=snapshot(P(a[0]))
    elif cmd=="linked" and len(a)==4:r=linked(P(a[0]),P(a[1]),P(a[2]),a[3])
    elif cmd=="transcript" and len(a)==5:
        repo,wt,f,count,head=a;p=plain(P(f),"file");need(p.stat().st_size<=1_048_576 and p.stem==ntpath.basename(str(wt)),"wrong actual transcript path");r=transcript([json.loads(line) for line in p.read_text(encoding="utf-8-sig").splitlines()],repo,wt,int(count),head)
    elif cmd=="verify" and len(a)==1:r=validate(P(a[0]))
    else:raise ValueError("exact oracle command only")
    print(json.dumps(r,sort_keys=True))
if __name__=="__main__":main()
