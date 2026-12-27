"""Anti-false-pass guards for historical candidate-only auditor (not E2E)."""
import copy, hashlib, importlib.util, io, json, unittest, zipfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('historical_scope',Path(__file__).with_name('e2e-historical-scope-audit.py'))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class GuardTests(unittest.TestCase):
    def job(self):
        return {'id':11,'name':'exact','run_id':p.RUN,'run_attempt':1,'head_sha':p.HEAD,'status':'completed','conclusion':'success','started_at':'2026-12-27T13:00:00Z','completed_at':'2026-12-27T13:01:00Z','steps':[{'name':'actual native test','status':'completed','conclusion':'success'}]}
    def artifact(self):
        return {'id':22,'name':'exact artifact','expired':False,'workflow_run':{'id':p.RUN,'head_sha':p.HEAD,'repository_id':p.REPO_ID,'head_repository_id':p.REPO_ID},'size_in_bytes':100,'digest':'sha256:'+'a'*64}
    def rows(self):
        rows=[{'id':i,'name':n,'result':'passed','details':{}} for i,n in p.CHECKS['worktree-follow']]
        rows[4]['details']={'syntheticHookPayload':True,'noProviderClaim':True,'files':['e2e-follow-a.txt','e2e-follow-b.txt']}
        rows[5]['details']={'pendingToReported':True,'syntheticHookPayload':True,'noTrayClaim':True}
        rows[6]['details']={'paused':'e2e-follow-c.txt','resumed':'e2e-follow-d.txt','syntheticHookPayload':True}
        rows[7]['details']={'disabled':'e2e-follow-e.txt','reconnected':'e2e-follow-f.txt','syntheticHookPayload':True,'trayFilterNotClaimed':True}
        return rows
    def test_scope_is_exact_eight_not_partial_or_old(self):
        self.assertEqual(set(p.CASES),{'GE-APP-001','GE-REP-001','GE-GIT-002','GE-GIT-003','GE-GIT-004','GE-WT-001','GE-WT-002','GE-WT-003'})
        self.assertEqual(set(s for v in p.CASES.values() for s in v),set(p.PIN))
        self.assertEqual(len(p.PIN),11)
        self.assertNotIn('GE-GIT-001',p.CASES)
        self.assertNotIn('GE-SEC-001',p.CASES)
    def test_actual_job_fixed_fields(self):
        self.assertEqual(p.exact_job([self.job()],11,'exact',p.RUN,p.HEAD,('actual native test',))['id'],11)
    def test_job_wrong_head_attempt_run_status_conclusion(self):
        for k,v in {'head_sha':'b'*40,'run_attempt':2,'run_id':5,'status':'in_progress','conclusion':'failure','id':12}.items():
            j=self.job();j[k]=v
            with self.subTest(k=k),self.assertRaises(ValueError):p.exact_job([j],11,'exact',p.RUN,p.HEAD,('actual native test',))
    def test_step_missing_failed_or_skipped(self):
        for conclusion in ('failure','skipped',None):
            j=self.job();j['steps'][0]['conclusion']=conclusion
            with self.subTest(conclusion=conclusion),self.assertRaises(ValueError):p.exact_job([j],11,'exact',p.RUN,p.HEAD,('actual native test',))
        j=self.job();j['steps']=[]
        with self.assertRaises(ValueError):p.exact_job([j],11,'exact',p.RUN,p.HEAD,('actual native test',))
    def test_duplicate_job(self):
        with self.assertRaises(ValueError):p.exact_job([self.job(),self.job()],11,'exact',p.RUN,p.HEAD)
    def test_exact_artifact(self):
        a=self.artifact()
        self.assertEqual(p.exact_artifact(lambda _:json.dumps(a).encode(),[a],p.RUN,p.HEAD,22,a['name'],100,'a'*64)['artifactId'],22)
    def test_artifact_mismatch_and_foreign_repo(self):
        a=self.artifact()
        for key,value in [('digest','sha256:'+'b'*64),('expired',True),('size_in_bytes',99),('id',23)]:
            direct=copy.deepcopy(a);direct[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):p.exact_artifact(lambda _:json.dumps(direct).encode(),[a],p.RUN,p.HEAD,22,a['name'],100,'a'*64)
        direct=copy.deepcopy(a);direct['workflow_run']['head_repository_id']=1
        with self.assertRaises(ValueError):p.exact_artifact(lambda _:json.dumps(direct).encode(),[a],p.RUN,p.HEAD,22,a['name'],100,'a'*64)
    def test_duplicate_artifact(self):
        a=self.artifact()
        with self.assertRaises(ValueError):p.exact_artifact(lambda _:json.dumps(a).encode(),[a,a],p.RUN,p.HEAD,22,a['name'],100,'a'*64)
    def test_marker_synthetic_structure_not_admission(self):
        p.verify_rows('worktree-follow',self.rows())
    def test_marker_missing_duplicate_wrong_case_wrong_order_fail(self):
        rows=self.rows()
        for bad in (rows[:-1], [*rows,rows[0]], list(reversed(rows))):
            with self.assertRaises(ValueError):p.verify_rows('worktree-follow',bad)
        for key,value in [('id','GE-SEC-001'),('result','failed'),('name','synthetic passed')]:
            bad=copy.deepcopy(rows);bad[4][key]=value
            with self.assertRaises(ValueError):p.verify_rows('worktree-follow',bad)
    def test_partial_scope_protection(self):
        for k,v in [('syntheticHookPayload',False),('noProviderClaim',False),('files',['e2e-follow-b.txt','e2e-follow-a.txt'])]:
            rows=self.rows();rows[4]['details'][k]=v
            with self.assertRaises(ValueError):p.verify_rows('worktree-follow',rows)
    def test_no_unreviewed_case(self):
        with self.assertRaises(KeyError):p.verify_raw('security-preview',b'',{})
    def test_archive_wrong_pin_before_json(self):
        with self.assertRaises(ValueError):p.verify_raw('core',b'forged',{})
    def test_zip_traversal_and_duplicate(self):
        for entries in ([('../escape','x')],[('data','a'),('data','b')]):
            s=io.BytesIO()
            with zipfile.ZipFile(s,'w') as z:
                for name,data in entries:z.writestr(name,data)
            b=s.getvalue()
            with self.assertRaises(ValueError):p.open_zip(b,len(b),hashlib.sha256(b).hexdigest())
    def test_duplicate_json_rejected(self):
        with self.assertRaises(ValueError):p.parse(b'{"source":"x","source":"y"}')
    def test_upload_log_wrong_or_missing_digest(self):
        good=('SHA256 digest of uploaded artifact is '+'a'*64+'\nArtifact exact artifact successfully finalized. Artifact ID 22\n').encode()
        p.upload_log(lambda _:good,11,'exact artifact','a'*64,22)
        for bad in (good.replace(b'22',b'23'),good.replace(b'a'*64,b'b'*64),good+good,b''):
            with self.assertRaises(ValueError):p.upload_log(lambda _:bad,11,'exact artifact','a'*64,22)
if __name__=='__main__':unittest.main()
