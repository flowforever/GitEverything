# CI-only ordinary Windows nextest adapter; no product binary mutation.
import base64,importlib.util,ctypes,hashlib,json,os,pathlib,platform as host_platform,re,shutil,struct,subprocess,sys,tempfile,uuid,collections,contextlib
P=pathlib.Path
MAX_LOG=120_000_000
QUALIFIED_WINDOWS_IMAGE="20261213.394.1"
QUALIFIED_WINDOWS_OS="win22"
QUALIFIED_WINDOWS_BUILD=20348
QUALIFIED_POWERSHELL_SHA="38f4384643b3fa0de714d2367b712c2e0fa1c89e2cfd131ae6b831ad962b1033"
QUALIFIED_RUSTC_SHA="e2a1cbf58a95db9fbbcd7d5086fa993626f1abab4d882425b9a4bf023966c996"
def need(ok,msg):
    if not ok:raise ValueError(msg)

def file_sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()

def write(path,data):
    with path.open("x",encoding="utf-8",newline="\n") as f:json.dump(data,f,indent=2,sort_keys=True);f.write("\n")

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
    checked_path(path,regular=True)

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
        path=checked_path(P(buf.value));need(str(path).casefold()==str(system/dll).casefold() and path.is_file() and not getattr(path.lstat(),"st_file_attributes",0)&0x400,"loaded standard module not exact System32 file")
        for name in exports:
            need(proc(h,name.encode("ascii")),"expected exact source-backed system export absent")
        out.append({"module":dll,"exports":list(exports),"system32PathVerified":True})
    return out


# Exact PE, manifest, SxS and system probes above from actual focused runner
# SHA256 c03a1171b101ec39a7c47c9e73c96b4aba5779a0d56af6dbd28bf0f23dab672f.
# Ordinary coverage is full nextest metadata, not the previous selected 19.
RUNNER_ENV="CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUNNER"
ALLOWED_IMPORTS=set(WINDOWS_SYSTEM_IMPORTS+["api-ms-win-core-handle-l1-1-0.dll"])
def parse_json(path):
    need(path.stat().st_size<=MAX_LOG,"bounded exact JSON")
    def unique(rows):
        result={}
        for k,v in rows:
            need(k not in result,"duplicate JSON key");result[k]=v
        return result
    return json.loads(path.read_text(encoding="utf-8"),object_pairs_hook=unique)
def checked_path(path,root=None,regular=False,directory=False):
    import stat
    p=P(path)
    need(p.is_absolute() and p==P(os.path.abspath(p)) and all(x not in (".","..") for x in p.parts),"unsafe lexical local path")
    if os.name=="nt":
        w=pathlib.PureWindowsPath(str(p))
        need(re.fullmatch("[A-Za-z]:",w.drive) is not None and w.root=="\\" and all(":" not in x and x==x.strip(" ") and not x.endswith(".") for x in w.parts[1:]),"local drive path only")
        from ctypes import wintypes as win
        drive=ctypes.WinDLL(r"C:\Windows\System32\kernel32.dll",use_last_error=True).GetDriveTypeW
        drive.argtypes=[win.LPCWSTR];drive.restype=win.UINT
        need(drive(w.anchor)==3,"fixed local volume required")
    if root is not None:need(root in p.parents,"foreign lexical path")
    for q in reversed(p.parents):
        st=q.lstat();need(stat.S_ISDIR(st.st_mode) and not stat.S_ISLNK(st.st_mode) and not getattr(st,"st_file_attributes",0)&0x400,"foreign ancestor/reparse")
    st=p.lstat();need(not stat.S_ISLNK(st.st_mode) and not getattr(st,"st_file_attributes",0)&0x400,"foreign leaf/reparse")
    if regular:need(stat.S_ISREG(st.st_mode) and st.st_nlink==1,"regular singly-linked file")
    elif directory:need(stat.S_ISDIR(st.st_mode),"directory required")
    need(p.resolve(strict=True)==p,"aliased canonical path")
    return p
def canonical_under(root,value,file=True):
    return checked_path(value,root,regular=file,directory=not file)
def binary_roster(meta,cargo,workspace,target):
    need(P(meta["rust-build-meta"]["target-directory"])==target and checked_path(meta["rust-build-meta"]["target-directory"],directory=True)==target,"wrong nextest target")
    need(P(cargo["workspace_root"])==workspace/"src-tauri" and P(cargo["target_directory"])==target and checked_path(cargo["workspace_root"],directory=True)==workspace/"src-tauri" and checked_path(cargo["target_directory"],directory=True)==target,"wrong cargo roots")
    packages={x["id"]:x for x in cargo["packages"]};rows={}
    for key,x in meta["rust-binaries"].items():
        need(key==x["binary-id"] and x["package-id"] in packages and x["build-platform"] in ("target","host"),"wrong binary identity")
        src=canonical_under(target,x["binary-path"])
        need(src.suffix.lower()==".exe" and x["kind"] in ("lib","bin","test","example","bench"),"unsupported binary")
        manifest=canonical_under(workspace,packages[x["package-id"]]["manifest_path"]);cwd=manifest.parent
        need(manifest.name=="Cargo.toml" and (cwd==workspace/"src-tauri" or workspace/"src-tauri" in cwd.parents),"foreign package")
        need(not any(y.is_file() and y.suffix.lower()==".dll" for y in cwd.iterdir()),"foreign package cwd DLL")
        build_meta=meta["rust-build-meta"]
        non_test={}
        for item in build_meta.get("non-test-binaries",{}).get(x["package-id"],[]):
            if item["kind"]!="bin-exe":continue
            rel=P(item["path"]);need(not rel.is_absolute() and ".." not in rel.parts,"foreign non-test binary relative path")
            name=item["name"];need(type(name) is str and name not in non_test,"duplicate non-test binary")
            non_test[name]=str(canonical_under(target,target/rel))
        relative_out=build_meta.get("build-script-out-dirs",{}).get(x["package-id"])
        out_dir=None
        if relative_out is not None:
            rel=P(relative_out);need(not rel.is_absolute() and ".." not in rel.parts,"foreign build script directory")
            build_root=checked_path(build_meta.get("build-directory") or target,directory=True)
            need(build_root==target,"separate unqualified build directory")
            out_dir=str(canonical_under(target,build_root/rel,file=False))
        rows[key]={"id":key,"path":str(src),"cwd":str(cwd),"kind":x["kind"],"packageId":x["package-id"],"nonTest":non_test,"outDir":out_dir}
    need(rows and len(rows)<=64 and len({r["path"].casefold() for r in rows.values()})==len(rows),"empty/duplicate full binary roster")
    return rows
def manifest_required(actual):
    need(set(actual["imports"])<=ALLOWED_IMPORTS and not actual["delayImportDirectoryPresent"],"unreviewed PE imports/delay; stop")
    if actual["comctl32TaskDialogIndirect"]:
        need(not actual["resourceDirectoryPresent"],"TaskDialog PE embedded resource unqualified")
        return True
    return False
def test_roster(obj,rows):
    need(set(obj["rust-suites"])==set(rows),"ordinary binary discovery roster differs")
    alltests=set();selected=set();ignored=set()
    for key,suite in obj["rust-suites"].items():
        row=rows[key]
        need(suite["binary-id"]==key and P(suite["binary-path"])==P(row["path"]) and P(suite["cwd"])==P(row["cwd"]) and checked_path(suite["binary-path"],regular=True)==P(row["path"]) and checked_path(suite["cwd"],directory=True)==P(row["cwd"]) and suite["status"]=="listed","actual discovery not exact metadata")
        for name,test in suite["testcases"].items():
            need(type(name) is str and 0<len(name)<=1000 and type(test["ignored"]) is bool,"invalid testcase")
            t=(key,name);alltests.add(t)
            if test["ignored"]:ignored.add(t)
            elif test["filter-match"]["status"]=="matches":selected.add(t)
    need(alltests and selected,"empty actual discovery")
    return alltests,selected,ignored
