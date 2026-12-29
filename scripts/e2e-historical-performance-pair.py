"""Partial same-host actual signed Linux release performance pair.
No app build, no provider/account, no OS-cache cold or refactor performance claim.
Run only in the prior reviewed offline Docker runtime with signed package inputs
and existing native AX driver modules mounted read-only. 20 process-cold launches
per release, balanced AB/BA order; each sample has a fresh isolated profile.
"""
import hashlib,importlib.util,json,math,os,pathlib,re,secrets,shutil,signal,string,subprocess,sys,tempfile,time
P=pathlib.Path
VERSIONS=("0.15.110","0.15.111")
ASSET="GitDesktop-Flowforever-linux-x86_64.AppImage"
PINS={"0.15.110":(106195448,"12398605649866dd8615175a862f1e152cb31c2656e3d1110315ade56616cc5c"),"0.15.111":(106289656,"cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2")}
# Exact release RepoList source IDs pinned by the hosted scope. The 104
# fixture names are deliberately disjoint under the actual substring filter,
# so both List and Grid can reach one actual row after an equal search.
REPO_NAMES=["FixtureRepo",*[f"FixturePerfRepo{i:03d}" for i in range(1,104)]]
RELEASE_SOURCE={"0.15.110":{"commit":"0bb96913c5fab7bff92aeb100b486742067f3d68","layout":"list"},"0.15.111":{"commit":"12e765ef63790bd41900bcd0164e088ae2a8b520","layout":"grid"}}
def source_repo_option(version,path):
    need(version in RELEASE_SOURCE,"unknown exact signed release selector")
    path=str(path)
    if RELEASE_SOURCE[version]["layout"]=="list":return "repo-list-"+re.sub(r"[^A-Za-z0-9_-]","_",path)
    from urllib.parse import quote
    return "repo-grid-"+quote(path,safe="~!*'()")
def exact_search_roster(root,version,text):
    need(text in (REPO_NAMES[0],REPO_NAMES[-1]) and len(REPO_NAMES)==104,"wrong exact 104-repo fixture")
    ids=[source_repo_option(version,root/n) for n in REPO_NAMES];need(len(set(ids))==104,"release selector collision in exact fixture roster")
    rows=[n for n in REPO_NAMES if text.lower() in n.lower() or text.lower() in str(root/n).lower()]
    need(rows==[text],"fixture search does not uniquely identify exact checkout")
    return source_repo_option(version,root/text)
def search_keysyms(text):
    # Exact synthetic ASCII names only. Native X11 keysyms, no clipboard,
    # generic text injection, accessibility mutation or coordinate fallback.
    need(text in (REPO_NAMES[0],REPO_NAMES[-1]) and re.fullmatch(r"[A-Za-z0-9]+",text),"wrong exact search key roster")
    return tuple("shift+"+c.lower() if "A"<=c<="Z" else c for c in text)
def focused_filter_census(ui,core,expected):
    roles=core.ENTRY|{"combo box"};label="Filter repositories"
    nodes=ui.ax.scan({label},roles)
    values=ui.ax.scan({label},roles,text_only=True)
    need(len(nodes)<=16 and len(values)<=16,"unbounded exact filter candidates")
    def shape(n):
        return {"role":n.role,"exactName":n.name==label,"focused":n.states.get("FOCUSED") is True,"editable":n.states.get("EDITABLE") is True,
            "enabled":n.states.get("ENABLED") is True,"sensitive":n.states.get("SENSITIVE") is True,"visible":n.states.get("VISIBLE") is True,"showing":n.states.get("SHOWING") is True,
            "webkit":n.attrs.get("toolkit")=="WebKitGTK","declaredCombo":n.attrs.get("computed-role")=="combobox","inputTag":n.attrs.get("tag")=="input",
            "textClass":"expected" if n.text==expected else "other" if n.text is not None else "unavailable-or-empty"}
    return {"exactFocusedCount":len(core.exact_matches(nodes,{label},roles,positive=("EDITABLE","FOCUSED"))),
            "nodes":[shape(n) for n in nodes],"textNodes":[shape(n) for n in values],"readOnly":True}
