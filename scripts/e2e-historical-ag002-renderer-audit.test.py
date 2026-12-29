import copy
import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location("a",pathlib.Path(__file__).with_name("e2e-historical-ag002-renderer-audit.py"))
a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)

def job(jid,name,outcome):
    steps={"Run python3 -B scripts/e2e-frozen-cr-focused.py":"success"}
    if jid==a.JOB:
        steps.update({"Recheck frozen source after dependency install":"success",
                      "Prepare exact private evidence path on allocated runner":"success",
                      "One frozen fixture graph and parallel real Chromium suites":"failure",
                      "Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9":"success"})
    return {"id":jid,"name":name,"run_id":a.RUN,"run_attempt":1,"head_sha":a.SOURCE,
        "status":"completed","conclusion":outcome,"started_at":"2026-12-29T04:00:00Z",
        "completed_at":"2026-12-29T04:12:00Z",
        "steps":[{"name":k,"status":"completed","conclusion":v} for k,v in steps.items()]}

class ScopeTest(unittest.TestCase):
    def test_exact_manifest(self):
        self.assertEqual(a.proof()["candidateKeys"],[a.KEY])

    def test_job_scope_rejects_wrong_attempt_source_and_global_success_claim(self):
        jobs=[job(a.GUARD_JOB,"frozen_guard","success"),job(a.JOB,"focused_renderer","failure")]
        a.job_check(jobs)
        for key,value in (("conclusion","success"),("run_attempt",2),("head_sha","wrong")):
            changed=copy.deepcopy(jobs);changed[1][key]=value
            with self.assertRaises(ValueError):a.job_check(changed)
        changed=copy.deepcopy(jobs);changed[1]["steps"][-1]["conclusion"]="failure"
        with self.assertRaises(ValueError):a.job_check(changed)
        with self.assertRaises(ValueError):a.job_check(jobs+jobs)

    def test_exact_failed_run_no_cross_source(self):
        run={"id":a.RUN,"event":"workflow_dispatch","run_attempt":1,"head_sha":a.SOURCE,
             "head_branch":a.BRANCH,"path":".github/workflows/e2e-regression.yml",
             "repository":{"id":a.REPO_ID},"head_repository":{"id":a.REPO_ID},
             "status":"completed","conclusion":"failure"}
        commit={"sha":a.SOURCE,"tree":{"sha":a.TREE},"parents":[{"sha":a.PARENT}]}
        a.run_check(run,commit)
        for k,v in (("conclusion","success"),("head_branch","master"),("event","push")):
            with self.assertRaises(ValueError):a.run_check({**run,k:v},commit)
        with self.assertRaises(ValueError):a.run_check(run,{**commit,"tree":{"sha":"wrong"}})

    def test_actual_completed_suite_vs_other_failed_suite(self):
        log=b"agent-remaining-semantic complete candidate subchecks 4/4\nconfig-handoff incomplete 0/1\n"
        a.actual_log(log)
        for changed in (b"",log+log,log.replace(b"4/4",b"3/4"),log.replace(b"incomplete",b"complete")):
            with self.assertRaises(ValueError):a.actual_log(changed)

if __name__=="__main__":unittest.main()
