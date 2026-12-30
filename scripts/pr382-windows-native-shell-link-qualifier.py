# Standalone native Shell Link qualifier only, no product/ordinary Rust build.
import contextlib, ctypes, hashlib, importlib.util, json, os, pathlib, re, subprocess
P=pathlib.Path
BASE="2b323639faea2f5ca21cdcaf894c11b4a1b1ff7b"
BRANCH="refs/heads/test/pr382-windows-native-shell-link-qualifier-v1"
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
    expected=target/"x86_64-pc-windows-msvc/debug/ge-shell-link-fixture-qualifier.exe"
    need(t.get("name")=="ge-shell-link-fixture-qualifier" and t.get("kind")==["bin"] and P(t["src_path"])==crate/"src/main.rs","foreign Cargo executable target")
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
def fixed_native_tools(m,system):
    # Actual canonical GitHub-hosted 2025 Rust installation used by the
    # existing stable rust-toolchain setup; no rustup proxy in child PATH.
    host_profile=m.checked_path(system.parent.parent/"Users/runneradmin",directory=True)
    need(m.checked_path(os.environ["CARGO_HOME"],directory=True)==host_profile/".cargo","wrong hosted Cargo tool root")
    rustup=m.checked_path(host_profile/".cargo/bin/rustup.exe",host_profile)
    need(rustup.is_file(),"missing fixed Rustup executable")
    rustup_home=m.checked_path(host_profile/".rustup",host_profile,directory=True)
    rustc=m.checked_path(rustup_home/"toolchains/stable-x86_64-pc-windows-msvc/bin/rustc.exe",rustup_home)
    need(rustc.is_file(),"missing fixed Rust compiler")
    version_env={"SYSTEMROOT":str(system.parent),"WINDIR":str(system.parent),"PATH":str(system),"RUSTUP_HOME":str(rustup_home)}
    selected=subprocess.check_output([str(rustup),"which","--toolchain","stable","rustc"],env=version_env,text=True,timeout=30).strip()
    need(m.checked_path(selected,rustup_home)==rustc,"actual stable compiler selection differs")
    version=subprocess.check_output([str(rustc),"--version","--verbose"],env=version_env,text=True,timeout=30)
    need(re.search(r"(?m)^host: x86_64-pc-windows-msvc$",version) is not None and re.search(r"(?m)^commit-hash: [0-9a-f]{40}$",version) is not None,"wrong exact hosted compiler")
    program_files=m.checked_path(system.parent.parent/"Program Files",directory=True)
    program_files_x86=m.checked_path(system.parent.parent/"Program Files (x86)",directory=True)
    return {"rustc":str(rustc),"rustcSha":m.file_sha(rustc),"rustcVersion":version,"programFiles":str(program_files),"programFilesX86":str(program_files_x86)}
def private_native_env(m,probe,workspace,system,git,tools):
    # No ordinary test-name authority or PowerShell executable/PATH in this
    # standalone qualifier. The same private profile plus explicitly pinned
    # compiler and fixed MSVC roots are sufficient for its tiny Cargo crate.
    env=m.child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},probe_only=True)
    need(env["PATH"]==os.pathsep.join([str(system),str(git.parent)]),"unexpected native qualifier PATH")
    env.update({"RUSTC":str(m.check_fixture_tool(tools,"rustc")),"ProgramFiles":tools["programFiles"],"ProgramFiles(x86)":tools["programFilesX86"]})
    return env
