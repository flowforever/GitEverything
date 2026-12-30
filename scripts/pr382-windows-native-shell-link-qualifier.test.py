import hashlib,importlib.util,io,json,pathlib,unittest
from unittest.mock import Mock,patch
p=pathlib.Path(__file__).with_name("pr382-windows-native-shell-link-qualifier.py")
spec=importlib.util.spec_from_file_location("qualifier",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
P=pathlib.Path
class Tests(unittest.TestCase):
    def setUp(self):
        self.target=P("probe/cargo-target");self.crate=P("crate")
        self.expected=self.target/"x86_64-pc-windows-msvc/debug/ge-shell-link-fixture-qualifier.exe"
        self.row={"reason":"compiler-artifact","target":{"name":"ge-shell-link-fixture-qualifier","kind":["bin"],"src_path":str(self.crate/"src/main.rs")},"executable":str(self.expected),"filenames":[str(self.expected)]}
    def wire(self,*rows):return b"\n".join(json.dumps(x).encode() for x in rows)
    def test_exact_cargo_artifact(self):
        self.assertEqual(m.cargo_executable(self.wire({"reason":"compiler-artifact","executable":None},self.row,{"reason":"build-finished","success":True}),self.target,self.crate),self.expected)
    def test_reject_roster_or_path(self):
        cases=[self.wire(),self.wire(self.row,self.row),self.wire(dict(self.row,executable="other.exe")),self.wire(dict(self.row,filenames=[])),self.wire(dict(self.row,target=dict(self.row["target"],kind=["lib"]))),b"not-json"]
        for case in cases:
            with self.subTest(case=case):
                with self.assertRaises(ValueError):m.cargo_executable(case,self.target,self.crate)
    def test_native_identity_exact(self):
        path=self.expected;api=Mock();api.path.return_value=str(path)
        good={"directory":False,"attributes":0x20,"volume":1,"fileId":"1"*32,"links":2,"size":3}
        api.record.return_value=good
        self.assertEqual(m.native_identity(api,99,path,(1,2)),good)
        for delta in ({"directory":True},{"links":3},{"volume":0},{"fileId":"0"*32},{"size":0},{"attributes":0x400},{"attributes":0x10}):
            with self.subTest(delta=delta):
                api.record.return_value=good|delta
                with self.assertRaises(ValueError):m.native_identity(api,99,path,(1,2))
        api.record.return_value=good;api.path.return_value="other"
        with self.assertRaisesRegex(ValueError,"native canonical path identity"):m.native_identity(api,99,path,(1,2))
    def test_stage_copy_and_native_mismatch(self):
        data=b"native-bytes";digest=hashlib.sha256(data).hexdigest()
        src=self.expected;probe=P("probe");stage=probe/"launch";dst=stage/"fixture.exe"
        sibling=src.parent/"deps/ge_shell_link_fixture_qualifier-0123456789abcdef.exe"
        for links,wrong in ((1,None),(2,None),(2,"foreign-sibling"),(2,"peer-bytes"),(1,"wrong-copy"),(1,"named-drift")):
            with self.subTest(links=links,wrong=wrong):
                loader=Mock();loader.checked_path.side_effect=lambda path,*args,**kwargs:path
                record={};source={"directory":False,"attributes":0x20,"volume":1,"fileId":"1"*32,"links":links,"size":len(data),"change":7}
                actual={src:(source,data),sibling:(source|({"fileId":"3"*32} if wrong=="foreign-sibling" else {}),b"z"*len(data) if wrong=="peer-bytes" else data)}
                opened=[];positions={}
                class Api:
                    def open(self,path):
                        h=len(opened);opened.append(path);positions[h]=0;return h
                    def record(self,h):
                        path=opened[h]
                        if wrong=="named-drift" and path==src and h!=0:return actual[path][0]|{"fileId":"4"*32}
                        return actual[path][0].copy()
                    def path(self,h):return str(opened[h])
                    def rewind(self,h):positions[h]=0
                    def chunk(self,h,n):
                        b=actual[opened[h]][1][positions[h]:positions[h]+n];positions[h]+=len(b);return b
                    def release(self,h):pass
                    def link_names(self,path):return ["first","peer"]
                class Output(io.BytesIO):
                    def __exit__(self,*a):
                        b=self.getvalue();actual[dst]=(source|{"links":1,"fileId":"2"*32},b if wrong!="wrong-copy" else b"z"*len(b))
                        return super().__exit__(*a)
                def fopen(path,mode):
                    if path==dst and mode=="xb":return Output()
                    raise AssertionError("unexpected Python file open")
                with patch.object(P,"open",autospec=True,side_effect=fopen),patch.object(P,"mkdir"),patch.object(P,"iterdir",autospec=True,side_effect=lambda path:iter([dst])),patch.object(m,"attributed_hardlink_names",return_value=sibling):
                    if wrong:
                        reason={"foreign-sibling":"unattributed Cargo hardlink","peer-bytes":"Cargo hardlink peer bytes differ","wrong-copy":"private staged image differs","named-drift":"generated fixture path changed"}[wrong]
                        with self.assertRaisesRegex(ValueError,reason):m.stage_generated(loader,src,self.target,probe,record,Api())
                        loader.pe_header_imports.assert_not_called()
                    else:
                        self.assertEqual(m.stage_generated(loader,src,self.target,probe,record,Api()),(dst,digest,actual[dst][0]))
                        self.assertIs(record["stagedSingleLink"],True)
                        loader.pe_header_imports.assert_called_once_with(dst)
    def test_unattributed_hardlink_denied_before_copy(self):
        src=self.expected;row={"directory":False,"attributes":0x20,"volume":1,"fileId":"1"*32,"links":2,"size":12}
        loader=Mock();loader.checked_path.side_effect=lambda path,*args,**kwargs:path
        api=Mock();api.open.return_value=19;api.record.return_value=row;api.path.return_value=str(src)
        api.link_names.return_value=["foreign"]
        with patch.object(m,"attributed_hardlink_names",side_effect=ValueError("unattributed Cargo hardlink")),patch.object(P,"mkdir") as mkdir:
            with self.assertRaisesRegex(ValueError,"unattributed Cargo hardlink"):m.stage_generated(loader,src,self.target,P("probe"),{},api)
            mkdir.assert_not_called()
    def test_native_only_environment_no_powershell(self):
        loader=Mock();root=P("root");ws=P("workspace");system=P("System32");git=P("Git/git.exe");tools={"rustc":"fixed-rustc","rustcSha":"digest","programFiles":"program-files","programFilesX86":"program-files-x86"}
        import os
        loader.child_env.return_value={"PATH":os.pathsep.join([str(system),str(git.parent)]),"HOME":"private"}
        loader.check_fixture_tool.return_value=P("fixed-rustc")
        result=m.private_native_env(loader,root,ws,system,git,tools)
        self.assertEqual(result["RUSTC"],str(P("fixed-rustc")));self.assertEqual(result["HOME"],"private")
        self.assertEqual(result["PATH"],os.pathsep.join([str(system),str(git.parent)]))
        loader.check_fixture_tool.assert_called_once_with(tools,"rustc")
        self.assertEqual(loader.child_env.call_args.kwargs,{"probe_only":True})
        loader.child_env.return_value={"PATH":"unexpected"}
        with self.assertRaisesRegex(ValueError,"unexpected native qualifier PATH"):m.private_native_env(loader,root,ws,system,git,tools)
    def test_actual_volume_relative_hardlink_roster(self):
        W=pathlib.PureWindowsPath
        root=W(r"D:\private\cargo-target")
        src=root/"x86_64-pc-windows-msvc/debug/ge-shell-link-fixture-qualifier.exe"
        peer=root/"different-private-cargo-output/exact-cargo-alias.exe"
        names=[str(src)[2:],str(peer)[2:]]
        self.assertEqual(m.attributed_hardlink_names(src,root,names),peer)
        for bad in ([names[0],names[0]],names+["extra"],[names[0],r"\outside\deps\ge_shell_link_fixture_qualifier-0123456789abcdef.exe"],[names[0],r"\private\cargo-target\..\else\deps\ge_shell_link_fixture_qualifier-0123456789abcdef.exe"],[names[0],r"\private\cargo-target\deps\unsafe alias.exe"],[names[0],r"\\other\share\file"]):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):m.attributed_hardlink_names(src,root,bad)
if __name__=="__main__":unittest.main()
