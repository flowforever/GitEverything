"""Signed Mac synthetic index/commit read-only oracle and receipt verification.
The core Git byte/parent/tree contract matches the independently tested Windows
scenario, but native AX receipts and process ownership are Mac-specific.
"""
import hashlib,importlib.util,json,pathlib,re,subprocess,sys,math
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
restartproof=load("restartproof","e2e-signed-winmac-open-restart-proof.py")
mac=load("macproof","e2e-signed-macos-core-kernel-proof.py")
FILE="e2e-file.txt";BASE=b"base\n";CHANGED=b"base\nchanged\n"
MESSAGE="Released GUI commit fixture"
BASE_MESSAGE="Synthetic base fixture"
IDENTITY="GitEverything Synthetic <test@example.invalid>"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def object_sha(kind,data):return hashlib.sha1(kind.encode()+b" "+str(len(data)).encode()+b"\0"+data).hexdigest()
def blob(data):return object_sha("blob",data)
def tree_sha(data):return object_sha("tree",b"100644 "+FILE.encode()+b"\0"+bytes.fromhex(blob(data)))
def canonical_commit(tree,parents,author_when,committer_when,message):
    need(re.fullmatch(r"[a-f0-9]{40}",tree) is not None and isinstance(parents,list) and len(parents)<=1 and all(re.fullmatch(r"[a-f0-9]{40}",p) for p in parents),"wrong synthetic commit tree/parent")
    for when in (author_when,committer_when):
        need(isinstance(when,str) and re.fullmatch(r"[1-9][0-9]{0,11} [+-](?:0[0-9]|1[0-4])[0-5][0-9]",when),"noncanonical synthetic author/committer time")
    need(message in (BASE_MESSAGE+"\n",MESSAGE+"\n"),"wrong entire synthetic commit message")
    return ("tree "+tree+"\n"+"".join("parent "+p+"\n" for p in parents)+"author "+IDENTITY+" "+author_when+"\ncommitter "+IDENTITY+" "+committer_when+"\n\n"+message).encode()
def commit_sha(tree,parents,author_when,committer_when,message):
    return object_sha("commit",canonical_commit(tree,parents,author_when,committer_when,message))
def read_git(repo,args,gitexe,env):
    allowed={("rev-parse","HEAD"),("symbolic-ref","--short","HEAD"),("rev-list","--count","HEAD"),
             ("rev-list","--parents","-n1","HEAD"),("rev-parse","--show-toplevel"),
             ("rev-parse","--absolute-git-dir"),("show",":"+FILE),("show","HEAD:"+FILE),
             ("ls-files","--stage"),("status","--porcelain=v1","--untracked-files=all"),
             ("show-ref",),("remote",),("stash","list"),("cat-file","commit","HEAD"),
             ("ls-tree","HEAD"),("rev-parse","HEAD^{tree}")}
    need(tuple(args) in allowed,"non-readonly Git command refused")
    r=subprocess.run([gitexe,"--no-optional-locks","-C",str(repo),*args],env=env,capture_output=True,timeout=10,check=False)
    need(r.returncode==0,"fixture Git read failed: "+r.stderr.decode(errors="replace")[-500:])
    return r.stdout
