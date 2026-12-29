"""Signed production Mac Agent native subchecks, closed synthetic CLI, no build/provider/admission."""
import hashlib,importlib.util,json,os,pathlib,plistlib,re,shutil,stat,subprocess,sys,tempfile,time
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
common=load("common","e2e-packaged-macos-open-restart.py")
b=common.b;mac=common.macproof
f=load("fixture","e2e-packaged-macos-agent-fixture.py")
require=b.require
def wait_selected_agent(census,selection,record,expected_id,*,clock=time.monotonic,sleep=time.sleep):
    """Only genuinely absent or not-yet-selected exact owned tab may settle.
    The caller has already bound every observation to the same live process,
    window, kernel start and foreground. Never retry ambiguous/foreign input.
    """
    deadline=clock()+35;previous=None
    for attempt in range(40):
        require(clock()<deadline,"exact Agent tab selection readiness deadline")
        row=census();record(attempt,row)
        require(row.get("operation")=="agent-selected-census" and row.get("expectedTabId")==expected_id and row.get("readOnly") is True and row.get("globalInputPosted") is False and row.get("foreignContentTraversed") is False,"wrong exact Agent selected census")
        require(type(row.get("ownedNodes")) is int and 0<row["ownedNodes"]<=5000,"wrong bounded owned Agent inventory")
        candidates=row.get("candidates");require(type(candidates) is list and len(candidates)<=1,"ambiguous exact Agent selected candidate")
        if not candidates:
            require(previous is None,"previous selected Agent tab disappeared");sleep(.5);continue
        c=candidates[0];require(type(c) is dict and set(c)=={"exactId","role","selected","positive","contained","bounds"},"wrong exact Agent tab projection")
        require(c["exactId"] is True and c["role"] in ("AXRadioButton","AXTab","AXTabButton") and c["positive"] is True and c["contained"] is True and type(c["selected"]) is bool,"foreign or unsupported exact Agent tab projection")
        box=c["bounds"];require(type(box) is list and len(box)==4 and all(type(x) in (int,float) and x==x and abs(x)<=100000 for x in box) and box[0]<box[2] and box[1]<box[3],"wrong exact Agent tab bounds")
        if not c["selected"]:
            require(previous is None,"previous selected Agent tab became unselected");sleep(.5);continue
        if previous is None:
            previous=c;sleep(.5);continue
        require(c==previous,"exact Agent selected tab changed between observations")
        final=selection()
        require(final.get("id")==expected_id and final.get("selected") is True and final.get("role")==c["role"] and final.get("bounds")==box,"strict Agent selected receipt differs from census")
        return final
    raise ValueError("exact Agent selected readiness attempts exhausted")
def kernel_child_diagnostic(raw):
    require(type(raw) is bytes and 0<len(raw)<=2048,"wrong bounded child identity diagnostic")
    def unique(rows):
        result={}
        for k,v in rows:require(k not in result,"duplicate child diagnostic field");result[k]=v
        return result
    row=json.loads(raw,object_pairs_hook=unique)
    flags=("info","pid","parentPid","pgid","uid","start")
    require(type(row) is dict and set(row)=={"stage","childImage","parentImage",*flags} and row["stage"]=="initial-kernel-identity" and all(type(row[k]) is bool for k in flags),"wrong child diagnostic shape")
    require(row["childImage"] in ("exact","other","unavailable","not-checked") and row["parentImage"] in ("exact","other","unavailable","not-checked"),"foreign child diagnostic image category")
    require(not (all(row[k] for k in flags) and row["childImage"]==row["parentImage"]=="exact"),"diagnostic contradicts exact identity failure")
    return row
