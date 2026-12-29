#!/usr/bin/env python3
"""Build the exact Rust libtest image once; execute every selected compiled
extension/diagnostics contract, not an app, installed Worker or provider.
"""
import ctypes,hashlib,json,os,pathlib,platform as host_platform,re,shutil,struct,subprocess,sys,zipfile
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
PLAN=ROOT/"test/e2e/native/plugin-integrated-hosted-plan.json"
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
        proc=subprocess.run([str(x) for x in args],cwd=ROOT,env=env,stdout=a,stderr=b,timeout=timeout,check=False)
    need(out.stat().st_size<=MAX_LOG and err.stat().st_size<=MAX_LOG,"bounded test log exceeded")
    return proc.returncode
def cargo_image(proof):
    target=(ROOT/"src-tauri"/"target").resolve()
    private=proof.parent/"private-plugin-native-build";private.mkdir(mode=0o700)
    env,cargo=build_env(private,proof/"native-toolchain-discovery.json");env["CARGO_TARGET_DIR"]=str(target)
    args=[*cargo,"test","--locked","--manifest-path","src-tauri/Cargo.toml","--lib","--no-run","--jobs","2","--message-format=json"]
    need(not any(k in env for k in ("GITDESKTOP_FORK_STABLE","TAURI_CONFIG","GE_NATIVE_HARNESS_SYNTHETIC_CHILD","GE_INTERNAL_CONFINEMENT_FIXTURE_MODE","GE_INTERNAL_CONFINEMENT_PROBE_CHILD","GE_INTERNAL_PIDFD_FIXED_CHILD","GE_FIXTURE_PEER_SHA256")),"unexpected product/child authority")
    out=proof/"cargo-build.jsonl";err=proof/"cargo-build.stderr"
    code=execute(args,out,err,env,timeout=5000)
    need(code==0,"exact libtest compile failed; see cargo messages")
    artifacts=[];finished=[]
    for line in out.read_text(encoding="utf-8").splitlines():
        if not line.strip():continue
        row=json.loads(line)
        if row.get("reason")=="build-finished":finished.append(row.get("success"))
        if row.get("reason")=="compiler-artifact" and row.get("target",{}).get("name")=="gitdesktop_lib" and row.get("profile",{}).get("test") is True and row.get("executable"):
            artifacts.append(P(row["executable"]))
    need(finished==[True] and len(artifacts)==1,"ambiguous exact compiled libtest image")
    exe=artifacts[0]
    need(exe.resolve(strict=True)==exe and exe.is_file() and not exe.is_symlink() and target in exe.parents and exe.parent.name=="deps" and exe.name.startswith("gitdesktop_lib-"),"unexpected test executable identity")
    return exe
def review_static_names():
    # Actual compiled roster controls effective platform cfg. Every selected
    # suffix must be present in a reviewed test annotation in the exact source.
    names=set()
    for path in [*(ROOT/"src-tauri/src/extensions").rglob("*.rs"),ROOT/"src-tauri/src/diagnostics.rs",ROOT/"src-tauri/src/agent_progress.rs",*(ROOT/"src-tauri/src"/x for x in ("agent.rs","agent_control.rs","codex_live.rs","state.rs","git/status.rs"))]:
        s=path.read_text(encoding="utf-8")
        names.update(re.findall(r"(?m)^\s*#\[(?:tokio::)?test(?:\([^\]]*\))?\]\s*(?:#\[[^\]]+\]\s*)*(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(",s))
    return names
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
def select(plan,names,platform,static):
    selected=[x for x in names if (any(x.startswith(p) for p in plan["testPrefixes"]) or x in plan.get("exactExtraTests",[])) and x not in plan["helperOnly"]]
    need(selected and all(any(n.startswith(prefix) for n in selected) for prefix in plan["testPrefixes"]) and all(n.rsplit("::",1)[-1] in static for n in selected),"unreviewed compiled test identity")
    required=plan["mustRunCommon"]+plan[{"linux":"mustRunLinux","windows":"mustRunWindows","macos-intel":"mustRunMacosIntel"}[platform]]
    need(len(required)==len(set(required)) and all(sum(n.endswith("::"+s) for n in selected)==1 for s in required),"mandatory integrated native test missing or ambiguous")
    need(not (set(selected)&set(plan["helperOnly"])),"child-only no-op test escaped")
    if "priorSelected" in plan:
        need(set(plan["priorSelected"][platform])<=set(selected),"prior actual native roster lost a test")
        expected=plan["newTestMandatory"]["common"]+plan["newTestMandatory"][platform]
        need(all(sum(n.endswith("::"+x) for n in selected)==1 for x in expected),"new authored native test missing or ambiguous")
    return selected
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
def chunks(names,limit=24000):
    # Windows process command-line limit is 32k UTF-16 units. These full
    # ASCII test names remain exact; groups reuse the SAME compiled image.
    buf=[];size=0
    for n in names:
        need(re.fullmatch(r"[A-Za-z0-9_:]+",n),"invalid test name")
        if buf and size+len(n)+1>limit:yield buf;buf=[];size=0
        buf.append(n);size+=len(n)+1
    if buf:yield buf
