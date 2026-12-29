"""Single signed Mac shared AX readiness diagnosis; no business action or admission."""
import hashlib,importlib.util,json,os,pathlib,re,plistlib,shutil,subprocess,sys,tempfile,time
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
common=load("common","e2e-packaged-macos-open-restart.py")
b=common.b;mac=common.macproof
verify=load("indexproof","e2e-signed-macos-index-proof.py")
require=b.require
def rejection_categories(raw,expected_pid):
    pattern=(r"Blocked signed DMG delivery: AX_OWNER_REJECT foreignKernel=(stable-same-user|unavailable|changed|not-checked)"
             r"(?: parentClass=(app|launchd|other) pathClass=(system-webcontent|system-webcontent-resolved-alias|other) appleWebContent=(true|false)"
             r" signatureClass=(extensionkit-standard|extensionkit-captive-portal|extensionkit-enhanced-security|legacy-standard|legacy-captive-portal|legacy-enhanced-security|guest-unavailable|not-verified-exact-apple-webcontent)"
             r" startRelation=(same|before|after|unavailable) attachmentProved=false)?"
             r" parentContained=(true|false) status=(-?[0-9]{1,10}) observedPid=([0-9]{1,10}) expectedPid=([0-9]{1,10}) depth=([0-9]{1,3})"
             r" admittedParentRole=(AXWindow|AXGroup|AXScrollArea|AXWebArea|AXTabGroup|AXRadioButton|AXButton|AXDialog|AXStaticText|AXHeading|unavailable|other) visited=([0-9]{1,4}) prunedChrome=([0-9]{1,4})")
    m=re.fullmatch(pattern,raw)
    require(m is not None,"unrelated native readiness failure")
    kernel,parent,path,apple,signature,start,contained,status,observed,expected,depth,role,visited,pruned=m.groups()
    status,observed,expected,depth,visited,pruned=map(int,(status,observed,expected,depth,visited,pruned))
    require(-(2**31)<=status<2**31 and 0<=observed<2**31 and expected==expected_pid and 1<expected<2**31 and 0<=depth<=100 and 0<=visited<=5000 and 0<=pruned<=5000,"foreign diagnostic numeric scope invalid")
    detailed=kernel=="stable-same-user"
    require(detailed==(parent is not None),"foreign diagnostic category disagreement")
    if detailed:
        require(status==0 and observed>1 and observed!=expected and depth==2 and contained=="true" and role=="AXGroup","foreign diagnostic native scope mismatch")
        require((apple=="true")==(signature not in ("guest-unavailable","not-verified-exact-apple-webcontent")),"foreign diagnostic signature category mismatch")
    return {"foreignKernel":kernel,"parentClass":parent,"pathClass":path,"appleWebContent":None if apple is None else apple=="true","signatureClass":signature,"startRelation":start,"attachmentProved":False,"parentContained":contained=="true","status":status,"observedPid":observed,"expectedPid":expected,"depth":depth,"admittedParentRole":role,"visited":visited,"prunedChrome":pruned}
STAGES={"app-identity","kernel-parent","kernel-start","kernel-executable","window-server","window-unique",
        "ax-window-unique","ax-root-owner","ax-root-geometry","owner-window-before","owner-window-after",
        "owner-parent-after","ax-traversal-limit","ax-children","ax-traversal-incomplete","repositories-control",
        "repositories-geometry","existing-grants","original-window","activation","kernel-before-activation",
        "foreground-before-readiness","window-after-readiness","kernel-after-readiness","other-helper-check"}
def typed_failure(stdout,stderr,code,pid):
    # Swift emits the fixed category at the exact failing source check.
    # OS framework stderr may have unrelated lines; never interpret or retain
    # those bytes, and no owner/admission authority follows this diagnostic.
    require(code==1 and len(stdout)<=2048 and len(stderr)<=64*1024,"unrelated native readiness failure")
    def unique(pairs):
        result={}
        for k,v in pairs:
            require(k not in result,"duplicate typed diagnostic field");result[k]=v
        return result
    try: row=json.loads(stdout,object_pairs_hook=unique)
    except (ValueError,UnicodeError) as e: raise ValueError("missing typed native readiness failure") from e
    require(type(row) is dict and type(row.get("schemaVersion")) is int and row["schemaVersion"]==1 and row.get("attachmentProved") is False and row.get("readOnly") is True,"wrong typed diagnostic")
    category=row.get("category")
    base={"schemaVersion","category","attachmentProved","readOnly"}
    if category=="owner-rejection":
        require(set(row)==base|{"ownerDetail"} and isinstance(row["ownerDetail"],str),"wrong typed owner tuple")
        return {"failureCategory":category,"rejection":rejection_categories(row["ownerDetail"],pid)}
    require(type(category) is str and category in STAGES and set(row)==base,"unknown typed native failure category")
    return {"failureCategory":category}
