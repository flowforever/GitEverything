"""Signed 0.15.111 external Mac lifecycle test, actual app + private Git only.
Uses the reviewed read-only DMG/codesign/normal Quit helper and fixed native AX
create/reopen controls. Never requests permission, injects WebDriver or builds app.
"""
import hashlib, importlib.util, json, os, pathlib, plistlib, shutil, subprocess, sys, tempfile, time
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
b=load("delivery","e2e-packaged-macos-portable-delivery.py")
prooflib=load("restartproof","e2e-signed-winmac-open-restart-proof.py")
require=b.require
def registration(profile,repo,*,required):
    p=profile/"settings.json"
    require(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p,"private settings absent or aliased")
    s=json.loads(p.read_text(encoding="utf8"))["settings"]
    require(all(s.get(k) is False for k in ("analyticsEnabled","recordReplay","autoCheckUpdates","autoFetch","closeToTray")),"private preference changed")
    rows=s["recentRepos"]
    if required:
        require(isinstance(rows,list) and len(rows)==1 and rows[0]["name"]==repo.name and rows[0]["path"]==str(repo),"exact one durable registration missing")
        return str(repo)
    require(rows==[],"fresh profile pre-registered")
def wait(fn,description,timeout=35):
    end=time.monotonic()+timeout
    last=None
    while time.monotonic()<end:
        try:
            result=fn()
            if result:return result
        except (ValueError,KeyError,OSError,subprocess.SubprocessError) as exc:last=exc
        time.sleep(.25)
    raise ValueError(f"{description}: {last}")
def asset_unchanged(source,proof,binary,exe_sha):
    asset=b.exact_payload(source,proof)
    require(b.digest(binary)==exe_sha,"exact copied signed executable changed")
    return b.digest(asset)