def partition_check(full,left,right):
    universe,selected,ignored=full
    need(selected==universe-ignored,"ordinary full run has unexpected filter")
    need((left[0],left[2])==(universe,ignored)==(right[0],right[2]),"shard discovery changed")
    need(left[1] and right[1] and not left[1]&right[1] and left[1]|right[1]==selected,"shard omission/overlap")
    return selected
def source_host():
    need(sys.platform=="win32" and host_platform.machine().lower() in ("amd64","x86_64"),"wrong Windows host")
    e=os.environ;need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Windows" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","wrong ordinary repository")
    workspace=checked_path(e["GITHUB_WORKSPACE"],directory=True);git=lambda *a:subprocess.check_output(["git","-C",str(workspace),*a],text=True).strip()
    need(git("rev-parse","HEAD")==e["GITHUB_SHA"] and not git("status","--porcelain","--untracked-files=no"),"wrong checkout")
    v=sys.getwindowsversion();need((v.major,v.minor,v.build)==(10,0,QUALIFIED_WINDOWS_BUILD) and e.get("ImageOS")==QUALIFIED_WINDOWS_OS and e.get("ImageVersion")==QUALIFIED_WINDOWS_IMAGE,"wrong qualified Windows 2022 ordinary image")
    return workspace,{"sha":e["GITHUB_SHA"],"tree":git("rev-parse","HEAD^{tree}"),"run":e["GITHUB_RUN_ID"],"attempt":e["GITHUB_RUN_ATTEMPT"],"image":e["ImageVersion"],"imageOS":e["ImageOS"],"windowsBuild":v.build}
def system_paths():
    buf=ctypes.create_unicode_buffer(32768);fn=ctypes.WinDLL("kernel32",use_last_error=True).GetSystemDirectoryW
    fn.argtypes=[ctypes.c_wchar_p,ctypes.c_uint];fn.restype=ctypes.c_uint
    n=fn(buf,len(buf));need(0<n<len(buf),"system directory unavailable")
    system=checked_path(buf.value,directory=True);need(system==checked_path(os.environ.get("SystemRoot",os.environ.get("SYSTEMROOT","")),directory=True)/"System32","foreign system")
    git=system.parent.parent/"Program Files"/"Git"/"cmd"/"git.exe"
    checked_path(git);need(git.is_file() and not git.is_symlink() and not getattr(git.lstat(),"st_file_attributes",0)&0x400 and str(git.resolve(strict=True)).casefold()==str(git).casefold(),"exact hosted Git executable unavailable")
    return system,git
def stage(rows,root,system):
    root.mkdir(exist_ok=False);system_export_probe(system);result={}
    for key,row in rows.items():
        src=P(row["path"]);d=root/hashlib.sha256(key.encode()).hexdigest();d.mkdir(exist_ok=False)
        dst=d/src.name;shutil.copyfile(src,dst);plain_reuse_file(dst);digest=file_sha(dst)
        need(digest==file_sha(src) and dst.stat().st_size==src.stat().st_size,"compiled bytes differ")
        actual=pe_header_imports(dst,include_symbols=True);needed=manifest_required(actual)
        need(all((system/n).is_file() for n in actual["imports"] if not n.startswith("api-ms-win-")),"missing exact system DLL")
        if needed:
            manifest=exact_manifest(dst);proof=root.parent/("sxs-"+d.name);proof.mkdir(exist_ok=False)
            sxs_readonly_probe(dst,manifest,proof,digest)
        result[key]={**row,"staged":str(dst),"sha256":digest,"manifest":needed,"imports":actual}
    need(set(result)==set(rows),"staging omitted binary")
    return result
def check_image(row):
    src=P(row["path"]);exe=P(row["staged"]);plain_reuse_file(src);plain_reuse_file(exe)
    need(file_sha(src)==file_sha(exe)==row["sha256"],"exact image changed")
    expected={exe}
    if row["manifest"]:
        manifest=exe.with_name(exe.name+".manifest");plain_reuse_file(manifest)
        need(file_sha(manifest)==SXS_SHA,"manifest changed");expected.add(manifest)
    need(set(exe.parent.iterdir())==expected,"foreign file beside executable")
    return exe
def resolve_invocation(plan,arg,cwd):
    original=canonical_under(P(plan["target"]),arg);matches=[r for r in plan["rows"].values() if P(r["path"])==original]
    need(len(matches)==1,"nextest invoked different path; no fallback")
    row=matches[0];need(cwd==P(row["cwd"]) and not any(y.is_file() and y.suffix.lower()==".dll" for y in cwd.iterdir()),"package cwd changed/foreign DLL")
    return row
def matching_non_test_names(name,non_test,windows):
    # Windows environment names are case-insensitive and Python normalizes
    # os.environ keys to uppercase. Never collapse ambiguous metadata rows.
    def normalized(value):return value.upper() if windows else value
    return [(n,path) for n,path in non_test.items() if normalized(name) in (normalized(n),normalized(n.replace("-","_")))]
# Exact existing ordinary cases which need OS facilities omitted by V5.
WINDOWS_PS_TESTS={
 "git::runner::job_tests::armed_job_close_kills_the_grandchild",
 "git::runner::job_tests::disarmed_job_close_leaves_the_grandchild_running",
 "git::runner::job_tests::disarmed_job_without_release_exits_autonomously",
 "agent_progress::tests::windows_launcher_relays_exact_hook_input_to_a_child_process",
}
WINDOWS_COMPILER_TEST="agent_progress::tests::windows_launcher_relays_exact_hook_input_to_a_child_process"
WINDOWS_KNOWN_FOLDER_TESTS={
 "app_store::tests::store_dir_resolution_arms",
 "git::ops::tests::worktree_root_dir_uses_the_shipped_bundle_identifier",
 "git::update_marker::tests::sibling_worktrees_resolve_one_marker_root",
 "oplog::tests::store_paths_are_keyed_by_repo_under_test",
 "oplog::tests::store_path_honors_gd_oplog_dir_override",
 "review_notes::tests::store_path_honors_gd_review_notes_dir_override",
 "local_issues::tests::store_path_under_test_never_resolves_to_the_real_app_data_dir",
 "local_prs::tests::store_path_under_test_never_resolves_to_the_real_app_data_dir",
 "store_lock_commands::tests::store_lock_rust_writers_share_the_plugins_app_data_dir",
}
def fixed_fixture_tools(system):
    powershell=checked_path(system/"WindowsPowerShell/v1.0/powershell.exe",system)
    # Serviced OS executables may be linked to WinSxS. Keep canonical
    # non-reparse/regular-file identity, but do not deny legitimate hardlinks.
    need(powershell.is_file(),"missing fixed system PowerShell")
    # Actual canonical GitHub-hosted 2022 Rust installation used by the
    # existing stable rust-toolchain setup; no rustup proxy in child PATH.
    host_profile=checked_path(system.parent.parent/"Users/runneradmin",directory=True)
    need(checked_path(os.environ["CARGO_HOME"],directory=True)==host_profile/".cargo","wrong hosted Cargo tool root")
    rustup=checked_path(host_profile/".cargo/bin/rustup.exe",host_profile)
    need(rustup.is_file(),"missing fixed Rustup executable")
    rustup_home=checked_path(host_profile/".rustup",host_profile,directory=True)
    rustc=checked_path(rustup_home/"toolchains/stable-x86_64-pc-windows-msvc/bin/rustc.exe",rustup_home)
    need(rustc.is_file(),"missing fixed Rust compiler")
    version_env={"SYSTEMROOT":str(system.parent),"WINDIR":str(system.parent),"PATH":str(system),"RUSTUP_HOME":str(rustup_home)}
    selected=subprocess.check_output([str(rustup),"which","--toolchain","stable","rustc"],env=version_env,text=True,timeout=30).strip()
    need(checked_path(selected,rustup_home)==rustc,"actual stable compiler selection differs")
    version=subprocess.check_output([str(rustc),"--version","--verbose"],env=version_env,text=True,timeout=30)
    need(re.search(r"(?m)^host: x86_64-pc-windows-msvc$",version) is not None and re.search(r"(?m)^commit-hash: [0-9a-f]{40}$",version) is not None,"wrong exact hosted compiler")
    program_files=checked_path(system.parent.parent/"Program Files",directory=True)
    program_files_x86=checked_path(system.parent.parent/"Program Files (x86)",directory=True)
    ps_sha=file_sha(powershell);rustc_sha=file_sha(rustc)
    need(ps_sha==QUALIFIED_POWERSHELL_SHA and rustc_sha==QUALIFIED_RUSTC_SHA,"qualified Windows 2022 fixture tools changed")
    return {"powershell":str(powershell),"powershellSha":ps_sha,"rustc":str(rustc),"rustcSha":rustc_sha,"rustcVersion":version,"programFiles":str(program_files),"programFilesX86":str(program_files_x86)}
