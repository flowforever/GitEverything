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
diagnostic=load("startupdiagnostic","e2e-packaged-macos-startup-diagnostic.py")
macproof=load("macproof","e2e-signed-macos-core-kernel-proof.py")
require=b.require
def strict_business_ready(helper,env,init,app,identity,live,checked,out,phase,*,clock=time.monotonic,sleep=time.sleep,observe=b.observe,run=b.subprocess_run):
    """Two consecutive exact native observations; never poll foreign/ambiguous owners."""
    require(phase in ("index","sync","worktree","mr","agent"),"wrong exact business readiness scope")
    start=clock();deadline=start+45
    expected={"schemaVersion":1,"category":"owned-repositories-not-ready","foreignContentTraversed":False,"readOnly":True}
    def window():
        require(live()==identity,"exact primary kernel identity changed")
        row=checked(observe(helper,env,"window",timeout=5),init)
        require(row==init and live()==identity,"exact primary window changed before action")
    def control(row):
        checked(row,init);b.validate_window(row,app.pid,P(init["bundle"]),P(init["binary"]))
        c=row["ready"];scan=macproof.traversal(c["axTraversal"])
        require(row["kernelIdentity"]==identity and c["domId"]=="work-tab-repositories" and c["group"]=="Work documents" and c["enabled"] is True,"wrong native readiness")
        box=c["bounds"];rect=scan["windowRect"]
        require(macproof.geometry(box) and rect[0]<=box[0]<box[2]<=rect[2] and rect[1]<=box[1]<box[3]<=rect[3],"native readiness control outside owned window")
        return (row["pid"],row["window"],row["kernelIdentity"],c["domId"],c["group"],c["role"],box,rect)
    # Actual V3 diagnostic observed absent control at 0s and strict ready at
    # 10s. Avoid repeatedly perturbing the startup AX handshake.
    window();sleep(10);window()
    prior=None;attempt=0
    path=out/(phase+"-stable-readiness-attempts.jsonl")
    with path.open("x",encoding="utf8") as log:
        def emit(record):
            log.write(json.dumps(record,sort_keys=True)+"\n");log.flush()
        while clock()<deadline:
            attempt+=1;require(attempt<=16,"bounded readiness attempts exceeded")
            window()
            probe=run([helper,"ready",str(init["window"])],env=env,timeout=min(10,max(1,deadline-clock())),check=False)
            window()
            require(clock()<=deadline,"exact read-only readiness deadline exceeded")
            require(len(probe.stdout)<=65536 and len(probe.stderr)<=65536,"unbounded native readiness output")
            def unique(items):
                d={}
                for k,v in items:require(k not in d,"duplicate native readiness field");d[k]=v
                return d
            try:row=json.loads(probe.stdout,object_pairs_hook=unique)
            except (ValueError,UnicodeError):row=None
            if probe.returncode!=0:
                # No foreign owner, timeout, unknown stderr or ambiguous
                # control may pass this exact source-bound retry predicate.
                require(probe.returncode==1 and type(row) is dict and type(row.get("schemaVersion")) is int and row==expected,"native readiness failed outside exact owned-not-yet state")
                prior=None;emit({"attempt":attempt,"kind":"owned-not-yet","kernelIdentity":identity,"window":init["window"],"foreignContentTraversed":False})
                sleep(2);continue
            witness=control(row);emit({"attempt":attempt,"kind":"strict-ready","kernelIdentity":identity,"window":init["window"],"ready":row["ready"],"foreignContentTraversed":False})
            if prior is not None:
                require(witness==prior,"native readiness changed between strict samples")
                window();verify_stable_readiness(path,row,identity);return row
            prior=witness;sleep(1)
    raise ValueError("exact native readiness did not stabilize")