def exact_filter_readback(census):
    # Actual 0.15.110 qualification proved the expected native text after
    # the input lost focus. Read-only post-input proof does not require focus;
    # each *new* native key input still requires exact unique focused owner.
    need(census.get("readOnly") is True,"wrong exact filter readback")
    nodes,values=census.get("nodes"),census.get("textNodes")
    need(type(nodes) is list and type(values) is list and len(nodes)==len(values)==1,"ambiguous exact readback combo")
    required=("exactName","editable","enabled","sensitive","visible","showing","webkit","declaredCombo","inputTag")
    for row in (nodes[0],values[0]):
        need(row.get("role")=="combo box" and all(row.get(k) is True for k in required) and type(row.get("focused")) is bool,"foreign or unsupported readback combo")
    need(values[0].get("textClass")=="expected","wrong exact native filter value")
    return True
def exact_focused_filter_readback(census):
    need(exact_filter_readback(census) and census.get("exactFocusedCount")==1 and all(row.get("focused") is True for row in (census["nodes"][0],census["textNodes"][0])),"exact owned focused filter readback unavailable")
    return True
def default_filter_shortcut(profile):
    file=profile/"settings.json"
    need(file.resolve(strict=True)==file and file.is_file() and not file.is_symlink() and file.stat().st_nlink==1 and 0<file.stat().st_size<=1024*1024,"wrong isolated shortcut settings")
    settings=json.loads(file.read_bytes()).get("settings")
    need(type(settings) is dict and ("hotkeys" not in settings or settings["hotkeys"]=={}),"private hotkey overrides prohibit default Ctrl+F")
    return True
def reacquire_repository_filter(ui,core,d,profile,receipt):
    # Both exact immutable release sources register focus-filter -> input.focus()
    # and default mod+f; on the proved Linux Repositories surface use the existing
    # user-facing Ctrl+F action ONCE instead of a second failed native click.
    # Never type if the OS still cannot prove unique owned focus and prior value.
    prior=REPO_NAMES[-1];roles=core.ENTRY|{"combo box"};label="Filter repositories"
    proof={"method":"source-registered-focus-filter-ctrl+f","defaultBindingVerified":False,"actionSent":False,"prior":None,"focusedPrior":None}
    receipt["focusReacquire"]=proof
    need(default_filter_shortcut(profile),"wrong exact default focus binding");proof["defaultBindingVerified"]=True
    ui.expect_repositories_surface()
    ui.control(label,roles,positive=("EDITABLE","ENABLED","SENSITIVE"),value=prior)
    first=focused_filter_census(ui,core,prior);exact_filter_readback(first);proof["prior"]=first
    d.verify()
    proof["actionSent"]=True;d.keys("ctrl+f")
    ui.control(label,roles,positive=("EDITABLE","FOCUSED","ENABLED","SENSITIVE"),value=prior)
    focused=focused_filter_census(ui,core,prior);exact_focused_filter_readback(focused);proof["focusedPrior"]=focused
    d.verify()
    return focused
def exact_singleton_option(ui,core,area,expected):
    # Bound all visible source-declared options under the actual unique
    # Repositories listbox. Reject duplicates or other synthetic options;
    # the subsequent exact id action re-observes the same native control.
    nodes=ui.ax.scan(None,None)
    ancestor=({"list box"},{"Repositories"})
    options=[n for n in nodes if n.attrs.get("computed-role")=="option" and core.eligible(n,{n.role},area) and core.ancestry_has(n,*ancestor)]
    matches=core.id_matches(nodes,expected,"option",area,ancestor=ancestor,tag="button")
    proof={"visibleOptions":len(options),"exactExpectedOptions":len(matches),"readOnly":True}
    need(len(options)==len(matches)==1 and options[0]==matches[0],"exact filtered singleton checkout unavailable")
    return proof
FILES=[f"example-{i:03d}.txt" for i in range(104)]
SAMPLES=20
OUT=P("/evidence")
def need(ok,msg):
    if not ok:raise ValueError(msg)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
def emit(path,row):
    with path.open("x",encoding="utf8") as f:json.dump(row,f,indent=2)