def check_fixture_tool(tools,key):
    p=checked_path(tools[key]);need(p.is_file() and file_sha(p)==tools[key+"Sha"],"fixed fixture tool changed: "+key)
    return p
KNOWN_FOLDER_CODE=r"""import ctypes,json,sys,uuid
from ctypes import wintypes
class GUID(ctypes.Structure):
    _fields_=[("a",ctypes.c_uint32),("b",ctypes.c_uint16),("c",ctypes.c_uint16),("d",ctypes.c_ubyte*8)]
shell=ctypes.WinDLL(sys.argv[1],use_last_error=True)
ole=ctypes.WinDLL(sys.argv[2],use_last_error=True)
fn=shell.SHGetKnownFolderPath
fn.argtypes=[ctypes.POINTER(GUID),wintypes.DWORD,wintypes.HANDLE,ctypes.POINTER(ctypes.c_wchar_p)]
fn.restype=ctypes.c_long
free=ole.CoTaskMemFree
free.argtypes=[ctypes.c_void_p]
free.restype=None
result={}
for key,value in (("APPDATA","3eb685db-65f9-4cf6-a03a-e3ef65729f3d"),("LOCALAPPDATA","f1b32785-6fba-4fcf-9d55-7b8e7f157091")):
    guid=GUID.from_buffer_copy(uuid.UUID(value).bytes_le)
    p=ctypes.c_wchar_p()
    hr=fn(ctypes.byref(guid),0,None,ctypes.byref(p))
    try:
        if hr!=0 or p.value is None:raise RuntimeError("known folder failed: %s %#x"%(key,hr&0xffffffff))
        result[key]=p.value
    finally:
        if p:free(ctypes.cast(p,ctypes.c_void_p))
print(json.dumps(result,sort_keys=True))
"""
def verify_private_known_folders(env,root,system):
    shell=checked_path(system/"shell32.dll",system);ole=checked_path(system/"ole32.dll",system)
    raw=subprocess.check_output([sys.executable,"-I","-B","-c",KNOWN_FOLDER_CODE,str(shell),str(ole)],env=env,text=True,timeout=30)
    actual=json.loads(raw);need(set(actual)=={"APPDATA","LOCALAPPDATA"},"wrong known-folder roster")
    for key in actual:
        expected=P(env[key]);need(P(actual[key])==expected and checked_path(actual[key],root,directory=True)==expected,"known folder escaped private profile: "+key)
    return actual
PRODUCT_RELAY_GIT="68d3e801617007aaf158bd9bf2ccd5c086c09e6c"
PRODUCT_RELAY_TEMPLATE_SHA="0b779a480505b41d8e966227ab6e7841c32bddabf68a1646ec1fa0f66212fa45"
PRODUCT_RELAY_CHILD_SHA="5ef6e949e8e0c28d4f1c6ef9a627d62da13626ea6b6d149ec42f34541872c023"
def product_extraction(source):
    # Extract literal from the real b722 product function, not a rewritten
    # shell relay. Rust's escaped newline consumes following indentation;
    # doubled format braces and the three original substitutions are exact.
    begin='#[cfg(windows)]\nfn windows_launcher_command'
    need(source.count(begin)==1,"ambiguous product relay function")
    start=source.index(begin);end=source.index("\nfn launcher_command",start)
    function=source[start:end]
    need("let path = exe.replace('\\\'', \"''\");" in function,"product path escaping differs")
    need('base64::engine::general_purpose::STANDARD.encode(utf16)' in function and 'script.encode_utf16().flat_map(u16::to_le_bytes)' in function,"product encoding differs")
    need('"powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand {}"' in function,"product launcher flags differ")
    matched=re.search(r'let script = format!\(\n        "(.*?)",\n        provider.name\(\)\n    \);',function,flags=re.S)
    need(matched is not None,"product script template missing")
    template=re.sub(r"\\\n[ \t]*","",matched.group(1))
    need("\\" not in template and "\n" not in template and template.count("{path}")==1 and template.count("{HOOK_ARG}")==1,"unexpected product script escape")
    hook=re.search(r'^const HOOK_ARG: &str = "([a-z0-9-]+)";$',source,flags=re.M)
    need(hook is not None and 'Self::Codex => "codex",' in source,"product Codex literal missing")
    marker='    fn windows_launcher_relays_exact_hook_input_to_a_child_process()'
    need(source.count(marker)==1,"ambiguous original test")
    start=source.index(marker);end=source.index("\n    #[cfg(unix)]",start)
    test=source[start:end]
    fixture=re.search(r'r#"(.*?)"#,',test,flags=re.S)
    event=re.search(r'let event = ("(?:[^"\\]|\\.)*")\.as_bytes\(\);',test)
    args=re.search(r'format!\(("agent-progress\\ncodex\\n\{HOOK_ARG\}")\),',test)
    need(fixture is not None and event is not None and args is not None,"original child fixture/event/args missing")
    need('sandbox.path().join("Judd\'s & tools")' in test and 'dir.join("Hook receiver.exe")' in test,"original literal path differs")
    need('Duration::from_secs(60)' in test and 'hook_json_bytes(&received), event' in test and '"测试.rs"' in test,"original assertions differ")
    return {"template":template,"hook":hook.group(1),"fixture":fixture.group(1).encode("utf-8"),"event":json.loads(event.group(1)).encode("utf-8"),"args":json.loads(args.group(1)).replace("{HOOK_ARG}",hook.group(1)).encode("utf-8")}
def encoded_command(extraction,executable):
    path=str(executable).replace("'","''")
    script=extraction["template"].format("codex",path=path,HOOK_ARG=extraction["hook"])
    return base64.b64encode(script.encode("utf-16-le")).decode("ascii")
def exact_received(extraction,wire,args):
    payload=wire[3:] if wire.startswith(b"\xef\xbb\xbf") else wire
    need(payload==extraction["event"] and json.loads(payload)["path"]=="测试.rs","real PowerShell binary input differs")
    need(args==extraction["args"],"real PowerShell child args differ")
    return {"binaryInputExact":True,"utf8PathExact":True,"crlfExact":True,"oneBOMRemoved":wire.startswith(b"\xef\xbb\xbf"),"argumentsExact":True}

# The actual PowerShell relay is still a pipe-fed original product script.
# Capture its non-authoritative diagnostics in two private native files,
# not pipes which can wait for a descendant's output-handle EOF. CPython
# 3.12.10 _communicate line 1630 was the actual stdout reader join timeout.
# Open write-share denied on CREATE_NEW; after direct process wait and our
# writer close, a read-share-only open proves no child write handle remains.
RELAY_LOG_LIMIT=64*1024
def relay_log_identity(api,handle,path):
    row=api.record(handle)
    need(type(row) is dict and row.get("directory") is False and type(row.get("attributes")) is int and not row["attributes"]&0x410 and row.get("links")==1,"unsafe private relay diagnostic file")
    need(type(row.get("volume")) is int and row["volume"]>0 and re.fullmatch("[a-f0-9]{32}",row.get("fileId","")) is not None and int(row["fileId"],16)!=0,"relay diagnostic native file ID")
    need(type(row.get("creation")) is int and type(row.get("size")) is int and 0<=row["size"]<=RELAY_LOG_LIMIT,"relay diagnostic output bound")
    need(api.path(handle).casefold()==str(path).casefold(),"relay diagnostic canonical path")
    return row
def same_relay_log(before,after):
    # Times other than creation can settle when the final writer closes.
    return all(before.get(key)==after.get(key) for key in ("volume","fileId","creation","links","directory"))
