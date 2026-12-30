"""Dedicated one-shot installed official WebView2 fixed runtime acquisition only, no package/admission."""
import contextlib,ctypes,hashlib,json,os,pathlib,re,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";BRANCH="test/e2e-windows-webview2-fixed-runtime-acquisition";REF="refs/heads/"+BRANCH
WORKFLOW=".github/workflows/e2e-regression.yml"
BASE="a5ce2f2cea15c5a226a521af4bb84ba394fd126f";TREE="8a6d8c79b9299a291bc0fa2c036e505be4dd0aea"
SELF="scripts/e2e-windows-webview2-fixed-acquisition-scope.py"
PINS={'scripts/e2e-windows-webview2-fixed-acquisition.py': 'ecf2ba7192a051f1f7294b6f6af2a0d9938043dbe4a33fbe64d15b27b7e9689b', 'scripts/e2e-windows-webview2-fixed-acquisition.test.py': '1821c95e9a6fe520707db18a7a9df52c753d2257b08ef35a6f336e3a187e9280', 'scripts/e2e-windows-webview2-fixed-acquisition-scope.test.py': '341b7003370f1d21baf474d09325833a77fbf528245370a4252ae8952f0d6ba2', '.github/workflows/e2e-regression.yml': 'c62cae91a1c0f392e66b200609a10c1ff5c155700ec22e4895cfd84a9833a152'}
RETAINED={"scripts/e2e-windows-webview2-fixed-acquisition.py":"6efe49f303188993f662096953d380f054989c76","scripts/e2e-windows-webview2-fixed-acquisition.test.py":"ab7c3e62b1ff675d3d4ff2ece54628d9b575d836"}
def need(v,why="wrong exact fixed WebView2 acquisition source or dispatch"):
 if not v:raise ValueError(why)
MAX_EXPANDED=1024*1024
# Exact reviewed self-contained native custody helper, never import candidate source.
def no_reparse(p):
    s=p.lstat()
    need(not stat.S_ISLNK(s.st_mode) and not getattr(s,"st_file_attributes",0)&0x400,"reparse point")
    return s
def lexical_local_path(p):
    w=pathlib.PureWindowsPath(str(p))
    need(w.is_absolute() and re.fullmatch("[A-Za-z]:",w.drive) is not None and w.root=="\\","local drive path only")
    need(all(c not in (".","..") and ":" not in c and c==c.strip(" ") and not c.endswith(".") for c in w.parts[1:]),"unsafe local path component")
    return w.anchor
def fixed_local_volume(anchor):
    from ctypes import wintypes as w
    k=ctypes.WinDLL(r"C:\Windows\System32\kernel32.dll",use_last_error=True)
    call=k.GetDriveTypeW;call.argtypes=[w.LPCWSTR];call.restype=w.UINT
    need(call(anchor)==3,"fixed local volume only")
def pathcheck(p):
    anchor=lexical_local_path(p)
    fixed_local_volume(anchor)
    # Never resolve or walk through an unverified ancestor. The leaf is
    # checked last so a junction/symlink cannot redirect its descendants.
    for q in reversed(p.parents):
        need(stat.S_ISDIR(no_reparse(q).st_mode),"non-directory ancestor")
    no_reparse(p)
    need(p.resolve(strict=True)==p,"canonical local path")
def checked_entry(p):
    pathcheck(p);s=no_reparse(p)
    need(stat.S_ISDIR(s.st_mode) or (stat.S_ISREG(s.st_mode) and s.st_nlink==1),"directory or regular singly-linked file")
    return s
# Win32 handle identities are deliberately not mixed with Python path stat.
# Windows CPython has distinct path/fd timestamp implementations (gh-157671).
# Keep an actual no-write/no-delete file handle, independently reopen the
# canonical path with the same API, and compare native full records.
class NativeFiles:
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
        self.close=self.k.CloseHandle;self.close.argtypes=[w.HANDLE];self.close.restype=w.BOOL
    def open(self,p,directory):
        # Parent directory handles allow ordinary read/write data operations,
        # but not deleting/renaming directory itself. File handles read-share
        # only: existing writers or delete access make this open fail closed.
        access=0x80 if directory else 0x80000000
        share=3 if directory else 1
        flags=0x00200000|(0x02000000 if directory else 0x80)
        h=self.create(str(p),access,share,None,3,flags,None)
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
        need(0<n<len(buf) and buf.value.startswith("\\\\?\\") and re.fullmatch(r"[A-Za-z]:\\.*",buf.value[4:]) is not None,"native canonical local DOS path")
        return buf.value[4:]
    def chunk(self,h,n):
        b=ctypes.create_string_buffer(n);count=self.w.DWORD()
        need(self.read(h,b,n,ctypes.byref(count),None) and count.value<=n,"native file read")
        return b.raw[:count.value]
    def release(self,h):need(self.close(h),"close native held file")
def native_validate(api,h,p,directory):
    r=api.record(h)
    need(type(r) is dict and bool(r.get("directory"))==directory and ((int(r["attributes"])&0x10)!=0)==directory and not r["attributes"]&0x400,"native path type")
    need(r["volume"]>0 and re.fullmatch("[a-f0-9]{32}",r["fileId"]) is not None and int(r["fileId"],16)!=0,"native volume/file ID")
    need(api.path(h).casefold()==str(p).casefold(),"native canonical path identity")
    if not directory:need(r["links"]==1 and 0<=r["size"]<=MAX_EXPANDED,"native regular singly-linked file")
    return r
