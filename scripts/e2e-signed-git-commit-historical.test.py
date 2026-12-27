import importlib.util,io,json,os,unittest,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("gitproof",HERE/"e2e-signed-git-commit-historical.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
@unittest.skipUnless(os.environ.get("GE_SIGNED_GIT70_RAW"),"exact independently authenticated raw archive required")
class ProofTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw=Path(os.environ["GE_SIGNED_GIT70_RAW"]).read_bytes()
        cls.prior=m.s.prior_proof(m.ROOT/"docs/quality/baseline/evidence/historical-signature-proof-015110-015111")
    def changed(self,name,mutate,jsonl=False):
        with zipfile.ZipFile(io.BytesIO(self.raw)) as original:
            doc=json.loads(original.read(name));mutate(doc)
            data=io.BytesIO()
            with zipfile.ZipFile(data,"w",zipfile.ZIP_DEFLATED) as out:
                for n in original.namelist():out.writestr(n,(json.dumps(doc)+("\n" if jsonl else "")) if n==name else original.read(n))
        return data.getvalue()
    def test_actual_archive_candidate_only(self):
        a=m.verify_raw(self.raw,self.prior)
        self.assertFalse(a["caseAdmitted"]);self.assertEqual(a["signedCoreDenominator"],27)
        self.assertEqual(a["eligible"][0]["coreId"],"core-git-index-commit")
        self.assertEqual(a["eligible"][0]["actualStageUnstageCommitClicks"],4)
    def test_pinned_raw_size_digest_rejects_modified(self):
        with self.assertRaises(ValueError):m.verify_raw(self.raw+b"x",self.prior)
    def test_exact_git_marker_and_commit_invariants(self):
        changes=(lambda r:r["checks"].pop(),lambda r:r["checks"].append(r["checks"][0]),
            lambda r:r["checks"][0]["details"].update(refsUnchanged=False),
            lambda r:r["checks"][0]["details"].update(index="wrong"),
            lambda r:r["checks"][1]["details"].update(head="0"*40),
            lambda r:r["checks"][2]["details"].update(tree="0"*40),
            lambda r:r["checks"][2]["details"].update(oldHead="0"*40),
            lambda r:r["checks"][2]["details"].update(commitMessage="wrong"),
            lambda r:r["checks"][2]["details"].update(singleCommit=False),
            lambda r:r.update(baselineAdmission=True))
        for change in changes:
            with zipfile.ZipFile(io.BytesIO(self.changed("external-ui-report.json",change))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
        for change in (lambda r:r["proof"]["state"].update(file="00"),lambda r:r["proof"]["state"].update(status="M e2e-file.txt"),lambda r:r["proof"]["state"].update(refs="foreign"),lambda r:r["proof"].update(tree="wrong")):
            with zipfile.ZipFile(io.BytesIO(self.changed("core-ax-post-action-git.jsonl",change,jsonl=True))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
    def test_wrong_actual_ax_scope_title_click_and_screenshot(self):
        for change in (lambda r:r[8]["node"]["states"].update(SELECTED=False),lambda r:r[13].pop("nativeClick"),lambda r:r[24]["node"].update(text="wrong"),lambda r:r[27]["node"].update(pid=99999),lambda r:r[25].update(screenshotSha256="0"*64),lambda r:r[16].update(ocrFallback=True),lambda r:r[19].update(nativeClick=[0,0])):
            with zipfile.ZipFile(io.BytesIO(self.changed("core-ax-raw-controls.json",change))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
    def test_forged_signature_or_producer_refused(self):
        for name,change in (("producer-artifact-provenance.json",lambda r:r.update(caseResultsReused=True)),("updater-signature-verification.json",lambda r:r.update(githubRunId="0")),("core-ax-package.json",lambda r:r.update(signatureVerified=False))):
            with zipfile.ZipFile(io.BytesIO(self.changed(name,change))) as z:
                with self.assertRaises(ValueError):m.verify_cryptography(z,self.prior)
if __name__=="__main__":unittest.main()
