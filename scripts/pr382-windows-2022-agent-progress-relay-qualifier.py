# Standalone Windows 2022 exact agent-progress relay qualification, no product/ordinary Rust build.
import contextlib, ctypes, hashlib, importlib.util, json, os, pathlib, re, subprocess, tomllib
P=pathlib.Path
BASE="99fc11e54b10427930c8f48d7e132ee9adc25996"
BRANCH="refs/heads/test/pr382-windows-2022-agent-progress-relay-qualifier-v1"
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
def cargo_executable(stdout, target, crate):
    rows=[]
    for line in stdout.splitlines():
        try:row=json.loads(line)
        except (ValueError,UnicodeDecodeError):raise ValueError("invalid Cargo JSON")
        if row.get("reason")!="compiler-artifact" or row.get("executable") is None:continue
        rows.append(row)
    need(len(rows)==1,"wrong Cargo executable roster")
    row=rows[0];t=row.get("target",{})
    expected=target/"x86_64-pc-windows-msvc/debug/ge-agent-progress-relay-qualifier.exe"
    need(t.get("name")=="ge-agent-progress-relay-qualifier" and t.get("kind")==["bin"] and P(t["src_path"])==crate/"src/main.rs","foreign Cargo executable target")
    need(P(row["executable"])==expected and sum(P(x)==expected for x in row["filenames"])==1,"foreign Cargo executable path")
    return expected
