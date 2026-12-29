#!/usr/bin/env python3
"""One exact affected Rust libtest; no app, Worker, provider, real grant or package."""
import hashlib,json,os,pathlib,platform as host_platform,re,shutil,stat,struct,subprocess,sys
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
PLAN=ROOT/"test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json"
MAX_LOG=120_000_000
def need(ok,msg):
    if not ok:raise ValueError(msg)

def file_sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()

def write(path,data):
    with path.open("x",encoding="utf-8",newline="\n") as f:json.dump(data,f,indent=2,sort_keys=True);f.write("\n")

def private_env(root):
    # New private profile for every hosted job. Never inherit account/provider,
    # GitHub token, API key, user home, child fixture marker or app credentials.
    allowed={"PATH","SystemRoot","SYSTEMROOT","WINDIR","ComSpec","COMSPEC","PATHEXT","OS","NUMBER_OF_PROCESSORS","PROCESSOR_ARCHITECTURE","LANG","LC_ALL","TZ"}
    env={k:v for k,v in os.environ.items() if k in allowed}
    for n in ("home","config","data","cache","runtime","tmp","appdata","localappdata"):
        (root/n).mkdir(mode=0o700)
    config=root/"gitconfig";config.write_text("",encoding="utf-8")
    env.update({"HOME":str(root/"home"),"USERPROFILE":str(root/"home"),"XDG_CONFIG_HOME":str(root/"config"),"XDG_DATA_HOME":str(root/"data"),"XDG_CACHE_HOME":str(root/"cache"),"XDG_RUNTIME_DIR":str(root/"runtime"),"TMPDIR":str(root/"tmp"),"TMP":str(root/"tmp"),"TEMP":str(root/"tmp"),"APPDATA":str(root/"appdata"),"LOCALAPPDATA":str(root/"localappdata"),"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":str(config),"GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0","GITDESKTOP_REFACTOR_PREVIEW":"1","RUST_BACKTRACE":"0","NO_COLOR":"1"})
    return env

def tool_query(args,env):
    result=subprocess.run([str(x) for x in args],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30,check=False)
    need(result.returncode==0 and 0<len(result.stdout)<=8192 and len(result.stderr)<=65536,"exact installed Rust toolchain query failed")
    return result.stdout.decode("utf-8").strip()

def validate_discovery(home,cargo,rustc,sysroot,version,cargo_version,host):
    need(host=="x86_64-apple-darwin","recovery is exact Intel Mac only")
    home=P(home);cargo=P(cargo);rustc=P(rustc);sysroot=P(sysroot)
    need(all(x.is_absolute() and x.resolve(strict=True)==x for x in (home,cargo,rustc,sysroot)),"aliased/nonabsolute installed Rust toolchain path")
    expected=home/"toolchains"/("1.98.0-"+host)
    need(home.is_dir() and sysroot==expected and sysroot.is_dir() and cargo==expected/"bin"/"cargo" and rustc==expected/"bin"/"rustc" and all(x.is_file() and not x.is_symlink() for x in (cargo,rustc)),"wrong exact installed cargo/rustc/sysroot relation")
    fields=dict(re.findall(r"(?m)^(release|host): ([^\r\n]+)$",version))
    need(fields=={"release":"1.98.0","host":host} and version.startswith("rustc 1.98.0 ") and re.fullmatch(r"cargo 1\.98\.0(?: .*)?",cargo_version) is not None,"wrong exact installed Rust/Cargo version/host")
    return {"rustupHome":str(home),"cargo":str(cargo),"rustc":str(rustc),"sysroot":str(sysroot),"release":"1.98.0","host":host,"cargoVersion":cargo_version}