def digest(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def cmd(*args,env=None):
    return subprocess.check_output(args,env=env,text=True,timeout=20).strip()
def wait(fn,reason,seconds=45):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            result=fn()
            if result:return result
        except (OSError,subprocess.SubprocessError,ValueError):pass
        time.sleep(.15)
    raise ValueError(reason)
def proc(pid):
    raw=P(f"/proc/{pid}/stat").read_text().rsplit(")",1)[1].split()
    uid=next(x for x in P(f"/proc/{pid}/status").read_text().splitlines() if x.startswith("Uid:")).split()[1:]
    return {"pid":pid,"ppid":int(raw[1]),"pgid":int(raw[2]),"session":int(raw[3]),"start":int(raw[19]),"cpuTicks":int(raw[11])+int(raw[12]),"rssPages":int(raw[21]),"uid":[int(v) for v in uid],"exe":str(P(f"/proc/{pid}/exe").resolve(strict=True))}
def owned_tree(pid,start,exe):
    rows={}
    for p in P("/proc").iterdir():
        if not p.name.isdecimal():continue
        try:row=proc(int(p.name));rows[row["pid"]]=row
        except (OSError,ValueError,StopIteration):continue
    primary=rows.get(pid)
    need(primary and primary["start"]==start and primary["exe"]==str(exe) and primary["ppid"]==os.getpid() and primary["pgid"]==primary["session"]==pid,"exact owned direct app changed")
    descendants={pid};previous=-1
    while len(descendants)!=previous:
        previous=len(descendants);descendants|={n for n,row in rows.items() if row["ppid"] in descendants}
        need(len(descendants)<=128,"unbounded app descendants")
    need({n for n,row in rows.items() if row["pgid"]==pid}<=descendants,"foreign member in exact app process group")
    selected=[rows[n] for n in sorted(descendants)]
    need(all(r["uid"]==[os.getuid()]*4 and r["start"]>=start and r["rssPages"]>=0 for r in selected) and any(P(r["exe"]).name=="WebKitWebProcess" for r in selected if r["pid"]!=pid),"unverified owned WebKit process tree")
    return {"timeNs":time.monotonic_ns(),"rows":selected}
def idle_metrics(first,last,ticks,page):
    key=lambda r:(r["pid"],r["start"],r["exe"],r["ppid"],r["pgid"],r["session"],tuple(r["uid"]))
    a={key(r):r for r in first["rows"]};b={key(r):r for r in last["rows"]}
    need(a.keys()==b.keys() and len(a)==len(first["rows"])==len(last["rows"]) and 5e9<=last["timeNs"]-first["timeNs"]<=20e9 and all(b[k]["cpuTicks"]>=a[k]["cpuTicks"] for k in a),"owned idle process tree changed; refuse undercount")
    return {"idleMs":(last["timeNs"]-first["timeNs"])/1e6,"idleCpuSeconds":sum(b[k]["cpuTicks"]-a[k]["cpuTicks"] for k in a)/ticks,"peakSampledRssBytes":max(sum(r["rssPages"] for r in first["rows"]),sum(r["rssPages"] for r in last["rows"]))*page,"descendantCount":len(a)}
def setup_env(root,home):
    env={k:v for k,v in os.environ.items() if k in ("PATH","DISPLAY","XAUTHORITY","DBUS_SESSION_BUS_ADDRESS","AT_SPI_BUS_ADDRESS","LANG","LC_ALL")}
    for k,rel in {"HOME":"home","XDG_DATA_HOME":"data","XDG_CONFIG_HOME":"config","XDG_CACHE_HOME":"cache","XDG_RUNTIME_DIR":"runtime","TMPDIR":"tmp"}.items():
        d=home/rel;d.mkdir(mode=0o700);env[k]=str(d)
    profile=home/"data/io.github.flowforever.gitdesktop";profile.mkdir(mode=0o700)
    gitconfig=home/"gitconfig";gitconfig.touch(mode=0o600)
    env.update(GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL=str(gitconfig),GIT_ALLOW_PROTOCOL="file",GIT_TERMINAL_PROMPT="0",GIT_OPTIONAL_LOCKS="0",GH_PROMPT_DISABLED="1",GD_SETTINGS_DIR=str(profile),LANG="C.UTF-8",LC_ALL="C.UTF-8")
    for k in ("GH_CONFIG_DIR","GLAB_CONFIG_DIR"):
        d=home/k.lower();d.mkdir(mode=0o700);env[k]=str(d)
    settings={"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en","recentRepos":[{"path":str(root/n),"name":n,"lastOpenedAt":"2026-12-25T00:00:00Z"} for n in REPO_NAMES]}
    (profile/"settings.json").write_text(json.dumps({"settings":settings}),encoding="utf8")
    return env,profile
def git_snapshot(repo,env):
    def g(*a):return cmd("git","--no-optional-locks","-C",str(repo),*a,env=env)
    return {"head":g("rev-parse","HEAD"),"tree":g("rev-parse","HEAD^{tree}"),"index":g("ls-files","--stage"),"status":g("status","--porcelain=v1","--untracked-files=all"),"branch":g("branch","--show-current"),"remotes":g("remote"),"refs":g("for-each-ref","--format=%(refname) %(objectname)"),"worktrees":g("worktree","list","--porcelain"),"common":g("rev-parse","--path-format=absolute","--git-common-dir"),"bytes":{p.name:digest(p) for p in sorted(repo.glob("*.txt"))}}
def seed(root,env):
    for i,name in enumerate(REPO_NAMES):
        repo=root/name;repo.mkdir(mode=0o700)
        cmd("git","-C",str(repo),"init","-b","main",env=env)
        files=FILES if i==0 else ["fixture.txt"]
        for f in files:(repo/f).write_text("synthetic base\n",encoding="utf8")
        cmd("git","-C",str(repo),"add","--",*files,env=env)
        cmd("git","-C",str(repo),"-c","user.name=GitEverything Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-m","fixture baseline",env=env)
        if i==0:
            for f in files:(repo/f).write_text("synthetic base\nsynthetic dirty\n",encoding="utf8")
    rows={n:git_snapshot(root/n,env) for n in REPO_NAMES}
    need(all(x["branch"]=="main" and x["remotes"]=="" for x in rows.values()) and len(rows["FixtureRepo"]["status"].splitlines())==104 and all(rows[n]["status"]=="" for n in REPO_NAMES[1:]),"wrong workload seed")
    for name,row in rows.items():
        repo=root/name
        need(row["refs"]=="refs/heads/main "+row["head"] and row["common"]==str(repo/".git") and row["worktrees"]=="worktree "+str(repo)+"\nHEAD "+row["head"]+"\nbranch refs/heads/main","unexpected extra seed ref/linked checkout/common directory")
    return rows
def exact_runtime_root():
    # The previously verified AT-SPI observer requires this precise root shape.
    # One authenticated extraction per version, never duplicate package build.
    for _ in range(20):
        d=P("/tmp")/("ge-packaged-ui."+"".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(6)))
        try:d.mkdir(mode=0o700);return d
        except FileExistsError:continue
    raise ValueError("cannot allocate exact isolated release root")
