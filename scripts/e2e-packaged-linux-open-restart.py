"""Signed Linux core open/restart identity: actual app, owned AX and native X11.

No product build, pre-registered repo, WebDriver, OCR, provider, or forced-exit
qualification. This pilot does not itself admit a signed/native Case.
"""
import hashlib, importlib.util, json, os, pathlib, re, signal, stat, subprocess, sys, time
P=pathlib.Path
CASE="core-open-restart"
ASSET="GitDesktop-Flowforever-linux-x86_64.AppImage"
SHA="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
SIZE=106289656
def require(ok,msg):
    if not ok:raise RuntimeError(msg)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
def command(*args):
    return subprocess.check_output(args,text=True,timeout=15).strip()
def emit(path,value):
    with path.open("x",encoding="utf8") as out:json.dump(value,out,indent=2)
def read(path):
    require(path.is_file() and not path.is_symlink(),"missing exact fixture evidence "+str(path))
    return json.loads(path.read_text(encoding="utf8"))
def digest(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def paths(env):
    require(env.get("GE_PACKAGED_CONTAINER")=="offline-fixture" and env.get("GE_UI_CASE")==CASE and env.get("GE_UI_AX_SCENARIO")==CASE,"wrong dedicated signed lifecycle scope")
    root=P(env["GE_UI_ROOT"]);repo=P(env["GE_UI_REPO"]);profile=P(env["GE_UI_PROFILE"]);evidence=P(env["GE_UI_EVIDENCE"])
    require(root.parent==P("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) and root.resolve(strict=True)==root,"wrong owned root")
    require(repo==root/"FixtureRepo" and not repo.is_symlink(),"wrong exact new checkout")
    require(profile==root/"data/io.github.flowforever.gitdesktop" and profile.resolve(strict=True)==profile and evidence==P("/evidence") and evidence.resolve(strict=True)==evidence,"wrong isolated profile/evidence")
    for k,v in {"HOME":root/"home","XDG_DATA_HOME":root/"data","XDG_CONFIG_HOME":root/"config","XDG_CACHE_HOME":root/"cache","XDG_RUNTIME_DIR":root/"runtime","GIT_CONFIG_GLOBAL":root/"gitconfig","GD_SETTINGS_DIR":profile}.items():
        require(env.get(k)==str(v) and not v.is_symlink(),"wrong isolated "+k)
    require(env.get("GIT_ALLOW_PROTOCOL")=="file" and env.get("GIT_CONFIG_NOSYSTEM")=="1" and {p.name for p in P("/sys/class/net").iterdir()}=={"lo"},"not isolated offline Git/network")
    return root,repo,profile,evidence
def settings(profile,repo,registered):
    s=read(profile/"settings.json")["settings"]
    require(all(s.get(k) is False for k in ("closeToTray","analyticsEnabled","recordReplay","autoFetch","autoCheckUpdates")),"isolated fixture privacy/normal close changed")
    rows=s.get("recentRepos")
    if registered:
        require(isinstance(rows,list) and len(rows)==1 and rows[0].get("path")==str(repo) and rows[0].get("name")==repo.name,"not exact one durable registration")
    else:require(rows==[],"pre-registered repository refused")
    return s
def wait_for(fn,msg,timeout=40):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            got=fn()
            if got:return got
        except (RuntimeError,OSError,ValueError,KeyError,subprocess.CalledProcessError):pass
        time.sleep(.25)
    raise RuntimeError(msg)
def git(repo,*args):
    return subprocess.check_output(["git","--no-optional-locks","-C",str(repo),*args],timeout=20).decode()
def snapshot(repo):
    require(repo.resolve(strict=True)==repo and (repo/".git").is_dir() and not (repo/".git").is_symlink(),"not exact new private Git checkout")
    row={k:git(repo,*v).strip() for k,v in {
       "root":("rev-parse","--show-toplevel"),"common":("rev-parse","--path-format=absolute","--git-common-dir"),"head":("rev-parse","HEAD"),
       "tree":("rev-parse","HEAD^{tree}"),"branch":("branch","--show-current"),"status":("status","--porcelain=v1","--untracked-files=all"),
       "refs":("for-each-ref","--format=%(refname) %(objectname)"),"index":("ls-files","--stage"),"remote":("remote",),
       "history":("rev-list","--count","HEAD"),"message":("log","-1","--format=%s")}.items()}
    row["readme"]=(repo/"README.md").read_text(encoding="utf8")
    require(row["root"]==str(repo) and row["common"]==str(repo/".git") and row["branch"]=="main" and row["status"]==row["remote"]=="" and row["history"]=="1","unexpected actual created Git identity")
    require(row["refs"]=="refs/heads/main "+row["head"] and re.fullmatch(r"[a-f0-9]{40}",row["head"]) and re.fullmatch(r"[a-f0-9]{40}",row["tree"]),"exact unique initial branch")
    require(row["readme"]==git(repo,"show","HEAD:README.md")=="# FixtureRepo\n" and row["message"]=="Initial commit" and re.fullmatch(r"100644 [a-f0-9]{40} 0\tREADME\.md",row["index"]),"unexpected initial tracked bytes")
    return row
def proc_start(pid):
    return P(f"/proc/{pid}/stat").read_text().rsplit(")",1)[1].split()[19]
def exe_processes(exe):
    rows=[]
    for p in P("/proc").iterdir():
        if not p.name.isdecimal():continue
        try:
            if (p/"exe").resolve(strict=True)==exe:
                pid=int(p.name);rows.append({"pid":pid,"pgid":os.getpgid(pid),"start":proc_start(pid)})
        except (OSError,ProcessLookupError):continue
    return sorted(rows,key=lambda x:x["pid"])
def visible_windows():
    r=subprocess.run(["xdotool","search","--onlyvisible","--name","GitEverything"],capture_output=True,text=True,timeout=5)
    require(r.returncode in (0,1),"actual X11 window query failed")
    rows=[]
    for x in r.stdout.split():
        w=int(x)
        try:
            pid=int(command("xdotool","getwindowpid",str(w)))
            exe=P(f"/proc/{pid}/exe").resolve(strict=True)
        except (OSError,subprocess.CalledProcessError) as ex:raise RuntimeError("unverifiable matching native window") from ex
        rows.append((w,pid,exe))
    return rows
def app_windows(exe):
    return [(w,pid) for w,pid,x in visible_windows() if x==exe]
def absent(pid,group=False):
    try:(os.killpg if group else os.kill)(pid,0)
    except ProcessLookupError:return True
    return False
def request_normal_close(d,dir):
    d.verify();shot=d.screenshot("before-native-close")
    evidence={"pid":d.pid,"window":d.window_id,"exe":str(d.exe),"exeSha256":digest(d.exe),"processStart":proc_start(d.pid),"nativeClose":"Alt+F4","foregroundOwned":True,"screenshot":shot.name,"screenshotSha256":digest(shot),"forcedTermination":False}
    emit(dir/"close-request.json",evidence)
    d.verify();d.keys("alt+F4")
    return evidence
def wait_clean_exit(proc,win,exe,request):
    require(request["pid"]==proc.pid and request["window"]==win and request["exe"]==str(exe) and request["nativeClose"]=="Alt+F4" and request["foregroundOwned"] is True and request["forcedTermination"] is False,"wrong native close request")
    # Wait the actual independently spawned app child, never a signal helper.
    code=proc.wait(timeout=45)
    require(code==0,"actual app did not exit normally")
    wait_for(lambda:absent(proc.pid) and absent(proc.pid,True),"owned app group still running",20)
    require(command("xdotool","getdisplaygeometry")=="1440 900","isolated display unavailable after quit")
    w=subprocess.run(["xdotool","getwindowpid",str(win)],capture_output=True,timeout=10)
    require(w.returncode!=0 and not exe_processes(exe) and not app_windows(exe),"old app window/executable still exists")
    return {"pid":proc.pid,"window":win,"exit":code,"nativeClose":"Alt+F4","pidAbsent":True,"processGroupAbsent":True,"windowAbsent":True,"exactExecutableAbsent":True,"forcedTermination":False}
def cleanup_owned(proc):
    if proc is None:return
    if not absent(proc.pid,True):
        os.killpg(proc.pid,signal.SIGTERM)
        try:proc.wait(timeout=5)
        except subprocess.TimeoutExpired:pass
        if not absent(proc.pid,True):os.killpg(proc.pid,signal.SIGKILL)
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:pass
def launch(root,repo,profile,evidence,phase):
    phase_dir=evidence/phase;phase_dir.mkdir(mode=0o755) # Synthetic evidence, not profile; host artifact reader needs traversal.
    runtime=root/"release/squashfs-root";app=runtime/"AppRun"
    require(runtime.resolve(strict=True)==runtime and app.exists(),"wrong exact AppImage extraction")
    log=(phase_dir/"actual-app.log").open("xb")
    proc=subprocess.Popen([str(app)],stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
    log.close()
    try:
        def locate():
            require(proc.poll() is None,"actual app exited before visible UI")
            result=[(w,pid,x) for w,pid,x in visible_windows() if runtime in x.parents]
            require(len(result)<=1,"multiple actual owned app windows")
            if not result:return None
            w,pid,exe=result[0]
            require(pid==proc.pid and os.getpgid(pid)==pid,"actual AppRun waiter not app owner")
            return w,exe
        # No OCR or browser fallback.
        end=time.monotonic()+40; found=None
        while time.monotonic()<end:
            found=locate()
            if found:break
            time.sleep(.25)
        require(found is not None,"actual application window unavailable")
        win,exe=found
        subprocess.run(["xdotool","windowactivate","--sync",str(win)],check=True,timeout=15)
        os.environ.update(GE_UI_WINDOW_ID=str(win),GE_UI_PID=str(proc.pid),GE_UI_PGID=str(proc.pid),GE_UI_EXE=str(exe))
        d=load("restart_driver_"+phase,"/ui-driver.py").ExternalUIDriver(win,proc.pid,exe,phase_dir,CASE)
        adapter=load("restart_ax_"+phase,"/diff-ax.py");core=load("restart_core_"+phase,"/core-ax.py")
        ui=core.CoreAX(d,adapter,root=root,profile=profile)
        package=load("restart_fixture_"+phase,"/diff-fixture.py").check_package_proof(root,evidence)
        web=wait_for(lambda:[int(x) for x in subprocess.run(["pgrep","-g",str(proc.pid),"-f","WebKitWebProcess"],capture_output=True,text=True).stdout.split()],"owned WebKit not started")
        require(len(set(web))==len(web) and all(os.getpgid(x)==proc.pid and P(f"/proc/{x}/exe").resolve(strict=True).name=="WebKitWebProcess" for x in web),"wrong exact WebKit child")
        identity={"phase":phase,"pid":proc.pid,"pgid":proc.pid,"window":win,"exe":str(exe),"exeSha256":digest(exe),"processStart":proc_start(proc.pid),"driverProcessPid":os.getpid(),"driverProcessStart":proc_start(os.getpid()),"profile":str(profile),"package":package,"webProcesses":web}
        emit(phase_dir/"runtime.json",identity)
        ui.wait_ready();ui.open_repositories()
        ui.control("Open repository",core.BUTTON,ui.navigation_region(),positive=("ENABLED","SENSITIVE"))
        ui.control("All worktrees",core.TEXT);ui.control("Local repositories",core.TEXT)
        return proc,d,ui,core,identity
    except BaseException:
        cleanup_owned(proc);raise
def field(ui,core,label,placeholder,value):
    name="Create a new repository";anc=(core.DIALOG,{name})
    # Only explicit label or source-declared placeholder for this exact dialog.
    positive=("EDITABLE","ENABLED","SENSITIVE")
    ui.control(label,core.ENTRY,click=True,positive=positive,ancestor=anc,placeholder=True,aliases=(placeholder,))
    ui.control(label,core.ENTRY,positive=(*positive,"FOCUSED"),ancestor=anc,placeholder=True,aliases=(placeholder,))
    ui.d.keys("ctrl+a");ui.d.type_text(value)
    ui.control(label,core.ENTRY,positive=(*positive,"FOCUSED"),ancestor=anc,placeholder=True,aliases=(placeholder,),value=value)
def exact_registration(profile,repo):
    return wait_for(lambda:settings(profile,repo,True),"actual exact repository registration never persisted")
def duplicate(root,primary,d,evidence):
    exe=d.exe;dir=root/"release/squashfs-root"
    initial=exe_processes(exe);require(len(initial)==1 and initial[0]["pid"]==primary.pid and app_windows(exe)==[(d.window_id,primary.pid)],"primary not exact sole process/window")
    with (evidence/"duplicate-app.log").open("xb") as log:
        child=subprocess.Popen([str(dir/"AppRun")],stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
    try:
        end=time.monotonic()+25;observations=0
        while child.poll() is None and time.monotonic()<end:
            require(app_windows(exe)==[(d.window_id,primary.pid)],"duplicate created an additional visible window")
            require(all(x["pid"] in (primary.pid,child.pid) and x["pgid"]==x["pid"] for x in exe_processes(exe)),"foreign extra app executable")
            observations+=1;time.sleep(.05)
        require(child.poll()==0 and child.pid!=primary.pid,"duplicate did not complete normally")
        wait_for(lambda:absent(child.pid) and absent(child.pid,True),"duplicate process group retained")
        require(primary.poll() is None and exe_processes(exe)==initial and app_windows(exe)==[(d.window_id,primary.pid)],"duplicate instance or primary loss")
        d.verify()
        result={"primary":primary.pid,"child":child.pid,"exit":0,"sameProfile":True,"onlyPrimary":True,"onlyPrimaryWindow":True,"duplicateGroupAbsent":True,"primaryIdentityUnchanged":True,"polls":observations}
        emit(evidence/"duplicate.json",result);return result
    finally:
        if child.poll() is None or not absent(child.pid,True):cleanup_owned(child)
def identity_ok(first,restored,before,after,duplicate,exits):
    # Pure fail-closed historical receipt contract; both actual normal exits
    # and the independent Git oracle must pass before writing final report.
    return (first["phase"]=="first" and restored["phase"]=="restored"
      and all(type(x["pid"]) is int and x["pid"]>1 and type(x["window"]) is int and x["window"]>0 and re.fullmatch(r"[0-9]+",x["processStart"]) for x in (first,restored))
      and first["pid"]!=restored["pid"]
      and all(type(x["driverProcessPid"]) is int and x["driverProcessPid"]>1 and re.fullmatch(r"[0-9]+",x["driverProcessStart"]) for x in (first,restored))
      and first["driverProcessPid"]!=restored["driverProcessPid"] and first["driverProcessStart"]!=restored["driverProcessStart"]
      and first["processStart"]!=restored["processStart"] and first["profile"]==restored["profile"]
      and first["exe"]==restored["exe"] and first["exeSha256"]==restored["exeSha256"]
      and first["package"]==restored["package"] and first["package"]["sha256"]==SHA and first["package"]["version"]=="0.15.111" and first["package"]["signatureVerified"] is True and before==after
      and duplicate["primary"]==first["pid"] and duplicate["child"] not in (first["pid"],restored["pid"])
      and type(duplicate["child"]) is int and duplicate["child"]>1 and type(duplicate["exit"]) is int and duplicate["exit"]==0 and all(duplicate[x] is True for x in ("sameProfile","onlyPrimary","onlyPrimaryWindow","duplicateGroupAbsent","primaryIdentityUnchanged"))
      and len(exits)==2 and all(e["pid"]==p["pid"] and e["window"]==p["window"] and type(e["exit"]) is int and e["exit"]==0 and e["nativeClose"]=="Alt+F4" and e["forcedTermination"] is False
      and all(e[k] is True for k in ("pidAbsent","processGroupAbsent","windowAbsent","exactExecutableAbsent")) for e,p in zip(exits,(first,restored))))
PHASE_FILES=("initial-empty.json","first/runtime.json","first/close-request.json","first/external-checks.jsonl","first-checkout.json","duplicate.json","first-exit.json")
def make_phase_evidence_readable(evidence,phase):
    # Only owned synthetic report artifacts in the exact phase directory.
    # No chmod of the private profile, repo, app package or any linked path.
    require(phase in ("first","restored") and evidence.resolve(strict=True)==evidence and evidence.is_dir(),"wrong evidence directory")
    target=evidence/phase
    if not target.exists():
        require(not target.is_symlink(),"aliased missing phase evidence");return
    require(target.resolve(strict=True)==target and not target.is_symlink(),"aliased phase evidence")
    fd=os.open(target,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        st=os.fstat(fd);require(st.st_uid==os.getuid() and stat.S_ISDIR(st.st_mode),"not owned phase directory")
        for entry in target.iterdir():
            before=entry.lstat()
            require(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and before.st_uid==os.getuid(),"unexpected linked/nonowned phase evidence")
            f=os.open(entry,os.O_RDONLY|os.O_NOFOLLOW)
            try:
                after=os.fstat(f)
                require((before.st_dev,before.st_ino)==(after.st_dev,after.st_ino) and after.st_nlink==1 and after.st_uid==os.getuid(),"phase evidence changed before permission")
                os.fchmod(f,0o644)
            finally:os.close(f)
        os.fchmod(fd,0o755)
    finally:os.close(fd)
def first_chain(evidence):
    out={}
    for n in PHASE_FILES:
        path=evidence/n
        require(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink() and path.stat().st_nlink==1,"unsafe first phase receipt")
        out[n]={"size":path.stat().st_size,"sha256":digest(path)}
    return out
def verify_first_chain(evidence,root,repo,profile):
    # Replay immutable raw first-phase files before a fresh interpreter
    # launches anything. A missing/failing/foreign receipt cannot count.
    complete=read(evidence/"first-complete.json")
    require(complete=={"root":str(root),"repo":str(repo),"profile":str(profile),"files":first_chain(evidence)},"first phase receipt chain changed")
    require(read(evidence/"initial-empty.json")=={"root":str(root),"profile":str(profile),"repo":str(repo),"registration":[],"repoAbsent":True},"wrong initial fresh fixture receipt")
    f=read(evidence/"first/runtime.json");q=read(evidence/"first-checkout.json");d=read(evidence/"duplicate.json");e=read(evidence/"first-exit.json");c=read(evidence/"first/close-request.json")
    require(f["phase"]=="first" and f["profile"]==str(profile) and f["pgid"]==f["pid"] and type(f["pid"]) is int and f["pid"]>1 and type(f["window"]) is int and f["window"]>0 and type(f["driverProcessPid"]) is int and f["driverProcessPid"]>1 and re.fullmatch(r"[0-9]+",f["driverProcessStart"]),"wrong first exact runtime receipt")
    require(f["package"]["sha256"]==SHA and f["package"]["version"]=="0.15.111" and f["package"]["signatureVerified"] is True and (root/"release/squashfs-root") in P(f["exe"]).parents,"wrong first exact signed runtime")
    require(q["selectedRepo"] is True and q["registered"]==str(repo) and q["git"]["root"]==str(repo) and q["git"]["common"]==str(repo/".git"),"wrong first selected repository")
    require(d["primary"]==f["pid"] and type(d["child"]) is int and d["child"]>1 and d["child"]!=f["pid"] and type(d["exit"]) is int and d["exit"]==0 and all(d[k] is True for k in ("sameProfile","onlyPrimary","onlyPrimaryWindow","duplicateGroupAbsent","primaryIdentityUnchanged")),"wrong duplicate receipt")
    require(e=={"pid":f["pid"],"window":f["window"],"exit":0,"nativeClose":"Alt+F4","pidAbsent":True,"processGroupAbsent":True,"windowAbsent":True,"exactExecutableAbsent":True,"forcedTermination":False} and type(e["exit"]) is int,"wrong first clean-exit receipt")
    require(all(c[k]==f[k] for k in ("pid","window","exe","exeSha256","processStart")) and c["nativeClose"]=="Alt+F4" and c["foregroundOwned"] is True and c["forcedTermination"] is False,"wrong first native close request")
    shot=evidence/"first"/c["screenshot"]
    require(shot.parent==evidence/"first" and shot.resolve(strict=True)==shot and shot.is_file() and not shot.is_symlink() and digest(shot)==c["screenshotSha256"],"wrong first native close screenshot")
    rows=[json.loads(x) for x in (evidence/"first/external-checks.jsonl").read_text().splitlines()]
    require(len(rows)==1 and rows[0]["pid"]==f["pid"] and rows[0]["window"]==f["window"] and rows[0]["binaryPath"]==f["exe"] and rows[0]["result"]=="observed-passed-subcheck" and rows[0]["details"]["git"]==q["git"] and rows[0]["details"]["freshRegistration"] is True,"wrong first actual live UI receipt")
    for observation in rows[0]["details"]["AXObservations"]:
        path=evidence/"first"/observation["screenshot"]
        require(path.parent==evidence/"first" and path.resolve(strict=True)==path and path.is_file() and not path.is_symlink() and digest(path)==observation["screenshotSha256"] and observation["ocrFallback"] is False,"wrong first native AX screenshot")
    require(rows[0]["details"]["AXObservations"],"missing first owned AX observations")
    return f,q["git"],d,e
def check_package(root):
    for path in (root/"release/app.AppImage",P("/packages/0.15.111")/ASSET):
        require(path.is_file() and not path.is_symlink() and path.stat().st_size==SIZE and digest(path)==SHA,"exact published AppImage identity")
def first_phase(root,repo,profile,evidence):
    require(not repo.exists() and read(evidence/"initial-empty.json")=={"root":str(root),"profile":str(profile),"repo":str(repo),"registration":[],"repoAbsent":True},"fresh real repo setup changed")
    settings(profile,repo,False);check_package(root)
    proc=None;exits=[]
    try:
        proc,d,ui,core,first=launch(root,repo,profile,evidence,"first")
        ui.control("Create",core.BUTTON,ui.navigation_region(),click=True)
        ui.control("Create a new repository",core.DIALOG)
        field(ui,core,"Name","repository name",repo.name)
        field(ui,core,"Local path","Type, paste, or choose a folder…",str(root))
        require(not repo.exists(),"repository created before explicit confirmation")
        d.screenshot("actual-create-form")
        ui.control("Create repository",core.BUTTON,click=True,ancestor=(core.DIALOG,{"Create a new repository"}))
        exact_registration(profile,repo)
        before=wait_for(lambda:snapshot(repo),"actual created clean Git repository not ready")
        ui.current_repo=repo.name;ui._active_repo()
        d.screenshot("actual-created-repo")
        emit(evidence/"first-checkout.json",{"git":before,"registered":str(repo),"selectedRepo":True})
        ui.record("GE-APP-001","actual signed package GUI creates and opens exact previously unregistered checkout",{"git":before,"freshRegistration":True,"noNativePickerClaim":True})
        dup=duplicate(root,proc,d,evidence);require(snapshot(repo)==before,"duplicate changed Git")
        exact_registration(profile,repo)
        request=request_normal_close(d,evidence/"first")
        exits.append(wait_clean_exit(proc,d.window_id,d.exe,request));emit(evidence/"first-exit.json",exits[-1]);proc=None
        require(snapshot(repo)==before,"first clean close changed Git");exact_registration(profile,repo)
        check_package(root)
        emit(evidence/"first-complete.json",{"root":str(root),"repo":str(repo),"profile":str(profile),"files":first_chain(evidence)})
    finally:
        try:cleanup_owned(proc)
        finally:make_phase_evidence_readable(evidence,"first")
def restored_phase(root,repo,profile,evidence):
    # A new Python interpreter is mandatory. libatspi atspi_init() returns 1
    # if already initialized; do not accept nonzero or retain prior AX cache.
    first,before,dup,exit_first=verify_first_chain(evidence,root,repo,profile)
    require(first["driverProcessPid"]!=os.getpid() and absent(first["driverProcessPid"]),"first AT-SPI driver still alive")
    require(absent(first["pid"]) and absent(first["pid"],True) and absent(dup["child"]) and absent(dup["child"],True),"old native processes not retired")
    exe=P(first["exe"]);require(exe.resolve(strict=True)==exe and digest(exe)==first["exeSha256"] and not exe_processes(exe) and not app_windows(exe),"old native executable/window not retired")
    require(subprocess.run(["xdotool","getwindowpid",str(first["window"])],capture_output=True,timeout=10).returncode!=0,"old exact native window remains")
    require(snapshot(repo)==before and exact_registration(profile,repo),"durable checkout/profile changed between fresh AX interpreters")
    check_package(root)
    proc=None;rows=[];exits=[exit_first]
    try:
        proc,d,ui,core,restored=launch(root,repo,profile,evidence,"restored")
        exact_registration(profile,repo);ui.expect_repositories_surface();ui.repo_card(repo.name);ui._active_repo()
        after=snapshot(repo);require(after==before,"restored checkout changed Git")
        d.screenshot("actual-restored-repo")
        ui.record("GE-APP-001","actual signed package clean restart reopens exact persisted checkout in new owned process",{"git":after,"persistedRegistration":True,"noNativePickerClaim":True})
        emit(evidence/"restored-checkout.json",{"git":after,"registered":str(repo),"selectedRepo":True})
        request=request_normal_close(d,evidence/"restored")
        exits.append(wait_clean_exit(proc,d.window_id,d.exe,request));emit(evidence/"restored-exit.json",exits[-1]);proc=None
        require(snapshot(repo)==before and exact_registration(profile,repo),"final persisted state changed")
        require(identity_ok(first,restored,before,after,dup,exits),"complete signed core lifecycle not proved")
        for path in (root/"release/app.AppImage",P("/packages/0.15.111")/ASSET):require(digest(path)==SHA,"published package bytes changed")
        emit(evidence/"signed-core-open-restart.json",{"scope":"actual published Linux package; non-admission candidate only","version":"0.15.111","first":first,"restored":restored,"duplicate":dup,"exits":exits,"gitBefore":before,"gitAfter":after,"exactOneRegistration":True,"originalPackageUnchanged":True,"nativePickerClaim":False,"automaticTabRestoreClaim":False,"physicalClaim":False,"caseAdmitted":False})
        # Keep prior actual live UI observations and their phase-directory raw
        # evidence, rather than inventing a live screenshot after Exit.
        for phase in ("first","restored"):
            phase_rows=[json.loads(x) for x in (evidence/phase/"external-checks.jsonl").read_text().splitlines()]
            require(len(phase_rows)==1 and phase_rows[0]["result"]=="observed-passed-subcheck","missing actual live UI receipt")
            rows.append({**phase_rows[0],"phaseEvidenceDirectory":phase})
        with (evidence/"external-checks.jsonl").open("x") as out:
            for row in rows:out.write(json.dumps(row)+"\n")
    finally:
        try:cleanup_owned(proc)
        finally:make_phase_evidence_readable(evidence,"restored")
def main():
    root,repo,profile,evidence=paths(os.environ)
    if sys.argv[1:]==["--seed"]:
        settings(profile,repo,False);require(not repo.exists(),"repo must be created by actual UI")
        for k,v in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("init.defaultBranch","main"),("core.autocrlf","false")):
            subprocess.run(["git","config","--file",os.environ["GIT_CONFIG_GLOBAL"],k,v],check=True,timeout=10)
        emit(evidence/"initial-empty.json",{"root":str(root),"profile":str(profile),"repo":str(repo),"registration":[],"repoAbsent":True})
        return
    require(sys.argv[1:] in (["--first"],["--restored"]),"explicit independent lifecycle phase required")
    require(re.fullmatch(r":\d+(?:\.\d+)?",os.environ.get("DISPLAY","")) is not None and command("xdotool","getdisplaygeometry")=="1440 900","wrong isolated X11 display")
    if sys.argv[1:]==["--first"]:first_phase(root,repo,profile,evidence)
    else:restored_phase(root,repo,profile,evidence)
if __name__=="__main__":main()
