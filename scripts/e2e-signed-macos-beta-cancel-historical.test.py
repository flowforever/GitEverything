"""Offline exact composite join tests (never use a package/process)."""
import copy,importlib.util,pathlib,unittest
from unittest.mock import patch
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
spec=importlib.util.spec_from_file_location("composite",HERE/"e2e-signed-macos-beta-cancel-historical.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class CompositeTests(unittest.TestCase):
    def test_exact_frozen_proof_join(self):
        p=m.proof(ROOT);sy,wt=p["eligible"]
        self.assertEqual(m.answer(sy["priorNativeActionSha256"],wt["priorAlphaNativeActionSha256"],wt["nativeReceiptSha256"],sy["nativeReceiptSha256"]),p)
        self.assertEqual(set(m.KEYS),{("core-worktree-repo","macos"),("core-git-local-sync","macos")})
        self.assertFalse(p["caseAdmitted"]);self.assertTrue(p["functionalCoverageSeparate"])
        self.assertEqual(p["signedCoreDenominator"],27)
        self.assertEqual({k:v["originalJobConclusion"] for k,v in p["artifacts"].items()},{"alpha":"failure","beta":"success","cancel":"success","fetch-pull":"failure","push":"failure"})
        self.assertFalse(sy["nativeFetchPullPushRepeated"]);self.assertFalse(wt["priorAlphaCreditRepeated"])
    def test_expected_rows_dont_cross_platform_and_scope(self):
        for case,platform in m.KEYS:
            r=m.expected(ROOT,case,platform)
            self.assertEqual((r["baselineSha"],r["baselineTree"]),(m.h.B,m.h.BT))
            self.assertEqual((r["testedSourceSha"],r["testedTree"]),(m.HEAD,m.TREE))
            self.assertEqual((r["runId"],r["runAttempt"],r["conclusion"],r["proofSha256"]),(m.RUN,1,"passed",m.PROOF_SHA))
        for case,platform in (("core-worktree-repo","linux"),("core-git-local-sync","windows"),("core-agent-session","macos")):
            with self.assertRaises(ValueError):m.expected(ROOT,case,platform)
    def test_exact_proof_hash_fails_closed(self):
        raw=(ROOT/m.FILE).read_bytes()
        for altered in (raw+b" ",raw.replace(b'"caseAdmitted": false',b'"caseAdmitted": true'),raw.replace(b'"originalJobConclusion": "failure"',b'"originalJobConclusion": "success"')):
            self.assertNotEqual(raw,altered)
            with patch.object(pathlib.Path,"read_bytes",return_value=altered),self.assertRaises(ValueError):m.proof(ROOT)
    def test_prior_failures_stay_failures(self):
        row=m.ROWS["alpha"];run,head,_,_,jid,name,outcome,step,*_=row
        j={"id":jid,"name":name,"head_sha":head,"run_id":run,"run_attempt":1,"status":"completed","conclusion":outcome,"started_at":"2026-12-29T00:00:01Z","completed_at":"2026-12-29T00:01:01Z","steps":[{"name":n,"status":"completed","conclusion":c} for n,c in (("Authenticate exact prior producer ZIP and current released signatures","success"),(step,outcome),("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success"))]}
        m.prior_native([j],row)
        for field,value in (("conclusion","success"),("run_attempt",2),("run_id",m.RUN),("head_sha",m.HEAD)):
            altered=copy.deepcopy(j);altered[field]=value
            with self.assertRaises(ValueError):m.prior_native([altered],row)
        for idx in range(3):
            altered=copy.deepcopy(j);altered["steps"].pop(idx)
            with self.assertRaises(ValueError):m.prior_native([altered],row)
        with self.assertRaises(ValueError):m.prior_native([j,j],row)
if __name__=="__main__":unittest.main()
