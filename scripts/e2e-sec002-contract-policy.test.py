"""Synthetic parser negative tests; no E2E result."""
import importlib.util,pathlib,unittest,io,json,zipfile,hashlib,subprocess
s=importlib.util.spec_from_file_location("p",pathlib.Path(__file__).with_name("e2e-sec002-contract-policy.py"));p=importlib.util.module_from_spec(s);s.loader.exec_module(p)
def packet():
    suites={}
    for path,title in sorted(p.SEC002_CONTRACT_POLICY):
        suites.setdefault(path,[]).append({"title":title,"fullName":"suite "+title,"status":"passed"})
    return {"success":True,"numFailedTests":0,"numPendingTests":0,"numTotalTests":13,"numPassedTests":13,"numFailedTestSuites":0,"testResults":[{"name":"/test/"+path,"status":"passed","assertionResults":assertions} for path,assertions in suites.items()]}
class Tests(unittest.TestCase):
    def test_scope_and_exact(self):
        p.verify_raw_assertions(packet());self.assertEqual(p.sec002_contract_policy({"caseId":"GE-SEC-002","level":"contract","platform":"linux"}),p.SEC002_CONTRACT_POLICY);self.assertIsNone(p.sec002_contract_policy({"caseId":"GE-SEC-002","level":"native","platform":"linux"}))
    def test_rejects_wrong_or_missing(self):
        for mutate in (lambda r:r.update(success=False),lambda r:r.update(numPendingTests=1),lambda r:r["testResults"][0]["assertionResults"].pop(),lambda r:r["testResults"][0]["assertionResults"].append(r["testResults"][0]["assertionResults"][0]),lambda r:r["testResults"][0].update(name="/wrong"),lambda r:r["testResults"][0]["assertionResults"][0].update(status="failed")):
            r=packet();mutate(r)
            with self.assertRaises(AssertionError):p.verify_raw_assertions(r)
    def test_exact_backend_raw_and_same_run(self):
        spec=importlib.util.spec_from_file_location("audit",pathlib.Path(__file__).with_name("e2e-audit-admissions.py"));audit=importlib.util.module_from_spec(spec);spec.loader.exec_module(audit)
        src,tree,base,bt="a"*40,"b"*40,"c"*40,"d"*40
        parent={"caseId":"GE-SEC-002","level":"contract","platform":"linux","runId":10,"attempt":2,"jobId":11,"artifactId":12,"testedSourceSha":src,"testedTree":tree,"baselineSha":base,"baselineTree":bt,"headSha":"f"*40}
        names=sorted(audit.backend_tests(parent));self.assertEqual(len(names),16)
        self.assertCountEqual(names,json.loads(subprocess.check_output(["node","--input-type=module","-e",'import {BACKEND_CHECKS} from "./e2e-backend-contract.mjs";console.log(JSON.stringify(BACKEND_CHECKS["GE-SEC-002"]));'],cwd=pathlib.Path(__file__).parent,text=True)))
        summary="test result: ok. 16 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
        lines=[f"test {n} ... ok" for n in names]
        def bind(log,patch=None):
            rawlog="\n".join(log).encode()
            report={"schemaVersion":1,"platform":"linux","layer":"backend-contract","exitCode":0,"outcome":"subchecks-passed","githubRunId":"10","sourceSha":src,"sourceTree":tree,"sourceIdentity":{"sourceSha":src,"sourceTree":tree,"baselineSha":base,"baselineTree":bt,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[]},"logSha256":hashlib.sha256(rawlog).hexdigest(),"summaries":[{"outcome":"ok","passed":16,"failed":0,"ignored":0,"measured":0,"filtered":0}],"cases":[{"id":"GE-SEC-002","assertions":[{"name":n,"result":"passed"} for n in names]}]}
            if patch:report.update(patch)
            raw=json.dumps(report).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:z.writestr("backend-contract-evidence.json",raw);z.writestr("backend-contract.log",rawlog)
            archive=buf.getvalue()
            return {**parent,"backendProof":{"runId":10,"attempt":2,"jobId":15,"artifactId":16,"jobConclusion":"success","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportText":raw.decode(),"reportSha256":hashlib.sha256(raw).hexdigest()}},archive
        env,archive=bind(lines+[summary]);audit.validate_watched_backend_archive(env,archive)
        for name in names:
            check=f"test {name} ... ok"
            for bad in ([x for x in lines if x!=check]+[summary],lines+[check,summary],[x.replace(check,check.replace("ok","ignored")) for x in lines]+[summary]):
                with self.assertRaises(AssertionError):audit.validate_watched_backend_archive(*bind(bad))
        for patch in [{"sourceTree":bt},{"githubRunId":"99"},{"cases":[]},{"outcome":"failed"}]:
            with self.assertRaises(AssertionError):audit.validate_watched_backend_archive(*bind(lines+[summary],patch))
        run={"id":10,"repository":{"id":audit.REPO_ID},"head_sha":parent["headSha"],"status":"completed","conclusion":"success","path":".github/workflows/e2e-regression.yml","run_attempt":2}
        job={"id":15,"run_id":10,"run_attempt":2,"name":"backend-contract","status":"completed","conclusion":"success","started_at":"start","completed_at":"end"}
        art={"id":16,"expired":False,"name":"e2e-backend-contract-10-attempt-2","digest":"sha256:"+env["backendProof"]["artifactSha256"],"workflow_run":{"id":10,"head_sha":parent["headSha"],"repository_id":audit.REPO_ID},"size_in_bytes":len(archive)}
        audit.validate_watched_backend_api(env,run,job,art)
        with self.assertRaises(AssertionError):audit.validate_watched_backend_api({**env,"attempt":1},run,job,art)
        with self.assertRaises(AssertionError):audit.backend_tests(dict(parent,level="renderer-e2e"))

if __name__=="__main__":unittest.main()