def run():
    require(sys.argv[1:]==[] and os.environ.get("GE_MAC_OWNER_DIAGNOSTIC")=="1" and os.environ.get("GE_MAC_INDEX_ONLY")=="1" and os.environ.get("GE_MAC_INDEX_ACTION_ONLY") is None and os.environ.get("GITHUB_REF")=="refs/heads/test/e2e-signed-macos-owner-diagnostic","exact single signed Mac owner diagnosis only")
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
        env.update(GE_MAC_DELIVERY_ROOT=str(root),GE_MAC_INDEX_ONLY="1",GE_MAC_OWNER_DIAGNOSTIC="1",GIT_CONFIG_GLOBAL=str(root/"gitconfig"),HOME=str(synthetic_home),GIT_NO_REPLACE_OBJECTS="1")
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
        def git_read(*args):return verify.read_git(repo,args,gitexe,env)
        initial_head=git_read("rev-parse","HEAD").decode().strip()
        require(git_read("status","--porcelain=v1","--untracked-files=all")==b"" and git_read("show","HEAD:"+verify.FILE)==verify.BASE,"synthetic initial clean state missing")
        (profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"name":"FixtureRepo","path":str(repo),"lastOpenedAt":"2000-01-01T00:00:00.000Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}),encoding="utf8")
        require(common.registration(profile,repo,required=True)==str(repo),"wrong isolated fixture registration")
        mounted=b.attach_mount(asset,mount);b.ensure_owned_directory(mount/"GitEverything.app")
        b.subprocess_run(["ditto",mount/"GitEverything.app",bundle],timeout=90);b.subprocess_run(["hdiutil","detach",mount],timeout=60)
        require(str(mount) not in b.actual_mounts() and binary.resolve(strict=True)==binary and os.access(binary,os.X_OK),"wrong copied signed app")
        info=plistlib.loads((bundle/"Contents/Info.plist").read_bytes())
        require(info["CFBundleShortVersionString"]==b.VERSION and info["CFBundleExecutable"]==binary.name and info["CFBundleIdentifier"]==b.BUNDLE_ID,"wrong signed bundle metadata")
        b.subprocess_run(["codesign","--verify","--deep","--strict","--verbose=2",bundle],timeout=90,output=out/"owner-diagnostic-codesign.log")
        exe_sha=b.digest(binary);b.emit(out,"owner-diagnostic-copied-package.json",{**mounted,"nativeCodeSignVerified":True,"exactExecutableSha256":exe_sha,"version":b.VERSION,"bundle":str(bundle)})
        b.subprocess_run(["swiftc","-D","GE_KERNEL_IDENTITY","-import-objc-header","test/e2e/packaged/signed-macos-diagnostic-identity.h","test/e2e/packaged/signed-macos-normal-quit.swift","-o",helper],timeout=120,output=out/"owner-diagnostic-helper-build.log")
        env["GE_MAC_DIAGNOSTIC_PARENT_PID"]=str(os.getpid())
        with (out/"owner-diagnostic-app.log").open("xb") as log:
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
        b.emit(out,"owner-diagnostic-window.json",init)
        samples=[]
        started=time.monotonic()
        for i,delay in enumerate((0,10),1):
            time.sleep(max(0,started+delay-time.monotonic()));live()
            probe=b.subprocess_run([helper,"ready",str(init["window"])],env=env,timeout=12,check=False)
            live();after=checked(b.observe(helper,env,"window"),init)
            require(after==init,"exact original window changed during diagnostic")
            if probe.returncode==0:
                row=checked(json.loads(probe.stdout),init);b.validate_window(row,app.pid,bundle,binary)
                status={"readyObserved":True,"foreignAttachmentProved":False,"readOnlyObservation":True}
            else:
                status={"readyObserved":False,"foreignAttachmentProved":False,"readOnlyObservation":True,
                        **typed_failure(probe.stdout,probe.stderr,probe.returncode,app.pid)}
            shot=out/f"owner-diagnostic-sample-{i}.png"
            b.subprocess_run(["screencapture","-x","-l",str(init["window"]),shot],timeout=10)
            live();require(checked(b.observe(helper,env,"window"),init)==init,"original window changed during screenshot")
            rec={"sample":i,"delay":delay,"window":init["window"],"pid":app.pid,"kernelIdentity":identity,"screenshot":b.png(shot),**status,"baselineAdmission":False}
            b.emit(out,f"owner-diagnostic-sample-{i}.json",rec);samples.append(rec)
        require(git_read("rev-parse","HEAD").decode().strip()==initial_head and git_read("status","--porcelain=v1","--untracked-files=all")==b"" and fixture.read_bytes()==verify.BASE and common.registration(profile,repo,required=True)==str(repo),"read-only diagnostic changed synthetic Git or registration")
        live();request=b.observe(helper,env,"quit",str(init["window"]));status=app.wait(timeout=30)
        retired=b.wait_observe(helper,env,["retired",str(init["window"])],time.monotonic()+10)
        b.validate_exit(init,request,retired,status,cleanup_signal_used=False);app=None
        common.profile_guard(root,home,env,prepared=True);common.asset_unchanged(source,proof,binary,exe_sha)
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile);shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected);b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(real_profile),"owned diagnostic fixture retained")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"owner-diagnostic-only.json",{"scope":"read-only shared native AX readiness; no business test","samples":samples,"normalQuit":True,"gitUnchanged":True,"foreignAttachmentProved":False,"productBuild":False,"baselineAdmission":False,"caseAdmitted":False})
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"diagnostic-only","checks":[],"baselineAdmission":False})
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
            b.emit(out,"owner-diagnostic-failure.json",{"forcedCleanup":forced,"identityBlocked":blocked,"baselineAdmission":False})
            if b.exact_absent(out/"external-ui-report.json"):b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if app is None or app.poll() is not None:
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":run()