def discover_mac_toolchain(original):
    # Rustup was installed by the exact hosted workflow step before this
    # recovery. Query its real home and binaries before changing HOME. Do
    # not infer the installed toolchain from a cache directory.
    need(sys.platform=="darwin" and host_platform.machine().lower() in ("x86_64","amd64"),"wrong exact Mac Intel recovery host")
    query_env={k:v for k,v in original.items() if k in ("PATH","HOME","USERPROFILE","RUSTUP_HOME","CARGO_HOME","LANG","LC_ALL","TZ","TMPDIR","SystemRoot","SYSTEMROOT")}
    rustup=shutil.which("rustup",path=query_env.get("PATH"));need(rustup is not None,"installed hosted rustup missing")
    rustup=P(rustup).resolve(strict=True);need(rustup.is_file(),"installed hosted rustup missing")
    home=tool_query([rustup,"show","home"],query_env)
    cargo=tool_query([rustup,"which","--toolchain","1.98.0","cargo"],query_env)
    rustc=tool_query([rustup,"which","--toolchain","1.98.0","rustc"],query_env)
    # Refuse arbitrary executable returned by an unexpected toolchain layout
    # before executing the reported tools themselves.
    expected=P(home)/"toolchains/1.98.0-x86_64-apple-darwin"
    need(P(cargo)==expected/"bin/cargo" and P(rustc)==expected/"bin/rustc" and all(P(x).is_file() and not P(x).is_symlink() and P(x).resolve(strict=True)==P(x) for x in (cargo,rustc)),"wrong exact installed Rust tool paths")
    return validate_discovery(home,cargo,rustc,tool_query([rustc,"--print","sysroot"],query_env),tool_query([rustc,"-vV"],query_env),tool_query([cargo,"--version"],query_env),"x86_64-apple-darwin")

def cargo_cache(private,original):
    # CARGO_HOME is a registry/git dependency cache, not the Rustup
    # toolchain. Fresh hosted Mac images may legitimately have no .cargo.
    candidate=P(original.get("CARGO_HOME") or (P(original["HOME"])/".cargo"))
    if candidate.is_absolute() and candidate.is_dir() and not candidate.is_symlink() and not any((candidate/n).exists() for n in ("credentials","credentials.toml","config","config.toml")):
        return candidate.resolve(strict=True),"existing-hosted-cache"
    fresh=private/"cargo-cache";fresh.mkdir(mode=0o700)
    return fresh.resolve(strict=True),"fresh-private-cache"

