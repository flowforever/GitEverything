"""Offline verifier of actual signed Win/macOS restart receipts (non-admission).

No driver, product build, GitHub update, signature trust root, or ledger mutation.
Live callers MUST authenticate the exact signed package input independently
before launching, and hosted raw archives/run metadata before any admission.
"""
import hashlib, json, pathlib, re, struct, sys, urllib.parse, zlib, os, subprocess
P=pathlib.Path
SHA=re.compile(r"[0-9a-f]{64}")
BASE="12e765ef63790bd41900bcd0164e088ae2a8b520"
VERSION="0.15.111"
PLATFORMS=("windows","macos")
SLOTS={
 "windows":("GitDesktop-Flowforever-windows-x86_64.exe",20805855,"sha256:c2a39084d1592c0a514ec2c2b710b895c1e2caebdc625547d8ee2e2bde3325ea"),
 "macos":("GitDesktop-Flowforever-macos-universal.dmg",54890104,"sha256:5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"),
}
PRODUCERS={
 "windows":(161099105479,17971993640,41310084,"b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1"),
 "macos":(161099105469,17972436745,109381455,"336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97"),
}
PRIOR_CONTEXT={"run":52100149088,"attempt":1,"head":"65e824068998a0c4ade0506ddbd786241e090520","source":"65e824068998a0c4ade0506ddbd786241e090520","dispatchScope":"dedicated-signed-package-nonadmission","profile":"daily","ref":"refs/heads/test/e2e-signed-package-pilot"}
PRIOR_TREE="26b35425cf22c51585f0449e1569716400f05898"
def require(ok,msg):
    if not ok: raise ValueError(msg)
def encode(s):
    return urllib.parse.quote(s,safe="~!*'()")
def ids(path,platform):
    require(platform in PLATFORMS and isinstance(path,str) and bool(path) and "\0" not in path,"invalid exact repo")
    if platform=="windows":
        require(re.fullmatch(r"[a-zA-Z]:[\\/].+",path) is not None,"absolute private Windows checkout required")
        normalized=path.replace("\\","/").lower().rstrip("/")
    else:
        require(path.startswith("/") and not path.endswith("/"),"absolute canonical Mac checkout required")
        normalized=path
    return {"grid":"repo-grid-"+encode(path),"tab":"work-tab-"+encode(json.dumps(["repository",normalized],ensure_ascii=False,separators=(",",":")))}
def digest(path):
    require(path.is_file() and not path.is_symlink(),"missing/aliased receipt")
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def emit(path,value):
    with path.open("x",encoding="utf8") as f:json.dump(value,f,sort_keys=True,indent=2);f.write("\n")
def read(path):
    require(path.is_file() and path.resolve(strict=True)==path and not path.is_symlink() and path.stat().st_nlink==1 and path.stat().st_size<2_000_000,"missing, linked or oversized receipt")
    def unique(pairs):
        result={}
        for k,v in pairs:
            require(k not in result,"duplicate JSON key");result[k]=v
        return result
    return json.loads(path.read_text(encoding="utf-8-sig"),object_pairs_hook=unique)
def png(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=32_000_000,"missing/invalid screenshot")
    b=path.read_bytes()
    require(len(b)>1000 and b[:8]==b"\x89PNG\r\n\x1a\n","invalid owned PNG")
    i=8; dimensions=None
    while i<len(b):
        require(i+12<=len(b),"truncated PNG")
        n=struct.unpack_from(">I",b,i)[0];typ=b[i+4:i+8];end=i+8+n
        require(end+4<=len(b) and zlib.crc32(b[i+4:end])==struct.unpack_from(">I",b,end)[0],"PNG CRC/truncation")
        if dimensions is None:
            require(typ==b"IHDR" and n==13,"bad PNG header");dimensions=struct.unpack_from(">II",b,i+8)
            require(dimensions[0]>300 and dimensions[1]>200,"too small native window")
        if typ==b"IEND":
            require(n==0 and end+4==len(b),"invalid PNG end")
            return {"sha256":hashlib.sha256(b).hexdigest(),"width":dimensions[0],"height":dimensions[1]}
        i=end+4
    raise ValueError("PNG missing IEND")
