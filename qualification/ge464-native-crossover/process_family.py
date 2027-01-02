"""Held native benchmark sampler. Synthetic hosted fixture only.
Attributable root+descendants, explicit unassigned WebKit service observations.
No process-name kill, no inference of ownership from name or temporal onset.
"""
import ctypes,os,pathlib,subprocess,sys,time
def _linux_table():
    result={}
    for p in pathlib.Path("/proc").iterdir():
        if not p.name.isdecimal():continue
        try:
            s=(p/"stat").read_text();tail=s[s.rindex(")")+2:].split()
            result[int(p.name)]=(int(tail[1]),s[s.index("(")+1:s.rindex(")")])
        except (OSError,IndexError,ValueError):pass
    return result
def _linux_read(pid):
    p=pathlib.Path("/proc")/str(pid)
    try:
        s=(p/"stat").read_text();t=s[s.rindex(")")+2:].split()
        start=int(t[19])
        cpu=(int(t[11])+int(t[12]))*1_000_000_000//os.sysconf("SC_CLK_TCK")
        smaps=(p/"smaps_rollup").read_text()
        pss=next(int(x.split()[1])*1024 for x in smaps.splitlines() if x.startswith("Pss:"))
        again=(p/"stat").read_text();t2=again[again.rindex(")")+2:].split()
        if int(t2[19])!=start:return None
        return {"pid":pid,"start":start,"cpu_ns":cpu,"pss_bytes":pss}
    except (OSError,ValueError,IndexError,StopIteration):return None
class _RUsageV0(ctypes.Structure):
    # XNU bsd/sys/resource.h rusage_info_v0, exact public ABI.
    _fields_=[("uuid",ctypes.c_uint8*16)]+[(x,ctypes.c_uint64) for x in (
      "user","system","pkg_idle_wkups","interrupt_wkups","pageins","wired","resident","footprint","start","exit")]
def _mac_table():
    out={}
    for line in subprocess.check_output(["ps","-ax","-o","pid=,ppid=,comm="],text=True,timeout=3).splitlines():
        v=line.strip().split(None,2)
        if len(v)==3:out[int(v[0])]=(int(v[1]),v[2])
    return out
_mac_lib=None
_mac_timebase=None
def _mac_read(pid):
    global _mac_lib,_mac_timebase
    if _mac_lib is None:
        assert ctypes.sizeof(_RUsageV0)==96
        _mac_lib=ctypes.CDLL("/usr/lib/libproc.dylib",use_errno=True)
        _mac_lib.proc_pid_rusage.argtypes=[ctypes.c_int,ctypes.c_int,ctypes.c_void_p]
        _mac_lib.proc_pid_rusage.restype=ctypes.c_int
        # XNU task power usage rm_time_mach, NOT nanoseconds on arm64.
        class Timebase(ctypes.Structure):_fields_=[('numer',ctypes.c_uint32),('denom',ctypes.c_uint32)]
        tb=Timebase();mach=ctypes.CDLL(None).mach_timebase_info
        mach.argtypes=[ctypes.POINTER(Timebase)];mach.restype=ctypes.c_int
        if mach(ctypes.byref(tb))!=0 or not tb.numer or not tb.denom:raise RuntimeError('Mach timebase unavailable')
        _mac_timebase=(int(tb.numer),int(tb.denom))
    info=_RUsageV0()
    if _mac_lib.proc_pid_rusage(pid,0,ctypes.byref(info))!=0 or info.start==0:return None
    numer,denom=_mac_timebase
    raw=int(info.user+info.system)
    return {"pid":pid,"start":int(info.start),"cpu_ns":raw*numer//denom,"cpu_mach_raw":raw,"mach_timebase":_mac_timebase,
            "phys_footprint_bytes":int(info.footprint),"resident_bytes":int(info.resident)}