def pe_header_imports(path,executable=True):
    """Read-only bounded PE32+ AMD64 normal imports; never load a module."""
    size=path.stat().st_size;need(0<size<=256*1024*1024,"invalid PE image size")
    raw=path.read_bytes();need(len(raw)==size and raw[:2]==b"MZ" and len(raw)>=64,"invalid DOS image")
    def unpack(fmt,offset):
        width=struct.calcsize(fmt);need(0<=offset<=len(raw)-width,"truncated PE field")
        return struct.unpack_from(fmt,raw,offset)
    pe,=unpack("<I",60);need(raw[pe:pe+4]==b"PE\0\0","invalid PE signature")
    machine,nsec,_,_,_,optsize,flags=unpack("<HHIIIHH",pe+4);opt=pe+24
    need(machine==0x8664 and 0<nsec<=96 and optsize>=128 and opt+optsize<=len(raw) and unpack("<H",opt)[0]==0x20b,"wrong native AMD64 PE32+ image")
    subsystem,=unpack("<H",opt+68)
    need((executable and subsystem==3 and not flags&0x2000) or (not executable and flags&0x2000),"wrong libtest console executable or local DLL image")
    directories,=unpack("<I",opt+108);need(directories>=2,"missing PE import data directory")
    imp_rva,imp_size=unpack("<II",opt+120)
    sections=[]
    for i in range(nsec):
        sec=opt+optsize+40*i;virtual_size,va,raw_size,raw_offset=unpack("<IIII",sec+8)
        need(raw_offset+raw_size<=len(raw),"invalid PE section bounds")
        sections.append((va,virtual_size,raw_size,raw_offset))
    def mapped(rva,n):
        hits=[offset+rva-va for va,virt,nraw,offset in sections if va<=rva and rva-va+n<=nraw and rva-va+n<=max(virt,nraw)]
        need(len(hits)==1 and hits[0]+n<=len(raw),"invalid/ambiguous PE import RVA")
        return hits[0]
    imports=[];task_dialog=False
    if imp_rva or imp_size:
        need(imp_rva>0 and 20<=imp_size<=2*1024*1024,"invalid PE import directory")
        for i in range(min(imp_size//20,256)):
            fields=unpack("<IIIII",mapped(imp_rva+i*20,20))
            if not any(fields):break
            name=mapped(fields[3],1);end=raw.find(b"\0",name,name+129)
            need(end>name,"unterminated PE DLL name")
            dll=raw[name:end].decode("ascii").lower()
            need(re.fullmatch(r"[a-z0-9_.-]{1,124}\.dll",dll) is not None and imports.count(dll)<4,"unsafe or excessively repeated PE DLL name")
            imports.append(dll)
            if dll=="comctl32.dll":
                thunk=fields[0] or fields[4];need(thunk>0,"missing exact COMCTL32 import thunk")
                for j in range(4096):
                    entry,=unpack("<Q",mapped(thunk+j*8,8))
                    if not entry:break
                    if entry&(1<<63):continue
                    need(entry<=0xffffffff,"invalid import symbol RVA")
                    sym=mapped(entry+2,1);stop=raw.find(b"\0",sym,sym+257)
                    need(stop>sym,"unterminated import symbol")
                    if raw[sym:stop]==b"TaskDialogIndirect":task_dialog=True
                else:raise ValueError("unterminated COMCTL32 import thunk")
        else:raise ValueError("unterminated PE import directory")
    need(imports or not executable,"native console libtest imports absent")
    delay=unpack("<II",opt+112+13*8) if directories>13 and optsize>=112+14*8 else (0,0)
    return {"machine":"AMD64","format":"PE32+","subsystem":subsystem,"imports":sorted(set(imports)),"importDescriptors":len(imports),"duplicateImports":{n:imports.count(n) for n in sorted(set(imports)) if imports.count(n)>1},"delayImportDirectoryPresent":any(delay),"resourceDirectoryPresent":any(unpack("<II",opt+128)) if directories>2 and optsize>=136 else False,"comctl32TaskDialogIndirect":task_dialog}
def plain_target_dir(target,path):
    need(path.is_absolute() and path.resolve(strict=True)==path and target in path.parents,"redirected/non-target Cargo runtime directory")
    for item in (path,*[x for x in path.parents if x==target or target in x.parents]):
        st=item.lstat();need(item.is_dir() and not item.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400,"aliased Cargo runtime directory")
    return path
def windows_runtime_paths(target,rows):
    # Cargo Book: cargo test adds target debug/deps and target-local
    # rustc-link-search paths from build scripts. Restore only verified local
    # paths, not external SDK, registry, or user paths.
    allowed={"vswhom-sys@0.1.3":"vswhom-sys","webview2-com-sys@0.39.1":"webview2-com-sys","ring@0.17.14":"ring","gitdesktop@0.14.0":"gitdesktop"}
    local={};external=0
    for row in rows:
        if row.get("reason")!="build-script-executed":continue
        package=row["package_id"].rsplit("#",1)[-1]
        for marked in row.get("linked_paths",[]):
            need(type(marked) is str and "=" in marked,"invalid linked path syntax")
            kind,value=marked.split("=",1);path=P(value)
            need(kind in ("native","dependency","crate","all","framework") and path.is_absolute(),"nonabsolute Cargo linked path")
            if target not in path.parents:
                external+=1;continue
            need(kind=="native" and package in allowed and package not in local,"unreviewed or duplicate target-local Cargo linked path")
            out=P(row["out_dir"]);need(target in out.parents,"Cargo OUT_DIR not target-local");parts=out.relative_to(target).parts
            need(len(parts)==4 and parts[:2]==("debug","build") and re.fullmatch(re.escape(allowed[package])+r"-[0-9a-f]{16}",parts[2]) and parts[3]=="out" and path==(out/"x64" if package=="webview2-com-sys@0.39.1" else out),"wrong exact Cargo OUT_DIR linkage")
            plain_target_dir(target,out);plain_target_dir(target,path);local[package]=path
    need(set(local)==set(allowed),"exact reviewed target-local Cargo linked paths missing")
    dirs=[plain_target_dir(target,target/"debug"/"deps"),plain_target_dir(target,target/"debug"),*[local[k] for k in sorted(local)]]
    need(len(dirs)==len(set(dirs)),"duplicate local Cargo runtime directory")
    return dirs,external
def windows_runtime_prepare(exe,proof,env):
    target=(ROOT/"src-tauri"/"target").resolve(strict=True);need(exe.parent==target/"debug"/"deps","wrong exact libtest target directory")
    rows=[json.loads(line) for line in (proof/"cargo-build.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    dirs,external=windows_runtime_paths(target,rows);image=pe_header_imports(exe)
    # Only exact imported, package-local WebView2 loader may appear on this
    # fresh target's runtime path. Never stage arbitrary DLLs or alter globals.
    local={};pending=list(image["imports"]);seen=set()
    while pending:
        dll=pending.pop(0)
        if dll in seen:continue
        seen.add(dll);need(len(seen)<=512,"excessive native DLL closure")
        hits=[]
        for directory in dirs:
            path=directory/dll
            if not path.exists():continue
            st=path.lstat();need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and path.resolve(strict=True)==path and st.st_nlink==1,"aliased DLL candidate")
            need(dll=="webview2loader.dll","unexpected target-local DLL import")
            hits.append(path)
        if hits:
            hashes={file_sha(x) for x in hits};need(len(hashes)==1,"conflicting exact target-local DLL bytes")
            local[dll]=hits[0];pending.extend(pe_header_imports(hits[0],False)["imports"])
    # Keep the existing proven hosted tool PATH used by Git/fixture tests,
    # prepend only the reviewed, canonical target-local Cargo runtime dirs.
    need(env.get("PATH"),"missing existing hosted tool PATH")
    rest=[x for x in env["PATH"].split(os.pathsep) if x and x.casefold() not in {str(d).casefold() for d in dirs}]
    env["PATH"]=os.pathsep.join([*(str(x) for x in dirs),*rest])
    receipt={"imageSha256":file_sha(exe),"image":image,"targetPaths":[x.relative_to(target).as_posix() for x in dirs],"externalPathsExcluded":external,"localDlls":[{"name":n,"sha256":file_sha(p),"bytes":p.stat().st_size,"targetRelative":p.relative_to(target).as_posix()} for n,p in sorted(local.items())],"privateHome":True,"globalPathChanged":False,"targetLocalNormalImportClosureVerified":True,"loaderScope":"normal-import target-local candidates only; no system/delay-load/full loader closure","applicationPackage":False}
    write(proof/"windows-native-launch.json",receipt)
    return target,local,receipt
def windows_exit(code):
    unsigned=code&0xffffffff
    names={0:"success",0xc0000135:"STATUS_DLL_NOT_FOUND",0xc000007b:"STATUS_INVALID_IMAGE_FORMAT",0xc0000142:"STATUS_DLL_INIT_FAILED",0xc0000139:"STATUS_ENTRYPOINT_NOT_FOUND",0xc0000005:"STATUS_ACCESS_VIOLATION"}
    return {"exitCode":code,"unsignedHex":f"0x{unsigned:08x}","category":names.get(unsigned,"other-nonzero")}
def windows_preserve(exe,proof,context):
    # Retain a test-only authenticated binary + the already observed finite
    # local import closure, never app source, profile, environment or secrets.
    target,local,receipt=context;dest=proof.parent/"windows-native-libtest-reuse"
    dest.mkdir()
    files=[]
    for p in (exe,*local.values()):
        rel=p.relative_to(target);out=dest/"target"/rel;out.parent.mkdir(parents=True,exist_ok=True)
        size=p.stat().st_size;need(0<size<=256*1024*1024,"oversized reuse file")
        with p.open("rb") as a,out.open("xb") as b:shutil.copyfileobj(a,b)
        sha=file_sha(p);need(out.stat().st_size==size and file_sha(out)==sha,"reuse copy changed")
        files.append({"path":rel.as_posix(),"sha256":sha,"bytes":size})
    need(sum(f["bytes"] for f in files)<=300*1024*1024,"oversized reuse closure")
    write(dest/"reuse-manifest.json",{"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":json.loads(PLAN.read_text())["productParent"],"platform":"windows","toolchain":"1.98.0","files":files,"launch":receipt,"testOnly":True,"noApplicationPackage":True,"noProvider":True})
# Exact failed preflight producer: complete public source libtest image,
# no product application, no local DLL closure claimed by the producer.
REUSE_WINDOWS={"run":52465384414,"job":162304208686,"source":"51c9e3513a44b873dd179a6dafddf99f4f9e485c","tree":"27c3e3f8e7f39dfc78c5d86c2477381059e6e01a","product":"f7c9e501d2d8cf3caaa3145ad71871f920ef1016","image":"debug/deps/gitdesktop_lib-01f5bed8aa2d7838.exe","imageBytes":114528256,"imageSha256":"8be3cfad81b4a9e191601a16b7b6ad1f4d4ac3ab973281e0a08ebece5fd1d9df","artifact":18121403578,"artifactBytes":33722010,"artifactSha256":"05d3b9329229d0b55099425d59d577f0c39f78379918230ecaa2b6c041609918","rawArtifact":18120723938,"rawBytes":54773,"rawSha256":"0927d12c8508c7de24e1f1617ff661c3da7739c11d14d49f248dfebb3ec328f0"}
# Exact failed loader attempt after direct image reuse. No tests executed.
LOADER_FAILURE={"run":52467742685,"job":162312048033,"source":"99860ce1e9acbc585cd1e9c663c89e6032129f4d","tree":"06ad15f47afb65342806be9f4e6dfb87ad118558","artifact":18122222784,"artifactBytes":18945,"artifactSha256":"36a302ee6fe0aa687c94a5766bfc0b692292b0db81599713136c4610cbc72b8b"}
# Microsoft Common Controls cookbook: the version 6 assembly dependency is
# selected via app.exe.manifest when the PE has no embedded manifest. The
# original image hash remains unchanged. No requestedExecutionLevel, trustInfo,
# other DLL, configuration file, registry setting or elevation is installed.
SXS_MANIFEST=(b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
 b'<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">\n'
 b'  <assemblyIdentity type="win32" name="GitEverything.OfflineLibtest" version="1.0.0.0" processorArchitecture="amd64"/>\n'
 b'  <dependency><dependentAssembly>\n'
 b'    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/>\n'
 b'  </dependentAssembly></dependency>\n</assembly>\n')
SXS_SHA="9b815a8d4c30691d765464bb05d7f420bb469cb9cfcca8973832996eeab17b65"
LOADER_NAMES=["plugin-integrated-native-proof/"+x for x in ("native-image.json","native-listed.txt","native-listed.stderr","native-toolchain-discovery.json","reuse-producer.json","windows-native-launch.json","windows-native-list-status.json")]+["plugin-integrated-native-scope.json"]
def verify_loader_failure(z):
    p=REUSE_WINDOWS;f=LOADER_FAILURE;pref="plugin-integrated-native-proof/"
    status=json.loads(z.read(pref+"windows-native-list-status.json"));image=json.loads(z.read(pref+"native-image.json"));scope=json.loads(z.read("plugin-integrated-native-scope.json"));launch=json.loads(z.read(pref+"windows-native-launch.json"));producer=json.loads(z.read(pref+"reuse-producer.json"))
    need(status=={"category":"STATUS_ENTRYPOINT_NOT_FOUND","exitCode":3221225785,"imageSha256":p["imageSha256"],"stderrBytes":0,"stdoutBytes":0,"unsignedHex":"0xc0000139"} and z.read(pref+"native-listed.txt")==z.read(pref+"native-listed.stderr")==b"","wrong actual prior loader failure")
    need(image=={"applicationPackage":False,"bytes":p["imageBytes"],"cargoCompile":False,"name":P(p["image"]).name,"reusedImageOnly":True,"scope":"compiled libtest only","sha256":p["imageSha256"]} and scope["sourceSha"]==f["source"] and scope["sourceTree"]==f["tree"] and scope["integratedParent"]==p["product"] and scope["cargoCompile"] is False,"wrong actual prior loader source/image")
    need(producer=={"producer":p,"imageAuthenticated":True,"artifactCRC":True,"rawArtifactCRC":True,"imageOnly":True,"appPackage":False,"cargoCompile":False} and launch["imageSha256"]==p["imageSha256"] and launch["localDlls"]==[] and len(launch["systemDllPresence"])==16 and all(x["present"] is True for x in launch["systemDllPresence"]) and len(launch["apiSetContracts"])==7 and launch["cargoCompile"] is False,"wrong previous actual image reuse receipt")
    return status

def exact_manifest(exe):
    import xml.etree.ElementTree as ET
    need(hashlib.sha256(SXS_MANIFEST).hexdigest()==SXS_SHA,"manifest literal drift")
    ns="{urn:schemas-microsoft-com:asm.v1}";root=ET.fromstring(SXS_MANIFEST)
    need(root.tag==ns+"assembly" and root.attrib=={"manifestVersion":"1.0"} and [x.tag for x in root]==[ns+"assemblyIdentity",ns+"dependency"],"unexpected manifest authority")
    dep=root[1];need(not dep.attrib and len(dep)==1 and dep[0].tag==ns+"dependentAssembly" and not dep[0].attrib and len(dep[0])==1 and dep[0][0].tag==ns+"assemblyIdentity","wrong exact manifest dependency")
    need(root[0].attrib=={"type":"win32","name":"GitEverything.OfflineLibtest","version":"1.0.0.0","processorArchitecture":"amd64"} and dep[0][0].attrib=={"type":"win32","name":"Microsoft.Windows.Common-Controls","version":"6.0.0.0","processorArchitecture":"amd64","publicKeyToken":"6595b64144ccf1df","language":"*"} and not list(root[0]) and not list(dep[0][0]),"unexpected manifest assembly")
    manifest=exe.with_name(exe.name+".manifest")
    with manifest.open("xb") as out:out.write(SXS_MANIFEST)
    plain_reuse_file(manifest);need(file_sha(manifest)==SXS_SHA and manifest.read_bytes()==SXS_MANIFEST,"manifest bytes changed")
    return manifest

def sxs_readonly_probe(exe,manifest,proof):
    # The documented CreateActCtxW accepts the exact sibling manifest path.
    # This qualifies the XML context, not the executable loader discovery.
    # QueryActCtxW reads the returned context, never activate it,
    # load COMCTL32, modify machine registry, or alter process-wide policy.
    from ctypes import wintypes as w
    class Act(ctypes.Structure):
        _fields_=[("cbSize",w.ULONG),("dwFlags",w.DWORD),("lpSource",w.LPCWSTR),("wProcessorArchitecture",w.USHORT),("wLangId",w.USHORT),("lpAssemblyDirectory",w.LPCWSTR),("lpResourceName",w.LPCWSTR),("lpApplicationName",w.LPCWSTR),("hModule",w.HMODULE)]
    class Detail(ctypes.Structure):
        _fields_=[(n,w.DWORD) for n in ("flags","format","count","rootPathType","rootPathChars","configPathType","configPathChars","appDirPathType","appDirPathChars")]+[(n,ctypes.c_void_p) for n in ("rootPath","configPath","appDirPath")]
    dll=ctypes.WinDLL("kernel32",use_last_error=True)
    create=dll.CreateActCtxW;create.argtypes=[ctypes.POINTER(Act)];create.restype=w.HANDLE
    release=dll.ReleaseActCtx;release.argtypes=[w.HANDLE];release.restype=None
    query=dll.QueryActCtxW;query.argtypes=[w.DWORD,w.HANDLE,ctypes.c_void_p,w.ULONG,ctypes.c_void_p,ctypes.c_size_t,ctypes.POINTER(ctypes.c_size_t)];query.restype=w.BOOL
    obj=Act();obj.cbSize=ctypes.sizeof(obj);obj.lpSource=str(manifest)
    handle=create(ctypes.byref(obj));invalid=ctypes.c_void_p(-1).value
    result={"manifestSha256":SXS_SHA,"sameNameSibling":manifest.name==exe.name+".manifest","imageSha256":file_sha(exe),"assemblyDependency":"Microsoft.Windows.Common-Controls/6.0.0.0/amd64","probeInput":"exact-sibling-manifest-path","exeLoaderDiscoveryNotYetVerified":True,"createActCtx":False,"queryActCtx":False,"activated":False,"globalChanged":False,"loaderSuccessNotYetVerified":True}
    try:
        result["createActCtx"]=handle not in (None,0,invalid)
        if not result["createActCtx"]:result["winError"]=ctypes.get_last_error();raise ValueError("cannot create exact PE activation context")
        b=ctypes.create_string_buffer(65536);written=ctypes.c_size_t()
        ok=query(0,handle,None,2,b,len(b),ctypes.byref(written))
        if not ok:result["winError"]=ctypes.get_last_error();raise ValueError("cannot query exact PE activation context")
        need(ctypes.sizeof(Detail)<=written.value<=len(b),"invalid activation context buffer")
        q=Detail.from_buffer(b);base=ctypes.addressof(b)
        need(q.rootPath and 0<q.rootPathChars<=4096 and base<=q.rootPath and q.rootPath+2*q.rootPathChars<=base+written.value,"invalid activation root manifest pointer")
        root=ctypes.wstring_at(q.rootPath,q.rootPathChars)
        result.update(queryActCtx=True,assemblyCount=q.count,rootManifestExact=P(root).resolve(strict=True)==manifest)
        need(result["rootManifestExact"] and 2<=q.count<=16,"queried context is not exact sibling manifest dependency scope")
    finally:
        if handle not in (None,0,invalid):release(handle)
        write(proof/"windows-sxs-context.json",result)
    need(file_sha(exe)==REUSE_WINDOWS["imageSha256"] and file_sha(manifest)==SXS_SHA,"image or manifest changed during SxS probe")
    return result

WINDOWS_SYSTEM_IMPORTS=["advapi32.dll","api-ms-win-core-synch-l1-2-0.dll","api-ms-win-crt-heap-l1-1-0.dll","api-ms-win-crt-locale-l1-1-0.dll","api-ms-win-crt-math-l1-1-0.dll","api-ms-win-crt-runtime-l1-1-0.dll","api-ms-win-crt-stdio-l1-1-0.dll","api-ms-win-crt-string-l1-1-0.dll","bcrypt.dll","bcryptprimitives.dll","combase.dll","comctl32.dll","dwmapi.dll","gdi32.dll","imm32.dll","kernel32.dll","ntdll.dll","ole32.dll","oleaut32.dll","shell32.dll","user32.dll","userenv.dll","ws2_32.dll"]
def exact_reuse_pe(image):
    need(image=={"machine":"AMD64","format":"PE32+","subsystem":3,"imports":WINDOWS_SYSTEM_IMPORTS,"importDescriptors":24,"duplicateImports":{"kernel32.dll":2},"delayImportDirectoryPresent":False,"resourceDirectoryPresent":False,"comctl32TaskDialogIndirect":True},"actual reused image import identity drift")
def plain_reuse_file(path):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1 and path.resolve(strict=True)==path,"aliased reused image or receipt")
def reuse_root(path):
    temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(path==temp/"windows-native-reuse-input" and temp.is_dir(),"wrong isolated reuse root")
    return temp
def fetch_archive(a,out,size,sha):
    need(type(a) is int and a in (REUSE_WINDOWS["artifact"],REUSE_WINDOWS["rawArtifact"],LOADER_FAILURE["artifact"]) and 0<size<=40*1024*1024,"wrong bounded exact source artifact")
    with out.open("xb") as file:
        proc=subprocess.run(["gh","api","--method","GET",f"repos/flowforever/GitEverything/actions/artifacts/{a}/zip"],stdout=file,stderr=subprocess.PIPE,timeout=180,check=False)
    need(proc.returncode==0 and out.stat().st_size==size and file_sha(out)==sha,"exact artifact bytes differ or download failed")
def checked_zip(path,names,limit):
    z=zipfile.ZipFile(path);info=z.infolist()
    need(len(info)==len(names)==len(set(z.namelist())) and set(z.namelist())==set(names) and all(not x.is_dir() and (x.external_attr>>16)&0o170000 not in (0o120000,0o060000,0o010000) for x in info) and sum(x.file_size for x in info)<=limit and z.testzip() is None,"wrong bounded exact ZIP members or CRC")
    return z
def verify_producer_reuse(z,rawz):
    p=REUSE_WINDOWS;m=json.loads(z.read("reuse-manifest.json"))
    need(m=={"sourceSha":p["source"],"sourceTree":p["tree"],"productParent":p["product"],"platform":"windows","toolchain":"1.98.0","files":[{"path":p["image"],"sha256":p["imageSha256"],"bytes":p["imageBytes"]}],"launch":{"applicationPackage":False,"category":"ValueError","imageSha256":p["imageSha256"],"loaderScope":"normal-import target-local candidates only; no system/delay-load/full loader closure","targetLocalNormalImportClosureVerified":False},"testOnly":True,"noApplicationPackage":True,"noProvider":True},"wrong exact image-only producer manifest")
    pref="plugin-integrated-native-proof/"
    image=json.loads(rawz.read(pref+"native-image.json"));tool=json.loads(rawz.read(pref+"native-toolchain-discovery.json"))
    scope=json.loads(rawz.read("plugin-integrated-native-scope.json"));failure=json.loads(rawz.read(pref+"windows-native-launch-failure.json"))
    need(image=={"applicationPackage":False,"bytes":p["imageBytes"],"name":P(p["image"]).name,"scope":"compiled libtest only","sha256":p["imageSha256"]} and failure==m["launch"] and tool["host"]=="x86_64-pc-windows-msvc" and tool["release"]=="1.98.0" and tool["privateHome"] is True and tool["productBuild"] is False and scope["sourceSha"]==p["source"] and scope["sourceTree"]==p["tree"] and scope["integratedParent"]==p["product"] and scope["fullSourceGate"] is False,"wrong actual prior libtest image/source/host evidence")
    return m,tool
def reuse_fetch(path):
    need(sys.platform=="win32" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REF")=="refs/heads/test/plugin-integrated-native-windows-manifest-reuse" and os.environ.get("GITHUB_SHA")==os.environ.get("EXPECTED_SHA") and os.environ.get("GH_TOKEN"),"wrong exact hosted reuse fetch scope")
    reuse_root(path);path.mkdir();p=REUSE_WINDOWS
    archive=path/"image.zip";raw=path/"raw.zip";loader=path/"loader-failure.zip"
    fetch_archive(p["artifact"],archive,p["artifactBytes"],p["artifactSha256"]);fetch_archive(p["rawArtifact"],raw,p["rawBytes"],p["rawSha256"]);fetch_archive(LOADER_FAILURE["artifact"],loader,LOADER_FAILURE["artifactBytes"],LOADER_FAILURE["artifactSha256"])
    with checked_zip(loader,LOADER_NAMES,256*1024) as old:verify_loader_failure(old)
    prefix="plugin-integrated-native-proof/"
    raw_names=[prefix+x for x in ("cargo-build.jsonl","cargo-build.stderr","native-image.json","native-toolchain-discovery.json","windows-native-launch-failure.json")]+["plugin-integrated-native-rust.txt","plugin-integrated-native-scope.json"]
    with checked_zip(archive,["reuse-manifest.json","target/"+p["image"]],p["imageBytes"]+8192) as z,checked_zip(raw,raw_names,2*1024*1024) as rawz:
        manifest,tool=verify_producer_reuse(z,rawz)
        info=z.getinfo("target/"+p["image"]);need(info.file_size==p["imageBytes"],"wrong exact image member size")
        exe=path/"target"/p["image"];exe.parent.mkdir(parents=True)
        with z.open(info) as src,exe.open("xb") as out:shutil.copyfileobj(src,out)
        plain_reuse_file(exe);need(exe.stat().st_size==p["imageBytes"] and file_sha(exe)==p["imageSha256"],"exact reused image bytes differ")
        exact_reuse_pe(pe_header_imports(exe))
        write(path/"reuse-manifest.json",manifest);write(path/"native-toolchain-discovery.json",tool)
    write(path/"reuse-fetch-receipt.json",{"producer":p,"imageAuthenticated":True,"artifactCRC":True,"rawArtifactCRC":True,"imageOnly":True,"appPackage":False,"cargoCompile":False})
def windows_reuse_prepare(path,proof,env):
    reuse_root(path);p=REUSE_WINDOWS
    need(not os.environ.get("GH_TOKEN"),"token must not be present in reused execution step")
    for name in ("reuse-fetch-receipt.json","reuse-manifest.json","native-toolchain-discovery.json","image.zip","raw.zip","loader-failure.zip",p["image"]):
        if name==p["image"]:continue
        plain_reuse_file(path/name)
    receipt=json.loads((path/"reuse-fetch-receipt.json").read_text())
    need(receipt=={"producer":p,"imageAuthenticated":True,"artifactCRC":True,"rawArtifactCRC":True,"imageOnly":True,"appPackage":False,"cargoCompile":False},"untrusted reuse fetch receipt")
    # Exact authenticated archives still held; recheck local bytes before use.
    need(file_sha(path/"image.zip")==p["artifactSha256"] and file_sha(path/"raw.zip")==p["rawSha256"] and file_sha(path/"loader-failure.zip")==LOADER_FAILURE["artifactSha256"],"reused source archives changed")
    with checked_zip(path/"loader-failure.zip",LOADER_NAMES,256*1024) as old:prior_status=verify_loader_failure(old)
    exe=path/"target"/p["image"];plain_reuse_file(exe)
    need(exe.stat().st_size==p["imageBytes"] and file_sha(exe)==p["imageSha256"],"reused image changed")
    image=pe_header_imports(exe);exact_reuse_pe(image)
    target=(path/"target").resolve(strict=True)
    dirs=[plain_target_dir(target,exe.parent),plain_target_dir(target,target/"debug")]
    need(set(exe.parent.iterdir())=={exe} and set((target/"debug").iterdir())=={exe.parent},"unexpected local runtime module beside reused image")
    # Read-only actual standard system directory. API-set names are contracts,
    # not necessarily physical files; no complete system or loader claim.
    buf=ctypes.create_unicode_buffer(32768);fn=ctypes.WinDLL("kernel32",use_last_error=True).GetSystemDirectoryW
    fn.argtypes=[ctypes.c_wchar_p,ctypes.c_uint];fn.restype=ctypes.c_uint
    n=fn(buf,len(buf));need(0<n<len(buf),"actual system directory unavailable")
    system=P(buf.value).resolve(strict=True);need(system==P(env.get("SystemRoot",env.get("SYSTEMROOT",""))).resolve(strict=True)/"System32","unexpected Windows system directory")
    api_sets=[x for x in image["imports"] if x.startswith("api-ms-win-")]
    local_system=[{"name":x,"present":(system/x).is_file()} for x in image["imports"] if x not in api_sets]
    # Only exact isolated empty target dirs plus existing hosted tools PATH.
    rest=[x for x in env["PATH"].split(os.pathsep) if x and x.casefold() not in {str(d).casefold() for d in dirs}]
    env["PATH"]=os.pathsep.join([*(str(x) for x in dirs),*rest])
    write(proof/"windows-native-launch.json",{"imageSha256":p["imageSha256"],"image":image,"targetPaths":[x.relative_to(target).as_posix() for x in dirs],"localDlls":[],"systemDllPresence":local_system,"apiSetContracts":api_sets,"privateHome":True,"globalPathChanged":False,"targetLocalNormalImportClosureVerified":True,"loaderScope":"normal-import target-local candidates only; no system/delay-load/full loader closure","applicationPackage":False,"reusedImageOnly":True,"cargoCompile":False})
    write(proof/"reuse-producer.json",receipt)
    write(proof/"native-toolchain-discovery.json",json.loads((path/"native-toolchain-discovery.json").read_text()))
    need(all(x["present"] for x in local_system),"one or more normal-import system DLL files absent")
    manifest=exact_manifest(exe);need(set(exe.parent.iterdir())=={exe,manifest},"foreign runtime module beside exact manifest")
    sxs_readonly_probe(exe,manifest,proof)
    write(proof/"previous-loader-failure.json",{"prior":LOADER_FAILURE,"status":prior_status,"sameImage":True,"manifestSha256":SXS_SHA,"noCompile":True})
    return exe
def native(platform,proof,reuse):
    plan=json.loads(PLAN.read_text());need(platform=="windows" and plan["nativePlatforms"]==["windows"] and plan["reuseWindows"]==REUSE_WINDOWS and plan["priorLoaderFailure"]==LOADER_FAILURE and plan["externalManifestSha256"]==SXS_SHA,"wrong exact Windows image reuse scope")
    proof.mkdir(mode=0o700)
    private=proof.parent/"private-plugin-native-windows";private.mkdir(mode=0o700)
    env=private_env(private)
    exe=windows_reuse_prepare(reuse,proof,env);digest=file_sha(exe);manifest=exe.with_name(exe.name+".manifest")
    def unchanged():
        plain_reuse_file(exe);plain_reuse_file(manifest);need(file_sha(exe)==digest==REUSE_WINDOWS["imageSha256"] and file_sha(manifest)==SXS_SHA and set(exe.parent.iterdir())=={exe,manifest},"exact image/manifest changed")
    unchanged()
    write(proof/"native-image.json",{"name":exe.name,"bytes":exe.stat().st_size,"sha256":digest,"scope":"compiled libtest only","applicationPackage":False,"reusedImageOnly":True,"cargoCompile":False})
    listing=proof/"native-listed.txt";stderr=proof/"native-listed.stderr"
    try:
        code=execute([exe,"--list","--format","terse"],listing,stderr,env,timeout=40)
        unchanged()
        write(proof/"windows-native-list-status.json",{**windows_exit(code),"stdoutBytes":listing.stat().st_size,"stderrBytes":stderr.stat().st_size,"imageSha256":digest})
        need(code==0,"native libtest list failed")
        names=list_roster(listing.read_text(encoding="utf-8"));selected=select(plan,names,platform,review_static_names())
    except (ValueError,OSError,subprocess.TimeoutExpired) as exc:
        if not (proof/"windows-native-list-status.json").exists():write(proof/"windows-native-list-status.json",{"category":type(exc).__name__,"winError":getattr(exc,"winerror",None),"imageSha256":digest})
        raise
    write(proof/"native-roster.json",{"platform":platform,"compiledTotal":len(names),"selected":selected,"excludedHelperEntries":[n for n in names if n in plan["helperOnly"]],"actualApplicationLaunch":False,"installedWorkerLaunch":False,"externalProvider":False})
    special_name="extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps"
    probe_name="extensions::confinement_probe::linux::tests::actual_query_preserves_current_thread_security_observation"
    special=[x for x in selected if x in {special_name,probe_name}]
    ordinary=[x for x in selected if x not in special]
    groups=[];failures=[];capability=None
    for idx,group in enumerate([*chunks(ordinary),*([x] for x in special)],1):
        is_special=len(group)==1 and group[0] in special
        out=proof/("native-tests-%02d.log"%idx);err=proof/("native-tests-%02d.stderr"%idx)
        args=[exe,"--exact","--test-threads=1",*(["--nocapture"] if is_special else []),*group]
        unchanged()
        try:
            code=execute(args,out,err,env,timeout=1000);text=out.read_text(encoding="utf-8")
            receipt=parse_results(text,group,is_special);need(code==0,"native libtest exit failed")
            if group==[special_name]:
                applied=text.count("GE_CONFINEMENT_FIXTURE_APPLIED landlock_tsync=true seccomp_tsync=true")==1 and "exact_child_killed_reaped=true; production_sandbox=false" in text
                blocked=text.count("GE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false")==1
                need(applied!=blocked,"ambiguous synthetic confinement capability receipt")
                capability="synthetic-only" if applied else "unavailable"
            if group==[probe_name]:need(text.count("CONFINEMENT_PROBE_DENIED ")==1 and "enforcement=false" in text,"missing actual fail-closed capability observation")
            groups.append({"testNames":group,"receipt":receipt,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
        except (ValueError,subprocess.TimeoutExpired) as exc:
            failures.append({"testNames":group,"error":str(exc)})
    unchanged()
    write(proof/"native-result.json",{"platform":platform,"sourceSha":os.environ["GITHUB_SHA"],"selectedCount":len(selected),"passedCount":sum(r["receipt"]["passed"] for r in groups),"groups":groups,"failures":failures,"syntheticConfinement":capability,"installedWorkerLaunch":False,"providerLaunch":False,"appPackage":False,"productionCapabilityAdmitted":False,"reusedImageOnly":True,"cargoCompile":False})
    success=not failures and sum(r["receipt"]["passed"] for r in groups)==len(selected)
    need(success,"native compiled-test run has failures or missing executed tests")
def kernel_abi():
    need(sys.platform=="linux" and host_platform.machine().lower() in ("x86_64","amd64","aarch64","arm64"),"wrong actual Linux kernel runner")
    libc=ctypes.CDLL(None,use_errno=True);call=libc.syscall;call.restype=ctypes.c_long
    ctypes.set_errno(0)
    abi=call(ctypes.c_long(444),ctypes.c_void_p(),ctypes.c_size_t(0),ctypes.c_uint(1))
    return {"actualLandlockAbi":int(abi),"queryErrno":ctypes.get_errno() if abi<0 else 0,"requiredAbi":6}
def parse_kernel(text,name,abi):
    # The actual ignored test launches one exact same-image child with
    # --ignored; BOTH parent and child report a single successful test.
    summaries=re.findall(r"(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$",text)
    matches=re.findall(r"(?m)^test "+re.escape(name)+r" \.\.\.",text)
    need(abi["actualLandlockAbi"]>=6 and len(summaries)==2 and all(x[:5]==("ok","1","0","0","0") for x in summaries) and len(matches)==2,"actual Linux kernel bootstrap unavailable or nested test receipt failed")
    return {"passed":1,"childActualPassed":1,"actualLandlockAbi":abi["actualLandlockAbi"],"ignoredByDefault":True,"explicitIgnoredInvocation":True,"productionAuthority":False}
def mac_xpc(proof,plan,cargo_cache_path):
    script=ROOT/plan["workerMacXpcScript"];need(script.is_file() and not script.is_symlink() and script.resolve(strict=True)==script,"wrong exact Mac XPC compile-check source")
    # Exact existing helper script owns its fresh scratch target and compiles
    # the distinct release staticlib for clang ABI linking; never launch or
    # sign the linked helper. Generic Mac libtest excludes its one FFI case.
    build=proof.parent/"private-plugin-worker-xpc-build";build.mkdir(mode=0o700)
    env,cargo=build_env(build,proof/"macos-xpc-toolchain-discovery.json",cargo_cache_path);env.update({k:os.environ[k] for k in ("GITHUB_ACTIONS","RUNNER_ENVIRONMENT","RUNNER_TEMP")})
    need(shutil.which("cargo",path=env["PATH"])==cargo[0],"exact XPC cargo path differs")
    env["CARGO_BUILD_JOBS"]="2";env.pop("CARGO_PROFILE_DEV_DEBUG",None)
    out=proof/"macos-xpc-build-check.log";err=proof/"macos-xpc-build-check.stderr"
    code=execute(["/bin/bash",script],out,err,env,timeout=5000)
    raw=out.read_text(encoding="utf-8")
    receipt=parse_results(raw,[plan["workerMacXpcTest"]])
    need(code==0 and raw.count("macOS Worker XPC source/ABI link checks completed (synthetic only; no launch/signing/physical claim)")==1,"actual Mac source/ABI link check failed")
    return {"testNames":[plan["workerMacXpcTest"]],"receipt":receipt,"scriptSha256":file_sha(script),"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err),"releaseStaticLibraryAndUnsignedHelperLinked":True,"installedOrLaunched":False,"productionAuthority":False}
def empty_worker_listing(text,target,platform):
    empty=not text.strip() or re.fullmatch(r"\s*0 tests, 0 benchmarks\s*",text) is not None
    if not empty:return False
    # Rust terse listing emits zero bytes for a zero-test binary. The exact
    # standalone main target has only a Linux-cfg bootstrap test module;
    # on Mac/Windows the compiled main libtest has no applicable tests.
    need(target=="ge-plugin-host" and platform in ("windows","macos-intel"),"unexpected empty standalone Worker test target")
    main=(ROOT/"plugin-host/src/main.rs").read_text()
    need(re.search(r'#\[cfg\(target_os="linux"\)\]\s*#\[allow\(unsafe_code\)\]\s*mod linux_bootstrap;',main) and not re.search(r'#\[(?:tokio::)?test',main),"source does not prove platform-empty Worker main target")
    return True
def worker(platform,proof):
    plan=json.loads(PLAN.read_text());need(plan["runWorkerSynthetic"] is True and platform in plan["workerPlatforms"],"standalone synthetic worker tests not authorized")
    proof.mkdir(mode=0o700)
    private=proof.parent/"private-plugin-worker";private.mkdir(mode=0o700);env=private_env(private)
    target=(ROOT/"plugin-host"/"target").resolve()
    private_build=proof.parent/"private-plugin-worker-build";private_build.mkdir(mode=0o700)
    cargo_env,cargo=build_env(private_build,proof/"worker-toolchain-discovery.json");cargo_env["CARGO_TARGET_DIR"]=str(target)
    args=[*cargo,"test","--locked","--manifest-path","plugin-host/Cargo.toml","--tests","--no-run","--jobs","2","--message-format=json"]
    out=proof/"worker-build.jsonl";err=proof/"worker-build.stderr"
    need(execute(args,out,err,cargo_env,timeout=5000)==0,"standalone synthetic Worker test compile failed")
    tests=[];runtime=[];finished=[]
    for line in out.read_text(encoding="utf-8").splitlines():
        if not line.strip():continue
        j=json.loads(line)
        if j.get("reason")=="build-finished":finished.append(j.get("success"))
        if j.get("reason")!="compiler-artifact" or not j.get("executable"):continue
        name=j.get("target",{}).get("name","");exe=P(j["executable"])
        need(exe.resolve(strict=True)==exe and exe.is_file() and not exe.is_symlink() and target in exe.parents,"wrong exact Worker compiled executable path")
        if j.get("profile",{}).get("test") is True:tests.append((name,exe))
        elif name=="ge-plugin-host":runtime.append(exe)
    need(finished==[True] and len(runtime)==1 and len(tests)>=2 and len({p for _,p in tests})==len(tests),"wrong actual standalone Worker test/runtime image roster")
    worker_exe=runtime[0];worker_sha=file_sha(worker_exe);receipts=[];failures=[];all_names=[];kernel_seen=0;xpc_seen=0;empty_targets=[]
    kernel=plan["workerKernelIgnored"];xpc=plan["workerMacXpcTest"]
    for idx,(target_name,exe) in enumerate(tests,1):
        pre=file_sha(exe);listing=proof/("worker-%02d-list.txt"%idx)
        need(execute([exe,"--list","--format","terse"],listing,proof/("worker-%02d-list.stderr"%idx),env,timeout=40)==0,"standalone Worker libtest list failed")
        text=listing.read_text(encoding="utf-8")
        if empty_worker_listing(text,target_name,platform):
            empty_targets.append({"target":target_name,"testImageSha256":pre,"listingSha256":file_sha(listing),"sourceCfgProved":True});continue
        names=list_roster(text);all_names.extend(names)
        if kernel in names:kernel_seen+=1
        if xpc in names:xpc_seen+=1
        need((kernel not in names or platform=="linux") and (xpc not in names or platform=="macos-intel"),"foreign platform Worker test")
        ordinary=[n for n in names if n not in (kernel,xpc)]
        if ordinary:
            out=proof/("worker-%02d-tests.log"%idx);err=proof/("worker-%02d-tests.stderr"%idx)
            try:
                code=execute([exe,"--exact","--test-threads=1",*ordinary],out,err,env,timeout=1000)
                receipt=parse_results(out.read_text(encoding="utf-8"),ordinary);need(code==0,"Worker synthetic libtest exit failed")
                receipts.append({"target":target_name,"testNames":ordinary,"receipt":receipt,"testImageSha256":pre,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
            except (ValueError,subprocess.TimeoutExpired) as exc:failures.append({"target":target_name,"testNames":ordinary,"error":str(exc)})
        if kernel in names:
            out=proof/"linux-kernel-bootstrap.log";err=proof/"linux-kernel-bootstrap.stderr";abi=kernel_abi();write(proof/"linux-kernel-capability.json",abi)
            try:
                code=execute([exe,"--exact",kernel,"--ignored","--nocapture","--test-threads=1"],out,err,env,timeout=180)
                receipt=parse_kernel(out.read_text(encoding="utf-8"),kernel,abi);need(code==0,"actual ignored kernel bootstrap failed")
                receipts.append({"target":target_name,"testNames":[kernel],"receipt":receipt,"testImageSha256":pre,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
            except (ValueError,subprocess.TimeoutExpired) as exc:failures.append({"target":target_name,"testNames":[kernel],"error":str(exc),"actualKernel":abi})
        need(file_sha(exe)==pre and file_sha(worker_exe)==worker_sha,"standalone synthetic test/worker bytes changed")
    need(kernel_seen==(1 if platform=="linux" else 0) and xpc_seen==(1 if platform=="macos-intel" else 0) and len(empty_targets)==(0 if platform=="linux" else 1),"missing exact required platform-specific Worker roster")
    if platform=="macos-intel":
        try:receipts.append(mac_xpc(proof,plan,cargo_env["CARGO_HOME"]))
        except (ValueError,subprocess.TimeoutExpired) as exc:failures.append({"testNames":[xpc],"error":str(exc)})
    seen=[n for g in receipts for n in g["testNames"]]
    need(len(set(all_names))==len(all_names) and len(set(seen))==len(seen),"duplicate actual standalone Worker test identity")
    if not any("real_component_echo_executes_exact_input_and_abi" in row["testNames"] for row in receipts):
        failures.append({"error":"actual synthetic host integration roster absent"})
    write(proof/"worker-result.json",{"sourceSha":os.environ["GITHUB_SHA"],"platform":platform,"actualStandaloneWorkerSha256":worker_sha,"groups":receipts,"compiledTestNames":all_names,"emptyPlatformTargets":empty_targets,"passedCount":len(seen),"failures":failures,"scope":"synthetic local Worker lib/integration tests and platform-specific kernel/ABI checks only","installedWorkerLaunch":False,"providerLaunch":False,"productionCapabilityAdmitted":False})
    need(not failures and set(seen)==set(all_names),"standalone synthetic Worker tests failed or incomplete")
def frontend_receipt(plan,proof):
    component=json.loads((proof/"component-tests.json").read_text())
    need(component.get("success") is True and component["numTotalTests"]==component["numPassedTests"]>=6009 and component["numTotalTestSuites"]==component["numPassedTestSuites"]>=1274 and all(component[x]==0 for x in ("numFailedTests","numPendingTests","numTodoTests","numFailedTestSuites","numPendingTestSuites")),"full component test result incomplete or lost prior coverage")
    need(all(x.get("status")=="passed" and isinstance(x.get("assertionResults"),list) and x["assertionResults"] for x in component["testResults"]),"failed or empty frontend test file")
    names=[P(x["name"]).as_posix() for x in component["testResults"]]
    need(len(names)==len(set(names)) and all(sum(n.endswith("/"+f) for n in names)==1 for f in plan["changedFrontendTests"]),"authored frontend test file absent or ambiguous")
    def tap(path,minimum):
        text=path.read_text()
        summary={k:int(v) for k,v in re.findall(r"(?m)^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$",text)}
        need(set(summary)=={"tests","pass","fail","cancelled","skipped","todo"} and summary["tests"]==summary["pass"]>=minimum and all(summary[k]==0 for k in ("fail","cancelled","skipped","todo")),"incomplete SDK/packaging TAP tests")
        return summary["tests"]
    sdk=tap(proof/"sdk-tests.log",102);config=tap(proof/"packaging-config-tests.log",plan["packagingExpected"]["nodeConfig"])
    pol=(proof/"packaging-policy-tests.log").read_text()
    counts=[int(x) for x in re.findall(r"(?m)^Ran (\d+) tests? in ",pol)]
    need(counts==plan["packagingExpected"]["pythonPolicy"] and len(re.findall(r"(?m)^OK$",pol))==3,"missing packaging policy suites or skipped tests")
    exits=json.loads((proof/"actual-exits.json").read_text())
    need(set(exits)=={"sdkExit","componentExit","appTypeExit","testTypeExit","sdkTypeExit","packagingConfigExit","packagingPolicyExit"} and all(x==0 for x in exits.values()),"frontend and packaging actual exit failure")
    return {"componentPassed":component["numPassedTests"],"componentSuitesPassed":component["numPassedTestSuites"],"sdkPassed":sdk,"packagingConfigPassed":config,"packagingPolicyPassed":sum(counts),"changedFrontendTests":plan["changedFrontendTests"],"actualExits":exits,"applicationPackage":False,"providerLaunch":False}
def main():
    if sys.argv[1:2]==["reuse-fetch"]:
        need(len(sys.argv)==3,"exact Windows image fetch invocation required");reuse_fetch(P(sys.argv[2]).resolve())
    elif sys.argv[1:2]==["native-reuse"]:
        need(len(sys.argv)==5 and sys.argv[2]=="windows","exact Windows image test invocation required")
        native("windows",P(sys.argv[3]).resolve(),P(sys.argv[4]).resolve())
    else:
        raise ValueError("only exact authenticated Windows image reuse authorized; no native compilation/frontend/Worker")
if __name__=="__main__":main()
