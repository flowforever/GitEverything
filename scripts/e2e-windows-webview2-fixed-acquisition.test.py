import email.message,importlib.util,io,os,pathlib,struct,tempfile,types,unittest
from unittest.mock import patch,Mock
P=pathlib.Path
spec=importlib.util.spec_from_file_location("acquire",P(__file__).with_name("e2e-windows-webview2-fixed-acquisition.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def cab(names,attrs=0x20,flags=0,folder=0):
    rows=b"";off=44
    for i,n in enumerate(names):
        rows+=struct.pack("<IIHHHH",10,i*10,folder,0,0,attrs)+n+b"\0"
    start=off+len(rows);length=start+64
    return struct.pack("<4sIIIIIBBHHHHH",b"MSCF",0,length,0,off,0,3,1,1,len(names),flags,0,0)+struct.pack("<IHH",start,1,1)+rows+b"\0"*64
base=[b"msedgewebview2.exe",b"msedge.dll",b"icudtl.dat",b"locales\\en-US.pak"]
class Tests(unittest.TestCase):
 def test_exact_acquisition_scope(self):
    e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Windows","RUNNER_ARCH":"X64","GITHUB_RUN_ATTEMPT":"1","GITHUB_REPOSITORY":m.REPOSITORY,"GITHUB_REPOSITORY_ID":str(m.REPOSITORY_ID),"GITHUB_REPOSITORY_OWNER_ID":str(m.OWNER_ID),"GITHUB_REF":m.REF,"GITHUB_REF_TYPE":"branch","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_JOB":"acquire","GITHUB_WORKFLOW_REF":m.REPOSITORY+"/"+m.WORKFLOW+"@"+m.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"123"}
    event={"ref":m.REF.removeprefix("refs/heads/"),"inputs":{"profile":"daily"},"repository":{"id":m.REPOSITORY_ID,"full_name":m.REPOSITORY,"owner":{"id":m.OWNER_ID}}}
    m.verify_scope(e,event)
    m.verify_scope(e,{**event,"ref":m.REF})
    for k in e:
      with self.subTest(k=k),self.assertRaises(ValueError):m.verify_scope({**e,k:"wrong"},event)
    for k,v in (("ref","master"),("inputs",{"profile":"weekly"}),("inputs",{"profile":"daily","extra":"yes"}),("repository",{**event["repository"],"owner":{"id":1}}),("repository",{**event["repository"],"id":1})):
      with self.subTest(event=k,value=v),self.assertRaises(ValueError):m.verify_scope(e,{**event,k:v})
 def test_exact_flat_or_versioned_roster(self):
    for prefix in (b"",m.PREFIX.encode()+b"\\"):
        raw=cab([prefix+n for n in base]);rows,root=m.cab_roster(io.BytesIO(raw),len(raw))
        self.assertEqual(len(rows),4);self.assertEqual(root,prefix.decode().rstrip("\\"))
 def test_path_aliases_and_cab_unsafe_attributes(self):
    bad=[b"../evil",b"..\\evil",b"/evil",b"C:\\evil",b"file:stream",b"file.",b"file ",b"CON.txt",b"CON .txt",b"COM1.txt",b"COM1  .txt",b" PRN.txt",b"foo\\ bar",b"foo \\bar",b"foo\\\\bar",b"x\x00y",b"\\?\\a",b"\xffabc",b"LocalES\\EN-us.pak",b"locales",b"x\\."]
    for n in bad:
      raw=cab(base+[n])
      with self.subTest(n=n),self.assertRaises((ValueError,UnicodeDecodeError)):m.cab_roster(io.BytesIO(raw),len(raw))
    for kw in ({"attrs":0x40},{"flags":1},{"folder":0xffff}):
      raw=cab(base,**kw)
      with self.assertRaises(ValueError):m.cab_roster(io.BytesIO(raw),len(raw))
 def test_exact_signed_root_and_timestamp_required(self):
    native={"nativeWinVerifyTrust":True,"wholeChainRevocation":True,"excludeTrustAnchorRevocation":True,"cacheOnly":False,"singleEmbeddedSignature":True}
    def c(n,t):return {"simpleName":n,"subject":"CN="+n+", O=Microsoft Corporation, C=US","thumbprint":t,"sha256":"a"*64}
    row={"status":"Valid","signatureType":"Authenticode","signer":[c("Microsoft Corporation","A"*40),c("Microsoft Root",next(iter(m.CODE_ROOTS)))],"timestamp":[c("Microsoft Time-Stamp Service","B"*40),c("Microsoft Timestamp Root",next(iter(m.TIME_ROOTS)))]}
    self.assertTrue(m.validate_signature(native,row)["trustedTimestamp"])
    for key,val in (("wholeChainRevocation",False),("cacheOnly",True),("nativeWinVerifyTrust",False),("singleEmbeddedSignature",False)):
      with self.assertRaises(ValueError):m.validate_signature({**native,key:val},row)
    for k,v in (("status","UnknownError"),("signatureType","Catalog"),("timestamp",[])):
      with self.assertRaises(ValueError):m.validate_signature(native,{**row,k:v})
    for sig in ([c("Unrelated","A"*40),row["signer"][-1]],[row["signer"][0],c("Microsoft Fake Root","C"*40)]):
      with self.assertRaises(ValueError):m.validate_signature(native,{**row,"signer":sig})
 def test_download_only_exact_url_length_and_identity(self):
    data=cab(base)
    class Response(io.BytesIO):
      def __init__(self,url,status,body,length):
        super().__init__(body);self.status=status;self.url=url;self.headers=email.message.Message();self.headers["Content-Length"]=str(length)
      def geturl(self):return self.url
    class Opener:
      def __init__(self,response):self.response=response
      def open(self,request,timeout):
        self.request=request;return self.response
    class Sink:
      def open(self,mode):
        assert mode=="xb"
        out=io.BytesIO()
        def fsync():pass
        out.fileno=lambda:83
        return out
    for url,status,body,length,ok in ((m.URL,200,data,len(data),True),(m.URL+"?x",200,data,len(data),False),(m.URL,302,data,len(data),False),(m.URL,200,data,len(data)+1,False),(m.URL,200,data,len(data)-1,False)):
      o=Opener(Response(url,status,body,length))
      with patch.object(m.os,"fsync"),patch.dict(m.os.environ,{"SSL_CERT_FILE":"","SSL_CERT_DIR":"","SSLKEYLOGFILE":""}):
        if ok:
          r=m.download(Sink(),o);self.assertEqual(r["sha256"],m.sha(data));self.assertIsNone(r["publishedSha256"])
        else:
          with self.assertRaises(ValueError):m.download(Sink(),o)
      self.assertEqual(o.request.full_url,m.URL);self.assertNotIn("Authorization",dict(o.request.header_items()))
 def test_cab_bounds_and_missing_runtime_fail(self):
    for raw in (cab(base[:-2]),cab(base)[:40],cab(base+[b"msedgewebview2.exe"]),cab(base+[b"other\\msedgewebview2.exe"])):
      with self.assertRaises(ValueError):m.cab_roster(io.BytesIO(raw),len(raw))
 def test_local_path_rejects_before_lookup_and_ancestor_order(self):
    for value in (r"\\server\share\a",r"\\?\C:\a",r"\\.\C:\a",r"C:relative",r"C:\a:stream",r"C:\a\..\b",r"C:\ a",r"C:\a."):
      p=Mock();p.__str__=Mock(return_value=value)
      with patch.object(m,"fixed_local_volume") as volume,patch.object(m,"no_reparse") as lookup,self.assertRaises(ValueError):
        m.pathcheck(p)
      volume.assert_not_called();lookup.assert_not_called();p.resolve.assert_not_called()
    p=Mock();p.__str__=Mock(return_value=r"C:\a\b");p.parents=["a","root"]
    calls=[]
    def check(q):
      calls.append(q)
      if q=="a":raise ValueError("ancestor reparse")
      return types.SimpleNamespace(st_mode=0o040755)
    with patch.object(m,"fixed_local_volume") as volume,patch.object(m,"no_reparse",side_effect=check),self.assertRaises(ValueError):
      m.pathcheck(p)
    volume.assert_called_once_with("C:\\");self.assertEqual(calls,["root","a"]);p.resolve.assert_not_called()
    with patch.object(m,"fixed_local_volume",side_effect=ValueError("remote drive")),patch.object(m,"no_reparse") as lookup,self.assertRaises(ValueError):
      m.pathcheck(p)
    lookup.assert_not_called();p.resolve.assert_not_called()
 def test_extracted_entry_checks_before_stream(self):
    root=P("/virtual/expanded");f=root/"msedgewebview2.exe";d=root/"locales";roster={"msedgewebview2.exe":10}
    tree=[(str(root),[],[f.name])]
    for target,mode,links in ((root,0o120777,1),(f,0o120777,1),(f,0o100644,2),(f,0o040755,1),(d,0o120777,1)):
      seen=[]
      def check(p):
        if p==target:return types.SimpleNamespace(st_mode=mode,st_nlink=links)
        return types.SimpleNamespace(st_mode=0o040755 if p!=f else 0o100644,st_nlink=1)
      rows=[(str(root),[d.name],[])] if target==d else tree
      with self.subTest(target=target,mode=mode,links=links),patch.object(m,"pathcheck"),patch.object(m,"no_reparse",side_effect=check),patch.object(m.os,"walk",return_value=rows),patch.object(m,"hash_file") as read,self.assertRaises(ValueError):
        m.verify_expansion(root,roster,seen.append)
      self.assertNotIn(target,seen);read.assert_not_called()
 def test_expansion_roster_no_extra_case_or_stream(self):
    root=P("/virtual/expanded");roster={"msedgewebview2.exe":10,"locales/en-US.pak":5};tree=[(str(root),["locales"],["msedgewebview2.exe"]),(str(root/"locales"),[],["en-US.pak"])]
    def pretend(p):return types.SimpleNamespace(st_mode=0o100644 if p.name in ("msedgewebview2.exe","en-US.pak") else 0o040755,st_nlink=1)
    def hashed(p):return {"size":roster[p.relative_to(root).as_posix()],"sha256":"a"*64}
    with patch.object(m.os,"walk",return_value=tree),patch.object(m,"pathcheck"),patch.object(m,"no_reparse",side_effect=pretend),patch.object(m,"hash_file",side_effect=hashed),patch.object(P,"rglob",return_value=[root/"locales"]),patch.object(P,"is_dir",return_value=True):
      self.assertEqual(set(m.verify_expansion(root,roster,lambda p:None)),set(roster))
      with self.assertRaises(ValueError):m.verify_expansion(root,roster,lambda p:m.need(False,"named ADS"))
      with patch.object(m.os,"walk",return_value=[(str(root),[],["foreign.exe"])]),self.assertRaises(ValueError):m.verify_expansion(root,roster,lambda p:None)
 def test_native_handle_identity_and_read_contract(self):
    p=pathlib.PureWindowsPath(r"D:\private\fixture.bin");data=b"exact native fixture"
    class Backend:
      def __init__(self,mode="ok"):
        self.mode=mode;self.held={};self.next=0;self.file_opens=0;self.reads=0
      def open(self,path,directory):
        self.next+=1;self.file_opens+=not directory;self.held[self.next]=(path,directory,self.file_opens);return self.next
      def record(self,h):
        path,dir_,generation=self.held[h]
        row={"volume":123,"fileId":m.sha(str(path).encode())[:32],"creation":1,"lastWrite":2,"change":3,"attributes":16 if dir_ else 128,"size":0 if dir_ else len(data),"allocation":4096,"links":1,"directory":dir_}
        if not dir_:
          if self.mode=="different-id" and generation>1:row["fileId"]="f"*32
          if self.mode=="different-volume" and generation>1:row["volume"]=456
          if self.mode=="different-change" and generation>1:row["change"]=4
          if self.mode=="changed-after-read" and self.reads:row["lastWrite"]=5
          if self.mode=="reparse":row["attributes"]|=0x400
          if self.mode=="linked":row["links"]=2
          if self.mode=="wrong-type":row["directory"]=True
        return row
      def path(self,h):
        path,directory,_=self.held[h]
        return str(path)+(".different" if not directory and self.mode=="wrong-path" else "")
      def chunk(self,h,n):
        self.reads+=1
        if self.reads>1:return b""
        return data[:-1] if self.mode=="short-read" else data
      def release(self,h):del self.held[h]
    for mode in ("ok","different-id","different-volume","different-change","changed-after-read","reparse","linked","wrong-type","wrong-path","short-read"):
      backend=Backend(mode)
      with self.subTest(mode=mode),patch.object(m,"checked_entry",return_value=types.SimpleNamespace(st_mode=0o100644,st_nlink=1)),patch.object(m,"NativeFiles",return_value=backend):
        if mode=="ok":self.assertEqual(m.hash_file(p),{"size":len(data),"sha256":m.sha(data)})
        else:
          with self.assertRaises(ValueError):m.hash_file(p)
        self.assertEqual(backend.held,{})
 @unittest.skipUnless(os.name=="nt","actual Windows native-held-file preflight only")
 def test_actual_native_held_file_before_network(self):
    root=P(os.environ["RUNNER_TEMP"]);m.pathcheck(root)
    with tempfile.TemporaryDirectory(prefix="ge-fixed-native-preflight-",dir=root) as td:
      p=P(td)/"identity.bin";q=P(td)/"renamed.bin";data=b"GitEverything fixed runtime native custody preflight"
      p.write_bytes(data)
      with m.native_hold(p) as (_api,_h,first,check):
        self.assertEqual(m.hash_file(p),{"size":len(data),"sha256":m.sha(data)})
        # These own tiny-file attempts must fail before a single byte is altered.
        with self.assertRaises(OSError):
          with p.open("r+b"):pass
        with self.assertRaises(OSError):p.rename(q)
        self.assertTrue(p.is_file());self.assertFalse(q.exists());check()
      p.rename(q)
      with m.native_hold(q) as (_api,_h,second,check):
        self.assertEqual(m.native_key(first),m.native_key(second))
        self.assertEqual(m.hash_file(q),{"size":len(data),"sha256":m.sha(data)});check()
      self.assertFalse(p.exists())
if __name__=="__main__":unittest.main()
