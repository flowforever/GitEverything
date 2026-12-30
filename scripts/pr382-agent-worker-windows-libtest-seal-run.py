#!/usr/bin/env python3
"""Exact hosted Windows Rust libtest only, no App/package/provider or grant.
PE/manifest/private-env helpers retained verbatim from previously successful
inactive-dialog Windows retained consumer runner f4d62bd8cd7457324c810a13e535458f83b2a64a.
New image is actually examined and sealed before test execution.
"""
import ctypes,hashlib,json,os,pathlib,platform as host_platform,re,shutil,struct,subprocess,sys
P=pathlib.Path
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

def execute(args,out,err,env=None,timeout=3600):
    # Evidence file creation is exclusive, one run only. No shell expansion.
    with out.open("xb") as a,err.open("xb") as b:
        proc=subprocess.run([str(x) for x in args],cwd=P(args[0]).parent,env=env,stdout=a,stderr=b,timeout=timeout,check=False)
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
        path=P(buf.value).resolve(strict=True);need(str(path).casefold()==str(system/dll).casefold() and path.is_file() and not getattr(path.lstat(),"st_file_attributes",0)&0x400,"loaded standard module not exact System32 file")
        for name in exports:
            need(proc(h,name.encode("ascii")),"expected exact source-backed system export absent")
        out.append({"module":dll,"exports":list(exports),"system32PathVerified":True})
    return out