def snapshot(repo,gitexe,env):
    def g(*args):return read_git(repo,args,gitexe,env)
    def t(*args):return g(*args).decode("utf8").rstrip("\r\n")
    need(P(t("rev-parse","--show-toplevel")).resolve()==repo and P(t("rev-parse","--absolute-git-dir")).resolve()==repo/".git","wrong synthetic local checkout")
    need((repo/FILE).is_file() and not (repo/FILE).is_symlink() and (repo/FILE).resolve(strict=True)==repo/FILE and (repo/".git").resolve(strict=True)==repo/".git","wrong regular synthetic worktree")
    working=(repo/FILE).read_bytes()
    need(working==CHANGED and g("remote")==b"" and g("stash","list")==b"","fixture changed outside exact local index")
    raw_commit=g("cat-file","commit","HEAD")
    need(len(raw_commit)<4096 and b"\n\n" in raw_commit,"invalid bounded actual raw synthetic commit")
    header,message=raw_commit.decode("utf8").split("\n\n",1)
    lines=header.split("\n")
    author="author "+IDENTITY+" ";committer="committer "+IDENTITY+" "
    need(len(lines) in (3,4) and lines[-2].startswith(author) and lines[-1].startswith(committer),"unexpected synthetic commit author or extra headers")
    aw=lines[-2][len(author):];cw=lines[-1][len(committer):]
    head=t("rev-parse","HEAD");tree=t("rev-parse","HEAD^{tree}");parents=t("rev-list","--parents","-n1","HEAD").split()
    need(parents[0]==head and raw_commit==canonical_commit(tree,parents[1:],aw,cw,message) and object_sha("commit",raw_commit)==head,"actual raw commit bytes or hash differ")
    return {"head":head,"branch":t("symbolic-ref","--short","HEAD"),"history":int(t("rev-list","--count","HEAD")),"parents":parents,
            "index":t("ls-files","--stage"),"status":t("status","--porcelain=v1","--untracked-files=all"),"refs":t("show-ref"),
            "indexBlob":hashlib.sha256(g("show",":"+FILE)).hexdigest(),"headBlob":hashlib.sha256(g("show","HEAD:"+FILE)).hexdigest(),
            "workingBlob":hashlib.sha256(working).hexdigest(),"tree":tree,"treeEntry":t("ls-tree","HEAD"),"message":message,"authorWhen":aw,"committerWhen":cw,"remoteEmpty":True,"stashEmpty":True}
def state_ok(s):
    need(set(s)=={"head","branch","history","parents","index","status","refs","indexBlob","headBlob","workingBlob","tree","treeEntry","message","authorWhen","committerWhen","remoteEmpty","stashEmpty"} and all(re.fullmatch(r"[a-f0-9]{40}",s[k]) for k in ("head","tree")) and s["branch"]=="main" and type(s["history"]) is int and s["history"]>0 and s["workingBlob"]==hashlib.sha256(CHANGED).hexdigest() and s["remoteEmpty"] is True and s["stashEmpty"] is True,"wrong exact local synthetic Git state")
    need(s["refs"]==s["head"]+" refs/heads/main","fixture contains extra refs")
    head_data=next((v for v in (BASE,CHANGED) if hashlib.sha256(v).hexdigest()==s["headBlob"]),None)
    need(head_data is not None and s["treeEntry"]==f"100644 blob {blob(head_data)}\t{FILE}" and s["tree"]==tree_sha(head_data),"actual exact Git tree object hash differs")
    need(isinstance(s["parents"],list) and 1<=len(s["parents"])<=2 and s["parents"][0]==s["head"] and len(s["parents"])==s["history"],"wrong exact synthetic parent roster")
    need(s["head"]==commit_sha(s["tree"],s["parents"][1:],s["authorWhen"],s["committerWhen"],s["message"]),"actual Git commit object hash differs")
def validate_baseline(before):
    state_ok(before)
    base_sha=hashlib.sha256(BASE).hexdigest()
    baseidx=f"100644 {blob(BASE)} 0\t{FILE}"
    need(before["history"]==1 and before["message"]==BASE_MESSAGE+"\n" and before["parents"]==[before["head"]] and before["status"]==" M "+FILE and before["index"]==baseidx and before["indexBlob"]==before["headBlob"]==base_sha and before["treeEntry"]==f"100644 blob {blob(BASE)}\t{FILE}","wrong dirty fixture baseline")