@contextlib.contextmanager
def relay_log_writer(api,path,root):
    import msvcrt
    need(path.parent==root and path.name in ("relay.stdout","relay.stderr"),"foreign relay diagnostic path")
    checked_path(root,directory=True)
    # GENERIC_READ|GENERIC_WRITE, FILE_SHARE_READ, CREATE_NEW,
    # FILE_FLAG_OPEN_REPARSE_POINT|FILE_ATTRIBUTE_NORMAL.
    handle=api.create(str(path),0xc0000000,1,None,1,0x00200080,None)
    need(handle not in (None,ctypes.c_void_p(-1).value),"exclusive relay diagnostic create")
    fd=None
    try:
        checked_path(path,root)
        initial=relay_log_identity(api,handle,path);need(initial["size"]==0,"relay diagnostic not empty before spawn")
        fd=msvcrt.open_osfhandle(handle,os.O_RDWR|os.O_BINARY);handle=None
        file=os.fdopen(fd,"r+b",buffering=0);fd=None
        with file:
            yield file,initial
    finally:
        if fd is not None:os.close(fd)
        if handle is not None:api.release(handle)
def relay_log_after_write(api,file,path,initial):
    import msvcrt
    file.flush();row=relay_log_identity(api,msvcrt.get_osfhandle(file.fileno()),path)
    need(same_relay_log(initial,row),"relay diagnostic writer identity changed")
    return row
def relay_log_read(api,path,root,initial):
    checked_path(path,root)
    handle=api.open(path) # no-write/no-delete share; fail if an inherited writer is still alive
    try:
        row=relay_log_identity(api,handle,path)
        need(same_relay_log(initial,row) and row["size"]==initial["size"],"relay diagnostic file replacement or mutation")
        api.rewind(handle);data=bytearray()
        while chunk:=api.chunk(handle,4096):
            data.extend(chunk);need(len(data)<=row["size"] and len(data)<=RELAY_LOG_LIMIT,"relay diagnostic read overflow")
        need(len(data)==row["size"] and relay_log_identity(api,handle,path)==row,"relay diagnostic output unstable")
        checked_path(path,root)
        auth=api.open(path)
        try:need(relay_log_identity(api,auth,path)==row,"relay diagnostic named identity changed")
        finally:api.release(auth)
        return bytes(data)
    finally:api.release(handle)
def relay_environment_pipe(api,powershell,encoded,event,env,probe,root):
    out=root/"relay.stdout";err=root/"relay.stderr"
    with relay_log_writer(api,out,root) as (stdout,out_id),relay_log_writer(api,err,root) as (stderr,err_id):
        # input= keeps subprocess's actual anonymous stdin PIPE, exact bytes,
        # explicit stdin EOF; with no reader pipes communicate waits directly
        # for the same owned PowerShell process. Bounded 60s test-only window
        # matches the actual Rust case; diagnostics observed >30s startup. No retry.
        result=subprocess.run([str(powershell),"-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",encoded],
            env=env,cwd=probe,input=event,stdout=stdout,stderr=stderr,timeout=60,check=False)
        out_id=relay_log_after_write(api,stdout,out,out_id);err_id=relay_log_after_write(api,stderr,err,err_id)
    # Our writer handles are closed. Successful native no-write-share reopen
    # proves inherited output writers are also closed; otherwise deny.
    output=relay_log_read(api,out,root,out_id);errors=relay_log_read(api,err,root,err_id)
    return result.returncode,hashlib.sha256(output+errors).hexdigest()

def real_relay_environment(probe,workspace,system,git,tools,env,record):
    powershell=check_fixture_tool(tools,"powershell");rustc=check_fixture_tool(tools,"rustc")
    record["stage"]="exact fixed private PowerShell resolution"
    cmd=checked_path(system/"cmd.exe",system);where=checked_path(system/"where.exe",system)
    located=subprocess.check_output([str(cmd),"/d","/c",str(where),"powershell.exe"],env=env,cwd=probe,text=True,timeout=15).splitlines()
    need(len(located)==1 and checked_path(located[0],system)==powershell,"foreign private PowerShell resolution")
    record["cmdPowerShellPath"]=located[0]
    record["stage"]="extract exact existing product relay and child"
    product=subprocess.check_output([str(git),"-C",str(workspace),"show","HEAD:src-tauri/src/agent_progress.rs"])
    need(hashlib.sha1(b"blob "+str(len(product)).encode()+b"\0"+product).hexdigest()==PRODUCT_RELAY_GIT,"wrong existing product relay source")
    ext=product_extraction(product.decode("utf-8"))
    record.update(productGit=PRODUCT_RELAY_GIT,templateSha256=hashlib.sha256(ext["template"].encode()).hexdigest(),childSourceSha256=hashlib.sha256(ext["fixture"]).hexdigest())
    need(record["templateSha256"]==PRODUCT_RELAY_TEMPLATE_SHA and record["childSourceSha256"]==PRODUCT_RELAY_CHILD_SHA,"qualified product relay fixture changed")
    directory=probe/"Judd's & tools";directory.mkdir(exist_ok=False)
    source_file=directory/"relay.rs";exe=directory/"Hook receiver.exe"
    with source_file.open("xb") as f:f.write(ext["fixture"])
    record["stage"]="fixed direct rustc receiver only"
    result=subprocess.run([str(rustc),str(source_file),"-o",str(exe)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=90,check=False)
    record["compileExit"]=result.returncode;record["compileOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
    need(result.returncode==0,"direct Rust receiver compile failed")
    need(file_sha(source_file)==PRODUCT_RELAY_CHILD_SHA,"receiver source changed");check_fixture_tool(tools,"rustc")
    native=shell_link_module();api=native.NativeFileApi();module=sys.modules[__name__]
    record["stage"]="held private single-link receiver image"
    with native.native_hold(module,api,exe,directory,(1,)) as (held,identity):
        digest=native.hash_native(api,held,identity["size"]);record["receiverExeSha256"]=digest
        native.compare_named(module,api,held,exe,directory,identity,(1,))
        pe_header_imports(exe)
        record["stage"]="actual fixed PowerShell encoded environment relay with explicit input EOF"
        encoded=encoded_command(ext,exe)
        exit_code,output_sha=relay_environment_pipe(api,powershell,encoded,ext["event"],env,probe,directory)
        record["powershellExit"]=exit_code;record["powershellOutputSha256"]=output_sha
        record["powershellDiagnostics"]="private native output files, both inherited writer handles closed"
        need(exit_code==0,"real PowerShell environment execution failed")
        record["stage"]="actual receiver binary input and args"
        received=checked_path(directory/"received.bin",directory,regular=True);args=checked_path(directory/"received.args",directory,regular=True)
        need(received.stat().st_size<=4096 and args.stat().st_size<=4096,"receiver output too large")
        record["assertions"]=exact_received(ext,received.read_bytes(),args.read_bytes())
        native.compare_named(module,api,held,exe,directory,identity,(1,))
        need(native.hash_native(api,held,identity["size"])==digest,"receiver image changed")
        check_fixture_tool(tools,"powershell");check_fixture_tool(tools,"rustc")
        record["actualPowerShellEnvironmentRelay"]=True
        # Read-only SxS follows the qualified relay, and still holds the exact
        # receiver (no activation or system policy change).
        record["stage"]="read-only exact SxS context"
        manifest=exact_manifest(exe);proof=probe/"sxs-preflight";proof.mkdir(exist_ok=False)
        record["sxsContextReadOnly"]=sxs_readonly_probe(exe,manifest,proof,digest)
        native.compare_named(module,api,held,exe,directory,identity,(1,))
        need(native.hash_native(api,held,identity["size"])==digest,"receiver image changed")
def fixture_env_probe(root,workspace,system,git,tools):
    # Actual relay environment only; original Rust product launcher and all
    # ordinary tests remain mandatory, no product compile in this preflight.
    probe=root/"fixture-env-probe";probe.mkdir(exist_ok=False)
    record={"actualPowerShellEnvironmentRelay":False,"actualProductRustLauncher":False,"ordinaryRustCompiled":False,"applicationPackage":False,"cargoExecuted":False}
    try:
        record["stage"]="private environment and system exports";env=child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},tools,WINDOWS_COMPILER_TEST,probe_only=True)
        record["knownFolders"]=verify_private_known_folders(env,probe,system)
        need(bool(record["knownFolders"]),"missing exact private known folders")
        record["systemExports"]=system_export_probe(system)
        record["toolchain"]=tools
        real_relay_environment(probe,workspace,system,git,tools,env,record)
        need(record["actualPowerShellEnvironmentRelay"] is True and record["sxsContextReadOnly"]["loaderSuccessNotYetVerified"] is True,"incomplete relay/SxS environment qualification")
    except Exception as exc:
        record["failureType"]=type(exc).__name__
        raise
    finally:
        record["cleanup"]=cleanup_ordinary_profile(probe)
        write(root/"fixture-env-probe.json",record)
        need(ordinary_cleanup_passed(record["cleanup"]),"private relay profile cleanup failed")