# All three names (held, original and Cargo sibling) use the same Win32
# metadata API. Python's path/fd stat timestamps are not interchangeable.
class NativeFileApi:
    def __init__(self):
        from ctypes import wintypes as w
        self.w=w;self.k=ctypes.WinDLL(r"C:\Windows\System32\kernel32.dll",use_last_error=True)
        class FileId(ctypes.Structure):
            _fields_=[("volume",ctypes.c_ulonglong),("id",ctypes.c_ubyte*16)]
        class Basic(ctypes.Structure):
            _fields_=[("creation",ctypes.c_longlong),("access",ctypes.c_longlong),("write",ctypes.c_longlong),("change",ctypes.c_longlong),("attrs",w.DWORD)]
        class Standard(ctypes.Structure):
            _fields_=[("allocation",ctypes.c_longlong),("end",ctypes.c_longlong),("links",w.DWORD),("delete",ctypes.c_ubyte),("directory",ctypes.c_ubyte)]
        class Tag(ctypes.Structure):
            _fields_=[("attrs",w.DWORD),("tag",w.DWORD)]
        self.FileId=FileId;self.Basic=Basic;self.Standard=Standard;self.Tag=Tag
        self.create=self.k.CreateFileW;self.create.argtypes=[w.LPCWSTR,w.DWORD,w.DWORD,ctypes.c_void_p,w.DWORD,w.DWORD,w.HANDLE];self.create.restype=w.HANDLE
        self.info=self.k.GetFileInformationByHandleEx;self.info.argtypes=[w.HANDLE,ctypes.c_int,ctypes.c_void_p,w.DWORD];self.info.restype=w.BOOL
        self.ft=self.k.GetFileType;self.ft.argtypes=[w.HANDLE];self.ft.restype=w.DWORD
        self.final=self.k.GetFinalPathNameByHandleW;self.final.argtypes=[w.HANDLE,w.LPWSTR,w.DWORD,w.DWORD];self.final.restype=w.DWORD
        self.read=self.k.ReadFile;self.read.argtypes=[w.HANDLE,ctypes.c_void_p,w.DWORD,ctypes.POINTER(w.DWORD),ctypes.c_void_p];self.read.restype=w.BOOL
        self.seek=self.k.SetFilePointerEx;self.seek.argtypes=[w.HANDLE,ctypes.c_longlong,ctypes.POINTER(ctypes.c_longlong),w.DWORD];self.seek.restype=w.BOOL
        self.first_link=self.k.FindFirstFileNameW;self.first_link.argtypes=[w.LPCWSTR,w.DWORD,ctypes.POINTER(w.DWORD),w.LPWSTR];self.first_link.restype=w.HANDLE
        self.next_link=self.k.FindNextFileNameW;self.next_link.argtypes=[w.HANDLE,ctypes.POINTER(w.DWORD),w.LPWSTR];self.next_link.restype=w.BOOL
        self.close_link=self.k.FindClose;self.close_link.argtypes=[w.HANDLE];self.close_link.restype=w.BOOL
        self.close=self.k.CloseHandle;self.close.argtypes=[w.HANDLE];self.close.restype=w.BOOL
    def open(self,p):
        # Read-share only means no writer/deleter can modify or replace the
        # private image while any qualifier handle is live; no reparse open.
        h=self.create(str(p),0x80000000,1,None,3,0x00200000|0x80,None)
        need(h not in (None,ctypes.c_void_p(-1).value),"native no-write/no-delete open")
        return h
    def record(self,h):
        need(self.ft(h)==1,"native disk file type")
        fid=self.FileId();basic=self.Basic();standard=self.Standard();tag=self.Tag()
        for cls,obj in ((18,fid),(0,basic),(1,standard),(9,tag)):
            need(self.info(h,cls,ctypes.byref(obj),ctypes.sizeof(obj)),"native file metadata")
        need(fid.volume!=0 and any(fid.id) and not standard.delete and not tag.tag and not tag.attrs&0x400 and basic.attrs==tag.attrs,"native stable non-reparse identity")
        return {"volume":int(fid.volume),"fileId":bytes(fid.id).hex(),"creation":int(basic.creation),"lastWrite":int(basic.write),"change":int(basic.change),"attributes":int(tag.attrs),"size":int(standard.end),"allocation":int(standard.allocation),"links":int(standard.links),"directory":bool(standard.directory)}
    def path(self,h):
        buf=ctypes.create_unicode_buffer(32768)
        n=self.final(h,buf,len(buf),0)
        value=buf.value
        need(0<n<len(buf) and value.startswith("\\\\?\\") and re.fullmatch(r"[A-Za-z]:\\.*",value[4:]) is not None,"native canonical local DOS path")
        return value[4:]
    def chunk(self,h,n):
        b=ctypes.create_string_buffer(n);count=self.w.DWORD()
        need(self.read(h,b,n,ctypes.byref(count),None) and count.value<=n,"native file read")
        return b.raw[:count.value]
    def rewind(self,h):
        result=ctypes.c_longlong()
        need(self.seek(h,0,ctypes.byref(result),0) and result.value==0,"native held rewind")
    def link_names(self,path):
        # Win32 returns volume-relative names. Do not guess Cargo's internal
        # path or accept extra aliases: count and end-of-enumeration are exact.
        buf=ctypes.create_unicode_buffer(32768);n=self.w.DWORD(len(buf))
        handle=self.first_link(str(path),0,ctypes.byref(n),buf)
        need(handle not in (None,ctypes.c_void_p(-1).value),"native hardlink enumeration start")
        names=[]
        try:
            need(0<n.value<=len(buf) and bool(buf.value),"native hardlink name bounds")
            names.append(buf.value)
            for _ in range(2):
                buf=ctypes.create_unicode_buffer(32768);n=self.w.DWORD(len(buf))
                ctypes.set_last_error(0)
                hit=self.next_link(handle,ctypes.byref(n),buf)
                if not hit:
                    need(ctypes.get_last_error()==38,"native hardlink enumeration failed")
                    break
                need(0<n.value<=len(buf) and bool(buf.value),"native hardlink name bounds")
                names.append(buf.value)
                need(len(names)<=2,"unexpected extra hardlink")
            else:raise ValueError("native hardlink enumeration incomplete")
        finally:need(self.close_link(handle),"close native hardlink enumeration")
        return names
    def release(self,h):need(self.close(h),"close native held file")
def native_identity(api,h,path,links):
    row=api.record(h)
    need(type(row) is dict and row.get("directory") is False and type(row.get("attributes")) is int and not row["attributes"]&0x410,"wrong generated fixture file identity")
    need(type(row.get("volume")) is int and row["volume"]>0 and re.fullmatch("[a-f0-9]{32}",row.get("fileId","")) is not None and int(row["fileId"],16)!=0,"native volume/file ID")
    need(type(row.get("links")) is int and row["links"] in links and type(row.get("size")) is int and 0<row["size"]<=64*1024*1024,"wrong generated fixture file identity")
    need(api.path(h).casefold()==str(path).casefold(),"native canonical path identity")
    return row