def native_key(row):return (row["volume"],row["fileId"])
@contextlib.contextmanager
def native_hold(p,api=None):
    entry=checked_entry(p);need(stat.S_ISREG(entry.st_mode) and entry.st_nlink==1,"regular singly-linked acquisition file")
    api=api or NativeFiles()
    parents=[];h=None
    try:
        for parent in reversed(p.parents):
            dh=api.open(parent,True)
            try:row=native_validate(api,dh,parent,True)
            except Exception:api.release(dh);raise
            parents.append((parent,dh,row))
        h=api.open(p,False);initial=native_validate(api,h,p,False)
        def check():
            for parent,dh,row in parents:
                need(native_key(native_validate(api,dh,parent,True))==native_key(row),"native ancestor changed")
            need(native_validate(api,h,p,False)==initial,"held native metadata changed")
            probe=api.open(p,False)
            try:need(native_validate(api,probe,p,False)==initial,"reopened native path differs")
            finally:api.release(probe)
        check()
        yield api,h,initial,check
        check()
    finally:
        if h is not None:api.release(h)
        for _,dh,_ in reversed(parents):api.release(dh)
def read_scope_file(p,windows):
 if windows:
  with native_hold(p) as (api,h,row,check):
   need(0<row["size"]<=MAX_EXPANDED,"native scope file size")
   data=bytearray()
   for b in iter(lambda:api.chunk(h,65536),b""):
    data.extend(b);need(len(data)<=row["size"],"native scope file read overflow")
   need(len(data)==row["size"],"native scope file read length");check()
   return bytes(data)
 # Preserve exact Linux source check; never mix Python path/fd metadata on Windows.
 fd=os.open(p,os.O_RDONLY|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_BINARY",0)|getattr(os,"O_NOINHERIT",0))
 try:
  a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=1024*1024)
  with os.fdopen(fd,"rb",closefd=False) as f:actual=f.read(1024*1024+1)
  meta=lambda s:(s.st_ino,s.st_dev,s.st_size,s.st_nlink,s.st_ctime_ns,s.st_mtime_ns)
  need(meta(a)==meta(os.fstat(fd))==meta(p.lstat()) and len(actual)==a.st_size)
  return actual
 finally:os.close(fd)
def verify_delta(paths):
 changed=(set(PINS)-set(RETAINED))|{SELF}
 need(set(RETAINED)<=set(PINS) and len(paths)==len(changed) and set(paths)==changed)

def verify_env(env,event):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_NAME")==BRANCH and env.get("GITHUB_REF_TYPE")=="branch" and env.get("GITHUB_RUN_ATTEMPT")=="1")
 need(env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env["GITHUB_SHA"]==env.get("GITHUB_WORKFLOW_SHA") and re.fullmatch("[1-9][0-9]*",env.get("GITHUB_RUN_ID","")))
 need(event.get("ref") in (REF,BRANCH) and event.get("repository",{}).get("id")==1460836179 and event["repository"].get("full_name")==REPO and event["repository"].get("owner",{}).get("id")==1191872 and event.get("inputs")=={"profile":"daily"})
 need(env.get("RUNNER_ARCH")=="X64" and (env.get("GITHUB_JOB"),env.get("RUNNER_OS")) in (("scope","Linux"),("acquire","Windows")))
def verify(root,env):
 verify_env(env,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
 git="git.exe" if env["RUNNER_OS"]=="Windows" else "/usr/bin/git"
 def raw(*cmd):return subprocess.check_output([git,"-C",str(root),*cmd],timeout=30)
 def g(*cmd):return raw(*cmd).decode().strip()
 head=g("rev-parse","HEAD");tree=g("rev-parse","HEAD^{tree}")
 need(head==env["GITHUB_SHA"] and g("show","-s","--format=%P",head)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and not g("status","--porcelain","--untracked-files=all"))
 paths=g("diff","--no-renames","--name-only",BASE,head).splitlines();verify_delta(paths);g("diff","--check",BASE,head)
 for name,blob in RETAINED.items():
  expected="100644 blob "+blob+"\t"+name
  need(g("ls-tree",BASE,"--",name)==expected and g("ls-tree",head,"--",name)==expected,"retained exact reviewed source blob")
 for name in (set(PINS)|{SELF}):
  p=root/name
  need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)())
  for part in (p,*[x for x in p.parents if x==root or root in x.parents]):
   st=part.lstat();need(not part.is_symlink() and not getattr(part,"is_junction",lambda:False)() and not getattr(st,"st_file_attributes",0)&0x400)
  actual=read_scope_file(p,env["RUNNER_OS"]=="Windows")
  b=raw("show",head+":"+name)
  need(actual==b or env.get("RUNNER_OS")=="Windows" and b"\r" not in b and actual==b.replace(b"\n",b"\r\n"))
  need(g("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(b)).encode()+bytes([0])+b).hexdigest()+"\t"+name)
  if name==WORKFLOW:
   pattern=rb"(?m)^# normalized-scope-sha256: ([a-f0-9]{64})$"
   matches=re.findall(pattern,b);need(len(matches)==1)
   self_bytes=raw("show",head+":"+SELF);need(matches[0].decode()==hashlib.sha256(self_bytes).hexdigest())
   normalized=re.sub(pattern,b"# normalized-scope-sha256: "+b"0"*64,b)
   need(hashlib.sha256(normalized).hexdigest()==PINS[name])
  elif name!=SELF:need(hashlib.sha256(b).hexdigest()==PINS[name])
 need(g("rev-parse",head+":src")==g("rev-parse",BASE+":src") and g("rev-parse",head+":src-tauri")==g("rev-parse",BASE+":src-tauri"))
 return {"sourceSha":head,"sourceTree":tree,"parent":BASE,"parentTree":TREE,"fixedWebView2AcquisitionOnly":True,"appLaunched":False,"productBuild":False,"sharedRuntimeModified":False,"baselineAdmission":False,"appBuild":False,"packageUse":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