def child_env(root,workspace,target,system,git,cwd,row,tools=None,name=None,probe_only=False):
    inherited={"SystemRoot","SYSTEMROOT","WINDIR","ComSpec","COMSPEC","PATHEXT","OS","NUMBER_OF_PROCESSORS","PROCESSOR_ARCHITECTURE","LANG","LC_ALL","TZ"}
    plain={"NEXTEST","NEXTEST_RUN_ID","NEXTEST_PROFILE","NEXTEST_VERSION","NEXTEST_EXECUTION_MODE","NEXTEST_ATTEMPT","NEXTEST_TEST_GROUP","NEXTEST_GLOBAL_SLOT","NEXTEST_TEST_GROUP_SLOT","NEXTEST_TEST_NAME","NEXTEST_BINARY_ID","CARGO_PKG_NAME","CARGO_PKG_VERSION","CARGO_PKG_VERSION_MAJOR","CARGO_PKG_VERSION_MINOR","CARGO_PKG_VERSION_PATCH","CARGO_PKG_VERSION_PRE","CARGO_PKG_AUTHORS","CARGO_PKG_DESCRIPTION","CARGO_PKG_HOMEPAGE","CARGO_PKG_REPOSITORY","CARGO_PKG_LICENSE","CARGO_PKG_LICENSE_FILE","CARGO_PKG_RUST_VERSION","CARGO_PKG_README","CARGO_CRATE_NAME","CARGO_BIN_NAME"}
    env={k:v for k,v in os.environ.items() if k in inherited|plain}
    for k,v in (() if probe_only else os.environ.items()):
        if k=="CARGO_MANIFEST_DIR":
            need(checked_path(v,directory=True)==cwd,"foreign manifest cwd");env[k]=v
        elif k=="CARGO_MANIFEST_PATH":
            need(canonical_under(workspace,v)==cwd/"Cargo.toml","foreign manifest");env[k]=v
        elif k in ("OUT_DIR","CARGO_TARGET_TMPDIR"):
            p=P(v);need(p.is_absolute() and p==P(os.path.abspath(p)) and target in p.parents,"foreign lexical target directory")
            if k=="OUT_DIR":need(row["outDir"] is not None and checked_path(p,directory=True)==P(row["outDir"]),"OUT_DIR differs from actual metadata")
            else:
                need(p==target/"tmp","unexpected target temporary path")
                checked_path(target,directory=True)
                try:p.lstat()
                except FileNotFoundError:pass
                else:checked_path(p,directory=True)
            env[k]=v
        elif k.startswith("CARGO_BIN_EXE_") or k.startswith("NEXTEST_BIN_EXE_"):
            p=canonical_under(target,v);prefix="CARGO_BIN_EXE_" if k.startswith("CARGO_BIN_EXE_") else "NEXTEST_BIN_EXE_"
            name=k[len(prefix):];matches=matching_non_test_names(name,row["nonTest"],os.name=="nt")
            need(len(matches)==1 and P(matches[0][1])==p,"non-test executable differs from actual metadata");env[k]=v
    for n in ("home","home/AppData","home/AppData/Roaming","home/AppData/Local","config","data","cache","runtime","tmp"):(root/n).mkdir(exist_ok=False)
    cfg=root/"gitconfig";cfg.write_bytes(b"")
    paths=[str(system),str(git.parent)]
    if name in WINDOWS_PS_TESTS:
        need(tools is not None,"missing exact fixture tools");paths.insert(1,str(check_fixture_tool(tools,"powershell").parent))
    if name==WINDOWS_COMPILER_TEST:
        env["RUSTC"]=str(check_fixture_tool(tools,"rustc"))
        # Two fixed installed software roots needed by MSVC discovery,
        # not ambient PATH/INCLUDE/LIB/VCINSTALLDIR.
        env["ProgramFiles"]=tools["programFiles"];env["ProgramFiles(x86)"]=tools["programFilesX86"]
    home=root/"home"
    if os.name=="nt":env.update({"SYSTEMROOT":str(system.parent),"WINDIR":str(system.parent),"SYSTEMDRIVE":system.drive,"COMSPEC":str(system/"cmd.exe"),"HOMEDRIVE":home.drive,"HOMEPATH":str(home)[len(home.drive):]})
    env.update({"PATH":os.pathsep.join(paths),"HOME":str(home),"USERPROFILE":str(home),"XDG_CONFIG_HOME":str(root/"config"),"XDG_DATA_HOME":str(root/"data"),"XDG_CACHE_HOME":str(root/"cache"),"XDG_RUNTIME_DIR":str(root/"runtime"),"TMPDIR":str(root/"tmp"),"TMP":str(root/"tmp"),"TEMP":str(root/"tmp"),"APPDATA":str(home/"AppData/Roaming"),"LOCALAPPDATA":str(home/"AppData/Local"),"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":str(cfg),"GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0","RUST_BACKTRACE":"0","NO_COLOR":"1"})
    need("GITDESKTOP_REFACTOR_PREVIEW" not in env and not any(k in env for k in ("GH_TOKEN","GITHUB_TOKEN","OPENAI_API_KEY","GITLAB_TOKEN","GLAB_TOKEN")),"ordinary identity/credential leak")
    return env
def exact_args(args,name=None):
    # Actual pinned nextest normal libtest command, no additional selector,
    # skip, ignored mode or duplicate name. List may request ignored roster.
    if name is None:
        expected=collections.Counter(["--list","--format","terse"])
        need(collections.Counter(args) in (expected,expected+collections.Counter(["--ignored"])) and args.index("--format")+1<len(args) and args[args.index("--format")+1]=="terse","unqualified discovery args")
    else:
        need(collections.Counter(args)==collections.Counter(["--exact",name,"--nocapture"]),"unexpected ordinary libtest arguments")
def pinned_json(path,expected):
    need(type(expected) is str and re.fullmatch("[a-f0-9]{64}",expected) is not None,"missing exact pinned JSON digest")
    checked_path(path,regular=True);need(file_sha(path)==expected,"pinned JSON changed");result=parse_json(path)
    need(file_sha(path)==expected,"pinned JSON changed while reading");return result
def cleanup_ordinary_profile(root):
    # Exactly one private cleanup attempt. Never kill an unowned descendant,
    # retry a held deletion, or turn an unresolved profile into a passing row.
    try:
        shutil.rmtree(root)
        try:root.lstat()
        except FileNotFoundError:return {"removed":True}
        return {"removed":False,"errorType":"profile still exists","errno":None,"winerror":None,"relativePath":None}
    except OSError as error:
        relative=None
        if error.filename:
            try:relative=str(P(error.filename).relative_to(root))
            except (TypeError,ValueError):pass
        return {"removed":False,"errorType":type(error).__name__,"errno":error.errno,
                "winerror":getattr(error,"winerror",None),"relativePath":relative}
def ordinary_cleanup_passed(cleanup):
    return type(cleanup) is dict and set(cleanup)=={"removed"} and cleanup["removed"] is True
def ordinary_terminal_status(native_exit,cleanup):
    # Preserve the actual nonzero libtest result even when cleanup fails.
    if type(native_exit) is int and native_exit!=0:return native_exit
    return 0 if native_exit==0 and type(native_exit) is int and ordinary_cleanup_passed(cleanup) else 1