@contextlib.contextmanager
def native_hold(m,api,path,root,links):
    m.checked_path(path,root)
    h=api.open(path)
    try:yield h,native_identity(api,h,path,links)
    finally:api.release(h)
def compare_named(m,api,held,path,root,initial,links):
    need(native_identity(api,held,path,links)==initial,"held native metadata changed")
    with native_hold(m,api,path,root,links) as (_,named):
        need(named==initial,"generated fixture path changed")
def hash_native(api,h,size,dst=None):
    digest=hashlib.sha256();length=0;api.rewind(h)
    while chunk:=api.chunk(h,1024*1024):
        length+=len(chunk);need(length<=size,"native held read overflow")
        digest.update(chunk)
        if dst is not None:dst.write(chunk)
    need(length==size,"native held read length")
    return digest.hexdigest()
def attributed_hardlink_names(src,target,raw_names):
    need(type(raw_names) is list and len(raw_names)==2 and len(set(raw_names))==2,"wrong native hardlink roster")
    paths=[]
    for raw in raw_names:
        need(type(raw) is str and raw.startswith("\\") and not raw.startswith("\\\\") and ":" not in raw,"unsafe native hardlink name")
        w=pathlib.PureWindowsPath(raw)
        need(w.drive=="" and w.root=="\\" and all(part not in (".","..") for part in w.parts[1:]) and raw=="\\"+"\\".join(w.parts[1:]),"unsafe native hardlink name")
        path=type(src)(src.drive+raw)
        need(path.is_absolute() and target in path.parents,"foreign native hardlink name")
        paths.append(path)
    need(len(set(paths))==2 and src in paths,"wrong native hardlink roster")
    peer=next(path for path in paths if path!=src)
    # Cargo may choose different internal alias names; require both names
    # to be in the freshly created private target and validate their native
    # identity and bytes. Only bounded target-relative suffixes enter evidence.
    suffix=peer.relative_to(target)
    need(0<len(suffix.parts)<=12 and len(suffix.as_posix())<=256 and all(re.fullmatch(r"[A-Za-z0-9_.-]{1,128}",part) is not None for part in suffix.parts),"unsafe Cargo hardlink suffix")
    return peer
def stage_generated(m, src, target, probe, record, api=None):
    api=api or NativeFileApi()
    record["stage"]="exact Cargo output path and held native identity"
    links=(1,2)
    need(target.parent==probe,"foreign private Cargo target")
    m.checked_path(target,probe,directory=True)
    with native_hold(m,api,src,target,links) as (held,initial), contextlib.ExitStack() as aliases:
        compare_named(m,api,held,src,target,initial,links)
        record["sourceLinks"]=initial["links"];record["sourceSize"]=initial["size"]
        peer=None;peer_hash=None
        if initial["links"]==2:
            record["stage"]="enumerate exact native Cargo hardlinks"
            peer=attributed_hardlink_names(src,target,api.link_names(src))
            record["sourceSiblingSuffix"]=peer.relative_to(target).as_posix()
            record["stage"]="authenticate native Cargo hardlink peer"
            peer_handle,other=aliases.enter_context(native_hold(m,api,peer,target,links))
            need(other==initial,"unattributed Cargo hardlink")
            peer_hash=hash_native(api,peer_handle,other["size"])
            compare_named(m,api,held,src,target,initial,links)
        record["stage"]="exclusive private stage copy"
        stage=probe/"launch";stage.mkdir(exist_ok=False);dst=stage/"fixture.exe"
        with dst.open("xb") as f:expected=hash_native(api,held,initial["size"],f)
        compare_named(m,api,held,src,target,initial,links)
        need(hash_native(api,held,initial["size"])==expected,"generated held image changed")
        if peer is not None:
            need(peer_hash==expected and hash_native(api,peer_handle,initial["size"])==expected,"Cargo hardlink peer bytes differ")
            compare_named(m,api,peer_handle,peer,target,initial,links)
            need(attributed_hardlink_names(src,target,api.link_names(src))==peer,"Cargo hardlink roster changed")
            record["sourceSiblingVerified"]=True
        record["stage"]="verify private singly-linked image"
        with native_hold(m,api,dst,stage,(1,)) as (staged,staged_id):
            need(staged_id["size"]==initial["size"] and hash_native(api,staged,staged_id["size"])==expected,"private staged image differs")
            compare_named(m,api,staged,dst,stage,staged_id,(1,))
            need(set(x.name for x in stage.iterdir())=={"fixture.exe"},"unexpected stage member")
            record["stagedSingleLink"]=True;record["fixtureExeSha256"]=expected
            record["stage"]="parse private staged PE"
            m.pe_header_imports(dst)
            compare_named(m,api,held,src,target,initial,links)
            return dst,expected,staged_id
