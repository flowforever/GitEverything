#!/usr/bin/env python3
"""One exact affected Rust libtest; no app, Worker, provider, real grant or package."""
import ctypes,hashlib,json,os,pathlib,platform as host_platform,re,shutil,struct,subprocess,sys,zipfile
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

def select(plan,names,platform):
    expected=plan["platforms"][platform]
    need(len(names)==len(set(names))==expected["expectedAfterDialogCount"] and canonical_sha(sorted(names))==expected["expectedAfterDialogCanonicalSha256"],"whole compiled affected-dialog roster differs")
    selected=sorted(n for n in names if n in plan["selectedPerPlatform"])
    need(selected==expected["selectedNames"]==plan["selectedPerPlatform"] and len(selected)==4,"exact affected dialog test roster differs")
    return selected
def canonical_sha(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(",",":")).encode()).hexdigest()
def exact_new_pe(image,p):
    expected=p["actualPE"];need({k:v for k,v in image.items() if k!="symbolsByDescriptor"}==expected and canonical_sha(image)==p["actualPECanonicalSha256"],"exact independently approved observed PE differs")
    need(expected["imports"]==sorted(WINDOWS_SYSTEM_IMPORTS+["api-ms-win-core-handle-l1-1-0.dll"]) and expected["importDescriptors"]==25 and expected["duplicateImports"]=={"kernel32.dll":2} and expected["comctl32TaskDialogIndirect"] is True and expected["delayImportDirectoryPresent"] is expected["resourceDirectoryPresent"] is False,"reviewed normal import scope differs")
    rows=image["symbolsByDescriptor"];need(sum(len(r["entries"]) for r in rows)==402 and [r for r in rows if r["dll"]=="api-ms-win-core-handle-l1-1-0.dll"]==[{"dll":"api-ms-win-core-handle-l1-1-0.dll","entries":[{"name":"CompareObjectHandles"}]}],"exact new handle API-set symbol differs")
