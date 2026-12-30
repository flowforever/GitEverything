# Ordinary Windows test-only native fixture custody, derived from actual qualified V7.
import contextlib, ctypes, hashlib, json, os, pathlib, re, subprocess
P=pathlib.Path
def need(ok,msg):
    if not ok:raise ValueError(msg)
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
def private_native_env(m,probe,workspace,system,git,tools):
    # No ordinary test-name authority or PowerShell executable/PATH in this
    # standalone qualifier. The same private profile plus explicitly pinned
    # compiler and fixed MSVC roots are sufficient for its tiny Cargo crate.
    env=m.child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},probe_only=True)
    need(env["PATH"]==os.pathsep.join([str(system),str(git.parent)]),"unexpected native qualifier PATH")
    env.update({"RUSTC":str(m.check_fixture_tool(tools,"rustc")),"ProgramFiles":tools["programFiles"],"ProgramFiles(x86)":tools["programFilesX86"]})
    return env
# The main package Cargo files are never touched. Scope and toolchain are
# authenticated by the enclosing ordinary loader before this function.
def prepare(m,root,workspace,system,git,tools):
    probe=root/"shell-link-fixture";probe.mkdir(exist_ok=False)
    env=private_native_env(m,probe,workspace,system,git,tools)
    need(m.verify_private_known_folders(env,probe,system),"missing private fixture profile")
    rustc=m.check_fixture_tool(tools,"rustc");cargo=m.checked_path(rustc.parent/"cargo.exe",rustc.parent)
    need(cargo.is_file(),"fixed toolchain Cargo missing");cargo_sha=m.file_sha(cargo)
    crate=probe/"crate";crate.mkdir();(crate/"src").mkdir()
    source_root=workspace/"scripts/windows-native-shell-link-fixture";observed={}
    for relative in ("Cargo.toml","Cargo.lock","src/main.rs","src/windows_shell_link_fixture.rs"):
        src=m.checked_path(source_root/relative,source_root,regular=True)
        blob=subprocess.check_output([str(git),"-C",str(workspace),"show","HEAD:scripts/windows-native-shell-link-fixture/"+relative])
        work=src.read_bytes();need(work==blob or work==blob.replace(b"\n",b"\r\n"),"fixture source differs")
        with (crate/relative).open("xb") as f:f.write(blob)
        observed[relative]=hashlib.sha256(blob).hexdigest()
    need(observed["Cargo.toml"]=="cdfc604b4ee9a795fa01a0f893a39b9000ace5ac32cdc92b10d334aa5cb20a9a" and observed["Cargo.lock"]=="cbee23447c438ae3a4a7414289f658b37ce9b027de4cb3387ab27c70cfe08e23" and observed["src/main.rs"]=="10df906074ba8057d62f4108539a3cac7394d1a69f44c92ccabd8cc2bb22f0c4" and observed["src/windows_shell_link_fixture.rs"]=="a01f5d58da60660379a6560e764a59d7f368749b9aad93ce69efbe5f8ec05420","qualified native fixture source changed")
    home=probe/"cargo-home";home.mkdir(exist_ok=False);target=probe/"cargo-target";target.mkdir(exist_ok=False)
    need(m.checked_path(target,probe,directory=True)==target and not any(target.iterdir()),"private Cargo target not fresh")
    compile_env=dict(env,CARGO_HOME=str(home),CARGO_TARGET_DIR=str(target),CARGO_REGISTRIES_CRATES_IO_PROTOCOL="sparse",RUSTC=str(rustc))
    record={"sourceHashes":observed,"cargoSha256":cargo_sha,"ordinaryRustCompiled":False,"applicationPackage":False}
    result=subprocess.run([str(cargo),"build","--locked","--message-format=json-render-diagnostics","--target","x86_64-pc-windows-msvc","--manifest-path",str(crate/"Cargo.toml")],env=compile_env,cwd=crate,stdin=subprocess.DEVNULL,capture_output=True,timeout=420,check=False)
    record["compileExit"]=result.returncode;record["compileOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
    need(result.returncode==0,"locked private native fixture compile failed")
    need(m.file_sha(cargo)==cargo_sha,"Cargo image changed");m.check_fixture_tool(tools,"rustc")
    for relative,sha in observed.items():need(m.file_sha(crate/relative)==sha,"fixture source or lock changed")
    src=cargo_executable(result.stdout,target,crate);api=NativeFileApi()
    executable,sha,image_id=stage_generated(m,src,target,probe,record,api)
    row={"path":str(executable),"sha256":sha,"identity":image_id}
    with held_image(m,row):
        data=probe/"journeys";data.mkdir()
        result=subprocess.run([str(executable),str(data)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=60,check=False)
        need(result.returncode==0 and result.stdout.strip()==b"ge-native-shell-link-fixture-verified","native qualification failed")
        # Also prove the exact two-path CLI used by the real ordinary test.
        temp=P(env["TMP"]);repo=temp/"gd-rewrite-discard-shell-folder-qualify";repo.mkdir()
        folder=repo/"x.{0AFACED1-E828-11D1-9187-B532F1E9575D}";folder.mkdir()
        outside=temp/".tmpQualify";outside.mkdir()
        (folder/"f").write_bytes(b"inside");(outside/"f").write_bytes(b"outside")
        result=subprocess.run([str(executable),str(folder/"target.lnk"),str(outside)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=60,check=False)
        need(result.returncode==0 and result.stdout.strip()==b"ge-native-shell-link-fixture-verified" and (folder/"f").read_bytes()==b"inside" and (outside/"f").read_bytes()==b"outside","native ordinary CLI qualification failed")
    record.update({"nativeQualification":True,"actualOrdinaryCli":True,"fixtureImage":row})
    m.write(root/"shell-link-fixture-result.json",record)
    return row
@contextlib.contextmanager
def held_image(m,row):
    need(type(row) is dict and set(row)=={"path","sha256","identity"},"missing exact shell link fixture row")
    path=P(row["path"]);need(path.name=="fixture.exe" and path.parent.name=="launch","unexpected fixture image")
    api=NativeFileApi()
    with native_hold(m,api,path,path.parent,(1,)) as (held,identity):
        need(identity==row["identity"] and hash_native(api,held,identity["size"])==row["sha256"],"fixture image mismatch")
        compare_named(m,api,held,path,path.parent,identity,(1,))
        try:yield
        finally:
            compare_named(m,api,held,path,path.parent,identity,(1,))
            need(hash_native(api,held,identity["size"])==row["sha256"],"fixture image changed")
