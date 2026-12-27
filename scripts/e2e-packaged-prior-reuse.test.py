import importlib.util
import json
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location("pkg",Path(__file__).with_name("e2e-packaged-pilot-artifacts.py"))
pkg=importlib.util.module_from_spec(spec);spec.loader.exec_module(pkg)
def dump(v):return json.dumps(v).encode()

def fixture(platform):
    ctx=pkg.PRIOR_CONTEXT;tree=pkg.PRIOR_TREE
    pin=pkg.PRIOR_PINS[platform]
    job={"jobId":pin["jobId"],"name":pkg.job_name(platform),"conclusion":"success"}
    info={k:pin[k] for k in ("artifactId","sha256","metadataSize")}|{"name":pkg.artifact_name(platform,ctx)}
    old={"sourceSha":ctx["source"],"sourceTree":tree,"productEquivalent":True,"baselineSha":"a"*40,"baselineTree":"b"*40}
    current={**old,"sourceSha":"c"*40,"sourceTree":"d"*40}
    files={n:(n+" synthetic test bytes").encode() for n in pkg.expected_names(platform)}
    proof={"platform":platform,"layer":"packaged-updater-signature","outcome":"subchecks-passed","sourceSha":ctx["source"],"sourceTree":tree,"githubRunId":str(ctx["run"]),"githubRunAttempt":ctx["attempt"],"sourceIdentity":old,"releasePinsSha256":pkg.signature.offline.RELEASE_PINS_SHA256,"publicKeyFileSha256":pkg.signature.PUBLIC_KEY_FILE_SHA256,"platformsVerified":[platform],"releases":[{"version":v,"assets":[{"platform":platform,"payloadSignatureVerified":True,"trustedCommentSignatureVerified":True}]} for v in pkg.VERSIONS]}
    files["source-identity.json"]=dump(old)
    files["updater-signature-verification.json"]=dump(proof)
    m={"schemaVersion":1,"scope":pkg.SCOPE,"platform":platform,"context":ctx,"tree":tree,"producerJobId":job["jobId"],"files":{n:{"sha256":pkg.shared.digest(v),"size":len(v)} for n,v in files.items()}}
    files["transfer-manifest.json"]=dump(m)
    return files,job,info,current

class PriorReuse(unittest.TestCase):
    def test_fixed_actual_prior_producer_metadata(self):
        for p in pkg.PRIOR_PINS:
            files,job,info,current=fixture(p)
            pkg.verify_prior_manifest(files,p,job,info,current)
            for changed in ({**job,"jobId":999},{**job,"name":"other"},{**job,"conclusion":"failed"}):
                with self.assertRaises(ValueError):pkg.verify_prior_manifest(files,p,changed,info,current)
            for key,v in (("artifactId",999),("name","other"),("sha256","0"*64),("metadataSize",1)):
                with self.assertRaises(ValueError):pkg.verify_prior_manifest(files,p,job,{**info,key:v},current)
            for changed in ({**current,"productEquivalent":False},{**current,"baselineSha":"e"*40},{**current,"baselineTree":"e"*40}):
                with self.assertRaises(ValueError):pkg.verify_prior_manifest(files,p,job,info,changed)
    def test_prior_exact_key_pin_and_identity_not_relabelled(self):
        files,job,info,current=fixture("linux")
        for target,field,value in (("updater-signature-verification.json","releasePinsSha256","0"*64),("updater-signature-verification.json","publicKeyFileSha256","0"*64),("source-identity.json","sourceSha",current["sourceSha"])):
            obj=json.loads(files[target]);obj[field]=value
            changed={**files,target:dump(obj)}
            m=json.loads(files["transfer-manifest.json"])
            m["files"][target]={"sha256":pkg.shared.digest(changed[target]),"size":len(changed[target])}
            changed["transfer-manifest.json"]=dump(m)
            with self.assertRaises(ValueError):pkg.verify_prior_manifest(changed,"linux",job,info,current)
    def test_wrong_platform_or_old_branch_ref_refused(self):
        files,job,info,current=fixture("linux")
        for platform in ("windows","macos"):
            with self.assertRaises(ValueError):pkg.verify_prior_manifest(files,platform,job,info,current)
        self.assertEqual(pkg.PRIOR_CONTEXT["run"],52103288003)
        self.assertEqual(pkg.PRIOR_CONTEXT["ref"],"refs/heads/test/e2e-signed-forge-pilot")
        self.assertEqual(pkg.PRIOR_PINS["linux"]["artifactId"],17974006261)
    def test_explicit_no_fallback_and_fresh_consumer_signature(self):
        text=Path("scripts/e2e-packaged-pilot-artifacts.py").read_text()
        part=text[text.index("def download_prior("):]
        self.assertIn("ctx[\"run\"]!=PRIOR_CONTEXT[\"run\"]",part)
        self.assertIn("shared.fetch(name,PRIOR_CONTEXT",part)
        self.assertIn('shared.jsonwrite(out/"source-identity.json",current_identity)',part)
        self.assertIn('producer-source-identity.json',part)
        self.assertIn('signature.verify_existing(platform,os.environ)',part)
        self.assertIn('"caseResultsReused":False',part)
        self.assertIn('"consumerSignatureReverified":True',part)
        self.assertNotIn('out/"source-identity.json").write_bytes(files["source-identity.json"])',part)

if __name__=="__main__":unittest.main()