def payloads(root,runtime_roots,versions=VERSIONS):
    need(versions==VERSIONS or versions==(VERSIONS[0],),"wrong exact immutable sample version roster")
    source=P("/packages")
    proof=json.loads((OUT/"updater-signature-verification.json").read_text())
    runtime={}
    for ver in versions:
        body=source/ver/ASSET;size,sha=PINS[ver]
        need(body.resolve(strict=True)==body and body.is_file() and not body.is_symlink() and body.stat().st_size==size and digest(body)==sha,"wrong actual signed AppImage")
        row=next(x for x in proof["releases"] if x["version"]==ver)["assets"][0]
        need(row["platform"]=="linux" and row["sha256"]==sha and row["payloadSignatureVerified"] is row["trustedCommentSignatureVerified"] is True,"missing same-job cryptographic proof")
        version_root=exact_runtime_root();runtime_roots.append(version_root);dest=version_root/"release";dest.mkdir(mode=0o700);private=dest/"app.AppImage";shutil.copyfile(body,private);need(digest(private)==sha,"private AppImage copy mismatch");private.chmod(0o700)
        with (OUT/f"perf001-extract-{ver}.log").open("xb") as log:subprocess.run([str(private),"--appimage-extract"],cwd=dest,stdout=log,stderr=subprocess.STDOUT,check=True,timeout=90)
        app=dest/"squashfs-root/AppRun";need(app.exists() and os.access(app,os.X_OK) and app.resolve(strict=True).is_relative_to(dest),"wrong portable extraction")
        runtime[ver]=(app,sha)
    return runtime
def safe_remove(p,parent):
    need(p.parent==parent and p.resolve(strict=True)==p and not p.is_symlink(),"foreign synthetic cleanup root")
    prefix=str(p)+"/"
    mounts=[line.split()[4].replace("\\040"," ").replace("\\011","\t").replace("\\012","\n").replace("\\134","\\") for line in P("/proc/self/mountinfo").read_text().splitlines()]
    need(not any(x==str(p) or x.startswith(prefix) for x in mounts),"refuse crossing an active synthetic mount; disposable container cleanup")
    shutil.rmtree(p)