def verify_native_preflight(row,pid,parent,sha):
    require(type(row) is dict and set(row)=={"pid","ppid","pgid","startSeconds","startMicroseconds","executableExact","fixtureSha256","preflightOnly"},"wrong native fixture preflight fields")
    require(type(pid) is int and pid>1 and type(parent) is int and parent>1 and all(type(row[k]) is int for k in ("pid","ppid","pgid")) and row["pid"]==row["pgid"]==pid and row["ppid"]==parent and pid!=parent and row["executableExact"] is True and row["preflightOnly"] is True and row["fixtureSha256"]==sha and type(sha) is str and len(sha)==64 and all(c in "0123456789abcdef" for c in sha),"wrong exact fixture preflight identity")
    require(type(row["startSeconds"]) is str and row["startSeconds"].isdigit() and int(row["startSeconds"])>0 and type(row["startMicroseconds"]) is str and row["startMicroseconds"].isdigit() and 0<=int(row["startMicroseconds"])<1000000,"wrong fixture kernel start")

NATIVE_SOURCE="test/e2e/packaged/signed-macos-agent-fixture.swift"
NATIVE_HEADER="test/e2e/packaged/signed-macos-diagnostic-identity.h"
NATIVE_SOURCE_SHA="f1011cf53b31fd63c6e0b821359ce6590f29f80128d6d173ce905b4484527b40"
NATIVE_HEADER_SHA="9b2f083d9de3955c6068d4a857c0634c4abfb1864a444c72a57be1948e77cb8b"
def xcode_compiler_path(raw):
    require(type(raw) is bytes and len(raw)<=1024,"wrong bounded xcrun compiler selection")
    value=raw.decode("ascii")
    require(re.fullmatch(r"/Applications/Xcode(?:[_.-][A-Za-z0-9_.-]+)?\.app/Contents/Developer/Toolchains/XcodeDefault\.xctoolchain/usr/bin/swiftc\n",value) is not None,"wrong exact Apple Xcode compiler selection")
    return P(value.rstrip("\n"))
def swift_version(raw):
    require(type(raw) is bytes and 0<len(raw)<=2048,"wrong bounded compiler version")
    value=raw.decode("ascii").strip()
    require(re.fullmatch(r"Apple Swift version [0-9]+(?:\.[0-9]+){1,3}[^\r\n]*\nTarget: (?:x86_64|arm64)-apple-macosx[0-9.]+",value) is not None,"wrong exact Apple Swift compiler version")
    return value
def file_meta(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_ctime_ns,st.st_mtime_ns)
def held_file_digest(path,maximum,root_owned=False):
    require(path.resolve(strict=True)==path,"aliased exact compiler input")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        a=os.fstat(fd)
        require(stat.S_ISREG(a.st_mode) and 0<a.st_size<=maximum and a.st_nlink>=1 and (not root_owned or a.st_uid==0 and a.st_mode&0o022==0),"wrong exact held compiler input metadata")
        with os.fdopen(fd,"rb",closefd=False) as contents:digest=hashlib.file_digest(contents,"sha256").hexdigest()
        require(file_meta(a)==file_meta(os.fstat(fd))==file_meta(path.lstat()),"exact held compiler input changed")
        return digest,file_meta(a)
    finally:os.close(fd)
def scoped_xcode_compiler(selected):
    canonical=selected.resolve(strict=True)
    require(canonical.parent==selected.parent and canonical.name in ("swiftc","swift-driver") and canonical.is_file(),"wrong canonical Apple toolchain compiler image")
    # A standard Apple swiftc symlink may target its sibling swift-driver. Preserve
    # argv[0] as the reviewed absolute swiftc alias, but execute the exact resolved
    # binary explicitly. No other alias, Xcode directory symlink or writable chain.
    xcode=selected.parents[6];require(xcode.parent==P("/Applications"),"wrong exact Xcode bundle")
    dirs=list(reversed([p for p in selected.parents if p==xcode or xcode in p.parents]))
    metadata=[]
    for p in dirs:
        st=p.lstat()
        require(p.resolve(strict=True)==p and stat.S_ISDIR(st.st_mode) and st.st_uid==0 and st.st_mode&0o022==0,"untrusted writable Xcode toolchain directory")
        metadata.append(file_meta(st))
    selected_stat=selected.lstat()
    require(selected_stat.st_uid==0 and (stat.S_ISLNK(selected_stat.st_mode) or stat.S_ISREG(selected_stat.st_mode) and selected_stat.st_mode&0o022==0),"untrusted exact Swift compiler alias")
    digest,meta=held_file_digest(canonical,1024*1024*1024,root_owned=True)
    require(os.access(canonical,os.X_OK) and not os.access(canonical,os.W_OK),"wrong actual Swift executable permissions")
    return canonical,digest,(file_meta(selected_stat),tuple(metadata),meta)