def run():
    temp,source,out=b.environment(os.environ,"core-open-restart")
    b.subprocess_run([sys.executable,"-B","scripts/e2e-packaged-external-native-proof.py","macos"],timeout=90)
    proof=json.loads((out/"native-ui-package-proof.json").read_bytes());asset=b.exact_payload(source,proof)
    home=P.home().resolve(strict=True);protected=b.no_existing_app(home)
    profile=home/"Library/Application Support"/b.BUNDLE_ID
    require(b.exact_absent(profile) and profile.parent.resolve(strict=True)==profile.parent,"existing/aliased profile refused")
    root=P(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.",dir=temp)).resolve(strict=True)
    bundle=root/"install/GitEverything.app";binary=bundle/"Contents/MacOS/gitdesktop-flowforever"
    mount=root/"mount";repo=root/"FixtureRepo";helper=root/"observe";app=None;duplicate=None;profile_owned=False;succeeded=False
    cleanup_signal=False
    try:
        for p in (bundle.parent,mount,root/"gh-config",root/"glab-config",root/"home"):
            p.mkdir()
        profile.mkdir(exist_ok=False);profile_owned=True
        env=b.app_environment(os.environ,root,profile);env["GE_MAC_DELIVERY_ROOT"]=str(root)
        env["GIT_CONFIG_GLOBAL"]=str(root/"gitconfig");env["HOME"]=str(root/"home")
        for key in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_HOME","CLAUDE_CONFIG_DIR"):env.pop(key,None)
        # Same private profile and Git config on both independent launches.
        for key,value in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("init.defaultBranch","main"),("core.autocrlf","false")):
            b.subprocess_run(["git","config","--file",env["GIT_CONFIG_GLOBAL"],key,value],env=env)
        (profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}),encoding="utf8")
        registration(profile,repo,required=False);require(b.exact_absent(repo),"pre-created checkout refused")
        b.emit(out,"restart-initial.json",{"repo":str(repo),"profile":str(profile),"registration":[],"profileAbsentBefore":True,"nativeEntry":"create-repo-dialog","noAccount":True,"repoAbsent":True})
        mounted=b.attach_mount(asset,mount);b.ensure_owned_directory(mount/"GitEverything.app")
        b.subprocess_run(["ditto",mount/"GitEverything.app",bundle],timeout=90);b.subprocess_run(["hdiutil","detach",mount],timeout=60)
        require(str(mount) not in b.actual_mounts() and binary.resolve(strict=True)==binary and os.access(binary,os.X_OK),"exact copied bundle missing/mount retained")
        info=plistlib.loads((bundle/"Contents/Info.plist").read_bytes())
        require(info["CFBundleShortVersionString"]==b.VERSION and info["CFBundleExecutable"]==binary.name and info["CFBundleIdentifier"]==b.BUNDLE_ID,"wrong signed bundle metadata")
        b.subprocess_run(["codesign","--verify","--deep","--strict","--verbose=2",bundle],timeout=90,output=out/"restart-codesign.log")
        exe_sha=b.digest(binary)
        b.emit(out,"restart-copied-package.json",{**mounted,"nativeCodeSignVerified":True,"exactExecutableSha256":exe_sha,"bundle":str(bundle),"version":b.VERSION})
        # Only the external helper is compiled; the exact signed app bytes
        # are never built or adapted. Existing grant unavailable => failure.
        b.subprocess_run(["swiftc","test/e2e/packaged/signed-macos-normal-quit.swift","-o",helper],timeout=120,output=out/"restart-helper-build.log")
        def launch(phase):
            nonlocal app
            require(app is None,"prior fixture child still active")
            b.no_existing_app(home)
            with (out/(phase+"-actual-app.log")).open("xb") as log:
                app=subprocess.Popen([str(binary)],env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
            env["GE_MAC_DELIVERY_PID"]=str(app.pid)
            init=b.wait_observe(helper,env,["window"],time.monotonic()+45,app)
            b.validate_window_identity(init,app.pid,bundle,binary)
            window=b.wait_observe(helper,env,["ready",str(init["window"])],time.monotonic()+35,app)
            b.validate_window(window,app.pid,bundle,binary);require(window["window"]==init["window"],"original actual window replaced")
            identity=b.observe(helper,env,"restart-identity",str(window["window"]))
            require(identity["pid"]==app.pid and identity["window"]==window["window"] and identity["binary"]==str(binary),"native process start identity mismatch")
            return {"platform":"macos","pid":app.pid,"window":window["window"],"start":identity["start"],"exe":str(binary),"exeSha256":exe_sha,"sourceAssetSha256":asset_unchanged(source,proof,binary,exe_sha),"version":b.VERSION,"profile":str(profile),"packageUnchanged":True},window
        def op(window,command,*,once=False):
            args=[command,str(window["window"])]
            # Never automatically repeat an action after a timeout or failure;
            # startup/read-only observations may poll, actions are single-shot.
            row=b.observe(helper,env,*args) if once else b.wait_observe(helper,env,args,time.monotonic()+25,app)
            require(row["pid"]==app.pid and row["window"]==window["window"],"native operation owner changed")
            return row
        def selection(phase,window):
            row=op(window,"restart-selected");require(row["id"]==prooflib.ids(str(repo),"macos")["tab"],"wrong exact selected tab")
            shot=out/(phase+"-selected.png");b.subprocess_run(["screencapture","-x","-l",str(window["window"]),shot]);p=b.png(shot)
            require(op(window,"restart-selected")==row,"exact selected native control changed during screenshot")
            return {**row,"screenshot":shot.name,"screenshotSha256":p["sha256"]}
        def oracle():
            return json.loads(b.subprocess_run([sys.executable,"-B","scripts/e2e-signed-winmac-open-restart-proof.py","snapshot","macos",repo],env=env).stdout)
        first,window=launch("first")
        op(window,"restart-repositories",once=True)
        # Native accessible Create dialog (not the previously blocked picker).
        op(window,"restart-create",once=True);op(window,"restart-field-name",once=True);op(window,"restart-field-path",once=True)
        require(b.exact_absent(repo),"repo appeared before actual explicit confirm")
        op(window,"restart-confirm-create",once=True)
        wait(lambda:registration(profile,repo,required=True),"actual created repo registration missing")
        before=wait(oracle,"actual clean newly created Git repo unavailable")
        selected=selection("first",window)
        with (out/"duplicate-actual-app.log").open("xb") as log:
            duplicate=subprocess.Popen([str(binary)],env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
        env["GE_MAC_RESTART_DUP_PID"]=str(duplicate.pid);observations=0
        deadline=time.monotonic()+25
        while time.monotonic()<deadline:
            r=b.observe(helper,env,"restart-duplicate",str(window["window"]))
            require(r["pid"]==first["pid"] and r["primaryLaunch"]==first["start"] and r["onlyPrimaryWindow"] is True and r["duplicatePid"]==duplicate.pid,"primary/duplicate actual identity changed")
            observations+=1
            if duplicate.poll() is not None:break
            time.sleep(.05)
        require(duplicate.poll()==0 and duplicate.pid!=first["pid"],"duplicate actual app did not retire normally")
        r=wait(lambda:(lambda x:x if x["bundlePids"]==[first["pid"]] and x["primaryLaunch"]==first["start"] else None)(b.observe(helper,env,"restart-duplicate",str(window["window"]))),"duplicate native bundle registration not retired",10)
        duplicate_pid=duplicate.pid
        require(b.subprocess_run(["ps","-p",str(duplicate_pid),"-o","pid="],check=False).returncode==1,"duplicate actual PID retained")
        duplicate=None;env.pop("GE_MAC_RESTART_DUP_PID")
        post_duplicate=op(window,"restart-selected");require(post_duplicate["selected"] is True and post_duplicate["id"]==selected["id"],"selected checkout changed after duplicate")
        b.emit(out,"restart-duplicate.json",{"primaryPid":first["pid"],"duplicatePid":duplicate_pid,"exitCode":0,"observations":observations,"sameProfile":True,"onlyPrimaryWindow":True,"primaryIdentityUnchanged":True,"duplicateAbsent":True,"selectedAfterDuplicate":post_duplicate["id"]})
        require(oracle()==before and registration(profile,repo,required=True),"duplicate changed exact Git/registration")
        def close(window):
            nonlocal app
            request=b.observe(helper,env,"quit",str(window["window"]));status=app.wait(timeout=30)
            retired=b.wait_observe(helper,env,["retired",str(window["window"])],time.monotonic()+10)
            b.validate_exit(window,request,retired,status,cleanup_signal_used=False)
            app=None
            return {"pid":window["pid"],"window":window["window"],"normalRequest":b.QUIT_OPERATION,"exitCode":status,"exactPidAbsent":retired["pidAbsent"],"exactWindowAbsent":retired["windowAbsent"],"ownedInstanceAbsent":retired["exactBundleNotRunning"],"forcedTermination":False}
        ex=close(window)
        require(registration(profile,repo,required=True) and oracle()==before,"first native normal exit changed Git")
        b.emit(out,"restart-first.json",{"phase":"first","repo":str(repo),"registered":str(repo),"runtime":first,"selected":selected,"exit":ex,"git":before,"exactOneRegistration":True})
        restored,window=launch("restored")
        require(first["pid"]!=restored["pid"] and first["start"]!=restored["start"] and first["exeSha256"]==restored["exeSha256"],"fresh same binary launch identity mismatch")
        registration(profile,repo,required=True)
        op(window,"restart-repositories",once=True)
        grid=op(window,"restart-grid",once=True);require(grid["id"]==prooflib.ids(str(repo),"macos")["grid"],"wrong exact persisted repo activation")
        selected=selection("restored",window);ex=close(window)
        after=oracle()
        require(after==before and registration(profile,repo,required=True),"restored exact Git/registration changed")
        b.emit(out,"restart-restored.json",{"phase":"restored","repo":str(repo),"registered":str(repo),"runtime":restored,"selected":selected,"exit":ex,"git":after,"exactOneRegistration":True,"gridId":grid["id"],"reopenedFromPersistedGrid":True,"noArgumentLaunch":True})
        asset_unchanged(source,proof,binary,exe_sha)
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile)
        shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected)
        b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(profile),"owned fixture still present")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"restart-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"signedAssetUnchanged":True,"gitUnchanged":True,"noFixtureAppRunning":True,"forcedCleanup":False})
        prooflib.emit(out/"signed-core-open-restart.json",prooflib.verify(out))
        rows=[{"caseId":"GE-APP-001","check":"actual signed native create and clean restart exact persisted checkout","result":"observed-passed-subcheck"}]
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"subchecks-passed","checks":rows,"baselineAdmission":False})
        succeeded=True
    finally:
        # Failure-only exact direct child cleanup. Never convert signal-based
        # termination or cleanup into successful lifecycle evidence.
        for child in (duplicate,app):
            if child is not None and child.poll() is None:
                cleanup_signal=True;child.terminate()
                try:child.wait(timeout=10)
                except subprocess.TimeoutExpired:pass
        if not succeeded:
            b.emit(out,"restart-failure-cleanup.json",{"cleanupSignalUsed":cleanup_signal,"baselineAdmission":False})
            if b.exact_absent(out/"external-ui-report.json"):
                b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if all(child is None or child.poll() is not None for child in (duplicate,app)):
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":run()
