"""Exact disposable local file-only Git fixture, seed and independent GUI readback.
CLI writes are fixed synthetic setup/seed only; never a substitute for GUI sync.
"""
import hashlib,os,pathlib,re,shutil,subprocess,sys
P=pathlib.Path
FILE="e2e-file.txt";INCOMING="incoming.txt"
BASE=b"base\n";ARRIVAL=b"synthetic remote incoming\n";OUTGOING=b"base\nlocal outgoing\n";REMOTE_OVERLAP=b"remote overlap\n";DIRTY=b"local dirty overlap\n"
PHASES=("baseline","incoming","fetched","pulled","outgoing","pushed","conflict","conflict-fetched","cancelled","post-exit")
HEX=re.compile(r"[0-9a-f]{40}")
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def safe_dir(p):
    need(p.is_dir() and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)() and p.resolve()==p,"redirected or absent synthetic fixture dir")
def safe_file(p):
    need(p.is_file() and not p.is_symlink() and getattr(p.stat(),"st_nlink",0)==1 and p.resolve()==p and 0<p.stat().st_size<=128,"foreign synthetic tracked file")
    return p.read_bytes()
def paths(root):
    root=P(root)
    need(root.is_absolute() and re.fullmatch(r"ge-signed-mac-delivery\.[A-Za-z0-9_]{8}",root.name),"wrong disposable root")
    safe_dir(root)
    return root/"FixtureRepo",root/"FixtureRemote.git",root/"FixturePublisher"
def env():
    # no caller-supplied Git config or credential plumbing
    keep=("PATH","TMPDIR","HOME")
    e={k:os.environ[k] for k in keep if k in os.environ}
    e.update(GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL=os.devnull,GIT_ALLOW_PROTOCOL="file",GIT_TERMINAL_PROMPT="0",GIT_OPTIONAL_LOCKS="0",GIT_CONFIG_COUNT="0",LC_ALL="C")
    return e
def git(p,*args):
    gitexe=shutil.which("git");need(gitexe is not None,"Git unavailable")
    r=subprocess.run([gitexe,"--no-optional-locks","-C",str(p),*args],env=env(),capture_output=True,timeout=20)
    need(r.returncode==0,"fixed disposable Git operation failed: "+args[0])
    return r.stdout
def text(p,*args):return git(p,*args).decode("utf8").rstrip("\r\n")
def validate_repo(p,bare=False):
    safe_dir(p)
    if not bare:safe_dir(p/".git");need(P(text(p,"rev-parse","--show-toplevel")).resolve()==p and P(text(p,"rev-parse","--absolute-git-dir")).resolve()==p/".git","wrong exact checkout")
    else:need(text(p,"rev-parse","--is-bare-repository")=="true" and P(text(p,"rev-parse","--absolute-git-dir")).resolve()==p,"wrong isolated bare remote")
# Git's Darwin init/clone probes the filesystem and writes exactly one
# core.precomposeunicode boolean. It only affects non-ASCII path normalization;
# all fixture paths/file names are fixed ASCII. No other new key authorized.
# https://github.com/git/git/blob/v2.49.0/compat/precompose_utf8.c
CONFIG_NAME=re.compile(r"(core\.(repositoryformatversion|filemode|bare|logallrefupdates|autocrlf|symlinks|ignorecase|hookspath)|user\.(name|email)|commit\.gpgsign|remote\.origin\.(url|pushurl|fetch)|branch\.main\.(remote|merge)|push\.default)")
last_config_diagnostic=None
def config_roster(entries,precompose,platform):
    global last_config_diagnostic
    need(len(entries)<=64 and all(isinstance(k,str) and 0<len(k)<=256 for k in entries),"unbounded local config roster")
    unrecognized=[k for k in entries if not CONFIG_NAME.fullmatch(k) and k!="core.precomposeunicode"]
    n=entries.count("core.precomposeunicode")
    status="absent" if n==0 and not precompose else precompose[0] if n==len(precompose)==1 and precompose[0] in ("true","false") else "invalid"
    last_config_diagnostic={"knownKeyCount":len(entries)-len(unrecognized)-n,"unknownKeyCount":len(unrecognized),"precomposeUnicodeCount":n,"precomposeUnicodeClass":status,"duplicateKeyCount":len(entries)-len(set(entries)),"darwin":platform=="darwin","noAction":True,"baselineAdmission":False}
    need(not unrecognized and len(entries)==len(set(entries)) and (status=="absent" or platform=="darwin" and status in ("true","false")),"unexpected local Git config")
    return last_config_diagnostic
