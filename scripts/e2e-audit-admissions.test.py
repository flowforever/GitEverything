import importlib.util
import hashlib
import io
import json
import pathlib
import unittest
import zipfile
spec=importlib.util.spec_from_file_location("admission_audit",pathlib.Path(__file__).with_name("e2e-audit-admissions.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class AdmissionAudit(unittest.TestCase):
    def test_only_new_or_changed_records_require_live_artifact(self):
        record={"level":"native","platform":"linux","conclusion":"passed","evidence_file":"proof.json"}
        cat={"cases":[{"id":"GE-GIT-001","verified_results":[record]}]}
        self.assertEqual(m.selected_records(cat,cat,set()),[])
        self.assertEqual(len(m.selected_records(cat,cat,{"proof.json"})),1)
        self.assertEqual(len(m.selected_records({"cases":[]},cat,set())),1)

    def test_raw_report_and_archive_digest_must_match(self):
        raw=b'{"actual":true}\n'
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as z:
            z.writestr("native-case-evidence.json",raw)
        data=buf.getvalue()
        r={"platform":"linux","caseId":"GE-GIT-001","level":"native","artifactSha256":hashlib.sha256(data).hexdigest(),
           "reportSha256":hashlib.sha256(raw).hexdigest(),"reportText":raw.decode()}
        m.validate_archive(r,data)
        with self.assertRaises(AssertionError):
            m.validate_archive({**r,"reportText":"fake"},data)
        with self.assertRaises(AssertionError):
            m.validate_archive(r,data+b"fake")

    def test_markdown_admission_requires_actual_unique_raw_log_and_exact_suite(self):
        suite = {"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed", "steps":[{"name":"preferences","conclusion":"passed"}]}
        report = b'{"actual":"renderer"}\n'
        markers=["GE_RENDERER_CHECK "+json.dumps({"id":"GE-DIF-009","check":c,"variant":v}) for c in sorted(m.MARKDOWN_CHECKS) for v in sorted(m.MARKDOWN_VARIANTS)]
        def validate(lines, report_suite):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("preferences.log","\n".join(lines))
                z.writestr("browser-suite-result.json",json.dumps(report_suite))
            data=buf.getvalue()
            env={"caseId":"GE-DIF-009","level":"renderer-e2e","platform":"linux","runId":123,
                 "testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(markers,suite)
        for lines, rs in [(markers[:-1],suite),(markers+[markers[0]],suite),
                          (markers,{**suite,"sourceSha":"e"*40}),(markers,{**suite,"conclusion":"failed"})]:
            with self.assertRaises(AssertionError):
                validate(lines,rs)

    def test_contract_admission_requires_actual_raw_named_vitest_assertions(self):
        def validate(missing=False, pending=False):
            files=[]
            for file in sorted({p for p,t in m.MARKDOWN_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.MARKDOWN_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing:
                files[0]["assertionResults"].pop()
            if pending:
                files[0]["assertionResults"][0]["status"]="pending"
            raw=json.dumps({"numTotalTests":7,"numPassedTests":7,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            report=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("contract-case-evidence.json",report)
                z.writestr("vitest-report.json",raw)
            data=buf.getvalue()
            m.validate_archive({"caseId":"GE-DIF-009","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
        validate()
        with self.assertRaises(AssertionError):
            validate(missing=True)
        with self.assertRaises(AssertionError):
            validate(pending=True)

    def test_git_renderer_raw_repo_log_and_suite_required(self):
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"repo","conclusion":"passed"}]}
        report=b'{"synthetic":"renderer"}'
        markers=["GE_RENDERER_CHECK "+json.dumps({"id":"GE-GIT-001","check":c,"variant":v}) for c in sorted(m.GIT_CHECKS) for v in sorted(m.GIT_VARIANTS)]
        def validate(lines, s, log="repo.log"):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr(log,"\n".join(lines))
                z.writestr("browser-suite-result.json",json.dumps(s))
            data=buf.getvalue()
            env={"caseId":"GE-GIT-001","level":"renderer-e2e","platform":"linux","runId":123,
                 "testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(markers,suite)
        for lines,s,log in [(markers[:-1],suite,"repo.log"),(markers+[markers[0]],suite,"repo.log"),
                            (markers,suite,"preferences.log"),(markers,{**suite,"steps":[{"name":"preferences","conclusion":"passed"}]},"repo.log")]:
            with self.assertRaises(AssertionError):
                validate(lines,s,log)

    def test_git_contract_raw_ten_named_assertions_required(self):
        def validate(missing=False, duplicate=False, wrong=False):
            files=[]
            for file in sorted({p for p,t in m.GIT_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.GIT_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing: files[0]["assertionResults"].pop()
            if duplicate: files[0]["assertionResults"].append(files[0]["assertionResults"][0])
            if wrong: files[0]["assertionResults"][0]["status"]="failed"
            raw=json.dumps({"numTotalTests":100,"numPassedTests":100,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buf.getvalue()
            m.validate_archive({"caseId":"GE-GIT-001","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        validate()
        for flag in ("missing","duplicate","wrong"):
            with self.assertRaises(AssertionError):
                validate(**{flag:True})

    def test_real_successful_job_and_exact_run_identity_required(self):
        env={"caseId":"GE-GIT-001","level":"native","runId":123,"headSha":"a"*40,"attempt":1,"jobId":456,"platform":"linux","artifactId":789,
             "artifactSha256":"a"*64,"testedSourceSha":"b"*40,"testedTree":"c"*40}
        run={"id":123,"repository":{"id":m.REPO_ID},"head_sha":env["headSha"],
             "path":".github/workflows/e2e-regression.yml","status":"completed","conclusion":"success","run_attempt":2,"event":"pull_request"}
        job={"id":456,"run_id":123,"run_attempt":1,"name":"native-linux","status":"completed","conclusion":"success","started_at":"x","completed_at":"y"}
        artifact={"id":789,"expired":False,"name":"e2e-native-linux-123-attempt-1","digest":"sha256:"+env["artifactSha256"],"size_in_bytes":123,
                  "workflow_run":{"id":123,"head_sha":env["headSha"],"repository_id":m.REPO_ID}}
        commit={"sha":env["testedSourceSha"],"tree":{"sha":env["testedTree"]},"parents":[{"sha":env["headSha"]}]}
        m.validate_api(env,run,job,artifact,commit)
        old_env={**env,"runId":51994833981}
        old_run={**run,"id":51994833981}
        old_job={**job,"run_id":51994833981}
        old_artifact={**artifact,"name":"e2e-native-linux-51994833981",
                      "workflow_run":{**artifact["workflow_run"],"id":51994833981}}
        m.validate_api(old_env,old_run,old_job,old_artifact,commit)
        for r,j,a,c in [({**run,"conclusion":"failure"},job,artifact,commit),
                        (run,{**job,"conclusion":"cancelled"},artifact,commit),
                        (run,{**job,"run_attempt":2},artifact,commit),
                        (run,job,{**artifact,"expired":True},commit),
                        (run,job,{**artifact,"name":"e2e-native-linux-123-attempt-2"},commit),
                        (run,job,{**artifact,"name":"e2e-native-linux-123"},commit),
                        (run,job,artifact,{**commit,"parents":[]})]:
            with self.assertRaises(AssertionError):
                m.validate_api(env,r,j,a,c)

    def test_repo_grid_requires_all_unique_desktop_markers_and_fixed_contract(self):
        pairs = sorted(m.REPO_GRID_PAIRS)
        self.assertEqual(len(pairs), 13)
        self.assertEqual(len(m.REPO_GRID_CONTRACT), 4)
        report = b'{"actual":"desktop"}\n'
        suite = {"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff = io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-REP-003","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-REP-003","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","vertical")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-REP-003","level":"contract","platform":"linux"}),m.REPO_GRID_CONTRACT)
        def contract_validate(missing=False):
            files=[]
            for file in sorted({p for p,t in m.REPO_GRID_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.REPO_GRID_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing: files[-1]["assertionResults"].pop()
            raw=json.dumps({"numTotalTests":4,"numPassedTests":4,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-REP-003","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)

    def test_repo_pin_requires_unique_mutation_marker_and_both_layout_contracts(self):
        pairs = sorted(m.REPO_PINS_PAIRS)
        self.assertEqual(len(pairs), 2)
        self.assertEqual(len(m.REPO_PINS_CONTRACT), 3)
        report = b'{"actual":"desktop"}'
        suite = {"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff = io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-REP-004","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-REP-004","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","vertical")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-REP-004","level":"contract","platform":"linux"}),m.REPO_PINS_CONTRACT)
        def contract_validate(missing=False):
            rows=[{"title":t,"status":"passed"} for p,t in sorted(m.REPO_PINS_CONTRACT)]
            if missing: rows.pop()
            raw=json.dumps({"numTotalTests":3,"numPassedTests":3,"numFailedTests":0,"numPendingTests":0,"testResults":[{"name":"/fixture/src/test/repo-list-worktrees.test.tsx","assertionResults":rows}]}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-REP-004","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)

    def test_repo_navigation_raw_markers_and_exact_contract(self):
        pairs=sorted(m.REPO_NAVIGATION_PAIRS)
        self.assertEqual(len(pairs),4)
        self.assertEqual(len(m.REPO_NAVIGATION_CONTRACT),6)
        report=b'{"actual":"desktop"}'
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-REP-005","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-REP-005","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","checkout")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-REP-005","level":"contract","platform":"linux"}),m.REPO_NAVIGATION_CONTRACT)
        def contract_validate(missing=False):
            files=[]
            for file in sorted({p for p,t in m.REPO_NAVIGATION_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.REPO_NAVIGATION_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing: files[-1]["assertionResults"].pop()
            raw=json.dumps({"numTotalTests":6,"numPassedTests":6,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-REP-005","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)

    def test_repo_identity_raw_markers_and_exact_contract(self):
        pairs=sorted(m.REPO_IDENTITY_PAIRS)
        self.assertEqual(len(pairs),6)
        self.assertEqual(len(m.REPO_IDENTITY_CONTRACT),10)
        report=b'{"actual":"desktop"}'
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-REP-007","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-REP-007","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","checkout")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-REP-007","level":"contract","platform":"linux"}),m.REPO_IDENTITY_CONTRACT)
        def contract_validate(missing=False):
            files=[]
            for file in sorted({p for p,t in m.REPO_IDENTITY_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.REPO_IDENTITY_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing: files[-1]["assertionResults"].pop()
            raw=json.dumps({"numTotalTests":10,"numPassedTests":10,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-REP-007","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)



if __name__=="__main__":
    unittest.main()