def _win_api():
    # Explicit Win32 ABI, PrivateUsage is commit, NOT private working set.
    from ctypes import wintypes as W
    k=ctypes.WinDLL("kernel32",use_last_error=True);p=ctypes.WinDLL("psapi",use_last_error=True)
    class Entry(ctypes.Structure):
        _fields_=[("dwSize",W.DWORD),("cntUsage",W.DWORD),("pid",W.DWORD),("heap",ctypes.c_size_t),
          ("module",W.DWORD),("threads",W.DWORD),("ppid",W.DWORD),("pri",W.LONG),("flags",W.DWORD),("exe",W.WCHAR*260)]
    class Mem(ctypes.Structure):
        _fields_=[("cb",W.DWORD),("faults",W.DWORD)]+[(x,ctypes.c_size_t) for x in
          ("peak_ws","ws","peak_paged","paged","peak_nonpaged","nonpaged","pagefile","peak_pagefile","private")]
    k.CreateToolhelp32Snapshot.argtypes=[W.DWORD,W.DWORD];k.CreateToolhelp32Snapshot.restype=W.HANDLE
    for fn in (k.Process32FirstW,k.Process32NextW):
        fn.argtypes=[W.HANDLE,ctypes.POINTER(Entry)];fn.restype=W.BOOL
    k.OpenProcess.argtypes=[W.DWORD,W.BOOL,W.DWORD];k.OpenProcess.restype=W.HANDLE
    k.CloseHandle.argtypes=[W.HANDLE];k.CloseHandle.restype=W.BOOL
    k.GetProcessTimes.argtypes=[W.HANDLE]+[ctypes.POINTER(W.FILETIME)]*4;k.GetProcessTimes.restype=W.BOOL
    p.GetProcessMemoryInfo.argtypes=[W.HANDLE,ctypes.POINTER(Mem),W.DWORD];p.GetProcessMemoryInfo.restype=W.BOOL
    return k,p,Entry,Mem,W
_win=None
def _win_table():
    global _win
    if _win is None:_win=_win_api()
    k,p,Entry,_,W=_win;out={}
    h=k.CreateToolhelp32Snapshot(2,0)
    if h in (None,ctypes.c_void_p(-1).value):raise OSError("Toolhelp process snapshot failed")
    try:
        e=Entry();e.dwSize=ctypes.sizeof(e);ok=k.Process32FirstW(h,ctypes.byref(e))
        while ok:
            out[int(e.pid)]=(int(e.ppid),e.exe)
            ok=k.Process32NextW(h,ctypes.byref(e))
    finally:k.CloseHandle(h)
    return out
def _win_read(pid):
    global _win
    if _win is None:_win=_win_api()
    k,p,_,Mem,W=_win
    h=k.OpenProcess(0x1000|0x0010,False,pid)
    if not h:return None
    try:
        a,b,c,d=[W.FILETIME() for _ in range(4)]
        if not k.GetProcessTimes(h,*(ctypes.byref(x) for x in (a,b,c,d))):return None
        def value(x):return (int(x.dwHighDateTime)<<32)|int(x.dwLowDateTime)
        m=Mem();m.cb=ctypes.sizeof(m)
        if not p.GetProcessMemoryInfo(h,ctypes.byref(m),m.cb):return None
        return {"pid":pid,"start":value(a),"cpu_ns":(value(c)+value(d))*100,
                "private_commit_bytes":int(m.private),"working_set_bytes":int(m.ws)}
    finally:k.CloseHandle(h)
def platform_api():
    if sys.platform.startswith("linux"):return _linux_table,_linux_read,"pss_bytes"
    if sys.platform=="darwin":return _mac_table,_mac_read,"phys_footprint_bytes"
    if sys.platform=="win32":return _win_table,_win_read,"private_commit_bytes"
    raise RuntimeError("unsupported native sampler platform")
