import importlib.util
import json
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
    def test_actual_startup_route_requires_positive_nav_before_case_input(self):
        # Raw failed hosted pilot 0001 TSV empty, 0015 exact Repositories was
        # at 177,14..244,27 in 1280x800 window. This synthetic guard proves
        # no fallback key/coordinate before positive exact readiness.
        d=object.__new__(ui.ExternalUIDriver)
        d.geometry=lambda:(1280,800)
        calls=[]
        def expect(phrase,timeout=20,region=None):
            calls.append(("expect",phrase,timeout,region));return (177,14,244,27)
        def click(phrase,timeout=20,region=None):
            calls.append(("click",phrase,timeout,region));return (177,14,244,27)
        d.expect_text=expect;d.click_text=click
        self.assertEqual(d.open_repositories(),(177,14,244,27))
        self.assertEqual(calls,[("expect","Repositories",35,(0,0,1280,120)),("click","Repositories",35,(0,0,1280,120))])
        def refused(*args,**kwargs):raise ValueError("not ready")
        d.expect_text=refused;calls.clear()
        with self.assertRaises(ValueError):d.open_repositories()
        self.assertEqual(calls,[])
        launcher=Path("scripts/e2e-packaged-linux-ui.sh").read_text()
        self.assertLess(launcher.index("d.wait_ready()"),launcher.rindex("python3 /case.py"))
        self.assertIn('mkdir /evidence/startup',launcher)

    def test_repository_surface_measured_exact_crop_no_fuzzy_merge(self):
        d=object.__new__(ui.ExternalUIDriver);d.geometry=lambda:(1280,800)
        calls=[]
        def expect(phrase,timeout=20,region=None):
            calls.append(("expect",phrase,timeout,region))
            return {"Open repository":(44,58,130,70),"All worktrees":(991,106,1070,120),"Local repositories":(25,110,131,122)}[phrase]
        def click(phrase,timeout=20,region=None):
            calls.append(("click",phrase,timeout,region));return (25,110,131,122)
        d.expect_text=expect;d.click_text=click
        self.assertEqual(d.expect_repositories_surface(),(25,110,131,122))
        self.assertEqual(calls,[("expect","Open repository",25,(0,0,1280,120)),("expect","All worktrees",25,None),("expect","Local repositories",25,(8,86,248,144))])
        calls.clear()
        self.assertEqual(d.focus_repositories_heading(),(25,110,131,122))
        self.assertEqual(calls[-1],("click","Local repositories",25,(8,86,248,144)))
        def refused(phrase,timeout=20,region=None):
            if phrase=="All worktrees":raise ValueError("wrong surface")
            return expect(phrase,timeout,region)
        d.expect_text=refused;calls.clear()
        with self.assertRaises(ValueError):d.focus_repositories_heading()
        self.assertFalse(any(c[0]=="click" for c in calls))

    def test_no_canonical_topology_or_compile_route(self):
        text=Path(d.WORKFLOW).read_text()
        self.assertIn("name: NON-ADMISSION signed production package pilot",text)
        self.assertNotIn("\n  pull_request:",text);self.assertNotIn("\n  schedule:",text)
        self.assertNotIn("\n  baseline-readiness:",text)
        for marker in ("pnpm tauri build","cargo build","pnpm build","tauri-plugin-wdio-webdriver"):
            self.assertNotIn(marker,text)
        # Explicit historical immutable package reuse: no new producer jobs
        # or release download, but every consumer independently reauthenticates
        # the fixed prior artifact and re-verifies current signatures.
        for platform in pkg.PLATFORMS:
            self.assertNotIn("signed-package-producer-"+platform+":",text)
        if d.BRANCH in ("test/e2e-signed-windows-git-core","test/e2e-signed-windows-git-sync"):
            self.assertIn("signed-package-consumer:",text)
            self.assertEqual(text.count("- {platform:"),1)
            self.assertIn("platform: windows, runner: windows-2025",text)
            self.assertEqual(text.count("needs: [signed-pilot-scope]"),1)
            self.assertEqual(text.count("scripts/e2e-packaged-pilot-artifacts.py download-prior"),1)
            self.assertNotIn("docker run",text)
        else:
            for platform in pkg.PLATFORMS:self.assertIn("signed-package-consumer-"+platform+":",text)
            self.assertEqual(text.count("needs: [signed-pilot-scope]"),3)
            self.assertEqual(text.count("scripts/e2e-packaged-pilot-artifacts.py download-prior"),3)
        self.assertNotIn("scripts/e2e-packaged-download.mjs",text)
        self.assertNotIn("scenario: GE-WT-002,",text)
        self.assertNotIn("scenario: nat-diagnostics,",text)
        self.assertNotIn("scenario: upgrade-rollback}",text)
        if d.BRANCH not in ("test/e2e-signed-windows-git-core","test/e2e-signed-windows-git-sync"):self.assertIn("--network none",text)

if __name__=="__main__":unittest.main()
