#!/usr/bin/env python3
"""Read-only Windows kernel TCP/process attribution for a disposable signed MR fixture.
No networking setup, no process launch, no authority to act. The caller must
establish the separate hosted/loopback/TLS scope and exact signed package proof.
"""
import ctypes as C, hashlib, os, pathlib, socket, stat, struct
from ctypes import wintypes as W
from contextlib import contextmanager

GLAB_SIZE=51981808
GLAB_SHA="419f3484420f7c0ac09923f17912f6bf817bc89149d3bc880fc95e983fbed189"
ZIP_SIZE=18218415
ZIP_SHA="0f2df88d582f697d748f85e382ad378e3c6bfe28e7e45151eb333776132919f1"
def need(ok,why):
    if not ok: raise ValueError(why)
def exact_pid(rows,peer,server):
    """GetExtendedTcpTable MIB_TCPROW_OWNER_PID rows, established client only."""
    need(peer[0]==server[0]=="127.0.0.1" and 0<peer[1]<65536 and server[1]==18443,"foreign/nonloopback endpoint")
    matches=[]
    for state,local,lport,remote,rport,pid in rows:
        if state==5 and (local,lport)==peer and (remote,rport)==server: matches.append(pid)
    need(len(matches)==1 and type(matches[0]) is int and matches[0]>0,"not one exact established client")
    return matches[0]
def decode_tcp_table(raw):
    need(len(raw)>=4,"truncated TCP table")
    n=struct.unpack_from("<I",raw)[0]
    need(n<=100000 and len(raw)>=4+24*n,"invalid TCP table roster")
    rows=[]
    for i in range(n):
        state,local,lport,remote,rport,pid=struct.unpack_from("<6I",raw,4+24*i)
        rows.append((state,socket.inet_ntoa(struct.pack("<I",local)),socket.ntohs(lport&65535),socket.inet_ntoa(struct.pack("<I",remote)),socket.ntohs(rport&65535),pid))
    return rows
def tcp_table():
    need(os.name=="nt","Windows kernel table required")
    api=C.WinDLL("iphlpapi",use_last_error=True).GetExtendedTcpTable
    api.argtypes=(C.c_void_p,C.POINTER(W.DWORD),W.BOOL,W.ULONG,W.DWORD,W.ULONG)
    api.restype=W.DWORD
    size=W.DWORD()
    need(api(None,C.byref(size),False,2,5,0)==122 and 4<=size.value<=2400004,"TCP table size unavailable")
    for _ in range(3):
        buf=C.create_string_buffer(size.value);r=api(buf,C.byref(size),False,2,5,0)
        if r==0:return decode_tcp_table(buf.raw[:size.value])
        need(r==122 and 4<=size.value<=2400004,"TCP table unavailable")
    raise ValueError("unstable TCP table")
class PROCESSENTRY32W(C.Structure):
    _fields_=[("dwSize",W.DWORD),("cntUsage",W.DWORD),("th32ProcessID",W.DWORD),("th32DefaultHeapID",C.c_size_t),("th32ModuleID",W.DWORD),("cntThreads",W.DWORD),("th32ParentProcessID",W.DWORD),("pcPriClassBase",W.LONG),("dwFlags",W.DWORD),("szExeFile",W.WCHAR*260)]
def api():
    need(os.name=="nt","Windows kernel required")
    k=C.WinDLL("kernel32",use_last_error=True)
    k.OpenProcess.argtypes=(W.DWORD,W.BOOL,W.DWORD);k.OpenProcess.restype=W.HANDLE
    k.CloseHandle.argtypes=(W.HANDLE,);k.CloseHandle.restype=W.BOOL
    k.GetProcessId.argtypes=(W.HANDLE,);k.GetProcessId.restype=W.DWORD
    k.GetProcessTimes.argtypes=(W.HANDLE,*([C.POINTER(W.FILETIME)]*4));k.GetProcessTimes.restype=W.BOOL
    k.GetExitCodeProcess.argtypes=(W.HANDLE,C.POINTER(W.DWORD));k.GetExitCodeProcess.restype=W.BOOL
    k.QueryFullProcessImageNameW.argtypes=(W.HANDLE,W.DWORD,W.LPWSTR,C.POINTER(W.DWORD));k.QueryFullProcessImageNameW.restype=W.BOOL
    k.CreateToolhelp32Snapshot.argtypes=(W.DWORD,W.DWORD);k.CreateToolhelp32Snapshot.restype=W.HANDLE
    for f in (k.Process32FirstW,k.Process32NextW):f.argtypes=(W.HANDLE,C.POINTER(PROCESSENTRY32W));f.restype=W.BOOL
    return k