def process_group_stat(pid,raw,pgid):
    # Linux proc stat comm may include parentheses. Never retain comm, path,
    # argv, environment or any personal content in the diagnostic.
    fields=raw.rsplit(")",1)[1].split()
    need(len(fields)>=20 and raw.split(" (",1)[0]==str(pid) and fields[0] in "RSDZTWtXxKWPIN" and len(fields[0])==1,"invalid bounded kernel process-group stat")
    if int(fields[2])!=pgid:return None
    need(int(fields[3])==pgid and int(fields[19])>0 and pid>1 and int(fields[1])>=0,"unexpected exact private group/session identity")
    return {"pid":pid,"ppid":int(fields[1]),"startTicks":int(fields[19]),"state":fields[0]}
def group_roster(pgid):
    need(type(pgid) is int and pgid>1,"invalid exact private process group")
    rows=[]
    for item in P("/proc").iterdir():
        if not item.name.isdecimal():continue
        try:r=process_group_stat(int(item.name),(item/"stat").read_text(),pgid)
        except FileNotFoundError:continue # exited during read; absence separately required
        if r is not None:rows.append(r)
        need(len(rows)<=128,"unbounded private process-group census")
    return sorted(rows,key=lambda r:r["pid"])
def cleanup_live_leader(process,start):
    # Never call the older general group cleanup: it may KILL after the direct
    # leader exits. This route owns one exact disposable child/session only.
    def send(sig):
        if process.poll() is not None:return False
        live=proc(process.pid)
        need(start is not None and live["start"]==start and live["ppid"]==os.getpid() and live["pgid"]==live["session"]==process.pid,"refuse signaling identity-changed process; disposable container cleanup")
        if process.poll() is not None:return False
        os.killpg(process.pid,sig);return True
    if not send(signal.SIGTERM):return
    try:process.wait(timeout=5)
    except subprocess.TimeoutExpired:pass
    if process.poll() is None and send(signal.SIGKILL):
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:pass
def sample_mode():
    mode=os.environ.get("GE_UI_CASE")
    need(mode=="historical-performance-single","only exact first failed Linux sample route")
    return (VERSIONS[0],)
