import copy,hashlib,importlib.util,json,pathlib,unittest
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-pr382-exact-retention.py")
spec=importlib.util.spec_from_file_location("retention",p)
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)

def fixture():
    a={path:("100644",oid) for path,oid in c.PROTECTED.items()}
    a.update({path:("100644",oid) for path,oid in c.BUILD_CALLERS.items()})
    a[c.WORKFLOW]=("100644",c.OLD_WORKFLOW)
    for path,(before,after,_,_) in c.SOURCE_DELTA.items():
        if before:a[path]=("100644",before)
    a.update({f"synthetic/{i:05}":("100644","a"*40) for i in range(4283-len(a))})
    b=dict(a)
    for path,(_,after,_,_) in c.SOURCE_DELTA.items():b[path]=("100644",after)
    sourceTree=c.tree_oid(b)
    b[c.WORKFLOW]=("100644","b"*40)
    for path in (c.SCRIPT,c.TEST,c.PINS):b[path]=("100644","c"*40)
    return a,b,sourceTree

class Tests(unittest.TestCase):
    def test_exact_scope_only(self):
        old,new,source=fixture()
        with patch.object(c,"FINAL_SOURCE_TREE",source):
            self.assertEqual(c.exact_delta(old,new,new),c.DIRECT)
            for change in ("newExtra","mode","unexpectedBlob","embeddedCargo","syntheticMismatch","rootWorkspace"):
                a,b,d=copy.deepcopy((old,new,new))
                if change=="newExtra":b["unreviewed"] = ("100644","d"*40);d=dict(b)
                elif change=="mode":b[c.OPS]=("100755",b[c.OPS][1]);d=dict(b)
                elif change=="unexpectedBlob":b[c.OPS]=("100644","d"*40);d=dict(b)
                elif change=="embeddedCargo":
                    p="src-tauri/Cargo.lock";a[p]=b[p]=d[p]=("100644","d"*40)
                elif change=="syntheticMismatch":d["unreviewed"] = ("100644","d"*40)
                else:a["Cargo.toml"]=b["Cargo.toml"]=d["Cargo.toml"]=("100644","d"*40)
                with self.subTest(change=change),self.assertRaises(ValueError):c.exact_delta(a,b,d)
            with patch.object(c,"REVIEWED",False),self.assertRaises(ValueError):c.exact_delta(old,new,new)
        with self.assertRaises(ValueError):c.exact_delta(old,new,new)
    def test_prefix(self):
        c.ops_test_only(b"prod"+c.MARK+b"old}",b"prod"+c.MARK+b"new}")
        with self.assertRaises(ValueError):c.ops_test_only(b"prod"+c.MARK+b"old}",b"evil"+c.MARK+b"new}")
        with self.assertRaises(ValueError):c.ops_test_only(b"prod"+c.MARK+b"old}",b"prod"+c.MARK+b"new"+c.MARK+b"}")
    def test_exact_git_tree(self):
        a="a"*40;raw=b"100644 file\0"+bytes.fromhex(a)
        self.assertEqual(c.tree_oid({"file":("100644",a)}),hashlib.sha1(b"tree "+str(len(raw)).encode()+b"\0"+raw).hexdigest())
    def test_current_production_embedded_inputs_protected(self):
        self.assertEqual(c.PROTECTED["src-tauri/Cargo.toml"],"23ea0743b3ec9b6f7758e14d66e0b2b3fc07646e")
        self.assertEqual(c.PROTECTED["src-tauri/Cargo.lock"],"430fdd83159ea46a392586d8dc3e7900ea2e3b9e")
        self.assertTrue({"src-tauri/Cargo.toml","src-tauri/Cargo.lock"}.issubset(c.INSTRUMENTED_PATHS))
        self.assertFalse(c.PROTECTED.keys() & c.SOURCE_DELTA.keys())
        self.assertTrue(c.FINAL_QUALIFIER_RECEIPT["freshOrdinaryRustRequired"])
        self.assertFalse(c.FINAL_QUALIFIER_RECEIPT["windows2022Environment"]["actualProductRustLauncher"])
        self.assertEqual(len(c.SLOTS),6)
    def test_workflow_digest(self):
        raw=b"before"+b"a"*64+b"after"
        self.assertEqual(c.normalized_workflow(raw,b"a"*64),c.digest(b"before__PR382_GUARD_SHA__after"))
        with self.assertRaises(ValueError):c.normalized_workflow(raw+raw,b"a"*64)
    def test_exact_artifact_roster(self):
        pins=json.loads(pathlib.Path(__file__).with_name("e2e-pr382-exact-retention-pins.json").read_bytes())
        w={"id":c.RUN,"repository_id":c.REPO_ID,"head_repository_id":c.REPO_ID,"head_sha":c.PRIOR_HEAD,"head_branch":c.BRANCH}
        a=[{"id":x["id"],"name":x["name"],"size_in_bytes":x["size"],"digest":x["digest"],"expires_at":x["expiry"],"expired":False,"workflow_run":dict(w)} for x in pins["artifactMetadata"]]
        c.verify_artifact_roster(a,pins)
        for name in ("expired","digest","head","count"):
            b=copy.deepcopy(a)
            if name=="expired":b[0]["expired"]=True
            elif name=="digest":b[0]["digest"]="sha256:"+"f"*64
            elif name=="head":b[0]["workflow_run"]["head_sha"]="f"*40
            else:b.pop()
            with self.subTest(name=name),self.assertRaises(ValueError):c.verify_artifact_roster(b,pins)
    def test_exact_intermediate_receipt_nested_old_attribution(self):
        pins=json.loads(pathlib.Path(__file__).with_name("e2e-pr382-exact-retention-pins.json").read_bytes())
        r=pins["intermediate"]["receipt"]["expected"]
        self.assertEqual(c.verify_intermediate_receipt(r,pins),r["slots"])
        self.assertEqual(r["scope"]["priorHead"],c.PRIOR_HEAD)
        self.assertEqual(r["scope"]["head"],c.CURRENT_HEAD)
        self.assertEqual(len(c.CURRENT_DIRECT),7)
        for name in ("wrongPrior","wrongCurrent","freshNative","fakeHistory","wrongCount","wrongC","wrongSourceTree"):
            x=copy.deepcopy(r)
            if name=="wrongPrior":x["scope"]["priorHead"]=c.CURRENT_HEAD
            elif name=="wrongCurrent":x["scope"]["head"]=c.PRIOR_HEAD
            elif name=="freshNative":x["retainedSlotsFreshNativeLaunch"]=True
            elif name=="fakeHistory":x["historicalAdmission"]=True
            elif name=="wrongCount":x["slots"]["native-linux"]["checks"]=20
            elif name=="wrongC":x["freshContractRequired"]=False
            else:x["scope"]["sourceTree"]=c.PRIOR_TREE
            with self.subTest(name=name),self.assertRaises(ValueError):c.verify_intermediate_receipt(x,pins)
    def test_intermediate_non_success_refuses_before_raw_fetch(self):
        pins=json.loads(pathlib.Path(__file__).with_name("e2e-pr382-exact-retention-pins.json").read_bytes())
        import types
        run={"id":c.CURRENT_RUN,"run_attempt":1,"head_sha":c.CURRENT_HEAD,"head_branch":c.BRANCH,
             "event":"pull_request","path":c.WORKFLOW,"status":"completed","conclusion":"failure",
             "repository":{"id":c.REPO_ID},"head_repository":{"id":c.REPO_ID}}
        def get(path):
            self.assertEqual(path,f"actions/runs/{c.CURRENT_RUN}")
            return json.dumps(run).encode()
        def not_called(*_args):self.fail("no logs, artifacts or jobs after bad intermediate run")
        with self.assertRaises(ValueError):
            c.verify_intermediate(pins,types.SimpleNamespace(listed=not_called),None,None,get,not_called)
if __name__=="__main__":unittest.main()
