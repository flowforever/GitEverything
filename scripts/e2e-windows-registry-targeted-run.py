#!/usr/bin/env python3
"""Compile once only for exact changed Windows registry code and run seven selected libtests.
No app, installed Worker, provider, packaging, or unrelated test execution."""
import ctypes,importlib.util,hashlib,json,os,pathlib,re,shutil,struct,subprocess,sys
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
MAX_LOG=120_000_000
OLD_PREFIX="extensions::registry::passive_slots::tests::"
NEW_PREFIX="extensions::registry::windows_commit::tests::"
OLD_TESTS=tuple(OLD_PREFIX+x for x in (
 "passive_slot_downgrade_isolated_legacy_unchanged_and_no_persisted_enable",
 "passive_slot_older_writer_duplicate_conflict_visible_and_exact_remove",
 "passive_slot_update_in_namespace_atomic_no_transfer_and_no_inherited_enable"))
NEW_TESTS=tuple(NEW_PREFIX+x for x in (
 "windows_classic_registry_replace_observation",
 "windows_posix_commit_retains_old_held_identity_and_bytes",
 "windows_posix_commit_unsupported_preserves_exact_old_image",
 "windows_posix_commit_rejects_replaced_target_before_rename"))
TESTS=OLD_TESTS+NEW_TESTS
PRODUCT_LOCK_SHA="5b4b11cdeeec56e010d73009ba7ac60b4b653ebfc9012d3eff918efdceb6a800"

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

def cargo_cache(private,original):
    # CARGO_HOME is a registry/git dependency cache, not the Rustup
    # toolchain. Fresh hosted Mac images may legitimately have no .cargo.
    candidate=P(original.get("CARGO_HOME") or (P(original["HOME"])/".cargo"))
    if candidate.is_absolute() and candidate.is_dir() and not candidate.is_symlink() and not any((candidate/n).exists() for n in ("credentials","credentials.toml","config","config.toml")):
        return candidate.resolve(strict=True),"existing-hosted-cache"
    fresh=private/"cargo-cache";fresh.mkdir(mode=0o700)
    return fresh.resolve(strict=True),"fresh-private-cache"

def execute(args,out,err,env=None,timeout=3600):
    # Evidence file creation is exclusive, one run only. No shell expansion.
    with out.open("xb") as a,err.open("xb") as b:
        proc=subprocess.run([str(x) for x in args],cwd=ROOT,env=env,stdout=a,stderr=b,timeout=timeout,check=False)
    need(out.stat().st_size<=MAX_LOG and err.stat().st_size<=MAX_LOG,"bounded test log exceeded")
    return proc.returncode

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

def plain_reuse_file(path):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1 and path.resolve(strict=True)==path,"aliased reused image or receipt")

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

def windows_exit(code):
    unsigned=code&0xffffffff
    names={0:"success",0xc0000135:"STATUS_DLL_NOT_FOUND",0xc000007b:"STATUS_INVALID_IMAGE_FORMAT",0xc0000142:"STATUS_DLL_INIT_FAILED",0xc0000139:"STATUS_ENTRYPOINT_NOT_FOUND",0xc0000005:"STATUS_ACCESS_VIOLATION"}
    return {"exitCode":code,"unsignedHex":f"0x{unsigned:08x}","category":names.get(unsigned,"other-nonzero")}

SXS_MANIFEST=(b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
 b'<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">\n'
 b'  <assemblyIdentity type="win32" name="GitEverything.OfflineLibtest" version="1.0.0.0" processorArchitecture="amd64"/>\n'
 b'  <dependency><dependentAssembly>\n'
 b'    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/>\n'
 b'  </dependentAssembly></dependency>\n</assembly>\n')

SXS_SHA="9b815a8d4c30691d765464bb05d7f420bb469cb9cfcca8973832996eeab17b65"

WINDOWS_SYSTEM_IMPORTS=["advapi32.dll","api-ms-win-core-synch-l1-2-0.dll","api-ms-win-crt-heap-l1-1-0.dll","api-ms-win-crt-locale-l1-1-0.dll","api-ms-win-crt-math-l1-1-0.dll","api-ms-win-crt-runtime-l1-1-0.dll","api-ms-win-crt-stdio-l1-1-0.dll","api-ms-win-crt-string-l1-1-0.dll","bcrypt.dll","bcryptprimitives.dll","combase.dll","comctl32.dll","dwmapi.dll","gdi32.dll","imm32.dll","kernel32.dll","ntdll.dll","ole32.dll","oleaut32.dll","shell32.dll","user32.dll","userenv.dll","ws2_32.dll"]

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

