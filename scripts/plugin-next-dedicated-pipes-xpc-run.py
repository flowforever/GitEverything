#!/usr/bin/env python3
"""One exact affected Rust libtest; no app, Worker, provider, real grant or package."""
import ctypes,hashlib,json,os,pathlib,platform as host_platform,re,shutil,stat,struct,subprocess,sys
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

def pe_header_imports(path,executable=True,include_symbols=False):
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
    imports=[];task_dialog=False;symbol_rows=[]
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
            if dll=="comctl32.dll" or include_symbols:
                thunk=fields[0] or fields[4];need(thunk>0,"missing exact COMCTL32 import thunk")
                symbols=[]
                for j in range(4096):
                    entry,=unpack("<Q",mapped(thunk+j*8,8))
                    if not entry:break
                    if entry&(1<<63):
                        need(entry&~((1<<63)|0xffff)==0,"invalid ordinal import")
                        symbols.append({"ordinal":entry&0xffff});continue
                    need(entry<=0xffffffff,"invalid import symbol RVA")
                    sym=mapped(entry+2,1);stop=raw.find(b"\0",sym,sym+257)
                    need(stop>sym,"unterminated import symbol")
                    mapped(entry+2,stop-sym+1)
                    name=raw[sym:stop].decode("ascii");need(re.fullmatch(r"[A-Za-z0-9_?@$.-]{1,256}",name) is not None,"unsafe import symbol")
                    symbols.append({"name":name})
                    if dll=="comctl32.dll" and name=="TaskDialogIndirect":task_dialog=True
                else:raise ValueError("unterminated PE import thunk")
                if include_symbols:symbol_rows.append({"dll":dll,"entries":symbols})
        else:raise ValueError("unterminated PE import directory")
    need(imports or not executable,"native console libtest imports absent")
    delay=unpack("<II",opt+112+13*8) if directories>13 and optsize>=112+14*8 else (0,0)
    result={"machine":"AMD64","format":"PE32+","subsystem":subsystem,"imports":sorted(set(imports)),"importDescriptors":len(imports),"duplicateImports":{n:imports.count(n) for n in sorted(set(imports)) if imports.count(n)>1},"delayImportDirectoryPresent":any(delay),"resourceDirectoryPresent":any(unpack("<II",opt+128)) if directories>2 and optsize>=136 else False,"comctl32TaskDialogIndirect":task_dialog}
    if include_symbols:
        need(len(symbol_rows)==len(imports) and sum(len(row["entries"]) for row in symbol_rows)<=16384,"too many exact import symbols")
        result["symbolsByDescriptor"]=symbol_rows
    return result

def plain_reuse_file(path):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1 and path.resolve(strict=True)==path,"aliased reused image or receipt")

def windows_exit(code):
    unsigned=code&0xffffffff
    names={0:"success",0xc0000135:"STATUS_DLL_NOT_FOUND",0xc000007b:"STATUS_INVALID_IMAGE_FORMAT",0xc0000142:"STATUS_DLL_INIT_FAILED",0xc0000139:"STATUS_ENTRYPOINT_NOT_FOUND",0xc0000005:"STATUS_ACCESS_VIOLATION"}
    return {"exitCode":code,"unsignedHex":f"0x{unsigned:08x}","category":names.get(unsigned,"other-nonzero")}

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

def canonical_sha(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(",",":")).encode()).hexdigest()
def exact_new_pe(image,p):
    expected=p["actualPE"];need({k:v for k,v in image.items() if k!="symbolsByDescriptor"}==expected and canonical_sha(image)==p["actualPECanonicalSha256"],"exact independently approved observed PE differs")
    need(expected["imports"]==sorted(WINDOWS_SYSTEM_IMPORTS+["api-ms-win-core-handle-l1-1-0.dll"]) and expected["importDescriptors"]==25 and expected["duplicateImports"]=={"kernel32.dll":2} and expected["comctl32TaskDialogIndirect"] is True and expected["delayImportDirectoryPresent"] is expected["resourceDirectoryPresent"] is False,"reviewed normal import scope differs")
    rows=image["symbolsByDescriptor"];need(sum(len(r["entries"]) for r in rows)==402 and [r for r in rows if r["dll"]=="api-ms-win-core-handle-l1-1-0.dll"]==[{"dll":"api-ms-win-core-handle-l1-1-0.dll","entries":[{"name":"CompareObjectHandles"}]}],"exact new handle API-set symbol differs")