def source_host_2022(m):
    import sys,platform
    e=os.environ
    need(sys.platform=="win32" and platform.machine().lower() in ("amd64","x86_64"),"wrong Windows host")
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Windows" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","wrong exact hosted repository")
    workspace=m.checked_path(e["GITHUB_WORKSPACE"],directory=True)
    git=lambda *a:subprocess.check_output(["git","-C",str(workspace),*a],text=True).strip()
    need(git("rev-parse","HEAD")==e["GITHUB_SHA"] and not git("status","--porcelain","--untracked-files=no"),"wrong checkout")
    v=sys.getwindowsversion();need((v.major,v.minor,v.build)==(10,0,20348) and e.get("ImageOS")=="win22" and bool(e.get("ImageVersion")),"wrong Windows 2022 image")
    return workspace,{"sha":e["GITHUB_SHA"],"tree":git("rev-parse","HEAD^{tree}"),"run":e["GITHUB_RUN_ID"],"attempt":e["GITHUB_RUN_ATTEMPT"],"image":e["ImageVersion"],"imageOS":e["ImageOS"],"windowsBuild":v.build}
def extract_relay(source):
    # Exact byte slices from the canonical product. The test body stays
    # byte-for-byte unchanged; only the mini crate error type is scaffolding.
    anchors=[
      ('const HOOK_ARG:', '\nstatic CONFIG_WRITER'),
      ('#[derive(Clone, Copy, Debug, Deserialize, Serialize, Ord, PartialOrd, Eq, PartialEq)]','\n#[derive(Debug, Deserialize)]'),
      ('fn invalid(message:', '\nfn clock_ms'),
      ('fn parse(data:', '\nfn encode'),
      ('#[cfg(windows)]\nfn windows_launcher_command','\nfn launcher_command'),
      ('fn launcher_command(path:', '\nfn '),
      ('fn hook_json_bytes(input:', '\nasync fn receive'),
      ('    fn windows_launcher_relays_exact_hook_input_to_a_child_process()', '\n    #[cfg(unix)]'),
    ]
    chunks=[]
    for start,end in anchors:
        need(source.count(start)==1,"ambiguous product relay source anchor")
        pos=source.index(start);rest=source.index(end,pos+len(start))
        chunks.append(source[pos:rest].rstrip()+"\n")
    pre="// Source-only hosted Windows agent-progress relay qualification.\n// The appended functions are byte-for-byte extracted from b722 agent_progress.rs.\n// Only this stand-alone error type is a scaffold; it is not exercised by the positive test.\nuse std::path::Path;\nuse serde::{Deserialize, Serialize};\nuse serde_json::Value;\n#[derive(Debug)]\nenum AppError { InvalidArgument(String) }\ntype AppResult<T> = Result<T, AppError>;\n"
    suffix="\nfn main() {\n    windows_launcher_relays_exact_hook_input_to_a_child_process();\n    println!(\"ge-agent-progress-relay-verified\");\n}\n"
    return (pre+"\n".join(chunks)+suffix).encode("utf-8")