def build_env(private,proof,reuse_cache=None):
    original=dict(os.environ)
    if sys.platform!="darwin":
        # Preserve the already proven original Windows/Linux Rustup route.
        # Both actual Worker compiles and the Windows native compile reached
        # Rust successfully; only Mac lacked a Cargo cache directory.
        env=private_env(private);home=P(original.get("USERPROFILE") or original["HOME"])
        rustup=P(original.get("RUSTUP_HOME") or (home/".rustup")).resolve();need(rustup.is_dir(),"missing exact installed Rustup home")
        cache,kind=cargo_cache(private,{**original,"HOME":str(home)})
        env.update({"CARGO_HOME":str(cache),"RUSTUP_HOME":str(rustup),"RUSTUP_TOOLCHAIN":"1.98.0","CARGO_INCREMENTAL":"0","CARGO_PROFILE_DEV_DEBUG":"0","CARGO_TERM_COLOR":"never"})
        for key in ("INCLUDE","LIB","LIBPATH","VCINSTALLDIR","VCToolsInstallDir","VSINSTALLDIR","WindowsSdkDir","WindowsSDKVersion","WindowsSdkVerBinPath","UniversalCRTSdkDir","UCRTVersion","SystemDrive","SYSTEMDRIVE","ProgramData","PROGRAMDATA","ProgramFiles","ProgramFiles(x86)","ProgramW6432","PKG_CONFIG_PATH","PKG_CONFIG_LIBDIR"):
            if key in original:env[key]=original[key]
        host="x86_64-pc-windows-msvc" if sys.platform=="win32" else "x86_64-unknown-linux-gnu"
        version=tool_query(["rustc","+1.98.0","-vV"],env);cargo_version=tool_query(["cargo","+1.98.0","--version"],env)
        need(version.startswith("rustc 1.98.0 ") and dict(re.findall(r"(?m)^(release|host): ([^\r\n]+)$",version))=={"release":"1.98.0","host":host} and re.fullmatch(r"cargo 1\.98\.0(?: .*)?",cargo_version) is not None,"wrong previously verified hosted Rust toolchain")
        write(proof,{"release":"1.98.0","host":host,"cargoVersion":cargo_version,"cargoCacheKind":kind,"privateHome":True,"productBuild":False})
        return env,["cargo","+1.98.0"]
    tool=discover_mac_toolchain(original)
    if reuse_cache is not None:original["CARGO_HOME"]=reuse_cache
    env=private_env(private);cache,kind=cargo_cache(private,original)
    if reuse_cache is not None:
        need(str(cache)==reuse_cache,"same-job standalone Cargo cache no longer exact");kind="same-job-cache"
    env.update({"CARGO_HOME":str(cache),"RUSTUP_HOME":tool["rustupHome"],"RUSTC":tool["rustc"],"RUSTUP_TOOLCHAIN":"1.98.0","CARGO_INCREMENTAL":"0","CARGO_PROFILE_DEV_DEBUG":"0","CARGO_TERM_COLOR":"never"})
    env["PATH"]=str(P(tool["cargo"]).parent)+os.pathsep+env["PATH"]
    for key in ("PKG_CONFIG_PATH","PKG_CONFIG_LIBDIR","SDKROOT","DEVELOPER_DIR"):
        if key in original:env[key]=original[key]
    need(env["HOME"]==str(private/"home") and env["USERPROFILE"]==str(private/"home") and P(env["HOME"]).is_dir(),"private build HOME not preserved")
    # Verify the actual exact direct tool binaries under the final private
    # HOME, not merely under the discovery environment.
    need(tool_query([tool["cargo"],"--version"],env)==tool["cargoVersion"] and tool_query([tool["rustc"],"--print","sysroot"],env)==tool["sysroot"],"private HOME changed pinned toolchain identity")
    write(proof,{"release":tool["release"],"host":tool["host"],"cargoVersion":tool["cargoVersion"],"cargoSha256":file_sha(P(tool["cargo"])),"rustcSha256":file_sha(P(tool["rustc"])),"cargoCacheKind":kind,"privateHome":True,"productBuild":False})
    return env,[tool["cargo"]]

def execute(args,out,err,env=None,timeout=3600):
    # Evidence file creation is exclusive, one run only. No shell expansion.
    with out.open("xb") as a,err.open("xb") as b:
        cwd=P(args[0]).parent if sys.platform=="win32" and isinstance(args[0],P) and args[0].suffix.lower()==".exe" else ROOT
        proc=subprocess.run([str(x) for x in args],cwd=cwd,env=env,stdout=a,stderr=b,timeout=timeout,check=False)
    need(out.stat().st_size<=MAX_LOG and err.stat().st_size<=MAX_LOG,"bounded test log exceeded")
    return proc.returncode

def list_roster(text):
    names=[]
    for line in text.splitlines():
        if not line.strip():continue
        m=re.fullmatch(r"([A-Za-z0-9_]+(?:::[A-Za-z0-9_]+)*): test",line)
        if m:names.append(m.group(1));continue
        if re.fullmatch(r"\d+ tests?, \d+ benchmarks?",line):continue
        if line.endswith(": benchmark"):continue
        raise ValueError("unexpected libtest listing syntax")
    need(names and len(names)==len(set(names)),"empty or duplicate compiled libtest roster")
    return names