def verify(before,staged,unstaged,restaged,draft,after):
    for s in (before,staged,unstaged,restaged,draft,after):state_ok(s)
    changed_sha=hashlib.sha256(CHANGED).hexdigest()
    changedidx=f"100644 {blob(CHANGED)} 0\t{FILE}"
    validate_baseline(before)
    need(staged=={**before,"index":changedidx,"indexBlob":changed_sha,"status":"M  "+FILE},"Stage must alter only exact index")
    need(unstaged==before and restaged==staged and draft==staged,"Unstage/Restage/draft changed protected Git state")
    need(after["head"]!=before["head"] and after["tree"]!=before["tree"] and after["history"]==2 and after["parents"]==[after["head"],before["head"]] and after["message"]==MESSAGE+"\n" and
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

CENSUS_LABELS={"Stage all","Unstage all","Changes (1)","Staged (1)","Changed files","All files","Working changes","Commit","Commit form","Commit title","Commit (1) to main","0 staged files","1 staged file","e2e-file.txt","FixtureRepo"}
def validate_census(row,runtime,frame,repo):
    k=runtime["kernelIdentity"];pid=runtime["pid"];window=runtime["window"]
    need(set(row)=={"schema","operation","pid","window","windowBounds","repoTab","ownedNodes","visited","prunedNativeChrome","foreignContentTraversed","candidates","locatorOnly","noAction","baselineAdmission","kernelIdentity"} and row["schema"]=="macos-index-owned-census-v1" and row["operation"]=="index-census" and row["pid"]==pid and row["window"]==window and row["kernelIdentity"]==k and row["windowBounds"]==frame and row["locatorOnly"] is True and row["noAction"] is True and row["baselineAdmission"] is False,"wrong exact diagnostic-only scope")
    mac.traversal({key:row[key] for key in ("ownedNodes","visited","prunedNativeChrome","foreignContentTraversed")}|{"windowRect":frame})
    tab=row["repoTab"];need(set(tab)=={"id","role","bounds","selected","enabled","pid","window","kernelIdentity"} and tab["id"]==restartproof.ids(repo,"macos")["tab"] and tab["role"] in ("AXRadioButton","AXTab","AXTabButton") and tab["selected"] is True and tab["enabled"] is True and tab["pid"]==pid and tab["window"]==window and tab["kernelIdentity"]==k and mac.contained(frame,tab["bounds"]),"wrong native census selected checkout")
    seen={};targets=set();candidates=row["candidates"]
    need(isinstance(candidates,list) and 1<=len(candidates)<=64,"unbounded or absent diagnostic candidates")
    for candidate in candidates:
        need(set(candidate)=={"path","enabled","pressAvailable","actionStatus"} and type(candidate["enabled"]) is type(candidate["pressAvailable"]) is bool and type(candidate["actionStatus"]) is int and (not candidate["pressAvailable"] or candidate["actionStatus"]==0),"wrong diagnostic action metadata")
        path=candidate["path"];need(isinstance(path,list) and 1<=len(path)<=32,"unbounded native ancestor chain")
        slots=[]
        for node in path:
            need(set(node)=={"slot","pid","role","subrole","labels","bounds","contained"} and type(node["slot"]) is int and 0<=node["slot"]<row["ownedNodes"] and node["pid"]==pid and all(isinstance(node[q],str) and (node[q] in ("","other") or re.fullmatch(r"AX[A-Za-z0-9]{1,64}",node[q])) for q in ("role","subrole")),"foreign diagnostic path node")
            names=node["labels"];need(isinstance(names,dict) and set(names)<={"AXTitle","AXDescription","AXPlaceholderValue","AXValue"} and all(v in CENSUS_LABELS for v in names.values()),"noncategorical diagnostic label")
            box=node["bounds"];need(isinstance(box,list) and (box==[] or mac.geometry(box) and all(math.isfinite(x) for x in box)) and type(node["contained"]) is bool and node["contained"]==(bool(box) and mac.contained(frame,box)),"wrong diagnostic geometry")
            slot=node["slot"];need(slot not in slots and (slot not in seen or seen[slot]==node),"duplicate or changed native path slot");slots.append(slot);seen[slot]=node
        need(path[0]["role"]=="AXWindow" and path[0]["bounds"]==frame and path[0]["contained"] is True and path[-1]["labels"] and slots[-1] not in targets,"wrong rooted native diagnostic candidate")
        targets.add(slots[-1])
    return row

def validate_stage_census(row):
    matches=[c for c in row["candidates"] if c["path"][-1]["labels"].get("AXTitle")=="Stage all"]
    need(len(matches)==1,"missing unique actual Stage all native witness")
    c=matches[0];path=c["path"];leaf=path[-1]
    need(c["enabled"] is c["pressAvailable"] is True and c["actionStatus"]==0 and leaf["role"]=="AXButton" and leaf["contained"] is True,"wrong actual Stage native button")
    def exact(n,sub,labels):return n["role"]=="AXGroup" and n["subrole"]==sub and n["labels"]==labels and n["contained"] is True
    roles=[("AXTabPanel",{"AXTitle":"FixtureRepo","AXDescription":"FixtureRepo"}),("AXLandmarkComplementary",{}),("",{"AXTitle":"Changed files","AXDescription":"Changed files"})]
    hits=[[i for i,n in enumerate(path[:-1]) if exact(n,sub,labels)] for sub,labels in roles]
    need(all(len(x)==1 for x in hits) and hits[0][0]<hits[1][0]<hits[2][0],"wrong #304 exact Stage ancestor chain")
    boxes=[path[x[0]]["bounds"] for x in hits]+[leaf["bounds"]]
    need(all(mac.contained(a,b) for a,b in zip(boxes,boxes[1:])),"Stage outside exact ancestor geometry")
    return leaf
def verify_receipts(out):
    out=P(out).resolve(strict=True)
    def read(n):return restartproof.read(out/n)
    before,staged,unstaged,restaged,draft,after=[read("index-"+p+".json") for p in ("baseline","staged","unstaged","restaged","draft","committed")]
    result=verify(before,staged,unstaged,restaged,draft,after)
    ingress=read("index-actual-ingress.json");runtime=ingress["runtime"];selected=ingress["selected"];repo=ingress["registered"]
    need(runtime["platform"]=="macos" and runtime["version"]=="0.15.111" and runtime["packageUnchanged"] is True and ingress["baselineAdmission"] is False and ingress["fixtureSeeded"] is True and ingress["readOnlyBaselineBeforeActions"] is True,"wrong native ingress")
    need(re.fullmatch(r"/.*?/ge-signed-mac-delivery\.[a-z0-9_]{8}/FixtureRepo",repo) and selected["selected"] is True and selected["foregroundOwned"] is True and selected["nativeAccessibility"] is True and selected["id"]==restartproof.ids(repo,"macos")["tab"] and selected["role"] in ("AXRadioButton","AXTab","AXTabButton"),"wrong exact selected native checkout")
    rp=pathlib.PurePosixPath(repo);root=rp.parent
    need(str(rp)==repo and rp.is_absolute() and ".." not in rp.parts and rp.name=="FixtureRepo" and re.fullmatch(r"ge-signed-mac-delivery\.[a-z0-9_]{8}",root.name),"wrong exact synthetic root")
    bundle=str(root/"install/GitEverything.app");exe=bundle+"/Contents/MacOS/gitdesktop-flowforever";profile=str(root/"home/Library/Application Support/io.github.flowforever.gitdesktop")
    need(runtime["exe"]==exe and runtime["profile"]==profile,"runtime binary/profile not derived from exact synthetic root")
    k=mac.kernel(runtime["kernelIdentity"],runtime["pid"],exe)
    need(runtime["start"]==k["startSeconds"]+":"+k["startMicroseconds"] and selected["kernelIdentity"]==k and selected["pid"]==runtime["pid"] and selected["window"]==runtime["window"],"native ingress process mismatch")
    ready=read("index-kernel-readiness.json");win=ready["window"]
    need(ready["kernelIdentity"]==win["kernelIdentity"]==k and win["pid"]==runtime["pid"] and win["window"]==runtime["window"] and win["foregroundVerified"] is True,"wrong exact readiness")
    ready_control=win["ready"]
    need(ready_control["label"]=="Repositories" and ready_control["role"]=="AXRadioButton" and ready_control["domId"]=="work-tab-repositories" and ready_control["group"]=="Work documents" and ready_control["enabled"] is True and ready_control["existingGrant"] is True,"wrong actual read-only readiness")
    frame=mac.traversal(ready_control["axTraversal"])["windowRect"]
    need(mac.contained(frame,selected["bounds"]) and selected["screenshot"]=="index-selected.png","wrong exact selected tab geometry or screenshot name")
    navloc=read("index-repositories-locator.json");navact=read("index-repositories-action.json")
    for row in (navloc,navact):
        need(row["pid"]==runtime["pid"] and row["window"]==runtime["window"] and row["kernelIdentity"]==k and row["operation"]=="restart-repositories" and row["role"]=="AXRadioButton","wrong exact Repositories native owner")
    nav=navloc["repositoryNavigation"]
    need(navact["repositoryNavigation"]==nav and navloc["locatorOnly"] is True and navact["globalInputPosted"] is False and navact["id"]=="" and nav=={"id":"work-tab-repositories","label":"Repositories","role":"AXRadioButton","group":"Work documents","enabled":True,"bounds":navloc["bounds"]} and mac.contained(frame,nav["bounds"]),"wrong exact one-shot Repositories navigation")
    copied=read("index-copied-package.json")
    need(copied["nativeCodeSignVerified"] is True and copied["actualMountReadOnly"] is True and copied["readOnlyAttach"] is True and copied["version"]=="0.15.111" and copied["bundle"]==bundle and copied["exactExecutableSha256"]==runtime["exeSha256"] and re.fullmatch(r"[a-f0-9]{64}",runtime["exeSha256"]),"wrong exact copied signed bundle")
    pkg=read("native-ui-package-proof.json")
    name,size,digest=restartproof.SLOTS["macos"]
    need(pkg["asset"]=={"name":name,"bytes":size,"digest":digest} and pkg["platform"]=="macos" and pkg["releaseCommit"]==restartproof.BASE and pkg["version"]=="0.15.111" and runtime["sourceAssetSha256"]==digest[7:] and pkg["producer"]["artifactId"]==17972436745 and pkg["producer"]["jobId"]==161099105469 and pkg["producer"]["metadataSize"]==109381455 and pkg["producer"]["sha256"]=="336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97","wrong signed DMG source")
    pre=read("index-clean-grid-precondition.json")
    need(pre=={"repo":repo,"registered":repo,"head":before["head"],"branch":"main","status":"","kernelIdentity":k,"pid":runtime["pid"],"window":runtime["window"],"baselineAdmission":False},"wrong exact clean pre-grid fixture")
    mac.grid_action_pair(read("index-grid-locator.json"),read("index-grid-action.json"),repo,runtime["window"],k,frame)
    def shot(file,hashvalue):
        need(re.fullmatch(r"index-[a-z-]+\.png",file) is not None,"foreign screenshot path")
        path=out/file
        need(path.is_file() and not path.is_symlink() and path.resolve(strict=True)==path and path.stat().st_nlink==1,"wrong exact owned screenshot file")
        need(restartproof.png(path)["sha256"]==hashvalue,"screenshot digest mismatch")
    shot(selected["screenshot"],selected["screenshotSha256"])
    def scope_control(row,expected_checked):
        c=row["control"]
        need(row["pid"]==runtime["pid"] and row["window"]==runtime["window"] and row["kernelIdentity"]==k and row["operation"]=="index-scope" and row["locatorOnly"] is True,"wrong owned All files locator")
        need(c["pid"]==runtime["pid"] and c["window"]==runtime["window"] and c["operation"]=="index-scope" and c["label"]=="All files" and c["role"]=="AXCheckBox" and c["subrole"]=="AXSwitch" and c["ancestorLabel"]=="Working changes" and c["ancestorRole"]=="AXGroup" and c["enabled"] is True and c["unique"] is True and c["exactSelectedRepo"] is True and c["pressAvailable"] is True and type(c["actionStatus"]) is int and c["actionStatus"]==0 and type(c["checked"]) is bool and c["checked"] is expected_checked and c["windowBounds"]==frame and mac.contained(frame,c["ancestorBounds"]) and mac.contained(c["ancestorBounds"],c["bounds"]),"wrong exact checked All files switch/owner/ancestry")
        tab=c["repoTab"]
        need(set(tab)=={"id","role","bounds","selected","enabled","pid","window","kernelIdentity"} and tab["id"]==restartproof.ids(repo,"macos")["tab"] and tab["role"] in ("AXRadioButton","AXTab","AXTabButton") and tab["selected"] is True and tab["enabled"] is True and tab["pid"]==runtime["pid"] and tab["window"]==runtime["window"] and tab["kernelIdentity"]==k and mac.contained(frame,tab["bounds"]),"wrong exact All files selected checkout")
        return c
    scope_before=read("index-scope-before.json")
    was_checked=scope_before["control"]["checked"]
    need(type(was_checked) is bool,"missing actual All files state")
    scope=scope_control(scope_before,was_checked)
    scoped=scope_control(read("index-scope-after.json"),False)
    need({q:scope[q] for q in ("pid","window","operation","label","role","subrole","ancestorLabel","ancestorRole")}=={q:scoped[q] for q in ("pid","window","operation","label","role","subrole","ancestorLabel","ancestorRole")},"All files identity changed")
    scope_locator=(out/"index-scope-locator.json").is_file()
    scope_action=(out/"index-scope-action.json").is_file()
    need(scope_locator is scope_action is was_checked,"unexpected or missing one-shot All files action")
    if was_checked:
        loc=read("index-scope-locator.json");act=read("index-scope-action.json")
        need(loc==scope_before and act=={"pid":runtime["pid"],"window":runtime["window"],"kernelIdentity":k,"operation":"index-scope","control":scope,"once":True,"globalInputPosted":False},"wrong exact one-shot All files toggle")
    need(read("index-scope-git.json")==before,"All files scope changed dirty Git")
    scope_shot=read("index-scope-screenshot.json")
    need(scope_shot["pid"]==runtime["pid"] and scope_shot["window"]==runtime["window"] and scope_shot["kernelIdentity"]==k and scope_shot["path"]=="index-scope.png","wrong exact All files screenshot")
    shot(scope_shot["path"],scope_shot["sha256"])
    native=read("index-native-census.json");validate_census(native,runtime,frame,repo);stage_leaf=validate_stage_census(native)
    need(read("index-census-git.json")==before,"read-only census mutated Git")
    cs=read("index-census-screenshot.json");need(cs["pid"]==runtime["pid"] and cs["window"]==runtime["window"] and cs["kernelIdentity"]==k and cs["path"]=="index-census.png","wrong census screenshot");shot(cs["path"],cs["sha256"])
    phases=[("staged","index-stage","Stage all"),("unstaged","index-unstage","Unstage all"),("restaged","index-stage","Stage all")]
    disclose=(out/"index-disclose-locator.json").is_file()
    need(disclose==(out/"index-disclose-action.json").is_file(),"half disclosure evidence")
    if disclose:phases.append(("disclose","index-disclose","Commit"))
    phases.extend((("title","index-title","Commit title"),("committed","index-commit","Commit (1) to main")))
    for phase,operation,label in phases:
        loc=read("index-"+phase+"-locator.json");act=read("index-"+phase+"-action.json");c=loc["control"]
        for row in (loc,act):
            need(row["pid"]==runtime["pid"] and row["window"]==runtime["window"] and row["kernelIdentity"]==k and row["operation"]==operation,"wrong actual native action identity")
        need(loc["locatorOnly"] is True and act["once"] is True and act["globalInputPosted"] is False and act["control"]==c,"wrong actual single native control")
        stage=operation in ("index-stage","index-unstage")
        need(c["pid"]==runtime["pid"] and c["window"]==runtime["window"] and c["operation"]==operation and c["label"]==label and c["role"]==("AXTextField" if operation=="index-title" else "AXButton"),"wrong exact fixed control name/role")
        need(c["ancestorLabel"]==("Changed files" if stage else "Commit form") and c["ancestorRole"]=="AXGroup" and c["enabled"] is True and c["unique"] is True and c["exactSelectedRepo"] is True and c["windowBounds"]==frame and mac.contained(frame,c["ancestorBounds"]) and mac.contained(c["ancestorBounds"],c["bounds"]),"wrong exact owned control or geometry")
        if stage:
            panel=c["ownerPanel"];landmark=c["ownerLandmark"]
            need(c["ancestorSubrole"]=="" and set(panel)=={"role","subrole","title","description","bounds"} and panel["role"]=="AXGroup" and panel["subrole"]=="AXTabPanel" and panel["title"]==panel["description"]=="FixtureRepo" and set(landmark)=={"role","subrole","bounds"} and landmark["role"]=="AXGroup" and landmark["subrole"]=="AXLandmarkComplementary" and mac.contained(frame,panel["bounds"]) and mac.contained(panel["bounds"],landmark["bounds"]) and mac.contained(landmark["bounds"],c["ancestorBounds"]),"wrong exact changed-files owner")
            if phase=="staged":need(c["bounds"]==stage_leaf["bounds"],"first Stage control differs from exact same-run census")
        else:need(c["ancestorSubrole"]=="AXLandmarkRegion","wrong exact Commit form landmark")
        tab=c["repoTab"]
        need(set(tab)=={"id","role","bounds","selected","enabled","pid","window","kernelIdentity"} and tab["id"]==restartproof.ids(repo,"macos")["tab"] and tab["role"] in ("AXRadioButton","AXTab","AXTabButton") and tab["selected"] is True and tab["enabled"] is True and tab["pid"]==runtime["pid"] and tab["window"]==runtime["window"] and tab["kernelIdentity"]==k and mac.contained(frame,tab["bounds"]),"wrong exact per-action owned selected tab")
        if operation=="index-title":need(act["nativeValue"]==MESSAGE,"wrong native title")
        else:need(c["pressAvailable"] is True and c["actionStatus"]==0,"native AXPress unavailable")
        if operation=="index-disclose":need(c["collapsed"] is True and read("index-disclosure-git.json")==restaged,"wrong native disclosure or Git state")
    for phase in ("staged","unstaged","draft","committed"):
        r=read("index-"+phase+"-screenshot.json");need(r["pid"]==runtime["pid"] and r["window"]==runtime["window"] and r["kernelIdentity"]==k and r["path"]=="index-"+phase+".png","foreign screenshot owner or phase");shot(r["path"],r["sha256"])
    exitrow=read("index-exit.json");request=exitrow["request"];retired=exitrow["retired"]
    need(exitrow["kernelIdentity"]==request["kernelIdentity"]==k and type(exitrow["exitCode"]) is int and exitrow["exitCode"]==0 and exitrow["postExitGit"]==after and request["pid"]==retired["pid"]==runtime["pid"] and request["window"]==retired["window"]==runtime["window"] and request["operation"]=="targeted native Cmd+Q" and request["globalInputPosted"] is False and request["signalSent"] is False and request["permissionsChanged"] is False and request["foregroundVerified"] is True and request["accessibilityExistingGrant"] is True and request["eventExistingGrant"] is True and request["binary"]==retired["binary"]==exe and request["bundle"]==retired["bundle"]==bundle,"wrong native normal exit")
    need(all(retired[x] is True for x in ("pidAbsent","runningApplicationAbsent","exactBundleNotRunning","windowAbsent","windowServerAvailable")),"native retired owner not proved")
    cleanup=read("index-cleanup.json")
    need(cleanup=={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False},"wrong isolated native cleanup")
    return {**result,"platform":"macos","nativeReceiptsVerified":True,"signedAssetSha256":runtime["sourceAssetSha256"],"caseAdmitted":False}