def raw_path(root,name):
    require(re.fullmatch(r"(?:first|restored)-selected\.png",name) is not None,"wrong fixed screenshot filename")
    p=root/name
    require(p.resolve(strict=True)==p,"aliased screenshot")
    return p
def positive(n):return type(n) is int and n>0
def same_path(a,b,platform):
    return a.replace("\\","/").lower()==b.replace("\\","/").lower() if platform=="windows" else a==b
def valid_git(g,repo,platform):
    sha=re.compile(r"[0-9a-f]{40}")
    require(same_path(g["root"],repo,platform) and same_path(g["common"],repo+("\\.git" if platform=="windows" else "/.git"),platform),"wrong checkout/common dir")
    require(sha.fullmatch(g["head"]) and sha.fullmatch(g["tree"]) and g["branch"]=="main" and g["status"]==g["remotes"]=="" and g["history"]=="1","wrong actual private Git state")
    require(g["refs"]=="refs/heads/main "+g["head"] and re.fullmatch(r"100644 [0-9a-f]{40} 0\t(?:README\.md|fixture\.txt)",g["index"]) and SHA.fullmatch(g["trackedSha256"]),"wrong exact initial branch/index/tracked bytes")
def snapshot(repo,platform):
    # Independent read-only Git oracle, invoked only for the runner's exact
    # synthetic local checkout. No Git hook, remote, network or mutation.
    require(platform in PLATFORMS and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")==("Windows" if platform=="windows" else "macOS"),"wrong hosted Git oracle")
    p=P(repo).resolve(strict=True); temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    require(p.name=="FixtureRepo" and p.parent.parent==temp and p.parent.name.startswith(("ge-signed-win-ui-", "ge-signed-mac-delivery.")) and p.is_dir() and (p/".git").is_dir() and not (p/".git").is_symlink() and os.environ.get("GIT_ALLOW_PROTOCOL")=="file" and os.environ.get("GIT_CONFIG_NOSYSTEM")=="1","nonprivate or aliased fixture")
    def git(*args):
        return subprocess.check_output(["git","--no-optional-locks","-C",str(p),*args],timeout=15).decode("utf-8").strip()
    paths=[x for x in ("README.md","fixture.txt") if (p/x).is_file()]
    require(len(paths)==1 and not (p/paths[0]).is_symlink(),"wrong synthetic tracked file")
    tracked=(p/paths[0]).read_bytes();committed=subprocess.check_output(["git","--no-optional-locks","-C",str(p),"show","HEAD:"+paths[0]],timeout=15)
    require(tracked==committed,"tracked worktree differs from exact committed bytes")
    g={"root":git("rev-parse","--show-toplevel"),"common":git("rev-parse","--path-format=absolute","--git-common-dir"),"head":git("rev-parse","HEAD"),"tree":git("rev-parse","HEAD^{tree}"),"branch":git("branch","--show-current"),"status":git("status","--porcelain=v1","--untracked-files=all"),"remotes":git("remote"),"history":git("rev-list","--count","HEAD"),"refs":git("for-each-ref","--format=%(refname) %(objectname)"),"index":git("ls-files","--stage"),"trackedSha256":hashlib.sha256(tracked).hexdigest()}
    valid_git(g,str(p),platform);return g
def win_rect(row):
    require(isinstance(row,dict) and set(row)=={"left","top","right","bottom"} and all(type(v) is int and -2**31<=v<2**31 for v in row.values()),"malformed native physical rectangle")
    return row
def win_positive(rect):
    return rect["right"]>rect["left"] and rect["bottom"]>rect["top"]
def win_inverted(rect):
    return rect["right"]<rect["left"] or rect["bottom"]<rect["top"]
def win_intersects(rect,desktop):
    return win_positive(rect) and rect["left"]<desktop["right"] and rect["right"]>desktop["left"] and rect["top"]<desktop["bottom"] and rect["bottom"]>desktop["top"]
def win_classify(row,desktop):
    """Independent fail-closed replay of Windows-visible-pixel classification.

    Only the two exact frozen upstream message targets and objectively absent
    screen pixels. No arbitrary size or toolkit exception.
    Unknown or changing geometry and possible onscreen windows count as such.
    """
    require(set(row)=={"hwnd","pid","stableOwner","visibleStyle","minimized","fullKnown","frameKnown","clientKnown","cloakKnown","cloak","ownerHwnd","windowClass","title","titleKnown","styleKnown","exStyleKnown","style","exStyle","full","frame","client","classification"},"wrong native raw roster schema")
    require(positive(row["hwnd"]) and positive(row["pid"]) and type(row["ownerHwnd"]) is int and row["ownerHwnd"]>=0 and isinstance(row["windowClass"],str) and len(row["windowClass"])<=255 and type(row["cloak"]) is int,"invalid actual HWND metadata")
    require(isinstance(row["title"],str) and len(row["title"])<=255 and all(type(row[k]) is int and 0<=row[k]<2**32 for k in ("style","exStyle")),"invalid raw title or unsigned styles")
    require(all(type(row[k]) is bool for k in ("stableOwner","visibleStyle","minimized","fullKnown","frameKnown","clientKnown","cloakKnown","titleKnown","styleKnown","exStyleKnown")),"wrong native observation flag")
    f,v,c=(win_rect(row[k]) for k in ("full","frame","client"));win_rect(desktop);require(win_positive(desktop),"invalid actual desktop geometry")
    if not row["stableOwner"]:return "unknown"
    helpers={"io.github.flowforever.gitdesktop-sic":("io.github.flowforever.gitdesktop-siw","single-instance"),"Tao Thread Event Target":("","tao-event-target")}
    # Exact full observed #245 runtime style (WS_CLIPSIBLINGS addition),
    # not the upstream SetWindowLongPtr creation request or a bit mask.
    if row["windowClass"] in helpers:
        title,kind=helpers[row["windowClass"]]
        small={"left":0,"top":0,"right":16,"bottom":16};blank={"left":0,"top":0,"right":0,"bottom":0}
        if (row["title"]==title and all(row[k] for k in ("visibleStyle","fullKnown","frameKnown","clientKnown","cloakKnown","titleKnown","styleKnown","exStyleKnown")) and not row["minimized"] and row["cloak"]==row["ownerHwnd"]==0 and row["style"]==0x94000000 and row["exStyle"]==0x080800A0 and f==v==small and c==blank):
            return "proven-helper-"+kind
        return "unknown"
    if not row["visibleStyle"]:return "hidden-style"
    if row["minimized"]:return "minimized"
    if row["cloakKnown"] and not 0<=row["cloak"]<=7:return "unknown"
    if row["cloakKnown"] and row["cloak"]!=0:return "dwm-cloaked"
    if row["fullKnown"] and row["clientKnown"] and not win_positive(f) and not win_positive(c) and (not row["frameKnown"] or not win_positive(v)):
        return "unknown" if win_inverted(f) or win_inverted(c) or (row["frameKnown"] and win_inverted(v)) else "empty-window"
    if not all(row[k] for k in ("fullKnown","frameKnown","cloakKnown")) or not win_positive(f) or not win_positive(v):return "unknown"
    full,frame=win_intersects(f,desktop),win_intersects(v,desktop)
    if not full and not frame:return "off-desktop"
    if full and frame:return "onscreen"
    return "unknown"
def verify_windows_rosters(root,first,restored,dup):
    path=root/"restart-window-rosters.jsonl"
    require(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink() and path.stat().st_nlink==1 and 0<path.stat().st_size<4_000_000,"missing/aliased/oversized actual owned HWND roster")
    def unique(pairs):
        out={}
        for k,v in pairs:require(k not in out,"duplicate roster key");out[k]=v
        return out
    rows=[json.loads(line,object_pairs_hook=unique) for line in path.read_text(encoding="utf-8-sig").splitlines()]
    count=dup["observations"];require(positive(count) and count<=1000 and len(rows)==2*count+4,"actual duplicate poll roster incomplete")
    a,b=first["runtime"],restored["runtime"]
    expected=[("pre-duplicate",a["pid"],a["window"])]+[v for _ in range(count) for v in (("duplicate-poll-primary",a["pid"],a["window"]),("duplicate-poll-child",dup["duplicatePid"],0))]+[("post-duplicate",a["pid"],a["window"]),("first-normal-close",a["pid"],a["window"]),("restored-normal-close",b["pid"],b["window"])]
    for row,want in zip(rows,expected):
        require(set(row)=={"stage","pid","expectedHwnd","desktop","windows","possibleOnscreen"} and (row["stage"],row["pid"],row["expectedHwnd"])==want,"wrong actual roster stage/PID/window")
        desktop=win_rect(row["desktop"]);require(win_positive(desktop),"invalid desktop")
        windows=row["windows"];require(isinstance(windows,list) and len(windows)<=128 and len(set(w["hwnd"] for w in windows))==len(windows),"duplicate or excessive HWNDs")
        possible=[]
        kinds=[win_classify(w,desktop) for w in windows]
        require(all(kinds.count(k)<=1 for k in ("proven-helper-single-instance","proven-helper-tao-event-target")),"duplicate exact message targets")
        for w in windows:
            require(w["pid"]==want[1],"foreign HWND in owned native roster")
            verdict=win_classify(w,desktop)
            require(w["classification"]==verdict,"native roster classification replay mismatch")
            if verdict in ("onscreen","unknown"):possible.append(w["hwnd"])
        require(row["possibleOnscreen"]==possible and possible==([want[2]] if want[2] else []),"actual additional or unknown possible screen window")
        if want[2]:
            require(sum(w["hwnd"]==want[2] and w["classification"]=="onscreen" for w in windows)==1,"primary not proven actual onscreen")
    return {"rows":len(rows),"sha256":digest(path),"classification":"no additional or ambiguous possible onscreen top-level windows"}
def _verify(root,*,grid_only):
    root=P(root).resolve(strict=True)
    context=read(root/"native-ui-package-proof.json")
    platform=context["platform"]; require(platform in PLATFORMS and context["version"]==VERSION and context["releaseCommit"]==BASE and tuple(context["asset"][k] for k in ("name","bytes","digest"))==SLOTS[platform],"wrong signed input identity")
    require(SHA.fullmatch(context["asset"]["digest"].removeprefix("sha256:")) and context["asset"]["digest"].startswith("sha256:") and positive(context["asset"]["bytes"]) and SHA.fullmatch(context["signatureProofSha256"]),"wrong package digest or independent signature proof")
    producer=context["producer"]
    require(tuple(producer[k] for k in ("jobId","artifactId","metadataSize","sha256"))==PRODUCERS[platform] and producer["conclusion"]=="success" and producer["artifactName"]==f"nonadmission-signed-package-input-52100149088-attempt-1-{platform}" and producer["jobName"]==f"NON-ADMISSION signed package producer ({platform})","wrong exact prior producer archive")
    provenance=read(root/"producer-artifact-provenance.json")
    require(provenance["producer"]==producer and provenance["platform"]==platform and provenance["context"]==context["context"] and provenance["tree"]==context["sourceTree"] and provenance["producerContext"]==PRIOR_CONTEXT and provenance["producerTree"]==PRIOR_TREE and provenance["reusePolicy"]=="immutable-published-release-prior-producer-v1" and provenance["caseResultsReused"] is False and provenance["consumerSignatureReverified"] is True,"foreign or unverified producer reuse")
    require(context["context"]["run"]!=PRIOR_CONTEXT["run"] and provenance["manifestSha256"]==digest(root/"transfer-manifest.json") and provenance["producerSignatureProofSha256"]==digest(root/"producer-signature-verification.json") and provenance["producerSourceIdentitySha256"]==digest(root/"producer-source-identity.json") and provenance["consumerSignatureProofSha256"]==context["signatureProofSha256"],"raw manifest/prior signature/current signature receipts changed")
    manifest=read(root/"transfer-manifest.json")
    require(manifest["context"]==PRIOR_CONTEXT and manifest["tree"]==PRIOR_TREE and manifest["platform"]==platform and manifest["producerJobId"]==producer["jobId"] and manifest["files"][VERSION+"/"+context["asset"]["name"]]=={"size":context["asset"]["bytes"],"sha256":context["asset"]["digest"][7:]},"foreign package transfer manifest")
    pin=read(root/"updater-signature-verification.json")
    require(digest(root/"updater-signature-verification.json")==context["signatureProofSha256"] and pin["platform"]==platform and pin["outcome"]=="subchecks-passed","signed input proof changed")
    require(pin["sourceSha"]==context["context"]["source"] and pin["sourceTree"]==context["sourceTree"] and str(pin["githubRunId"])==str(context["context"]["run"]) and pin["githubRunAttempt"]==context["context"]["attempt"] and pin["sourceIdentity"]["productEquivalent"] is True and pin["sourceIdentity"]["baselineSha"]==BASE and pin["sourceIdentity"]["nonTestChanges"]==[] and pin["platformsVerified"]==[platform],"signature source mismatch")
    releases=pin["releases"]
    require([r["version"] for r in releases]==["0.15.110",VERSION],"wrong signed package pair")
    for release in releases:
        sig=release["assets"]
        require(len(sig)==1 and sig[0]["platform"]==platform and sig[0]["payloadSignatureVerified"] is True and sig[0]["trustedCommentSignatureVerified"] is True,"signature verification missing")
    i=read(root/"restart-initial.json");repo=i["repo"];profile=i["profile"]
    require(i["registration"]==[] and i["profileAbsentBefore"] is True and i["nativeEntry"]==("shell-open-folder" if platform=="windows" else "create-repo-dialog") and i["noAccount"] is True,"need actual fresh unregistered fixture")
    expected=ids(repo,platform)
    first=read(root/"restart-first.json");restored=read(root/"restart-restored.json")
    shots=[]
    for row,phase in ((first,"first"),(restored,"restored")):
        w=row["runtime"]; selection=row["selected"]; ex=row["exit"]
        require(row["phase"]==phase and row["repo"]==repo and w["profile"]==profile and same_path(row["registered"],repo,platform),"phase repo/profile identity changed")
        require(w["platform"]==platform and positive(w["pid"]) and positive(w["window"]) and isinstance(w["start"],str) and bool(w["start"]) and SHA.fullmatch(w["exeSha256"]) and w["version"]==VERSION,"exact actual runtime identity missing")
        require(w["sourceAssetSha256"]==context["asset"]["digest"][7:] and w["packageUnchanged"] is True,"runtime package identity changed")
        require(selection["pid"]==w["pid"] and selection["window"]==w["window"] and selection["id"]==expected["tab"] and selection["selected"] is True and selection["foregroundOwned"] is True and selection["nativeAccessibility"] is True,"exact selected native checkout missing")
        require(selection["role"] in (("ControlType.TabItem",) if platform=="windows" else ("AXRadioButton","AXTab","AXTabButton")),"wrong native selected tab role")
        shot=png(raw_path(root,phase+"-selected.png"));require(selection["screenshot"]==phase+"-selected.png" and selection["screenshotSha256"]==shot["sha256"],"native selection screenshot mismatch");shots.append(shot)
        require(ex["pid"]==w["pid"] and ex["window"]==w["window"] and ex["normalRequest"]==("CloseMainWindow" if platform=="windows" else "targeted native Cmd+Q") and type(ex["exitCode"]) is int and ex["exitCode"]==0 and all(ex[k] is True for k in ("exactPidAbsent","exactWindowAbsent","ownedInstanceAbsent")) and ex["forcedTermination"] is False,"normal exit/retirement not proved")
        valid_git(row["git"],repo,platform)
        require(row["exactOneRegistration"] is True,"registration ambiguity")
    a,b=first["runtime"],restored["runtime"]
    require(a["pid"]!=b["pid"] and a["start"]!=b["start"] and a["exe"]==b["exe"] and a["exeSha256"]==b["exeSha256"] and first["git"]==restored["git"],"restart or exact Git state not proved")
    if grid_only:
        expected_scope={"mode":"macos-persisted-grid-only","duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False}
        require(platform=="macos" and json.dumps(read(root/"grid-only-scope.json"),sort_keys=True)==json.dumps(expected_scope,sort_keys=True) and not any(root.glob("duplicate-*")) and not (root/"restart-duplicate.json").exists() and not (root/"signed-core-open-restart.json").exists() and not (root/"macos-kernel-proof.json").exists(),"mixed or foreign grid-only artifact")
        dup=None
    else:
        require(not (root/"grid-only-scope.json").exists(),"grid-only artifact cannot satisfy integrated core proof")
        dup=read(root/"restart-duplicate.json")
        require(dup["primaryPid"]==a["pid"] and positive(dup["duplicatePid"]) and dup["duplicatePid"] not in (a["pid"],b["pid"]) and type(dup["exitCode"]) is int and dup["exitCode"]==0 and positive(dup["observations"]) and dup["selectedAfterDuplicate"]==expected["tab"] and all(dup[k] is True for k in ("sameProfile","onlyPrimaryWindow","primaryIdentityUnchanged","duplicateAbsent")),"duplicate instance proof missing")
    require(restored["reopenedFromPersistedGrid"] is True and restored["noArgumentLaunch"] is True and restored["gridId"]==ids(restored["registered"],platform)["grid"],"must reopen from persisted repository without native ingress replay")
    roster=verify_windows_rosters(root,first,restored,dup) if platform=="windows" else None
    end=read(root/"restart-cleanup.json")
    require(all(end[k] is True for k in ("fixtureRemoved","profileRemoved","bundleOrInstallRemoved","signedAssetUnchanged","gitUnchanged","noFixtureAppRunning")) and end["forcedCleanup"] is False,"exact successful cleanup not proved")
    if grid_only:
        return {"schemaVersion":1,"scope":"actual signed Mac persisted-grid subcheck only","platform":platform,"version":VERSION,"sourceSha":context["context"]["source"],"sourceTree":context["sourceTree"],"producer":context["producer"],"asset":context["asset"],"repo":repo,"profile":profile,"runtime":[a,b],"git":first["git"],"screenshots":shots,"normalBothExits":True,"duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False,"physicalClaim":False,"automaticTabRestoreClaim":False}
    return {"schemaVersion":1,"scope":"actual signed Win/macOS app core open/restart non-admission","platform":platform,"version":VERSION,"sourceSha":context["context"]["source"],"sourceTree":context["sourceTree"],"producer":context["producer"],"asset":context["asset"],"repo":repo,"profile":profile,"runtime":[a,b],"git":first["git"],"duplicate":dup,"screenshots":shots,"normalBothExits":True,"caseAdmitted":False,"baselineAdmission":False,"physicalClaim":False,"automaticTabRestoreClaim":False,**({"windowsNativeRoster":roster} if roster is not None else {})}
def verify(root):return _verify(root,grid_only=False)
def verify_grid_only(root):return _verify(root,grid_only=True)
if __name__=="__main__":
    if sys.argv[1]=="snapshot":print(json.dumps(snapshot(sys.argv[3],sys.argv[2]),sort_keys=True))
    elif sys.argv[1]=="ids":print(json.dumps(ids(sys.argv[3],sys.argv[2])))
    elif sys.argv[1]=="verify":
        root=P(sys.argv[2]).resolve(strict=True);emit(root/"signed-core-open-restart.json",verify(root))
    else:raise ValueError("unsupported exact test mode")
