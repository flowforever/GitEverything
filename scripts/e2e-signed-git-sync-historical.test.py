import importlib.util,io,json,os,unittest,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("sync",HERE/"e2e-signed-git-sync-historical.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

@unittest.skipUnless(all(os.environ.get("GE_SIGNED_SYNC142_"+x.upper()) for x in m.LANES),"independently authenticated exact raw ZIPs required")
class ProofTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raws={x:Path(os.environ["GE_SIGNED_SYNC142_"+x.upper()]).read_bytes() for x in m.LANES}
        cls.prior=m.s.prior_proof(m.ROOT/"docs/quality/baseline/evidence/historical-signature-proof-015110-015111")
    def changed(self,lane,name,mutate,line=None):
        with zipfile.ZipFile(io.BytesIO(self.raws[lane])) as original:
            doc=json.loads(original.read(name)) if line is None else [json.loads(x) for x in original.read(name).splitlines()]
            mutate(doc if line is None else doc[line]);data=io.BytesIO()
            replacement=json.dumps(doc) if line is None else "".join(json.dumps(x)+"\n" for x in doc)
            with zipfile.ZipFile(data,"w",zipfile.ZIP_DEFLATED) as out:
                for n in original.namelist():out.writestr(n,replacement if n==name else original.read(n))
        return zipfile.ZipFile(io.BytesIO(data.getvalue()))
    def test_actual_3_lanes_one_candidate_no_admission(self):
        proof=m.verify_raw(self.raws,self.prior)
        self.assertFalse(proof["caseAdmitted"]);self.assertEqual(proof["signedCoreDenominator"],27)
        one,=proof["eligible"];self.assertEqual(one["coreId"],"core-git-local-sync")
        self.assertEqual(sum(len(v["markers"]) for v in one["lanes"]),4)
    def test_missing_swapped_tampered_archive(self):
        for raws in ({k:v for k,v in self.raws.items() if k!="push"},{**self.raws,"fetch":self.raws["cancel"]},{**self.raws,"push":self.raws["push"]+b"tamper"}):
            with self.assertRaises(ValueError):m.verify_raw(raws,self.prior)
    def test_state_alias_and_bare_invariants(self):
        changes=[
            ("fetch","core-ax-unverified-git.jsonl",0,lambda r:r["proof"].update(afterOriginHeadTarget="refs/remotes/origin/other")),
            ("fetch","core-ax-unverified-git.jsonl",0,lambda r:r["proof"]["after"].update(index="different")),
            ("fetch","core-ax-unverified-git.jsonl",0,lambda r:r["proof"].update(bareAfter="changed")),
            ("fetch","core-ax-post-action-git.jsonl",1,lambda r:r["proof"]["after"].update(index="different")),
            ("fetch","core-ax-post-action-git.jsonl",1,lambda r:r["proof"]["after"].update(head="0"*40)),
            ("cancel","core-ax-post-action-git.jsonl",0,lambda r:r["proof"]["after"].update(file="00")),
            ("cancel","core-ax-post-action-git.jsonl",0,lambda r:r["proof"]["after"].update(stashes=["new"])),
            ("cancel","core-ax-post-action-git.jsonl",0,lambda r:r["proof"]["after"].update(refs="foreign")),
            ("push","core-ax-post-action-git.jsonl",0,lambda r:r["proof"].update(bareAfter="foreign")),
            ("push","core-ax-post-action-git.jsonl",0,lambda r:r["proof"]["after"].update(index="wrong")),
        ]
        for lane,name,line,change in changes:
            with self.subTest(lane=lane,name=name):
                with self.changed(lane,name,change,line) as z:
                    with self.assertRaises(ValueError):m.verify_semantics(z,lane)
    def test_action_scope_clicks_markers_no_ocr(self):
        changes=[
          ("fetch",lambda x:x[12].pop("nativeClick")),("fetch",lambda x:x[14]["node"].update(name="Pull")),("fetch",lambda x:x[19]["node"]["states"].update(CHECKED=True)),
          ("cancel",lambda x:x[17]["node"].update(name="Stash and reapply")),("cancel",lambda x:x[17].pop("nativeClick")),
          ("push",lambda x:x[13]["node"]["attrs"].update(keyshortcuts="Control+X")),("push",lambda x:x[13]["node"].update(ancestry=[])),("push",lambda x:x[13].update(ocrFallback=True)),
          ("fetch",lambda x:x[8]["node"]["states"].update(SELECTED=False)),("push",lambda x:x[13].update(nativeClick=[0,0])),("cancel",lambda x:x[17].update(screenshotSha256="0"*64))]
        for lane,change in changes:
            with self.changed(lane,"core-ax-raw-controls.json",change) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z,lane)
        for lane,change in (("fetch",lambda r:r["checks"].pop()),("cancel",lambda r:r["checks"].append(r["checks"][0])),("push",lambda r:r.update(baselineAdmission=True))):
            with self.changed(lane,"external-ui-report.json",change) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z,lane)
    def test_forged_signature_or_producer(self):
        for name,change in (("producer-artifact-provenance.json",lambda r:r.update(caseResultsReused=True)),("producer-artifact-provenance.json",lambda r:r["producer"].update(artifactId=1)),("updater-signature-verification.json",lambda r:r.update(githubRunId="0")),("core-ax-package.json",lambda r:r.update(signatureVerified=False))):
            with self.changed("push",name,change) as z:
                with self.assertRaises(ValueError):m.verify_cryptography(z,self.prior)
if __name__=="__main__":unittest.main()
