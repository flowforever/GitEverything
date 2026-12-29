import importlib.util
import pathlib
import unittest
import tempfile
import copy

spec=importlib.util.spec_from_file_location("audit",pathlib.Path(__file__).with_name("e2e-historical-renderer-remaining-audit.py"))
a=importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)

class RawAudit(unittest.TestCase):
    def test_json_duplicate_keys_and_nonfinite_rejected(self):
        for b in (b'{"x":1,"x":2}',b'{"x":NaN}'):
            with self.assertRaises(ValueError):
                a.parse(b)

    def test_marker_exact_log_and_missing_duplicate(self):
        marker={"id":"GE-AG-002","check":"x","variant":"synthetic"}
        result={"markers":[marker],"performanceMarkers":[],"markerCount":1,
                "complete":True,"exitCode":0,"reason":None,"signal":None,"expectedCount":1,
                "caseAdmitted":False,"cleanup":{"clean":True,"foreign":False,
                "ownedLeaderVerified":True,"finalLive":0,"finalZombies":0}}
        log=b'GE_RENDERER_CHECK {"id":"GE-AG-002","check":"x","variant":"synthetic"}\n'
        self.assertEqual(a.reconcile_marker_log(log,result),[marker])
        for changed in (b"",log+log,log.replace(b'"x"',b'"wrong"')):
            with self.assertRaises(ValueError):
                a.reconcile_marker_log(changed,result)
        for key,value in (("caseAdmitted",True),("exitCode",1),("expectedCount",2)):
            changed=copy.deepcopy(result)
            changed[key]=value
            with self.assertRaises(ValueError):
                a.reconcile_marker_log(log,changed)
        changed=copy.deepcopy(result)
        changed["cleanup"]["finalLive"]=1
        with self.assertRaises(ValueError):
            a.reconcile_marker_log(log,changed)

    def test_unknown_missing_artifacts_and_wrong_bytes(self):
        with self.assertRaises(ValueError):
            a.audit({})
        with tempfile.TemporaryDirectory() as root:
            p=pathlib.Path(root)/"wrong.zip"
            p.write_bytes(b"not the exact archive")
            with self.assertRaises(ValueError):
                a.verify(18112124087,p)

if __name__=="__main__":
    unittest.main()