def ordinary_invocation_passed(row):
    return type(row.get("nativeExit")) is int and row["nativeExit"]==0 and ordinary_cleanup_passed(row.get("cleanup")) and "executionError" in row and row["executionError"] is None and type(row.get("exit")) is int and row["exit"]==0
SHELL_LINK_TEST="git::ops::tests::discard_paths_refuses_windows_shell_namespace_folders"
def shell_link_module():
    p=checked_path(P(__file__).with_name("pr382-windows-native-shell-link-fixture.py"),P(__file__).parent,regular=True)
    spec=importlib.util.spec_from_file_location("shell_link_fixture",p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m
def shell_link_plan(plan,plan_path):
    row=plan["shellLinkFixture"]
    need(type(row) is dict and row.get("path")==str(plan_path.parent/"shell-link-fixture/launch/fixture.exe"),"foreign ordinary shell link fixture")
    return row

def run_wrapper(plan_path,plan_sha,original,args):
    plan=pinned_json(plan_path,plan_sha);workspace=P(plan["workspace"]);target=P(plan["target"]);phase=os.environ["GE_NEXTTEST_ORDINARY_PHASE"]
    need(phase in ("list-full","list-1","list-2","run-1","run-2"),"unexpected wrapper phase")
    row=resolve_invocation(plan,original,checked_path(P.cwd(),directory=True));exe=check_image(row)
    list_call="--list" in args;name=None
    if not list_call:
        need(phase in ("run-1","run-2") and "--exact" in args,"nonordinary invocation")
        expected_path=plan_path.parent/(phase+"-expected.json");expected_sha=os.environ["GE_NEXTTEST_ORDINARY_EXPECTED_SHA"]
        selected=pinned_json(expected_path,expected_sha);hits=[n for k,n in selected if k==row["id"] and n in args]
        need(len(hits)==1,"unexpected/unselected ordinary test");name=hits[0]
    exact_args(args,name)
    root=P(tempfile.mkdtemp(prefix="profile-",dir=plan_path.parent/"profiles"))
    known_folders=None;native_exit=None;execution_error=None
    try:
        env=child_env(root,workspace,target,P(plan["system"]),P(plan["git"]),P(row["cwd"]),row,plan["fixtureTools"],name)
        if name in WINDOWS_KNOWN_FOLDER_TESTS:known_folders=verify_private_known_folders(env,root,P(plan["system"]))
        if name==SHELL_LINK_TEST:
            native=shell_link_module();fixture=shell_link_plan(plan,plan_path)
            with native.held_image(sys.modules[__name__],fixture):
                env["GE_TEST_NATIVE_SHELL_LINK_EXE"]=fixture["path"]
                native_exit=subprocess.run([str(exe),*args],cwd=P(row["cwd"]),env=env,check=False).returncode
        else:native_exit=subprocess.run([str(exe),*args],cwd=P(row["cwd"]),env=env,check=False).returncode
    except Exception as error:
        execution_error=type(error).__name__
        print("ordinary invocation did not return an exact native exit: "+execution_error,file=sys.stderr)
    finally:cleanup=cleanup_ordinary_profile(root)
    if name in WINDOWS_PS_TESTS:check_fixture_tool(plan["fixtureTools"],"powershell")
    if name==WINDOWS_COMPILER_TEST:check_fixture_tool(plan["fixtureTools"],"rustc")
    check_image(row);pinned_json(plan_path,plan_sha)
    if not list_call:pinned_json(expected_path,expected_sha)
    status=ordinary_terminal_status(native_exit,cleanup)
    write(plan_path.parent/"invocations"/(uuid.uuid4().hex+".json"),{"phase":phase,"binary":row["id"],"name":name,"list":list_call,"exit":status,"nativeExit":native_exit,"executionError":execution_error,"cleanup":cleanup,"sha256":row["sha256"],"knownFolders":known_folders})
    if not ordinary_cleanup_passed(cleanup):print("ordinary owned private profile cleanup failed: "+json.dumps(cleanup,sort_keys=True),file=sys.stderr)
    return status
def standalone_fixture_preflight():
    workspace,source=source_host()
    root=checked_path(os.environ["RUNNER_TEMP"],directory=True)/("ge-ordinary-nextest-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"])
    root.mkdir(exist_ok=False)
    try:
        system,git=system_paths();tools=fixed_fixture_tools(system);fixture_env_probe(root,workspace,system,git,tools)
        need(source_host()[1]==source,"ordinary preflight source changed")
        write(root/"fixture-env-preflight-result.json",{"source":source,"fixtureEnvProbeSha256":file_sha(root/"fixture-env-probe.json"),"ordinaryFullRun":False,"applicationPackage":False})
    except Exception as exc:
        write(root/"fixture-env-preflight-failure.json",{"source":source,"failure":type(exc).__name__+": "+str(exc)[:4000],"ordinaryFullRun":False,"applicationPackage":False});raise
# Same-job continuation for the ordinary PR lane. An early genuine
# environment qualification is not portable evidence or a product test.
PREFLIGHT_RESULT="fixture-env-preflight-result.json"
PREFLIGHT_PROBE="fixture-env-probe.json"
PREFLIGHT_FAILURE="fixture-env-preflight-failure.json"
PREFLIGHT_CONSUMED="fixture-env-preflight-consumed.json"
PREFLIGHT_MODE="ordinary-windows-same-job-clean-first-v1"
def ordinary_private_root():
    e=os.environ
    need(re.fullmatch(r"[1-9]\d*",e.get("GITHUB_RUN_ID","")) is not None and re.fullmatch(r"[1-9]\d*",e.get("GITHUB_RUN_ATTEMPT","")) is not None,"wrong private run/attempt")
    temp=checked_path(e["RUNNER_TEMP"],directory=True)
    return temp/("ge-ordinary-nextest-"+e["GITHUB_RUN_ID"]+"-"+e["GITHUB_RUN_ATTEMPT"])

def ordinary_preflight_binding(root,workspace,source):
    e=os.environ
    runner=e.get("RUNNER_NAME","")
    need(e.get("GITHUB_JOB")=="test" and isinstance(runner,str) and 0<len(runner)<=128 and all(c.isprintable() for c in runner),"wrong ordinary preflight job or runner")
    temp=checked_path(e["RUNNER_TEMP"],directory=True)
    need(root==ordinary_private_root() and root.parent==temp and checked_path(root,temp,directory=True)==root,"wrong exact ordinary private root")
    need(checked_path(workspace,directory=True)==workspace,"wrong ordinary preflight workspace")
    return {"policy":PREFLIGHT_MODE,"source":source,"job":e["GITHUB_JOB"],"runnerName":runner,"root":str(root),"workspace":str(workspace)}

def preflight_sha(value):
    return type(value) is str and re.fullmatch(r"[a-f0-9]{64}",value) is not None and value!="0"*64

