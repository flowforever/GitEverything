"""Acquisition-only exact Microsoft Fixed Version CAB. No runtime/App launch or installation."""
import contextlib, ctypes, datetime, hashlib, json, os, pathlib, re, shutil, ssl, stat, struct, subprocess, tempfile, time, urllib.request, uuid
P=pathlib.Path
VERSION="159.0.4402.78"
ARCH="x64"
NAME=f"Microsoft.WebView2.FixedVersionRuntime.{VERSION}.{ARCH}.cab"
PREFIX=NAME[:-4]
URL="https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/bedba21e-005c-4139-81c2-3d01146d4940/"+NAME
CATALOG="https://developer.microsoft.com/microsoft-edge/api/webview2"
MAX_CAB=600*1024**2
MAX_EXPANDED=2*1024**3
MAX_FILES=20000
MAX_FILE=512*1024**2
CODE_ROOTS={"3B1EFD3A66EA28B16697394703A72CA340A05BD5","8F43288AD272F3103B6FB1428485EA3014C0BCFE","06F1AA330B927B753A40E68CDF22E34BCBEF3352"}
TIME_ROOTS={"0119E81BE9A14CD8E22F40AC118C687ECBA3F4D8","31F9FC8BA3805986B721EA7295C65B3A44534274","F40042E2E5F7E8EF8189FED15519AECE42C3BFA2","8F43288AD272F3103B6FB1428485EA3014C0BCFE"}
def need(ok,why):
    if not ok:raise ValueError("fixed WebView2 acquisition refused: "+why)
