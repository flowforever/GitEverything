"""Dedicated Windows signed index/commit non-admission gate. Never general CI."""
import hashlib,importlib.util,json,os,pathlib,stat,subprocess,ntpath,re
ROOT=pathlib.Path(__file__).resolve().parent.parent
P=pathlib.Path
BASE="95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875"
BASE_TREE="827b484d48aa2bc49f404e97e7f274b44371b7e0"
INERT_TREE="098a8fe16582f41fdc378f6616d639aa84b269fc"
GUARD="scripts/e2e-signed-windows-index-commit-scope.py"
REVIEWED_ACTIVATION="55c30015a0d760fee3d1ea7f694fc9c3a94a1ddb"
REVIEWED_ACTIVATION_TREE="955eeb9b40453460b98f4e291f041eb7d02086e1"
HANDLE_CORRECTION={GUARD,"scripts/e2e-signed-windows-index-commit.test.py"}
REVIEWED_HANDLE="5efe89cac2f29780009546e8e793e39753c29b1e"
REVIEWED_HANDLE_TREE="11f6c772c13b67554d9729ad92a6a0108421ec68"
EXPANSION_CORRECTION={GUARD,"scripts/e2e-signed-windows-index-commit.test.py","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.ps1"}
REVIEWED_EXPANSION="c66200824846f477b9412ac56689b8a17ccee22a"
REVIEWED_EXPANSION_TREE="273722fc0f313bd850ddf5b829fe1b513bcf7b78"
CORRECTION={GUARD,"scripts/e2e-signed-windows-index-commit.test.py","scripts/e2e-packaged-windows-ui.ps1"}
WORKFLOW=".github/workflows/e2e-regression.yml"
INERT={"scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-signed-windows-index-commit.ps1","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.test.py"}
ACTIVE={WORKFLOW,"scripts/e2e-packaged-pilot-dispatch.py","scripts/e2e-packaged-pilot-artifacts.py","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.test.py","scripts/e2e-packaged-pilot-artifacts.test.py","scripts/e2e-packaged-external-native-proof.test.py",GUARD}
INPUTS={"scripts/e2e-packaged-external-native-proof.py","scripts/e2e-signed-winmac-open-restart-proof.py","scripts/e2e-native-build-shadow-artifacts.py","scripts/e2e-packaged-signature-proof.py","scripts/e2e-offline-updater-signatures.py","scripts/e2e-renderer-shadow-artifacts.py","scripts/e2e-source-identity.mjs","test/e2e/packaged/releases.json","test/e2e/packaged/fork-updater-public-key.b64","test/e2e/catalog/cases.json",".node-version"}
PINS={'.github/workflows/e2e-regression.yml': '99816cf516499ededc0e641d8ec274501ea54b7e757b53c83d179223b94935c2', '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53', 'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080', 'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88', 'scripts/e2e-packaged-external-native-proof.py': '17ed4ef065ffb6cdb44dcd64918ce17eade0033576a402ccc6a57ba101a5189c', 'scripts/e2e-packaged-external-native-proof.test.py': '0955b5a1197922adb58f089f5fcaa498fa6da60ca743b025cce1f1ab8b37f9f9', 'scripts/e2e-packaged-pilot-artifacts.py': 'f89eac6a07c1ba61eaecfda8313d75066a95203b0959a51bea7f67da7d6b8b7c', 'scripts/e2e-packaged-pilot-artifacts.test.py': 'ddf469276989628ecfed3169b6839c2a6eb1a66a4361de7259f9f9fd1c357182', 'scripts/e2e-packaged-pilot-dispatch.py': 'b1c67a46b73cc8fcc1ad53535a73548254e1055a54860aa9cc798eed3007fbf9', 'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2', 'scripts/e2e-packaged-windows-ui.ps1': '1f389db703867c5b194845ad0b0f17df9331eebafbd036b894d55ddf90d52d8b', 'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76', 'scripts/e2e-signed-windows-index-commit.ps1': '141f95969f6cf9380dec9c4c93aa0f829bc117f0fe0279e8c193de7fb2d183b0', 'scripts/e2e-signed-windows-index-commit.py': '4b10018e0cf7cfe969cbdc71dca04bede85bc8da67a1fc36dbab2ec9d96a63a9', 'scripts/e2e-signed-windows-index-commit.test.py': '4b382b4b54229c773a58a2621e9931e5eebd1ea4bf91747458bafac400edf3da', 'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e', 'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4', 'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a', 'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91', 'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
MAX_REVIEWED_BYTES=4*1024*1024
WINDOWS_UNSAFE_ATTRIBUTES=0x10|0x40|0x400|0x1000 # directory/device/reparse/offline
WINDOWS_SNAPSHOT_KEYS={"type","attributes","volumeSerial","fileIndex","fileIdVolume","fileId","size","links","creation","lastWrite","changeTime","finalPath"}
def windows_path(value):
    # GetFinalPathNameByHandleW with VOLUME_NAME_DOS uses the extended prefix.
    # Only a local absolute drive path is permissible, never UNC/Device/ADS.
    if isinstance(value,str) and value.startswith(chr(92)*2+"?"+chr(92)):value=value[4:]
    need(isinstance(value,str) and re.fullmatch(r"[A-Za-z]:[\\/][^:]+",value) is not None,"Win32 nonlocal or nonregular final path")
    return ntpath.normcase(ntpath.normpath(value))
def validate_windows_snapshot(row,path):
    need(isinstance(row,dict) and set(row)==WINDOWS_SNAPSHOT_KEYS,"Win32 incomplete native handle fields")
    need(row["type"]==1 and type(row["attributes"]) is int and not row["attributes"]&WINDOWS_UNSAFE_ATTRIBUTES and type(row["links"]) is int and row["links"]==1 and
         type(row["size"]) is int and 0<row["size"]<=MAX_REVIEWED_BYTES,"Win32 nonregular/reparse/aliased/oversized native file")
    need(all(type(row[k]) is int and row[k]>=0 for k in ("volumeSerial","fileIndex","fileIdVolume","creation","lastWrite","changeTime")) and row["fileIndex"]>0 and
         isinstance(row["fileId"],str) and re.fullmatch("[a-f0-9]{32}",row["fileId"]) and row["fileId"]!="0"*32,"Win32 incomplete volume/file identity")
    need(windows_path(row["finalPath"])==windows_path(str(path)),"Win32 actual final handle path mismatch")
def same_windows_snapshot(left,right,stage):
    changed=sorted(k for k in WINDOWS_SNAPSHOT_KEYS if left[k]!=right[k])
    # Never log raw volume IDs, inode/file IDs, timestamps or absolute paths.
    need(not changed,"Win32 handle identity changed at "+stage+": "+",".join(changed))
class Win32ReadOnly:
    """Real native held handle; no POSIX stat/fstat cross-API inference.
    Microsoft CreateFileW + GetFileInformationByHandle + FileIdInfo and
    FileBasicInfo; FILE_SHARE_READ denies concurrent write/delete opens.
    FILE_FLAG_OPEN_REPARSE_POINT opens the leaf itself, never follows it.
    """
    def __init__(self):
        import ctypes as c
        from ctypes import wintypes as w
        self.c=c;self.w=w;self.k=c.WinDLL("kernel32",use_last_error=True)
        class Basic(c.Structure):
            _fields_=[("creation",c.c_int64),("lastAccess",c.c_int64),("lastWrite",c.c_int64),("change",c.c_int64),("attributes",c.c_uint32)]
        class Info(c.Structure):
            _fields_=[("attributes",c.c_uint32),("creation",w.FILETIME),("access",w.FILETIME),("write",w.FILETIME),("volume",c.c_uint32),("sizeHigh",c.c_uint32),("sizeLow",c.c_uint32),("links",c.c_uint32),("indexHigh",c.c_uint32),("indexLow",c.c_uint32)]
        class FileId(c.Structure):
            _fields_=[("volume",c.c_uint64),("id",c.c_ubyte*16)]
        self.Info=Info;self.Basic=Basic;self.FileId=FileId
        need(c.sizeof(Info)==52 and c.sizeof(Basic)==40 and c.sizeof(FileId)==24,"Win32 unexpected native information structure size")
        def api(name,restype,argtypes):
            fn=getattr(self.k,name);fn.restype=restype;fn.argtypes=argtypes;return fn
        self.create=api("CreateFileW",w.HANDLE,[w.LPCWSTR,w.DWORD,w.DWORD,w.LPVOID,w.DWORD,w.DWORD,w.HANDLE])
        self.close_handle=api("CloseHandle",w.BOOL,[w.HANDLE])
        self.get_type=api("GetFileType",w.DWORD,[w.HANDLE])
        self.get_info=api("GetFileInformationByHandle",w.BOOL,[w.HANDLE,c.POINTER(Info)])
        self.get_info_ex=api("GetFileInformationByHandleEx",w.BOOL,[w.HANDLE,c.c_int,w.LPVOID,w.DWORD])
        self.get_path=api("GetFinalPathNameByHandleW",w.DWORD,[w.HANDLE,w.LPWSTR,w.DWORD,w.DWORD])
        self.read_file=api("ReadFile",w.BOOL,[w.HANDLE,w.LPVOID,w.DWORD,c.POINTER(w.DWORD),w.LPVOID])
    def checked(self,ok,stage):
        need(ok,"Win32 native "+stage+" failed (error "+str(self.c.get_last_error())+")")
    def open(self,path):
        # GENERIC_READ, FILE_SHARE_READ only, OPEN_EXISTING, OPEN_REPARSE_POINT.
        h=self.create(str(path),0x80000000,0x1,None,3,0x00200000,None)
        self.checked(h not in (None,0,self.c.c_void_p(-1).value),"CreateFileW")
        return h
    def close(self,h):self.checked(self.close_handle(h),"CloseHandle")
    def snapshot(self,h):
        c=self.c
        kind=self.get_type(h);self.checked(kind==1,"GetFileType disk")
        info=self.Info();self.checked(self.get_info(h,c.byref(info)),"GetFileInformationByHandle")
        fid=self.FileId();self.checked(self.get_info_ex(h,18,c.byref(fid),c.sizeof(fid)),"FileIdInfo")
        basic=self.Basic();self.checked(self.get_info_ex(h,0,c.byref(basic),c.sizeof(basic)),"FileBasicInfo")
        # The two handle APIs must agree on file attributes. Change/write
        # time comes from the same FileBasicInfo API for all samples.
        need(info.attributes==basic.attributes,"Win32 handle attributes disagree")
        buf=c.create_unicode_buffer(32768)
        n=self.get_path(h,buf,len(buf),0);self.checked(0<n<len(buf),"GetFinalPathNameByHandleW")
        return {"type":kind,"attributes":info.attributes,"volumeSerial":info.volume,"fileIndex":info.indexHigh<<32|info.indexLow,"fileIdVolume":fid.volume,"fileId":bytes(fid.id).hex(),"size":info.sizeHigh<<32|info.sizeLow,"links":info.links,"creation":basic.creation,"lastWrite":basic.lastWrite,"changeTime":basic.change,"finalPath":buf.value}
    def read(self,h,size):
        buf=self.c.create_string_buffer(size+1);actual=self.w.DWORD()
        self.checked(self.read_file(h,buf,size+1,self.c.byref(actual),None),"ReadFile")
        return bytes(buf.raw[:actual.value])
def windows_regular_bytes(path,api):
    primary=api.open(path)
    try:
        before=api.snapshot(primary);validate_windows_snapshot(before,path)
        # While the original handle denies write/delete, open the same
        # canonical name independently; both native file IDs must agree.
        second=api.open(path)
        try:
            independently=api.snapshot(second);validate_windows_snapshot(independently,path)
            same_windows_snapshot(before,independently,"independent-open")
            data=api.read(primary,before["size"])
            need(len(data)==before["size"],"Win32 held native byte count changed")
            after=api.snapshot(primary);validate_windows_snapshot(after,path)
            same_windows_snapshot(before,after,"post-read")
            end=api.snapshot(second);validate_windows_snapshot(end,path)
            same_windows_snapshot(before,end,"independent-post-read")
            return data
        finally:api.close(second)
    finally:api.close(primary)
def regular(root,name):
    p=root/name;need(root.resolve(strict=True)==root and p.resolve(strict=True)==p and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(),"redirected reviewed path")
    if os.name=="nt":
        # Do not compare Python lstat/fstat fields across different Windows
        # APIs. Exact volume serial + file index + 128-bit handle identity,
        # no reparse and held byte verification apply instead.
        data=windows_regular_bytes(p,Win32ReadOnly())
        need(p.resolve(strict=True)==p and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(),"redirected reviewed path after native read")
        return data
    def key(x):return (x.st_dev,x.st_ino,x.st_mode,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
    info=p.lstat()
    def safe(x):return stat.S_ISREG(x.st_mode) and x.st_nlink==1 and not (getattr(x,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0)) and 0<x.st_size<=4*1024*1024
    need(safe(info),"nonregular/aliased/oversized reviewed file")
    if os.name!="nt":need(info.st_uid==os.geteuid() and stat.S_IMODE(info.st_mode)==0o644,"reviewed file mode/owner mismatch")
    flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_CLOEXEC",0)|getattr(os,"O_NONBLOCK",0)
    fd=os.open(p,flags)
    try:
        need(safe(os.fstat(fd)) and key(os.fstat(fd))==key(info),"reviewed file identity changed")
        with os.fdopen(fd,"rb",closefd=False) as f:data=f.read(info.st_size+1)
        need(len(data)==info.st_size and key(os.fstat(fd))==key(p.lstat())==key(info) and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(),"reviewed file changed")
        return data
    finally:os.close(fd)
def verify(root,env):
    root=root.resolve(strict=True)
    def raw(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=15)
    def git(*args):return raw(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    dispatch=importlib.util.module_from_spec(spec);spec.loader.exec_module(dispatch)
    event=json.loads(P(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf8"));ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179" and ctx["ref"]=="refs/heads/test/e2e-signed-windows-git-core" and env.get("RUNNER_OS") in ("Linux","Windows"),"wrong exact signed Windows lane")
    head=git("rev-parse","HEAD");expansion=git("show","-s","--format=%P","HEAD")
    need(head==ctx["source"] and expansion==REVIEWED_EXPANSION and git("rev-parse",expansion+"^{tree}")==REVIEWED_EXPANSION_TREE,"wrong exact prior Windows expansion correction")
    handle=git("show","-s","--format=%P",expansion)
    need(head==ctx["source"] and handle==REVIEWED_HANDLE and git("rev-parse",handle+"^{tree}")==REVIEWED_HANDLE_TREE,"wrong exact prior Windows handle correction")
    activation=git("show","-s","--format=%P",handle)
    need(head==ctx["source"] and activation==REVIEWED_ACTIVATION and git("rev-parse",activation+"^{tree}")==REVIEWED_ACTIVATION_TREE,"wrong exact prior Windows activation")
    previous=git("show","-s","--format=%P",activation)
    need(len(previous.split())==1 and git("rev-parse",previous+"^{tree}")==INERT_TREE and git("show","-s","--format=%P",previous)==BASE and git("rev-parse",BASE+"^{tree}")==BASE_TREE and not git("status","--porcelain","--untracked-files=all"),"wrong exact Windows activation ancestry or dirty source")
    need(git("rev-parse","--show-toplevel").replace("\\","/").lower()==str(root).replace("\\","/").lower(),"wrong checkout root")
    need(set(git("diff","--name-only","--no-renames",BASE,previous).splitlines())==INERT and set(git("diff","--name-only","--no-renames",previous,activation).splitlines())==ACTIVE and set(git("diff","--name-only","--no-renames",activation,handle).splitlines())==HANDLE_CORRECTION and set(git("diff","--name-only","--no-renames",handle,expansion).splitlines())==EXPANSION_CORRECTION and set(git("diff","--name-only","--no-renames",expansion,head).splitlines())==CORRECTION and set(git("diff","--name-only","--no-renames",BASE,head).splitlines())==INERT|ACTIVE,"wrong exact source cohort")
    expected=INERT|ACTIVE|INPUTS
    need(set(PINS)==expected-{GUARD},"incomplete reviewed SHA roster")
    for name in sorted(expected):
        current=regular(root,name);canonical=raw("cat-file","blob",head+":"+name)
        # Windows checkout CRLF conversion only, never arbitrary normalization.
        need(current==canonical or env["RUNNER_OS"]=="Windows" and b"\r" not in canonical and current==canonical.replace(b"\n",b"\r\n"),"reviewed working bytes differ")
        need(git("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(canonical)).encode()+b"\0"+canonical).hexdigest()+"\t"+name,"wrong exact Git mode/object")
        if name!=GUARD:need(sha(canonical)==PINS[name],"wrong reviewed file SHA")
        if name in INPUTS:need(git("ls-tree",BASE,"--",name)==git("ls-tree",head,"--",name),"retained source differs")
    return {"sourceSha":head,"sourceTree":git("rev-parse","HEAD^{tree}"),"reviewedExpansion":expansion,"reviewedExpansionTree":REVIEWED_EXPANSION_TREE,"reviewedHandle":handle,"reviewedHandleTree":REVIEWED_HANDLE_TREE,"reviewedActivation":activation,"reviewedActivationTree":REVIEWED_ACTIVATION_TREE,"inertTree":INERT_TREE,"base":BASE,"baseTree":BASE_TREE,"scenario":"windows/core-index-commit","profile":ctx["profile"],"caseAdmitted":False,"productBuild":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