def seal_fresh_windows(exe,proof,plan):
    image_dir=proof.parent/"dialog-win-sealed-image";staging=proof.parent/"dialog-win-sealed-staging"
    need(not image_dir.exists() and not staging.exists(),"qualification output already exists")
    plain_reuse_file(exe)
    source_stat=exe.stat();size=source_stat.st_size
    need(0<size<=256*1024*1024,"compiled image size outside exact bound")
    def identity(st):return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_nlink)
    staging.mkdir(mode=0o700);staged=staging/"dialog-libtest.exe"
    hasher=hashlib.sha256()
    with exe.open("rb") as original,staged.open("xb") as dest:
        need(identity(os.fstat(original.fileno()))==identity(source_stat),"compiled source identity changed before copy")
        remaining=size
        while remaining:
            chunk=original.read(min(remaining,1024*1024));need(chunk,"compiled source truncated during copy")
            dest.write(chunk);hasher.update(chunk);remaining-=len(chunk)
        need(not original.read(1) and identity(os.fstat(original.fileno()))==identity(source_stat),"compiled source changed during bounded copy")
    digest=hasher.hexdigest();plain_reuse_file(exe);plain_reuse_file(staged)
    need(identity(exe.stat())==identity(source_stat) and file_sha(exe)==file_sha(staged)==digest and staged.stat().st_size==size,"compiled image copy differs")
    seal={"schema":1,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"productTree":plan["productTree"],"previousControl":plan["base"],"host":host_gate(plan,"windows"),"toolchain":json.loads((proof/"native-toolchain-discovery.json").read_text()),"sha256":digest,"bytes":size,"name":staged.name,"compiledName":exe.name,"freshCompile":True,"executedAtSeal":False,"nativeTestsExecutedAtSeal":0,"applicationPackage":False,"workerLaunch":False,"productionAuthority":False}
    write(staging/"image-seal.json",seal)
    verify_seal_directory(staging,plan)
    # The upload path appears only after complete bounded bytes and exact seal
    # are independently verified. A failed copy remains unuploaded staging.
    staging.rename(image_dir);image=image_dir/"dialog-libtest.exe";verify_seal_directory(image_dir,plan)
    return image,digest
