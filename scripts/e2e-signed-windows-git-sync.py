"""Exact disposable local file-only Git fixture, seed and independent GUI readback.
CLI writes are fixed synthetic setup/seed only; never a substitute for GUI sync.
"""
import hashlib,importlib.util,json,ntpath,os,pathlib,re,shutil,subprocess,sys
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
    need(root.is_absolute() and re.fullmatch(r"ge-signed-win-ui-[a-f0-9]{32}",root.name),"wrong disposable root")
    safe_dir(root)
    return root/"FixtureRepo",root/"FixtureRemote.git",root/"FixturePublisher"
def env():
    # no caller-supplied Git config or credential plumbing
    keep=("PATH","SYSTEMROOT","WINDIR","TEMP","TMP","HOME","USERPROFILE","HOMEDRIVE","HOMEPATH")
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
def remote(p,bare):
    url=bare.as_uri()
    need(text(p,"remote")=="origin" and text(p,"remote","get-url","--all","origin")==url and text(p,"remote","get-url","--push","--all","origin")==url,"foreign fetch/push destination")
    for k,v in (("remote.origin.url",url),("remote.origin.pushurl",url),("remote.origin.fetch","+refs/heads/*:refs/remotes/origin/*"),("branch.main.remote","origin"),("branch.main.merge","refs/heads/main")):
        need(text(p,"config","--local","--get-all",k)==v,"unexpected exact local remote config")
    # Refuse extra worktrees, alternates, hooks and credential/config includes.
    common=p/".git"
    need(not (common/"objects"/"info"/"alternates").exists() and not (common/"worktrees").exists(),"shared Git state")
    entries=text(p,"config","--local","--list","--name-only").splitlines()
    need(all(re.fullmatch(r"(core\.(repositoryformatversion|filemode|bare|logallrefupdates|autocrlf|symlinks|ignorecase|hookspath)|user\.(name|email)|commit\.gpgsign|remote\.origin\.(url|pushurl|fetch)|branch\.main\.(remote|merge)|push\.default)",k) for k in entries),"unexpected local Git config")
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
    need(set(s)=={"repo","bare","publisher","remoteUri"} and isinstance(s["remoteUri"],str) and re.fullmatch(r"file:///[^?#]+/ge-signed-win-ui-[a-f0-9]{32}/FixtureRemote\.git",s["remoteUri"]),"wrong sync fixture receipt scope")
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
def proof_module():
    spec=importlib.util.spec_from_file_location("restartproof",P(__file__).with_name("e2e-signed-winmac-open-restart-proof.py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def verify_receipts(out):
    rp=proof_module();out=P(out).resolve(strict=True)
    read=lambda name:rp.read(out/name)
    states={p:read("sync-"+p+".json") for p in PHASES if p!="post-exit"}
    baseline(states["baseline"]);need(read("sync-setup.json")==states["baseline"],"fixture setup/baseline mismatch")
    for a,b in zip(PHASES,PHASES[1:]):
        if b!="post-exit":phase_verify(b,states[a],states[b])
    ingress=read("sync-actual-ingress.json");runtime=ingress["runtime"];selected=ingress["selected"];registered=ingress["registered"]
    need(runtime["platform"]=="windows" and runtime["version"]=="0.15.111" and runtime["packageUnchanged"] is True and ingress["baselineAdmission"] is False and selected["selected"] is True and selected["foregroundOwned"] is True and selected["nativeAccessibility"] is True and selected["pid"]==runtime["pid"] and selected["window"]==runtime["window"],"wrong exact signed checkout ingress")
    need(isinstance(registered,str) and re.fullmatch(r"[A-Za-z]:[\\/].*[\\/]ge-signed-win-ui-[a-f0-9]{32}[\\/]FixtureRepo",registered) and selected["id"]==rp.ids(registered,"windows")["tab"] and selected["role"]=="ControlType.TabItem","wrong actual registered checkout")
    exact_exe=ntpath.join(ntpath.dirname(registered),"installed","gitdesktop-flowforever.exe")
    need(ntpath.normcase(runtime["exe"])==ntpath.normcase(exact_exe) and re.fullmatch(r"[a-f0-9]{64}",runtime["exeSha256"]) and isinstance(runtime.get("start"),str) and bool(runtime["start"]),"wrong exact installed binary identity")
    need(re.fullmatch(r"[A-Za-z]:\\Users\\[^\\:]+\\AppData\\Roaming\\io\.github\.flowforever\.gitdesktop",runtime["profile"],re.IGNORECASE) is not None,"wrong hosted isolated product profile")
    need(ingress["nativeShellVerb"]=='"'+runtime["exe"]+'" --open-folder "%1\\."',"wrong exact native shell verb")
    expected_uri=registered.replace("\\","/").rsplit("/",1)[0]+"/FixtureRemote.git"
    need(states["baseline"]["remoteUri"]=="file:///"+expected_uri,"remote not exact sibling of actual registered checkout")
    pkg=read("native-ui-package-proof.json");name,size,digest=rp.SLOTS["windows"];producer=rp.PRODUCERS["windows"]
    need(pkg["platform"]=="windows" and pkg["version"]=="0.15.111" and pkg["releaseCommit"]==rp.BASE and pkg["asset"]=={"name":name,"bytes":size,"digest":digest} and runtime["sourceAssetSha256"]==digest[7:] and all(pkg["producer"][k]==v for k,v in zip(("jobId","artifactId","metadataSize","sha256"),producer)),"wrong exact signed installer provenance")
    owners=set(runtime["webviewDescendantIds"])|{runtime["pid"]}
    need(selected["uiaPid"] in owners and selected["runtimeId"] and all(type(x) is int for x in selected["runtimeId"]),"unowned selected element")
    path=out/"restart-window-rosters.jsonl";need(path.is_file() and not path.is_symlink() and path.resolve()==path and path.stat().st_nlink==1 and 0<path.stat().st_size<=4_000_000,"missing exact native roster")
    def pairs(kv):
        row={}
        for k,v in kv:need(k not in row,"duplicate native roster key");row[k]=v
        return row
    rows=[json.loads(line,object_pairs_hook=pairs) for line in path.read_text(encoding="utf-8-sig").splitlines()]
    action_phases=["fetched","pulled","tools","pushed","conflict-fetched","dirty-pull","cancelled"]
    expected=["sync-"+p+"-owner" for p in action_phases]+["first-normal-close"]
    need(len(rows)==len(expected),"wrong exact native roster count")
    frames={}
    for row,stage in zip(rows,expected):
        need(set(row)=={"stage","pid","expectedHwnd","desktop","windows","possibleOnscreen"} and row["stage"]==stage and row["pid"]==runtime["pid"] and row["expectedHwnd"]==runtime["window"],"wrong exact native roster identity")
        desk=rp.win_rect(row["desktop"]);windows=row["windows"]
        need(rp.win_positive(desk) and isinstance(windows,list) and 0<len(windows)<=128 and len({w["hwnd"] for w in windows})==len(windows),"invalid native roster")
        kinds=[rp.win_classify(w,desk) for w in windows]
        need(all(w["pid"]==runtime["pid"] and w["classification"]==k for w,k in zip(windows,kinds)) and all(kinds.count(k)<=1 for k in ("proven-helper-single-instance","proven-helper-tao-event-target")),"foreign native HWND")
        possible=[w["hwnd"] for w,k in zip(windows,kinds) if k in ("onscreen","unknown")]
        primary=[w for w,k in zip(windows,kinds) if w["hwnd"]==runtime["window"] and k=="onscreen"]
        need(possible==row["possibleOnscreen"]==[runtime["window"]] and len(primary)==1,"unexpected visible native window")
        frames[stage]=primary[0]["frame"]
    def runtime_id(row):
        return isinstance(row,list) and 0<len(row)<=32 and all(type(v) is int for v in row)
    def bounds_inside(b,frame):
        return isinstance(b,list) and len(b)==4 and all(type(v) in (float,int) for v in b) and frame["left"]<=b[0]<b[2]<=frame["right"] and frame["top"]<=b[1]<b[3]<=frame["bottom"]
    def control(row,label,role,phase):
        need(set(row)=={"pid","window","uiaPid","name","role","runtimeId","bounds","enabled"} and row["name"]==label and row["role"]==role and row["pid"]==runtime["pid"] and row["window"]==runtime["window"] and row["uiaPid"] in owners and row["enabled"] is True and runtime_id(row["runtimeId"]),"foreign or unproved native sync control")
        frame=frames["sync-"+phase+"-owner"];b=row["bounds"]
        need(bounds_inside(b,frame),"native control outside owned frame")
    def ancestry(anc,kind,phase,target):
        mapping={"sync":[("Sync actions",("ControlType.Group",))],"push":[("Sync",("ControlType.Group",)),("Repository tools",("ControlType.Menu",))],"dialog":[("Stash your changes and pull?",("ControlType.Window","ControlType.Pane","ControlType.Group"))]}
        need(isinstance(anc,list) and len(anc)==len(mapping[kind]) and len({tuple(x["runtimeId"]) for x in anc})==len(anc) and all(set(x)=={"name","role","uiaPid","runtimeId","bounds"} and x["uiaPid"] in owners and runtime_id(x["runtimeId"]) and x["runtimeId"]!=target["runtimeId"] and bounds_inside(x["bounds"],frames["sync-"+phase+"-owner"]) for x in anc),"foreign native ancestry")
        for x,(name,roles) in zip(anc,mapping[kind]):
            b=x["bounds"];t=target["bounds"]
            need(x["name"]==name and x["role"] in roles and b[0]<=t[0]<t[2]<=b[2] and b[1]<=t[1]<t[3]<=b[3],"wrong native ancestor context/geometry")
    def screen(name,hashvalue):
        p=out/name;need(P(name).name==name and p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_nlink==1 and rp.png(p)["sha256"]==hashvalue,"screenshot not exact")
    def selected_tab(tab,phase):
        need(set(tab)=={"pid","window","id","role","uiaPid","runtimeId","bounds","selected","foregroundOwned","nativeAccessibility","screenshot","screenshotSha256"} and tab["id"]==rp.ids(registered,"windows")["tab"] and tab["role"]=="ControlType.TabItem" and tab["pid"]==runtime["pid"] and tab["window"]==runtime["window"] and tab["uiaPid"] in owners and runtime_id(tab["runtimeId"]) and all(tab[k] is True for k in ("selected","foregroundOwned","nativeAccessibility")) and bounds_inside(tab["bounds"],frames["sync-"+phase+"-owner"]),"unproved exact selected checkout")
        expected="sync-"+phase+"-before-selected.png"
        need(tab["screenshot"]==expected,"wrong phase-specific selection screenshot")
        screen(expected,tab["screenshotSha256"])
    selection_rows={}
    for phase in action_phases:
        row=read("sync-"+phase+"-selection.json");need(set(row)=={"registered","previousPhase","selected"} and row["registered"]==registered,"wrong selected fixture registration")
        previous={"pushed":"tools","cancelled":"dirty-pull"}.get(phase)
        need(row["previousPhase"]==previous,"wrong popup selected checkout predecessor")
        if previous:need(row["selected"]==selection_rows[previous]["selected"],"popup prior selected checkout changed")
        else:selected_tab(row["selected"],phase)
        selection_rows[phase]=row
    need(selected["screenshot"]=="sync-start-selected.png" and bounds_inside(selected["bounds"],frames["sync-fetched-owner"]),"wrong initial selected screenshot/geometry")
    pull="Pull — 1 commit to pull from origin/main"
    for phase,label,role,kind in (("fetched","Fetch","ControlType.Button","sync"),("pulled",pull,"ControlType.Button","sync"),("pushed","Push","ControlType.MenuItem","push"),("conflict-fetched","Fetch","ControlType.Button","sync"),("dirty-pull",pull,"ControlType.Button","sync"),("cancelled","Cancel","ControlType.Button","dialog")):
        loc=read("sync-"+phase+"-locator.json");act=read("sync-"+phase+"-action.json")
        control(loc["control"],label,role,phase);ancestry(loc["ancestry"],kind,phase,loc["control"])
        need(act=={**loc,"operation":"InvokePattern","once":True,"noFallback":True},"unproved one-shot native sync act")
    tools=read("sync-tools-action.json")
    need(set(tools)=={"control","afterControl","operation","beforeState","afterState","pushControl","pushAncestry","once","noFallback"} and tools["operation"]=="ExpandCollapsePattern" and tools["beforeState"]=="Collapsed" and tools["afterState"]=="Expanded" and tools["once"] is True and tools["noFallback"] is True,"unproved tools disclosure")
    control(tools["control"],"Repository tools","ControlType.Button","tools");control(tools["afterControl"],"Repository tools","ControlType.Button","tools")
    def sameid(a,b):return all(a[k]==b[k] for k in ("pid","window","uiaPid","name","role","runtimeId"))
    need(sameid(tools["control"],tools["afterControl"]),"tools disclosure identity changed")
    control(tools["pushControl"],"Push","ControlType.MenuItem","tools");ancestry(tools["pushAncestry"],"push","tools",tools["pushControl"])
    pushed=read("sync-pushed-locator.json")
    need(sameid(tools["pushControl"],pushed["control"]) and tools["pushAncestry"]==pushed["ancestry"],"push menu context changed")
    dialog=read("sync-protection-dialog.json");cancel=read("sync-cancelled-locator.json")
    control(dialog["offer"],"Stash and reapply","ControlType.Button","cancelled");control(dialog["cancel"],"Cancel","ControlType.Button","cancelled")
    ancestry(dialog["ancestry"],"dialog","cancelled",dialog["offer"]);ancestry(dialog["ancestry"],"dialog","cancelled",dialog["cancel"])
    need(dialog["gitBeforeConsent"]==states["conflict-fetched"] and sameid(dialog["cancel"],cancel["control"]) and dialog["ancestry"]==cancel["ancestry"],"dirty protection consent state/scope changed")
    screen(selected["screenshot"],selected["screenshotSha256"])
    for phase in ("fetched","pulled","pushed","protection","cancelled"):
        shot=read("sync-"+phase+"-screenshot.json")
        need(shot["pid"]==runtime["pid"] and shot["hwnd"]==runtime["window"] and shot["file"]=="sync-"+phase+".png","wrong native screenshot")
        screen(shot["file"],shot["sha256"])
    stop=read("sync-exit.json");ex=stop["exit"];phase_verify("post-exit",states["cancelled"],stop["actualPostExitGit"])
    need(stop["runtime"]==runtime and stop["signedPackageUnchanged"] is True and stop["baselineAdmission"] is False and ex["exitCode"]==0 and ex["pid"]==runtime["pid"] and ex["window"]==runtime["window"] and ex["normalRequest"]=="CloseMainWindow" and ex["forcedTermination"] is False and all(ex[k] is True for k in ("exactPidAbsent","exactWindowAbsent","ownedInstanceAbsent")),"native sync normal close not proved")
    need(read("sync-cleanup.json")=={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"baselineAdmission":False},"native sync cleanup not proved")
    return {"fileRemoteFetchPullPushExactRefs":True,"cancelDirtyProtectionNoWrite":True,"nativeReceiptsVerified":True,"baselineAdmission":False,"signedAssetSha256":runtime["sourceAssetSha256"],"finalLocalHead":states["cancelled"]["repo"]["head"],"finalRemoteHead":states["cancelled"]["bare"]["head"]}
def run_main():
    need(os.name=="nt" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GE_SIGNED_NATIVE_UI")=="core-git-local-sync" and os.environ.get("GITHUB_REF")=="refs/heads/test/e2e-signed-windows-git-sync","signed Windows local sync lane only")
    action,root=sys.argv[1:3];root=P(root).resolve(strict=True)
    if action=="verify" and len(sys.argv)==3:
        print(json.dumps(verify_receipts(root),sort_keys=True));return
    need(root.parent==P(os.environ["RUNNER_TEMP"]).resolve(strict=True),"wrong runner fixture parent")
    if action=="setup" and len(sys.argv)==3:result=setup(root)
    elif action=="snapshot" and len(sys.argv)==3:result=snapshot(root)
    elif action in ("seed","check") and len(sys.argv)==5:
        phase=sys.argv[3];before=json.loads(P(sys.argv[4]).read_text(encoding="utf-8-sig"))
        if action=="seed":result=seed(root,phase,before)
        else:result=snapshot(root);phase_verify(phase,before,result)
    else:raise ValueError("unknown exact fixture operation")
    print(json.dumps(result,sort_keys=True))
if __name__=="__main__":run_main()
