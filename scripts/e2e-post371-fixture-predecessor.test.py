"""Offline strict guard negatives; actual prior evidence is checked live in caller."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('p371',HERE/'e2e-post371-fixture-predecessor.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class RemoteGuard(unittest.TestCase):
    def setUp(self):
        repo={'id':m.RID,'full_name':m.REPO}
        pr={'number':371,'base':{'ref':'master','sha':m.OLD_BASE,'repo':repo},'head':{'ref':m.OLD_BRANCH,'sha':m.OLD_HEAD,'repo':repo},'state':'closed','merged':True,'merge_commit_sha':m.BASE}
        run={'id':m.RUN,'run_attempt':1,'head_sha':m.OLD_HEAD,'head_branch':m.OLD_BRANCH,'event':'pull_request','path':m.WF+'@refs/pull/371/merge','repository':repo,'head_repository':repo,'status':'completed','conclusion':'success'}
        commits={s:{'sha':s,'tree':{'sha':m.TREE},'parents':[{'sha':q} for q in parents]} for s,parents in [(m.BASE,[m.OLD_BASE]),(m.OLD_SOURCE,[m.OLD_BASE,m.OLD_HEAD]),(m.OLD_HEAD,[m.OLD_BASE])]}
        self.data={'pulls/371':pr,f'actions/runs/{m.RUN}':run,**{'git/commits/'+s:c for s,c in commits.items()}}
        self.jobs=[dict(name=n,id=i,head_sha=m.OLD_HEAD,run_id=m.RUN,run_attempt=1,status='completed',conclusion='success') for n,i in m.JOBS.items()]
        self.jobs[-1].update(labels=['macos-26-intel'],runner_group_name='GitHub Actions',runner_name='GitHub Actions 1',steps=[{'name':'Compile and test the native DMG URL allowlist','number':8,'status':'completed','conclusion':'success'},{'name':'Download, verify, quarantine and mount a real DMG without Apple credentials','number':9,'status':'completed','conclusion':'success'}])
        self.logs=[];self.old=m.verify_log
        # Deliberately stub only log replay; bound raw-log parser runs separately
        # and production verify_remote never uses this stub.
        m.verify_log=lambda b,p:{'mockGuardOnly':True}
    def tearDown(self): m.verify_log=self.old
    def request(self,e): return json.dumps(self.data[e]).encode()
    def listed(self,get,e,k): self.assertEqual(e,f'actions/runs/{m.RUN}/attempts/1/jobs');self.assertEqual(k,'jobs');return self.jobs
    def validate(self,j,n,c,success):
        self.assertEqual((j['name'],j['run_id'],j['run_attempt'],j['status'],j['conclusion']),(n,m.RUN,1,'completed','success'))
        self.assertTrue(success)
    def raw(self,e): self.logs.append(e);self.assertEqual(e,f'actions/jobs/{m.JOB}/logs');return b'guard-only'
    def go(self): return m.verify_remote(self.request,self.request,self.listed,self.validate,self.raw,object())
    def test_exact_scope(self):
        r=self.go();self.assertEqual(r['authenticatedPredecessor']['job'],m.JOB);self.assertEqual(len(self.logs),1)
    def test_wrong_merge_and_head_tree_refuse_before_logs(self):
        self.data['pulls/371']['merge_commit_sha']='0'*40
        with self.assertRaises(ValueError):self.go()
        self.assertEqual(self.logs,[])
        self.data['pulls/371']['merge_commit_sha']=m.BASE
        self.data['git/commits/'+m.OLD_HEAD]['tree']['sha']='0'*40
        with self.assertRaises(ValueError):self.go()
        self.assertEqual(self.logs,[])
    def test_wrong_job_step_or_runner_refuses_before_logs(self):
        self.jobs[-1]['steps'][1]['conclusion']='skipped'
        with self.assertRaises(ValueError):self.go()
        self.jobs[-1]['steps'][1]['conclusion']='success'
        self.jobs[-1]['labels']=['macos-26']
        with self.assertRaises(ValueError):self.go()
        self.assertEqual(self.logs,[])
    def test_wrong_job_id_and_duplicate_refuse(self):
        self.jobs[0]['id']+=1
        with self.assertRaises(ValueError):self.go()
        self.jobs[0]['id']-=1;self.jobs.append(copy.deepcopy(self.jobs[0]))
        with self.assertRaises(ValueError):self.go()
        self.assertEqual(self.logs,[])

if __name__=='__main__':unittest.main()