def cargo_diagnostics(stdout,stderr):
    need(len(stdout)+len(stderr)<=32*1024*1024,"Cargo diagnostic output too large")
    text=stderr.lower()
    classes=[]
    for label,markers in (
        ("locked-resolution-update-required",(b"lock file",b"--locked",b"needs to be updated")),
        ("version-selection-failure",(b"failed to select a version",)),
        ("dependency-download-failure",(b"failed to download",)),
        ("registry-index-failure",(b"failed to get",b"as a dependency")),
        ("network-failure",(b"network failure",)),
        ("manifest-parse-failure",(b"failed to parse manifest",)),
        ("unsupported-rust-version",(b"requires rustc",)),
        ("compiler-failure",(b"could not compile",)),
        ("linker-failure",(b"linking with",b"failed")),
    ):
        if all(marker in text for marker in markers):classes.append(label)
    codes=set();error_count=0
    for line in stdout.splitlines():
        if len(line)>4*1024*1024:continue
        try:item=json.loads(line)
        except (ValueError,UnicodeDecodeError):continue
        if type(item) is not dict or item.get("reason")!="compiler-message":continue
        message=item.get("message")
        if type(message) is not dict or message.get("level") not in ("error","error: internal compiler error"):continue
        error_count+=1
        code=message.get("code")
        if type(code) is dict and re.fullmatch(r"E[0-9]{4}",str(code.get("code",""))):codes.add(code["code"])
    return {"classes":classes or ["unclassified"],"compilerErrorCount":error_count,"rustcCodes":sorted(codes)[:64],"stdoutSha256":hashlib.sha256(stdout).hexdigest(),"stderrSha256":hashlib.sha256(stderr).hexdigest()}
def verify_locked_metadata(raw,crate,lock_text):
    need(len(raw)<=32*1024*1024,"Cargo metadata output too large")
    result=json.loads(raw)
    lock=tomllib.loads(lock_text)
    allowed={(x["name"],x["version"],x.get("source")) for x in lock["package"]}
    packages=result.get("packages")
    need(type(packages) is list and 0<len(packages)<=len(allowed),"Cargo metadata package roster")
    seen=set()
    for package in packages:
        key=(package.get("name"),package.get("version"),package.get("source"))
        need(key in allowed and key not in seen,"Cargo metadata package not in exact lock")
        seen.add(key)
        if key[2] is None:need(key[:2]==("ge-agent-progress-relay-qualifier","0.0.0") and P(package["manifest_path"])==crate/"Cargo.toml","Cargo metadata foreign root")
        else:need(key[2]=="registry+https://github.com/rust-lang/crates.io-index","Cargo metadata foreign source")
    need(("ge-agent-progress-relay-qualifier","0.0.0",None) in seen,"Cargo metadata missing exact root")
    return {"packageCount":len(seen),"packageRosterSha256":hashlib.sha256(json.dumps(sorted((a,b,c or "") for a,b,c in seen),separators=(",",":")).encode()).hexdigest()}
def lock_graph(text):
    rows=tomllib.loads(text)["package"];providers={}
    for row in rows:providers.setdefault(row["name"],[]).append(row)
    def key(row):return (row["name"],row["version"],row.get("source"),row.get("checksum"))
    def resolve(ref):
        words=ref.split()
        candidates=[row for row in providers.get(words[0],[]) if len(words)==1 or row["version"]==words[1]]
        if len(words)>2:
            source=" ".join(words[2:]).strip("()")
            candidates=[row for row in candidates if row.get("source")==source]
        need(len(candidates)==1,"lock dependency identity ambiguous")
        return key(candidates[0])
    result={}
    for row in rows:
        k=key(row);need(k not in result,"duplicate lock package")
        result[k]=set(resolve(ref) for ref in row.get("dependencies",[]))
    return result
def summarize_lock_diff(original,reviewed,generated):
    old=lock_graph(original);expected=lock_graph(reviewed);actual=lock_graph(generated)
    root=("ge-agent-progress-relay-qualifier","0.0.0",None,None)
    allowed={k for k in old if k[2]=="registry+https://github.com/rust-lang/crates.io-index" and k[3]}
    unknown=set(actual)-allowed-{root}
    foreign_edges=[]
    for key,edges in actual.items():
        permitted=expected.get(root,set()) if key==root else old.get(key,set())
        foreign_edges.extend((key,dep) for dep in edges-permitted)
    def display(k):
        # Only exact package identities already in the authenticated product
        # lock (or the one reviewed mini root) are shown; no arbitrary strings.
        return k[0]+" "+k[1]
    def limited(rows):
        return [display(k) for k in sorted(rows,key=display)[:32]]
    added=set(actual)-set(expected);removed=set(expected)-set(actual)
    changed=[]
    for key in ((set(actual)&set(expected))&allowed)|({root} if root in actual and root in expected else set()):
        if actual[key]!=expected[key]:
            changed.append({"package":display(key),"addedCount":len(actual[key]-expected[key]),"removedCount":len(expected[key]-actual[key]),"addedKnown":limited((actual[key]-expected[key])&allowed),"removedKnown":limited((expected[key]-actual[key])&allowed)})
    return {"generatedPackageCount":len(actual),"knownPackageCount":len(set(actual)&allowed),"unknownPackageCount":len(unknown),"foreignEdgeCount":len(foreign_edges),"addedKnown":limited(added&allowed),"removedKnown":limited(removed&allowed),"changedKnownEdges":sorted(changed,key=lambda x:x["package"])[:32],"exactB722PackageAndEdgeAllowlist":not unknown and not foreign_edges and root in actual}
