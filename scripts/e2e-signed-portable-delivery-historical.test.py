"""Raw replay/negative semantics for #156 only; no admission from fixtures."""
import importlib.util,io,json,os,pathlib,unittest,zipfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("portableproof",HERE/"e2e-signed-portable-delivery-historical.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
@unittest.skipUnless(os.environ.get("GE_SIGNED156_RAW"),"exact authenticated signed portable raw required")
class ProofTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw=pathlib.Path(os.environ["GE_SIGNED156_RAW"]).read_bytes()
        cls.prior=m.s.prior_proof(m.ROOT/"docs/quality/baseline/evidence/historical-signature-proof-015110-015111")
    def changed(self,name,mutate):
        with zipfile.ZipFile(io.BytesIO(self.raw)) as z:
            doc=json.loads(z.read(name));mutate(doc);o=io.BytesIO()
            with zipfile.ZipFile(o,"w",zipfile.ZIP_DEFLATED) as out:
                for n in z.namelist():out.writestr(n,json.dumps(doc).encode() if n==name else z.read(n))
            return o.getvalue()
    def test_actual_raw_candidate_only(self):
        a=m.verify_raw(self.raw,self.prior);self.assertIs(a["caseAdmitted"],False);self.assertEqual(a["signedCoreDenominator"],27);self.assertEqual(a["eligible"][0]["coreId"],"delivery-install-launch-remove");self.assertEqual(a["eligible"][0]["platform"],"linux")
        self.assertEqual(a["eligible"][0]["normalWaitStatus"],0)
    def test_raw_exact_digest_and_size(self):
        with self.assertRaises(ValueError):m.verify_raw(self.raw+b"X",self.prior)
    def test_forced_or_abnormal_exit_rejected(self):
        for field,value in (("waitStatus",1),("waitStatus",143),("waitStatus",False),("pidAbsent",False),("processGroupAbsent",False),("windowAbsent",False),("displayGeometryAfter",""),("gitUnchanged",False),("registrationUnchanged",False)):
            with zipfile.ZipFile(io.BytesIO(self.changed("portable-normal-exit.json",lambda d:d.update({field:value})))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
    def test_no_removal_or_registry_or_screenshot_substitution(self):
        for field,value in (("privatePackageRemoved",False),("privateExtractionRemoved",False),("originalReadOnlyAssetUnchanged",False),("noPrivateRegistrationPresent",False),("registrationAfter",{"data/applications":["unexpected"]}),("portableRuntimeOnly",False),("gitUnchanged",False)):
            with zipfile.ZipFile(io.BytesIO(self.changed("portable-removal.json",lambda d:d.update({field:value})))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
        for field,value in (("forcedTermination",True),("nativeClose","SIGTERM"),("pgid",182),("exeSha256","0"*64),("window",1)):
            with zipfile.ZipFile(io.BytesIO(self.changed("portable-close-request.json",lambda d:d.update({field:value})))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
        for change in (lambda d:d["AXObservations"].pop(),lambda d:d["AXObservations"][2].update(nativeClick=[1,1]),lambda d:d["AXObservations"][0].update(ocrFallback=True),lambda d:d["observation"].update(sha256="0"*64)):
            with zipfile.ZipFile(io.BytesIO(self.changed("portable-close-request.json",change))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
    def test_wrong_signature_and_scope_rejected(self):
        for name,change in (("producer-artifact-provenance.json",lambda d:d.update(caseResultsReused=True)),("updater-signature-verification.json",lambda d:d.update(githubRunId="1")),("executed-package.json",lambda d:d.update(version="0.15.110"))):
            with zipfile.ZipFile(io.BytesIO(self.changed(name,change))) as z:
                with self.assertRaises(ValueError):m.verify_cryptography(z,self.prior)
        for change in (lambda d:d.update(baselineAdmission=True),lambda d:d["checks"].pop(),lambda d:d["checks"].append(d["checks"][0])):
            with zipfile.ZipFile(io.BytesIO(self.changed("external-ui-report.json",change))) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
if __name__=="__main__":unittest.main()
