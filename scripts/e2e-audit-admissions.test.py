import importlib.util
import hashlib
import io
import json
import pathlib
import subprocess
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

    def test_reviewed_ai_and_jira_contracts_require_raw_exact_titles_and_no_duplicate(self):
        for cid, count in (("GE-AI-001",4),("GE-AI-006",23),("GE-INT-001",15),("GE-AI-002",10),("GE-AI-004",19),("GE-INT-002",9),("GE-INT-003",13)):
            env={"caseId":cid,"level":"contract","platform":"linux"}
            expected=m.contract_policy(env)
            self.assertEqual(len(expected),count)
            self.assertIsNone(m.contract_policy(dict(env,caseId="GE-AG-005")))
            self.assertIsNone(m.contract_policy(dict(env,platform="windows")))
            files={}
            for path,title in sorted(expected):
                files.setdefault(path,[]).append({"title":title,"status":"passed","fullName":"fixture "+title})
            def validate(rows):
                raw=json.dumps({"numTotalTests":count,"numPassedTests":count,"numFailedTests":0,"numPendingTests":0,
                    "testResults":[{"name":"/runner/work/repo/"+name,"assertionResults":assertions} for name,assertions in rows.items()]}).encode()
                report=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
                buf=io.BytesIO()
                with zipfile.ZipFile(buf,"w") as z:
                    z.writestr("contract-case-evidence.json",report)
                    z.writestr("vitest-report.json",raw)
                data=buf.getvalue()
                m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                    "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}, data)
            validate(files)
            for path,assertions in files.items():
                for bad in (assertions[:-1], assertions+[assertions[0]],
                        [dict(assertions[0],status="skipped")]+assertions[1:],
                        [dict(assertions[0],title="fake")]+assertions[1:]):
                    with self.assertRaises(AssertionError):
                        validate(dict(files,**{path:bad}))
                renamed=dict(files);renamed[path+".wrong"]=renamed.pop(path)
                with self.assertRaises(AssertionError):
                    validate(renamed)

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

    def test_diff_caret_admission_needs_both_canonical_raw_suites_with_every_marker(self):
        env={"caseId":"GE-DIF-008","level":"renderer-e2e","platform":"linux","runId":123,
             "testedSourceSha":"b"*40,"testedTree":"c"*40}
        self.assertIsNone(m.contract_policy(env))
        self.assertEqual(len(m.contract_policy({**env,"level":"contract"})),10)
        self.assertIsNone(m.renderer_policy({**env,"platform":"macos"}))
        self.assertIsNone(m.renderer_policy({**env,"level":"native"}))
        self.assertIsNotNone(m.EVIDENCE.fullmatch("docs/quality/baseline/evidence/GE-DIF-008/renderer-e2e-linux-123.json"))
        policy=m.renderer_policy(env)
        self.assertEqual({k:len(v) for k,v in policy.items()},{"preferences":5,"diff-caret":6})
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed",
               "steps":[{"name":name,"conclusion":"passed"} for name in policy]}
        report=b'{"synthetic":"unit fixture, no admission"}'
        logs={name:["GE_RENDERER_CHECK "+json.dumps({"id":cid,"check":check,"variant":variant})
                    for cid,check,variant in sorted(rows)] for name,rows in policy.items()}
        def validate(actual_logs, actual_suite):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("browser-suite-result.json",json.dumps(actual_suite))
                for name,lines in actual_logs.items():
                    z.writestr(name+".log","\n".join(lines))
            data=buf.getvalue()
            m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
        validate(logs,suite)
        for name,rows in logs.items():
            for index in range(len(rows)):
                with self.assertRaises(AssertionError):
                    validate({**logs,name:rows[:index]+rows[index+1:]},suite)
            with self.assertRaises(AssertionError):
                validate({**logs,name:rows+[rows[0]]},suite)
            with self.assertRaises(AssertionError):
                validate({k:v for k,v in logs.items() if k!=name},suite)
        with self.assertRaises(AssertionError):
            validate({"preferences":logs["diff-caret"],"diff-caret":logs["preferences"]},suite)
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"steps":[{"name":"preferences","conclusion":"passed"},{"name":"diff-caret","conclusion":"failed"}]})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceRun":"124"})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceSha":"d"*40})

    def test_diff_semantic_admission_needs_exact_canonical_raw_suite_with_every_marker(self):
        env={"caseId":"GE-DIF-011","level":"renderer-e2e","platform":"linux","runId":123,
             "testedSourceSha":"b"*40,"testedTree":"c"*40}
        self.assertIsNotNone(m.contract_policy({**env,"level":"contract"}))
        self.assertIsNone(m.renderer_policy({**env,"platform":"macos"}))
        self.assertIsNone(m.renderer_policy({**env,"level":"native"}))
        self.assertIsNotNone(m.EVIDENCE.fullmatch("docs/quality/baseline/evidence/GE-DIF-011/renderer-e2e-linux-123.json"))
        policy=m.renderer_policy(env)
        self.assertEqual({k:len(v) for k,v in policy.items()},{"navigation":6})
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed",
               "steps":[{"name":name,"conclusion":"passed"} for name in policy]}
        report=b'{"synthetic":"unit fixture, no admission"}'
        logs={name:["GE_RENDERER_CHECK "+json.dumps({"id":cid,"check":check,"variant":variant})
                    for cid,check,variant in sorted(rows)] for name,rows in policy.items()}
        def validate(actual_logs, actual_suite):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("browser-suite-result.json",json.dumps(actual_suite))
                for name,lines in actual_logs.items():
                    z.writestr(name+".log","\n".join(lines))
            data=buf.getvalue()
            m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
        validate(logs,suite)
        for name,rows in logs.items():
            for index in range(len(rows)):
                with self.assertRaises(AssertionError):
                    validate({**logs,name:rows[:index]+rows[index+1:]},suite)
            with self.assertRaises(AssertionError):
                validate({**logs,name:rows+[rows[0]]},suite)
            with self.assertRaises(AssertionError):
                validate({k:v for k,v in logs.items() if k!=name},suite)
        with self.assertRaises(AssertionError):
            validate({"preferences":logs["navigation"]},suite)
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"steps":[{"name":"navigation","conclusion":"failed"}]})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceRun":"124"})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceSha":"d"*40})

    def test_reviewed_diff_contract_raw_exact_named_assertions_required(self):
        for case, count in [("GE-DIF-002",13), ("GE-DIF-003",10), ("GE-DIF-012",18), ("GE-DIF-006",16), ("GE-DIF-005",11), ("GE-DIF-010",18), ("GE-DIF-015",8), ("GE-DIF-001",21), ("GE-DIF-008",10), ("GE-DIF-014",21), ("GE-DIF-004",9)]:
            env={"caseId":case,"level":"contract","platform":"linux"}
            required=m.contract_policy(env)
            self.assertEqual(len(required),count)
            if case == "GE-DIF-003":
                self.assertIsNone(m.renderer_policy(env))
                self.assertEqual({k:len(v) for k,v in m.renderer_policy({**env,"level":"renderer-e2e"}).items()},{"review":6,"preferences":3})
            self.assertIsNone(m.contract_policy({**env,"platform":"windows"}))
            self.assertIsNotNone(m.EVIDENCE.fullmatch(
                f"docs/quality/baseline/evidence/{case}/contract-linux-123.json"))
            files=[{"name":"/fixture/"+p,
                    "assertionResults":[{"title":t,"status":"passed"} for q,t in sorted(required) if q==p]}
                   for p in sorted({p for p,t in required})]
            def validate(actual, failures=0, failed_suites=0, success=True):
                raw=json.dumps({"numTotalTests":count,"numPassedTests":count-failures,
                                "numFailedTests":failures,"numPendingTests":0,
                                "numFailedTestSuites":failed_suites,"success":success,
                                "testResults":actual}).encode()
                report=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
                buf=io.BytesIO()
                with zipfile.ZipFile(buf,"w") as z:
                    z.writestr("contract-case-evidence.json",report)
                    z.writestr("vitest-report.json",raw)
                data=buf.getvalue()
                m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                                    "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
            validate(files)
            for index,file in enumerate(files):
                for i in range(len(file["assertionResults"])):
                    missing=json.loads(json.dumps(files))
                    missing[index]["assertionResults"].pop(i)
                    with self.assertRaises(AssertionError): validate(missing)
                    duplicate=json.loads(json.dumps(files))
                    duplicate[index]["assertionResults"].append(duplicate[index]["assertionResults"][i])
                    with self.assertRaises(AssertionError): validate(duplicate)
                    pending=json.loads(json.dumps(files))
                    pending[index]["assertionResults"][i]["status"]="pending"
                    with self.assertRaises(AssertionError): validate(pending)
            with self.assertRaises(AssertionError): validate(files, failures=1)
            with self.assertRaises(AssertionError): validate(files, failed_suites=1)
            with self.assertRaises(AssertionError): validate(files, success=False)

    def test_diff_reference_admission_needs_exact_canonical_raw_suite_with_every_marker(self):
        env={"caseId":"GE-DIF-012","level":"renderer-e2e","platform":"linux","runId":123,
             "testedSourceSha":"b"*40,"testedTree":"c"*40}
        self.assertIsNone(m.renderer_policy({**env,"platform":"macos"}))
        self.assertIsNone(m.renderer_policy({**env,"level":"native"}))
        self.assertIsNotNone(m.EVIDENCE.fullmatch("docs/quality/baseline/evidence/GE-DIF-012/renderer-e2e-linux-123.json"))
        policy=m.renderer_policy(env)
        self.assertEqual({k:len(v) for k,v in policy.items()},{"navigation":3})
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed",
               "steps":[{"name":name,"conclusion":"passed"} for name in policy]}
        report=b'{"synthetic":"unit fixture, no admission"}'
        logs={name:["GE_RENDERER_CHECK "+json.dumps({"id":cid,"check":check,"variant":variant})
                    for cid,check,variant in sorted(rows)] for name,rows in policy.items()}
        def validate(actual_logs, actual_suite):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("browser-suite-result.json",json.dumps(actual_suite))
                for name,lines in actual_logs.items():
                    z.writestr(name+".log","\n".join(lines))
            data=buf.getvalue()
            m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
        validate(logs,suite)
        for name,rows in logs.items():
            for index in range(len(rows)):
                with self.assertRaises(AssertionError):
                    validate({**logs,name:rows[:index]+rows[index+1:]},suite)
            with self.assertRaises(AssertionError):
                validate({**logs,name:rows+[rows[0]]},suite)
            with self.assertRaises(AssertionError):
                validate({k:v for k,v in logs.items() if k!=name},suite)
        with self.assertRaises(AssertionError):
            validate({"preferences":logs["navigation"]},suite)
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"steps":[{"name":"navigation","conclusion":"failed"}]})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceRun":"124"})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceSha":"d"*40})

    def test_diff_toolbar_admission_needs_exact_canonical_raw_suite_with_every_marker(self):
        env={"caseId":"GE-DIF-014","level":"renderer-e2e","platform":"linux","runId":123,
             "testedSourceSha":"b"*40,"testedTree":"c"*40}
        self.assertIsNone(m.renderer_policy({**env,"platform":"macos"}))
        self.assertIsNone(m.renderer_policy({**env,"level":"native"}))
        self.assertIsNotNone(m.EVIDENCE.fullmatch("docs/quality/baseline/evidence/GE-DIF-014/renderer-e2e-linux-123.json"))
        policy=m.renderer_policy(env)
        self.assertEqual({k:len(v) for k,v in policy.items()},{"navigation":3})
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed",
               "steps":[{"name":name,"conclusion":"passed"} for name in policy]}
        report=b'{"synthetic":"unit fixture, no admission"}'
        logs={name:["GE_RENDERER_CHECK "+json.dumps({"id":cid,"check":check,"variant":variant})
                    for cid,check,variant in sorted(rows)] for name,rows in policy.items()}
        def validate(actual_logs, actual_suite):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("browser-suite-result.json",json.dumps(actual_suite))
                for name,lines in actual_logs.items():
                    z.writestr(name+".log","\n".join(lines))
            data=buf.getvalue()
            m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
        validate(logs,suite)
        for name,rows in logs.items():
            for index in range(len(rows)):
                with self.assertRaises(AssertionError):
                    validate({**logs,name:rows[:index]+rows[index+1:]},suite)
            with self.assertRaises(AssertionError):
                validate({**logs,name:rows+[rows[0]]},suite)
            with self.assertRaises(AssertionError):
                validate({k:v for k,v in logs.items() if k!=name},suite)
        with self.assertRaises(AssertionError):
            validate({"preferences":logs["navigation"]},suite)
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"steps":[{"name":"navigation","conclusion":"failed"}]})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceRun":"124"})
        with self.assertRaises(AssertionError):
            validate(logs,{**suite,"sourceSha":"d"*40})

    def test_diff_source_media_admission_needs_exact_raw_suite_with_every_marker(self):
        for case, counts in [("GE-DIF-005",{"review":3,"diff-media":1}),("GE-DIF-006",{"preferences":3,"diff-concurrency":1}),("GE-DIF-010",{"diff-media":7}),("GE-DIF-015",{"preferences":3,"diff-media":1}),("GE-DIF-001",{"repo":2,"diff-media":2}),("GE-DIF-013",{"review":3}),("GE-DIF-004",{"review":6}),("GE-DIF-002",{"preferences":3,"diff-media":2}),("GE-DIF-003",{"review":6,"preferences":3})]:
            env={"caseId":case,"level":"renderer-e2e","platform":"linux","runId":123,
                 "testedSourceSha":"b"*40,"testedTree":"c"*40}
            self.assertIsNone(m.renderer_policy({**env,"platform":"macos"}))
            self.assertIsNone(m.renderer_policy({**env,"level":"native"}))
            self.assertIsNotNone(m.EVIDENCE.fullmatch(f"docs/quality/baseline/evidence/{case}/renderer-e2e-linux-123.json"))
            policy=m.renderer_policy(env)
            self.assertEqual({k:len(v) for k,v in policy.items()},counts)
            suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed",
                   "steps":[{"name":name,"conclusion":"passed"} for name in policy]}
            report=b'{"synthetic":"unit fixture, no admission"}'
            logs={name:["GE_RENDERER_CHECK "+json.dumps({"id":cid,"check":check,"variant":variant})
                        for cid,check,variant in sorted(rows)] for name,rows in policy.items()}
            def validate(actual_logs, actual_suite):
                buf=io.BytesIO()
                with zipfile.ZipFile(buf,"w") as z:
                    z.writestr("renderer-case-evidence.json",report)
                    z.writestr("browser-suite-result.json",json.dumps(actual_suite))
                    for name,lines in actual_logs.items():
                        z.writestr(name+".log","\n".join(lines))
                data=buf.getvalue()
                m.validate_archive({**env,"artifactSha256":hashlib.sha256(data).hexdigest(),
                    "reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},data)
            validate(logs,suite)
            for name,rows in logs.items():
                for index in range(len(rows)):
                    with self.assertRaises(AssertionError):
                        validate({**logs,name:rows[:index]+rows[index+1:]},suite)
                with self.assertRaises(AssertionError):
                    validate({**logs,name:rows+[rows[0]]},suite)
                with self.assertRaises(AssertionError):
                    validate({k:v for k,v in logs.items() if k!=name},suite)
            with self.assertRaises(AssertionError):
                validate({"preferences":logs[next(iter(logs))]},suite)
            with self.assertRaises(AssertionError):
                validate(logs,{**suite,"steps":[{"name":next(iter(logs)),"conclusion":"failed"}]})
            with self.assertRaises(AssertionError):
                validate(logs,{**suite,"sourceRun":"124"})
            with self.assertRaises(AssertionError):
                validate(logs,{**suite,"sourceSha":"d"*40})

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

    def test_canonical_size_bound_only_after_independent_binding(self):
        env={"caseId":"GE-APP-001","level":"renderer-e2e","runId":123,"headSha":"a"*40,"attempt":1,"jobId":456,"platform":"linux","artifactId":789,"artifactSha256":"a"*64,"testedSourceSha":"b"*40,"testedTree":"c"*40}
        run={"id":123,"repository":{"id":m.REPO_ID},"head_sha":env["headSha"],"path":".github/workflows/e2e-regression.yml","status":"completed","conclusion":"success","run_attempt":1,"event":"pull_request"}
        job={"id":456,"run_id":123,"run_attempt":1,"name":"renderer","status":"completed","conclusion":"success","started_at":"x","completed_at":"y"}
        artifact={"id":789,"expired":False,"name":"e2e-renderer-123-attempt-1","digest":"sha256:"+env["artifactSha256"],"size_in_bytes":45*1024*1024,"workflow_run":{"id":123,"head_sha":env["headSha"],"repository_id":m.REPO_ID}}
        commit={"sha":env["testedSourceSha"],"tree":{"sha":env["testedTree"]},"parents":[{"sha":env["headSha"]}]}
        with self.assertRaises(AssertionError):m.validate_api(env,run,job,artifact,commit)
        b=dict(sourceSha=env["testedSourceSha"],sourceTree=env["testedTree"],runId=123,attempt=1,canonicalArtifactId=789,canonicalArtifactSha256=env["artifactSha256"],suites=36,markers=1,planSha256="e"*64,scope="exact fresh raw shards; renderer partial subchecks, not Case admission",shards={s:dict(jobId=1+i,artifactId=20+i,sha256="d"*64,conclusion="success") for i,s in enumerate(m._renderer_canonical.SHARDS)})
        # The caller-provided trusted binding models a successful independently
        # verified live route. An envelope field or a partial binding alone
        # never unlocks the bound.
        m.validate_api(env,run,job,artifact,commit,canonical_binding=b)
        with self.assertRaises(AssertionError):m.validate_api(dict(env,rendererExecutionBinding=b),run,job,artifact,commit)
        for bad in (dict(b,attempt=2),dict(b,sourceTree="f"*40),dict(b,shards={}),dict(b,canonicalArtifactSha256="f"*64)):
            with self.assertRaises(ValueError):m.validate_api(env,run,job,artifact,commit,canonical_binding=bad)
        with self.assertRaises(ValueError):m.validate_api(dict(env,level="contract"),run,job,artifact,commit,canonical_binding=b)
        with self.assertRaises(AssertionError):m.validate_api(env,run,job,dict(artifact,size_in_bytes=129*1024*1024),commit,canonical_binding=b)
        contract=dict(env,level="contract")
        with self.assertRaises(AssertionError):m.validate_api(contract,run,dict(job,name="contract"),dict(artifact,name="e2e-contract-123-attempt-1"),commit)

    def test_canonical_purported_archive_cannot_bypass_raw_linkage(self):
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as z:
            z.writestr("artifact-provenance.json","{}")
            z.writestr("renderer-shard-plan.json","{}")
            z.writestr("renderer-case-evidence.json","{}")
        raw=buf.getvalue()
        env=dict(caseId="GE-APP-001",level="renderer-e2e",platform="linux",artifactSha256=hashlib.sha256(raw).hexdigest())
        with self.assertRaisesRegex(AssertionError,"independent raw shard verification"):
            m.validate_archive(env,raw)

    def test_canonical_raw_member_binding_rejects_foreign_missing_or_tampered_bytes(self):
        v=m._renderer_canonical
        plan={"shards":{s:[s] for s in v.SHARDS}}
        def make(entries):
            b=io.BytesIO()
            with zipfile.ZipFile(b,"w") as z:
                for k,r in entries.items():z.writestr(k,r)
            return zipfile.ZipFile(io.BytesIO(b.getvalue()))
        raw={};promoted={}
        for shard in v.SHARDS:
            entries={shard+".log":shard.encode(),"shard-result.json":json.dumps({"steps":[{"name":shard}]})}
            if shard=="core":
                for f in ("desktop","repo","review","preferences"):entries[f+"/screen.png"]=f.encode()
                for f in ("renderer-performance-baseline.json","renderer-repo-performance-baseline.json"):entries[f]="{}"
            raw[shard]=make(entries)
            promoted.update({"shards/"+shard+"/"+k:r for k,r in entries.items()})
            promoted[shard+".log"]=entries[shard+".log"]
            if shard=="core":
                promoted.update({k:r for k,r in entries.items() if "/" in k or k.startswith("renderer-")})
        with make(promoted) as canonical:v.verify_member_binding(canonical,raw,plan)
        for bad in ({**promoted,"shards/core/unknown.txt":"foreign"},{**promoted,"core.log":"tampered"},{**promoted,"shards/core/core.log":"tampered"},{k:r for k,r in promoted.items() if k!="shards/review/review.log"}):
            with make(bad) as canonical,self.assertRaises(ValueError):v.verify_member_binding(canonical,raw,plan)
        for z in raw.values():z.close()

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

    def test_repo_actions_raw_renderer_and_contract_only(self):
        pairs=sorted(m.REPO_ACTIONS_PAIRS)
        self.assertEqual(len(pairs),1)
        self.assertEqual(len(m.REPO_ACTIONS_CONTRACT),9)
        report=b'{"actual":"desktop"}'
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-REP-006","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-REP-006","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","checkout")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-REP-006","level":"contract","platform":"linux"}),m.REPO_ACTIONS_CONTRACT)
        def contract_validate(missing=False):
            files=[]
            for file in sorted({p for p,t in m.REPO_ACTIONS_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.REPO_ACTIONS_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing: files[-1]["assertionResults"].pop()
            raw=json.dumps({"numTotalTests":9,"numPassedTests":9,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-REP-006","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)


    def test_my_work_issue_raw_renderer_and_contract_only(self):
        pairs=sorted(m.MY_WORK_ISSUE_PAIRS)
        self.assertEqual(len(pairs),4)
        self.assertEqual(len(m.MY_WORK_ISSUE_CONTRACT),6)
        report=b'{"actual":"desktop"}'
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-MY-004","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-MY-004","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","checkout")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-MY-004","level":"contract","platform":"linux"}),m.MY_WORK_ISSUE_CONTRACT)
        def contract_validate(missing=False):
            files=[]
            for file in sorted({p for p,t in m.MY_WORK_ISSUE_CONTRACT}):
                rows=[{"title":t,"status":"passed"} for p,t in sorted(m.MY_WORK_ISSUE_CONTRACT) if p==file]
                files.append({"name":"/fixture/"+file,"assertionResults":rows})
            if missing: files[-1]["assertionResults"].pop()
            raw=json.dumps({"numTotalTests":6,"numPassedTests":6,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-MY-004","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)


    def test_mr_local_raw_renderer_and_contract_only(self):
        pairs=sorted(m.MR_LOCAL_PAIRS)
        self.assertEqual(len(pairs),7)
        self.assertEqual(len(m.MR_LOCAL_CONTRACT),13)
        report=b'{"actual":"review"}'
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"review","conclusion":"passed"}]}
        def validate(markers):
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("review.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-MR-006","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue()
            env={"caseId":"GE-MR-006","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
            m.validate_archive(env,data)
        validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","checkout")]):
            with self.assertRaises(AssertionError): validate(bad)
        self.assertEqual(m.contract_policy({"caseId":"GE-MR-006","level":"contract","platform":"linux"}),m.MR_LOCAL_CONTRACT)
        def contract_validate(missing=False):
            rows=[{"title":title,"status":"passed"} for file,title in sorted(m.MR_LOCAL_CONTRACT)]
            if missing: rows.pop()
            files=[{"name":"/fixture/src/test/mr-local-worktree.test.ts","assertionResults":rows}]
            raw=json.dumps({"numTotalTests":13,"numPassedTests":13,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode()
            summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode()
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("contract-case-evidence.json",summary)
                z.writestr("vitest-report.json",raw)
            data=buff.getvalue()
            m.validate_archive({"caseId":"GE-MR-006","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError): contract_validate(missing=True)


    def test_watched_backend_proof_binds_raw_full_run_and_exact_source(self):
        src,tree,base,bt="a"*40,"b"*40,"c"*40,"d"*40
        parent={"caseId":"GE-MY-005","runId":10,"jobId":11,"artifactId":12,"testedSourceSha":src,"testedTree":tree,"baselineSha":base,"baselineTree":bt,"headSha":"e"*40}
        names=sorted(m.WATCHED_MR_BACKEND)
        self.assertEqual(len(names),5)
        summary={"outcome":"ok","passed":5,"failed":0,"ignored":0,"measured":0,"filtered":0}
        lines=[f"test {n} ... ok" for n in names]
        result="test result: ok. 5 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
        def bind(log, patch=None):
            rawlog="\n".join(log).encode();report={"schemaVersion":1,"platform":"linux","layer":"backend-contract","exitCode":0,"outcome":"subchecks-passed","githubRunId":"10","sourceSha":src,"sourceTree":tree,"sourceIdentity":{"sourceSha":src,"sourceTree":tree,"baselineSha":base,"baselineTree":bt,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[]},"logSha256":hashlib.sha256(rawlog).hexdigest(),"summaries":[summary],"cases":[{"id":"GE-MY-005","assertions":[{"name":n,"result":"passed"} for n in names]}]}
            if patch:report.update(patch)
            raw=json.dumps(report).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("backend-contract-evidence.json",raw);z.writestr("backend-contract.log",rawlog)
            archive=buf.getvalue();env={**parent,"backendProof":{"runId":10,"attempt":1,"jobId":15,"artifactId":16,"jobConclusion":"success","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportText":raw.decode(),"reportSha256":hashlib.sha256(raw).hexdigest()}}
            return env,archive
        valid,archive=bind(lines+[result]);m.validate_watched_backend_archive(valid,archive)
        for bad in (lines[:-1]+[result],lines+[lines[0],result],lines[:-1]+[lines[-1].replace("ok","ignored"),result],lines+[result.replace("0 filtered out","1 filtered out")]):
            with self.assertRaises(AssertionError): m.validate_watched_backend_archive(*bind(bad))
        for patch in ({"sourceSha":base},{"sourceTree":bt},{"outcome":"failed"},{"githubRunId":"99"},{"cases":[]}):
            with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(lines+[result],patch))
        run={"id":10,"head_sha":parent["headSha"],"status":"completed","conclusion":"success","repository":{"id":m.REPO_ID},"path":".github/workflows/e2e-regression.yml","run_attempt":1}
        job={"id":15,"run_id":10,"run_attempt":1,"name":"backend-contract","status":"completed","conclusion":"success","started_at":"start","completed_at":"end"}
        art={"id":16,"expired":False,"name":"e2e-backend-contract-10-attempt-1","digest":"sha256:"+valid["backendProof"]["artifactSha256"],"workflow_run":{"id":10,"head_sha":parent["headSha"],"repository_id":m.REPO_ID},"size_in_bytes":len(archive)}
        m.validate_watched_backend_api(valid,run,job,art)
        for wrong in ({**job,"name":"contract"},{**job,"conclusion":"failure"},{**job,"run_attempt":2},{**job,"id":11}):
            with self.assertRaises(AssertionError):m.validate_watched_backend_api(valid,run,wrong,art)
        with self.assertRaises(AssertionError):m.validate_watched_backend_api(valid,run,job,{**art,"name":"e2e-backend-contract-99-attempt-1"})

    def test_watched_frontend_raw_artifacts_require_exact_cases(self):
        self.assertEqual(len(m.WATCHED_MR_PAIRS),3);self.assertEqual(len(m.WATCHED_MR_CONTRACT),7)
        report=b'{"actual":"desktop"}'
        suite={"sourceSha":"b"*40,"sourceTree":"c"*40,"sourceRun":"123","conclusion":"passed","steps":[{"name":"desktop","conclusion":"passed"}]}
        def validate(markers):
            buff=io.BytesIO()
            with zipfile.ZipFile(buff,"w") as z:
                z.writestr("renderer-case-evidence.json",report)
                z.writestr("desktop.log","\n".join("GE_RENDERER_CHECK "+json.dumps({"id":"GE-MY-005","check":c,"variant":v}) for c,v in markers))
                z.writestr("browser-suite-result.json",json.dumps(suite))
            data=buff.getvalue();env={"caseId":"GE-MY-005","level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()};m.validate_archive(env,data)
        pairs=sorted(m.WATCHED_MR_PAIRS);validate(pairs)
        for bad in (pairs[:-1],pairs+[pairs[0]],pairs[:-1]+[("wrong","wrong")]):
            with self.assertRaises(AssertionError):validate(bad)
        def contract_validate(missing=False):
            rows=[{"title":t,"status":"passed"} for p,t in sorted(m.WATCHED_MR_CONTRACT)]
            if missing:rows.pop()
            files=[{"name":"/fixture/src/test/mywork-watch-dialog.test.tsx","assertionResults":rows}]
            raw=json.dumps({"numTotalTests":7,"numPassedTests":7,"numFailedTests":0,"numPendingTests":0,"testResults":files}).encode();summary=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("contract-case-evidence.json",summary);z.writestr("vitest-report.json",raw)
            data=buf.getvalue();m.validate_archive({"caseId":"GE-MY-005","level":"contract","platform":"linux","artifactSha256":hashlib.sha256(data).hexdigest(),"reportSha256":hashlib.sha256(summary).hexdigest(),"reportText":summary.decode()},data)
        contract_validate()
        with self.assertRaises(AssertionError):contract_validate(missing=True)



    def test_work_renderer_admission_requires_all_cases_and_suites_in_actual_raw_archive(self):
        required_by_case = {**m.WORK_RENDERER_POLICY, "GE-MR-001": m.renderer_policy({"caseId":"GE-MR-001","level":"renderer-e2e","platform":"linux"})}
        self.assertIsNotNone(required_by_case["GE-MR-001"])
        self.assertIsNotNone(m.contract_policy({"caseId":"GE-MR-001","level":"contract","platform":"linux"}))
        for case, required in required_by_case.items():
            logs={suite:["GE_RENDERER_CHECK "+json.dumps({"id":i,"check":c,"variant":v}) for i,c,v in sorted(rows)] for suite,rows in required.items()}
            suite={"sourceSha":"a"*40,"sourceTree":"b"*40,"sourceRun":"31","conclusion":"passed","steps":[{"name":n,"conclusion":"passed"} for n in logs]}
            def validate(ls,summary):
                raw=b'{"actual":"renderer"}'; buf=io.BytesIO()
                with zipfile.ZipFile(buf,"w") as z:
                    z.writestr("renderer-case-evidence.json",raw)
                    z.writestr("browser-suite-result.json",json.dumps(summary))
                    for n,lines in ls.items():z.writestr(n+".log","\n".join(lines))
                archive=buf.getvalue()
                m.validate_archive({"caseId":case,"level":"renderer-e2e","platform":"linux","runId":31,"testedSourceSha":"a"*40,"testedTree":"b"*40,"artifactSha256":hashlib.sha256(archive).hexdigest(),"reportSha256":hashlib.sha256(raw).hexdigest(),"reportText":raw.decode()},archive)
            validate(logs,suite)
            for name,lines in logs.items():
                for bad in [lines[:-1],lines+[lines[0]], [line.replace('"variant":','"forged":') if i==0 else line for i,line in enumerate(lines)]]:
                    with self.assertRaises(AssertionError): validate({**logs,name:bad},suite)
                with self.assertRaises(AssertionError):validate({k:v for k,v in logs.items() if k!=name},suite)
            with self.assertRaises(AssertionError):validate(logs,{**suite,"sourceTree":"c"*40})
            with self.assertRaises(AssertionError):validate(logs,{**suite,"steps":[{**step,"conclusion":"failure"} for step in suite["steps"]]})
        self.assertIsNotNone(m.contract_policy({"caseId":"GE-MY-001","level":"contract","platform":"linux"}))
        self.assertIsNone(m.renderer_policy({"caseId":"GE-MR-005","level":"renderer-e2e","platform":"linux"}))
        self.assertIsNone(m.contract_policy({"caseId":"GE-MR-005","level":"contract","platform":"linux"}))
        self.assertIsNotNone(m.contract_policy({"caseId":"GE-MR-003","level":"contract","platform":"linux"}))


    def test_work_contract_admission_requires_fixed_named_raw_tests_not_summary_only(self):
        required_by_case = {**m.WORK_CONTRACT_POLICY, **m._mr_metadata_policy.MR_METADATA_CONTRACT_POLICY}
        for case, expected in required_by_case.items():
            files=[{"name":"/fixture/"+p,"assertionResults":[{"title":t,"status":"passed"} for pp,t in sorted(expected) if pp==p]} for p in sorted({p for p,t in expected})]
            def validate(rows,failed=0,pending=0):
                raw=json.dumps({"numTotalTests":len(expected),"numPassedTests":len(expected),"numFailedTests":failed,"numPendingTests":pending,"testResults":rows}).encode()
                report=json.dumps({"reportSha256":hashlib.sha256(raw).hexdigest()}).encode();buf=io.BytesIO()
                with zipfile.ZipFile(buf,"w") as z:
                    z.writestr("contract-case-evidence.json",report);z.writestr("vitest-report.json",raw)
                archive=buf.getvalue()
                m.validate_archive({"caseId":case,"level":"contract","platform":"linux","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()},archive)
            validate(files)
            first=files[0]["assertionResults"]
            for bad in [first[:-1],first+[first[0]],[{**first[0],"status":"failed"}]+first[1:]]:
                with self.assertRaises(AssertionError):validate([{**files[0],"assertionResults":bad}]+files[1:])
            with self.assertRaises(AssertionError):validate(files,pending=1)
            with self.assertRaises(AssertionError):validate([{**files[0],"name":"/wrong.tsx"}]+files[1:])
        self.assertIsNotNone(m.contract_policy({"caseId":"GE-MR-002","level":"contract","platform":"linux"}))

    def test_clipboard_backend_raw_roles_and_link_tests_require_exact_same_source(self):
        src,tree,base,bt="a"*40,"b"*40,"c"*40,"d"*40
        parent={"caseId":"GE-MY-006","runId":10,"jobId":11,"artifactId":12,"testedSourceSha":src,"testedTree":tree,"baselineSha":base,"baselineTree":bt}
        names=sorted(m.CLIPBOARD_MR_BACKEND)
        result="test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
        lines=[f"test {n} ... ok" for n in names]
        def bind(log,patch=None):
            rawlog="\n".join(log).encode()
            report={"schemaVersion":1,"platform":"linux","layer":"backend-contract","exitCode":0,"outcome":"subchecks-passed","githubRunId":"10","sourceSha":src,"sourceTree":tree,"sourceIdentity":{"sourceSha":src,"sourceTree":tree,"baselineSha":base,"baselineTree":bt,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[]},"logSha256":hashlib.sha256(rawlog).hexdigest(),"summaries":[{"outcome":"ok","passed":2,"failed":0,"ignored":0,"measured":0,"filtered":0}],"cases":[{"id":"GE-MY-006","assertions":[{"name":n,"result":"passed"} for n in names]}]}
            if patch:report.update(patch)
            raw=json.dumps(report).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("backend-contract-evidence.json",raw);z.writestr("backend-contract.log",rawlog)
            archive=buf.getvalue()
            return {**parent,"backendProof":{"runId":10,"attempt":1,"jobId":15,"artifactId":16,"jobConclusion":"success","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportText":raw.decode(),"reportSha256":hashlib.sha256(raw).hexdigest()}},archive
        m.validate_watched_backend_archive(*bind(lines+[result]))
        for bad in [lines[:-1]+[result],lines+[lines[0],result],lines[:-1]+[lines[-1].replace("ok","ignored"),result],lines+[result.replace("0 filtered out","1 filtered out")]]:
            with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(bad))
        for patch in [{"sourceTree":bt},{"githubRunId":"99"},{"cases":[{"id":"GE-MY-005","assertions":[{"name":n,"result":"passed"} for n in names]}]}]:
            with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(lines+[result],patch))

    def test_browser_handoff_contract_needs_exact_same_source_raw_native_authorization(self):
        src,tree,base,bt="a"*40,"b"*40,"c"*40,"d"*40
        parent={"caseId":"GE-INT-002","level":"contract","runId":10,"jobId":11,"artifactId":12,"testedSourceSha":src,"testedTree":tree,"baselineSha":base,"baselineTree":bt}
        names=sorted(m.BROWSER_HANDOFF_BACKEND)
        self.assertEqual(len(names),9)
        self.assertEqual(m.backend_tests(parent),set(names))
        js_names=json.loads(subprocess.check_output(["node","--input-type=module","-e",'import {BACKEND_CHECKS} from "./e2e-backend-contract.mjs";console.log(JSON.stringify(BACKEND_CHECKS["GE-INT-002"]));'],cwd=pathlib.Path(__file__).parent,text=True))
        self.assertCountEqual(js_names,names)
        result="test result: ok. 9 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
        lines=[f"test {n} ... ok" for n in names]
        def bind(log,patch=None):
            rawlog="\n".join(log).encode()
            report={"schemaVersion":1,"platform":"linux","layer":"backend-contract","exitCode":0,"outcome":"subchecks-passed","githubRunId":"10","sourceSha":src,"sourceTree":tree,"sourceIdentity":{"sourceSha":src,"sourceTree":tree,"baselineSha":base,"baselineTree":bt,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[]},"logSha256":hashlib.sha256(rawlog).hexdigest(),"summaries":[{"outcome":"ok","passed":9,"failed":0,"ignored":0,"measured":0,"filtered":0}],"cases":[{"id":"GE-INT-002","assertions":[{"name":n,"result":"passed"} for n in names]}]}
            if patch:report.update(patch)
            raw=json.dumps(report).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("backend-contract-evidence.json",raw);z.writestr("backend-contract.log",rawlog)
            archive=buf.getvalue()
            return {**parent,"backendProof":{"runId":10,"attempt":1,"jobId":15,"artifactId":16,"jobConclusion":"success","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportText":raw.decode(),"reportSha256":hashlib.sha256(raw).hexdigest()}},archive
        m.validate_watched_backend_archive(*bind(lines+[result]))
        for name in names:
            check=f"test {name} ... ok"
            for bad in ([x for x in lines if x!=check]+[result],lines+[check,result],[x.replace(check,check.replace("ok","ignored")) for x in lines]+[result]):
                with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(bad))
        for patch in [{"sourceTree":bt},{"githubRunId":"99"},{"cases":[]},{"outcome":"failed"}]:
            with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(lines+[result],patch))
        with self.assertRaises(AssertionError):m.backend_tests(dict(parent,level="renderer-e2e"))


    def test_mr_failure_contract_needs_exact_same_source_raw_native_status_partial_identity(self):
        src,tree,base,bt="a"*40,"b"*40,"c"*40,"d"*40
        parent={"caseId":"GE-MR-009","level":"contract","platform":"linux","attempt":1,"runId":10,"jobId":11,"artifactId":12,"testedSourceSha":src,"testedTree":tree,"baselineSha":base,"baselineTree":bt}
        names=sorted(m.MR_FAILURE_BACKEND)
        self.assertEqual(len(names),3)
        self.assertEqual(m.backend_tests(parent),set(names))
        js_names=json.loads(subprocess.check_output(["node","--input-type=module","-e",'import {BACKEND_CHECKS} from "./e2e-backend-contract.mjs";console.log(JSON.stringify(BACKEND_CHECKS["GE-MR-009"]));'],cwd=pathlib.Path(__file__).parent,text=True))
        self.assertCountEqual(js_names,names)
        result="test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
        lines=[f"test {n} ... ok" for n in names]
        def bind(log,patch=None):
            rawlog="\n".join(log).encode()
            report={"schemaVersion":1,"platform":"linux","layer":"backend-contract","exitCode":0,"outcome":"subchecks-passed","githubRunId":"10","sourceSha":src,"sourceTree":tree,"sourceIdentity":{"sourceSha":src,"sourceTree":tree,"baselineSha":base,"baselineTree":bt,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[]},"logSha256":hashlib.sha256(rawlog).hexdigest(),"summaries":[{"outcome":"ok","passed":3,"failed":0,"ignored":0,"measured":0,"filtered":0}],"cases":[{"id":"GE-MR-009","assertions":[{"name":n,"result":"passed"} for n in names]}]}
            if patch:report.update(patch)
            raw=json.dumps(report).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("backend-contract-evidence.json",raw);z.writestr("backend-contract.log",rawlog)
            archive=buf.getvalue()
            return {**parent,"backendProof":{"runId":10,"attempt":1,"jobId":15,"artifactId":16,"jobConclusion":"success","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportText":raw.decode(),"reportSha256":hashlib.sha256(raw).hexdigest()}},archive
        m.validate_watched_backend_archive(*bind(lines+[result]))
        for name in names:
            check=f"test {name} ... ok"
            for bad in ([x for x in lines if x!=check]+[result],lines+[check,result],[x.replace(check,check.replace("ok","ignored")) for x in lines]+[result]):
                with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(bad))
        for patch in [{"sourceTree":bt},{"githubRunId":"99"},{"cases":[]},{"outcome":"failed"}]:
            with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(lines+[result],patch))
        with self.assertRaises(AssertionError):m.backend_tests(dict(parent,level="renderer-e2e"))


    def test_tools_contract_needs_exact_same_source_raw_native_authorization(self):
        src,tree,base,bt="a"*40,"b"*40,"c"*40,"d"*40
        parent={"caseId":"GE-INT-003","level":"contract","runId":10,"jobId":11,"artifactId":12,"testedSourceSha":src,"testedTree":tree,"baselineSha":base,"baselineTree":bt}
        names=sorted(m.TOOLS_BACKEND)
        self.assertEqual(len(names),17)
        self.assertEqual(m.backend_tests(parent),set(names))
        js_names=json.loads(subprocess.check_output(["node","--input-type=module","-e",'import {BACKEND_CHECKS} from "./e2e-backend-contract.mjs";console.log(JSON.stringify(BACKEND_CHECKS["GE-INT-003"]));'],cwd=pathlib.Path(__file__).parent,text=True))
        self.assertCountEqual(js_names,names)
        result="test result: ok. 17 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
        lines=[f"test {n} ... ok" for n in names]
        def bind(log,patch=None):
            rawlog="\n".join(log).encode()
            report={"schemaVersion":1,"platform":"linux","layer":"backend-contract","exitCode":0,"outcome":"subchecks-passed","githubRunId":"10","sourceSha":src,"sourceTree":tree,"sourceIdentity":{"sourceSha":src,"sourceTree":tree,"baselineSha":base,"baselineTree":bt,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[]},"logSha256":hashlib.sha256(rawlog).hexdigest(),"summaries":[{"outcome":"ok","passed":17,"failed":0,"ignored":0,"measured":0,"filtered":0}],"cases":[{"id":"GE-INT-003","assertions":[{"name":n,"result":"passed"} for n in names]}]}
            if patch:report.update(patch)
            raw=json.dumps(report).encode();buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("backend-contract-evidence.json",raw);z.writestr("backend-contract.log",rawlog)
            archive=buf.getvalue()
            return {**parent,"backendProof":{"runId":10,"attempt":1,"jobId":15,"artifactId":16,"jobConclusion":"success","artifactSha256":hashlib.sha256(archive).hexdigest(),"reportText":raw.decode(),"reportSha256":hashlib.sha256(raw).hexdigest()}},archive
        m.validate_watched_backend_archive(*bind(lines+[result]))
        for name in names:
            check=f"test {name} ... ok"
            for bad in ([x for x in lines if x!=check]+[result],lines+[check,result],[x.replace(check,check.replace("ok","ignored")) for x in lines]+[result]):
                with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(bad))
        for patch in [{"sourceTree":bt},{"githubRunId":"99"},{"cases":[]},{"outcome":"failed"}]:
            with self.assertRaises(AssertionError):m.validate_watched_backend_archive(*bind(lines+[result],patch))
        with self.assertRaises(AssertionError):m.backend_tests(dict(parent,level="renderer-e2e"))



if __name__=="__main__":
    unittest.main()
