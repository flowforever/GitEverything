"""Actual native ARM coexistence consumer of sealed existing packages only.

Requires disposable hosted account, preauthorized actual Accessibility, normal
LaunchServices launch. Fail closed on Gatekeeper/TCC/AX limitations. No build,
no user account/repo, no quarantine or OS-security policy changes, no IPC.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import struct
import hashlib
import subprocess
import sys
import time

SPEC=importlib.util.spec_from_file_location("inputs",Path(__file__).with_name("refactor-preview-v4-arm-inputs.py"))
I=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(I)
require=I.require
KEYS=("theme","analyticsEnabled","autoFetch","autoCheckUpdates","closeToTray","recentRepos","uiLanguage")

def run(*args,timeout=120):
    return subprocess.check_output(args,timeout=timeout,text=True)

def wait(predicate,label,seconds=40):
    deadline=time.monotonic()+seconds
    error=None
    while time.monotonic()<deadline:
        try:
            v=predicate()
            if v:return v
        except (ValueError,subprocess.CalledProcessError,FileNotFoundError) as e:error=type(e).__name__
        time.sleep(.25)
    raise ValueError("actual native observation unavailable: "+label+(" ("+error+")" if error else ""))

def private_file(path):
    m=path.lstat();require(stat.S_ISREG(m.st_mode) and not path.is_symlink() and path.resolve()==path and m.st_uid==os.getuid() and m.st_nlink==1 and m.st_size<8*1024*1024,"unsafe private fixture record")
    return path.read_bytes()

def profile_settings(p):
    data=json.loads(private_file(p/"settings.json"))
    return {k:data["settings"].get(k) for k in KEYS}

def exact_sample_digest(expected):
    # Exact product package.rs length-framed SHA-256: manifest first, then
    # BTreeMap-sorted docs, UTF-8 byte lengths as u64 big endian.
    manifest=private_file(expected/"manifest.json")
    docs={"README.md":private_file(expected/"README.md")}
    d=hashlib.sha256()
    for name,content in [("manifest.json",manifest),*sorted(docs.items())]:
        n=name.encode("utf8");d.update(struct.pack(">Q",len(n)));d.update(n);d.update(struct.pack(">Q",len(content)));d.update(content)
    return d.hexdigest()

def owned_parent(path,home,required=True):
    # Check each existing component under canonical owned HOME before any
    # profile mkdir. Never traverse a symlink or an out-of-home ancestor.
    require(home.resolve(strict=True)==home and not home.is_symlink() and home.stat().st_uid==os.getuid(),"unsafe home")
    require(home in path.parents,"profile parent outside home")
    current=home
    for part in path.relative_to(home).parts:
        current=current/part
        if not current.exists():
            require(not current.is_symlink() and not required,"missing required owned profile parent")
            return False
        st=current.lstat()
        require(stat.S_ISDIR(st.st_mode) and not current.is_symlink() and current.resolve()==current and st.st_uid==os.getuid(),"unowned or linked profile parent")
    return True

def registry_snapshot(profile,expected):
    raw=private_file(profile/"extensions-v1"/"registry.json");r=json.loads(raw)
    require(r["schemaVersion"]==1 and r["developerMode"] is True,"wrong extension registry authority")
    require(len(r["packages"])==1,"unexpected installed package roster")
    installed=r["packages"][0];s=installed["snapshot"];m=json.loads(s["manifestJson"])
    require(m["id"]=="example.structured-dashboard" and m["version"]=="1.0.0" and m["permissions"]==[] and m["activationEvents"]==[] and m["runtime"]=={"kind":"declarative"},"unexpected sample identity")
    require(s["manifestJson"]==(expected/"manifest.json").read_text() and s["docs"]=={"README.md":(expected/"README.md").read_text()},"sample snapshot bytes differ")
    require(s["digest"]==exact_sample_digest(expected) and "remoteOrigin" not in installed,"unexpected exact package digest/provenance")
    return {"digest":s["digest"],"enabledForAppVersion":installed["enabledForAppVersion"],"registrySha256":I.sha(raw)}

def registrations(home):
    """Observe known shared host registration locations without reading user
    account tokens or private unrelated home files. This is scoped evidence,
    not all operating system registry state."""
    paths=[home/".zshrc",home/".zprofile",home/".bashrc",home/".bash_profile",home/".profile",
           home/".codex"/"config.toml",home/".claude"/"settings.json",home/".claude.json",
           home/"Library/Application Support/Google/Chrome/NativeMessagingHosts",home/"Library/Application Support/Microsoft Edge/NativeMessagingHosts",
           home/"Library/LaunchAgents",home/"Library/Services",
           home/"Library/Application Support/io.github.flowforever.gitdesktop/bin"]
    result={}
    for path in paths:
        key=str(path.relative_to(home))
        if not path.exists():result[key]=None;continue
        require(not path.is_symlink() and path.resolve()==path,"unexpected registration symlink")
        if path.is_file():result[key]=I.sha(private_file(path))
        else:
            entries={}
            for p in sorted(path.rglob("*")):
                require(not p.is_symlink() and p.resolve()==p,"unexpected shared registration link")
                if p.is_file():entries[str(p.relative_to(path))]=I.sha(private_file(p))
                require(len(entries)<1024,"unexpected shared registration volume")
            result[key]=entries
    return result

def verify_inputs(root):
    I.guard(root)
    require(root.is_dir() and root.stat().st_uid==os.getuid() and root.stat().st_mode&0o077==0,"unsafe fixture root")
    verify=json.loads(private_file(root/"sealed-inputs.json"))
    require(verify["v3"]["zip"]==list(I.V3["zip"]) and verify["v4"]["zip"]==list(I.V4["zip"]) and verify["samples"]==list(I.SAMPLES),"input receipt changed")
    dmgs={"stable":root/"stable"/"GitDesktop-Flowforever-macos-universal.dmg","v3":root/"v3"/I.V3["dmg"][0],"v4":root/"v4"/I.V4["dmg"][0]}
    for k,p in dmgs.items():
        require(p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_uid==os.getuid() and p.stat().st_nlink==1,"unsafe DMG")
        if k=="stable":_,size,digest=I.STABLE[p.name]
        else:_,size,digest=(I.V3 if k=="v3" else I.V4)["dmg"]
        I.pinned(p.read_bytes(),size,digest)
    for n,(_,size,digest) in I.STABLE.items():
        p=root/"stable"/n
        require(p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_uid==os.getuid() and p.stat().st_nlink==1,"unsafe stable asset")
        I.pinned(p.read_bytes(),size,digest)
    require(len(verify.get("observed",[]))==7,"missing authenticated stage observation")
    # Recheck each sealed sample against archived package source Git bytes.
    for p in (root/"samples").rglob("*"):
        require(not p.is_symlink() and p.resolve()==p,"sample link")
        if p.is_file() and (p.name!="README.md" or p.parent!=root/"samples"):
            rel=p.relative_to(root/"samples").as_posix()
            expected=subprocess.check_output(["git","show",I.V4_SOURCE+":examples/plugins/"+rel],timeout=30)
            require(private_file(p)==expected,"sample bytes changed")
    return dmgs

def consume(root,out):
    dmgs=verify_inputs(root);require(not out.exists() and out.parent==root and out.name=="evidence","unsafe output root")
    os.umask(0o077)
    out.mkdir(mode=0o700)
    for key in ["GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","GD_SETTINGS_DIR","GD_OPLOG_DIR","TAURI_SIGNING_PRIVATE_KEY"]:
        require(key not in os.environ,"credential or shared override present: "+key)
    home=Path.home().resolve(strict=True);require(home==Path(os.environ["HOME"]) and home.stat().st_uid==os.getuid(),"wrong hosted home")
    for path in [home/".config"/"gh"/"hosts.yml",home/".config"/"glab-cli"/"config.yml",home/".git-credentials",home/".codex"/"auth.json",home/".claude"/".credentials.json",home/".codex"/"config.toml",home/".claude"/"settings.json",home/".claude.json"]:
        require(not path.exists(),"existing account state; refuse")
    owned_parent(home/"Library/Application Support",home)
    for component in ("Caches","Logs","Preferences"):owned_parent(home/"Library"/component,home,required=False)
    profile={k:home/"Library/Application Support"/v[1] for k,v in I.IDS.items()}
    for k,p in profile.items():
        require(not p.exists() and not p.is_symlink(),"pre-existing application profile")
        for parent in ["Caches","Logs","Preferences"]:
            require(not (home/"Library"/parent/I.IDS[k][1]).exists(),"pre-existing app-owned path")
    helper=root/"arm-observer"
    require(not helper.exists(),"nonfresh helper")
    # This is external observation tooling compiled on the actual ARM host,
    # not a product/app rebuild or bundled executable.
    run("swiftc",str(Path(__file__).with_name("refactor-preview-v4-arm-ui.swift")),"-o",str(helper))
    probe=subprocess.run([str(helper),"preflight",I.IDS["v4"][1],str(root/(I.IDS["v4"][0]+".app"))],capture_output=True,text=True,timeout=20)
    I.write(out/"actual-os-preflight.log",(probe.stdout+probe.stderr).encode())
    require(probe.returncode==0,"actual OS preauthorization unavailable; no applications launched")
    apps={};binary_hashes={};launched=set();checks=[];sentinels={};settings={};prior_registries={}
    def registry_sha(k):
        path=profile[k]/"extensions-v1"/"registry.json"
        return I.sha(private_file(path)) if path.exists() else None
    def control(k,*args):
        return run(str(helper),args[0],I.IDS[k][1],str(apps[k]),*args[1:],timeout=40)
    def owner(k):
        observed=json.loads(control(k,"owner"));exe=apps[k]/"Contents"/"MacOS"/I.IDS[k][2]
        require(observed["app"]==str(apps[k]) and observed["bundle"]==I.IDS[k][1] and observed["executable"]==str(exe) and observed["architecture"]=="arm64","wrong exact process/exec receipt")
        require(exe.resolve(strict=True)==exe and exe.is_file() and not exe.is_symlink() and I.sha(exe.read_bytes())==binary_hashes[k],"owned executable bytes changed")
        return observed
    def screenshot(k,label):
        w=owner(k);dest=out/(label+".png")
        run("screencapture","-x","-l",str(w["window"]),str(dest))
        require(dest.is_file() and dest.stat().st_size>0,"actual window screenshot absent")
        return w
    def mount_copy(k):
        name,bundle,binary,version=I.IDS[k];mount=root/("mount-"+k);mount.mkdir(mode=0o700)
        mounted=False
        try:
            run("hdiutil","attach","-readonly","-nobrowse","-mountpoint",str(mount),str(dmgs[k]));mounted=True
            matches=[p for p in mount.iterdir() if p.suffix==".app"];require(matches==[mount/(name+".app")],"wrong mounted app")
            src=matches[0];dest=root/(name+".app");require(not dest.exists(),"unexpected destination")
            plist=src/"Contents"/"Info.plist"
            def read(key):return run("/usr/libexec/PlistBuddy","-c","Print :"+key,str(plist)).strip()
            require(read("CFBundleIdentifier")==bundle and read("CFBundleExecutable")==binary and read("CFBundleShortVersionString")==version,"mounted identity differs")
            exe=src/"Contents"/"MacOS"/binary
            arch=run("lipo","-archs",str(exe)).strip().split();require("arm64" in arch and (k=="stable" or arch==["arm64"]),"wrong mounted architecture")
            original=I.sha(exe.read_bytes())
            if k=="v4":require(original=="3606292238f6e5242776ed4badde1459a36350ca7515b51fe0f0a04f52e82cde","V4 mounted executable changed")
            run("codesign","--verify","--deep","--strict",str(src))
            run("ditto",str(src),str(dest))
            require(I.sha((dest/"Contents/MacOS"/binary).read_bytes())==original,"copied binary differs")
            run("codesign","--verify","--deep","--strict",str(dest))
            apps[k]=dest;binary_hashes[k]=original;checks.append({"app":k,"mountedId":bundle,"version":version,"binarySha256":original,"architectures":arch})
        finally:
            if mounted:run("hdiutil","detach",str(mount))
    def seed(k):
        p=profile[k];owned_parent(p.parent,home);require(not p.exists() and not p.is_symlink(),"profile appeared before seeding");p.mkdir(mode=0o700)
        # Distinct synthetic sentinel and safe fixture settings; no user
        # settings or repositories are copied into any app.
        marker=("isolated-v4-coexistence:"+k+"\n").encode()
        I.write(p/"ge-coexistence-sentinel.txt",marker);sentinels[k]=I.sha(marker)
        I.write(p/"settings.json",json.dumps({"settings":{"recentRepos":[],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"dark" if k=="v3" else "light","uiLanguage":"en"}}).encode())
    def invariant(k):
        require(I.sha(private_file(profile[k]/"ge-coexistence-sentinel.txt"))==sentinels[k],"profile sentinel changed")
        if k in settings:require(profile_settings(profile[k])==settings[k],"foreign persisted settings changed")
    def launch(k):
        # Ordinary LaunchServices path: never execute the binary directly or
        # remove quarantine to get past OS policy. A blocked preview fails.
        run("open","-n","-a",str(apps[k]));launched.add(k)
        return wait(lambda:owner(k),k+" normal native window")
    def stop(k):
        if k not in launched:return
        exe=apps[k]/"Contents"/"MacOS"/I.IDS[k][2]
        require(exe.resolve(strict=True)==exe and exe.is_file() and not exe.is_symlink() and I.sha(exe.read_bytes())==binary_hashes[k],"owned executable changed before quit")
        control(k,"terminate")
        # Process identity is present only if exact owner is still running.
        def gone():
            p=subprocess.run([str(helper),"absent",I.IDS[k][1],str(apps[k])],capture_output=True,text=True,timeout=15)
            return p.returncode==0
        wait(gone,k+" graceful quit");launched.remove(k)
    try:
        for k,(name,bundle,_,_) in I.IDS.items():
            run(str(helper),"absent",bundle,str(root/(name+".app")))
        for k in ("stable","v3"):mount_copy(k);seed(k)
        for k in ("stable","v3"):
            launch(k);screenshot(k,k+"-before-v4");settings[k]=profile_settings(profile[k]);invariant(k)
        # This captures known shared registration bytes after old versions
        # start; V4 may not change them. Preexisting user paths are excluded
        # by the fresh hosted account prerequisite, not modified.
        before=registrations(home)
        prior_registries={k:registry_sha(k) for k in ("stable","v3")}
        mount_copy("v4");seed("v4");launch("v4");screenshot("v4","v4-first-launch")
        three={k:owner(k) for k in I.IDS};require(len({w["pid"] for w in three.values()})==3 and len({w["window"] for w in three.values()})==3,"three distinct owned native windows absent")
        for k in ("stable","v3"):invariant(k)
        require(registrations(home)==before,"V4 changed shared host registration")
        # Actual Settings and local sample install. If external AX support,
        # exact native Open dialog, or OS focus is unavailable, stop rather
        # than substitute a direct call, force click, or filesystem write.
        control("v4","settings")
        control("v4","press","AXButton|AXRadioButton|AXTab","Extensions")
        control("v4","press","AXCheckBox|AXSwitch|AXButton","Developer mode")
        control("v4","press","AXButton","Install from folder")
        sample=root/"samples"/"structured-dashboard"
        os.environ["GE_COEXIST_ROOT"]=str(root)
        control("v4","folder",str(sample))
        control("v4","expect","AXHeading|AXStaticText","Review extension before installing")
        control("v4","press","AXButton","Install disabled")
        installed=wait(lambda:registry_snapshot(profile["v4"],sample),"installed exact disabled snapshot")
        require(installed["enabledForAppVersion"] is None,"install unexpectedly enabled")
        screenshot("v4","sample-installed-disabled")
        control("v4","press","AXButton","Enable")
        def enabled():
            v=registry_snapshot(profile["v4"],sample);return v if v["enabledForAppVersion"]=="4.0.1" else None
        en=wait(enabled,"exact native enable")
        require(en["digest"]==installed["digest"],"enabled another package");screenshot("v4","sample-enabled")
        control("v4","press","AXButton","Disable")
        def disabled():
            v=registry_snapshot(profile["v4"],sample);return v if v["enabledForAppVersion"] is None else None
        dis=wait(disabled,"exact native disable");require(dis["digest"]==installed["digest"],"disabled another package")
        screenshot("v4","sample-disabled-again")
        for k in ("stable","v3"):invariant(k);require(registry_sha(k)==prior_registries[k],"cross-profile extension registry changed")
        require(registrations(home)==before,"shared registrations changed")
        settings["v4"]=profile_settings(profile["v4"]);stop("v4");launch("v4");screenshot("v4","v4-restart")
        invariant("v4");require(registry_snapshot(profile["v4"],sample)["digest"]==dis["digest"] and registry_snapshot(profile["v4"],sample)["enabledForAppVersion"] is None,"V4 restart lost disabled snapshot")
        for k in ("stable","v3"):invariant(k);owner(k)
        stop("v4")
        # Remove only our copied, canonical path from the private temp root,
        # never a system Applications bundle or any user profile.
        v4=apps["v4"];require(v4.parent==root and v4.name==I.IDS["v4"][0]+".app" and v4.resolve()==v4,"unsafe removal")
        import shutil
        shutil.rmtree(v4);require(not v4.exists(),"V4 copy removal failed")
        for k in ("stable","v3"):owner(k);invariant(k);stop(k);launch(k);screenshot(k,k+"-rollback");invariant(k)
        require(registrations(home)==before,"shared registrations changed after V4 removal")
        for k in ("stable","v3"):require(registry_sha(k)==prior_registries[k],"foreign registry changed after rollback")
        for k in ("stable","v3"):owner(k);stop(k);invariant(k)
        require(not launched,"owned graceful cleanup incomplete")
        I.write(out/"native-coexistence.json",json.dumps({"scope":"actual native ARM owned window and local declarative sample lifecycle; not notarization or live provider","armRuntimeVerified":True,"threeDistinctNativeApps":three,"appIdentity":checks,"sample":{"installed":installed,"enabled":en,"disabled":dis},"sentinels":sentinels,"stableAndV3SettingsUnchanged":True,"scopedSharedRegistrationsUnchanged":True,"v4RestartAndPrivateRemoval":True,"stableAndV3Relaunch":True},indent=2).encode())
    finally:
        failures=[]
        for k in list(launched):
            try:stop(k)
            except Exception as e:failures.append({"app":k,"error":type(e).__name__})
        if failures:
            I.write(out/"cleanup-incomplete.json",json.dumps({"status":"incomplete","ownedCleanupFailures":failures},indent=2).encode())
            raise ValueError("owned graceful cleanup incomplete; no success receipt")
if __name__=="__main__":
    if len(sys.argv)!=2:raise SystemExit("exact sealed input root required")
    root=Path(sys.argv[1]);consume(root,root/"evidence")