def offline_lock_diagnostic(m,cargo,env,probe,crate,workspace,git,home,product_lock_sha):
    # Only for the actual lock-update error; never use this throwaway lock to
    # build, and never fetch in this diagnostic. Original exact lock untouched.
    record={"diagnosticOnly":True,"offline":True,"usedForBuild":False}
    index=home/"registry/index"
    try:m.checked_path(index,home,directory=True)
    except FileNotFoundError:
        record["status"]="private registry metadata unavailable";return record
    copy=probe/"lock-diagnostic";copy.mkdir(exist_ok=False);(copy/"src").mkdir()
    for relative in ("Cargo.toml","Cargo.lock","src/main.rs"):
        with (copy/relative).open("xb") as f:f.write((crate/relative).read_bytes())
    result=subprocess.run([str(cargo),"generate-lockfile","--offline","--manifest-path",str(copy/"Cargo.toml")],env=env,cwd=copy,stdin=subprocess.DEVNULL,capture_output=True,timeout=60,check=False)
    record["exit"]=result.returncode;record["diagnostics"]=cargo_diagnostics(result.stdout,result.stderr)
    if result.returncode!=0:
        record["status"]="offline registry metadata or resolution unavailable";return record
    generated=(copy/"Cargo.lock").read_bytes();record["generatedLockSha256"]=hashlib.sha256(generated).hexdigest()
    original=subprocess.check_output([str(git),"-C",str(workspace),"show","HEAD:src-tauri/Cargo.lock"])
    need(hashlib.sha1(b"blob "+str(len(original)).encode()+b"\0"+original).hexdigest()==product_lock_sha,"wrong immutable original Cargo lock")
    record["diff"]=summarize_lock_diff(original.decode("utf-8"),(crate/"Cargo.lock").read_text(encoding="utf-8"),generated.decode("utf-8"))
    record["status"]="offline resolution compared; not used for build"
    return record
