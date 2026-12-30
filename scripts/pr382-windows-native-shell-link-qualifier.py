# Standalone native Shell Link qualifier only, no product/ordinary Rust build.
import hashlib, importlib.util, json, os, pathlib, shutil, subprocess
P=pathlib.Path
BASE="b7221abe1ff64eafc452f18c4acce1e8a843d638"
BRANCH="refs/heads/test/pr382-windows-native-shell-link-qualifier-v1"
PS_SHA="c604343dbc68f6c3816cb9595ef86cb39fdfbf5ee60342ca5349c9324767497e"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def scope():
    e=os.environ
    event=json.loads(P(e["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    need(os.name=="nt" and e["GITHUB_EVENT_NAME"]=="push" and e["GITHUB_RUN_ATTEMPT"]=="1" and e["GITHUB_REF"]==BRANCH and e["GITHUB_REPOSITORY_ID"]=="1460836179" and e["GITHUB_REPOSITORY_OWNER_ID"]=="1191872","wrong scope")
    need(event["before"]==BASE and event["after"]==e["GITHUB_SHA"] and event["ref"]==BRANCH and event["created"] is False and event["deleted"] is False and event["forced"] is False,"wrong exact successor")
def load_loader():
    p=P(__file__).with_name("pr382-windows-ordinary-nextest-loader.py")
    spec=importlib.util.spec_from_file_location("loader",p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m
def main():
    scope();m=load_loader();workspace,source=m.source_host()
    root=m.checked_path(os.environ["RUNNER_TEMP"],directory=True)/("ge-ordinary-nextest-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"])
    root.mkdir(exist_ok=False);probe=root/"fixture-env-probe";probe.mkdir(exist_ok=False)
    record={"source":source,"actualNativeShellLink":False,"applicationPackage":False,"ordinaryRustCompiled":False,"qualifierOnly":True}
    try:
        record["stage"]="private OS profile and toolchain";system,git=m.system_paths();tools=m.fixed_fixture_tools(system)
        need(tools["powershellSha"]==PS_SHA,"previous fixed PowerShell bytes changed")
        env=m.child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},tools,m.WINDOWS_COMPILER_TEST,probe_only=True)
        record["privateKnownFoldersExact"]=bool(m.verify_private_known_folders(env,probe,system))
        powershell=m.check_fixture_tool(tools,"powershell")
        record["stage"]="basic fixed PowerShell only"
        need(subprocess.check_output([str(powershell),"-NoLogo","-NoProfile","-NonInteractive","-Command","$ErrorActionPreference='Stop'; Write-Output 'ge-private-fixture'"],env=env,cwd=probe,text=True,timeout=30).strip()=="ge-private-fixture","fixed PowerShell failed")
        m.check_fixture_tool(tools,"powershell");record["basicPowerShell"]=True
        rustc=m.check_fixture_tool(tools,"rustc");cargo=m.checked_path(rustc.parent/"cargo.exe",rustc.parent)
        need(cargo.is_file(),"fixed toolchain Cargo missing");cargo_sha=m.file_sha(cargo)
        record["cargoSha256"]=cargo_sha
        # Copy only the four scope-pinned qualifier sources. Never build workspace.
        crate=probe/"crate";crate.mkdir();(crate/"src").mkdir()
        source_root=workspace/"scripts/windows-native-shell-link-fixture"
        observed={}
        for relative in ("Cargo.toml","Cargo.lock","src/main.rs","src/windows_shell_link_fixture.rs"):
            src=m.checked_path(source_root/relative,source_root,regular=True)
            blob=subprocess.check_output(["git","-C",str(workspace),"show","HEAD:scripts/windows-native-shell-link-fixture/"+relative])
            work=src.read_bytes()
            need(work==blob or work==blob.replace(b"\n",b"\r\n"),"source differs")
            dst=crate/relative
            with dst.open("xb") as f:f.write(blob)
            observed[relative]=hashlib.sha256(blob).hexdigest()
        record["sourceHashes"]=observed
        home=probe/"cargo-home";home.mkdir();target=probe/"cargo-target";target.mkdir()
        compile_env=dict(env,CARGO_HOME=str(home),CARGO_TARGET_DIR=str(target),CARGO_REGISTRIES_CRATES_IO_PROTOCOL="sparse",RUSTC=str(rustc))
        record["stage"]="locked fixture-only Cargo compile"
        result=subprocess.run([str(cargo),"build","--locked","--target","x86_64-pc-windows-msvc","--manifest-path",str(crate/"Cargo.toml")],env=compile_env,cwd=crate,stdin=subprocess.DEVNULL,capture_output=True,timeout=420,check=False)
        record["compileExit"]=result.returncode;record["compileOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
        need(result.returncode==0,"tiny locked helper compile failed")
        need(m.file_sha(cargo)==cargo_sha,"Cargo image changed");m.check_fixture_tool(tools,"rustc")
        for relative,sha in observed.items():need(m.file_sha(crate/relative)==sha,"fixture source or lock changed")
        executable=m.checked_path(target/"x86_64-pc-windows-msvc/debug/ge-shell-link-fixture-qualifier.exe",target,regular=True)
        image_sha=m.file_sha(executable);record["fixtureExeSha256"]=image_sha
        data=probe/"journeys";data.mkdir()
        record["stage"]="actual native Shell Link create and fresh readback"
        result=subprocess.run([str(executable),str(data)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=60,check=False)
        record["nativeExit"]=result.returncode;record["nativeOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
        need(result.returncode==0 and result.stdout.strip()==b"ge-native-shell-link-fixture-verified","native fixture failed")
        need(m.file_sha(executable)==image_sha,"fixture binary changed")
        record["actualNativeShellLink"]=True
    except Exception as error:
        record["failureType"]=type(error).__name__
    finally:
        record["cleanup"]=m.cleanup_ordinary_profile(probe)
    need(m.source_host()[1]==source,"source changed")
    m.write(root/"native-shell-link-qualifier-result.json",record)
    need(record.get("actualNativeShellLink") is True and record.get("basicPowerShell") is True and m.ordinary_cleanup_passed(record["cleanup"]),"qualification incomplete")
if __name__=="__main__":main()
