"""Signed production Mac Agent native subchecks, closed synthetic CLI, no build/provider/admission."""
import hashlib,importlib.util,json,os,pathlib,plistlib,shutil,subprocess,sys,tempfile,time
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
    require(row["childImage"] in ("exact","same-root-framework-layout","other","unavailable","not-checked") and row["parentImage"] in ("exact","other","unavailable","not-checked"),"foreign child diagnostic image category")
    require(not (all(row[k] for k in flags) and row["childImage"]==row["parentImage"]=="exact"),"diagnostic contradicts exact identity failure")
    return row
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
        interpreter=P(sys.executable).resolve(strict=True);require(interpreter.is_file() and not interpreter.is_symlink() and os.access(interpreter,os.X_OK),"exact hosted Python interpreter unavailable")
        exe=root/"bin/codex";source_bytes=P(f.__file__).read_bytes();require(source_bytes.startswith(b"#!/usr/bin/python3 -I\n"),"wrong fixture source header")
        with exe.open("xb") as out_file:out_file.write(("#!"+str(interpreter)+" -I\n").encode()+source_bytes.split(b"\n",1)[1]);exe.chmod(0o700)
        # Use private env for exact Git oracle; no host user Git configuration.
        before_env=dict(os.environ);os.environ.clear();os.environ.update(env)
        try:
            root_check,repo_check,profile_check=f.paths();require((root_check,repo_check,profile_check)==(root,repo,profile),"wrong fixture paths")
            before=f.state(repo);tracked=f.verify_tracked(repo)
        finally:os.environ.clear();os.environ.update(before_env)
        require(before["status"]==before["remote"]=="" and before["branch"]=="main" and before["refs"]=="refs/heads/main "+before["head"],"wrong clean fixture")
        f.write(root/"agent-seed.json",{"git":before,"trackedSha256":tracked,"fixtureSha256":f.digest(exe)})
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
                proc=b.subprocess_run([child_helper,pid,app.pid,interpreter,binary,exe,wt,seq],env=env,timeout=5,check=False)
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