def parse_results(text,expected,special=False):
    summary=re.findall(r"(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$",text)
    need(len(summary)==1,"missing or duplicate native libtest summary")
    outcome,p,f,i,m,filtered=summary[0]
    rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)(?:,.*)?$",text)
    if special:
        need(len(expected)==1 and re.search(r"(?m)^test "+re.escape(expected[0])+r" \.\.\.",text) is not None,"missing exact special fixture result")
    else:
        need(len(rows)==len(expected) and {n for n,_ in rows}==set(expected) and len({n for n,_ in rows})==len(rows),"actual native test roster differs")
        need(all(result=="ok" for _,result in rows),"one or more native tests failed/skipped")
    need(outcome=="ok" and int(p)==len(expected) and int(f)==int(i)==int(m)==0,"native result not all exact tests passed")
    return {"passed":int(p),"failed":int(f),"ignored":int(i),"filtered":int(filtered)}

SXS_MANIFEST=(b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
 b'<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">\n'
 b'  <assemblyIdentity type="win32" name="GitEverything.OfflineLibtest" version="1.0.0.0" processorArchitecture="amd64"/>\n'
 b'  <dependency><dependentAssembly>\n'
 b'    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/>\n'
 b'  </dependentAssembly></dependency>\n</assembly>\n')

SXS_SHA="9b815a8d4c30691d765464bb05d7f420bb469cb9cfcca8973832996eeab17b65"

WINDOWS_SYSTEM_IMPORTS=["advapi32.dll","api-ms-win-core-synch-l1-2-0.dll","api-ms-win-crt-heap-l1-1-0.dll","api-ms-win-crt-locale-l1-1-0.dll","api-ms-win-crt-math-l1-1-0.dll","api-ms-win-crt-runtime-l1-1-0.dll","api-ms-win-crt-stdio-l1-1-0.dll","api-ms-win-crt-string-l1-1-0.dll","bcrypt.dll","bcryptprimitives.dll","combase.dll","comctl32.dll","dwmapi.dll","gdi32.dll","imm32.dll","kernel32.dll","ntdll.dll","ole32.dll","oleaut32.dll","shell32.dll","user32.dll","userenv.dll","ws2_32.dll"]

def plain_reuse_file(path):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1 and path.resolve(strict=True)==path,"aliased reused image or receipt")