def exact_reuse_pe(image):
    need(image=={"machine":"AMD64","format":"PE32+","subsystem":3,"imports":WINDOWS_SYSTEM_IMPORTS,"importDescriptors":24,"duplicateImports":{"kernel32.dll":2},"delayImportDirectoryPresent":False,"resourceDirectoryPresent":False,"comctl32TaskDialogIndirect":True},"actual reused image import identity drift")

def sxs_readonly_probe(exe,manifest,proof,expected_digest):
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
    need(file_sha(exe)==expected_digest and file_sha(manifest)==SXS_SHA,"image or manifest changed during SxS probe")
    return result

def build_env(private,proof):
    need(sys.platform=="win32","Windows targeted registry compile only")
    original=dict(os.environ)
    # Preserve the actual previously successful Windows Rustup build route.
    env=private_env(private);home=P(original.get("USERPROFILE") or original["HOME"])
    rustup=P(original.get("RUSTUP_HOME") or (home/".rustup")).resolve();need(rustup.is_dir(),"missing exact installed Rustup home")
    cache,kind=cargo_cache(private,{**original,"HOME":str(home)})
    env.update({"CARGO_HOME":str(cache),"RUSTUP_HOME":str(rustup),"RUSTUP_TOOLCHAIN":"1.98.0","CARGO_INCREMENTAL":"0","CARGO_PROFILE_DEV_DEBUG":"0","CARGO_TERM_COLOR":"never"})
    for key in ("INCLUDE","LIB","LIBPATH","VCINSTALLDIR","VCToolsInstallDir","VSINSTALLDIR","WindowsSdkDir","WindowsSDKVersion","WindowsSdkVerBinPath","UniversalCRTSdkDir","UCRTVersion","SystemDrive","SYSTEMDRIVE","ProgramData","PROGRAMDATA","ProgramFiles","ProgramFiles(x86)","ProgramW6432","PKG_CONFIG_PATH","PKG_CONFIG_LIBDIR"):
        if key in original:env[key]=original[key]
    host="x86_64-pc-windows-msvc"
    version=tool_query(["rustc","+1.98.0","-vV"],env);cargo_version=tool_query(["cargo","+1.98.0","--version"],env)
    need(version.startswith("rustc 1.98.0 ") and dict(re.findall(r"(?m)^(release|host): ([^\r\n]+)$",version))=={"release":"1.98.0","host":host} and re.fullmatch(r"cargo 1\.98\.0(?: .*)?",cargo_version) is not None,"wrong previously verified hosted Rust toolchain")
    resolved_cargo=P(tool_query(["rustup","which","--toolchain","1.98.0","cargo"],env));resolved_rustc=P(tool_query(["rustup","which","--toolchain","1.98.0","rustc"],env))
    exact_bin=rustup/"toolchains/1.98.0-x86_64-pc-windows-msvc/bin"
    need(resolved_cargo==exact_bin/"cargo.exe" and resolved_rustc==exact_bin/"rustc.exe","wrong exact installed toolchain executables")
    for tool in (resolved_cargo,resolved_rustc):
        st=tool.lstat();need(tool.is_file() and not tool.is_symlink() and tool.resolve(strict=True)==tool and not getattr(st,"st_file_attributes",0)&0x400 and st.st_size>0,"aliased exact toolchain executable")
    write(proof,{"release":"1.98.0","host":host,"cargoVersion":cargo_version,"cargoSha256":file_sha(resolved_cargo),"rustcSha256":file_sha(resolved_rustc),"cargoCacheKind":kind,"privateHome":True,"productBuild":False})
    return env,["cargo","+1.98.0"]


