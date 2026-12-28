"""Read-only signed startup diagnostics; no Case admission, asserts no product behavior."""
import importlib.util, json, os, pathlib, plistlib, shutil, subprocess, sys, tempfile, time
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
b=load("delivery","e2e-packaged-macos-portable-delivery.py")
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
def asset_unchanged(source,proof,binary,exe_sha):
    asset=b.exact_payload(source,proof)
    require(b.digest(binary)==exe_sha,"exact copied signed executable changed")
    return b.digest(asset)
def kernel_identity(row,pid,parent,uid,euid,binary):
    k=row["kernelIdentity"]
    require(set(k)=={"pid","parentPid","uid","euid","startSeconds","startMicroseconds","binary"} and
            k["pid"]==str(pid) and k["parentPid"]==str(parent) and
            k["uid"]==str(uid) and k["euid"]==str(euid) and
            k["binary"]==str(binary) and all(isinstance(k[f],str) and 1<=len(k[f])<=20 and k[f].isascii() and k[f].isdecimal() and str(int(k[f]))==k[f] for f in ("startSeconds","startMicroseconds")) and
            0<int(k["startSeconds"])<2**64 and 0<=int(k["startMicroseconds"])<1000000,"wrong owned kernel identity")
    return k
def run():
    temp,source,out=b.environment(os.environ,"core-open-restart-diagnostic")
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
        b.emit(out,"restart-initial.json",{"repo":str(repo),"profile":str(profile),"registration":[],"profileAbsentBefore":True,"nativeEntry":"startup-observation-only","noAccount":True,"repoAbsent":True})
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
        with (out/"first-actual-app.log").open("xb") as log:
            app=subprocess.Popen([str(binary)],env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
        env["GE_MAC_DELIVERY_PID"]=str(app.pid)
        env["GE_MAC_DIAGNOSTIC_PARENT_PID"]=str(os.getpid())
        init=b.wait_observe(helper,env,["window"],time.monotonic()+45,app)
        b.validate_window_identity(init,app.pid,bundle,binary)
        initial_kernel=kernel_identity(init,app.pid,os.getpid(),os.getuid(),os.geteuid(),binary)
        env["GE_MAC_DIAGNOSTIC_START_SEC"]=initial_kernel["startSeconds"]
        env["GE_MAC_DIAGNOSTIC_START_USEC"]=initial_kernel["startMicroseconds"]
        require(app.poll() is None,"exact diagnostic child retired")
        b.emit(out,"startup-window.json",init)
        def owned(command,timeout=20):
            require(app.poll() is None,"exact diagnostic child retired")
            row=b.observe(helper,env,command,str(init["window"]),timeout=timeout)
            b.validate_window_identity(row,app.pid,bundle,binary)
            require(row["window"]==init["window"] and row["foregroundVerified"] is True and
                    row["diagnosticOnly"] is True and row["permissionsChanged"] is False,"diagnostic owner mismatch")
            require(app.poll() is None and kernel_identity(row,app.pid,os.getpid(),os.getuid(),os.geteuid(),binary)==initial_kernel,"native process identity changed during observation")
            return row
        identity=owned("startup-activate")
        b.emit(out,"startup-activation.json",identity)
        start=time.monotonic();samples=[]
        # Bounded observations including the previous 35s readiness deadline.
        for i,delay in enumerate((0,10,35),1):
            time.sleep(max(0,start+delay-time.monotonic()))
            before=owned("startup-activate")
            require(before["kernelIdentity"]==identity["kernelIdentity"] and before["rect"]==identity["rect"],"original startup window geometry or launch changed")
            shot=out/f"startup-sample-{i}.png"
            b.subprocess_run(["screencapture","-x","-l",str(init["window"]),shot])
            p=b.png(shot)
            # Persist screenshot before attempting AX, even if the native call
            # times out or the existing accessibility grant is unavailable.
            b.emit(out,f"startup-sample-{i}-screenshot.json",{"window":init["window"],"pid":app.pid,"kernelIdentity":identity["kernelIdentity"],"rect":before["rect"],"screenshot":p})
            try:
                row=owned("startup-ax",timeout=25)
            except subprocess.TimeoutExpired:
                # Preserve raw screenshot and timing, never infer AX absence
                # from a timeout. Additional bounded samples are read-only.
                row={"scanPerformed":False,"scanComplete":False,"reason":"native AX timeout"}
                after=owned("startup-activate")
                require(after["kernelIdentity"]==identity["kernelIdentity"] and after["rect"]==before["rect"],"window changed after AX timeout")
            else:
                require(row["kernelIdentity"]==identity["kernelIdentity"] and row["rect"]==before["rect"],"window identity changed around screenshot")
            b.emit(out,f"startup-sample-{i}-ax.json",row);samples.append({"index":i,"delay":delay,"elapsed":time.monotonic()-start,"screenshot":p,"scanPerformed":row["scanPerformed"],"scanComplete":row.get("scanComplete",False)})
        require(b.exact_absent(repo),"diagnostic unexpectedly created a repo");registration(profile,repo,required=False)
        asset_unchanged(source,proof,binary,exe_sha)
        # Diagnostic completion is not E2E success; normal Quit is cleanup only.
        owned("startup-activate")
        request=b.observe(helper,env,"quit",str(init["window"]));status=app.wait(timeout=30)
        retired=b.wait_observe(helper,env,["retired",str(init["window"])],time.monotonic()+10)
        b.validate_exit(init,request,retired,status,cleanup_signal_used=False);app=None
        b.emit(out,"startup-normal-cleanup.json",{"quit":request,"retired":retired,"exitCode":status,"baselineAdmission":False})
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile)
        shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected)
        b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(profile),"owned diagnostic fixture retained")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"startup-diagnostic.json",{"samples":samples,"signedAssetUnchanged":True,"repoNeverCreated":True,
            "registration":[],"scope":"read-only startup diagnosis","productBuild":False,"baselineAdmission":False})
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"diagnostic-only","checks":[],"baselineAdmission":False})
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
                b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"diagnostic-failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if all(child is None or child.poll() is not None for child in (duplicate,app)):
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":run()