def validate_preflight_probe(probe,root,tools):
    need(type(probe) is dict and set(probe)=={"actualPowerShellEnvironmentRelay","actualProductRustLauncher","ordinaryRustCompiled","applicationPackage","cargoExecuted","stage","knownFolders","systemExports","toolchain","cmdPowerShellPath","productGit","templateSha256","childSourceSha256","compileExit","compileOutputSha256","receiverExeSha256","powershellExit","powershellOutputSha256","powershellDiagnostics","assertions","sxsContextReadOnly","cleanup"},"incomplete or foreign ordinary preflight report")
    need(probe["actualPowerShellEnvironmentRelay"] is True and all(probe[k] is False for k in ("actualProductRustLauncher","ordinaryRustCompiled","applicationPackage","cargoExecuted")),"preflight execution scope not exact")
    need(probe["stage"]=="read-only exact SxS context" and ordinary_cleanup_passed(probe["cleanup"]),"preflight stage or cleanup incomplete")
    need(probe["toolchain"]==tools and tools["powershellSha"]==QUALIFIED_POWERSHELL_SHA and tools["rustcSha"]==QUALIFIED_RUSTC_SHA and P(probe["cmdPowerShellPath"])==P(tools["powershell"]),"preflight toolchain changed")
    home=root/"fixture-env-probe"/"home"/"AppData"
    need(type(probe["knownFolders"]) is dict and set(probe["knownFolders"])=={"APPDATA","LOCALAPPDATA"} and P(probe["knownFolders"]["APPDATA"])==home/"Roaming" and P(probe["knownFolders"]["LOCALAPPDATA"])==home/"Local","foreign preflight known folders")
    exports=probe["systemExports"]
    need(type(exports) is list and exports==[{"module":"kernelbase.dll","exports":["CompareObjectHandles"],"system32PathVerified":True},{"module":"kernel32.dll","exports":["CreatePipe","GetNamedPipeInfo"],"system32PathVerified":True}] and all(type(x) is dict and x["system32PathVerified"] is True for x in exports),"preflight System32 exports incomplete")
    need(probe["productGit"]==PRODUCT_RELAY_GIT and probe["templateSha256"]==PRODUCT_RELAY_TEMPLATE_SHA and probe["childSourceSha256"]==PRODUCT_RELAY_CHILD_SHA,"preflight product/receiver source changed")
    need(type(probe["compileExit"]) is int and probe["compileExit"]==0 and type(probe["powershellExit"]) is int and probe["powershellExit"]==0 and all(preflight_sha(probe[k]) for k in ("compileOutputSha256","receiverExeSha256","powershellOutputSha256")),"preflight actual receiver or relay incomplete")
    need(probe["powershellDiagnostics"]=="private native output files, both inherited writer handles closed","preflight diagnostic writers not closed")
    assertions=probe["assertions"]
    need(type(assertions) is dict and set(assertions)=={"binaryInputExact","utf8PathExact","crlfExact","oneBOMRemoved","argumentsExact"} and all(assertions[k] is True for k in ("binaryInputExact","utf8PathExact","crlfExact","argumentsExact")) and type(assertions["oneBOMRemoved"]) is bool,"preflight real relay assertions incomplete")
    sxs=probe["sxsContextReadOnly"]
    need(type(sxs) is dict and set(sxs)=={"manifestSha256","sameNameSibling","imageSha256","assemblyDependency","probeInput","exeLoaderDiscoveryNotYetVerified","createActCtx","queryActCtx","activated","globalChanged","loaderSuccessNotYetVerified","assemblyCount","rootManifestExact"},"preflight activation context incomplete")
    need(sxs["manifestSha256"]==SXS_SHA and sxs["imageSha256"]==probe["receiverExeSha256"] and sxs["assemblyDependency"]=="Microsoft.Windows.Common-Controls/6.0.0.0/amd64" and sxs["probeInput"]=="exact-sibling-manifest-path","foreign preflight activation context")
    need(all(sxs[k] is True for k in ("sameNameSibling","exeLoaderDiscoveryNotYetVerified","createActCtx","queryActCtx","loaderSuccessNotYetVerified","rootManifestExact")) and all(sxs[k] is False for k in ("activated","globalChanged")) and type(sxs["assemblyCount"]) is int and 2<=sxs["assemblyCount"]<=16,"preflight activation context is not exact read-only proof")

def bounded_preflight_json(path,digest):
    checked_path(path,regular=True)
    need(0<path.stat().st_size<=32768 and preflight_sha(digest),"invalid bounded preflight receipt")
    return pinned_json(path,digest)

def ordinary_step_outputs(values):
    output=checked_path(os.environ["GITHUB_OUTPUT"],checked_path(os.environ["RUNNER_TEMP"],directory=True),regular=True)
    need(all(re.fullmatch(r"[a-z_]+",k) and re.fullmatch(r"(?:[a-f0-9]{32}|[a-f0-9]{64}|true|false)",v) for k,v in values.items()),"invalid ordinary step output")
    with output.open("a",encoding="utf-8",newline="\n") as f:
        for k,v in values.items():f.write(k+"="+v+"\n")

def qualified_ordinary_preflight():
    workspace,source=source_host();root=ordinary_private_root()
    need(os.environ.get("GITHUB_JOB")=="test","wrong ordinary preflight job")
    root.mkdir(exist_ok=False)
    try:
        binding=ordinary_preflight_binding(root,workspace,source)
        system,git=system_paths();tools=fixed_fixture_tools(system)
        fixture_env_probe(root,workspace,system,git,tools)
        need(source_host()==(workspace,source) and ordinary_preflight_binding(root,workspace,source)==binding,"ordinary preflight source or runner changed")
        need({p.name for p in root.iterdir()}=={PREFLIGHT_PROBE},"unexpected private preflight contents")
        probe_sha=file_sha(checked_path(root/PREFLIGHT_PROBE,root,regular=True))
        validate_preflight_probe(bounded_preflight_json(root/PREFLIGHT_PROBE,probe_sha),root,tools)
        nonce=uuid.uuid4().hex;need(re.fullmatch(r"[a-f0-9]{32}",nonce) is not None and nonce!="0"*32,"ordinary preflight nonce failed")
        receipt={"binding":binding,"nonce":nonce,"fixtureEnvProbeSha256":probe_sha,"ordinaryFullRun":False,"applicationPackage":False}
        write(root/PREFLIGHT_RESULT,receipt)
        receipt_sha=file_sha(checked_path(root/PREFLIGHT_RESULT,root,regular=True))
        need(bounded_preflight_json(root/PREFLIGHT_RESULT,receipt_sha)==receipt,"ordinary preflight receipt changed")
        ordinary_step_outputs({"receipt_sha":receipt_sha,"probe_sha":probe_sha,"receipt_nonce":nonce})
    except Exception as exc:
        write(root/PREFLIGHT_FAILURE,{"source":source,"failure":type(exc).__name__+": "+str(exc)[:4000],"ordinaryFullRun":False,"applicationPackage":False});raise

def consume_ordinary_preflight(root,workspace,source,tools):
    binding=ordinary_preflight_binding(root,workspace,source)
    need({p.name for p in root.iterdir()}=={PREFLIGHT_PROBE,PREFLIGHT_RESULT},"unexpected, failed, or already consumed ordinary preflight root")
    e=os.environ;receipt_sha=e.get("GE_WINDOWS_PREFLIGHT_RECEIPT_SHA");probe_sha=e.get("GE_WINDOWS_PREFLIGHT_PROBE_SHA");nonce=e.get("GE_WINDOWS_PREFLIGHT_NONCE")
    need(preflight_sha(receipt_sha) and preflight_sha(probe_sha) and type(nonce) is str and re.fullmatch(r"[a-f0-9]{32}",nonce) is not None and nonce!="0"*32,"missing exact same-job preflight step outputs")
    receipt=bounded_preflight_json(root/PREFLIGHT_RESULT,receipt_sha)
    expected={"binding":binding,"nonce":nonce,"fixtureEnvProbeSha256":probe_sha,"ordinaryFullRun":False,"applicationPackage":False}
    need(type(receipt) is dict and canonical_sha(receipt)==canonical_sha(expected),"foreign ordinary preflight source/runner/attempt or receipt")
    validate_preflight_probe(bounded_preflight_json(root/PREFLIGHT_PROBE,probe_sha),root,tools)
    consumed={"binding":binding,"nonce":nonce,"receiptSha256":receipt_sha,"fixtureEnvProbeSha256":probe_sha,"ordinaryFullRun":False,"applicationPackage":False}
    # Exclusive local marker, no second preflight and no alternate-host receipt.
    write(root/PREFLIGHT_CONSUMED,consumed)
    consumed_sha=file_sha(checked_path(root/PREFLIGHT_CONSUMED,root,regular=True))
    verify_consumed_preflight(root,workspace,source,{"receipt":receipt,"receiptSha256":receipt_sha,"probeSha256":probe_sha,"consumed":consumed,"consumedSha256":consumed_sha})
    return {"receipt":receipt,"receiptSha256":receipt_sha,"probeSha256":probe_sha,"consumed":consumed,"consumedSha256":consumed_sha}

def verify_consumed_preflight(root,workspace,source,proof):
    need(ordinary_preflight_binding(root,workspace,source)==proof["receipt"]["binding"],"ordinary preflight runner changed after consumption")
    need(canonical_sha(bounded_preflight_json(root/PREFLIGHT_RESULT,proof["receiptSha256"]))==canonical_sha(proof["receipt"]),"ordinary preflight receipt changed after consumption")
    bounded_preflight_json(root/PREFLIGHT_PROBE,proof["probeSha256"])
    need(canonical_sha(bounded_preflight_json(root/PREFLIGHT_CONSUMED,proof["consumedSha256"]))==canonical_sha(proof["consumed"]),"ordinary preflight consumption changed")

