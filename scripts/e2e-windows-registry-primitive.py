"""Closed first-party Windows rename primitive qualification; no product data."""
import ctypes as C
import pathlib,sys
from ctypes import wintypes as W

READ=0x80000000;WRITE=0x40000000;DELETE=0x10000
OPEN_REPARSE=0x200000;BACKUP_SEMANTICS=0x2000000
class Rename(C.Structure):
    _fields_=[("Flags",W.DWORD),("RootDirectory",W.HANDLE),("FileNameLength",W.DWORD),("FileName",W.WCHAR*1)]
class FileId(C.Structure):
    _fields_=[("VolumeSerialNumber",C.c_uint64),("FileId",C.c_ubyte*16)]
def need(ok,msg):
    if not ok:raise ValueError(msg)
def rename_buffer(path,replace):
    need(path.is_absolute() and path.name=="registry.json","wrong fixed target")
    name=str(path).encode("utf-16-le")
    need(0<len(name)<65534 and "\0" not in str(path),"wrong UTF16 target length")
    off=Rename.FileName.offset
    buf=C.create_string_buffer(off+len(name)+2)
    row=Rename.from_buffer(buf)
    row.Flags=3 if replace else 0;row.RootDirectory=None;row.FileNameLength=len(name)
    C.memmove(C.addressof(buf)+off,name+b"\0\0",len(name)+2)
    return (22 if replace else 3),buf

