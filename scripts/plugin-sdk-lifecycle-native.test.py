import copy,importlib.util,json,pathlib,subprocess,unittest,hashlib,tempfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/("plugin-sdk-lifecycle-native-"+name+".py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
gate=load("scope");runner=load("run")
p=json.loads((ROOT/gate.PLAN).read_text())
class Test(unittest.TestCase):
    def test_roster_exact(self):
        get=lambda path:subprocess.check_output(["git","show",p["productParent"]+":"+path],cwd=ROOT)
        self.assertEqual(gate.rosters(p,get),{"linux":41,"windows":36,"macos-intel":38})
        q=copy.deepcopy(p);q["rosters"]["linux"].pop()
        with self.assertRaises(ValueError):gate.rosters(q,get)
        for platform,names in p["rosters"].items():
            self.assertEqual(runner.select(p,names+["unrelated::test"],platform),names)
            with self.assertRaises(ValueError):runner.select(p,names[:-1],platform)
            with self.assertRaises(ValueError):runner.select(p,names+[next(iter(p["prefixFiles"]))+"unexpected"],platform)
    def test_result_exact(self):
        names=p["rosters"]["windows"]
        t="\n".join("test "+x+" ... ok" for x in names)+"\ntest result: ok. 36 passed; 0 failed; 0 ignored; 0 measured; 5000 filtered out"
        self.assertEqual(runner.parse_results(t,names)["passed"],36)
        for bad in (t.replace(" ... ok"," ... ignored",1),t.replace("36 passed","35 passed"),t.replace(names[0],names[1],1),t.replace("test result: ok","test result: FAILED")):
            with self.assertRaises(ValueError):runner.parse_results(bad,names)
    def test_windows_sidecar(self):
        self.assertEqual(hashlib.sha256(runner.SXS_MANIFEST).hexdigest(),runner.SXS_SHA)
        self.assertEqual(runner.windows_exit(0xc0000139)["category"],"STATUS_ENTRYPOINT_NOT_FOUND")
        with tempfile.TemporaryDirectory() as d:
            exe=pathlib.Path(d).resolve()/"fixture.exe";exe.write_bytes(b"not executed")
            manifest=runner.exact_manifest(exe);self.assertEqual(manifest.read_bytes(),runner.SXS_MANIFEST)
            with self.assertRaises(FileExistsError):runner.exact_manifest(exe)
    def test_prior_negative(self):
        for row in p["priorProofs"]:
            with self.assertRaises(ValueError):gate.verify_prior_raw(b"wrong",row)
    def test_scope_controls(self):
        own=hashlib.sha256((ROOT/gate.SELF).read_bytes()).hexdigest().encode()
        for path,digest in gate.PINS.items():
            data=(ROOT/path).read_bytes()
            if path==gate.WORKFLOW:
                self.assertEqual(data.count(own+b"  "+gate.SELF.encode()),2)
                data=data.replace(own+b"  "+gate.SELF.encode(),b"__SCOPE_SHA__  "+gate.SELF.encode())
            self.assertEqual(hashlib.sha256(data).hexdigest(),digest)
if __name__=="__main__":unittest.main()
