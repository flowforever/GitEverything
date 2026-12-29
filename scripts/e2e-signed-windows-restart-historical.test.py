"""Windows signed historical exact-only proof, with failed Mac sibling explicitly retained."""
import copy,importlib.util,json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("win_restart",ROOT/"scripts/e2e-signed-windows-restart-historical.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def jobs():
    scope="Exact reviewed source and Windows and Mac actual core restart non-build scope"
    native="Actual released Windows native shell ingress and restart on exact installed app"
    sibling="Actual released Mac native shell ingress and restart on exact copied signed bundle"
    def row(id,name,names,conclusion="success"):
        return {"id":id,"name":name,"run_id":m.RUN,"run_attempt":1,"head_sha":m.HEAD,"status":"completed","conclusion":conclusion,"started_at":"2026-12-28T23:49:00Z","completed_at":"2026-12-28T23:51:00Z","steps":[{"name":n,"status":"completed","conclusion":conclusion} for n in names]}
    return [row(m.GATE,"NON-ADMISSION exact signed Windows and Mac actual core restart scope",(scope,"Local offline receipt validation only")),row(m.JOB,"NON-ADMISSION released package (windows / core-open-restart)",(scope,"Authenticate exact prior producer ZIP and current released signatures",native,"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9")),row(162124478496,"NON-ADMISSION released package (macos / core-open-restart)",(sibling,),"failure")]
class Tests(unittest.TestCase):
    def test_exact_sanitized_manifest(self):
        p=json.loads((ROOT/m.FILE).read_bytes());e=p["eligible"][0]
        self.assertEqual(p["policy"],m.POLICY);self.assertFalse(p["caseAdmitted"]);self.assertTrue(p["functionalCoverageSeparate"])
        self.assertEqual(p["workflowOutcome"],"failure");self.assertEqual(p["scopeJob"],m.GATE);self.assertEqual(p["failedSiblingJob"],162124478496)
        self.assertEqual((p["artifact"]["id"],p["artifact"]["sha256"],p["producer"]["sha256"]),(m.ART,m.DIGEST,m.P_DIGEST))
        self.assertEqual(e["criteria"],["real-user-entry-exact-checkout","restart-restores-exact-checkout-no-duplicate-instance"]);self.assertEqual(e["platform"],"windows");self.assertFalse(e["automaticTabRestoreClaim"])
        self.assertTrue(all(e[x] for x in ("actualSignatureReplay","nativeShellIngressAndPersistedGrid","sameLifecycleDuplicateRetired","normalBothExits")))
    def test_only_exact_failed_sibling(self):
        run={"status":"completed","conclusion":"failure"};m.verify_jobs(run,jobs())
        for mutate in (lambda a:a[0].update(conclusion="failure"),lambda a:a[1].update(conclusion="failure"),lambda a:a[2].update(conclusion="success"),lambda a:a[2].update(id=4),lambda a:a[2]["steps"].append({"conclusion":"failure","name":"unrelated"}),lambda a:a.append(copy.deepcopy(a[0])),lambda a:a[1].update(head_sha="0"*40)):
            a=copy.deepcopy(jobs());mutate(a)
            with self.assertRaises(ValueError):m.verify_jobs(run,a)
        with self.assertRaises(ValueError):m.verify_jobs({"status":"completed","conclusion":"success"},jobs())
    def test_identity_before_archive_open(self):
        with self.assertRaises(ValueError):m.h.open_zip(b"bad",m.SIZE,m.DIGEST)
        with self.assertRaises(ValueError):m.h.open_zip(b"bad",m.P_SIZE,m.P_DIGEST)
if __name__=="__main__":unittest.main()