def verify_stable_readiness(path,window,identity):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=1024*1024,"wrong stable readiness receipt")
    records=[json.loads(x) for x in path.read_text().splitlines()]
    require(2<=len(records)<=16 and all(r["attempt"]==i and r["window"]==window["window"] and r["kernelIdentity"]==identity and r["foreignContentTraversed"] is False and r["kind"] in ("owned-not-yet","strict-ready") for i,r in enumerate(records,1)),"wrong exact stable readiness trail")
    def witness(r):
        c=r["ready"];t=macproof.traversal(c["axTraversal"])
        require(c["label"]=="Repositories" and c["role"]=="AXRadioButton" and c["domId"]=="work-tab-repositories" and c["group"]=="Work documents" and c["enabled"] is c["existingGrant"] is True and macproof.geometry(c["bounds"]),"wrong stable native control")
        rect=t["windowRect"];box=c["bounds"]
        require(rect[0]<=box[0]<box[2]<=rect[2] and rect[1]<=box[1]<box[3]<=rect[3],"stable native control outside owned window")
        return (c["domId"],c["group"],c["role"],box,rect)
    for r in records:
        if r["kind"]=="strict-ready":witness(r)
        else:require(set(r)=={"attempt","kind","kernelIdentity","window","foreignContentTraversed"},"unexpected not-ready evidence")
    require(records[-2]["kind"]==records[-1]["kind"]=="strict-ready" and witness(records[-2])==witness(records[-1]) and records[-1]["ready"]==window["ready"],"two exact stable native observations missing")
    return True
def profile_paths(root,real_home):
    """Frozen plugin-store AppData uses HOME/Library/Application Support.
    GD_SETTINGS_DIR only directs the app's headless/native store readers.
    Keep the same HOME for both launches and require the real profile absent.
    """
    synthetic_home=root/"home"
    profile=synthetic_home/"Library/Application Support"/b.BUNDLE_ID
    real_profile=real_home/"Library/Application Support"/b.BUNDLE_ID
    require(root.is_absolute() and real_home.is_absolute() and root!=real_home and
            root not in real_home.parents and real_profile!=profile,"wrong private HOME")
    return synthetic_home,profile,real_profile