def run_sample(root,version,app,package_sha,number,baseline,ticks,page,driver,adapter,core,lifecycle):
    directory=OUT/f"perf001-{number:02d}-{version}";directory.mkdir()
    home=root/f"profile-{number:02d}-{version}";home.mkdir(mode=0o700)
    env,profile=setup_env(root,home);primary=root/"FixtureRepo"
    need(git_snapshot(primary,env)==baseline["FixtureRepo"],"primary changed before sample")
    process=None;window=None;exe=None;launch_identity=None;sample_clean=False;primary_error=None;stage="launch";ui=None
    try:
        with (directory/"actual-app.log").open("xb") as log:
            start=time.monotonic_ns();process=subprocess.Popen([str(app)],env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        launch_identity=proc(process.pid)["start"]
        def locate():
            need(process.poll() is None,"actual signed app exited")
            rows=[(w,p,e) for w,p,e in lifecycle.visible_windows() if e.is_relative_to(app.parent)]
            if len(rows)!=1:return None
            w,p,e=rows[0]
            need(p==process.pid and os.getpgid(p)==p,"wrong exact package process/window")
            return w,e
        stage="native-visible"
        window,exe=wait(locate,"actual signed app window not established");visible=time.monotonic_ns()
        subprocess.run(["xdotool","windowactivate","--sync",str(window)],check=True,timeout=10)
        d=driver.ExternalUIDriver(window,process.pid,exe,directory,"perf001")
        # Native adapter guard must see the exact version root and immutable
        # /release/squashfs-root executable. CoreAX separately binds Git root.
        version_root=app.parent.parent.parent
        need(re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",version_root.name) and version_root.parent==P("/tmp") and app==version_root/"release/squashfs-root/AppRun","wrong isolated native adapter extraction root")
        os.environ["GE_UI_ROOT"]=str(version_root)
        stage="native-ready"
        ui=core.CoreAX(d,adapter,root=root,profile=profile);ui.wait_ready();ready=time.monotonic_ns()
        row=proc(process.pid);need(row["start"]==launch_identity and row["ppid"]==os.getpid() and row["pgid"]==row["session"]==process.pid,"wrong direct sample process");identity=row["start"]
        stage="repo-search"
        ui.open_repositories()
        # 104 unfiltered List rows can extend beyond the native viewport, so
        # do not require an actionable structural listbox geometry yet. The
        # exact source-backed search control and headings are read-only here.
        ui.control("Open repository",core.BUTTON,ui.navigation_region(),positive=("ENABLED","SENSITIVE"))
        ui.control("All worktrees",core.TEXT)
        ui.control("Local repositories",core.TEXT)
        def filter_repo(text):
            keys=search_keysyms(text)
            evidence=directory/("search-input-"+("last" if text==REPO_NAMES[-1] else "primary")+".json")
            receipt={"method":"one-exact-native-x11-keysym-sequence","sourceRelease":RELEASE_SOURCE[version],
                "expectedFixture":text,"before":None,"afterSelect":None,"after":None,"typedOnce":False,"readbackPassed":False}
            try:
                if text==REPO_NAMES[-1]:
                    ui.control("Filter repositories",core.ENTRY|{"combo box"},click=True,positive=("EDITABLE","ENABLED","SENSITIVE"))
                    ui.control("Filter repositories",core.ENTRY|{"combo box"},positive=("EDITABLE","FOCUSED"))
                    receipt["before"]=focused_filter_census(ui,core,text)
                    need(receipt["before"]["exactFocusedCount"]==1,"exact editable input census is ambiguous")
                else:
                    need(text=="FixtureRepo","wrong second synthetic search")
                    receipt["before"]=reacquire_repository_filter(ui,core,d,profile,receipt)
                d.keys("ctrl+a")
                ui.control("Filter repositories",core.ENTRY|{"combo box"},positive=("EDITABLE","FOCUSED"))
                if text==REPO_NAMES[-1]:
                    receipt["afterSelect"]=focused_filter_census(ui,core,text)
                    need(receipt["afterSelect"]["exactFocusedCount"]==1,"focused filter changed before key sequence")
                else:
                    receipt["afterSelect"]=focused_filter_census(ui,core,REPO_NAMES[-1])
                    exact_focused_filter_readback(receipt["afterSelect"])
                receipt["typedOnce"]=True
                d.keys(*keys)
                ui.control("Filter repositories",core.ENTRY|{"combo box"},positive=("EDITABLE","ENABLED","SENSITIVE"),value=text)
                receipt["verifiedAfter"]=focused_filter_census(ui,core,text)
                exact_filter_readback(receipt["verifiedAfter"])
                receipt["readbackPassed"]=True
            finally:
                try:receipt["after"]=focused_filter_census(ui,core,text)
                except Exception as error:receipt["after"]={"censusError":type(error).__name__,"readOnly":True}
                emit(evidence,receipt)
        def exact_filtered(text,click=False):
            option=exact_search_roster(root,version,text)
            filter_repo(text)
            area=ui.control_by_id("repo-list-listbox","listbox",tag="div")
            singleton=exact_singleton_option(ui,core,area,option)
            emit(directory/("search-option-"+("last" if text==REPO_NAMES[-1] else "primary")+".json"),singleton)
            ui.control_by_id(option,"option",region=area,click=click,ancestor=({"list box"},{"Repositories"}))
        exact_filtered(REPO_NAMES[-1]);repo_ready=time.monotonic_ns()
        stage="repo-landing"
        exact_filtered("FixtureRepo",click=True);ui.current_repo="FixtureRepo";ui._active_repo()
        def scope(checked=None):
            return core.exact_all_files_switch(ui.ax.scan(None,None),"FixtureRepo",checked)
        stage="changed-files"
        current=ui._wait(scope,"exact All files scope in dirty fixture")
        if current.states["CHECKED"]:ui._act(lambda:scope(True),"switch exact All files off for 104 changed files",click=True)
        ui._act(lambda:scope(False),"exact changed-only scope")
        ui.control("Changes (104)",core.BUTTON,positive=("VISIBLE","SHOWING"))
        files_ready=time.monotonic_ns()
        # Oracle checks after the measured UI timestamps, not inside search
        # latency. Both exact queried repositories must remain unchanged.
        need(git_snapshot(primary,env)==baseline["FixtureRepo"] and git_snapshot(root/REPO_NAMES[-1],env)==baseline[REPO_NAMES[-1]],"exact queried Git state changed")
        stage="idle-owned-tree"
        d.verify();time.sleep(5);first=owned_tree(process.pid,identity,exe);time.sleep(5);last=owned_tree(process.pid,identity,exe)
        metrics=idle_metrics(first,last,ticks,page)
        settings=json.loads((profile/"settings.json").read_text())["settings"]
        need({(x["name"],x["path"]) for x in settings["recentRepos"]}=={(n,str(root/n)) for n in REPO_NAMES} and len(settings["recentRepos"])==104,"actual stored 104-repo roster changed")
        need(git_snapshot(primary,env)==baseline["FixtureRepo"],"actual workload mutated primary")
        stage="normal-close"
        req=lifecycle.request_normal_close(d,directory);exit=lifecycle.wait_clean_exit(process,window,exe,req)
        need(git_snapshot(primary,env)==baseline["FixtureRepo"],"normal exit mutated primary")
        need(all(lifecycle.absent(x["pid"]) for x in last["rows"]),"sampled exact app descendants still live after normal exit")
        stage="profile-retirement"
        sample_clean=True
        return {"version":version,"sample":number,"packageSha256":package_sha,"pid":process.pid,"startTicks":identity,"window":window,"exeSha256":digest(exe),"timesNs":{"start":start,"visible":visible,"ready":ready,"repoReady":repo_ready,"filesReady":files_ready},"metrics":metrics,"idleBefore":first,"idleAfter":last,"profileRepos":104,"dirtyFiles":104,"nativeEvents":ui.events,"normalClose":exit,"releaseSelector":RELEASE_SOURCE[version]}
    except BaseException as ex:
        primary_error=ex
        raise
    finally:
        cleanup=None;record={"stage":stage,"primaryException":type(primary_error).__name__ if primary_error else None,"before":None,"after":None,"groupAbsent":False,"leaderExit":None}
        try:
            if process is not None:
                record["before"]=group_roster(process.pid)
                if process.poll() is None:cleanup_live_leader(process,launch_identity)
                # Explicit isolated init reaps zombies; do not count a live or
                # zombie descendant as retired. No post-leader signal fallback.
                end=time.monotonic()+20
                while not lifecycle.absent(process.pid,True) and time.monotonic()<end:time.sleep(.2)
                record["after"]=group_roster(process.pid);record["groupAbsent"]=lifecycle.absent(process.pid,True);record["leaderExit"]=process.poll()
                need(record["leaderExit"] is not None and record["groupAbsent"] and not record["after"],"app process group not retired")
            # Failed or uncertain samples remain inside disposable --rm container.
            if sample_clean:safe_remove(home,root)
        except BaseException as ex:
            cleanup=ex
        try:
            record["cleanupException"]=type(cleanup).__name__ if cleanup else None
            emit(directory/"sample-process-group.json",record)
            if primary_error and ui is not None:
                notes=[]
                for name in ("repo-list-listbox",source_repo_option(version,root/REPO_NAMES[-1]),source_repo_option(version,root/REPO_NAMES[0])):
                    detail=ui.identity_notes.get(name)
                    if not isinstance(detail,dict):continue
                    candidates=detail.get("candidates",[]);need(len(candidates)<=64,"unbounded candidate diagnostics")
                    notes.append({"target":name,"candidates":[{"exactId":x["attrs"].get("id")==name,"declaredRole":x["attrs"].get("computed-role")==detail.get("expectedComputedRole"),"exactTag":x["attrs"].get("tag")==('div' if name=='repo-list-listbox' else 'button'),"webkit":x["attrs"].get("toolkit")=="WebKitGTK","inRegion":x["inRegion"],"visible":x["states"].get("VISIBLE") is True,"showing":x["states"].get("SHOWING") is True} for x in candidates]})
                emit(directory/"sample-exact-selector-diagnostics.json",{"release":RELEASE_SOURCE[version],"stage":stage,"targets":notes,"readOnly":True})
        except BaseException as ex:
            cleanup=BaseExceptionGroup("cleanup and diagnostic failures",[cleanup,ex]) if cleanup else ex
        if cleanup:
            if primary_error:raise BaseExceptionGroup("sample and cleanup both failed",[primary_error,cleanup]) from None
            raise cleanup
def summarize(samples):
    out={}
    for version in VERSIONS:
        subset=[r for r in samples if r["version"]==version];need(len(subset)==SAMPLES and {r["sample"] for r in subset}==set(range(SAMPLES)),"missing actual paired sample")
        values={"processColdToVisibleMs":[],"processColdToNativeReadyMs":[],"nativeReadyTo104RepoSearchMs":[],"repoSearchTo104DirtyFilesMs":[],"idleCpuSeconds":[],"peakSampledRssBytes":[]}
        for r in subset:
            t=r["timesNs"];series=[t[k] for k in ("start","visible","ready","repoReady","filesReady")];need(series==sorted(series) and series[0]>0 and r["profileRepos"]==r["dirtyFiles"]==104 and r["normalClose"]["exit"]==0,"wrong actual sample")
            for k,a,b in (("processColdToVisibleMs",0,1),("processColdToNativeReadyMs",0,2),("nativeReadyTo104RepoSearchMs",2,3),("repoSearchTo104DirtyFilesMs",3,4)):values[k].append((series[b]-series[a])/1e6)
            for k in ("idleCpuSeconds","peakSampledRssBytes"):values[k].append(r["metrics"][k])
        out[version]={k:{"p50":sorted(v)[math.ceil(len(v)*.5)-1],"p95":sorted(v)[math.ceil(len(v)*.95)-1],"samples":len(v)} for k,v in values.items()}
    return out
def main():
    need(os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture" and os.environ.get("GE_UI_CASE")=="historical-performance-single" and {p.name for p in P("/sys/class/net").iterdir()}=={"lo"} and os.getuid()==0 and OUT.resolve(strict=True)==OUT and OUT.is_dir(),"wrong exact isolated performance lane")
    need(all(row.split()[0]=="lo" and row.split()[1]!="00000000" for row in P("/proc/net/route").read_text().splitlines()[1:]) and all(row.split()[-1]=="lo" for row in P("/proc/net/ipv6_route").read_text().splitlines()),"wrong external container routes")
    need(cmd("xdotool","getdisplaygeometry")=="1440 900","wrong fixed same-runner display")
    need(P("/proc/1/comm").read_text().strip()=="docker-init" and P("/proc/1/exe").resolve(strict=True).name=="docker-init","isolated Docker init reaper not verified")
    versions=sample_mode()
    driver=load("perf_driver","/ui-driver.py");adapter=load("perf_ax","/diff-ax.py");core=load("perf_core","/core-ax.py");lifecycle=load("perf_lifecycle","/open-restart.py")
    root=P(tempfile.mkdtemp(prefix="ge-signed-perf-pair.",dir="/tmp")).resolve(strict=True)
    samples=[];runtime_roots=[];complete=False
    try:
        setup=root/"seed-profile";setup.mkdir();env,_=setup_env(root,setup)
        baseline=seed(root,env);runtime=payloads(root,runtime_roots,versions);ticks=os.sysconf("SC_CLK_TCK");page=os.sysconf("SC_PAGE_SIZE")
        emit(OUT/"perf001-pair-start.json",{"versions":list(versions),"packageDigests":{v:PINS[v] for v in versions},"samplesPerVersion":1,"repoCount":104,"dirtyFiles":104,"fixtureSha256":hashlib.sha256(json.dumps(baseline,sort_keys=True).encode()).hexdigest(),"cpuTicksPerSecond":ticks,"pageBytes":page,"kernel":os.uname().release,"display":"1440x900","scope":"actual signed portable Linux release comparison; process-cold, not OS cache-cold"})
        version=versions[0];own=run_sample(root,version,*runtime[version],0,baseline,ticks,page,driver,adapter,core,lifecycle);samples.append(own);emit(OUT/f"perf001-sample-00-{version}.json",own)
        need({n:git_snapshot(root/n,env) for n in REPO_NAMES}==baseline,"actual pair changed a synthetic repository")
        for version in VERSIONS:need(digest(P("/packages")/version/ASSET)==PINS[version][1],"source signed bytes changed")
        emit(OUT/"perf001-single-sample-qualified.json",{"schemaVersion":1,"functionalCase":"GE-PERF-001","scope":"one exact 0.15.110 signed sample diagnostic, no paired statistics or admission","runId":os.environ.get("GITHUB_RUN_ID"),"sourceSha":os.environ.get("GITHUB_SHA"),"samples":len(samples),"normalClose":own["normalClose"],"gitUnchanged":True,"caseAdmitted":False,"baselineAdmission":False})
        complete=True
    finally:
        need(root.parent==P("/tmp") and root.resolve(strict=True)==root and re.fullmatch(r"ge-signed-perf-pair\.[A-Za-z0-9_]{8}",root.name),"refuse foreign perf root cleanup")
        if complete:
            safe_remove(root,P("/tmp"))
            for version_root in runtime_roots:
                need(re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",version_root.name),"wrong exact runtime cleanup root")
                safe_remove(version_root,P("/tmp")) # failed fixture remains inside disposable --rm container
if __name__=="__main__":main()