def remote(p,bare):
    url=bare.as_uri()
    need(text(p,"remote")=="origin" and text(p,"remote","get-url","--all","origin")==url and text(p,"remote","get-url","--push","--all","origin")==url,"foreign fetch/push destination")
    for k,v in (("remote.origin.url",url),("remote.origin.pushurl",url),("remote.origin.fetch","+refs/heads/*:refs/remotes/origin/*"),("branch.main.remote","origin"),("branch.main.merge","refs/heads/main")):
        need(text(p,"config","--local","--get-all",k)==v,"unexpected exact local remote config")
    # Refuse extra worktrees, alternates, hooks and credential/config includes.
    common=p/".git"
    need(not (common/"objects"/"info"/"alternates").exists() and not (common/"worktrees").exists(),"shared Git state")
    raw=git(p,"config","--local","--no-includes","--null","--list","--name-only")
    need(0<len(raw)<=16384 and raw.endswith(b"\0"),"invalid local Git config name roster")
    entries=raw[:-1].decode("utf8").split("\0")
    precompose=[]
    if "core.precomposeunicode" in entries:
        values=git(p,"config","--local","--no-includes","--null","--get-all","core.precomposeunicode")
        need(0<len(values)<=1024 and values.endswith(b"\0"),"invalid Darwin path config value roster")
        precompose=values[:-1].decode("utf8").split("\0")
    config_roster(entries,precompose,sys.platform)
    need(text(p,"config","--local","--get-all","core.hooksPath")==str(p.parent/"FixtureEmptyHooks"),"wrong hooks policy")
    safe_dir(p.parent/"FixtureEmptyHooks");need(not list((p.parent/"FixtureEmptyHooks").iterdir()),"fixture hooks not empty")