def family(table,root):
    result={root}
    # Bounded finite graph closure; no process name matches for ownership.
    for _ in range(len(table)+1):
        next_=result|{pid for pid,(ppid,_) in table.items() if ppid in result}
        if next_==result:return result
        result=next_
    raise RuntimeError("process family closure exceeded process count")
def webkit_name(name):
    base=name.rsplit("/",1)[-1].lower()
    return base in {"com.apple.webkit.webcontent","com.apple.webkit.networking","com.apple.webkit.gpu"}
def baseline_webkit():
    if sys.platform!="darwin":return set()
    t,r,_=platform_api()
    return {(pid,i["start"]) for pid,(_,name) in t().items() if webkit_name(name) and (i:=r(pid)) is not None}
class FamilySampler:
    def __init__(self,pid,baseline=()):
        self.table,self.read,self.metric=platform_api()
        self.pid=pid;self.initial=self.read(pid)
        if not self.initial:raise RuntimeError("owned root identity unavailable")
        self.baseline=set(baseline);self.prev={};self.prev_unassigned={};self.prior_time=None
    def sample(self):
        t0=time.monotonic_ns();table=self.table()
        root=self.read(self.pid)
        if root is None or root["start"]!=self.initial["start"]:
            raise RuntimeError("owned root gone or reused; no sample")
        ids=family(table,self.pid);known=[];missing=[]
        for pid in sorted(ids):
            rec=root if pid==self.pid else self.read(pid)
            if rec is None:missing.append(pid)
            else:known.append(rec)
        after=self.table();after_ids=family(after,self.pid)
        stable=[]
        for rec in known:
            pid=rec["pid"]
            if pid==self.pid or pid in after_ids and table.get(pid)==after.get(pid):
                stable.append(rec)
            else:missing.append(pid)
        known=stable
        now=time.monotonic_ns()
        # Revalidate root after all reads; never credit stale/reused root.
        again=self.read(self.pid)
        if not again or again["start"]!=self.initial["start"]:raise RuntimeError("root changed mid-sample")
        current={(x["pid"],x["start"]):x["cpu_ns"] for x in known}
        if any(current[k]<self.prev[k] for k in current.keys()&self.prev.keys()):raise RuntimeError("CPU counter decreased")
        delta=sum(current[k]-self.prev[k] for k in current.keys()&self.prev.keys())
        interval=now-self.prior_time if self.prior_time is not None else None
        new=len(current.keys()-self.prev.keys());gone=len(self.prev.keys()-current.keys())
        self.prev=current;self.prior_time=now
        unassigned=[]
        if sys.platform=="darwin":
            for pid,(_,name) in table.items():
                if pid in ids or not webkit_name(name):continue
                v=self.read(pid)
                if v is not None and (pid,v["start"]) not in self.baseline:
                    # Observational only; may belong to another program.
                    unassigned.append(v)
        unknown_current={(x["pid"],x["start"]):x["cpu_ns"] for x in unassigned}
        unassigned_delta=sum(max(0,unknown_current[k]-self.prev_unassigned[k]) for k in unknown_current.keys()&self.prev_unassigned.keys())
        self.prev_unassigned=unknown_current
        return {"monotonic_ns":now,"root_pid":self.pid,"root_start":self.initial["start"],"metric":self.metric,
                "known_bytes":sum(x[self.metric] for x in known),"known":known,"missing":sorted(set(missing)),"descendant_count_observed":len(ids),
                "cpu_core_equiv_lower_bound":delta/interval if interval else None,"cpu_interval_ns":interval,
                "cpu_new_members":new,"cpu_gone_members":gone,
                "attribution":"verified root and observed descendants only; shared-engine or detached helpers may be omitted",
                "unassigned_webkit_cpu_core_equiv_observed_lower_bound":unassigned_delta/interval if interval and sys.platform=="darwin" else None,
                "unassigned_new_webkit":unassigned,"unassigned_webkit_bytes":sum(x[self.metric] for x in unassigned),
                "sampler_ms":(time.monotonic_ns()-t0)/1e6}
