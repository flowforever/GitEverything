import unittest,copy,json,pathlib,re
import guard as g,mixed,scope as s
class Test(unittest.TestCase):
    def test_unfinalized(self):
        for b in (None,g.HEAD,g.PARENT,'0'*40):
            p=dict(schema=1,base=b,coreTree=g.UNION,priorSource=mixed.SOURCE,priorRun=mixed.RUN,workflowHashes={k:'a'*64 for k in s.WF},moduleHashes={k:'a'*64 for k in s.MODULES})
            with self.assertRaises(ValueError):s.pin_shape(p)
    def test_hash_normalization(self):
        good=''.join("          echo '%s  %s' | sha256sum -c\n"%('a'*64,n) for n in sorted(s.MODULES|{s.PIN})).encode()
        self.assertEqual(s.norm(good),good.replace(b'a'*64,b'0'*64))
        for b in (good+good,good.splitlines()[0],good.replace(b'sha256sum -c',b'true')):
            with self.assertRaises(ValueError):s.norm(b)
    def test_mixed_attempt_original_identity(self):
        class API:
            def validate_job(_,j,n,c,success=True):
                g.req(j['name']==n and j['run_attempt']==c['attempt'] and j['run_id']==c['run'] and j['status']=='completed' and j['conclusion']=='success','wrong original receipt')
        b1=[dict(name=n,id=i,run_id=mixed.RUN,run_attempt=1,status='completed',conclusion='cancelled' if n=='packaged-macos' else 'success',steps=[]) for n,i in mixed.ORIGINAL.items()]
        b1.extend(dict(name=n,id=99,run_id=mixed.RUN,run_attempt=1,status='completed',conclusion='skipped') for n in mixed.ROSTER-set(mixed.ORIGINAL))
        b2=[dict(name='packaged-macos',id=mixed.MAC2,run_id=mixed.RUN,run_attempt=2,status='completed',conclusion='success')]
        copied=copy.deepcopy(b2)+[{**j,'id':9,'run_attempt':2} for j in b1 if j['name']!='packaged-macos']
        self.assertEqual(mixed.validate_original_jobs(API(),b1,copied)['packaged-linux']['id'],mixed.ORIGINAL['packaged-linux'])
        for wrong in (lambda a,b:a[0].update(run_attempt=2),lambda a,b:a[0].update(id=9),lambda a,b:b[0].update(id=mixed.ORIGINAL['packaged-macos']),lambda a,b:b[0].update(conclusion='cancelled')):
            a,b=copy.deepcopy(b1),copy.deepcopy(b2);wrong(a,b)
            with self.assertRaises(ValueError):mixed.validate_original_jobs(API(),a,b)
    def test_current_run_identity(self):
        self.assertEqual(s.run_identity(dict(GITHUB_RUN_ID=str(mixed.RUN+1),GITHUB_RUN_ATTEMPT='1')),(str(mixed.RUN+1),'1'))
        for run,attempt in (('', '1'), (str(mixed.RUN),'1'),(str(mixed.RUN+1),'0'),('bogus','1')):
            with self.assertRaises(ValueError):s.run_identity(dict(GITHUB_RUN_ID=run,GITHUB_RUN_ATTEMPT=attempt))
    def test_source_remote_wrong(self):
        repo={'id':g.RID,'full_name':g.REPO};base='c'*40
        pr=dict(number=366,merged=True,state='closed',merge_commit_sha=base,head=dict(sha=g.HEAD,ref='test/e2e-current-mr-wt-diff-maintenance',repo=repo),base=dict(sha=g.PARENT,ref='master',repo=repo))
        def get(sha):return dict(sha=sha,tree=dict(sha=g.TREE),parents=[dict(sha=x) for x in ([g.PARENT] if sha==base else [g.PARENT,g.HEAD])])
        g.verify_remote(base,mixed.SOURCE,pr,get)
        for mutate in (lambda p:p.update(merged=False),lambda p:p.update(merge_commit_sha=g.HEAD),lambda p:p['head'].update(sha='d'*40)):
            wrong=copy.deepcopy(pr);mutate(wrong)
            with self.assertRaises(ValueError):g.verify_remote(base,mixed.SOURCE,wrong,get)
if __name__=='__main__':unittest.main()
