import importlib.util,io,json,os,unittest,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("wt",HERE/"e2e-signed-worktree-historical.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
@unittest.skipUnless(os.environ.get("GE_SIGNED_WT133_RAW"),"exact authenticated raw archive required for replay")
class ProofTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw=Path(os.environ["GE_SIGNED_WT133_RAW"]).read_bytes()
        cls.prior=m.s.prior_proof(m.ROOT/"docs/quality/baseline/evidence/historical-signature-proof-015110-015111")
    def changed(self,name,mutate):
        with zipfile.ZipFile(io.BytesIO(self.raw)) as original:
            doc=json.loads(original.read(name));mutate(doc)
            data=io.BytesIO()
            with zipfile.ZipFile(data,"w",zipfile.ZIP_DEFLATED) as out:
                for n in original.namelist():out.writestr(n,json.dumps(doc) if n==name else original.read(n))
        return data.getvalue()
    def test_actual_archive_candidate_only(self):
        a=m.verify_raw(self.raw,self.prior)
        self.assertFalse(a["caseAdmitted"]);self.assertEqual(a["signedCoreDenominator"],27)
        self.assertEqual(a["eligible"][0]["actualLinkedSelections"],4)
    def test_pinned_raw_digest_rejects_modified(self):
        with self.assertRaises(ValueError):m.verify_raw(self.raw+b"x",self.prior)
    def test_missing_duplicate_and_wrong_report(self):
        for change in (lambda r:r["checks"].pop(),lambda r:r["checks"].append(r["checks"][0]),lambda r:r["checks"][2]["details"].update(fourGitStatesUnchanged=False),lambda r:r.update(baselineAdmission=True)):
            with zipfile.ZipFile(io.BytesIO(self.changed("external-ui-report.json",change))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
    def test_altered_actual_AX_scope_selection_click_and_screenshot(self):
        for change in (lambda r:r[28]["node"]["states"].update(SELECTED=False),lambda r:r[74].pop("nativeClick"),lambda r:r[32]["node"]["states"].update(CHECKED=True),lambda r:r[28]["node"].update(pid=99999),lambda r:r[25].update(screenshotSha256="0"*64),lambda r:r[74].update(ocrFallback=True),lambda r:r[74].update(nativeClick=[0,0])):
            with zipfile.ZipFile(io.BytesIO(self.changed("core-ax-raw-controls.json",change))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
    def test_forged_signature_or_producer_is_refused(self):
        for name,change in (("producer-artifact-provenance.json",lambda r:r.update(caseResultsReused=True)),("updater-signature-verification.json",lambda r:r.update(githubRunId="0")),("core-ax-package.json",lambda r:r.update(signatureVerified=False))):
            with zipfile.ZipFile(io.BytesIO(self.changed(name,change))) as z:
                with self.assertRaises(ValueError):m.verify_cryptography(z,self.prior)
if __name__=="__main__":unittest.main()