def compile_native_fixture(root,exe,out):
    src=P(NATIVE_SOURCE).absolute();header=P(NATIVE_HEADER).absolute()
    expected=(held_file_digest(src,1024*1024),held_file_digest(header,1024*1024))
    require(expected[0][0]==NATIVE_SOURCE_SHA and expected[1][0]==NATIVE_HEADER_SHA and not exe.exists() and not exe.is_symlink(),"wrong reviewed native fixture source/header")
    ce={"PATH":"/usr/bin:/bin:/usr/sbin:/sbin","HOME":str(root/"home"),"TMPDIR":str(root/"tmp"),"LC_ALL":"C"}
    found=b.subprocess_run(["/usr/bin/xcrun","--find","swiftc"],env=ce,timeout=15)
    require(not found.stderr,"exact Apple xcrun selection refused")
    selected=xcode_compiler_path(found.stdout)
    observed=scoped_xcode_compiler(selected);canonical,toolsha,_=observed
    ce["DEVELOPER_DIR"]=str(selected.parents[4])
    def invoke(args,timeout):
        require(scoped_xcode_compiler(selected)==observed,"Swift compiler changed before execution")
        proc=subprocess.run([str(selected),*map(str,args)],executable=str(canonical),env=ce,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
        require(scoped_xcode_compiler(selected)==observed,"Swift compiler changed after execution")
        return proc
    version_proc=invoke(["--version"],15)
    require(version_proc.returncode==0 and not version_proc.stderr,"exact Swift compiler version refused")
    version=swift_version(version_proc.stdout)
    result=invoke(["-import-objc-header",header,src,"-o",exe],120)
    require(len(result.stdout)+len(result.stderr)<=1024*1024,"native fixture compiler output overflow")
    (out/"agent-native-fixture-build.log").write_bytes(result.stdout+result.stderr)
    require(result.returncode==0 and exe.exists() and not exe.is_symlink(),"exact native synthetic fixture compile refused")
    exe.chmod(0o700)
    require(exe.stat().st_uid==os.geteuid() and exe.stat().st_nlink==1 and exe.stat().st_mode&0o777==0o700,"wrong compiled native fixture ownership")
    native_sha,_=held_file_digest(exe,8*1024*1024)
    with exe.open("rb") as handle:require(handle.read(4) in (b"\xcf\xfa\xed\xfe",b"\xfe\xed\xfa\xcf"),"compiled fixture is not native Mach-O64")
    require((held_file_digest(src,1024*1024),held_file_digest(header,1024*1024))==expected and held_file_digest(exe,8*1024*1024)[0]==native_sha,"native fixture compiler inputs/output changed")
    b.emit(out,"agent-native-fixture-compile.json",{"compilerPath":str(canonical),"compilerInvocation":str(selected),"compilerSha256":toolsha,"compilerVersion":version,"sourceSha256":NATIVE_SOURCE_SHA,"headerSha256":NATIVE_HEADER_SHA,"fixtureSha256":native_sha,"nativeMachO64":True,"baselineAdmission":False})
    return native_sha

def run():
    require(sys.argv[1:]==[] and os.environ.get("GE_MAC_AGENT_ONLY")=="1","dedicated signed Mac Agent lane required")
    temp,source,out=b.environment(os.environ,"core-open-restart")
    b.subprocess_run([sys.executable,"-B","scripts/e2e-packaged-external-native-proof.py","macos"],timeout=90)
    proof=json.loads((out/"native-ui-package-proof.json").read_bytes());asset=b.exact_payload(source,proof)
    home=P.home().resolve(strict=True);protected=b.no_existing_app(home)
    real_profile=home/"Library/Application Support"/b.BUNDLE_ID
    require(b.exact_absent(real_profile) and real_profile.parent.resolve(strict=True)==real_profile.parent,"existing or aliased real profile refused")
    root=P(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.",dir=temp)).resolve(strict=True)
    synthetic_home,profile,real_profile=common.profile_paths(root,home);protected=[*protected,real_profile]
    bundle=root/"install/GitEverything.app";binary=bundle/"Contents/MacOS/gitdesktop-flowforever"
    mount=root/"mount";repo=root/"FixtureRepo";helper=root/"observe";app=None;identity=None;profile_owned=False;success=False;forced=False
    try:
        for p in (bundle.parent,mount,root/"gh-config",root/"glab-config",synthetic_home):p.mkdir()
        env=b.app_environment({k:os.environ[k] for k in ("GITHUB_ACTIONS","GITHUB_REF","GITHUB_EVENT_NAME","GITHUB_REPOSITORY","GITHUB_SHA","GITHUB_RUN_ID","RUNNER_ENVIRONMENT","RUNNER_OS","RUNNER_TEMP","GE_MAC_MATRIX_SCENARIO") if k in os.environ},root,profile)
        env.update(GE_MAC_DELIVERY_ROOT=str(root),GE_MAC_AGENT_ONLY="1",GE_SIGNED_NATIVE_UI="core-open-restart",GIT_CONFIG_GLOBAL=str(root/"gitconfig"),HOME=str(synthetic_home),GIT_NO_REPLACE_OBJECTS="1",CODEX_HOME=str(root/"codex-home"),PATH=str(root/"bin")+":/usr/bin:/bin:/usr/sbin:/sbin",TMPDIR=str(root/"tmp"))
        for p in (root/"bin",root/"codex-home",root/"tmp",root/"agent-journal"):p.mkdir(mode=0o700)
        for key in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","CLAUDE_CONFIG_DIR","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_AUTHOR_NAME","GIT_AUTHOR_EMAIL","GIT_AUTHOR_DATE","GIT_COMMITTER_NAME","GIT_COMMITTER_EMAIL","GIT_COMMITTER_DATE","EMAIL"):env.pop(key,None)
        for key in list(env):
            if key.startswith(("GIT_CONFIG_KEY_","GIT_CONFIG_VALUE_","GE_MAC_DIAGNOSTIC_","GE_MAC_RESTART_")):env.pop(key)
        common.profile_guard(root,home,env,prepared=False);profile.mkdir(parents=True,exist_ok=False);profile_owned=True
        common.profile_guard(root,home,env,prepared=True)
        gitexe=shutil.which("git",path=env["PATH"]);require(gitexe=="/usr/bin/git","exact system Git executable unavailable")
        def setup_git(*args):return b.subprocess_run([gitexe,*args],env=env)
        for k,v in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("init.defaultBranch","main"),("core.autocrlf","false"),("core.hooksPath",str(root/"empty-hooks"))):
            setup_git("config","--file",env["GIT_CONFIG_GLOBAL"],k,v)
        (root/"empty-hooks").mkdir();repo.mkdir()
        setup_git("-C",repo,"init","--initial-branch=main")
        fixture=repo/"fixture.txt";fixture.write_text(f.TRACKED)
        setup_git("-C",repo,"add","--","fixture.txt");setup_git("-C",repo,"commit","-m","Synthetic base fixture")
        exe=root/"bin/codex"
        native_sha=compile_native_fixture(root,exe,out)
        # Use private env for exact Git oracle; no host user Git configuration.
        before_env=dict(os.environ);os.environ.clear();os.environ.update(env)
        try:
            root_check,repo_check,profile_check=f.paths();require((root_check,repo_check,profile_check)==(root,repo,profile),"wrong fixture paths")
            before=f.state(repo);tracked=f.verify_tracked(repo)
        finally:os.environ.clear();os.environ.update(before_env)
        require(before["status"]==before["remote"]=="" and before["branch"]=="main" and before["refs"]=="refs/heads/main "+before["head"],"wrong clean fixture")
        f.write(root/"agent-seed.json",{"git":before,"trackedSha256":tracked,"fixtureSha256":native_sha})
        # Closed fixture qualification only; no signed app/provider is launched.
        preenv={**env,"GE_MAC_AGENT_PREFLIGHT":"1","GE_MAC_AGENT_PREFLIGHT_PARENT":str(os.getpid())}
        pre=subprocess.Popen([str(exe),"--ge-fixture-preflight"],env=preenv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
        try: raw,err=pre.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            pre.kill();pre.communicate();raise ValueError("exact compiled native preflight timed out")
        require(pre.returncode==0 and not err and len(raw)<=2048,"native fixture kernel preflight refused")
        preflight=json.loads(raw)
        verify_native_preflight(preflight,pre.pid,os.getpid(),native_sha)
        require(f.digest(exe)==native_sha,"native fixture changed after preflight")
        b.emit(out,"agent-native-fixture-preflight.json",{**preflight,"sourceSha256":NATIVE_SOURCE_SHA,"headerSha256":NATIVE_HEADER_SHA,"baselineAdmission":False})
        require(not (profile/"sessions").exists() and not (profile/"worktrees").exists(),"preseeded session refused")
        (profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"name":"FixtureRepo","path":str(repo),"lastOpenedAt":"2000-01-01T00:00:00.000Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en","defaultAgent":"codex","agentDefaults":{"codex":{"model":f.MODEL,"effort":"low"}},"agentIsolation":"worktree","hideAi":False}}),encoding="utf8")
        require(common.registration(profile,repo,required=True)==str(repo),"wrong isolated fixture registration")
        mounted=b.attach_mount(asset,mount);b.ensure_owned_directory(mount/"GitEverything.app")
        b.subprocess_run(["ditto",mount/"GitEverything.app",bundle],timeout=90);b.subprocess_run(["hdiutil","detach",mount],timeout=60)
        require(str(mount) not in b.actual_mounts() and binary.resolve(strict=True)==binary and os.access(binary,os.X_OK),"wrong copied signed app")
        info=plistlib.loads((bundle/"Contents/Info.plist").read_bytes())
        require(info["CFBundleShortVersionString"]==b.VERSION and info["CFBundleExecutable"]==binary.name and info["CFBundleIdentifier"]==b.BUNDLE_ID,"wrong signed bundle metadata")
        b.subprocess_run(["codesign","--verify","--deep","--strict","--verbose=2",bundle],timeout=90,output=out/"agent-codesign.log")
        exe_sha=b.digest(binary);b.emit(out,"agent-copied-package.json",{**mounted,"nativeCodeSignVerified":True,"exactExecutableSha256":exe_sha,"version":b.VERSION,"bundle":str(bundle)})
        b.subprocess_run(["swiftc","-D","GE_KERNEL_IDENTITY","-import-objc-header","test/e2e/packaged/signed-macos-diagnostic-identity.h","test/e2e/packaged/signed-macos-normal-quit.swift","-o",helper],timeout=120,output=out/"agent-helper-build.log")
        child_helper=root/"child-observer"
        b.subprocess_run(["/usr/bin/clang","-Wall","-Wextra","-Werror","test/e2e/packaged/signed-macos-agent-kernel.c","-o",child_helper],timeout=60,output=out/"agent-child-helper-build.log")
        env["GE_MAC_DIAGNOSTIC_PARENT_PID"]=str(os.getpid())
        with (out/"agent-app.log").open("xb") as log:
            app=subprocess.Popen([str(binary)],env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
        env["GE_MAC_DELIVERY_PID"]=str(app.pid)
        def k(row):return common.diagnostic.kernel_identity(row,app.pid,os.getpid(),os.getuid(),os.geteuid(),binary)
        def capture():
            require(app.poll() is None,"direct fixture child retired")
            return k(b.observe(helper,env,"restart-process",timeout=5))
        identity=common.wait(capture,"exact native child start missing",timeout=5)
        env["GE_MAC_DIAGNOSTIC_START_SEC"]=identity["startSeconds"];env["GE_MAC_DIAGNOSTIC_START_USEC"]=identity["startMicroseconds"]
        def live():
            require(app is not None and app.poll() is None and capture()==identity,"exact direct fixture child changed");return identity
        def checked(row,window):
            require(app.poll() is None and row["pid"]==app.pid and row["window"]==window["window"] and k(row)==identity,"native exact observation owner changed");return row
        init=b.wait_observe(helper,env,["window"],time.monotonic()+45,app)
        b.validate_window_identity(init,app.pid,bundle,binary);checked(init,init)
        window=common.strict_business_ready(helper,env,init,app,identity,live,checked,out,"agent")
        b.validate_window(window,app.pid,bundle,binary);live()
        control=window["ready"];require(control["domId"]=="work-tab-repositories" and control["group"]=="Work documents","wrong native readiness control")
        b.emit(out,"agent-kernel-readiness.json",{"window":window,"kernelIdentity":identity})
        runtime={"platform":"macos","pid":app.pid,"window":window["window"],"start":identity["startSeconds"]+":"+identity["startMicroseconds"],"kernelIdentity":identity,"exe":str(binary),"exeSha256":exe_sha,"sourceAssetSha256":common.asset_unchanged(source,proof,binary,exe_sha),"version":b.VERSION,"profile":str(profile),"packageUnchanged":True}
        b.emit(out,"agent-runtime.json",runtime)
        def observe(op,ee=env,timeout=12):live();return checked(b.observe(helper,ee,op,str(window["window"]),timeout=timeout),window)
        def locate(op,timeout=30):
            le=dict(env);le["GE_MAC_RESTART_LOCATE_ONLY"]="1"
            return common.wait(lambda:observe(op,le),f"exact native locator unavailable {op}",timeout=timeout)
        def action(op,phase,loc=None):
            require(op in ("restart-repositories","restart-grid","agent-tools","agent-menu","agent-first","agent-next","agent-send"),"wrong exact Agent action")
            loc=loc if loc is not None else locate(op)
            require(loc["locatorOnly"] is True and loc["operation"]==op,"wrong exact locator receipt")
            b.emit(out,"agent-"+phase+"-locator.json",loc)
            if op.startswith("restart-"):
                expected={"role":loc["role"],"bounds":loc["bounds"]}
                if op=="restart-repositories":expected["repositoryNavigation"]=loc["repositoryNavigation"]
                if op=="restart-grid" and loc["role"]=="AXStaticText":
                    expected["staticGrid"]=mac.static_grid_locator(loc,str(repo),window["window"],identity,window["ready"]["axTraversal"]["windowRect"])
            else:expected=loc["control"]
            ae=dict(env);ae["GE_MAC_RESTART_EXPECTED_CONTROL"]=json.dumps(expected,separators=(",",":"))
            # Mutation exactly once; no action retry, focus fallback or global input.
            result=observe(op,ae);b.emit(out,"agent-"+phase+"-action.json",result)
            if op=="restart-grid":mac.grid_action_pair(loc,result,str(repo),window["window"],identity,window["ready"]["axTraversal"]["windowRect"])
            return result
        def selection():
            row=observe("restart-selected");require(row["id"]==common.prooflib.ids(str(repo),"macos")["tab"] and row["selected"] is True,"wrong selected actual checkout");return row
        journal=root/"agent-journal"
        def with_private(fn,*args):
            previous=dict(os.environ);os.environ.clear();os.environ.update(env)
            try:return fn(*args)
            finally:os.environ.clear();os.environ.update(previous)
        def state(path):return with_private(f.state,path)
        def tracked_read(path):return with_private(f.verify_tracked,path)
        def read_transcript():
            files=list((profile/"sessions").glob("*.jsonl"))
            if not files:raise FileNotFoundError("actual transcript not written yet")
            require(len(files)==1 and files[0].is_file() and not files[0].is_symlink(),"exact one app transcript required")
            return files[0],[json.loads(line) for line in files[0].read_text().splitlines()]
        def proc(row,seq):
            live();pid=row["pid"];wt=P(row["cwd"])
            require(wt.resolve(strict=True)==wt and wt.parent.parent==profile/"worktrees" and row["ppid"]==app.pid,"foreign child context")
            require(type(pid) is int and pid>1 and row["pgid"]==pid and f.argv_mode(row["argv"])==seq,"wrong exact native synthetic journal")
            b.emit(out,f"agent-child-{seq}-journal-categorical.json",{"seq":seq,"parentExact":row["ppid"]==app.pid,"groupExact":row["pgid"]==pid,"cwdExactFixture":True,"argvModeExact":True,"baselineAdmission":False})
            def once(attempt):
                proc=b.subprocess_run([child_helper,pid,app.pid,exe,binary,wt,seq],env=env,timeout=5,check=False)
                if proc.returncode!=0:
                    report={"seq":seq,"attempt":attempt,"exitCode":proc.returncode,"stderrEmpty":not proc.stderr,"diagnostic":None,"baselineAdmission":False}
                    if proc.returncode==3 and proc.stdout:
                        try:report["diagnostic"]=kernel_child_diagnostic(proc.stdout)
                        except (ValueError,TypeError,KeyError,UnicodeError):report["diagnosticParseFailed"]=True
                    b.emit(out,f"agent-child-{seq}-kernel-failure-{attempt}.json",report)
                    raise ValueError("exact child kernel observer rejected identity or proof")
                require(not proc.stderr and len(proc.stdout)<=2048,"wrong native child kernel receipt")
                return json.loads(proc.stdout)
            actual=once(0);f.verify_child(row,actual,seq,app.pid);require(once(1)==actual and live()==identity,"exact child kernel identity changed")
            require(f.digest(exe)==f.read(root/"agent-seed.json")["fixtureSha256"] and row["trackedSha256"]==tracked==tracked_read(wt)==tracked_read(repo),"fixture data changed")
            return actual
        def retired(pid):
            try:os.kill(pid,0)
            except ProcessLookupError:return True
            return False
        def assert_git(wt,sid):
            f.verify_git(before,state(repo),state(wt),repo,wt,sid)
            require(tracked_read(repo)==tracked_read(wt)==tracked,"tracked bytes changed")
        def result(seq,wt,sid,prior_rows):
            name=f"{seq}.done.json"
            f.wait(lambda:f.read(journal/name),"actual synthetic result")
            def readback():
                path,rows=read_transcript()
                if not any(x.get("t")=="result" and x.get("seq")==seq for x in rows):return None
                require(path.stem==sid and f.transcript(rows,repo,wt,before,seq+1,[f.FIRST,f.NEXT])==sid and rows[:len(prior_rows)]==prior_rows,"wrong exact session transcript")
                return rows
            rows=f.wait(readback,"actual app terminal transcript")
            return rows
        action("restart-repositories","repositories")
        require(state(repo)==before and common.registration(profile,repo,required=True)==str(repo),"pre-grid Git or registration changed")
        action("restart-grid","grid")
        expected_id=common.prooflib.ids(str(repo),"macos")["tab"]
        selected=wait_selected_agent(lambda:observe("agent-selected-census"),selection,
            lambda i,row:b.emit(out,f"agent-selected-census-{i:02d}.json",row),expected_id)
        b.emit(out,"agent-selected-checkout.json",selected)
        action("agent-tools","tools");action("agent-menu","menu")
        b.emit(out,"agent-delegate-selected.json",locate("agent-delegate"))
        one=action("agent-first","first-draft");require(one["nativeValue"]==f.FIRST,"wrong first composer value")
        require(state(repo)==before and not list(journal.iterdir()),"unexpected process/Git before explicit Send")
        action("agent-send","first-send")
        first=f.wait(lambda:f.read(journal/"0.start.json"),"actual first CLI")
        wt=P(first["cwd"]);sid=wt.name;pr0=proc(first,0);assert_git(wt,sid)
        require(not (journal/"1.start.json").exists(),"duplicate while original busy")
        b.emit(out,"agent-first-stop.json",locate("agent-stop"))
        with (journal/"0.release").open("x") as handle:handle.write("release\n")
        rows0=result(0,wt,sid,[]);f.wait(lambda:retired(first["pid"]),"exact first CLI PID absent")
        b.emit(out,"agent-first-visible.json",locate("agent-first-result"));locate("agent-next")
        assert_git(wt,sid)
        two=action("agent-next","next-draft");require(two["nativeValue"]==f.NEXT and not (journal/"1.start.json").exists(),"wrong next composer/early spawn")
        action("agent-send","next-send")
        second=f.wait(lambda:f.read(journal/"1.start.json"),"actual resumed CLI")
        require(second["cwd"]==first["cwd"] and second["pid"]!=first["pid"],"wrong resumed process/checkout")
        pr1=proc(second,1);assert_git(wt,sid)
        b.emit(out,"agent-next-stop.json",locate("agent-stop"))
        with (journal/"1.release").open("x") as handle:handle.write("release\n")
        rows=result(1,wt,sid,rows0);f.wait(lambda:retired(second["pid"]),"exact second CLI PID absent")
        b.emit(out,"agent-next-visible.json",locate("agent-next-result"));locate("agent-next")
        assert_git(wt,sid);require({p.name for p in journal.iterdir()}=={f"{i}.{x}" for i in (0,1) for x in ("start.json","release","done.json")},"extra process journal")
        live();b.emit(out,"agent-session-transcript.json",rows)
        b.emit(out,"agent-session-native.json",{"first":first,"second":second,"actualProcesses":[pr0,pr1],"appProcess":identity,"seed":f.read(root/"agent-seed.json"),"primary":state(repo),"linked":state(wt),"session":sid,"thread":f.THREAD,"noRealProvider":True,"networkIsolationClaim":False,"caseAdmitted":False})
        request=b.observe(helper,env,"quit",str(window["window"]))
        require(k(request)==identity and request["pid"]==app.pid and request["window"]==window["window"],"exact Quit identity changed")
        status=app.wait(timeout=30)
        closed=b.wait_observe(helper,env,["retired",str(window["window"])],time.monotonic()+10)
        b.validate_exit(window,request,closed,status,cleanup_signal_used=False)
        assert_git(wt,sid);require(retired(first["pid"]) and retired(second["pid"]) and common.registration(profile,repo,required=True)==str(repo),"Agent process/registration after Quit")
        b.emit(out,"agent-exit.json",{"kernelIdentity":identity,"request":request,"retired":closed,"exitCode":status})
        app=None;common.profile_guard(root,home,env,prepared=True);common.asset_unchanged(source,proof,binary,exe_sha)
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile);shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected);b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(real_profile),"owned fixture not removed or real profile touched")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"agent-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False})
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"subchecks-passed","checks":[{"caseId":"GE-AG-001","check":"actual signed Mac app creates one isolated agent Worktree and binds native synthetic thread","result":"observed-passed-subcheck","caseAdmitted":False},{"caseId":"GE-AI-006","check":"actual same session resumes exact synthetic native thread and two terminal turns","result":"observed-passed-subcheck","caseAdmitted":False}],"baselineAdmission":False})
        success=True
    finally:
        blocked=False
        if app is not None and app.poll() is None:
            try:live()
            except (ValueError,KeyError,OSError,subprocess.SubprocessError,UnboundLocalError):blocked=True
            if not blocked:
                forced=True;app.terminate()
                try:app.wait(timeout=10)
                except subprocess.TimeoutExpired:blocked=True
        # The closed fixture independently exits after 35s even if host action fails.
        # Never signal an unproved child, and never delete a live fixture's directory.
        journal=root/"agent-journal"
        for path in sorted(journal.glob("*.start.json")):
            try:
                child=f.read(path)["pid"];require(type(child) is int and child>1,"wrong child journal PID")
                def child_gone():
                    try:os.kill(child,0)
                    except ProcessLookupError:return True
                    return False
                f.wait(child_gone,"closed fixture PID absent",timeout=45)
            except Exception:blocked=True
        if not success:
            b.emit(out,"agent-failure.json",{"forcedCleanup":forced,"identityBlocked":blocked,"baselineAdmission":False})
            if b.exact_absent(out/"external-ui-report.json"):b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if not blocked and (app is None or app.poll() is not None):
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":run()