def init_config(p,root):
    for k,v in (("user.name","GitEverything Test"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("core.autocrlf","false"),("core.hooksPath",str(root/"FixtureEmptyHooks")),("push.default","simple")):
        git(p,"config","--local",k,v)
def ensure_refs(p,bare=False):
    rows=text(p,"for-each-ref","--format=%(refname) %(objectname)").splitlines()
    result={}
    for row in rows:
        ref,sep,oid=row.partition(" ");need(sep and HEX.fullmatch(oid) and ref not in result and ref in ({"refs/heads/main"} if bare else {"refs/heads/main","refs/remotes/origin/main","refs/remotes/origin/HEAD"}),"unexpected ref roster")
        result[ref]=oid
    need("refs/heads/main" in result and (bare or "refs/remotes/origin/main" in result),"missing exact ref")
    if not bare and "refs/remotes/origin/HEAD" in result:
        need(text(p,"symbolic-ref","refs/remotes/origin/HEAD")=="refs/remotes/origin/main" and result["refs/remotes/origin/HEAD"]==result["refs/remotes/origin/main"],"foreign tracking alias")
    return result
def tree_data(p):
    rows=text(p,"ls-tree","HEAD").splitlines();result={}
    for r in rows:
        info,sep,name=r.partition("\t");parts=info.split()
        need(sep and name in (FILE,INCOMING) and name not in result and len(parts)==3 and parts[:2]==["100644","blob"] and HEX.fullmatch(parts[2]),"unexpected tracked tree")
        data=git(p,"show","HEAD:"+name);need(blob(data)==parts[2] and data in (BASE,ARRIVAL,OUTGOING,REMOTE_OVERLAP),"tree bytes outside synthetic roster")
        result[name]={"oid":parts[2],"sha256":sha(data)}
    need(FILE in result,"fixture missing file")
    return result
def local_state(p,bare):
    validate_repo(p);remote(p,bare)
    dirs={x.name for x in p.iterdir()};need(dirs in ({".git",FILE},{".git",FILE,INCOMING}),"unexpected checkout file roster")
    refs=ensure_refs(p)
    head=text(p,"rev-parse","HEAD");need(head==refs["refs/heads/main"] and text(p,"symbolic-ref","--short","HEAD")=="main","wrong local branch")
    working={n:sha(safe_file(p/n)) for n in (FILE,INCOMING) if (p/n).exists()}
    index={}
    for r in text(p,"ls-files","--stage").splitlines():
        info,sep,n=r.partition("\t");parts=info.split()
        need(sep and n in working and n not in index and len(parts)==3 and parts[0]=="100644" and parts[2]=="0" and HEX.fullmatch(parts[1]),"wrong exact index")
        b=git(p,"show",":"+n);need(blob(b)==parts[1],"wrong index bytes");index[n]={"oid":parts[1],"sha256":sha(b)}
    need(set(index)==set(working) and not text(p,"stash","list"),"unexpected stash or index path")
    return {"head":head,"refs":refs,"tree":text(p,"rev-parse","HEAD^{tree}"),"treeData":tree_data(p),"history":int(text(p,"rev-list","--count","HEAD")),"parents":text(p,"rev-list","--parents","-n1","HEAD").split(),"message":text(p,"log","-1","--format=%s"),"index":index,"working":working,"status":text(p,"status","--porcelain=v1","--untracked-files=all")}
def bare_state(bare):
    validate_repo(bare,True);refs=ensure_refs(bare,True);head=text(bare,"rev-parse","HEAD")
    need(refs=={"refs/heads/main":head} and text(bare,"symbolic-ref","HEAD")=="refs/heads/main","wrong bare remote state")
    return {"head":head,"refs":refs,"tree":text(bare,"rev-parse","HEAD^{tree}"),"treeData":tree_data(bare),"parents":text(bare,"rev-list","--parents","-n1","HEAD").split()}
def snapshot(root):
    repo,bare,pub=paths(root)
    return {"repo":local_state(repo,bare),"bare":bare_state(bare),"publisher":local_state(pub,bare),"remoteUri":bare.as_uri()}
def clean(s):return s["status"]=="" and s["index"]==s["treeData"] and s["working"]=={n:v["sha256"] for n,v in s["treeData"].items()}
def same_commit(a,b):return all(a[k]==b[k] for k in ("head","tree","treeData","parents"))
def tracking(s,new,allow_alias=False):
    refs=dict(s["refs"]);refs["refs/remotes/origin/main"]=new
    if "refs/remotes/origin/HEAD" in refs or allow_alias:refs["refs/remotes/origin/HEAD"]=new
    return refs
def state_shape(s):
    need(set(s)=={"repo","bare","publisher","remoteUri"} and isinstance(s["remoteUri"],str) and re.fullmatch(r"file:///[^?#]+/ge-signed-mac-delivery\.[A-Za-z0-9_]{8}/FixtureRemote\.git",s["remoteUri"]),"wrong sync fixture receipt scope")
    known={sha(x):blob(x) for x in (BASE,ARRIVAL,OUTGOING,REMOTE_OVERLAP,DIRTY)}
    def data(row):
        need(isinstance(row,dict) and set(row) in ({FILE},{FILE,INCOMING}),"unexpected fixture file proof")
        for k,v in row.items():
            need(set(v)=={"oid","sha256"} and v["sha256"] in known and known[v["sha256"]]==v["oid"],"wrong synthetic fingerprint")
    for key in ("repo","publisher","bare"):
        row=s[key];required={"head","refs","tree","treeData","parents"}
        if key!="bare":required|={"history","message","index","working","status"}
        need(set(row)==required and all(HEX.fullmatch(row[k]) for k in ("head","tree")) and isinstance(row["parents"],list) and 1<=len(row["parents"])<=2 and row["parents"][0]==row["head"] and all(HEX.fullmatch(x) for x in row["parents"]),"wrong Git state receipt")
        refs=row["refs"];need(isinstance(refs,dict) and refs.get("refs/heads/main")==row["head"] and all(HEX.fullmatch(x) for x in refs.values()),"wrong main ref")
        if key=="bare":need(refs=={"refs/heads/main":row["head"]},"foreign bare ref")
        else:
            need(set(refs) in ({"refs/heads/main","refs/remotes/origin/main"},{"refs/heads/main","refs/remotes/origin/main","refs/remotes/origin/HEAD"}) and ("refs/remotes/origin/HEAD" not in refs or refs["refs/remotes/origin/HEAD"]==refs["refs/remotes/origin/main"]),"foreign tracking refs")
            need(type(row["history"]) is int and 1<=row["history"]<=4 and row["status"] in (""," M "+FILE) and isinstance(row["message"],str),"wrong local history/status")
            data(row["index"]);need(set(row["working"])==set(row["index"]) and all(v in known for v in row["working"].values()),"wrong working file proof")
        data(row["treeData"])
        payload=b"".join(b"100644 "+name.encode("ascii")+b"\0"+bytes.fromhex(row["treeData"][name]["oid"]) for name in sorted(row["treeData"]))
        need(hashlib.sha1(b"tree "+str(len(payload)).encode()+b"\0"+payload).hexdigest()==row["tree"],"Git tree object hash does not match exact entries")
def phase_verify(phase,a,b):
    state_shape(a);state_shape(b)
    x,y=a["repo"],b["repo"];old,new=a["bare"],b["bare"];ap,bp=a["publisher"],b["publisher"]
    need(a["remoteUri"]==b["remoteUri"],"remote identity changed")
    if phase in ("incoming","conflict"):
        need(new["head"]!=old["head"] and new["parents"]==[new["head"],old["head"]] and same_commit(bp,new) and clean(bp) and bp["refs"]["refs/remotes/origin/main"]==new["head"],"wrong publisher seed")
        if phase=="incoming":
            need(x==y and new["treeData"]=={FILE:old["treeData"][FILE],INCOMING:{"oid":blob(ARRIVAL),"sha256":sha(ARRIVAL)}},"incoming seed altered local checkout")
        else:
            need(y=={**x,"working":{**x["working"],FILE:sha(DIRTY)},"status":" M "+FILE} and new["treeData"]=={FILE:{"oid":blob(REMOTE_OVERLAP),"sha256":sha(REMOTE_OVERLAP)},INCOMING:old["treeData"][INCOMING]},"conflict seed altered unintended state")
    elif phase in ("fetched","conflict-fetched"):
        need(old==new and ap==bp and x["refs"]["refs/remotes/origin/main"]!=new["head"] and y=={**x,"refs":tracking(x,new["head"],"refs/remotes/origin/HEAD" in y["refs"])},"Fetch changed protected state or failed exact tracking transition")
    elif phase=="pulled":
        need(old==new and ap==bp and clean(x) and clean(y) and y["history"]==x["history"]+1 and same_commit(y,new) and y["parents"]==[y["head"],x["head"]] and y["refs"]=={**x["refs"],"refs/heads/main":new["head"]},"wrong actual fast-forward pull")
    elif phase=="outgoing":
        need(old==new and ap==bp and clean(x) and clean(y) and y["parents"]==[y["head"],x["head"]] and y["history"]==x["history"]+1 and y["treeData"]=={**x["treeData"],FILE:{"oid":blob(OUTGOING),"sha256":sha(OUTGOING)}} and y["refs"]=={**x["refs"],"refs/heads/main":y["head"]},"wrong outgoing setup")
    elif phase=="pushed":
        need(ap==bp and same_commit(y,new) and new["parents"]==[new["head"],old["head"]] and new["head"]!=old["head"] and clean(x) and y=={**x,"refs":tracking(x,new["head"])},"Push altered local bytes/other refs or failed exact remote")
    elif phase in ("cancelled","post-exit"):
        need(a==b and y["status"]==" M "+FILE and y["working"][FILE]==sha(DIRTY),"dirty protected state changed")
    else:raise ValueError("unknown phase")
def baseline(s):
    state_shape(s)
    x=s["repo"];b=s["bare"];p=s["publisher"]
    need(clean(x) and clean(p) and x["history"]==p["history"]==1 and same_commit(x,b) and same_commit(p,b) and x["treeData"]=={FILE:{"oid":blob(BASE),"sha256":sha(BASE)}} and x["refs"]["refs/remotes/origin/main"]==b["head"] and p["refs"]["refs/remotes/origin/main"]==b["head"],"wrong local sync baseline")
def setup(root):
    repo,bare,pub=paths(root);validate_repo(repo);need(not bare.exists() and not pub.exists() and not (root/"FixtureEmptyHooks").exists(),"fixture setup not fresh")
    (root/"FixtureEmptyHooks").mkdir();init_config(repo,root)
    bare.mkdir();git(bare,"init","--bare","-b","main")
    git(repo,"remote","add","origin",bare.as_uri());git(repo,"remote","set-url","--push","origin",bare.as_uri());git(repo,"push","-u","origin","main")
    git(root,"clone","--no-local","--branch","main",bare.as_uri(),"FixturePublisher");init_config(pub,root)
    git(pub,"remote","set-url","--push","origin",bare.as_uri())
    s=snapshot(root);baseline(s);return s
def seed(root,phase,before):
    repo,bare,pub=paths(root);need(snapshot(root)==before,"fixture changed before fixed seed")
    if phase=="incoming":
        baseline(before);(pub/INCOMING).write_bytes(ARRIVAL);git(pub,"add","--",INCOMING);git(pub,"commit","-m","fixture incoming");git(pub,"push","origin","main")
    elif phase=="outgoing":
        need(clean(before["repo"]) and same_commit(before["repo"],before["bare"]) and before["repo"]["history"]==2,"wrong outgoing seed boundary")
        (repo/FILE).write_bytes(OUTGOING);git(repo,"add","--",FILE);git(repo,"commit","-m","fixture outgoing")
    elif phase=="conflict":
        need(clean(before["repo"]) and same_commit(before["repo"],before["bare"]) and before["repo"]["history"]==3,"wrong conflict seed boundary")
        git(pub,"fetch","origin");git(pub,"merge","--ff-only","origin/main")
        (pub/FILE).write_bytes(REMOTE_OVERLAP);git(pub,"add","--",FILE);git(pub,"commit","-m","fixture conflict");git(pub,"push","origin","main")
        (repo/FILE).write_bytes(DIRTY)
    else:raise ValueError("unknown seed")
    s=snapshot(root);phase_verify(phase,before,s);return s

# Offline native receipt policy; source driver is inert until dedicated route
# is independently reviewed. Pure Git seed tests do not produce these receipts.
def verify_receipts(out):
    import importlib.util
    def load(name):
        spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
    rp=load("e2e-signed-winmac-open-restart-proof");mac=load("e2e-signed-macos-core-kernel-proof");delivery=load("e2e-packaged-macos-portable-delivery")
    out=P(out).resolve(strict=True)
    def read(n):return rp.read(out/n)
    states={phase:read("sync-"+phase+".json") for phase in PHASES[:-1]}
    baseline(states["baseline"])
    for a,b in zip(PHASES,PHASES[1:-1]):phase_verify(b,states[a],states[b])
    ingress=read("sync-ingress.json");runtime=ingress["runtime"];repo=ingress["registered"];root=P(repo).parent
    bundle=root/"install/GitEverything.app";exe=str(bundle/"Contents/MacOS/gitdesktop-flowforever")
    need(root.parent==P("/Users/runner/work/_temp") and P(repo)==root/"FixtureRepo" and states["baseline"]["remoteUri"]==(root/"FixtureRemote.git").as_uri(),"wrong exact private file remote")
    need(runtime["platform"]=="macos" and runtime["version"]=="0.15.111" and runtime["packageUnchanged"] is True and runtime["exe"]==exe and runtime["profile"]==str(root/"home/Library/Application Support/io.github.flowforever.gitdesktop") and ingress["baselineAdmission"] is False,"wrong exact signed runtime")
    k=mac.kernel(runtime["kernelIdentity"],runtime["pid"],exe)
    ready=read("sync-kernel-readiness.json");win=ready["window"];frame=mac.traversal(win["ready"]["axTraversal"])["windowRect"]
    need(ready["kernelIdentity"]==win["kernelIdentity"]==k and win["pid"]==runtime["pid"] and win["window"]==runtime["window"] and win["foregroundVerified"] is True,"wrong exact ready lifetime")
    def owned(x):return x["pid"]==runtime["pid"] and x["window"]==runtime["window"] and x["kernelIdentity"]==k
    tabid=rp.ids(repo,"macos")["tab"]
    def tab(x):return owned(x) and x["selected"] is True and x["id"]==tabid and x["role"] in ("AXRadioButton","AXTab","AXTabButton") and mac.contained(frame,x["bounds"])
    need(tab(ingress["selected"]),"wrong selected exact fixture")
    def shot(row,name):
        need(row["path"]==name and owned(row) and rp.png(out/name)["sha256"]==row["sha256"],"wrong native screenshot")
    shot(ingress["screenshot"],"sync-selected.png");shot(read("sync-final-screenshot.json"),"sync-cancelled.png")
    mac.grid_action_pair(read("sync-grid-locator.json"),read("sync-grid-action.json"),repo,runtime["window"],k,frame)
    nav=read("sync-repositories-locator.json");navact=read("sync-repositories-action.json")
    need(owned(nav) and owned(navact) and nav["locatorOnly"] is True and navact["globalInputPosted"] is False and nav["repositoryNavigation"]==navact["repositoryNavigation"] and nav["repositoryNavigation"]["id"]=="work-tab-repositories","wrong exact repository navigation")
    copied=read("sync-copied-package.json");pkg=read("native-ui-package-proof.json");name,size,digest=rp.SLOTS["macos"]
    need(copied["bundle"]==str(bundle) and copied["exactExecutableSha256"]==runtime["exeSha256"] and copied["nativeCodeSignVerified"] is True and copied["actualMountReadOnly"] is True and copied["readOnlyAttach"] is True and pkg["asset"]=={"name":name,"bytes":size,"digest":digest} and runtime["sourceAssetSha256"]==digest[7:] and tuple(pkg["producer"][x] for x in ("jobId","artifactId","metadataSize","sha256"))==rp.PRODUCERS["macos"],"wrong exact signed package")
    pull="Pull — 1 commit to pull from origin/main";dialog="Stash your changes and pull?"
    rules={
      "dirty-pull":("sync-pull",pull,"AXButton","Sync actions","AXGroup",None),
      "cancelled":("sync-cancel","Cancel","AXButton",dialog,"AXGroup","dirty-pull")}
    qualification=load("e2e-signed-macos-locator-qualification-scope")
    dialog_census=read("sync-dialog-census-first.json")
    need(dialog_census==read("sync-dialog-census-second.json") and owned(dialog_census) and qualification.protected_dialog_ready(dialog_census,k,win),"wrong exact stable dialog census")
    polls=sorted(out.glob("sync-dialog-readonly-*.json"));checks=sorted(out.glob("sync-dialog-git-*.json"))
    need(2<=len(polls)==len(checks)<=24,"wrong bounded passive dialog roster")
    need([p.name for p in polls]==["sync-dialog-readonly-%02d.json"%i for i in range(1,len(polls)+1)] and [p.name for p in checks]==["sync-dialog-git-%02d.json"%i for i in range(1,len(checks)+1)],"wrong exact passive dialog receipt sequence")
    for p,g in zip(polls,checks):
        row=rp.read(p);need(owned(row) and rp.read(g)==states["conflict-fetched"],"dirty Pull altered protected Git during passive wait")
        qualification.protected_dialog_ready(row,k,win)
    need(rp.read(polls[-2])==rp.read(polls[-1])==dialog_census,"final two dialog receipts not exact")
    history={}
    def control(x,rule):
        op,label,role,ancestor,ancestor_role,previous=rule
        need(x["pid"]==runtime["pid"] and x["window"]==runtime["window"] and x["operation"]==op and x["label"]==label and x["role"]==role and x["ancestorLabel"]==ancestor and x["ancestorRole"]==ancestor_role and x["enabled"] is x["unique"] is x["pressAvailable"] is True and x["actionStatus"]==0 and x["popup"] is (previous is not None) and x["windowBounds"]==frame and mac.contained(frame,x["ancestorBounds"]) and mac.contained(x["ancestorBounds"],x["bounds"]),"wrong exact native control proof")
        if op=="sync-tools":
            q=x["qualifiedProjection"]
            need(q["title"]==q["description"]=="Repository tools" and q["expanded"] is False and q["bannerRole"]=="AXGroup" and q["bannerSubrole"]=="AXLandmarkBanner" and q["groupRole"]=="AXGroup" and mac.contained(x["ancestorBounds"],q["bannerBounds"]) and mac.contained(q["bannerBounds"],q["groupBounds"]) and mac.contained(q["groupBounds"],x["bounds"]),"wrong qualified Tools projection")
        if previous is None:need(tab(x["repoTab"]),"native action not bound selected fixture")
        else:need("repoTab" not in x,"popup not bound through previous selected fixture")
    for phase,rule in rules.items():
        loc=read("sync-"+phase+"-locator.json");act=read("sync-"+phase+"-action.json");sel=read("sync-"+phase+"-selection.json")
        need(owned(loc) and owned(act) and loc["operation"]==act["operation"]==rule[0] and loc["locatorOnly"] is True and act["once"] is True and act["globalInputPosted"] is False and loc["control"]==act["control"],"wrong exact one-shot native control pair")
        control(loc["control"],rule)
        if phase=="cancelled":qualification.match_popup(dialog_census,loc["control"],"qual-sync-dialog",k)
        previous=rule[-1];need(sel["registered"]==repo and sel["previousPhase"]==previous and tab(sel["selected"]),"wrong exact popup/selection link")
        if previous:need(sel["selected"]==history[previous],"wrong preceding native selected fixture")
        history[phase]=sel["selected"]
    offer=read("sync-dirty-offer.json");need(owned(offer) and offer["locatorOnly"] is True and offer["operation"]=="sync-offer","dirty consent offer absent")
    control(offer["control"],("sync-offer","Stash and reapply","AXButton",dialog,"AXGroup","dirty-pull"))
    qualification.match_popup(dialog_census,offer["control"],"qual-sync-dialog",k)
    need({p.name for p in out.glob("sync-*-action.json")}=={"sync-"+p+"-action.json" for p in rules}|{"sync-grid-action.json","sync-repositories-action.json"},"unexpected native action roster")
    retired_first=read("sync-post-cancel-census-first.json");retired_second=read("sync-post-cancel-census-second.json")
    need(retired_first==retired_second and owned(retired_first) and qualification.protected_dialog_absent(retired_first,k,win),"exact dirty consent dialog not conclusively retired")
    exit=read("sync-exit.json");need(exit["kernelIdentity"]==k and exit["request"]["kernelIdentity"]==k,"wrong quit lifetime")
    delivery.validate_exit(win,exit["request"],exit["retired"],exit["exitCode"],cleanup_signal_used=False)
    phase_verify("post-exit",states["cancelled"],exit["postExitGit"])
    cleanup=read("sync-cleanup.json")
    need(cleanup=={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False},"exact cleanup missing")
    intent=read("sync-recovery-intent.json")
    need(intent=={"priorPushActualRetained":True,"nativeFetchPullPushRepeated":False,"freshDirtyPullRequiredForCancel":True,"priorPushCreditRepeated":False,"priorRun":52573329035,"priorArtifact":18166632914,"baselineAdmission":False},"wrong exact failure-only Sync intent")
    return {"scope":"actual signed native dirty Pull Cancel only; prior Push retained; receipt review required","baselineAdmission":False,"caseAdmitted":False,"criteria":["cancel-dirty-protection-no-write"],"priorPushCreditRepeated":False,"nativeFetchPullPushRepeated":False,"nativeActions":2}
