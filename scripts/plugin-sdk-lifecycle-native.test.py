import copy,importlib.util,json,pathlib,subprocess,unittest,hashlib,tempfile,io,zipfile,sys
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
    def test_portable_digest_guard(self):
        code="import hashlib,pathlib,sys; expected,path=sys.argv[1].split(chr(32)*2,1); sys.exit(0 if hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()==expected else 1)"
        actual=hashlib.sha256((ROOT/gate.SELF).read_bytes()).hexdigest()
        for digest,status in ((actual,0),("0"*64,1)):
            r=subprocess.run([sys.executable,"-c",code,digest+"  "+str(ROOT/gate.SELF)],check=False)
            self.assertEqual(r.returncode,status)
        workflow=(ROOT/gate.WORKFLOW).read_text()
        self.assertEqual(workflow.count(code),2);self.assertNotIn("sha256sum",workflow)
        self.assertIn("platform: macos-intel",workflow);self.assertNotIn("platform: linux",workflow);self.assertNotIn("platform: windows",workflow)
    def test_exact_original_mac_precompile_only(self):
        q=copy.deepcopy(p);old=q["priorMacPrecompileFailure"];run=old["run"];source=old["source"];name="plugin-sdk-lifecycle-scope-"+str(run)+"-attempt-1"
        zbuf=io.BytesIO()
        d={"sourceSha":source,"sourceTree":old["tree"],"productParent":q["productParent"],"productTree":q["productTree"],"affectedCounts":{"linux":41,"windows":36,"macos-intel":38}}
        d.update({k:False for k in ("fullSourceGate","applicationPackage","workerLaunch","providerLaunch","productionAuthority")})
        with zipfile.ZipFile(zbuf,"w") as z:z.writestr("plugin-sdk-lifecycle-scope.json",json.dumps(d))
        raw=zbuf.getvalue();old["scopeSize"]=len(raw);old["scopeSha256"]=hashlib.sha256(raw).hexdigest()
        art={"id":old["scopeArtifact"],"name":name,"size_in_bytes":len(raw),"digest":"sha256:"+old["scopeSha256"],"expired":False,"workflow_run":{"id":run,"head_sha":source}}
        runpath="actions/runs/"+str(run);jobpath="actions/jobs/"+str(old["job"]);apath="actions/artifacts/"+str(old["scopeArtifact"])
        docs={runpath:{"id":run,"head_sha":source,"head_branch":old["branch"],"repository":{"id":1460836179},"head_repository":{"id":1460836179},"event":"workflow_dispatch","path":gate.WORKFLOW,"run_attempt":1,"status":"in_progress"},
              "git/commits/"+source:{"sha":source,"tree":{"sha":old["tree"]},"parents":[{"sha":q["productParent"]}]},
              jobpath:{"id":old["job"],"run_id":run,"head_sha":source,"name":"NON-ADMISSION SDK lifecycle native (macos-intel)","status":"completed","conclusion":"failure","steps":[{"number":n,"name":name,"conclusion":conclusion,"status":"completed"} for n,name,conclusion in old["steps"]]},
              "actions/jobs/"+str(old["scopeJob"]):{"id":old["scopeJob"],"run_id":run,"head_sha":source,"name":"scope","status":"completed","conclusion":"success"},
              apath:art,runpath+"/artifacts?per_page=100":{"total_count":1,"artifacts":[art]}}
        def reader(path):return raw if path==apath+"/zip" else json.dumps(docs[path]).encode()
        self.assertFalse(gate.verify_mac_precompile_failure(q,reader)["macCompile"])
        docs[jobpath]["steps"][6]["conclusion"]="success"
        with self.assertRaises(ValueError):gate.verify_mac_precompile_failure(q,reader)
        docs[jobpath]["steps"][6]["conclusion"]="skipped"
        docs[runpath+"/artifacts?per_page=100"]={"total_count":2,"artifacts":[art,{"id":9,"name":"plugin-sdk-lifecycle-native-macos-intel-"+str(run)+"-attempt-1"}]}
        with self.assertRaises(ValueError):gate.verify_mac_precompile_failure(q,reader)
    def test_scope_controls(self):
        own=hashlib.sha256((ROOT/gate.SELF).read_bytes()).hexdigest().encode()
        for path,digest in gate.PINS.items():
            data=(ROOT/path).read_bytes()
            if path==gate.WORKFLOW:
                self.assertEqual(data.count(own+b"  "+gate.SELF.encode()),2)
                data=data.replace(own+b"  "+gate.SELF.encode(),b"__SCOPE_SHA__  "+gate.SELF.encode())
            self.assertEqual(hashlib.sha256(data).hexdigest(),digest)
if __name__=="__main__":unittest.main()
