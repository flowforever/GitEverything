"""Offline negative tests for exact retained #369 DMG fixture; no native execution."""
import copy, hashlib, importlib.util, json, pathlib, unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location('retained369',ROOT/'scripts/e2e-post369-retained-dmg.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class Tests(unittest.TestCase):
    def raw(self):
        m=p.parser(ROOT)
        rows=['[command]git fetch +'+p.OLD_SOURCE+':refs/remotes/pull/369/merge',f'HEAD is now at {p.OLD_SOURCE[:7]} Merge {p.OLD_HEAD} into {p.OLD_BASE}','[command]git log -1 --format=%H',p.OLD_SOURCE,'cargo test --locked --manifest-path src-tauri/Cargo.toml preview_update::macos::tests']
        rows += [m.PREFIX+n+' ... ok' for n in m.ALLOWLIST]
        rows += [m.PREFIX+m.ACTUAL+' ... ignored, requires disposable signed DMG, key and local HTTPS fixture from Actions','test result: ok. 5 passed; 0 failed; 1 ignored; 0 measured; 1 filtered out; finished in 0.00s','bash .github/scripts/check-preview-macos-dmg.sh','hdiutil: verify: checksum of "/tmp/GitDesktop-Preview-macos-universal.dmg" is VALID','hdiutil: verify: checksum of "/tmp/GitDesktop-Preview-AbCd12.dmg" is VALID','/dev/disk4 GUID_partition_scheme','/dev/disk5s1 41504653-0000-11AA-AA11-0030654 /private/var/folders/example','"disk4" ejected.',m.PREFIX+m.ACTUAL+' ... ok','test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in 0.01s']
        rows+=['synthetic boring log filler']*110
        return m,(''.join('2026-12-29T00:00:00.0000000Z '+x+'\n' for x in rows)).encode()
    def test_exact_log_and_semantic_negatives(self):
        m,raw=self.raw()
        with patch.multiple(p,LOG_SHA=hashlib.sha256(raw).hexdigest(),LOG_BYTES=len(raw)):
            good=p.verify_log(raw,m)
            self.assertEqual(good['allowlistCount'],5);self.assertEqual(good['fixtureCount'],1)
            self.assertTrue(good['actualReadOnlyMountAndDetach'])
            self.assertTrue(all(good[k] is False for k in ('freshDmgFixtureRun','releaseVerified','caseAdmitted','nativeCredit')))
            with self.assertRaises(ValueError):p.verify_log(raw+b'changed',m)
        for before,after in ((b'GUID_partition_scheme',b'wrong'),(b'ejected.',b'not ejected.'),(p.OLD_SOURCE.encode(),b'0'*40),(b'5 passed; 0 failed',b'4 passed; 1 failed')):
            bad=raw.replace(before,after,1)
            with patch.multiple(p,LOG_SHA=hashlib.sha256(bad).hexdigest(),LOG_BYTES=len(bad)):
                with self.assertRaises(ValueError):p.verify_log(bad,m)
    def test_prior_live_metadata_fail_closed(self):
        pr={'number':369,'state':'closed','merged':True,'merge_commit_sha':p.BASE,'head':{'sha':p.OLD_HEAD,'ref':p.OLD_BRANCH,'repo':{'id':p.RID,'full_name':p.REPO}},'base':{'sha':p.OLD_BASE,'ref':'master','repo':{'id':p.RID,'full_name':p.REPO}}}
        commits={ref:{'sha':ref,'tree':{'sha':p.TREE},'parents':[{'sha':x} for x in parents]} for ref,parents in ((p.BASE,[p.OLD_BASE]),(p.OLD_SOURCE,[p.OLD_BASE,p.OLD_HEAD]),(p.OLD_HEAD,[p.OLD_BASE]))}
        run={'id':p.RUN,'run_attempt':1,'head_sha':p.OLD_HEAD,'head_branch':p.OLD_BRANCH,'event':'pull_request','path':p.WF,'repository':{'id':p.RID},'head_repository':{'id':p.RID},'status':'completed','conclusion':'success'}
        jobs=[{'id':i,'name':n,'head_sha':p.OLD_HEAD,'run_id':p.RUN,'run_attempt':1,'status':'completed','conclusion':'success','started_at':'2026-12-29T00:00:00Z','completed_at':'2026-12-29T00:01:00Z'} for n,i in p.JOBS.items()]
        fixture=next(x for x in jobs if x['id']==p.JOB);fixture.update(labels=['macos-26-intel'],runner_group_name='GitHub Actions',runner_name='GitHub Actions 1',steps=[{'name':n,'number':i,'status':'completed','conclusion':'success'} for n,i in (('Compile and test the native DMG URL allowlist',8),('Download, verify, quarantine and mount a real DMG without Apple credentials',9))])
        f=p.module('exact_historical_http_test',ROOT/'scripts/e2e-historical-proof-primitives.py')
        def replay(pr,commits,run,jobs):
            def get(e):return json.dumps(run if e.startswith('actions/runs/') else commits[e.split('/')[-1]]).encode()
            with patch.object(p,'verify_log',return_value={'caseAdmitted':False}):
                return p.verify_remote(lambda e:json.dumps(pr).encode(),get,lambda *_:jobs,f.validate_job,lambda *a:b'raw',None)
        self.assertFalse(replay(pr,commits,run,jobs)['caseAdmitted'])
        for what in ('wrong-pr','wrong-parent','wrong-tree','wrong-attempt','failed-job','foreign-run','wrong-os','failed-step','missing-job'):
            a,b,c,d=copy.deepcopy((pr,commits,run,jobs));j=next(x for x in d if x['id']==p.JOB)
            if what=='wrong-pr':a['merged']=False
            elif what=='wrong-parent':b[p.OLD_SOURCE]['parents'].pop()
            elif what=='wrong-tree':b[p.BASE]['tree']['sha']='0'*40
            elif what=='wrong-attempt':c['run_attempt']=2
            elif what=='failed-job':j['conclusion']='failure'
            elif what=='foreign-run':c['repository']['id']=1
            elif what=='wrong-os':j['labels']=['ubuntu-24.04']
            elif what=='failed-step':j['steps'][1]['conclusion']='failure'
            elif what=='missing-job':d.pop()
            with self.subTest(what=what),self.assertRaises(ValueError):replay(a,b,c,d)
    def test_fixture_change_rejected(self):
        from types import SimpleNamespace
        old=b'old guard\n  signed-macos-dmg-fixture:\n    exact job\n'
        new=b'new guard\n  signed-macos-dmg-fixture:\n    exact job\n'
        scope=SimpleNamespace(git=lambda root,*args:old if args[-1].startswith(p.BASE) else new)
        with patch.object(p.subprocess,'run',return_value=SimpleNamespace(returncode=0)):p.fixture_equivalence(ROOT,scope,'current')
        for wrong in (b'changed job',b'new guard\n  signed-macos-dmg-fixture:\n    different job\n'):
            scope=SimpleNamespace(git=lambda root,*args:old if args[-1].startswith(p.BASE) else wrong)
            with self.assertRaises(ValueError):p.fixture_equivalence(ROOT,scope,'current')
        scope=SimpleNamespace(git=lambda root,*args:old if args[-1].startswith(p.BASE) else new)
        with patch.object(p.subprocess,'run',return_value=SimpleNamespace(returncode=1)),self.assertRaises(ValueError):p.fixture_equivalence(ROOT,scope,'current')
if __name__=='__main__':unittest.main(verbosity=2)