def ppid(k,pid):
    snap=k.CreateToolhelp32Snapshot(2,0)
    need(snap not in (None,C.c_void_p(-1).value),"process snapshot unavailable")
    try:
        ent=PROCESSENTRY32W();ent.dwSize=C.sizeof(ent);matches=[]
        ok=k.Process32FirstW(snap,C.byref(ent))
        need(ok,"process snapshot empty")
        while ok:
            if ent.th32ProcessID==pid:matches.append(int(ent.th32ParentProcessID))
            ok=k.Process32NextW(snap,C.byref(ent))
        need(C.get_last_error()==18 and len(matches)==1 and matches[0]>0 and matches[0]!=pid,"not one stable parent process")
        return matches[0]
    finally:need(k.CloseHandle(snap),"snapshot handle close failed")
@contextmanager
def held(k,pid):
    h=k.OpenProcess(0x1000,False,pid)
    need(h,"exact process handle unavailable")
    try:yield h
    finally:need(k.CloseHandle(h),"process handle close failed")
def identity(k,h,pid):
    need(k.GetProcessId(h)==pid,"kernel process handle PID mismatch")
    ct,et,kt,ut=(W.FILETIME() for _ in range(4));exitcode=W.DWORD()
    need(k.GetProcessTimes(h,C.byref(ct),C.byref(et),C.byref(kt),C.byref(ut)) and k.GetExitCodeProcess(h,C.byref(exitcode)) and exitcode.value==259 and et.dwLowDateTime==et.dwHighDateTime==0,"process is not live")
    path=C.create_unicode_buffer(32768);n=W.DWORD(len(path))
    need(k.QueryFullProcessImageNameW(h,0,path,C.byref(n)) and 0<n.value<len(path) and len(path.value)==n.value,"process image unavailable")
    return {"pid":pid,"ppid":ppid(k,pid),"start":(ct.dwHighDateTime<<32)|ct.dwLowDateTime,"exe":str(pathlib.Path(path.value))}
def file_identity(path,expected_size,digest):
    # Reuse #280 actual-proven Win32 held-handle APIs, not cross-API
    # Python lstat/fstat inode comparison (historically fails on Windows).
    import importlib.util
    path=pathlib.Path(path)
    spec=importlib.util.spec_from_file_location("signed_windows_scope",pathlib.Path(__file__).with_name("e2e-signed-windows-index-commit-scope.py"))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.MAX_REVIEWED_BYTES=256*1024*1024
    native=module.Win32ReadOnly()
    primary=native.open(path)
    try:
        first=native.snapshot(primary);module.validate_windows_snapshot(first,path)
        need(expected_size is None or first["size"]==expected_size,"wrong exact image size")
        secondary=native.open(path)
        try:
            other=native.snapshot(secondary);module.validate_windows_snapshot(other,path);module.same_windows_snapshot(first,other,"secondary")
            data=native.read(primary,first["size"])
            need(len(data)==first["size"] and hashlib.sha256(data).hexdigest()==digest,"image digest differs")
            module.same_windows_snapshot(first,native.snapshot(primary),"after-read")
            module.same_windows_snapshot(first,native.snapshot(secondary),"secondary-after")
            return first
        finally:native.close(secondary)
    finally:native.close(primary)
def same_path(a,b):
    return str(pathlib.Path(a)).casefold()==str(pathlib.Path(b)).casefold()
@contextmanager
def owned_request(peer,server,glab_path,app_path,app_sha,expected_parent):
    """Yield exact peer receipt and independently recheck before response.
    expected_parent is an exact live process identity captured by the caller;
    this must be the fixture's authorized app or explicit preflight process.
    """
    k=api();pid=exact_pid(tcp_table(),peer,server)
    with held(k,pid) as child_h:
        child=identity(k,child_h,pid)
        need(same_path(child["exe"],glab_path),"socket owner is not exact pinned glab")
        child_file=file_identity(glab_path,GLAB_SIZE,GLAB_SHA)
        with held(k,child["ppid"]) as parent_h:
            parent=identity(k,parent_h,child["ppid"])
            need(parent==expected_parent and parent["start"]<child["start"] and same_path(parent["exe"],app_path),"foreign/stale parent")
            parent_file=file_identity(app_path,None,app_sha)
            receipt={"peer":list(peer),"server":list(server),"client":child,"parent":parent}
            def verify():
                need(exact_pid(tcp_table(),peer,server)==pid and identity(k,child_h,pid)==child and identity(k,parent_h,parent["pid"])==parent and file_identity(glab_path,GLAB_SIZE,GLAB_SHA)==child_file and file_identity(app_path,None,app_sha)==parent_file,"accepted peer/owner or image changed")
            verify()
            yield receipt
            verify()