def canonical_sha(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(",",":")).encode()).hexdigest()
def cargo_image(proof,plan):
    target=(ROOT/"src-tauri"/"target").resolve()
    private=proof.parent/"private-plugin-native-build";private.mkdir(mode=0o700)
    need(sys.platform=="darwin" and host_platform.machine().lower()=="x86_64","Mac Intel compile only");env,cargo=build_env(private,proof/"native-toolchain-discovery.json");tool=json.loads((proof/"native-toolchain-discovery.json").read_text());need(all(tool[k]==plan["knownMacHost"][k] for k in ("cargoSha256","rustcSha256")),"different exact Mac Rust tool bytes");env["CARGO_TARGET_DIR"]=str(target)
    need(file_sha(ROOT/"src-tauri/Cargo.lock")==plan["lockSha256"],"wrong exact product dependency lock")
    args=[*cargo,"test","--locked","--manifest-path","src-tauri/Cargo.toml","--lib","--no-run","--jobs","2","--message-format=json"]
    need(not any(k in env for k in ("GITDESKTOP_FORK_STABLE","TAURI_CONFIG","GE_NATIVE_HARNESS_SYNTHETIC_CHILD","GE_INTERNAL_CONFINEMENT_FIXTURE_MODE","GE_INTERNAL_CONFINEMENT_PROBE_CHILD","GE_INTERNAL_PIDFD_FIXED_CHILD","GE_FIXTURE_PEER_SHA256","GH_TOKEN","OPENAI_API_KEY","VITE_COLD_START","GE_NOTIFICATION_COMPILED_PROFILE_MODE")),"unexpected build/child authority")
    out=proof/"cargo-build.jsonl";err=proof/"cargo-build.stderr"
    code=execute(args,out,err,env,timeout=5000);need(code==0,"exact changed-source libtest compile failed")
    artifacts=[];finished=[]
    for line in out.read_text(encoding="utf-8").splitlines():
        if not line.strip():continue
        row=json.loads(line)
        if row.get("reason")=="build-finished":finished.append(row.get("success"))
        if row.get("reason")=="compiler-artifact" and row.get("target",{}).get("name")=="gitdesktop_lib" and row.get("profile",{}).get("test") is True and row.get("executable"):artifacts.append((P(row["executable"]),row.get("fresh")))
    need(finished==[True] and len(artifacts)==1 and artifacts[0][1] is False,"reviewed changed libtest must compile once, not stale cache")
    exe=artifacts[0][0];plain_reuse_file(exe)
    need(exe.parent==target/"debug"/"deps" and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+(?:\.exe)?",exe.name),"wrong exact compiled test image")
    need(file_sha(ROOT/"src-tauri/Cargo.lock")==plan["lockSha256"],"dependency lock changed")
    return exe
def select(plan,names,platform):
    expected=plan["platforms"][platform]
    need(len(names)==len(set(names))==expected["nextCompiledListingCount"],"compiled listing count differs")
    need(canonical_sha(sorted(names))==expected["nextCompiledRosterCanonicalSha256"],"whole compiled roster differs")
    selected=sorted(n for n in names if n.startswith("extensions::broker::harness_selection::native_approval::external_slot::adapter_transaction::session_manager::tests::"))
    need(selected==expected["exactSelectedNames"]==plan["nativeTestsNewOrAffected"] and len(selected)==3,"affected exact manager roster differs")
    return selected
MAX_IMAGE=256*1024*1024
def host_gate(plan):
    need(sys.platform=="darwin" and host_platform.machine().lower()=="x86_64" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and os.environ.get("GITHUB_REF")=="refs/heads/"+plan["branch"] and os.environ.get("GITHUB_SHA")==os.environ.get("EXPECTED_SHA") and not os.environ.get("GH_TOKEN"),"wrong exact hosted Mac execution")
    version=host_platform.mac_ver()[0];image=os.environ.get("ImageVersion","")
    build=tool_query(["/usr/bin/sw_vers","-buildVersion"],{"PATH":"/usr/bin:/bin","LANG":"C"})
    expected=plan["knownMacHost"];need(version==expected["macVersion"] and build==expected["buildVersion"] and image==expected["runnerImageVersion"],"different hosted Mac OS or runner image; no compile")
    return {"architecture":"x86_64","macVersion":version,"buildVersion":build,"runnerImageVersion":image}
def macho_header(raw):
    need(len(raw)>=32,"truncated Mach-O header")
    magic,cpu,subtype,kind,ncmds,cmdbytes,flags,reserved=struct.unpack("<IIIIIIII",raw[:32])
    need(magic==0xfeedfacf and cpu==0x01000007 and subtype&0x00ffffff in (3,8) and kind==2 and 0<ncmds<=4096 and 0<cmdbytes<=16*1024*1024 and reserved==0,"wrong thin Intel Mach-O executable")
    return {"magic":"MH_MAGIC_64","cpu":"x86_64","cpuSubtype":subtype,"fileType":"MH_EXECUTE","loadCommands":ncmds,"loadCommandBytes":cmdbytes}
def exact_plain_executable(path,mode=None):
    plain_reuse_file(path);st=path.lstat()
    need(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and 0<st.st_size<=MAX_IMAGE and st.st_mode&0o100 and (mode is None or stat.S_IMODE(st.st_mode)==mode),"wrong exact private Mach-O executable")
    return st
def identity(st):
    return (st.st_dev,st.st_ino,st.st_uid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns,st.st_mode)
def seal_image(exe,proof,plan,host):
    before=exact_plain_executable(exe);stage=proof.parent/"pi-mac-seal-staging";dest=proof.parent/"pi-mac-sealed-image"
    need(not stage.exists() and not dest.exists(),"private seal target exists")
    stage.mkdir(mode=0o700);image=stage/"pi-resume-libtest"
    fd=os.open(exe,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        need(identity(os.fstat(fd))==identity(before),"source image replaced before open")
        h=hashlib.sha256();remaining=before.st_size
        with image.open("xb") as out:
            first=os.read(fd,min(remaining,1024*1024));need(first,"empty compiled image")
            header=macho_header(first);out.write(first);h.update(first);remaining-=len(first)
            while remaining:
                data=os.read(fd,min(remaining,1024*1024));need(data,"truncated compiled image")
                out.write(data);h.update(data);remaining-=len(data)
            need(not os.read(fd,1) and identity(os.fstat(fd))==identity(before) and identity(exe.lstat())==identity(before),"compiled image changed during exact seal")
            out.flush();os.fsync(out.fileno())
    finally:os.close(fd)
    image.chmod(0o500);need(file_sha(image)==h.hexdigest(),"sealed image hash differs")
    tool=json.loads((proof/"native-toolchain-discovery.json").read_text())
    need(tool["release"]=="1.98.0" and tool["host"]=="x86_64-apple-darwin" and tool["privateHome"] is True and tool["productBuild"] is False,"wrong actual Mac toolchain receipt")
    seal={"schema":1,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"productTree":plan["productTree"],"producerControl":plan["producerControl"],"name":image.name,"compiledName":exe.name,"bytes":before.st_size,"sha256":h.hexdigest(),"machO":header,"host":host,"toolchain":tool,"freshCompile":True,"executedAtSeal":False,"nativeTestsExecutedAtSeal":0,"applicationPackage":False,"workerLaunch":False,"productionAuthority":False}
    write(stage/"image-seal.json",seal);(stage/"image-seal.json").chmod(0o400);stage.rename(dest)
    return verify_seal(proof,plan,host)
def verify_seal(proof,plan,host):
    d=proof.parent/"pi-mac-sealed-image";image=d/"pi-resume-libtest";receipt=d/"image-seal.json"
    need(d.is_dir() and not d.is_symlink() and d.resolve(strict=True)==d and stat.S_IMODE(d.stat().st_mode)==0o700 and d.stat().st_uid==os.getuid() and set(d.iterdir())=={image,receipt},"wrong private exact sealed image directory")
    st=exact_plain_executable(image,0o500);plain_reuse_file(receipt);rs=receipt.lstat()
    need(rs.st_uid==os.getuid() and stat.S_IMODE(rs.st_mode)==0o400 and 0<rs.st_size<=32768,"wrong exact seal receipt")
    seal=json.loads(receipt.read_text());need(seal["schema"]==1 and seal["sourceSha"]==os.environ["GITHUB_SHA"] and seal["sourceTree"]==os.environ["EXPECTED_TREE"] and seal["productParent"]==plan["productParent"] and seal["productTree"]==plan["productTree"] and seal["producerControl"]==plan["producerControl"] and seal["host"]==host and seal["toolchain"]==json.loads((proof/"native-toolchain-discovery.json").read_text()) and seal["name"]==image.name and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+",seal["compiledName"]),"wrong exact source/host seal")
    need(seal["freshCompile"] is True and seal["nativeTestsExecutedAtSeal"]==0 and all(seal[k] is False for k in ("executedAtSeal","applicationPackage","workerLaunch","productionAuthority")),"seal falsely claims execution/authority")
    with image.open("rb") as f:header=macho_header(f.read(32))
    need(seal["bytes"]==st.st_size and seal["sha256"]==file_sha(image) and seal["machO"]==header and identity(st)==identity(image.lstat()),"sealed image changed")
    return seal
def compile_only(proof,plan,host):
    proof.mkdir(mode=0o700);exe=cargo_image(proof,plan);seal=seal_image(exe,proof,plan,host)
    print(json.dumps({"imageSealedBeforeExecution":True,"sha256":seal["sha256"],"bytes":seal["bytes"],"nativeTestsExecuted":0},sort_keys=True))
def test_only(proof,plan,host):
    # Upload action must have completed first; its actual ID and ZIP digest are
    # immutable service outputs, never supplied by the image or guest.
    artifact=os.environ.get("SEALED_ARTIFACT_ID","");digest=os.environ.get("SEALED_ARTIFACT_DIGEST","")
    need(re.fullmatch(r"[1-9][0-9]{1,20}",artifact) and re.fullmatch(r"[a-f0-9]{64}",digest),"missing exact successful image upload receipt")
    seal=verify_seal(proof,plan,host);image=proof.parent/"pi-mac-sealed-image"/seal["name"]
    # Execute the same original compiled file path used in earlier Mac proof;
    # retained sealed image bytes are compared before and after each invocation.
    exe=(ROOT/"src-tauri"/"target"/"debug"/"deps"/seal["compiledName"]).resolve(strict=True)
    need(exe.parent==(ROOT/"src-tauri"/"target"/"debug"/"deps").resolve(strict=True) and exe.name==seal["compiledName"],"original native test image location differs")
    original=exact_plain_executable(exe)
    profile=proof.parent/"private-plugin-native-tests";profile.mkdir(mode=0o700);env=private_env(profile)
    write(proof/"native-image.json",{"sha256":seal["sha256"],"bytes":seal["bytes"],"name":exe.name,"applicationPackage":False,"freshCompile":True,"sealedArtifactID":int(artifact),"sealedArtifactDigest":digest,"sealedBeforeList":True,"sameHostOriginalExecutablePath":True})
    def unchanged():
        need(verify_seal(proof,plan,host)==seal and identity(exact_plain_executable(exe))==identity(original) and file_sha(exe)==seal["sha256"],"exact original or retained image changed")
    unchanged();out=proof/"native-listed.txt";err=proof/"native-listed.stderr"
    code=execute([exe,"--list","--format","terse"],out,err,env,timeout=40);unchanged()
    write(proof/"native-list-status.json",{"exitCode":code,"imageSha256":seal["sha256"]});need(code==0,"actual exact Mac list failed")
    names=list_roster(out.read_text(encoding="utf-8"));selected=select(plan,names,"macos-intel")
    write(proof/"native-roster.json",{"platform":"macos-intel","compiledTotal":len(names),"selected":selected,"unrelatedExecuted":False})
    unchanged();out=proof/"native-tests.log";err=proof/"native-tests.stderr"
    code=execute([exe,"--exact","--test-threads=1",*selected],out,err,env,timeout=1000);unchanged()
    write(proof/"native-test-status.json",{"exitCode":code,"imageSha256":seal["sha256"],"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
    result=parse_results(out.read_text(encoding="utf-8"),selected);need(code==0 and result["passed"]+result["filtered"]==len(names),"native actual process exit or accounting failed")
    write(proof/"native-result.json",{**result,"selected":selected,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"productTree":plan["productTree"],"platform":"macos-intel","compileCount":1,"imageSha256":seal["sha256"],"sealedArtifactID":int(artifact),"sealedArtifactDigest":digest,"sealedBeforeList":True,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"fullRegression":False,"realInactivePlatformIssuer":False,"realWorkerLaunchAuthority":False})
if __name__=="__main__":
    need(len(sys.argv)==3 and sys.argv[1] in ("compile","verify-seal","test"),"wrong exact Mac mode")
    plan=json.loads(PLAN.read_text());host=host_gate(plan);proof=P(sys.argv[2]).resolve()
    temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True);need(proof==temp/"plugin-next-dedicated-pipes-xpc-proof","wrong exact proof root")
    if sys.argv[1]=="compile":compile_only(proof,plan,host)
    elif sys.argv[1]=="verify-seal":print(json.dumps(verify_seal(proof,plan,host),sort_keys=True))
    else:test_only(proof,plan,host)
