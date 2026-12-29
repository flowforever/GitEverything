"""Exact Windows admission candidate guard; actual raw replay is live audit."""
import copy,hashlib,importlib.util,json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/(name+".py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
m=load("e2e-signed-windows-index-historical")
a=load("e2e-historical-ledger-audit")
snapshot=load("e2e-signed-index-test-snapshot")
class Tests(unittest.TestCase):
    def test_exact_signed_only_manifest(self):
        p=a.signed_windows_proof(ROOT);self.assertFalse(p["caseAdmitted"])
        self.assertEqual(p["signedCoreDenominator"],27);self.assertEqual(p["eligible"][0]["criteria"],["stage-unstage-exact-index-working-bytes","commit-exact-parent-tree-message-clean-index"])
        self.assertEqual(p["artifact"],{"job":m.JOB,"id":m.ART,"size":m.SIZE,"sha256":m.DIGEST})
        self.assertEqual(p["producer"],{"run":m.s.RUN,"job":m.P_JOB,"id":m.P_ART,"size":m.P_SIZE,"sha256":m.P_DIGEST})
        self.assertEqual(hashlib.sha256((ROOT/m.FILE).read_bytes()).hexdigest(),a.SIGNED_WINDOWS_SHA)
    def test_unchanged_criteria_exact_mixed_and_reject_forged_record(self):
        d=json.loads(snapshot.prior_bytes(ROOT,a));rows=a.records("signed",d)
        self.assertEqual(len(rows),19)
        c=next(c for c in d["cells"] if c["id"]==m.KEY[0])
        self.assertEqual(c["verifiedResults"],[a.expected("signed",m.KEY[0],"linux"),a.expected("signed",*m.KEY)])
        self.assertEqual(c["admissionPolicy"],m.MIXED)
        for field,value in (("runAttempt",2),("proofSha256","0"*64),("platform","macos"),("policy","signed-prior-delivery-v1"),("testedTree","0"*40)):
            bad=copy.deepcopy(d);next(x for x in bad["cells"] if x["id"]==m.KEY[0])["verifiedResults"][1][field]=value
            with self.assertRaises(ValueError):a.records("signed",bad)
        self.assertNotIn((m.KEY[0],"macos"),rows)
    def test_archive_digest_required_before_any_semantic_replay(self):
        for raw,size,digest in ((b"fake",m.SIZE,m.DIGEST),(b"fake",m.P_SIZE,m.P_DIGEST),(b"x",1,"0"*64)):
            with self.assertRaises(ValueError):m.h.open_zip(raw,size,digest)
if __name__=="__main__":unittest.main(verbosity=2)