def main():
    scope();m=load_loader();workspace,source=source_host_2022(m)
    root=m.checked_path(os.environ["RUNNER_TEMP"],directory=True)/("ge-agent-progress-relay-qualifier-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"])
    root.mkdir(exist_ok=False);probe=root/"fixture-env-probe";probe.mkdir(exist_ok=False)
    record={"source":source,"actualProductRelay":False,"applicationPackage":False,"ordinaryRustCompiled":False,"qualifierOnly":True,"windows2025Coverage":False}
    try:
        record["stage"]="private Windows 2022 OS profile and exact tools";system,git=m.system_paths();tools=m.fixed_fixture_tools(system)
        env=m.child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},tools,m.WINDOWS_COMPILER_TEST,probe_only=True)
        record["privateKnownFoldersExact"]=bool(m.verify_private_known_folders(env,probe,system))
        need(record["privateKnownFoldersExact"] is True,"missing exact private known folders")
        powershell=m.check_fixture_tool(tools,"powershell");record["powershellSha256"]=tools["powershellSha"]
        cmd=m.checked_path(system/"cmd.exe",system);where=m.checked_path(system/"where.exe",system)
        located=subprocess.check_output([str(cmd),"/d","/c",str(where),"powershell.exe"],env=env,cwd=probe,text=True,timeout=15).splitlines()
        need(len(located)==1 and m.checked_path(located[0],system)==powershell,"foreign private PowerShell resolution")
        rustc=m.check_fixture_tool(tools,"rustc");record["rustcSha256"]=tools["rustcSha"];record["rustcVersionSha256"]=hashlib.sha256(tools["rustcVersion"].encode()).hexdigest();cargo=m.checked_path(rustc.parent/"cargo.exe",rustc.parent)
        need(cargo.is_file(),"fixed toolchain Cargo missing");cargo_sha=m.file_sha(cargo)
        record["cargoSha256"]=cargo_sha
        # Copy only the three scope-pinned qualifier sources. Never build workspace.
        crate=probe/"crate";crate.mkdir();(crate/"src").mkdir()
        source_root=workspace/"scripts/windows-2022-agent-progress-relay-fixture"
        observed={}
        for relative in ("Cargo.toml","Cargo.lock","src/main.rs"):
            src=m.checked_path(source_root/relative,source_root,regular=True)
            blob=subprocess.check_output(["git","-C",str(workspace),"show","HEAD:scripts/windows-2022-agent-progress-relay-fixture/"+relative])
            work=src.read_bytes()
            need(work==blob or work==blob.replace(b"\n",b"\r\n"),"source differs")
            dst=crate/relative
            with dst.open("xb") as f:f.write(blob)
            observed[relative]=hashlib.sha256(blob).hexdigest()
        record["sourceHashes"]=observed
        product=subprocess.check_output([str(git),"-C",str(workspace),"show","HEAD:src-tauri/src/agent_progress.rs"])
        need(hashlib.sha1(b"blob "+str(len(product)).encode()+b"\0"+product).hexdigest()=="e106460b625679d33ea1616e8dfc6bb610d56f83","wrong existing product relay source")
        need(extract_relay(product.decode("utf-8"))==(crate/"src/main.rs").read_bytes(),"relay test extraction differs")
        record["exactProductRelaySource"]=True
        home=probe/"cargo-home";home.mkdir(exist_ok=False);target=probe/"cargo-target";target.mkdir(exist_ok=False)
        need(m.checked_path(target,probe,directory=True)==target and not any(target.iterdir()),"private Cargo target not fresh")
        record["freshPrivateTarget"]=True
        compile_env=dict(env,CARGO_HOME=str(home),CARGO_TARGET_DIR=str(target),CARGO_REGISTRIES_CRATES_IO_PROTOCOL="sparse",RUSTC=str(rustc))
        record["stage"]="exact locked Cargo metadata"
        metadata=subprocess.run([str(cargo),"metadata","--locked","--format-version","1","--filter-platform","x86_64-pc-windows-msvc","--manifest-path",str(crate/"Cargo.toml")],env=compile_env,cwd=crate,stdin=subprocess.DEVNULL,capture_output=True,timeout=120,check=False)
        record["metadataExit"]=metadata.returncode
        record["metadataDiagnostics"]=cargo_diagnostics(metadata.stdout,metadata.stderr)
        if metadata.returncode!=0:
            if "locked-resolution-update-required" in record["metadataDiagnostics"]["classes"]:
                record["stage"]="offline diagnostic only, original lock retained"
                record["offlineLockDiagnostic"]=offline_lock_diagnostic(m,cargo,compile_env,probe,crate,workspace,git,home,"430fdd83159ea46a392586d8dc3e7900ea2e3b9e")
                need(m.file_sha(crate/"Cargo.lock")==observed["Cargo.lock"],"fixture source or lock changed")
            raise ValueError("locked metadata qualification failed")
        record["metadataRoster"]=verify_locked_metadata(metadata.stdout,crate,(crate/"Cargo.lock").read_text(encoding="utf-8"))
        need(m.file_sha(crate/"Cargo.lock")==observed["Cargo.lock"],"fixture source or lock changed")
        record["stage"]="locked fixture-only Cargo compile"
        result=subprocess.run([str(cargo),"build","--locked","--message-format=json-render-diagnostics","--target","x86_64-pc-windows-msvc","--manifest-path",str(crate/"Cargo.toml")],env=compile_env,cwd=crate,stdin=subprocess.DEVNULL,capture_output=True,timeout=420,check=False)
        record["compileExit"]=result.returncode;record["compileOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
        record["compileDiagnostics"]=cargo_diagnostics(result.stdout,result.stderr)
        need(result.returncode==0,"tiny locked helper compile failed")
        record["stage"]="postcompile exact Cargo image";need(m.file_sha(cargo)==cargo_sha,"Cargo image changed")
        record["stage"]="postcompile exact rustc image";m.check_fixture_tool(tools,"rustc")
        record["stage"]="postcompile exact source and lock"
        for relative,sha in observed.items():need(m.file_sha(crate/relative)==sha,"fixture source or lock changed")
        record["stage"]="actual Cargo JSON executable roster";src=cargo_executable(result.stdout,target,crate)
        api=NativeFileApi();executable,image_sha,staged_id=stage_generated(m,src,target,probe,record,api)
        record["stage"]="prelaunch exact private image"
        with native_hold(m,api,executable,probe,(1,)) as (staged,actual_id):
            need(actual_id==staged_id and hash_native(api,staged,actual_id["size"])==image_sha,"fixture binary changed")
            compare_named(m,api,staged,executable,probe,staged_id,(1,))
            record["stage"]="actual Windows 2022 existing product PowerShell relay"
            result=subprocess.run([str(executable)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=90,check=False)
            record["nativeExit"]=result.returncode;record["nativeOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
            need(result.returncode==0 and result.stdout.strip()==b"ge-agent-progress-relay-verified","native fixture failed")
            record["stage"]="postlaunch exact private image"
            compare_named(m,api,staged,executable,probe,staged_id,(1,))
            need(hash_native(api,staged,actual_id["size"])==image_sha,"fixture binary changed")
        m.check_fixture_tool(tools,"powershell");record["actualProductRelay"]=True
    except Exception as error:
        record["failureType"]=type(error).__name__
        reasons={"Cargo image changed","fixture source or lock changed","wrong Cargo executable roster","foreign Cargo executable target","foreign Cargo executable path","invalid Cargo JSON","wrong generated fixture file identity","generated fixture path changed","unattributed Cargo hardlink","generated fixture changed during copy","generated held image changed","private staged image differs","unexpected stage member","foreign lexical path","unsafe lexical local path","local drive path only","fixed local volume required","foreign ancestor/reparse","foreign leaf/reparse","regular singly-linked file","directory required","aliased canonical path","fixture binary changed","native fixture failed","native no-write/no-delete open","native disk file type","native file metadata","native stable non-reparse identity","native canonical local DOS path","native canonical path identity","native file read","native held rewind","close native held file","native volume/file ID","held native metadata changed","native held read overflow","native held read length","unexpected native qualifier PATH","missing exact private known folders","foreign private PowerShell resolution","wrong existing product relay source","relay test extraction differs","ambiguous product relay source anchor","wrong Windows 2022 image","native hardlink enumeration start","native hardlink name bounds","native hardlink enumeration failed","unexpected extra hardlink","native hardlink enumeration incomplete","close native hardlink enumeration","wrong native hardlink roster","unsafe native hardlink name","foreign native hardlink name","unsafe Cargo hardlink suffix","foreign private Cargo target","Cargo hardlink peer bytes differ","Cargo hardlink roster changed","private Cargo target not fresh","locked metadata qualification failed","tiny locked helper compile failed","Cargo diagnostic output too large","Cargo metadata output too large","Cargo metadata package roster","Cargo metadata package not in exact lock","Cargo metadata foreign root","Cargo metadata foreign source","Cargo metadata missing exact root","lock dependency identity ambiguous","duplicate lock package","wrong immutable original Cargo lock"}
        record["failureReason"]=str(error) if str(error) in reasons else "unclassified"
    finally:
        record["cleanup"]=m.cleanup_ordinary_profile(probe)
    need(source_host_2022(m)[1]==source,"source changed")
    m.write(root/"windows-2022-agent-progress-relay-result.json",record)
    need(record.get("actualProductRelay") is True and record.get("freshPrivateTarget") is True and record.get("privateKnownFoldersExact") is True and record.get("exactProductRelaySource") is True and record.get("windows2025Coverage") is False and m.ordinary_cleanup_passed(record["cleanup"]),"qualification incomplete")
if __name__=="__main__":main()