def main():
    scope();m=load_loader();workspace,source=m.source_host()
    root=m.checked_path(os.environ["RUNNER_TEMP"],directory=True)/("ge-ordinary-nextest-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"])
    root.mkdir(exist_ok=False);probe=root/"fixture-env-probe";probe.mkdir(exist_ok=False)
    record={"source":source,"actualNativeShellLink":False,"applicationPackage":False,"ordinaryRustCompiled":False,"qualifierOnly":True}
    try:
        record["stage"]="native-only private OS profile and toolchain";system,git=m.system_paths();tools=fixed_native_tools(m,system)
        env=private_native_env(m,probe,workspace,system,git,tools)
        record["privateKnownFoldersExact"]=bool(m.verify_private_known_folders(env,probe,system))
        need(record["privateKnownFoldersExact"] is True,"missing exact private known folders")
        record["powerShellExecuted"]=False;record["ordinaryPowerShellTestsQualified"]=False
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
        home=probe/"cargo-home";home.mkdir(exist_ok=False);target=probe/"cargo-target";target.mkdir(exist_ok=False)
        need(m.checked_path(target,probe,directory=True)==target and not any(target.iterdir()),"private Cargo target not fresh")
        record["freshPrivateTarget"]=True
        compile_env=dict(env,CARGO_HOME=str(home),CARGO_TARGET_DIR=str(target),CARGO_REGISTRIES_CRATES_IO_PROTOCOL="sparse",RUSTC=str(rustc))
        record["stage"]="locked fixture-only Cargo compile"
        result=subprocess.run([str(cargo),"build","--locked","--message-format=json-render-diagnostics","--target","x86_64-pc-windows-msvc","--manifest-path",str(crate/"Cargo.toml")],env=compile_env,cwd=crate,stdin=subprocess.DEVNULL,capture_output=True,timeout=420,check=False)
        record["compileExit"]=result.returncode;record["compileOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
        need(result.returncode==0,"tiny locked helper compile failed")
        record["stage"]="postcompile exact Cargo image";need(m.file_sha(cargo)==cargo_sha,"Cargo image changed")
        record["stage"]="postcompile exact rustc image";m.check_fixture_tool(tools,"rustc")
        record["stage"]="postcompile exact source and lock"
        for relative,sha in observed.items():need(m.file_sha(crate/relative)==sha,"fixture source or lock changed")
        record["stage"]="actual Cargo JSON executable roster";src=cargo_executable(result.stdout,target,crate)
        api=NativeFileApi();executable,image_sha,staged_id=stage_generated(m,src,target,probe,record,api)
        data=probe/"journeys";data.mkdir()
        record["stage"]="prelaunch exact private image"
        with native_hold(m,api,executable,probe,(1,)) as (staged,actual_id):
            need(actual_id==staged_id and hash_native(api,staged,actual_id["size"])==image_sha,"fixture binary changed")
            compare_named(m,api,staged,executable,probe,staged_id,(1,))
            record["stage"]="actual native Shell Link create and fresh readback"
            result=subprocess.run([str(executable),str(data)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=60,check=False)
            record["nativeExit"]=result.returncode;record["nativeOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
            need(result.returncode==0 and result.stdout.strip()==b"ge-native-shell-link-fixture-verified","native fixture failed")
            record["stage"]="postlaunch exact private image"
            compare_named(m,api,staged,executable,probe,staged_id,(1,))
            need(hash_native(api,staged,actual_id["size"])==image_sha,"fixture binary changed")
        record["actualNativeShellLink"]=True
    except Exception as error:
        record["failureType"]=type(error).__name__
        reasons={"Cargo image changed","fixture source or lock changed","wrong Cargo executable roster","foreign Cargo executable target","foreign Cargo executable path","invalid Cargo JSON","wrong generated fixture file identity","generated fixture path changed","unattributed Cargo hardlink","generated fixture changed during copy","generated held image changed","private staged image differs","unexpected stage member","foreign lexical path","unsafe lexical local path","local drive path only","fixed local volume required","foreign ancestor/reparse","foreign leaf/reparse","regular singly-linked file","directory required","aliased canonical path","fixture binary changed","native fixture failed","native no-write/no-delete open","native disk file type","native file metadata","native stable non-reparse identity","native canonical local DOS path","native canonical path identity","native file read","native held rewind","close native held file","native volume/file ID","held native metadata changed","native held read overflow","native held read length","unexpected native qualifier PATH","missing exact private known folders","native hardlink enumeration start","native hardlink name bounds","native hardlink enumeration failed","unexpected extra hardlink","native hardlink enumeration incomplete","close native hardlink enumeration","wrong native hardlink roster","unsafe native hardlink name","foreign native hardlink name","unsafe Cargo hardlink suffix","foreign private Cargo target","Cargo hardlink peer bytes differ","Cargo hardlink roster changed","private Cargo target not fresh"}
        record["failureReason"]=str(error) if str(error) in reasons else "unclassified"
    finally:
        record["cleanup"]=m.cleanup_ordinary_profile(probe)
    need(m.source_host()[1]==source,"source changed")
    m.write(root/"native-shell-link-qualifier-result.json",record)
    need(record.get("actualNativeShellLink") is True and record.get("freshPrivateTarget") is True and record.get("privateKnownFoldersExact") is True and record.get("powerShellExecuted") is False and record.get("ordinaryPowerShellTestsQualified") is False and m.ordinary_cleanup_passed(record["cleanup"]),"qualification incomplete")
if __name__=="__main__":main()