def cargo_image(proof):
    target=(ROOT/"src-tauri"/"target").resolve()
    private=proof.parent/"private-registry-compile";private.mkdir(mode=0o700)
    env,cargo=build_env(private,proof/"native-toolchain-discovery.json");env["CARGO_TARGET_DIR"]=str(target)
    need(file_sha(ROOT/"src-tauri/Cargo.lock")==PRODUCT_LOCK_SHA,"wrong exact product dependency lock")
    args=[*cargo,"test","--locked","--manifest-path","src-tauri/Cargo.toml","--lib","--no-run","--jobs","2","--message-format=json"]
    need(not any(k in env for k in ("GITDESKTOP_FORK_STABLE","TAURI_CONFIG","GE_NATIVE_HARNESS_SYNTHETIC_CHILD","GE_INTERNAL_CONFINEMENT_FIXTURE_MODE","GE_INTERNAL_CONFINEMENT_PROBE_CHILD","GE_INTERNAL_PIDFD_FIXED_CHILD","GE_FIXTURE_PEER_SHA256","GH_TOKEN","OPENAI_API_KEY")),"unexpected build/child authority")
    out=proof/"cargo-build.jsonl";err=proof/"cargo-build.stderr"
    code=execute(args,out,err,env,timeout=5000);need(code==0,"exact changed-source libtest compile failed")
    artifacts=[];finished=[]
    for line in out.read_text(encoding="utf-8").splitlines():
        if not line.strip():continue
        row=json.loads(line)
        if row.get("reason")=="build-finished":finished.append(row.get("success"))
        if row.get("reason")=="compiler-artifact" and row.get("target",{}).get("name")=="gitdesktop_lib" and row.get("profile",{}).get("test") is True and row.get("executable"):
            artifacts.append((P(row["executable"]),row.get("fresh")))
    need(finished==[True] and len(artifacts)==1 and artifacts[0][1] is False,"changed product libtest must be compiled once, not a stale cached image")
    exe=artifacts[0][0];plain_reuse_file(exe)
    need(exe.parent==target/"debug"/"deps" and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+\.exe",exe.name),"wrong exact compiled test image")
    need(file_sha(ROOT/"src-tauri/Cargo.lock")==PRODUCT_LOCK_SHA,"product dependency lock changed")
    return exe

def selected_results(text):
    summary=re.findall(r"(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$",text)
    rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)(?:,.*)?$",text)
    # The one classic probe prints its numeric marker in --nocapture, so
    # libtest may append it before the final 'ok' or 'FAILED' line.
    marker=re.findall(r"WINDOWS_CLASSIC_REGISTRY_REPLACE success=(true|false) win32=([0-9]+)",text)
    if len(rows)!=len(TESTS):
        classic=NEW_PREFIX+"windows_classic_registry_replace_observation"
        # Match the exact known diagnostic line plus final test result only.
        m=re.search(r"(?m)^test "+re.escape(classic)+r" \.\.\. WINDOWS_CLASSIC_REGISTRY_REPLACE success=(?:true|false) win32=[0-9]+\r?\n(ok|FAILED|ignored)$",text)
        if m:rows.append((classic,m.group(1)))
    need(len(summary)==1 and len(rows)==len(TESTS) and len({n for n,_ in rows})==len(TESTS) and {n for n,_ in rows}==set(TESTS),"wrong exact seven-test result roster")
    need(len(marker)==1 and 0<=int(marker[0][1])<=0xffffffff and (marker[0][0]=="true")== (int(marker[0][1])==0),"missing or ambiguous classic native status")
    outcome,p,f,i,m,filtered=summary[0];need(int(p)+int(f)+int(i)==len(TESTS) and int(m)==0 and int(p)==sum(v=="ok" for _,v in rows) and int(f)==sum(v=="FAILED" for _,v in rows) and int(i)==sum(v=="ignored" for _,v in rows),"wrong actual native result accounting")
    return {"selected":list(TESTS),"passed":int(p),"failed":int(f),"ignored":int(i),"filtered":int(filtered),"classic":{"success":marker[0][0]=="true","win32":int(marker[0][1])},"outcome":outcome,"failedNames":[n for n,v in rows if v!="ok"]}