def profile_guard(root,real_home,env,*,prepared):
    synthetic_home,profile,real_profile=profile_paths(root,real_home)
    require(env.get("HOME")==str(synthetic_home) and env.get("GD_SETTINGS_DIR")==str(profile),
            "split launcher HOME and settings profile")
    require(b.exact_absent(real_profile) and real_profile.parent.resolve(strict=True)==real_profile.parent,
            "existing or touched real app profile; refuse")
    if prepared:
        for path in (synthetic_home,synthetic_home/"Library",profile.parent,profile):
            require(path.is_dir() and not path.is_symlink() and path.resolve(strict=True)==path,
                    "private app data absent or aliased")
    return profile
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
def run(*,grid_only=False):
    temp,source,out=b.environment(os.environ,"core-open-restart")
    b.subprocess_run([sys.executable,"-B","scripts/e2e-packaged-external-native-proof.py","macos"],timeout=90)
    proof=json.loads((out/"native-ui-package-proof.json").read_bytes());asset=b.exact_payload(source,proof)
    home=P.home().resolve(strict=True);protected=b.no_existing_app(home)
    real_profile=home/"Library/Application Support"/b.BUNDLE_ID
    require(b.exact_absent(real_profile) and real_profile.parent.resolve(strict=True)==real_profile.parent,"existing/aliased real profile refused")
    root=P(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.",dir=temp)).resolve(strict=True)
    synthetic_home,profile,real_profile=profile_paths(root,home)
    protected=[*protected,real_profile]
    bundle=root/"install/GitEverything.app";binary=bundle/"Contents/MacOS/gitdesktop-flowforever"
    mount=root/"mount";repo=root/"FixtureRepo";helper=root/"observe";app=None;duplicate=None;profile_owned=False;succeeded=False
    cleanup_signal=False; identities={}
    try:
        for p in (bundle.parent,mount,root/"gh-config",root/"glab-config",root/"home"):
            p.mkdir()
        env=b.app_environment(os.environ,root,profile);env["GE_MAC_DELIVERY_ROOT"]=str(root)
        env["GIT_CONFIG_GLOBAL"]=str(root/"gitconfig");env["HOME"]=str(synthetic_home)
        profile_guard(root,home,env,prepared=False)
        profile.mkdir(parents=True,exist_ok=False);profile_owned=True
        profile_guard(root,home,env,prepared=True)
        for key in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_HOME","CLAUDE_CONFIG_DIR"):env.pop(key,None)
        # Same private profile and Git config on both independent launches.
        for key,value in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("init.defaultBranch","main"),("core.autocrlf","false")):
            b.subprocess_run(["git","config","--file",env["GIT_CONFIG_GLOBAL"],key,value],env=env)
        (profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}),encoding="utf8")
        registration(profile,repo,required=False);require(b.exact_absent(repo),"pre-created checkout refused")
        b.emit(out,"restart-initial.json",{"repo":str(repo),"profile":str(profile),"registration":[],"profileAbsentBefore":True,"nativeEntry":"create-repo-dialog","noAccount":True,"repoAbsent":True,"syntheticHome":str(synthetic_home),"protectedRealProfile":str(real_profile),"profileResolver":"locked-tauri-AppData-HOME","realProfileAbsent":True})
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
        b.subprocess_run(["swiftc","-D","GE_KERNEL_IDENTITY","-import-objc-header","test/e2e/packaged/signed-macos-diagnostic-identity.h","test/e2e/packaged/signed-macos-normal-quit.swift","-o",helper],timeout=120,output=out/"restart-helper-build.log")
        env["GE_MAC_DIAGNOSTIC_PARENT_PID"]=str(os.getpid())
        def kernel(row,child):
            return diagnostic.kernel_identity(row,child.pid,os.getpid(),os.getuid(),os.geteuid(),binary)
        def process_env(child):
            e=dict(env);e["GE_MAC_DELIVERY_PID"]=str(child.pid)
            for field in ("GE_MAC_DIAGNOSTIC_START_SEC","GE_MAC_DIAGNOSTIC_START_USEC","GE_MAC_RESTART_LOCATE_ONLY"):
                e.pop(field,None)
            return e
        def capture(child):
            require(child.poll() is None,"direct fixture child retired before identity capture")
            row=b.observe(helper,process_env(child),"restart-process",timeout=5)
            require(child.poll() is None,"direct fixture child retired during identity capture")
            k=kernel(row,child);identities[child.pid]=k;return k
        def live(child):
            require(child is not None and child.poll() is None and child.pid in identities,"exact direct fixture child unavailable")
            k=kernel(b.observe(helper,process_env(child),"restart-process",timeout=5),child)
            require(child.poll() is None and k==identities[child.pid],"exact kernel process identity changed")
            return k
        def checked(row,window):
            require(app.poll() is None and row["pid"]==app.pid and row["window"]==window["window"] and kernel(row,app)==identities[app.pid],"native operation owner or kernel identity changed")
            return row
        def wait_ready(window,phase,timeout=45):
            # Preserve every read-only startup attempt in raw artifact even
            # when the exact AX walk rejects an unknown/foreign owner. No
            # content action or permission request in this loop; only existing
            # exact app foreground activation is permitted.
            deadline=time.monotonic()+timeout;attempt=0
            path=out/(phase+"-readiness-attempts.jsonl")
            with path.open("x",encoding="utf8") as log:
                while time.monotonic()<deadline:
                    attempt+=1
                    live(app)
                    try:
                        row=b.observe(helper,env,"ready",str(window["window"]),timeout=min(8,max(1,deadline-time.monotonic())))
                    except (ValueError,subprocess.TimeoutExpired) as exc:
                        entry={"attempt":attempt,"pid":app.pid,"window":window["window"],"kind":"read-only-rejected","detail":str(exc)[:1500]}
                        log.write(json.dumps(entry,sort_keys=True)+"\n");log.flush()
                        time.sleep(.25);continue
                    checked(row,window);live(app)
                    entry={"attempt":attempt,"pid":app.pid,"window":window["window"],"kind":"read-only-ready","traversal":row["ready"].get("axTraversal")}
                    log.write(json.dumps(entry,sort_keys=True)+"\n");log.flush()
                    return row
            raise ValueError("exact read-only readiness unavailable; see "+path.name)
        def launch(phase):
            nonlocal app
            require(app is None,"prior fixture child still active")
            b.no_existing_app(home)
            profile_guard(root,home,env,prepared=True)
            with (out/(phase+"-actual-app.log")).open("xb") as log:
                app=subprocess.Popen([str(binary)],env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
            env["GE_MAC_DELIVERY_PID"]=str(app.pid)
            exact=wait(lambda:capture(app),"exact direct child start missing",timeout=5)
            env["GE_MAC_DIAGNOSTIC_START_SEC"]=exact["startSeconds"]
            env["GE_MAC_DIAGNOSTIC_START_USEC"]=exact["startMicroseconds"]
            init=b.wait_observe(helper,env,["window"],time.monotonic()+45,app)
            b.validate_window_identity(init,app.pid,bundle,binary);checked(init,init)
            window=wait_ready(init,phase,timeout=45)
            b.validate_window(window,app.pid,bundle,binary);checked(window,init)
            require(window["window"]==init["window"] and window["ready"]["domId"]=="work-tab-repositories" and
                    window["ready"]["group"]=="Work documents" and window["ready"]["enabled"] is True,"original window or exact ready control changed")
            identity=checked(b.observe(helper,env,"restart-identity",str(window["window"])),window)
            require(identity["binary"]==str(binary) and identity["start"]==exact["startSeconds"]+":"+exact["startMicroseconds"],"native process start identity mismatch")
            b.emit(out,phase+"-kernel-readiness.json",{"window":window,"kernelIdentity":exact,"identity":identity})
            return {"platform":"macos","pid":app.pid,"window":window["window"],"start":identity["start"],"kernelIdentity":exact,"exe":str(binary),"exeSha256":exe_sha,"sourceAssetSha256":asset_unchanged(source,proof,binary,exe_sha),"version":b.VERSION,"profile":str(profile),"packageUnchanged":True},window
        def op(window,command,*,once=False):
            args=[command,str(window["window"])]
            live(app)
            if once:
                # Read-only, exact native locator may wait for the actual
                # control. The only mutation is the subsequent single call.
                locator_env=dict(env);locator_env["GE_MAC_RESTART_LOCATE_ONLY"]="1"
                ready=checked(b.wait_observe(helper,locator_env,args,time.monotonic()+35,app),window)
                require(ready["locatorOnly"] is True and ready["operation"]==command,"missing exact pre-action locator")
                live(app)
                # Retain exact read-only locator even if the one-shot action
                # or subsequent business oracle rejects. No replays.
                action_id=str(app.pid)+"-"+command
                b.emit(out,action_id+"-locator.json",ready)
                control={"role":ready["role"],"bounds":ready["bounds"]}
                if command=="restart-grid" and ready["role"]=="AXStaticText":
                    control["staticGrid"]=macproof.static_grid_locator(ready,str(repo),window["window"],identities[app.pid],window["ready"]["axTraversal"]["windowRect"])
                action_env=dict(env);action_env["GE_MAC_RESTART_EXPECTED_CONTROL"]=json.dumps(control,separators=(",",":"))
                row=checked(b.observe(helper,action_env,*args),window)
                b.emit(out,action_id+"-action.json",row)
                if command=="restart-grid":
                    macproof.grid_action_pair(ready,row,str(repo),window["window"],identities[app.pid],window["ready"]["axTraversal"]["windowRect"])
            else:
                row=checked(b.wait_observe(helper,env,args,time.monotonic()+25,app),window)
            live(app);return row
        def grid_diagnostic(window,phase,*,screenshot=False):
            # Observational only. Never select another row, change layout, or
            # retry a mutation when the production-native exact locator fails.
            require(phase in ("before-repositories","after-repositories","grid-locator-failure"),"unexpected grid census stage")
            locator_env=dict(env);locator_env["GE_MAC_RESTART_LOCATE_ONLY"]="1"
            try:
                live(app)
                row=checked(b.observe(helper,locator_env,"restart-grid-diagnostic",str(window["window"]),timeout=12),window)
                macproof.grid_diagnostic(row,str(repo),window["window"],identities[app.pid],require_assessment=True)
                live(app)
                b.emit(out,"restored-"+phase+"-grid-census.json",row)
                if screenshot:
                    shot=root/("restored-"+phase+"-owned.png")
                    try:
                        b.subprocess_run(["screencapture","-x","-l",str(window["window"]),shot])
                        after=checked(b.observe(helper,locator_env,"restart-grid-diagnostic",str(window["window"]),timeout=12),window)
                        macproof.grid_diagnostic(after,str(repo),window["window"],identities[app.pid],require_assessment=True)
                        live(app)
                        require(after["windowRect"]==row["windowRect"],"owned diagnostic window geometry changed")
                        screenshot_receipt=b.png(shot)
                        require(b.exact_absent(out/shot.name),"unexpected diagnostic screenshot path")
                        shutil.move(shot,out/shot.name)
                        b.emit(out,"restored-"+phase+"-screenshot.json",screenshot_receipt)
                    finally:
                        if not b.exact_absent(shot):shot.unlink()
            except (ValueError,KeyError,OSError,subprocess.SubprocessError) as exc:
                # Even a rejected census remains a real observation, not a
                # substitute for the exact selector or an admission.
                b.emit(out,"restored-"+phase+"-grid-census-rejected.json",{"phase":phase,"detail":str(exc)[:1500],"baselineAdmission":False})
        def selection(phase,window):
            row=op(window,"restart-selected");require(row["id"]==prooflib.ids(str(repo),"macos")["tab"],"wrong exact selected tab")
            shot=out/(phase+"-selected.png");b.subprocess_run(["screencapture","-x","-l",str(window["window"]),shot]);p=b.png(shot)
            require(op(window,"restart-selected")==row,"exact selected native control changed during screenshot")
            return {**row,"screenshot":shot.name,"screenshotSha256":p["sha256"]}
        def oracle():
            return json.loads(b.subprocess_run([sys.executable,"-B","scripts/e2e-signed-winmac-open-restart-proof.py","snapshot","macos",repo],env=env).stdout)
        first,window=launch("first")
        profile_guard(root,home,env,prepared=True)
        registration(profile,repo,required=False)
        op(window,"restart-repositories",once=True)
        # Native accessible Create dialog (not the previously blocked picker).
        op(window,"restart-create",once=True);op(window,"restart-field-name",once=True);op(window,"restart-field-path",once=True)
        require(b.exact_absent(repo),"repo appeared before actual explicit confirm")
        op(window,"restart-confirm-create",once=True)
        wait(lambda:registration(profile,repo,required=True),"actual created repo registration missing")
        profile_guard(root,home,env,prepared=True)
        b.emit(out,"first-registration-observed.json",{"profile":str(profile),"repo":str(repo),"settingsSha256":b.digest(profile/"settings.json"),"exactOneRegistration":True,"realProfileAbsent":True})
        before=wait(oracle,"actual clean newly created Git repo unavailable")
        selected=selection("first",window)
        if not grid_only:
            with (out/"duplicate-actual-app.log").open("xb") as log:
                duplicate=subprocess.Popen([str(binary)],env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
            env["GE_MAC_RESTART_DUP_PID"]=str(duplicate.pid)
            initial_duplicate=checked(b.observe(helper,env,"restart-duplicate-initial",str(window["window"])),window)
            require(initial_duplicate["primaryLaunch"]==first["start"] and initial_duplicate["onlyPrimaryWindow"] is True and initial_duplicate["duplicatePid"]==duplicate.pid and initial_duplicate["duplicateRetired"] is False,"initial duplicate live roster missing")
            duplicate_identity=diagnostic.kernel_identity({"kernelIdentity":initial_duplicate["duplicateKernelIdentity"]},duplicate.pid,os.getpid(),os.getuid(),os.geteuid(),binary)
            identities[duplicate.pid]=duplicate_identity
            require(duplicate_identity["pid"]!=first["kernelIdentity"]["pid"] and duplicate_identity["binary"]==first["kernelIdentity"]["binary"],"exact duplicate kernel identity mismatch")
            env["GE_MAC_RESTART_DUP_START_SEC"]=duplicate_identity["startSeconds"]
            env["GE_MAC_RESTART_DUP_START_USEC"]=duplicate_identity["startMicroseconds"]
            observations=1;deadline=time.monotonic()+25
            b.emit(out,"duplicate-first-kernel-roster.json",initial_duplicate)
            # Additional live samples are bounded and read-only. If the exact
            # child exited during a sample, fail rather than hide native errors.
            while duplicate.poll() is None and time.monotonic()<deadline:
                time.sleep(.05)
                if duplicate.poll() is not None:break
                r=checked(b.observe(helper,env,"restart-duplicate",str(window["window"])),window)
                require(r["primaryLaunch"]==first["start"] and r["onlyPrimaryWindow"] is True and r["duplicatePid"]==duplicate.pid and r["duplicateRetired"] is False and r["duplicateKernelIdentity"]==duplicate_identity,"primary/duplicate actual identity changed")
                observations+=1
            require(duplicate.poll()==0 and duplicate.pid!=first["pid"] and observations>0,"duplicate actual app did not retire normally with live roster")
            env["GE_MAC_RESTART_DUP_RETIRED"]="1"
            r=wait(lambda:(lambda x:x if x["bundlePids"]==[first["pid"]] and x["primaryLaunch"]==first["start"] and x["duplicateRetired"] is True else None)(checked(b.observe(helper,env,"restart-duplicate",str(window["window"])),window)),"duplicate native bundle registration not retired",10)
            duplicate_pid=duplicate.pid
            absent=b.subprocess_run(["ps","-p",str(duplicate_pid),"-o","pid="],check=False)
            require(absent.returncode==1 and not absent.stdout.strip(),"duplicate actual PID retained")
            b.emit(out,"duplicate-final-kernel-roster.json",r)
            b.emit(out,"duplicate-final-pid-absence.json",{"pid":duplicate_pid,"returnCode":absent.returncode,"stdoutEmpty":not absent.stdout.strip(),"stderrEmpty":not absent.stderr.strip()})
            duplicate=None
            for key in ("GE_MAC_RESTART_DUP_PID","GE_MAC_RESTART_DUP_START_SEC","GE_MAC_RESTART_DUP_START_USEC","GE_MAC_RESTART_DUP_RETIRED"):env.pop(key,None)
            post_duplicate=op(window,"restart-selected");require(post_duplicate["selected"] is True and post_duplicate["id"]==selected["id"],"selected checkout changed after duplicate")
            b.emit(out,"restart-duplicate.json",{"primaryPid":first["pid"],"duplicatePid":duplicate_pid,"exitCode":0,"observations":observations,"sameProfile":True,"onlyPrimaryWindow":True,"primaryIdentityUnchanged":True,"duplicateAbsent":True,"selectedAfterDuplicate":post_duplicate["id"],"primaryKernelIdentity":first["kernelIdentity"],"duplicateKernelIdentity":duplicate_identity})
            require(oracle()==before and registration(profile,repo,required=True),"duplicate changed exact Git/registration")
        else:
            # Dedicated failed-subcheck retest: no second-instance operation,
            # no reused child receipt, no integrated core restart claim.
            b.emit(out,"grid-only-scope.json",{"mode":"macos-persisted-grid-only","duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False})
        def close(window):
            nonlocal app
            exact=live(app)
            request=b.observe(helper,env,"quit",str(window["window"]));require(kernel(request,app)==exact,"normal Quit kernel identity changed");status=app.wait(timeout=30)
            retired=b.wait_observe(helper,env,["retired",str(window["window"])],time.monotonic()+10)
            b.validate_exit(window,request,retired,status,cleanup_signal_used=False)
            b.emit(out,("first" if window["pid"]==first["pid"] else "restored")+"-kernel-exit.json",{"kernelIdentity":exact,"request":request,"retired":retired,"exitCode":status})
            app=None
            return {"pid":window["pid"],"window":window["window"],"normalRequest":b.QUIT_OPERATION,"exitCode":status,"exactPidAbsent":retired["pidAbsent"],"exactWindowAbsent":retired["windowAbsent"],"ownedInstanceAbsent":retired["exactBundleNotRunning"],"forcedTermination":False}
        ex=close(window)
        require(registration(profile,repo,required=True) and oracle()==before,"first native normal exit changed Git")
        b.emit(out,"restart-first.json",{"phase":"first","repo":str(repo),"registered":str(repo),"runtime":first,"selected":selected,"exit":ex,"git":before,"exactOneRegistration":True})
        restored,window=launch("restored")
        profile_guard(root,home,env,prepared=True)
        require(first["pid"]!=restored["pid"] and first["start"]!=restored["start"] and first["exeSha256"]==restored["exeSha256"],"fresh same binary launch identity mismatch")
        registration(profile,repo,required=True)
        grid_diagnostic(window,"before-repositories")
        op(window,"restart-repositories",once=True)
        grid_diagnostic(window,"after-repositories")
        # Exact active synthetic branch and private registration before the
        # one-shot AXPress. The known visible-main label is not an authority
        # for a different repository or branch.
        pre_grid=oracle()
        require(pre_grid==before and pre_grid["branch"]=="main" and registration(profile,repo,required=True)==str(repo),"restored exact private Git/registration changed before grid")
        b.emit(out,"restored-grid-precondition.json",{"schema":"macos-grid-synthetic-precondition-v1","repo":str(repo),"registered":str(repo),"git":pre_grid,"pid":restored["pid"],"window":window["window"],"kernelIdentity":identities[app.pid],"baselineAdmission":False})
        try:
            grid=op(window,"restart-grid",once=True)
        except (ValueError,KeyError,OSError,subprocess.SubprocessError):
            grid_diagnostic(window,"grid-locator-failure",screenshot=True)
            raise
        require(grid["id"]==prooflib.ids(str(repo),"macos")["grid"],"wrong exact persisted repo activation")
        selected=selection("restored",window);ex=close(window)
        after=oracle()
        require(after==before and registration(profile,repo,required=True),"restored exact Git/registration changed")
        profile_guard(root,home,env,prepared=True)
        b.emit(out,"restart-restored.json",{"phase":"restored","repo":str(repo),"registered":str(repo),"runtime":restored,"selected":selected,"exit":ex,"git":after,"exactOneRegistration":True,"gridId":grid["id"],"reopenedFromPersistedGrid":True,"noArgumentLaunch":True})
        asset_unchanged(source,proof,binary,exe_sha)
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile)
        shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected)
        b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(profile),"owned fixture still present")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"restart-cleanup.json",{"realProfileAbsent":True,"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"signedAssetUnchanged":True,"gitUnchanged":True,"noFixtureAppRunning":True,"forcedCleanup":False})
        if grid_only:
            b.emit(out,"macos-grid-kernel-subcheck.json",macproof.verify_grid_only(out))
            prooflib.emit(out/"signed-macos-persisted-grid-subcheck.json",prooflib.verify_grid_only(out))
            rows=[{"check":"actual signed Mac create, normal quit, no-argument restart, exact persisted grid and selected checkout only","result":"observed-passed-subcheck","duplicateAttempted":False,"caseAdmitted":False}]
        else:
            b.emit(out,"macos-kernel-proof.json",macproof.verify(out))
            prooflib.emit(out/"signed-core-open-restart.json",prooflib.verify(out))
            rows=[{"caseId":"GE-APP-001","check":"actual signed native create and clean restart exact persisted checkout","result":"observed-passed-subcheck"}]
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"subchecks-passed","checks":rows,"baselineAdmission":False})
        succeeded=True
    finally:
        # Failure-only exact direct child cleanup. Never convert signal-based
        # termination or cleanup into successful lifecycle evidence.
        cleanup_blocked=[]
        for child in (duplicate,app):
            if child is not None and child.poll() is None:
                try:live(child)
                except (ValueError,KeyError,OSError,subprocess.SubprocessError,UnboundLocalError):
                    cleanup_blocked.append(child.pid);continue
                cleanup_signal=True;child.terminate()
                try:child.wait(timeout=10)
                except subprocess.TimeoutExpired:cleanup_blocked.append(child.pid)
        if not succeeded:
            # Safe narrow post-failure observation of only owned synthetic
            # fixture. Does not read or modify any real-profile contents.
            observation={"profile":str(profile),"repo":str(repo),"realProfileAbsent":b.exact_absent(real_profile),
                         "repoExists":repo.is_dir() and not repo.is_symlink(),"gitDirExists":(repo/".git").is_dir() and not (repo/".git").is_symlink(),
                         "exactRegistration":False,"settingsPresent":False}
            settings=profile/"settings.json"
            if settings.is_file() and not settings.is_symlink() and settings.resolve(strict=True)==settings:
                observation["settingsPresent"]=True
                observation["settingsSha256"]=b.digest(settings)
                try:observation["exactRegistration"]=registration(profile,repo,required=True)==str(repo)
                except (ValueError,KeyError,OSError,TypeError):pass
            b.emit(out,"restart-registration-failure-observation.json",observation)
            b.emit(out,"restart-failure-cleanup.json",{"cleanupSignalUsed":cleanup_signal,"cleanupIdentityBlocked":cleanup_blocked,"baselineAdmission":False})
            if b.exact_absent(out/"external-ui-report.json"):
                b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if all(child is None or child.poll() is not None for child in (duplicate,app)):
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":
    require(sys.argv[1:] in ([],["--grid-only"]),"unknown signed Mac restart mode")
    run(grid_only=sys.argv[1:]==["--grid-only"])
