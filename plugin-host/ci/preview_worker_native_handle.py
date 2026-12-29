"""Read-only candidate inspection; native Win32 exact held identity, never execution."""
import re
import ntpath
import hashlib

def require(ok,msg):
    if not ok: raise ValueError(msg)

WINDOWS_UNSAFE_ATTRIBUTES=0x10|0x40|0x400|0x1000 # directory/device/reparse/offline
WINDOWS_SNAPSHOT_KEYS={"type","attributes","volumeSerial","fileIndex","fileIdVolume","fileId","size","links","creation","lastWrite","changeTime","finalPath"}
def windows_path(value):
    # GetFinalPathNameByHandleW with VOLUME_NAME_DOS uses the extended prefix.
    # Only a local absolute drive path is permissible, never UNC/Device/ADS.
    if isinstance(value,str) and value.startswith(chr(92)*2+"?"+chr(92)):value=value[4:]
    require(isinstance(value,str) and re.fullmatch(r"[A-Za-z]:[\\/][^:]+",value) is not None,"Win32 nonlocal or nonregular final path")
    return ntpath.normcase(ntpath.normpath(value))
def validate_windows_snapshot(row,path,maximum,links=(1,)):
    require(isinstance(row,dict) and set(row)==WINDOWS_SNAPSHOT_KEYS,"Win32 incomplete native handle fields")
    require(row["type"]==1 and type(row["attributes"]) is int and not row["attributes"]&WINDOWS_UNSAFE_ATTRIBUTES and type(row["links"]) is int and row["links"] in links and
         type(row["size"]) is int and 0<row["size"]<=maximum,"Win32 nonregular/reparse/aliased/oversized native file")
    require(all(type(row[k]) is int and row[k]>=0 for k in ("volumeSerial","fileIndex","fileIdVolume","creation","lastWrite","changeTime")) and row["fileIndex"]>0 and
         isinstance(row["fileId"],str) and re.fullmatch("[a-f0-9]{32}",row["fileId"]) and row["fileId"]!="0"*32,"Win32 incomplete volume/file identity")
    require(windows_path(row["finalPath"])==windows_path(str(path)),"Win32 actual final handle path mismatch")
def same_windows_snapshot(left,right,stage):
    changed=sorted(k for k in WINDOWS_SNAPSHOT_KEYS if left[k]!=right[k])
    # Never log raw volume IDs, inode/file IDs, timestamps or absolute paths.
    require(not changed,"Win32 handle identity changed at "+stage+": "+",".join(changed))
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
        require(c.sizeof(Info)==52 and c.sizeof(Basic)==40 and c.sizeof(FileId)==24,"Win32 unexpected native information structure size")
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
        require(ok,"Win32 native "+stage+" failed (error "+str(self.c.get_last_error())+")")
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
        require(info.attributes==basic.attributes,"Win32 handle attributes disagree")
        buf=c.create_unicode_buffer(32768)
        n=self.get_path(h,buf,len(buf),0);self.checked(0<n<len(buf),"GetFinalPathNameByHandleW")
        return {"type":kind,"attributes":info.attributes,"volumeSerial":info.volume,"fileIndex":info.indexHigh<<32|info.indexLow,"fileIdVolume":fid.volume,"fileId":bytes(fid.id).hex(),"size":info.sizeHigh<<32|info.sizeLow,"links":info.links,"creation":basic.creation,"lastWrite":basic.lastWrite,"changeTime":basic.change,"finalPath":buf.value}
    def read(self,h,size):
        buf=self.c.create_string_buffer(size+1);actual=self.w.DWORD()
        self.checked(self.read_file(h,buf,size+1,self.c.byref(actual),None),"ReadFile")
        return bytes(buf.raw[:actual.value])

def windows_held(path, maximum, contents=False, api=None, *, cargo_output=None):
    # Only the exact fresh Cargo output copy may admit its standard hardlink.
    links=(1,2) if cargo_output is not None else (1,)
    api = Win32ReadOnly() if api is None else api
    primary = api.open(path)
    try:
        before = api.snapshot(primary)
        validate_windows_snapshot(before,path,maximum,links)
        second = api.open(path)
        try:
            independently = api.snapshot(second)
            validate_windows_snapshot(independently,path,maximum,links)
            same_windows_snapshot(before,independently,"independent-open")
            remaining=before["size"]; h=hashlib.sha256(); head=bytearray()
            body=bytearray() if contents else None
            while remaining:
                block=api.read(primary,min(remaining,1024*1024)-1)
                require(0<len(block)<=remaining and len(block)<=1024*1024,"candidate native byte count changed")
                remaining-=len(block);h.update(block)
                if cargo_output is not None: require(cargo_output.write(block)==len(block),"short staged Worker write")
                if len(head)<4096: head.extend(block[:4096-len(head)])
                if contents: body.extend(block)
            require(api.read(primary,0)==b"","candidate native file grew")
            if cargo_output is not None:
                remaining=before["size"]; check=hashlib.sha256()
                while remaining:
                    block=api.read(second,min(remaining,1024*1024)-1)
                    require(0<len(block)<=remaining and len(block)<=1024*1024,"Cargo source second native read changed")
                    remaining-=len(block);check.update(block)
                require(api.read(second,0)==b"" and check.digest()==h.digest(),"Cargo source native reread differs")
            for handle in (primary,second):
                end=api.snapshot(handle);validate_windows_snapshot(end,path,maximum,links)
                same_windows_snapshot(before,end,"post-read")
            return {"sha256":h.hexdigest(),"bytes":before["size"],"mode":0,"header":bytes(head),"raw":bytes(body) if contents else None}
        finally: api.close(second)
    finally: api.close(primary)