def prepare_image(exe,proof,env):
    digest=file_sha(exe);stage=proof.parent/"private-registry-image";stage.mkdir(mode=0o700)
    isolated=stage/exe.name
    with exe.open("rb") as a,isolated.open("xb") as b:shutil.copyfileobj(a,b)
    plain_reuse_file(isolated);need(file_sha(isolated)==digest and file_sha(exe)==digest,"compiled image copy changed")
    image=pe_header_imports(isolated);exact_reuse_pe(image)
    manifest=exact_manifest(isolated);need(set(stage.iterdir())=={isolated,manifest},"foreign private image sibling")
    sxs_readonly_probe(isolated,manifest,proof,digest)
    # The reviewed previous binary had only these known OS/API-set imports;
    # refuse a new external loader dependency. No copied or installed DLLs.
    buf=ctypes.create_unicode_buffer(32768);fn=ctypes.WinDLL("kernel32",use_last_error=True).GetSystemDirectoryW
    fn.argtypes=[ctypes.c_wchar_p,ctypes.c_uint];fn.restype=ctypes.c_uint
    n=fn(buf,len(buf));need(0<n<len(buf),"actual system directory unavailable")
    system=P(buf.value).resolve(strict=True);need(system==P(env.get("SystemRoot",env.get("SYSTEMROOT",""))).resolve(strict=True)/"System32","foreign Windows system directory")
    system_dlls=[{"name":x,"present":(system/x).is_file()} for x in image["imports"] if not x.startswith("api-ms-win-")]
    need(all(x["present"] for x in system_dlls),"one of the exact normal import system DLL files is absent")
    write(proof/"native-image.json",{"sha256":digest,"bytes":isolated.stat().st_size,"name":isolated.name,"manifestSha256":SXS_SHA,"image":image,"systemDllPresence":system_dlls,"applicationPackage":False,"freshCompile":True,"globalPathChanged":False})
    return isolated,manifest,digest

def run(proof):
    need(sys.platform=="win32" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REF")=="refs/heads/test/plugin-integrated-windows-registry-targeted-v4" and os.environ.get("GITHUB_SHA")==os.environ.get("EXPECTED_SHA") and not os.environ.get("GH_TOKEN"),"wrong hosted targeted Windows execution")
    proof.mkdir(mode=0o700);profile=proof.parent/"private-registry-tests";profile.mkdir(mode=0o700);env=private_env(profile)
    spec=importlib.util.spec_from_file_location("exact_registry_primitive",ROOT/"scripts/e2e-windows-registry-primitive.py");primitive=importlib.util.module_from_spec(spec);spec.loader.exec_module(primitive)
    qualified=primitive.run(profile/"primitive");write(proof/"native-primitive.json",qualified);need(qualified["complete"] is True and qualified["cleanupComplete"] is True,"native registry primitive preflight failed; no product compile")
    exe=cargo_image(proof);image,manifest,digest=prepare_image(exe,proof,env)
    def unchanged():
        plain_reuse_file(image);plain_reuse_file(manifest);need(file_sha(image)==digest==file_sha(exe) and file_sha(manifest)==SXS_SHA and set(image.parent.iterdir())=={image,manifest},"compiled image or exact manifest changed")
    unchanged();out=proof/"native-listed.txt";err=proof/"native-listed.stderr"
    code=execute([image,"--list","--format","terse"],out,err,env,timeout=40);unchanged();write(proof/"native-list-status.json",{**windows_exit(code),"imageSha256":digest});need(code==0,"targeted native libtest list failed")
    roster=list_roster(out.read_text(encoding="utf-8"));need(len(set(TESTS))==7 and all(roster.count(n)==1 for n in TESTS),"one or more exact affected tests missing")
    write(proof/"native-roster.json",{"compiledTotal":len(roster),"selected":list(TESTS),"unrelatedExecuted":False})
    unchanged();out=proof/"targeted-native-tests.log";err=proof/"targeted-native-tests.stderr"
    code=execute([image,"--exact","--test-threads=1","--nocapture",*TESTS],out,err,env,timeout=1000);unchanged()
    write(proof/"native-test-status.json",{**windows_exit(code),"imageSha256":digest});result=selected_results(out.read_text(encoding="utf-8"))
    write(proof/"native-targeted-result.json",{**result,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"compileCount":1,"imageSha256":digest,"manifestSha256":SXS_SHA,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"prior576Reexecuted":False,"fullWindowsRegression":False,"externalOlderWriterCompatibility":False})
    need(code==0 and result["passed"]==7 and result["failed"]==result["ignored"]==0,"actual exact Windows seven-test regression failed")
if __name__=="__main__":
    need(len(sys.argv)==2,"one exact targeted proof directory required");run(P(sys.argv[1]).resolve())