def sha(b):return hashlib.sha256(b).hexdigest()
def canonical_json(value):return (json.dumps(value,sort_keys=True,indent=2,ensure_ascii=True)+"\n").encode("ascii")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None
def download(cab,opener=None):
    # No ambient proxy, cookies, auth, CDN fallback or redirect; use system TLS trust.
    need(not any(os.environ.get(k) for k in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE")),"ambient TLS trust override")
    opener=opener or urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect(),urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    request=urllib.request.Request(URL,headers={"User-Agent":"GitEverything-immutable-WebView2-acquisition","Accept-Encoding":"identity"},method="GET")
    deadline=time.monotonic()+360;h=hashlib.sha256();total=0
    with opener.open(request,timeout=45) as r:
        need(r.status==200 and r.geturl()==URL,"exact approved TLS URL and status")
        need(r.headers.get("Content-Encoding","identity").lower()=="identity","unexpected transport encoding")
        lengths=r.headers.get_all("Content-Length") or []
        need(len(lengths)==1 and re.fullmatch("[1-9][0-9]*",lengths[0]) is not None,"missing/ambiguous length")
        size=int(lengths[0]);need(36<=size<=MAX_CAB,"CAB length bound")
        with cab.open("xb") as out:
            while True:
                need(time.monotonic()<deadline,"bounded download time")
                b=r.read(1024*1024)
                if not b:break
                total+=len(b);need(total<=size,"extra transport bytes");h.update(b);out.write(b)
            out.flush();os.fsync(out.fileno())
    need(total==size,"incomplete CAB transport")
    return {"url":URL,"catalog":CATALOG,"size":total,"sha256":h.hexdigest(),"publishedSha256":None,"acquiredSha256IsCustodyNotPublisherChecksum":True}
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
def hash_file(p):
    with native_hold(p) as (api,h,row,check):
        digest=hashlib.sha256();total=0
        for b in iter(lambda:api.chunk(h,1024*1024),b""):
            total+=len(b);need(total<=row["size"],"native held read overflow");digest.update(b)
        need(total==row["size"],"native held read length");check()
        return {"size":total,"sha256":digest.hexdigest()}
def safe_member(raw):
    need(type(raw) is bytes and len(raw)<=1024,"member name length")
    name=raw.decode("ascii","strict").replace("\\","/")
    parts=name.split("/")
    need(1<=len(parts)<=24,"bounded path depth")
    for part in parts:
        need(1<=len(part)<=180 and re.fullmatch(r"[A-Za-z0-9_. ()+,@-]+",part) is not None and part==part.strip(" ") and not part.endswith(".") and part not in (".",".."),"unsafe member path")
        need(not re.fullmatch(r"(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]|CLOCK\$)",part.split(".")[0].rstrip(" "),re.I),"reserved device path")
    return "/".join(parts)
def cab_roster(f,actual_size):
    """Parse bounded MS-CAB CFHEADER/CFFOLDER/CFFILE roster before expand."""
    need(36<=actual_size<=MAX_CAB,"CAB size")
    head=f.read(36);need(len(head)==36,"CAB header")
    magic,res1,cb,res2,off,res3,minor,major,nfolder,nfile,flags,setid,idx=struct.unpack("<4sIIIIIBBHHHHH",head)
    need(magic==b"MSCF" and (res1,res2,res3)==(0,0,0) and (major,minor)==(1,3) and 36<=cb<=actual_size and 36<=off<cb,"CAB header structure")
    need(0<nfolder<=4096 and 0<nfile<=MAX_FILES and flags in (0,4) and idx==0,"single non-spanned CAB")
    folder_extra=0
    if flags&4:
        x=f.read(4);need(len(x)==4,"CAB reserve header")
        reserve,folder_extra,data_extra=struct.unpack("<HBB",x)
        need(reserve<=65535 and f.tell()+reserve<=off,"CAB reserve bounds");f.seek(reserve,1)
    data_starts=[]
    for _ in range(nfolder):
        h=f.read(8);need(len(h)==8,"CAB folder")
        start,nblocks,compression=struct.unpack("<IHH",h)
        need(off<=start<cb and nblocks>0 and compression&0xf in (0,1,2,3),"CAB folder bounds")
        data_starts.append(start);f.seek(folder_extra,1)
    need(f.tell()<=off and len(set(data_starts))==len(data_starts),"CAB table bounds")
    f.seek(off);rows={};seen=set();total=0;intervals={}
    for _ in range(nfile):
        h=f.read(16);need(len(h)==16 and f.tell()<=min(data_starts),"CAB file header")
        size,start,folder,date,clock,attrs=struct.unpack("<IIHHHH",h)
        need(folder<nfolder and size<=MAX_FILE and start+size<=MAX_EXPANDED and attrs&~0xA7==0,"CAB file entry bounds/attributes")
        n=bytearray()
        while True:
            need(len(n)<=1024 and f.tell()<min(data_starts),"bounded CAB filename")
            b=f.read(1);need(b,"missing CAB filename terminator")
            if b==b"\0":break
            n.extend(b)
        path=safe_member(bytes(n));key=path.casefold()
        need(key not in seen,"duplicate/case alias CAB path")
        seen.add(key);total+=size;need(total<=MAX_EXPANDED,"expanded byte bound")
        rows[path]=size
        if size:intervals.setdefault(folder,[]).append((start,start+size))
    need(f.tell()==min(data_starts),"unexpected bytes between file table and data")
    for spans in intervals.values():
        spans.sort();need(all(b[0]>=a[1] for a,b in zip(spans,spans[1:])),"overlapping CAB member streams")
    for key in seen:
        pieces=key.split("/")
        need(not any("/".join(pieces[:i]) in seen for i in range(1,len(pieces))),"file/directory alias")
    # Microsoft's documented versioned directory may be the CAB root, or
    # the CAB may be flat relative to a private extraction root. Never mix.
    exe=[p for p in rows if p.casefold().endswith("msedgewebview2.exe") and p.split("/")[-1].casefold()=="msedgewebview2.exe"]
    need(len(exe)==1,"exact runtime executable")
    base=exe[0].rsplit("/",1)[0] if "/" in exe[0] else ""
    need(base in ("",PREFIX) and (not base or all(p.startswith(base+"/") for p in rows)),"exact versioned runtime root")
    rel=lambda n:base+"/"+n if base else n
    need(all(n in rows and rows[n]>0 for n in (rel("msedgewebview2.exe"),rel("msedge.dll"),rel("icudtl.dat"))),"missing runtime core members")
    return rows,base
def no_streams(p):
    """Reject alternate named streams on Windows. No Win32 API on local RAM tests."""
    entry=checked_entry(p)
    from ctypes import wintypes as w
    class Stream(ctypes.Structure):
        _fields_=[("size",ctypes.c_longlong),("name",w.WCHAR*296)]
    k=ctypes.WinDLL(r"C:\Windows\System32\kernel32.dll",use_last_error=True)
    first=k.FindFirstStreamW;first.argtypes=[w.LPCWSTR,ctypes.c_int,ctypes.POINTER(Stream),w.DWORD];first.restype=w.HANDLE
    nxt=k.FindNextStreamW;nxt.argtypes=[w.HANDLE,ctypes.POINTER(Stream)];nxt.restype=w.BOOL
    close=k.FindClose;close.argtypes=[w.HANDLE];close.restype=w.BOOL
    s=Stream();h=first(str(p),0,ctypes.byref(s),0)
    if h in (None,ctypes.c_void_p(-1).value) and stat.S_ISDIR(entry.st_mode) and ctypes.get_last_error()==38:return
    need(h not in (None,ctypes.c_void_p(-1).value),"cannot enumerate stream")
    try:
        need(s.name=="::$DATA","named alternate stream")
        need(not nxt(h,ctypes.byref(s)) and ctypes.get_last_error()==38,"extra stream or enumeration failure")
    finally:need(close(h),"close stream enumeration")
def verify_wintrust(cab):
    """Native embedded Authenticode policy, online full non-root chain revocation."""
    from ctypes import wintypes as w
    class GUID(ctypes.Structure):
        _fields_=[("data",ctypes.c_ubyte*16)]
    class File(ctypes.Structure):
        _fields_=[("cbStruct",w.DWORD),("pcwszFilePath",w.LPCWSTR),("hFile",w.HANDLE),("pgKnownSubject",ctypes.c_void_p)]
    class Sig(ctypes.Structure):
        _fields_=[("cbStruct",w.DWORD),("dwIndex",w.DWORD),("dwFlags",w.DWORD),("cSecondarySigs",w.DWORD),("dwVerifiedSigIndex",w.DWORD),("pCryptoPolicy",ctypes.c_void_p)]
    class Trust(ctypes.Structure):
        _fields_=[("cbStruct",w.DWORD),("pPolicyCallbackData",ctypes.c_void_p),("pSIPClientData",ctypes.c_void_p),("dwUIChoice",w.DWORD),("fdwRevocationChecks",w.DWORD),("dwUnionChoice",w.DWORD),("pFile",ctypes.POINTER(File)),("dwStateAction",w.DWORD),("hWVTStateData",w.HANDLE),("pwszURLReference",w.LPCWSTR),("dwProvFlags",w.DWORD),("dwUIContext",w.DWORD),("pSignatureSettings",ctypes.POINTER(Sig))]
    win=ctypes.WinDLL(r"C:\Windows\System32\wintrust.dll",use_last_error=True).WinVerifyTrust;win.argtypes=[w.HWND,ctypes.POINTER(GUID),ctypes.POINTER(Trust)];win.restype=w.LONG
    action=GUID((ctypes.c_ubyte*16).from_buffer_copy(uuid.UUID("00AAC56B-CD44-11d0-8CC2-00C04FC295EE").bytes_le))
    f=File(ctypes.sizeof(File),str(cab),None,None)
    settings=Sig(ctypes.sizeof(Sig),0,2|1,0,0,None) # WSS_GET_SECONDARY_SIG_COUNT | WSS_VERIFY_SPECIFIC
    # WTD_UI_NONE, WTD_REVOKE_WHOLECHAIN, WTD_CHOICE_FILE, WTD_STATEACTION_VERIFY,
    # WTD_REVOCATION_CHECK_CHAIN_EXCLUDE_ROOT | WTD_DISABLE_MD2_MD4.
    data=Trust(ctypes.sizeof(Trust),None,None,2,1,1,ctypes.pointer(f),1,None,None,0x80|0x2000|0x4000,0,ctypes.pointer(settings))
    status=win(ctypes.c_void_p(-1),ctypes.byref(action),ctypes.byref(data))
    try:
        need(status==0,"WinVerifyTrust embedded signature/revocation")
        need(settings.cSecondarySigs==0 and settings.dwVerifiedSigIndex==0,"unexpected multiple or wrong signature")
    finally:
        data.dwStateAction=2
        need(win(ctypes.c_void_p(-1),ctypes.byref(action),ctypes.byref(data))==0,"WinVerifyTrust state close")
    return {"nativeWinVerifyTrust":True,"wholeChainRevocation":True,"excludeTrustAnchorRevocation":True,"cacheOnly":False,"singleEmbeddedSignature":True}
SIGNATURE_PS=r'''
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$p=$env:GE_FIXED_CAB_VERIFY_PATH
if (!$p) { throw 'missing exact signed CAB' }
$s=Get-AuthenticodeSignature -LiteralPath $p
if ($s.Status -ne [System.Management.Automation.SignatureStatus]::Valid -or [string]$s.SignatureType -ne 'Authenticode' -or !$s.SignerCertificate -or !$s.TimeStamperCertificate) { throw 'embedded valid timestamped Authenticode required' }
function Get-Chain($cert,[string]$purpose) {
 $chain=New-Object System.Security.Cryptography.X509Certificates.X509Chain
 try {
  $chain.ChainPolicy.RevocationMode=[System.Security.Cryptography.X509Certificates.X509RevocationMode]::Online
  $chain.ChainPolicy.RevocationFlag=[System.Security.Cryptography.X509Certificates.X509RevocationFlag]::ExcludeRoot
  $chain.ChainPolicy.VerificationFlags=[System.Security.Cryptography.X509Certificates.X509VerificationFlags]::NoFlag
  $chain.ChainPolicy.UrlRetrievalTimeout=[TimeSpan]::FromSeconds(30)
  [void]$chain.ChainPolicy.ApplicationPolicy.Add(([System.Security.Cryptography.Oid]::new($purpose)))
  if (!$chain.Build($cert) -or @($chain.ChainStatus).Count -ne 0 -or $chain.ChainElements.Count -lt 2) { throw 'trusted online chain unavailable' }
  $rows=@()
  foreach($element in $chain.ChainElements){
   if(@($element.ChainElementStatus).Count -ne 0){throw 'chain element status'}
   $c=$element.Certificate
   $alg=[System.Security.Cryptography.SHA256]::Create()
   try {$digest=[BitConverter]::ToString($alg.ComputeHash($c.RawData)).Replace('-','').ToLowerInvariant()}finally{$alg.Dispose()}
   $rows+=@{subject=$c.Subject;simpleName=$c.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false);thumbprint=$c.Thumbprint;sha256=$digest}
  }
  return $rows
 } finally {$chain.Reset()}
}
$out=@{signatureType=[string]$s.SignatureType;status=[string]$s.Status;signer=@(Get-Chain $s.SignerCertificate '1.3.6.1.5.5.7.3.3');timestamp=@(Get-Chain $s.TimeStamperCertificate '1.3.6.1.5.5.7.3.8')}
$out|ConvertTo-Json -Depth 8 -Compress
'''
def validate_signature(native,row):
    need(native=={"nativeWinVerifyTrust":True,"wholeChainRevocation":True,"excludeTrustAnchorRevocation":True,"cacheOnly":False,"singleEmbeddedSignature":True},"native Authenticode receipt")
    need(row.get("status")=="Valid" and row.get("signatureType")=="Authenticode","embedded Authenticode status")
    for k,roots in (("signer",CODE_ROOTS),("timestamp",TIME_ROOTS)):
        chain=row.get(k);need(type(chain) is list and 2<=len(chain)<=8,"trusted certificate chain")
        for c in chain:
            need(set(c)=={"subject","simpleName","thumbprint","sha256"} and re.fullmatch("[A-F0-9]{40}",c["thumbprint"]) is not None and re.fullmatch("[a-f0-9]{64}",c["sha256"]) is not None and bool(c["subject"]) and bool(c["simpleName"]),"certificate identity")
        need(chain[-1]["thumbprint"] in roots and len({c["thumbprint"] for c in chain})==len(chain),"Microsoft documented root or chain identity")
    leaf=row["signer"][0];need(leaf["simpleName"]=="Microsoft Corporation" and re.search(r"(?:^|,\s*)O=Microsoft Corporation(?:,|$)",leaf["subject"]) is not None,"exact Microsoft publisher")
    return {**native,"signedByMicrosoft":True,"trustedTimestamp":True,"onlineSignerAndTimestampChain":True,"certificateRootPolicy":"Microsoft corporate PKI documented roots","chains":row}
def system_env(system,temp,key,value):
    return {"SystemRoot":str(system.parent),"WINDIR":str(system.parent),"SystemDrive":system.drive,"PATH":str(system),"TEMP":str(temp),"TMP":str(temp),key:str(value)}
def signature(cab,system):
    initial=hash_file(cab)
    native=verify_wintrust(cab)
    ps=system/"WindowsPowerShell"/"v1.0"/"powershell.exe";pathcheck(ps)
    env=system_env(system,cab.parent,"GE_FIXED_CAB_VERIFY_PATH",cab)
    result=subprocess.run([str(ps),"-NoLogo","-NoProfile","-NonInteractive","-Command",SIGNATURE_PS],env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180,check=False)
    need(result.returncode==0 and not result.stderr and 0<len(result.stdout)<=65536,"actual Authenticode chain query")
    proof=validate_signature(native,json.loads(result.stdout.decode("utf-8-sig")))
    need(hash_file(cab)==initial,"CAB changed during trust qualification")
    return proof
def verify_expansion(root,roster,stream_check=no_streams):
    result={};actual_dirs=set();need(stat.S_ISDIR(checked_entry(root).st_mode),"non-directory root");stream_check(root)
    for base,dirs,files in os.walk(root,topdown=True,followlinks=False):
        base=P(base);pathcheck(base)
        for n in dirs:
            d=base/n;need(stat.S_ISDIR(checked_entry(d).st_mode),"non-directory");stream_check(d)
            rel=d.relative_to(root).as_posix();need(rel not in actual_dirs,"duplicate directory");actual_dirs.add(rel)
        for n in files:
            p=base/n;rel=p.relative_to(root).as_posix()
            need(rel in roster and rel not in result,"unexpected extracted member")
            need(stat.S_ISREG(checked_entry(p).st_mode),"non-regular extracted member");stream_check(p);row=hash_file(p);need(row["size"]==roster[rel],"extracted member size differs")
            result[rel]=row
    expected_dirs={"/".join(p.split("/")[:i]) for p in roster for i in range(1,len(p.split("/")))}
    need(set(result)==set(roster) and actual_dirs==expected_dirs,"extracted roster differs")
    return dict(sorted(result.items()))
def pe_version(exe,system):
    # FileVersion resource is read without loading or executing the image.
    with exe.open("rb") as f:
        h=f.read(64);need(len(h)==64 and h[:2]==b"MZ","runtime PE header")
        off=struct.unpack_from("<I",h,60)[0];need(64<=off<=1024**2,"PE offset");f.seek(off)
        h=f.read(26);need(len(h)==26 and h[:4]==b"PE\0\0" and struct.unpack_from("<H",h,4)[0]==0x8664 and struct.unpack_from("<H",h,24)[0]==0x20b,"runtime x64 PE")
    ps=system/"WindowsPowerShell"/"v1.0"/"powershell.exe";pathcheck(ps)
    env=system_env(system,exe.parent,"GE_FIXED_CAB_RUNTIME_PATH",exe)
    cmd="$ErrorActionPreference='Stop';$v=[Diagnostics.FileVersionInfo]::GetVersionInfo($env:GE_FIXED_CAB_RUNTIME_PATH);[string]::Join('.',@($v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart,$v.FilePrivatePart))"
    r=subprocess.run([str(ps),"-NoLogo","-NoProfile","-NonInteractive","-Command",cmd],env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30,check=False)
    need(r.returncode==0 and not r.stderr and r.stdout.decode("ascii").strip()==VERSION,"exact PE version")
REPOSITORY="flowforever/GitEverything"
REPOSITORY_ID=1460836179
OWNER_ID=1191872
REF="refs/heads/test/e2e-windows-webview2-fixed-runtime-acquisition"
WORKFLOW=".github/workflows/e2e-regression.yml"
def verify_scope(e,event):
    expected={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Windows","RUNNER_ARCH":"X64","GITHUB_RUN_ATTEMPT":"1","GITHUB_REPOSITORY":REPOSITORY,"GITHUB_REPOSITORY_ID":str(REPOSITORY_ID),"GITHUB_REPOSITORY_OWNER_ID":str(OWNER_ID),"GITHUB_REF":REF,"GITHUB_REF_TYPE":"branch","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_JOB":"acquire","GITHUB_WORKFLOW_REF":REPOSITORY+"/"+WORKFLOW+"@"+REF}
    need(all(e.get(k)==v for k,v in expected.items()),"exact hosted Windows acquisition scope")
    need(re.fullmatch("[a-f0-9]{40}",e.get("GITHUB_SHA","")) and e.get("GITHUB_WORKFLOW_SHA")==e["GITHUB_SHA"] and re.fullmatch("[1-9][0-9]*",e.get("GITHUB_RUN_ID","")),"exact hosted source/run")
    need(type(event) is dict and event.get("ref") in (REF,REF.removeprefix("refs/heads/")) and event.get("inputs")=={"profile":"daily"},"exact daily workflow dispatch")
    repo=event.get("repository",{});need(type(repo) is dict and repo.get("id")==REPOSITORY_ID and repo.get("full_name")==REPOSITORY and type(repo.get("owner")) is dict and repo["owner"].get("id")==OWNER_ID,"exact dispatch repository and owner")
def acquire():
    e=os.environ;need(os.name=="nt","exact hosted Windows acquisition OS")
    verify_scope(e,json.loads(P(e["GITHUB_EVENT_PATH"]).read_bytes()))
    temp=P(e["RUNNER_TEMP"]);pathcheck(temp)
    out=temp/"ge-webview2-fixed-acquisition";need(not out.exists() and not out.is_symlink(),"fresh fixed upload root")
    # Raw download, expanded tree and prepublication seal are never children
    # of the workflow's fixed upload root. A failed run uploads diagnostics only.
    scratch=P(tempfile.mkdtemp(prefix="ge-webview2-extract-",dir=temp));pathcheck(scratch)
    expanded=scratch/"expanded";expanded.mkdir(exist_ok=False);pathcheck(expanded)
    seal=P(tempfile.mkdtemp(prefix="ge-webview2-seal-",dir=temp));pathcheck(seal)
    cab=scratch/NAME;system=P(r"C:\Windows\System32");need(P(e["SystemRoot"])==system.parent,"exact Windows system root");pathcheck(system)
    stage="download";published=False
    try:
        acquired=download(cab);cab_pin={"size":acquired["size"],"sha256":acquired["sha256"]}
        with native_hold(cab) as (_api,_h,cab_native,cab_check):
            need(hash_file(cab)==cab_pin,"transport custody")
            stage="authenticode";no_streams(cab);trust=signature(cab,system)
            stage="cab-roster"
            with cab.open("rb") as f:roster,base=cab_roster(f,acquired["size"])
            need(hash_file(cab)==cab_pin,"CAB changed before expand")
            stage="safe-extraction";expand=system/"expand.exe";pathcheck(expand)
            r=subprocess.run([str(expand),str(cab),"-F:*",str(expanded)],cwd=scratch,env=system_env(system,scratch,"GE_FIXED_CAB_EXTRACT","1"),stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180,check=False)
            need(r.returncode==0 and len(r.stdout)+len(r.stderr)<=8*1024**2,"safe CAB extraction")
            manifest=verify_expansion(expanded,roster)
            stage="exact-runtime-metadata";exe=expanded/(base+"/msedgewebview2.exe" if base else "msedgewebview2.exe")
            pe_version(exe,system)
            need(verify_expansion(expanded,roster)==manifest,"expanded tree changed")
            need(hash_file(cab)==cab_pin,"CAB changed after expand")
            cab_check()
        stage="seal-cleanup";no_streams(cab)
        cab.rename(seal/NAME)
        with native_hold(seal/NAME) as (_api2,_h2,sealed_native,sealed_check):
            need(native_key(sealed_native)==native_key(cab_native) and hash_file(seal/NAME)==cab_pin,"sealed CAB native identity or bytes differ")
            sealed_check()
        shutil.rmtree(scratch);need(not scratch.exists(),"private expansion cleanup")
        receipt={"schemaVersion":1,"scope":"fixed-webview2-acquisition-only","sourceSha":e["GITHUB_SHA"],"runId":e["GITHUB_RUN_ID"],"attempt":1,"version":VERSION,"architecture":ARCH,"acquisition":acquired,"authenticode":trust,"nativeCabCustody":{"initialFileId":cab_native["fileId"],"initialVolume":cab_native["volume"],"sealedFileId":sealed_native["fileId"],"sealedVolume":sealed_native["volume"],"readShareOnly":True,"noDeleteShare":True,"heldDuringSignatureAndExpansion":True,"sameNativeIdentityAfterRename":True},"runtimeBase":base,"fileCount":len(manifest),"expandedBytes":sum(x["size"] for x in manifest.values()),"memberManifestSha256":sha(canonical_json(manifest)),"expansionRemoved":True,"runtimeQualified":False,"runtimeDeployed":False,"appLaunched":False,"appBuild":False,"installerExecuted":False,"systemRuntimeChanged":False,"baselineAdmission":False}
        with (seal/"members.json").open("xb") as f:f.write(canonical_json(manifest))
        with (seal/"receipt.json").open("xb") as f:f.write(canonical_json(receipt))
        for p in seal.iterdir():
            need(stat.S_ISREG(checked_entry(p).st_mode),"regular seal member");p.chmod(stat.S_IREAD);no_streams(p);hash_file(p)
        need({p.name for p in seal.iterdir()}=={NAME,"members.json","receipt.json"} and hash_file(seal/NAME)==cab_pin,"exact sealed artifact roster")
        # Same local volume atomic rename: only a fully verified seal becomes
        # visible to the fixed artifact uploader. No duplicate expanded payload.
        stage="publish-local-seal";need(not out.exists() and not out.is_symlink(),"upload root still absent")
        seal.rename(out);published=True
        print(json.dumps(receipt,sort_keys=True))
    except Exception:
        if not published and not out.exists() and not out.is_symlink():
            out.mkdir(exist_ok=False);pathcheck(out)
            failure={"schemaVersion":1,"scope":"fixed-webview2-acquisition-only","stage":stage,"sourceSha":e["GITHUB_SHA"],"runId":e["GITHUB_RUN_ID"],"attempt":1,"acquisitionQualified":False,"runtimeQualified":False,"runtimeDeployed":False,"appLaunched":False,"appBuild":False,"installerExecuted":False,"systemRuntimeChanged":False,"baselineAdmission":False}
            with (out/"failure.json").open("xb") as f:f.write(canonical_json(failure))
        # Leave uncertain isolated scratch to hosted disposal. No upload of
        # raw unverified CAB, expanded files, or diagnostics containing secrets.
        raise
if __name__=="__main__":acquire()