def ordinary_evidence_present():
    # Logs remain authoritative if failure happened before a private root or
    # any receipt was created; never upload an unrelated path in its place.
    root=ordinary_private_root()
    try:root.lstat()
    except FileNotFoundError:
        ordinary_step_outputs({"evidence":"false"});return
    checked_path(root,root.parent,directory=True)
    found=False
    for name in (PREFLIGHT_PROBE,PREFLIGHT_RESULT,PREFLIGHT_FAILURE,PREFLIGHT_CONSUMED,"shell-link-fixture-result.json","shell-link-fixture-failure.json","shell-link-fixture-cleanup.json","plan.json","cargo.json","binaries.json","ordinary-result.json"):
        p=root/name
        try:p.lstat()
        except FileNotFoundError:continue
        checked_path(p,root,regular=True);found=True
    ordinary_step_outputs({"evidence":"true" if found else "false"})

def orchestrate(after_preflight=False):
    workspace,source=source_host();target=workspace/"src-tauri/target"
    root=ordinary_private_root();preflight=None
    if after_preflight:
        system,git=system_paths();tools=fixed_fixture_tools(system)
        preflight=consume_ordinary_preflight(root,workspace,source,tools)
        (root/"profiles").mkdir();(root/"invocations").mkdir()
    else:
        root.mkdir(exist_ok=False);(root/"profiles").mkdir();(root/"invocations").mkdir()
        try:system,git=system_paths();tools=fixed_fixture_tools(system);fixture_env_probe(root,workspace,system,git,tools)
        except Exception as exc:
            write(root/PREFLIGHT_FAILURE,{"source":source,"failure":type(exc).__name__+": "+str(exc)[:4000],"ordinaryFullRun":False,"applicationPackage":False});raise
    try:fixture=shell_link_module().prepare(sys.modules[__name__],root,workspace,system,git,tools)
    except Exception as exc:
        cleanup=cleanup_ordinary_profile(root/"shell-link-fixture") if (root/"shell-link-fixture").exists() else {"removed":True}
        write(root/"shell-link-fixture-failure.json",{"source":source,"failure":type(exc).__name__+": "+str(exc)[:400],"cleanup":cleanup,"ordinaryFullRun":False,"applicationPackage":False});raise
    try:
        cargo=shutil.which("cargo");need(cargo,"cargo unavailable");cargo=str(P(cargo).resolve(strict=True))
        def call(args,stdout,env=None,require_success=True):
            with stdout.open("xb") as out:r=subprocess.run([cargo,*args],cwd=workspace,env=env,stdout=out,check=False)
            if require_success:need(r.returncode==0,"ordinary cargo/nextest stage failed: "+args[0])
            return r.returncode
        need("cargo-nextest 0.9.151 " in subprocess.check_output([cargo,"nextest","--version"],cwd=workspace,text=True),"wrong nextest version")
        binaries=root/"binaries.json";metadata=root/"cargo.json"
        call(["metadata","--format-version","1","--manifest-path","src-tauri/Cargo.toml"],metadata)
        call(["nextest","list","--manifest-path","src-tauri/Cargo.toml","--list-type","binaries-only","--message-format","json"],binaries)
        rows=binary_roster(parse_json(binaries),parse_json(metadata),workspace,checked_path(target,directory=True))
        plan=root/"plan.json"
        write(plan,{"source":source,"workspace":str(workspace),"target":str(target),"system":str(system),"git":str(git),"fixtureTools":tools,"shellLinkFixture":fixture,"rows":stage(rows,root/"images",system)})
        plan_sha=file_sha(plan)
        runner=[sys.executable,"-B",str(checked_path(P(__file__),regular=True)),"wrap",str(plan),plan_sha]
        need(all(not any(c.isspace() for c in x) for x in runner),"ambiguous target runner token")
        env=dict(os.environ);need(not env.get(RUNNER_ENV),"ambient target runner forbidden");env[RUNNER_ENV]=" ".join(runner)
        reuse=["--binaries-metadata",str(binaries),"--cargo-metadata",str(metadata)];lists={}
        for phase,part in (("list-full",[]),("list-1",["--partition","slice:1/2"]),("list-2",["--partition","slice:2/2"])):
            p=root/(phase+".json");env["GE_NEXTTEST_ORDINARY_PHASE"]=phase
            call(["nextest","list",*reuse,*part,"--message-format","json"],p,env);lists[phase]=test_roster(parse_json(p),rows)
        for phase in ("list-full","list-1","list-2"):
            actual=[parse_json(p) for p in (root/"invocations").iterdir()]
            actual=[x for x in actual if x["phase"]==phase]
            need(actual and all(x["list"] and ordinary_invocation_passed(x) for x in actual) and {x["binary"] for x in actual}==set(rows),"actual wrapper discovery missing/failed")
        full=partition_check(lists["list-full"],lists["list-1"],lists["list-2"])
        need(sum(name==SHELL_LINK_TEST for _,name in full)==1,"missing exact native shell link discard test")
        failures=[]
        for i in (1,2):
            phase=f"run-{i}";env["GE_NEXTTEST_ORDINARY_PHASE"]=phase;expected=lists[f"list-{i}"][1];expected_path=root/(phase+"-expected.json");write(expected_path,sorted(expected));expected_sha=file_sha(expected_path)
            env["GE_NEXTTEST_ORDINARY_EXPECTED_SHA"]=expected_sha
            code=call(["nextest","run",*reuse,"--partition",f"slice:{i}/2","--no-fail-fast"],root/(phase+".stdout"),env,require_success=False)
            observed=[parse_json(p) for p in (root/"invocations").iterdir()]
            got=collections.Counter((x["binary"],x["name"]) for x in observed if x["phase"]==phase and not x["list"] and ordinary_invocation_passed(x))
            attempts=[x for x in observed if x["phase"]==phase and not x["list"]]
            pinned_json(expected_path,expected_sha);pinned_json(plan,plan_sha)
            if code!=0 or got!=collections.Counter(expected) or len(attempts)!=len(expected):failures.append(phase)
        need(not failures,"ordinary actual execution missing/duplicate/failing: "+",".join(failures))
        for row in pinned_json(plan,plan_sha)["rows"].values():check_image(row)
        with shell_link_module().held_image(sys.modules[__name__],shell_link_plan(pinned_json(plan,plan_sha),plan)):pass
    finally:
        cleanup=cleanup_ordinary_profile(root/"shell-link-fixture")
        write(root/"shell-link-fixture-cleanup.json",cleanup)
        need(ordinary_cleanup_passed(cleanup),"native shell link fixture cleanup failed")
    need(source_host()[1]==source,"ordinary source changed")
    if preflight is not None:verify_consumed_preflight(root,workspace,source,preflight)
    write(root/"ordinary-result.json",{"source":source,"fullCount":len(full),"ignoredCount":len(lists["list-full"][2]),"shardCounts":[len(lists["list-1"][1]),len(lists["list-2"][1])],"oneBuild":True,"allOrdinarySelectedPassed":True,"historicalAdmission":False,"applicationPackage":False})
if __name__=="__main__":
    if sys.argv[1:]==["orchestrate"]:orchestrate()
    elif sys.argv[1:]==["fixture-preflight"]:standalone_fixture_preflight()
    elif sys.argv[1:]==["fixture-preflight-ordinary"]:qualified_ordinary_preflight()
    elif sys.argv[1:]==["orchestrate-after-preflight"]:orchestrate(after_preflight=True)
    elif sys.argv[1:]==["ordinary-evidence-present"]:ordinary_evidence_present()
    elif len(sys.argv)>=6 and sys.argv[1]=="wrap":sys.exit(run_wrapper(P(sys.argv[2]),sys.argv[3],sys.argv[4],sys.argv[5:]))
    else:raise SystemExit("exact orchestrator/wrapper")