def verify_seal_directory(image_dir,plan):
    need(image_dir.is_dir() and not image_dir.is_symlink() and image_dir.resolve(strict=True)==image_dir and not getattr(image_dir.lstat(),"st_file_attributes",0)&0x400,"aliased qualification image directory")
    image=image_dir/"dialog-libtest.exe";meta=image_dir/"image-seal.json"
    need(set(image_dir.iterdir())=={image,meta},"wrong sealed image roster")
    plain_reuse_file(image);plain_reuse_file(meta)
    need(0<meta.stat().st_size<=8192,"wrong seal receipt bound")
    seal=json.loads(meta.read_text())
    need(seal["schema"]==1 and seal["sourceSha"]==os.environ["GITHUB_SHA"] and seal["sourceTree"]==os.environ["EXPECTED_TREE"] and seal["productParent"]==plan["productParent"] and seal["productTree"]==plan["productTree"] and seal["previousControl"]==plan["base"] and seal["name"]==image.name and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+\.exe",seal["compiledName"]) is not None,"wrong exact sealed image source")
    need(seal["host"]==host_gate(plan,"windows") and all(seal["toolchain"][k]==plan["knownWinHost"][k] for k in ("release","host","cargoVersion","cargoSha256","rustcSha256","privateHome","productBuild")) and seal["toolchain"]["cargoCacheKind"] in ("existing-hosted-cache","fresh-private-cache"),"exact Windows seal host/toolchain differs")
    need(seal["freshCompile"] is True and seal["nativeTestsExecutedAtSeal"]==0 and all(seal[k] is False for k in ("executedAtSeal","applicationPackage","workerLaunch","productionAuthority")),"sealed image receipt grants false authority")
    need(0<image.stat().st_size==seal["bytes"]<=256*1024*1024 and file_sha(image)==seal["sha256"],"sealed image digest or bound differs")
    return seal
def system_export_probe(system):
    # No arbitrary DLL loading: inspect already-loaded exact standard modules
    # and three source-backed exports, without calling those functions.
    k=ctypes.WinDLL("kernel32",use_last_error=True)
    get=k.GetModuleHandleW;get.argtypes=[ctypes.c_wchar_p];get.restype=ctypes.c_void_p
    fn=k.GetModuleFileNameW;fn.argtypes=[ctypes.c_void_p,ctypes.c_wchar_p,ctypes.c_uint];fn.restype=ctypes.c_uint
    proc=k.GetProcAddress;proc.argtypes=[ctypes.c_void_p,ctypes.c_char_p];proc.restype=ctypes.c_void_p
    out=[]
    for dll,exports in (("kernelbase.dll",("CompareObjectHandles",)),("kernel32.dll",("CreatePipe","GetNamedPipeInfo"))):
        h=get(dll);need(h,"expected existing standard module not loaded");buf=ctypes.create_unicode_buffer(32768);n=fn(h,buf,len(buf));need(0<n<len(buf),"actual loaded module path missing")
        path=P(buf.value).resolve(strict=True);need(str(path).casefold()==str(system/dll).casefold() and path.is_file() and not getattr(path.lstat(),"st_file_attributes",0)&0x400,"loaded standard module not exact System32 file")
        for name in exports:
            need(proc(h,name.encode("ascii")),"expected exact source-backed system export absent")
        out.append({"module":dll,"exports":list(exports),"system32PathVerified":True})
    return out
def prepare_image(exe,proof,env,plan):
    image_dir=proof.parent/"dialog-win-sealed-image";seal=verify_seal_directory(image_dir,plan);sealed=image_dir/seal["name"];digest=seal["sha256"];need(exe.name==seal["compiledName"] and file_sha(exe)==digest,"original Windows image differs from early seal")
    stage=proof.parent/"private-registry-image";stage.mkdir(mode=0o700)
    isolated=stage/exe.name
    with sealed.open("rb") as a,isolated.open("xb") as b:shutil.copyfileobj(a,b)
    plain_reuse_file(isolated);need(file_sha(isolated)==digest and file_sha(exe)==digest,"compiled image copy changed")
    image=pe_header_imports(isolated,include_symbols=True)
    write(proof/"native-pe-observed.json",{"imageSha256":digest,"observed":image,"executionQualified":False})
    exact_new_pe(image,plan["qualifiedWindowsPE"])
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
    exports=system_export_probe(system)
    # This group has real synthetic Git checkout tests. Restrict the child
    # search path to exact system files and the fixed hosted Git cmd directory.
    git_exe=system.parent.parent/"Program Files"/"Git"/"cmd"/"git.exe"
    need(git_exe.is_file() and not git_exe.is_symlink() and not getattr(git_exe.lstat(),"st_file_attributes",0)&0x400 and str(git_exe.resolve(strict=True)).casefold()==str(git_exe).casefold(),"exact hosted Git executable unavailable")
    env["PATH"]=os.pathsep.join([str(system),str(git_exe.parent)])
    write(proof/"native-image.json",{"sha256":digest,"bytes":isolated.stat().st_size,"name":isolated.name,"manifestSha256":SXS_SHA,"image":image,"sourceBackedExports":exports,"loadedAPISetMappingClaimed":False,"privateSystem32AndFixedGitPath":True,"privateImageWorkingDirectory":True,"systemDllPresence":system_dlls,"applicationPackage":False,"freshCompile":True,"globalPathChanged":False})
    return isolated,manifest,digest


def build_env_windows(private,proof):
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

def cargo_image(proof,plan):
    target=(ROOT/"src-tauri"/"target").resolve()
    private=proof.parent/"private-plugin-native-build";private.mkdir(mode=0o700)
    env,cargo=(build_env_windows if sys.platform=="win32" else build_env)(private,proof/"native-toolchain-discovery.json");tool=json.loads((proof/"native-toolchain-discovery.json").read_text())
    if sys.platform in ("win32","darwin"):
        expected=plan["knownWinHost"] if sys.platform=="win32" else plan["knownMacHost"]
        need(all(tool[k]==expected[k] for k in ("cargoSha256","rustcSha256")),"different exact compiler bytes")
    env["CARGO_TARGET_DIR"]=str(target)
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
    need(len(names)==len(set(names))==expected["expectedAfterDialogCount"] and canonical_sha(sorted(names))==expected["expectedAfterDialogCanonicalSha256"],"whole compiled affected-dialog roster differs")
    selected=sorted(n for n in names if n in plan["selectedPerPlatform"])
    need(selected==expected["selectedNames"]==plan["selectedPerPlatform"] and len(selected)==4,"exact affected dialog test roster differs")
    return selected
def run_linux(platform,proof):
    plan=json.loads(PLAN.read_text())
    need(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and os.environ.get("GITHUB_REF")=="refs/heads/"+plan["branch"] and os.environ.get("GITHUB_SHA")==os.environ.get("EXPECTED_SHA") and not os.environ.get("GH_TOKEN"),"wrong hosted exact execution")
    need((platform,sys.platform,host_platform.machine().lower())==("linux","linux","x86_64"),"wrong native target")
    proof.mkdir(mode=0o700);profile=proof.parent/"private-plugin-native-tests";profile.mkdir(mode=0o700);env=private_env(profile)
    exe=cargo_image(proof,plan);image=exe;manifest=None
    if platform=="windows":image,manifest,digest=prepare_image(exe,proof,env,plan)
    else:
        digest=file_sha(exe);write(proof/"native-image.json",{"sha256":digest,"bytes":exe.stat().st_size,"name":exe.name,"applicationPackage":False,"freshCompile":True})
    def unchanged():
        plain_reuse_file(exe);plain_reuse_file(image);need(file_sha(exe)==file_sha(image)==digest,"compiled image changed")
        if manifest is not None:
            plain_reuse_file(manifest);need(file_sha(manifest)==SXS_SHA and set(image.parent.iterdir())=={image,manifest},"exact Windows image/manifest changed")
    unchanged();out=proof/"native-listed.txt";err=proof/"native-listed.stderr"
    code=execute([image,"--list","--format","terse"],out,err,env,timeout=40);unchanged()
    write(proof/"native-list-status.json",{**(windows_exit(code) if platform=="windows" else {"exitCode":code}),"imageSha256":digest});need(code==0,"actual affected libtest list failed")
    names=list_roster(out.read_text(encoding="utf-8"));selected=select(plan,names,platform)
    write(proof/"native-roster.json",{"platform":platform,"compiledTotal":len(names),"selected":selected,"unrelatedExecuted":False})
    unchanged();out=proof/"native-tests.log";err=proof/"native-tests.stderr"
    code=execute([image,"--exact","--test-threads=1",*selected],out,err,env,timeout=1000);unchanged()
    write(proof/"native-test-status.json",{**(windows_exit(code) if platform=="windows" else {"exitCode":code}),"imageSha256":digest,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
    result=parse_results(out.read_text(encoding="utf-8"),selected);need(code==0 and result["passed"]+result["filtered"]==len(names),"native actual process exit or accounting failed")
    write(proof/"native-result.json",{**result,"selected":selected,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"platform":platform,"compileCount":1,"imageSha256":digest,"manifestSha256":SXS_SHA if manifest else None,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"fullRegression":False,"realInactivePlatformIssuer":False,"realWorkerLaunchAuthority":False,"productTree":plan["productTree"]})
MAX_IMAGE=256*1024*1024
def mac_host_gate(plan):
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
    before=exact_plain_executable(exe);stage=proof.parent/"dialog-mac-seal-staging";dest=proof.parent/"dialog-mac-sealed-image"
    need(not stage.exists() and not dest.exists(),"private seal target exists")
    stage.mkdir(mode=0o700);image=stage/"dialog-libtest"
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
    seal={"schema":1,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"productTree":plan["productTree"],"producerControl":plan["base"],"name":image.name,"compiledName":exe.name,"bytes":before.st_size,"sha256":h.hexdigest(),"machO":header,"host":host,"toolchain":tool,"freshCompile":True,"executedAtSeal":False,"nativeTestsExecutedAtSeal":0,"applicationPackage":False,"workerLaunch":False,"productionAuthority":False}
    write(stage/"image-seal.json",seal);(stage/"image-seal.json").chmod(0o400);stage.rename(dest)
    return verify_seal(proof,plan,host)
def verify_seal(proof,plan,host):
    d=proof.parent/"dialog-mac-sealed-image";image=d/"dialog-libtest";receipt=d/"image-seal.json"
    need(d.is_dir() and not d.is_symlink() and d.resolve(strict=True)==d and stat.S_IMODE(d.stat().st_mode)==0o700 and d.stat().st_uid==os.getuid() and set(d.iterdir())=={image,receipt},"wrong private exact sealed image directory")
    st=exact_plain_executable(image,0o500);plain_reuse_file(receipt);rs=receipt.lstat()
    need(rs.st_uid==os.getuid() and stat.S_IMODE(rs.st_mode)==0o400 and 0<rs.st_size<=32768,"wrong exact seal receipt")
    seal=json.loads(receipt.read_text());need(seal["schema"]==1 and seal["sourceSha"]==os.environ["GITHUB_SHA"] and seal["sourceTree"]==os.environ["EXPECTED_TREE"] and seal["productParent"]==plan["productParent"] and seal["productTree"]==plan["productTree"] and seal["producerControl"]==plan["base"] and seal["host"]==host and seal["toolchain"]==json.loads((proof/"native-toolchain-discovery.json").read_text()) and seal["name"]==image.name and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+",seal["compiledName"]),"wrong exact source/host seal")
    need(seal["freshCompile"] is True and seal["nativeTestsExecutedAtSeal"]==0 and all(seal[k] is False for k in ("executedAtSeal","applicationPackage","workerLaunch","productionAuthority")),"seal falsely claims execution/authority")
    with image.open("rb") as f:header=macho_header(f.read(32))
    need(seal["bytes"]==st.st_size and seal["sha256"]==file_sha(image) and seal["machO"]==header and identity(st)==identity(image.lstat()),"sealed image changed")
    return seal

def host_gate(plan,platform):
    if platform=="macos-intel":return mac_host_gate(plan)
    need(platform=="windows" and sys.platform=="win32" and host_platform.machine().lower() in ("amd64","x86_64") and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and os.environ.get("GITHUB_REF")=="refs/heads/"+plan["branch"] and os.environ.get("GITHUB_SHA")==os.environ.get("EXPECTED_SHA") and not os.environ.get("GH_TOKEN"),"wrong exact hosted Windows execution")
    v=sys.getwindowsversion();version=os.environ.get("ImageVersion","")
    need((v.major,v.minor,v.build)==(10,0,26100) and version==plan["knownWinImageVersion"],"different hosted Windows image/OS; no compile")
    return {"architecture":"AMD64","windowsVersion":"10.0.26100","runnerImageVersion":version}
def platform_seal(proof,plan,platform,host):
    if platform=="macos-intel":return verify_seal(proof,plan,host)
    need(host==host_gate(plan,"windows"),"Windows host changed")
    return verify_seal_directory(proof.parent/"dialog-win-sealed-image",plan)
def compile_only(proof,plan,platform,host):
    proof.mkdir(mode=0o700);exe=cargo_image(proof,plan)
    if platform=="macos-intel":seal=seal_image(exe,proof,plan,host)
    else:seal_fresh_windows(exe,proof,plan);seal=platform_seal(proof,plan,platform,host)
    print(json.dumps({"imageSealedBeforeExecution":True,"sha256":seal["sha256"],"bytes":seal["bytes"],"nativeTestsExecuted":0},sort_keys=True))
def test_only(proof,plan,platform,host):
    artifact=os.environ.get("SEALED_ARTIFACT_ID","");digest=os.environ.get("SEALED_ARTIFACT_DIGEST","")
    need(re.fullmatch(r"[1-9][0-9]{1,20}",artifact) and re.fullmatch(r"[a-f0-9]{64}",digest),"missing exact successful image upload receipt")
    seal=platform_seal(proof,plan,platform,host);exe=(ROOT/"src-tauri"/"target"/"debug"/"deps"/seal["compiledName"]).resolve(strict=True)
    need(exe.parent==(ROOT/"src-tauri"/"target"/"debug"/"deps").resolve(strict=True) and exe.name==seal["compiledName"],"original image location differs")
    profile=proof.parent/"private-plugin-native-tests";profile.mkdir(mode=0o700);env=private_env(profile)
    write(proof/"early-seal-upload.json",{"sealedArtifactID":int(artifact),"sealedArtifactDigest":digest,"sealedBeforeList":True,"seal":seal})
    if platform=="macos-intel":
        original=identity(exact_plain_executable(exe));image=exe;manifest=None
        write(proof/"native-image.json",{"sha256":seal["sha256"],"bytes":seal["bytes"],"name":exe.name,"applicationPackage":False,"freshCompile":True,"sameHostOriginalExecutablePath":True})
    else:
        plain_reuse_file(exe);original=None;image,manifest,actual=prepare_image(exe,proof,env,plan);need(actual==seal["sha256"],"private Windows image differs")
    def unchanged():
        need(platform_seal(proof,plan,platform,host)==seal and file_sha(exe)==file_sha(image)==seal["sha256"],"original or early sealed image changed")
        if platform=="macos-intel":need(identity(exact_plain_executable(exe))==original,"original Mac image identity changed")
        else:
            plain_reuse_file(exe);plain_reuse_file(image);plain_reuse_file(manifest)
            need(file_sha(manifest)==SXS_SHA and set(image.parent.iterdir())=={image,manifest},"exact Windows image/manifest changed")
    unchanged();out=proof/"native-listed.txt";err=proof/"native-listed.stderr"
    code=execute([image,"--list","--format","terse"],out,err,env,timeout=40);unchanged()
    write(proof/"native-list-status.json",{**(windows_exit(code) if platform=="windows" else {"exitCode":code}),"imageSha256":seal["sha256"]});need(code==0,"actual exact native list failed")
    names=list_roster(out.read_text(encoding="utf-8"));selected=select(plan,names,platform)
    write(proof/"native-roster.json",{"platform":platform,"compiledTotal":len(names),"selected":selected,"unrelatedExecuted":False})
    unchanged();out=proof/"native-tests.log";err=proof/"native-tests.stderr"
    code=execute([image,"--exact","--test-threads=1",*selected],out,err,env,timeout=1000);unchanged()
    write(proof/"native-test-status.json",{**(windows_exit(code) if platform=="windows" else {"exitCode":code}),"imageSha256":seal["sha256"],"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
    result=parse_results(out.read_text(encoding="utf-8"),selected);need(code==0 and result["passed"]+result["filtered"]==len(names),"native actual process exit or accounting failed")
    write(proof/"native-result.json",{**result,"selected":selected,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"productTree":plan["productTree"],"platform":platform,"compileCount":1,"imageSha256":seal["sha256"],"manifestSha256":SXS_SHA if manifest else None,"sealedArtifactID":int(artifact),"sealedArtifactDigest":digest,"sealedBeforeList":True,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"fullRegression":False,"realInactivePlatformIssuer":False,"realWorkerLaunchAuthority":False})
if __name__=="__main__":
    plan=json.loads(PLAN.read_text())
    need(len(sys.argv)==4 and sys.argv[1] in ("linux","compile","verify-seal","test"),"wrong exact affected native mode")
    mode,platform,raw=sys.argv[1:];proof=P(raw).resolve();temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True);need(proof==temp/"plugin-next-dedicated-pipes-xpc-proof","wrong exact proof root")
    if mode=="linux":run_linux(platform,proof)
    else:
        host=host_gate(plan,platform)
        if mode=="compile":compile_only(proof,plan,platform,host)
        elif mode=="verify-seal":print(json.dumps(platform_seal(proof,plan,platform,host),sort_keys=True))
        else:test_only(proof,plan,platform,host)
