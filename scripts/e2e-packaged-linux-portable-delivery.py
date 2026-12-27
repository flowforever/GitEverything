"""Actual signed Linux AppImage portable delivery, normal exit, private removal.

No OS installation/FUSE claim, no real account, DOM, OCR, or forced exit can
qualify. The existing offline launcher owns the actual process and waits it.
Pure guard fixtures are not product proof.
"""
import hashlib,importlib.util,json,os,pathlib,re,shutil,subprocess,sys,time
P=pathlib.Path
CASE="portable-delivery"
ASSET="GitDesktop-Flowforever-linux-x86_64.AppImage"
SHA="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
SIZE=106289656
def require(ok,message):
    if not ok:raise RuntimeError(message)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
def emit(path,doc):
    with path.open("x") as out:json.dump(doc,out,indent=2)
def read(path):
    require(path.is_file() and not path.is_symlink(),"missing exact fixture evidence")
    return json.loads(path.read_text())
def digest(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def paths(env):
    require(env.get("GE_PACKAGED_CONTAINER")=="offline-fixture" and env.get("GE_UI_CASE")==CASE,"wrong dedicated signed portable scope")
    root=P(env["GE_UI_ROOT"]);repo=P(env["GE_UI_REPO"]);profile=P(env["GE_UI_PROFILE"]);evidence=P(env["GE_UI_EVIDENCE"])
    require(root.parent==P("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) and root.resolve(strict=True)==root,"wrong private root")
    require(repo==root/"FixtureRepo" and repo.resolve(strict=True)==repo and (repo/".git").is_dir() and not (repo/".git").is_symlink(),"wrong private Git fixture")
    require(profile==root/"data/io.github.flowforever.gitdesktop" and profile.resolve(strict=True)==profile and evidence==P("/evidence") and evidence.resolve(strict=True)==evidence,"wrong isolated profile/evidence")
    require(env.get("HOME")==str(root/"home") and env.get("XDG_DATA_HOME")==str(root/"data") and env.get("XDG_CONFIG_HOME")==str(root/"config"),"wrong isolated registration root")
    require(env.get("GIT_ALLOW_PROTOCOL")=="file" and env.get("GD_SETTINGS_DIR")==str(profile),"wrong offline Git/profile isolation")
    return root,repo,profile,evidence
def registration(root):
    # AppImage extraction is a portable runtime, not an installer. Observe
    # all entries in the private app-registration directories, never host.
    out={}
    for rel in ("data/applications","home/.local/share/applications","config/autostart","home/.config/autostart"):
        p=root/rel
        for a in [p,*p.parents]:
            if a==root:break
            require(not a.is_symlink(),"registration path is symlink")
        if p.exists():
            require(p.is_dir(),"registration path type")
            rows=[]
            for x in sorted(p.rglob("*")):
                require(not x.is_symlink() and (x.is_file() or x.is_dir()),"unexpected registration entry")
                if x.is_file():rows.append([str(x.relative_to(p)),digest(x)])
            out[rel]=rows
        else:out[rel]=[]
    return out
def git_snapshot(repo):
    def git(*args):
        return subprocess.check_output(["git","--no-optional-locks","-C",str(repo),*args],timeout=20).decode()
    return {k:git(*a) for k,a in {
        "head":("rev-parse","HEAD"),"branch":("branch","--show-current"),"refs":("for-each-ref","--format=%(refname) %(objectname)"),
        "status":("status","--porcelain=v1","--untracked-files=all"),"index":("ls-files","--stage"),"remote":("remote",),"stash":("stash","list")}.items()}
def zero_registration(rows):
    return set(rows)=={"data/applications","home/.local/share/applications","config/autostart","home/.config/autostart"} and all(v==[] for v in rows.values())
def settings(profile):
    s=read(profile/"settings.json")["settings"]
    require(s.get("closeToTray") is False and s.get("analyticsEnabled") is False and s.get("recordReplay") is False and s.get("autoFetch") is False and s.get("recentRepos")==[],"unexpected portable fixture settings")
    return s
def process_start(pid):
    return P(f"/proc/{pid}/stat").read_text().rsplit(")",1)[1].split()[19]
def absent(pid,group=False):
    try:
        (os.killpg if group else os.kill)(pid,0)
    except ProcessLookupError:return True
    return False
def package_copy(root):
    private=root/"release/app.AppImage";extracted=root/"release/squashfs-root";source=P("/packages/0.15.111")/ASSET
    require(private.is_file() and private.stat().st_size==SIZE and not private.is_symlink() and digest(private)==SHA,"wrong signed portable copy")
    require(extracted.is_dir() and not extracted.is_symlink() and (extracted/"AppRun").exists(),"missing actual extracted portable runtime")
    require(source.is_file() and not source.is_symlink() and source.stat().st_size==SIZE and digest(source)==SHA,"original signed package identity changed")
    return private,extracted,source
def termination_ok(before,wait_status,pid_absent,group_absent,window_absent):
    return (type(wait_status) is int and wait_status==0 and type(before.get("pid")) is int and before["pid"]>1
        and before.get("pgid")==before["pid"] and before.get("nativeClose")== "Alt+F4" and before.get("forcedTermination") is False
        and pid_absent is True and group_absent is True and window_absent is True)
def remove_portable(root,private,extracted):
    release=root/"release"
    require(release.resolve(strict=True)==release and release.is_dir() and not release.is_symlink()
        and private==release/"app.AppImage" and extracted==release/"squashfs-root"
        and set(release.iterdir())=={private,extracted},"unexpected portable removal boundary")
    shutil.rmtree(release)
    require(not release.exists() and not release.is_symlink() and not private.exists() and not extracted.exists(),"portable removal incomplete")
def main():
    root,repo,profile,evidence=paths(os.environ)
    require({p.name for p in P("/sys/class/net").iterdir()}=={"lo"},"network namespace is not isolated")
    args=sys.argv[1:]
    if args==["--seed"]:
        settings(profile);rows=registration(root);require(zero_registration(rows),"preexisting private registration")
        emit(evidence/"portable-before.json",{"registration":rows,"git":git_snapshot(repo),"profile":str(profile),"root":str(root)})
        return
    before=read(evidence/"portable-before.json");require(before["root"]==str(root) and before["profile"]==str(profile),"fixture identity changed")
    if args==["--finish"]:
        closing=read(evidence/"portable-close-request.json")
        require(closing["pid"]==int(os.environ["GE_UI_PID"])==int(os.environ["GE_UI_PGID"]) and closing["window"]==int(os.environ["GE_UI_WINDOW_ID"]),"wrong close process")
        wait_status=int(os.environ["GE_UI_EXIT_WAIT_STATUS"])
        pid_absent=absent(closing["pid"]);group_absent=absent(closing["pgid"],True)
        display_geometry=subprocess.check_output(["xdotool","getdisplaygeometry"],text=True,timeout=10).strip()
        require(display_geometry=="1440 900","actual isolated X11 display not alive after quit")
        window_absent=subprocess.run(["xdotool","getwindowpid",str(closing["window"])],capture_output=True,timeout=10).returncode!=0
        require(termination_ok(closing,wait_status,pid_absent,group_absent,window_absent),"normal native quit not proved")
        settings(profile);require(git_snapshot(repo)==before["git"],"Git changed after normal exit")
        rows=registration(root);require(rows==before["registration"] and zero_registration(rows),"portable package registered outside its own extracted tree")
        private,extracted,source=package_copy(root)
        emit(evidence/"portable-normal-exit.json",{"closing":closing,"waitStatus":wait_status,"pidAbsent":pid_absent,"processGroupAbsent":group_absent,"windowAbsent":window_absent,"displayGeometryAfter":display_geometry,"gitUnchanged":True,"registrationUnchanged":True})
        remove_portable(root,private,extracted)
        require(digest(source)==SHA and git_snapshot(repo)==before["git"] and registration(root)==rows,"portable removal altered unrelated fixture")
        removal={"privatePackageRemoved":True,"privateExtractionRemoved":True,"originalReadOnlyAssetUnchanged":True,"registrationBefore":before["registration"],"registrationAfter":rows,"noPrivateRegistrationPresent":True,"portableRuntimeOnly":True,"gitUnchanged":True}
        emit(evidence/"portable-removal.json",removal)
        # No fake live-window recording after exit; corroborate actual prior
        # owned screenshot and separate independent normal-exit/removal proof.
        base={"caseId":"GE-NAT-004","result":"observed-passed-subcheck","scope":"actual published package portable runtime; non-admission","window":closing["window"],"pid":closing["pid"],"binaryPath":closing["exe"],"observation":closing["observation"]}
        with (evidence/"external-checks.jsonl").open("a") as f:
            f.write(json.dumps(dict(base,check="actual signed Linux portable AppImage exits normally from owned foreground native window",details={"normalExit":"portable-normal-exit.json"}))+"\n")
            f.write(json.dumps(dict(base,check="actual private portable AppImage and extraction removed after clean exit; no registration present",details=removal))+"\n")
        return
    require(args in ([],["--ready"]),"wrong portable delivery phase")
    dmod=load("portable_driver","/ui-driver.py");adapter=load("portable_ax","/diff-ax.py");core=load("portable_core","/core-ax.py")
    if args==["--ready"]:
        d=dmod.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],evidence/"startup","startup")
        ui=core.CoreAX(d,adapter,root=root,profile=profile);ui.wait_ready()
        emit(evidence/"startup/ready.json",{"scope":"actual owned AX startup; no OCR","observation":ui.last})
        return
    f=load("portable_diff_fixture","/diff-fixture.py");package=f.check_package_proof(root,evidence)
    package_copy(root);settings(profile);require(git_snapshot(repo)==before["git"],"Git changed before close")
    d=dmod.ExternalUIDriver.from_env();ui=core.CoreAX(d,adapter,root=root,profile=profile)
    ui.wait_ready();ui.open_repositories()
    # Actual empty-profile Repositories need not expose a listbox. The exact
    # two prior observed positive controls prove rendered destination instead.
    ui.control("Open repository",core.BUTTON,ui.navigation_region(),positive=("ENABLED","SENSITIVE"))
    ui.control("All worktrees",core.TEXT);ui.control("Local repositories",core.TEXT)
    require(d.pid==int(os.environ["GE_UI_PGID"]) and os.getpgid(d.pid)==d.pid,"AppRun waiter not exact app owner")
    d.verify();d.screenshot("portable-before-close")
    web_pids=[int(x) for x in (evidence/"web-process-ui.txt").read_text().splitlines()]
    require(web_pids and len(set(web_pids))==len(web_pids) and all(x>1 and x!=d.pid and os.getpgid(x)==d.pid for x in web_pids),"owned WebKit process not present")
    web=[{"pid":x,"exe":str(P(f"/proc/{x}/exe").resolve(strict=True))} for x in web_pids]
    require(all(P(x["exe"]).name=="WebKitWebProcess" for x in web),"wrong exact WebKit child executable")
    closing={"pid":d.pid,"pgid":os.getpgid(d.pid),"window":d.window_id,"exe":str(d.exe),"exeSha256":digest(d.exe),"processStart":process_start(d.pid),"observation":d.last,"nativeClose":"Alt+F4","forcedTermination":False,"package":package,"AXObservations":ui.events,"webProcesses":web}
    emit(evidence/"portable-close-request.json",closing)
    d.record("GE-NAT-004","actual signed 0.15.111 extracted portable AppImage launches real owned WebKit window",{"package":package,"AXObservations":ui.events,"portableRuntimeOnly":True})
    # Actual window manager close request only; no signal or process kill.
    d.keys("alt+F4")
if __name__=="__main__":main()