def source_pin():
    need(sys.platform=="win32" and host_platform.machine().lower() in ("amd64","x86_64"),"wrong Windows libtest host")
    need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","wrong native host/repository")
    need(os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_REF")=="refs/heads/test/refactor-agent-worker-source-validation-20261230" and os.environ.get("GITHUB_JOB")=="windows","wrong exact first-attempt event/branch/job")
    git=lambda *args:subprocess.check_output(["git",*args],text=True).strip()
    source=os.environ["EXPECTED_SHA"];tree=os.environ["EXPECTED_TREE"]
    need(git("rev-parse","HEAD")==source and git("rev-parse","HEAD^{tree}")==tree and not git("status","--porcelain"),"source tree drift")
    v=sys.getwindowsversion()
    need((v.major,v.minor,v.build)==(10,0,26100),"unexpected Windows 2025 native host")
    need(bool(os.environ.get("ImageVersion")),"actual runner image version missing")
    return {"source":source,"tree":tree,"run":os.environ["GITHUB_RUN_ID"],"attempt":1,"runnerImage":os.environ["ImageVersion"],"windowsVersion":f"{v.major}.{v.minor}.{v.build}","toolchain":"1.98.0"}
def allowed_image(actual):
    # The prior reviewed loader remedy applies only to this concrete native
    # console PE and an actual TaskDialogIndirect import, no embedded or delay
    # import redirection, and no local/non-reviewed runtime DLL. Do not
    # assume older image symbols/count/hash; record all actual imports.
    allowed=set(WINDOWS_SYSTEM_IMPORTS+["api-ms-win-core-handle-l1-1-0.dll"])
    need(set(actual["imports"])<=allowed and actual["comctl32TaskDialogIndirect"] is True and not actual["resourceDirectoryPresent"] and not actual["delayImportDirectoryPresent"],"new actual PE not covered by prior Common-Controls loader controls")
def seal(cargo_path,root,proof):
    meta=source_pin();proof.mkdir(mode=0o700,exist_ok=False);root.mkdir(mode=0o700,exist_ok=False)
    data=[json.loads(l) for l in cargo_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    need([x["success"] for x in data if x.get("reason")=="build-finished"]==[True],"actual cargo compile not successful")
    units=[x for x in data if x.get("reason")=="compiler-artifact" and x.get("target",{}).get("name")=="gitdesktop_lib" and x.get("profile",{}).get("test") is True and x.get("executable")]
    need(len(units)==1 and units[0].get("fresh") is False,"missing unique freshly compiled exact Rust libtest executable")
    src=P(units[0]["executable"]).resolve(strict=True)
    expected_dir=(P.cwd()/"src-tauri"/"target"/"debug"/"deps").resolve(strict=True)
    need(src.parent==expected_dir and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+\.exe",src.name) is not None,"foreign libtest compiler executable")
    plain_reuse_file(src);need(0<src.stat().st_size<=256*1024*1024,"unexpected libtest size")
    exe=root/"combined-libtest.exe";shutil.copyfile(src,exe);plain_reuse_file(exe);digest=file_sha(exe)
    need(digest==file_sha(src) and exe.stat().st_size==src.stat().st_size,"compiled image copy mismatch")
    write(proof/"sealed-image.json",{**meta,"compiledName":src.name,"name":exe.name,"bytes":exe.stat().st_size,"sha256":digest,"actualCompilerArtifactFresh":units[0]["fresh"],"cargoJsonSha256":file_sha(cargo_path),"compileCount":1,"testExecuted":False,"applicationPackage":False})
    actual=pe_header_imports(exe,include_symbols=True)
    write(proof/"actual-pe-imports.json",actual)
    # If imports are unexpected the already copied/sealed EXE and actual
    # report remain available for separate review; never load on mismatch.
    allowed_image(actual)
    write(proof/"pe-scope.json",{"canonicalSha256":canonical_sha(actual),"normalImportsOnly":True,"actualComctl32TaskDialogIndirect":True,"reviewedLoaderScopeApplicable":True})
def run(root,proof,receipt,roster):
    meta=source_pin();sealed=json.loads((receipt/"sealed-image.json").read_text(encoding="utf8"));need(all(sealed[k]==v for k,v in meta.items()),"sealed source/host mismatch")
    exe=root/sealed["name"];plain_reuse_file(exe);digest=sealed["sha256"]
    need(file_sha(exe)==digest and exe.stat().st_size==sealed["bytes"] and set(root.iterdir())=={exe},"exact early sealed libtest changed")
    actual=pe_header_imports(exe,include_symbols=True);need(actual==json.loads((receipt/"actual-pe-imports.json").read_text(encoding="utf8")),"actual sealed PE differs");allowed_image(actual)
    need(canonical_sha(actual)==json.loads((receipt/"pe-scope.json").read_text(encoding="utf8"))["canonicalSha256"],"sealed PE proof mismatch")
    proof.mkdir(mode=0o700,exist_ok=False)
    profile=proof.parent/"private-combined-windows-native-tests";profile.mkdir(mode=0o700,exist_ok=False);env=private_env(profile)
    buf=ctypes.create_unicode_buffer(32768);fn=ctypes.WinDLL("kernel32",use_last_error=True).GetSystemDirectoryW
    fn.argtypes=[ctypes.c_wchar_p,ctypes.c_uint];fn.restype=ctypes.c_uint
    n=fn(buf,len(buf));need(0<n<len(buf),"actual system directory unavailable")
    system=P(buf.value).resolve(strict=True);need(system==P(env.get("SystemRoot",env.get("SYSTEMROOT",""))).resolve(strict=True)/"System32","foreign Windows system directory")
    apis=[name for name in actual["imports"] if name.startswith("api-ms-win-")]
    present=[{"name":name,"present":(system/name).is_file()} for name in actual["imports"] if name not in apis]
    need(all(x["present"] for x in present),"actual normal import system DLL missing")
    exports=system_export_probe(system)
    git_exe=system.parent.parent/"Program Files"/"Git"/"cmd"/"git.exe"
    need(git_exe.is_file() and not git_exe.is_symlink() and not getattr(git_exe.lstat(),"st_file_attributes",0)&0x400 and str(git_exe.resolve(strict=True)).casefold()==str(git_exe).casefold(),"exact hosted Git executable unavailable")
    env["PATH"]=os.pathsep.join([str(system),str(git_exe.parent)])
    manifest=exact_manifest(exe);need(set(root.iterdir())=={exe,manifest},"foreign sibling beside sealed image/manifest")
    sxs_readonly_probe(exe,manifest,proof,digest)
    write(proof/"native-image.json",{**meta,"imageSha256":digest,"manifestSha256":SXS_SHA,"actualPECanonicalSha256":canonical_sha(actual),"apiSetContracts":apis,"systemDllPresence":present,"sourceBackedExports":exports,"loadedAPISetMappingClaimed":False,"privateSystem32AndFixedGitPath":True,"privateImageWorkingDirectory":True,"applicationPackage":False})
    def unchanged():
        plain_reuse_file(exe);plain_reuse_file(manifest);need(file_sha(exe)==digest and file_sha(manifest)==SXS_SHA and set(root.iterdir())=={exe,manifest},"sealed image or manifest changed")
    unchanged();out=proof/"native-listed.txt";err=proof/"native-listed.stderr"
    code=execute([exe,"--list","--format","terse"],out,err,env,timeout=40);unchanged()
    write(proof/"native-list-status.json",{**windows_exit(code),"imageSha256":digest});need(code==0,"actual sealed libtest listing failed")
    names=list_roster(out.read_text(encoding="utf8"));plan=json.loads(roster.read_text(encoding="utf8"));selected=plan["nativeTestsByPlatform"]["windows"]
    need(len(selected)==len(set(selected))==plan["nativeCounts"]["windows"]==31 and set(selected)<=set(names),"exact 31 reviewed native names absent")
    write(proof/"native-roster.json",{"compiledTotal":len(names),"selected":selected,"unrelatedExecuted":False})
    unchanged();out=proof/"native-tests.log";err=proof/"native-tests.stderr"
    code=execute([exe,"--exact","--test-threads=1",*selected],out,err,env,timeout=1000);unchanged()
    write(proof/"native-test-status.json",{**windows_exit(code),"imageSha256":digest,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
    result=parse_results(out.read_text(encoding="utf8"),selected);need(code==0 and result["passed"]+result["filtered"]==len(names),"actual selected Windows native exit/accounting failed")
    write(proof/"native-result.json",{**result,**meta,"selected":selected,"imageSha256":digest,"manifestSha256":SXS_SHA,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"testOnly":True})
if __name__=="__main__":
    args=sys.argv[1:]
    if len(args)==4 and args[0]=="seal":seal(*(P(x).resolve() for x in args[1:]))
    elif len(args)==5 and args[0]=="run":run(*(P(x).resolve() for x in args[1:]))
    else:raise SystemExit("exact seal or run arguments required")
