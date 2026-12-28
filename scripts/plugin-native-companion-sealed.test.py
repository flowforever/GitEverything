import importlib.util,json,os,pathlib,tempfile,unittest,zipfile
spec=importlib.util.spec_from_file_location("seal",pathlib.Path(__file__).with_name("plugin-native-companion-sealed.py"))
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
class Sealed(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name).resolve()
        self.built=self.root/"build";self.built.mkdir(mode=0o700)
        self.host=b"\x7fELFhost";self.peer=b"\x7fELFpeer"
        for n,v in ((s.HOST,self.host),(s.PEER,self.peer)):
            p=self.built/n;p.write_bytes(v);p.chmod(0o700)
        self.identity=s.stamp("a"*40,"b"*40,7,1)
        self.manifest=s.build_manifest(self.built,self.identity,s.sha(self.peer))
        self.raw=json.dumps(self.manifest).encode()
    def tearDown(self):self.temp.cleanup()
    def archive(self,rows=None):
        p=self.root/"a.zip"
        with zipfile.ZipFile(p,"w") as z:
            for n,v in (rows if rows is not None else [(s.HOST,self.host),(s.PEER,self.peer),(s.MANIFEST,self.raw)]):z.writestr(n,v)
        d=s.sha(p.read_bytes())
        meta={"id":13,"expired":False,"name":"plugin-native-companion-sealed-7-attempt-1","size_in_bytes":p.stat().st_size,"digest":"sha256:"+d,"workflow_run":{"id":7,"repository_id":1460836179,"head_repository_id":1460836179,"head_sha":"a"*40,"head_branch":"test/plugin-platform-v1.1-compile"}}
        return p,d,meta
    def read(self,p,d,m,raw=None):
        return s.read_archive(p,d,s.sha(self.raw if raw is None else raw),self.identity,m,13)
    def test_exact_sealed_archive_and_private_copies(self):
        p,d,m=self.archive();r,h,peer=self.read(p,d,m);self.assertEqual(r,self.manifest)
        out=self.root/"out";out.mkdir(mode=0o700);s.install(out,h,peer)
        self.assertEqual(s.private_file(out/s.HOST),self.host)
        self.assertEqual(s.private_file(out/s.PEER),self.peer)
        with self.assertRaises(ValueError):s.install(out,h,peer)
    def test_foreign_metadata_and_archive_digest_deny(self):
        p,d,m=self.archive()
        for k,v in (("id",14),("expired",True),("digest","sha256:"+"a"*64),("name","foreign"),("size_in_bytes",1)):
            with self.assertRaises(ValueError):self.read(p,d,{**m,k:v})
        with self.assertRaises(ValueError):self.read(p,"a"*64,m)
        for k,v in (("head_sha","c"*40),("id",8),("head_repository_id",12),("head_branch","master")):
            with self.assertRaises(ValueError):self.read(p,d,{**m,"workflow_run":{**m["workflow_run"],k:v}})
    def test_unexpected_and_mutated_members_deny(self):
        base=[(s.HOST,self.host),(s.PEER,self.peer),(s.MANIFEST,self.raw)]
        for rows in (base+[("../escape",b"x")],base[:-1],[(s.HOST,b"\x7fELFother"),*base[1:]],[(s.PEER,self.host),*base[1:]]):
            p,d,m=self.archive(rows)
            with self.assertRaises(ValueError):self.read(p,d,m)
    def test_forged_manifest_and_pin_deny(self):
        for k,v in (("productionAuthority",True),("nativeSourceTree","c"*40),("pinnedPeerSha256","a"*64),("privateCopies",False),("runAttempt",2)):
            raw=json.dumps({**self.manifest,k:v}).encode();p,d,m=self.archive([(s.HOST,self.host),(s.PEER,self.peer),(s.MANIFEST,raw)])
            with self.assertRaises(ValueError):self.read(p,d,m,raw)
        with self.assertRaises(ValueError):s.build_manifest(self.built,self.identity,"a"*64)
    def test_retained_peer_producer_and_exact_old_peer_cannot_be_substituted(self):
        identity=s.stamp("a"*40,"b"*40,7,1,True)
        self.assertEqual(identity["retainedPeerProducer"],s.ORIGINAL)
        self.assertEqual(identity["nativeSourceTree"],s.HOST_NATIVE_TREE)
        with self.assertRaises(ValueError):s.build_manifest(self.built,identity,s.sha(self.peer))
        raw=json.dumps({**self.manifest,**identity}).encode()
        p,d,m=self.archive([(s.HOST,self.host),(s.PEER,self.peer),(s.MANIFEST,raw)])
        with self.assertRaises(ValueError):s.read_archive(p,d,s.sha(raw),identity,m,13)
if __name__=="__main__":unittest.main()