def run(root):
    need(sys.platform=="win32" and C.sizeof(W.WCHAR)==2 and C.sizeof(W.DWORD)==4 and Rename.FileName.offset==20 and C.sizeof(W.HANDLE)==8,"wrong Windows SDK ABI")
    k=C.WinDLL("kernel32",use_last_error=True)
    def bind(n,rest,*args):
        f=getattr(k,n);f.argtypes=list(args);f.restype=rest;return f
    ptr=C.c_void_p;dw=W.DWORD;h=W.HANDLE;bp=C.POINTER(dw)
    openf=bind("CreateFileW",h,W.LPCWSTR,dw,dw,ptr,dw,dw,h)
    close=bind("CloseHandle",W.BOOL,h)
    setinfo=bind("SetFileInformationByHandle",W.BOOL,h,C.c_int,ptr,dw)
    getinfo=bind("GetFileInformationByHandleEx",W.BOOL,h,C.c_int,ptr,dw)
    writef=bind("WriteFile",W.BOOL,h,ptr,dw,bp,ptr)
    readf=bind("ReadFile",W.BOOL,h,ptr,dw,bp,ptr)
    seek=bind("SetFilePointerEx",W.BOOL,h,C.c_int64,ptr,dw)
    flush=bind("FlushFileBuffers",W.BOOL,h)
    move=bind("MoveFileExW",W.BOOL,W.LPCWSTR,W.LPCWSTR,dw)
    invalid=C.c_void_p(-1).value;handles=[];receipt={"complete":False,"operations":[]}
    # Exact synthetic local canonical path, same verbatim form as fs::canonicalize.
    root.mkdir(mode=0o700);root=root.resolve(strict=True)
    need(root.is_absolute() and root.drive and not str(root).startswith("\\\\") and not getattr(root.lstat(),"st_file_attributes",0)&0x400,"wrong private root")
    root=pathlib.Path("\\\\?\\"+str(root))
    def event(step,ok):
        code=0 if ok else C.get_last_error()
        receipt["operations"].append({"step":step,"success":bool(ok),"win32":code})
        return bool(ok)
    def opened(p,access,share,disposition,flags):
        need(p==root or p.parent==root or p.parent.parent==root,"foreign private fixture path")
        C.set_last_error(0);v=openf(str(p),access,share,None,disposition,flags,None)
        need(event("open",v not in (None,invalid)),"native fixture open failed")
        handles.append(v);return v
    def closed(v):
        need(v in handles,"unknown fixture handle")
        C.set_last_error(0);need(event("close",close(v)),"native fixture close failed");handles.remove(v)
    def identity(v):
        out=FileId();C.set_last_error(0);need(event("identity",getinfo(v,18,C.byref(out),C.sizeof(out))),"native file identity unavailable")
        return (out.VolumeSerialNumber,bytes(out.FileId))
    def bytes_at(v):
        n=dw();out=C.create_string_buffer(64);need(event("seek",seek(v,0,None,0)) and event("read",readf(v,out,len(out),C.byref(n),None)),"native fixture read failed")
        need(n.value<64,"oversized fixture");return out.raw[:n.value]
    def new_file(p,b):
        v=opened(p,READ|WRITE|DELETE,1,1,OPEN_REPARSE);n=dw();buf=C.create_string_buffer(b)
        need(event("write",writef(v,buf,len(b),C.byref(n),None)) and n.value==len(b) and event("flush",flush(v)),"native fixture write failed");return v
    def rename(v,p,replace,expected):
        cls,buf=rename_buffer(p,replace);C.set_last_error(0)
        ok=event("replace-held" if replace else "initial-no-replace",setinfo(v,cls,buf,len(buf)))
        need(ok==expected,"native exact rename contract failed")
    def named(p):
        return opened(p,READ,7,3,OPEN_REPARSE)
    try:
        # Hold and recheck both directories (no delete-share) throughout.
        root_h=opened(root,READ,3,3,OPEN_REPARSE|BACKUP_SEMANTICS);rid=identity(root_h)
        directory=root/"namespace";directory.mkdir();dir_h=opened(directory,READ,3,3,OPEN_REPARSE|BACKUP_SEMANTICS);did=identity(dir_h)
        target=directory/"registry.json";a=new_file(directory/"stage-a",b"old");aid=identity(a)
        rename(a,target,False,True);held=named(target);need(identity(held)==aid and bytes_at(held)==b"old","initial named identity/bytes differ");closed(a)
        # No-replace must refuse even when an exact existing held reader is present.
        b=new_file(directory/"stage-b",b"must not replace");bid=identity(b);rename(b,target,False,False)
        check=named(target);need(identity(check)==aid and bytes_at(check)==b"old" and identity(b)==bid,"no-replace altered bytes or identity");closed(check);closed(b)
        c=new_file(directory/"stage-c",b"new");cid=identity(c);rename(c,target,True,True)
        fresh=named(target);need(cid!=aid and identity(fresh)==identity(c)==cid and bytes_at(fresh)==b"new" and identity(held)==aid and bytes_at(held)==b"old","held reader atomic replacement identity/bytes differ")
        closed(fresh);closed(c);closed(held)
        # Independent classic observation, same synthetic target and retained reader.
        original=named(target);oid=identity(original);d=new_file(directory/"stage-d",b"classic");di=identity(d);closed(d)
        C.set_last_error(0);classic=event("classic-movefileex-observation",move(str(directory/"stage-d"),str(target),1))
        observed=named(target)
        need(identity(original)==oid and bytes_at(original)==b"new" and identity(observed)==(di if classic else oid) and bytes_at(observed)==(b"classic" if classic else b"new"),"classic observation inconsistent")
        closed(observed);closed(original)
        need(identity(root_h)==rid and identity(dir_h)==did,"held directory identity changed")
        closed(dir_h);closed(root_h)
        expected={"registry.json","stage-b"}|(set() if classic else {"stage-d"})
        need(set(x.name for x in directory.iterdir())==expected,"unexpected synthetic fixture roster")
        for name in expected:
            p=directory/name;st=p.lstat();need(p.is_file() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1,"aliased synthetic cleanup file");p.unlink()
        directory.rmdir();root.rmdir();receipt["complete"]=True
    except Exception as error:
        receipt["failureKind"]=type(error).__name__
    finally:
        # No path-based deletion after uncertainty; only close our exact known handles.
        while handles:
            v=handles.pop();C.set_last_error(0);event("finally-close",close(v))
        root_exists=root.exists()
        receipt["cleanupComplete"]=not root_exists and not handles
    # Caller persists categorical proof even on failure.
    return receipt