def exact_event(plan,token):
    need(sys.platform=="win32" and host_platform.machine().lower() in ("amd64","x86_64") and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179" and os.environ.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and os.environ.get("GITHUB_REF")=="refs/heads/"+plan["branch"] and os.environ.get("GITHUB_SHA")==os.environ.get("EXPECTED_SHA") and bool(os.environ.get("GH_TOKEN"))==token,"wrong exact hosted consumer scope")
def exact_host(p):
    v=sys.getwindowsversion()
    need((v.major,v.minor,v.build)==(10,0,26100) and os.environ.get("ImageVersion")==p["runnerImageVersion"],"different hosted Windows image/OS; no execution")
    return {"imageVersion":os.environ["ImageVersion"],"windowsVersion":f"{v.major}.{v.minor}.{v.build}","sameQualifiedRunnerImageVersion":True,"architecture":"AMD64","producerToolchain":p["toolchain"],"consumerCompilerUsed":False}
def root_for(path):
    temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(path==temp/"dialog-retained-image-input" and temp.is_dir() and not temp.is_symlink(),"wrong exact retained input root")
    return temp
def fetch_archive(id,path,size,digest,p):
    need(id in (p["rawArtifact"],p["imageArtifact"]) and 0<size<=40*1024*1024,"wrong bounded artifact")
    with path.open("xb") as f:
        proc=subprocess.run(["gh","api","--method","GET",f"repos/flowforever/GitEverything/actions/artifacts/{id}/zip"],stdout=f,stderr=subprocess.PIPE,timeout=180,check=False)
    plain_reuse_file(path);need(proc.returncode==0 and path.stat().st_size==size and file_sha(path)==digest,"retained exact archive download differs")
def checked_zip(path,names,limit):
    z=zipfile.ZipFile(path);info=z.infolist()
    need(len(info)==len(names)==len(set(z.namelist())) and set(z.namelist())==set(names) and all(not x.is_dir() and (x.external_attr>>16)&0o170000 not in (0o120000,0o060000,0o010000) for x in info) and sum(x.file_size for x in info)<=limit and z.testzip() is None,"wrong bounded exact ZIP roster or CRC")
    return z
RAW_PREFIX="plugin-next-dedicated-pipes-xpc-proof/"
RAW_NAMES={RAW_PREFIX+x for x in ("cargo-build.jsonl","early-seal-upload.json","cargo-build.stderr","native-pe-observed.json","native-toolchain-discovery.json")}|{"plugin-next-dedicated-pipes-xpc-scope.json","plugin-next-dedicated-pipes-xpc-rust.txt"}
def verify_sealed_archives(image_zip,raw_zip,p):
    plain_reuse_file(image_zip);plain_reuse_file(raw_zip)
    need(image_zip.stat().st_size==p["imageArchiveBytes"] and file_sha(image_zip)==p["imageArchiveSha256"] and raw_zip.stat().st_size==p["rawArchiveBytes"] and file_sha(raw_zip)==p["rawArchiveSha256"],"exact producer archives differ")
    with checked_zip(image_zip,{"dialog-libtest.exe","image-seal.json"},p["seal"]["bytes"]+8192) as z,checked_zip(raw_zip,RAW_NAMES,2*1024*1024) as raw:
        seal=json.loads(z.read("image-seal.json"));observed=json.loads(raw.read(RAW_PREFIX+"native-pe-observed.json"));tool=json.loads(raw.read(RAW_PREFIX+"native-toolchain-discovery.json"))
        scope=json.loads(raw.read("plugin-next-dedicated-pipes-xpc-scope.json"));early=json.loads(raw.read(RAW_PREFIX+"early-seal-upload.json"))
        need(early=={"seal":seal,"sealedArtifactID":p["imageArtifact"],"sealedArtifactDigest":p["imageArchiveSha256"],"sealedBeforeList":True},"exact early upload receipt differs")
        need(seal==p["seal"] and tool==p["toolchain"] and all(scope[k]==seal[k] for k in ("sourceSha","sourceTree","productParent","productTree")),"retained exact producer source/host seal differs")
        need(seal["executedAtSeal"] is False and seal["nativeTestsExecutedAtSeal"]==0 and seal["freshCompile"] is True and observed["executionQualified"] is False and observed["imageSha256"]==seal["sha256"],"qualification did not remain nonexecuting")
        need(all(seal[k] is False for k in ("applicationPackage","workerLaunch","productionAuthority")),"invalid authority at seal")
        exact_new_pe(observed["observed"],p)
        cargo=[json.loads(l) for l in raw.read(RAW_PREFIX+"cargo-build.jsonl").decode().splitlines() if l.strip()]
        arts=[x for x in cargo if x.get("reason")=="compiler-artifact" and x.get("target",{}).get("name")=="gitdesktop_lib" and x.get("profile",{}).get("test") is True and x.get("executable")]
        need([x["success"] for x in cargo if x.get("reason")=="build-finished"]==[True] and len(arts)==1 and arts[0]["fresh"] is False and arts[0]["executable"].endswith(seal["compiledName"]),"producer actual fresh compile differs")
        info=z.getinfo("dialog-libtest.exe");need(info.file_size==seal["bytes"],"producer exact image member size differs")
    return seal
def fetch_retained(path,plan):
    exact_event(plan,True);root_for(path);host=exact_host(plan["qualifiedImage"]);path.mkdir(mode=0o700);p=plan["qualifiedImage"];image_zip=path/"image.zip";raw_zip=path/"raw.zip"
    fetch_archive(p["imageArtifact"],image_zip,p["imageArchiveBytes"],p["imageArchiveSha256"],p);fetch_archive(p["rawArtifact"],raw_zip,p["rawArchiveBytes"],p["rawArchiveSha256"],p)
    seal=verify_sealed_archives(image_zip,raw_zip,p);stage=path/"launch";stage.mkdir(mode=0o700);exe=stage/seal["name"]
    with checked_zip(image_zip,{"dialog-libtest.exe","image-seal.json"},seal["bytes"]+8192) as z,z.open("dialog-libtest.exe") as src,exe.open("xb") as dest:
        remaining=seal["bytes"];h=hashlib.sha256()
        while remaining:
            b=src.read(min(remaining,1024*1024));need(b,"sealed image truncated");dest.write(b);h.update(b);remaining-=len(b)
        need(not src.read(1) and h.hexdigest()==seal["sha256"],"sealed image extraction differs")
    plain_reuse_file(exe);need(exe.stat().st_size==seal["bytes"] and file_sha(exe)==seal["sha256"] and set(stage.iterdir())=={exe},"sealed staged image identity differs")
    exact_new_pe(pe_header_imports(exe,include_symbols=True),p)
    write(path/"fetch-receipt.json",{"sealedProducer":seal,"imageArchiveSha256":p["imageArchiveSha256"],"rawArchiveSha256":p["rawArchiveSha256"],"host":host,"artifactCRC":True,"rawCRC":True,"actualPECanonicalSha256":p["actualPECanonicalSha256"],"compile":False,"executed":False})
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
def prepare_reused(path,proof,env,plan):
    exact_event(plan,False);root_for(path);p=plan["qualifiedImage"];host=exact_host(p)
    need(set(path.iterdir())=={path/"image.zip",path/"raw.zip",path/"launch",path/"fetch-receipt.json"},"unexpected retained input roster")
    plain_reuse_file(path/"fetch-receipt.json");need(0<(path/"fetch-receipt.json").stat().st_size<=32768,"wrong fetch receipt bound")
    seal=verify_sealed_archives(path/"image.zip",path/"raw.zip",p);receipt=json.loads((path/"fetch-receipt.json").read_text())
    need(receipt=={"sealedProducer":seal,"imageArchiveSha256":p["imageArchiveSha256"],"rawArchiveSha256":p["rawArchiveSha256"],"host":host,"artifactCRC":True,"rawCRC":True,"actualPECanonicalSha256":p["actualPECanonicalSha256"],"compile":False,"executed":False},"untrusted or changed exact fetch receipt")
    stage=path/"launch";need(stage.is_dir() and not stage.is_symlink() and stage.resolve(strict=True)==stage and not getattr(stage.lstat(),"st_file_attributes",0)&0x400,"aliased exact launch directory")
    exe=stage/seal["name"];plain_reuse_file(exe)
    need(exe.stat().st_size==seal["bytes"] and file_sha(exe)==seal["sha256"] and set(stage.iterdir())=={exe},"sealed reused image changed")
    actual=pe_header_imports(exe,include_symbols=True);exact_new_pe(actual,p)
    buf=ctypes.create_unicode_buffer(32768);fn=ctypes.WinDLL("kernel32",use_last_error=True).GetSystemDirectoryW
    fn.argtypes=[ctypes.c_wchar_p,ctypes.c_uint];fn.restype=ctypes.c_uint
    n=fn(buf,len(buf));need(0<n<len(buf),"actual system directory unavailable")
    system=P(buf.value).resolve(strict=True);need(system==P(env.get("SystemRoot",env.get("SYSTEMROOT",""))).resolve(strict=True)/"System32","foreign Windows system directory")
    api_sets=[x for x in actual["imports"] if x.startswith("api-ms-win-")]
    expected_apis=[x for x in sorted(WINDOWS_SYSTEM_IMPORTS+["api-ms-win-core-handle-l1-1-0.dll"]) if x.startswith("api-ms-win-")]
    need(api_sets==expected_apis,"unexpected API-set contract")
    system_dlls=[{"name":x,"present":(system/x).is_file()} for x in actual["imports"] if x not in api_sets]
    need(all(x["present"] for x in system_dlls),"exact normal import system DLL missing")
    exports=system_export_probe(system)
    # Child-only search path and working directory are exact; no local DLLs.
    git_exe=system.parent.parent/"Program Files"/"Git"/"cmd"/"git.exe"
    need(git_exe.is_file() and not git_exe.is_symlink() and not getattr(git_exe.lstat(),"st_file_attributes",0)&0x400 and str(git_exe.resolve(strict=True)).casefold()==str(git_exe).casefold(),"exact hosted Git executable unavailable")
    env["PATH"]=os.pathsep.join([str(system),str(git_exe.parent)])
    manifest=exact_manifest(exe);need(set(stage.iterdir())=={exe,manifest},"foreign sibling beside exact image/manifest");sxs_readonly_probe(exe,manifest,proof,seal["sha256"])
    write(proof/"native-image.json",{"name":exe.name,"bytes":seal["bytes"],"sha256":seal["sha256"],"manifestSha256":SXS_SHA,"actualPECanonicalSha256":p["actualPECanonicalSha256"],"apiSetContracts":api_sets,"systemDllPresence":system_dlls,"sourceBackedExports":exports,"loadedAPISetMappingClaimed":False,"normalImportsOnly":True,"privateSystem32AndFixedGitPath":True,"privateImageWorkingDirectory":True,"applicationPackage":False,"reusedImageOnly":True,"cargoCompile":False})
    write(proof/"reuse-producer.json",receipt)
    return exe,manifest,seal["sha256"]
def run(platform,proof,path,plan):
    need(platform=="windows","wrong retained consumer platform")
    proof.mkdir(mode=0o700);private=proof.parent/"private-dialog-retained-native-tests";private.mkdir(mode=0o700);env=private_env(private)
    exe,manifest,digest=prepare_reused(path,proof,env,plan)
    def unchanged():
        plain_reuse_file(exe);plain_reuse_file(manifest);need(file_sha(exe)==digest and file_sha(manifest)==SXS_SHA and set(exe.parent.iterdir())=={exe,manifest},"exact image or manifest changed")
    unchanged();out=proof/"native-listed.txt";err=proof/"native-listed.stderr"
    code=execute([exe,"--list","--format","terse"],out,err,env,timeout=40);unchanged()
    write(proof/"native-list-status.json",{**windows_exit(code),"imageSha256":digest});need(code==0,"actual retained libtest list failed")
    names=list_roster(out.read_text(encoding="utf-8"));selected=select(plan,names,platform)
    write(proof/"native-roster.json",{"platform":"windows","compiledTotal":len(names),"selected":selected,"unrelatedExecuted":False})
    unchanged();out=proof/"native-tests.log";err=proof/"native-tests.stderr"
    code=execute([exe,"--exact","--test-threads=1",*selected],out,err,env,timeout=1000);unchanged()
    write(proof/"native-test-status.json",{**windows_exit(code),"imageSha256":digest,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
    result=parse_results(out.read_text(encoding="utf-8"),selected);need(code==0 and result["passed"]+result["filtered"]==len(names),"actual retained libtest exit or accounting failed")
    write(proof/"native-result.json",{**result,"selected":selected,"sourceSha":os.environ["GITHUB_SHA"],"sourceTree":os.environ["EXPECTED_TREE"],"productParent":plan["productParent"],"platform":platform,"compileCount":0,"reusedImageOnly":True,"imageSha256":digest,"manifestSha256":SXS_SHA,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"fullRegression":False,"realInactivePlatformIssuer":False,"realWorkerLaunchAuthority":False,"productTree":plan["productTree"]})
if __name__=="__main__":
    plan=json.loads(PLAN.read_text())
    need(sys.argv[1:2] in (["fetch"],["run"]),"wrong retained consumer mode")
    if sys.argv[1]=="fetch":
        need(len(sys.argv)==3,"wrong retained fetch args");fetch_retained(P(sys.argv[2]).resolve(),plan)
    else:
        need(len(sys.argv)==5,"wrong retained run args");run(sys.argv[2],P(sys.argv[3]).resolve(),P(sys.argv[4]).resolve(),plan)
