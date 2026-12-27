import importlib.util
import json
import re
from pathlib import Path
import unittest

def load(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+".py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
pkg=load("e2e-packaged-pilot-artifacts")
ui=load("e2e-packaged-ui-driver")
d=pkg.dispatch
A="a"*40; B="b"*40
ENV={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":A,"GITHUB_WORKFLOW_SHA":A,"GITHUB_RUN_ID":"100","GITHUB_RUN_ATTEMPT":"2"}
EVENT={"ref":d.BRANCH,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
RUN={"id":100,"run_attempt":2,"repository":{"id":d.REPO_ID},"event":"workflow_dispatch","head_branch":d.BRANCH,"path":d.WORKFLOW,"head_sha":A}
JOB={"jobId":11}
COMMIT={"sha":A,"tree":{"sha":B}}
def dump(v):return json.dumps(v).encode()
def fixture(platform):
    ctx=d.exact_dispatch(EVENT,ENV)
    files={n:(n+" synthetic test bytes").encode() for n in pkg.expected_names(platform)}
    proof={"platform":platform,"layer":"packaged-updater-signature","outcome":"subchecks-passed","sourceSha":A,"sourceTree":B,"githubRunId":str(ctx["run"]),"githubRunAttempt":ctx["attempt"],"sourceIdentity":{"productEquivalent":True},"platformsVerified":[platform],"releases":[{"version":v,"assets":[{"platform":platform,"payloadSignatureVerified":True,"trustedCommentSignatureVerified":True}]} for v in pkg.VERSIONS]}
    files["updater-signature-verification.json"]=dump(proof)
    m={"schemaVersion":1,"scope":pkg.SCOPE,"platform":platform,"context":ctx,"tree":B,"producerJobId":JOB["jobId"],"files":{n:{"sha256":pkg.shared.digest(v),"size":len(v)} for n,v in files.items()}}
    files["transfer-manifest.json"]=dump(m)
    return ctx,files

class TestPilot(unittest.TestCase):
    def test_exact_manual_dispatch_and_actual_api_run(self):
        ctx=d.exact_dispatch(EVENT,ENV)
        d.validate_dispatch_run(RUN,COMMIT,ctx,B)
        for k,v in (("GITHUB_EVENT_NAME","pull_request"),("GITHUB_REF","refs/heads/master"),("GITHUB_REF_TYPE","tag"),("GITHUB_WORKFLOW_SHA",B),("GITHUB_WORKFLOW_REF","other"),("GITHUB_REPOSITORY","fork/project"),("GITHUB_RUN_ATTEMPT","0")):
            with self.assertRaises(ValueError):d.exact_dispatch(EVENT,{**ENV,k:v})
        for profile in ("weekly","refactor-baseline"):
            with self.assertRaises(ValueError):d.exact_dispatch({**EVENT,"inputs":{"profile":profile}},ENV)
        for k,v in (("head_sha",B),("run_attempt",3),("head_branch","master"),("path","other.yml")):
            with self.assertRaises(ValueError):d.validate_dispatch_run({**RUN,k:v},COMMIT,ctx,B)
    def test_exact_all_platform_transfer_membership_and_provenance(self):
        for platform in pkg.PLATFORMS:
            ctx,files=fixture(platform)
            pkg.verify_manifest(files,platform,ctx,B,JOB)
            for n in files:
                bad=dict(files);bad.pop(n)
                with self.assertRaises(ValueError):pkg.verify_manifest(bad,platform,ctx,B,JOB)
            for n in pkg.expected_names(platform):
                with self.assertRaises(ValueError):pkg.verify_manifest({**files,n:files[n]+b"tamper"},platform,ctx,B,JOB)
            for wrong in ({**ctx,"attempt":3},{**ctx,"source":B}):
                with self.assertRaises(ValueError):pkg.verify_manifest(files,platform,wrong,B,JOB)
            with self.assertRaises(ValueError):pkg.verify_manifest(files,platform,ctx,B,{"jobId":12})
            proof=json.loads(files["updater-signature-verification.json"])
            proof["releases"][0]["assets"][0]["payloadSignatureVerified"]=False
            bad={**files,"updater-signature-verification.json":dump(proof)}
            manifest=json.loads(files["transfer-manifest.json"])
            v=bad["updater-signature-verification.json"]
            manifest["files"]["updater-signature-verification.json"]={"sha256":pkg.shared.digest(v),"size":len(v)}
            bad["transfer-manifest.json"]=dump(manifest)
            with self.assertRaises(ValueError):pkg.verify_manifest(bad,platform,ctx,B,JOB)
    def test_ocr_exact_not_fuzzy_cross_line_or_ambiguous(self):
        header="level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
        rows=["5\t1\t1\t1\t1\t1\t30\t60\t90\t30\t95\tOpen","5\t1\t1\t1\t1\t2\t126\t60\t150\t30\t95\trepository"]
        tsv=header+"\n".join(rows)
        self.assertEqual(ui.boxes(tsv,"Open repository"),[(10,20,92,30)])
        self.assertEqual(ui.boxes(tsv,"Open repositor"),[])
        self.assertEqual(ui.boxes(tsv.replace("\t1\t2\t126","\t2\t2\t126"),"Open repository"),[])
        self.assertEqual(len(ui.boxes(tsv+"\n"+rows[0].replace("\t1\t1\t1\t1\t30","\t2\t1\t1\t1\t30")+"\n"+rows[1].replace("\t1\t1\t1\t2\t126","\t2\t1\t1\t2\t126"),"Open repository")),2)
    def test_no_canonical_topology_or_compile_route(self):
        text=Path(d.WORKFLOW).read_text()
        self.assertIn("name: NON-ADMISSION signed Forge external pilot",text)
        self.assertNotIn("\n  pull_request:",text);self.assertNotIn("\n  schedule:",text)
        self.assertNotIn("\n  baseline-readiness:",text)
        for marker in ("pnpm tauri build","cargo build","pnpm build","tauri-plugin-wdio-webdriver"):
            self.assertNotIn(marker,text)
        self.assertIn("needs: [signed-pilot-scope]",text)
        # This branch is a deliberately targeted retry after independently
        # observed Watch/MyWork lanes. Keep the exact sole MR core roster;
        # never broaden scope or weaken stable canonical topology.
        self.assertEqual(re.findall(r"^\s*lane:\s*(\[[^\n]+\])\s*$",text,re.M),["[mr-core]"])
        self.assertEqual(re.findall(r"^  ([a-z][a-z0-9-]+):\s*$",text.split("\njobs:\n",1)[1],re.M),
                         ["signed-pilot-scope","signed-forge-consumer-linux"])
        self.assertIn("python -B scripts/e2e-packaged-pilot-artifacts.test.py",text)
        self.assertIn("python -B scripts/e2e-packaged-prior-reuse.test.py",text)
        # Fresh hosted Python does not include cryptography. The preflight
        # imports the same signature verifier as the consumer; pin and install
        # its binary dependency before both contract checks, never skip them.
        scope,consumer=text.split("\n  signed-forge-consumer-linux:\n",1)
        pinned="python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0"
        self.assertEqual(scope.count(pinned),1)
        self.assertEqual(consumer.count(pinned),1)
        self.assertLess(scope.index(pinned),scope.index("python -B scripts/e2e-packaged-pilot-artifacts.test.py"))
        self.assertLess(scope.index(pinned),scope.index("python -B scripts/e2e-packaged-prior-reuse.test.py"))
        self.assertNotIn("upgrade-rollback",text)
        self.assertNotIn("signed-package-producer-linux:",text)
        self.assertNotIn("scripts/e2e-packaged-download.mjs",text)
        self.assertNotIn("signed-package-producer-windows:",text)
        self.assertNotIn("signed-package-producer-macos:",text)
        self.assertIn("scripts/e2e-packaged-pilot-artifacts.py download-prior linux",text)
        self.assertIn("scripts/e2e-packaged-forge-container.sh",text)
        container=Path("scripts/e2e-packaged-forge-container.sh").read_text()
        self.assertIn("--network none",container)
        self.assertNotIn("--privileged",container)
        self.assertNotIn("--network host",container)
        self.assertNotIn("GH_TOKEN",container)
        self.assertIn(':/etc/hosts:ro',container)
        self.assertIn(':/packages:ro',container)
        self.assertIn(':/opt/ge-e2e-forge-bin:ro',container)
        with self.assertRaises(ValueError):
            old= "test/e2e-signed-package-pilot"
            d.exact_dispatch({**EVENT,"ref":old},{**ENV,"GITHUB_REF":"refs/heads/"+old,"GITHUB_REF_NAME":old,"GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@refs/heads/"+old})

if __name__=="__main__":unittest.main()
