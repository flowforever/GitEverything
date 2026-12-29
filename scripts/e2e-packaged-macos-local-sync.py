"""Actual released 0.15.111 Mac file-remote Fetch/Pull/Push/dirty Cancel, isolated synthetic Git.
No app build, injection, external repo/provider, real profile, or formal admission.
"""
import hashlib,importlib.util,json,os,pathlib,plistlib,shutil,subprocess,sys,tempfile,time
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
common=load("common","e2e-packaged-macos-open-restart.py")
b=common.b;mac=common.macproof
verify=load("syncfixture","e2e-signed-macos-git-sync-fixture.py")
require=b.require
qualification=load("qualification","e2e-signed-macos-locator-qualification-scope.py")
def run():
    require(sys.argv[1:]==[] and os.environ.get("GE_MAC_SYNC_ONLY")=="1" and os.environ.get("GITHUB_REF")=="refs/heads/test/e2e-signed-macos-beta-cancel-recovery" and os.environ.get("GE_MAC_LOCATOR_CONTINUATION")=="1" and os.environ.get("GE_MAC_INDEX_ONLY") is None and os.environ.get("GE_MAC_INDEX_ACTION_ONLY") is None,"dedicated signed Mac sync only")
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
        env=b.app_environment(os.environ,root,profile)
        env.update(GE_MAC_DELIVERY_ROOT=str(root),GE_MAC_SYNC_ONLY="1",GIT_CONFIG_GLOBAL=str(root/"gitconfig"),HOME=str(synthetic_home),GIT_NO_REPLACE_OBJECTS="1")
        for key in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_HOME","CLAUDE_CONFIG_DIR","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_AUTHOR_NAME","GIT_AUTHOR_EMAIL","GIT_AUTHOR_DATE","GIT_COMMITTER_NAME","GIT_COMMITTER_EMAIL","GIT_COMMITTER_DATE","EMAIL"):env.pop(key,None)
        for key in list(env):
            if key.startswith(("GIT_CONFIG_KEY_","GIT_CONFIG_VALUE_","GE_MAC_DIAGNOSTIC_","GE_MAC_RESTART_")):env.pop(key)
        common.profile_guard(root,home,env,prepared=False);profile.mkdir(parents=True,exist_ok=False);profile_owned=True
        common.profile_guard(root,home,env,prepared=True)
        gitexe=shutil.which("git");require(gitexe and P(gitexe).is_absolute(),"exact Git executable unavailable")
        def setup_git(*args):return b.subprocess_run([gitexe,*args],env=env)
        for k,v in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("init.defaultBranch","main"),("core.autocrlf","false"),("core.hooksPath",str(root/"empty-hooks"))):
            setup_git("config","--file",env["GIT_CONFIG_GLOBAL"],k,v)
        (root/"empty-hooks").mkdir();repo.mkdir()
        setup_git("-C",repo,"init","--initial-branch=main")
        fixture=repo/verify.FILE;fixture.write_bytes(verify.BASE)
        setup_git("-C",repo,"add","--",verify.FILE);setup_git("-C",repo,"commit","-m","Synthetic base fixture")
        def git_read(*args):return verify.git(repo,*args)
        initial_head=git_read("rev-parse","HEAD").decode().strip()
        require(git_read("status","--porcelain=v1","--untracked-files=all")==b"" and git_read("show","HEAD:"+verify.FILE)==verify.BASE,"synthetic initial clean state missing")
        baseline=verify.setup(root)
        b.emit(out,"sync-baseline.json",baseline)
        incoming=verify.seed(root,"incoming",baseline)
        verify.git(repo,"fetch","origin")
        fetched=verify.snapshot(root);verify.phase_verify("fetched",incoming,fetched)
        verify.git(repo,"merge","--ff-only","origin/main")
        pulled=verify.snapshot(root);verify.phase_verify("pulled",fetched,pulled)
        outgoing=verify.seed(root,"outgoing",pulled)
        verify.git(repo,"push","origin","main")
        pushed=verify.snapshot(root);verify.phase_verify("pushed",outgoing,pushed)
        conflict=verify.seed(root,"conflict",pushed)
        verify.git(repo,"fetch","origin")
        protected_state=verify.snapshot(root);verify.phase_verify("conflict-fetched",conflict,protected_state)
        b.emit(out,"sync-recovery-intent.json",{"priorPushActualRetained":True,"nativeFetchPullPushRepeated":False,"freshDirtyPullRequiredForCancel":True,"priorPushCreditRepeated":False,"priorRun":52573329035,"priorArtifact":18166632914,"baselineAdmission":False})
        for phase,state_row in (("incoming",incoming),("fetched",fetched),("pulled",pulled),("outgoing",outgoing),("pushed",pushed),("conflict",conflict),("conflict-fetched",protected_state)):
            b.emit(out,"sync-"+phase+".json",state_row)
        (profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"name":"FixtureRepo","path":str(repo),"lastOpenedAt":"2000-01-01T00:00:00.000Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}),encoding="utf8")
        require(common.registration(profile,repo,required=True)==str(repo),"wrong isolated fixture registration")
        mounted=b.attach_mount(asset,mount);b.ensure_owned_directory(mount/"GitEverything.app")
        b.subprocess_run(["ditto",mount/"GitEverything.app",bundle],timeout=90);b.subprocess_run(["hdiutil","detach",mount],timeout=60)
        require(str(mount) not in b.actual_mounts() and binary.resolve(strict=True)==binary and os.access(binary,os.X_OK),"wrong copied signed app")
        info=plistlib.loads((bundle/"Contents/Info.plist").read_bytes())
        require(info["CFBundleShortVersionString"]==b.VERSION and info["CFBundleExecutable"]==binary.name and info["CFBundleIdentifier"]==b.BUNDLE_ID,"wrong signed bundle metadata")
        b.subprocess_run(["codesign","--verify","--deep","--strict","--verbose=2",bundle],timeout=90,output=out/"sync-codesign.log")
        exe_sha=b.digest(binary);b.emit(out,"sync-copied-package.json",{**mounted,"nativeCodeSignVerified":True,"exactExecutableSha256":exe_sha,"version":b.VERSION,"bundle":str(bundle)})
        compiler=shutil.which("swiftc");require(compiler and P(compiler).is_absolute(),"exact hosted compiler unavailable")
        compiler_path=P(compiler);compiler_image=compiler_path.resolve(strict=True)
        require(compiler_image.is_file() and os.access(compiler_path,os.X_OK),"exact hosted compiler unavailable")
        compiler_sha=b.digest(compiler_image)
        header=P("test/e2e/packaged/signed-macos-diagnostic-identity.h");swift=P("test/e2e/packaged/signed-macos-normal-quit.swift")
        inputs={str(p):b.digest(p) for p in (header,swift)}
        version=b.subprocess_run([compiler_path,"--version"],timeout=20).stdout
        require(0<len(version)<=2048 and b"Apple Swift version" in version,"unexpected hosted Swift compiler")
        b.subprocess_run([compiler_path,"-D","GE_KERNEL_IDENTITY","-import-objc-header",header,swift,"-o",helper],timeout=120,output=out/"sync-helper-build.log")
        require(compiler_path.resolve(strict=True)==compiler_image and b.digest(compiler_image)==compiler_sha and inputs=={str(p):b.digest(p) for p in (header,swift)},"observer compile inputs changed")
        b.emit(out,"sync-observer-compile.json",{"compilerVersionSha256":hashlib.sha256(version).hexdigest(),"compilerImageSha256":compiler_sha,"inputs":inputs,"observerSha256":b.digest(helper),"appBuild":False,"baselineAdmission":False})
        env["GE_MAC_DIAGNOSTIC_PARENT_PID"]=str(os.getpid())
        with (out/"sync-app.log").open("xb") as log:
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
        window=common.strict_business_ready(helper,env,init,app,identity,live,checked,out,"sync")
        b.validate_window(window,app.pid,bundle,binary);live()
        control=window["ready"];require(control["domId"]=="work-tab-repositories" and control["group"]=="Work documents","wrong native readiness control")
        b.emit(out,"sync-kernel-readiness.json",{"window":window,"kernelIdentity":identity})
        runtime={"platform":"macos","pid":app.pid,"window":window["window"],"start":identity["startSeconds"]+":"+identity["startMicroseconds"],"kernelIdentity":identity,"exe":str(binary),"exeSha256":exe_sha,"sourceAssetSha256":common.asset_unchanged(source,proof,binary,exe_sha),"version":b.VERSION,"profile":str(profile),"packageUnchanged":True}
        def observe(op,ee=env,timeout=12):live();return checked(b.observe(helper,ee,op,str(window["window"]),timeout=timeout),window)
        def locate(op,timeout=30):
            le=dict(env);le["GE_MAC_RESTART_LOCATE_ONLY"]="1"
            return common.wait(lambda:observe(op,le),f"exact native locator unavailable {op}",timeout=timeout)
        def action(op,phase,loc=None):
            require(op in ("restart-repositories","restart-grid","sync-pull","sync-cancel"),"exact sync action only")
            loc=loc if loc is not None else locate(op)
            time.sleep(0.3);require(locate(op)==loc,"native locator not twice stable before one-shot action")
            require(loc["locatorOnly"] is True and loc["operation"]==op,"wrong exact locator receipt")
            if op=="sync-cancel":qualification.match_popup(dialog_census,loc["control"],"qual-sync-dialog",identity)
            b.emit(out,"sync-"+phase+"-locator.json",loc)
            if op.startswith("restart-"):
                expected={"role":loc["role"],"bounds":loc["bounds"]}
                if op=="restart-repositories":expected["repositoryNavigation"]=loc["repositoryNavigation"]
                if op=="restart-grid" and loc["role"]=="AXStaticText":
                    expected["staticGrid"]=mac.static_grid_locator(loc,str(repo),window["window"],identity,window["ready"]["axTraversal"]["windowRect"])
            else:expected=loc["control"]
            ae=dict(env);ae["GE_MAC_RESTART_EXPECTED_CONTROL"]=json.dumps(expected,separators=(",",":"))
            # Mutation exactly once; no action retry, focus fallback or global input.
            result=observe(op,ae);b.emit(out,"sync-"+phase+"-action.json",result)
            if op=="restart-grid":mac.grid_action_pair(loc,result,str(repo),window["window"],identity,window["ready"]["axTraversal"]["windowRect"])
            return result
        def selection():
            row=observe("restart-selected");require(row["id"]==common.prooflib.ids(str(repo),"macos")["tab"] and row["selected"] is True,"wrong selected actual checkout");return row
        def screenshot(phase):
            before=selection();path=out/("sync-"+phase+".png")
            b.subprocess_run(["screencapture","-x","-l",str(window["window"]),path]);shot=b.png(path)
            require(selection()==before,"selected actual checkout changed during screenshot")
            return {**shot,"pid":app.pid,"window":window["window"],"kernelIdentity":identity}
        action("restart-repositories","repositories")
        require(verify.snapshot(root)==protected_state and common.registration(profile,repo,required=True)==str(repo),"clean exact registered fixture changed")
        action("restart-grid","grid")
        selected=common.wait(selection,"exact selected native fixture checkout unavailable")
        b.emit(out,"sync-ingress.json",{"runtime":runtime,"registered":str(repo),"selected":selected,"screenshot":screenshot("selected"),"baselineAdmission":False})
        def state():return verify.snapshot(root)
        require(state()==protected_state,"protected setup changed during native navigation")
        diagnostic=dict(env);diagnostic["GE_MAC_RESTART_LOCATE_ONLY"]="1"
        def transition(phase,before):
            def check():
                row=state();verify.phase_verify(phase,before,row);return row
            row=common.wait(check,"exact sync Git transition "+phase,timeout=35);b.emit(out,"sync-"+phase+".json",row);return row
        selected_history={}
        def user(op,phase,before,prior=None):
            require(state()==before and common.registration(profile,repo,required=True)==str(repo),"fixture changed before one-shot native action")
            if prior is None:
                selected_history[phase]=selection()
            else:
                require(prior in selected_history,"missing exact previous selected popup owner")
                selected_history[phase]=selected_history[prior]
            b.emit(out,"sync-"+phase+"-selection.json",{"selected":selected_history[phase],"registered":str(repo),"previousPhase":prior})
            loc=locate(op);require(state()==before,"Git changed before native control")
            action(op,phase,loc)
        user("sync-pull","dirty-pull",protected_state)
        # Observe exact titled dialog passively; previous first frame was
        # underlying repo, then exact modal. No repeated native input.
        deadline=time.monotonic()+15;previous=None;attempts=0
        while True:
            require(time.monotonic()<deadline and attempts<24,"exact dirty dialog did not stabilize")
            attempts+=1
            row=observe("qual-sync-dialog",diagnostic)
            b.emit(out,"sync-dialog-readonly-%02d.json"%attempts,row)
            current=state();b.emit(out,"sync-dialog-git-%02d.json"%attempts,current)
            require(current==protected_state and common.registration(profile,repo,required=True)==str(repo),"dirty Pull changed protected Git/registration")
            require(time.monotonic()<deadline,"bounded passive dirty dialog timeout")
            if qualification.protected_dialog_ready(row,identity,window):
                if previous==row:
                    dialog_census=row;break
                previous=row
            else:previous=None
            time.sleep(0.35)
        b.emit(out,"sync-dialog-census-first.json",previous)
        b.emit(out,"sync-dialog-census-second.json",dialog_census)
        offer=locate("sync-offer");qualification.match_popup(dialog_census,offer["control"],"qual-sync-dialog",identity);b.emit(out,"sync-dirty-offer.json",offer)
        require(state()==protected_state,"dirty Pull changed protected Git before consent")
        user("sync-cancel","cancelled",protected_state,"dirty-pull")
        after=transition("cancelled",protected_state)
        deadline=time.monotonic()+12;previous=None;attempts=0
        while True:
            require(time.monotonic()<deadline and attempts<20,"exact dirty dialog did not retire after Cancel")
            attempts+=1
            row=observe("qual-sync-dialog",diagnostic)
            require(state()==after and common.registration(profile,repo,required=True)==str(repo),"Cancel changed the exact protected Git/registration")
            require(time.monotonic()<deadline,"bounded passive dialog retirement timeout")
            if qualification.protected_dialog_absent(row,identity,window):
                if previous==row:
                    b.emit(out,"sync-post-cancel-census-first.json",previous);b.emit(out,"sync-post-cancel-census-second.json",row);break
                previous=row
            else:previous=None
            time.sleep(0.3)
        common.wait(selection,"exact checkout after Cancel unavailable")
        b.emit(out,"sync-final-screenshot.json",screenshot("cancelled"))
        require(state()==after,"post-Cancel screenshot changed Git")
        live();request=b.observe(helper,env,"quit",str(window["window"]))
        require(k(request)==identity and request["pid"]==app.pid and request["window"]==window["window"],"exact Quit identity changed")
        status=app.wait(timeout=30)
        retired=b.wait_observe(helper,env,["retired",str(window["window"])],time.monotonic()+10)
        b.validate_exit(window,request,retired,status,cleanup_signal_used=False)
        require(state()==after and common.registration(profile,repo,required=True)==str(repo),"normal Quit changed committed Git/registration")
        b.emit(out,"sync-exit.json",{"kernelIdentity":identity,"request":request,"retired":retired,"exitCode":status,"postExitGit":after})
        app=None;common.profile_guard(root,home,env,prepared=True);common.asset_unchanged(source,proof,binary,exe_sha)
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile);shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected);b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(real_profile),"owned fixture not removed or real profile touched")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"sync-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False})
        b.emit(out,"signed-macos-local-sync-continuation.json",verify.verify_receipts(out))
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"missing-subchecks-passed","checks":[{"caseId":"GE-GIT-002","check":"actual isolated signed Mac dirty Pull Cancel only; previous Push retained","result":"observed-passed-subcheck","caseAdmitted":False}],"baselineAdmission":False})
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
        if not success:
            b.emit(out,"sync-failure.json",{"forcedCleanup":forced,"identityBlocked":blocked,"baselineAdmission":False})
            if verify.last_config_diagnostic is not None:b.emit(out,"sync-config-diagnostic.json",verify.last_config_diagnostic)
            if b.exact_absent(out/"external-ui-report.json"):b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if app is None or app.poll() is not None:
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":run()
