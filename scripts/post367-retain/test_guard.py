import copy,json,unittest
import prior as p,scope as s,dmg
class Guard(unittest.TestCase):
    def fixture_pin(self):
        return dict(schema=1,base='a'*40,coreTree=s.UNION,priorSource=p.SOURCE,priorRun=p.RUN,workflowHashes={k:'a'*64 for k in s.BASE_WF},moduleHashes={k:'b'*64 for k in s.MODULES},dmgProof=None)
    def test_unfinalized_pin(self):
        good=self.fixture_pin();s.pin_shape(good)
        for base in (None,p.HEAD,p.BASE366,p.SOURCE,'0'*40):
            q={**good,'base':base}
            with self.assertRaises(ValueError):s.pin_shape(q)
    def test_workflow_hashes(self):
        good=''.join("          echo '%s  %s' | sha256sum -c\n"%('a'*64,n) for n in sorted(s.MODULES|{s.PIN})).encode()
        self.assertEqual(s.norm(good),good.replace(b'a'*64,b'0'*64))
        for b in (good+good,good.splitlines()[0],good.replace(b'sha256sum -c',b'true')):
            with self.assertRaises(ValueError):s.norm(b)
    def test_prior_exact_run_and_receipt(self):
        repo={'id':p.RID,'full_name':p.REPO};run=dict(id=p.RUN,run_attempt=1,head_sha=p.HEAD,head_branch=p.OLD_BRANCH,event='pull_request',path='.github/workflows/e2e-regression.yml',repository=repo,head_repository=repo,status='completed',conclusion='success')
        p.verify_run(run)
        for mutate in (lambda d:d.update(conclusion='failure'),lambda d:d.update(run_attempt=2),lambda d:d.update(head_sha='f'*40)):
            q=copy.deepcopy(run);mutate(q)
            with self.assertRaises(ValueError):p.verify_run(q)
        historic=dict(freshPackageRun=False,freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False,stableUpdaterContinuity=False)
        current=dict(currentSource=p.SOURCE,currentTree=p.TREE,currentBase=p.BASE366,currentHead=p.HEAD,currentPr=367,currentRun=str(p.RUN),currentAttempt='1',currentJob='proof_scope',currentWorkflowRef=p.REPO+'/.github/workflows/e2e-regression.yml@refs/pull/367/merge')
        p.verify_receipt({**historic,**current},historic)
        for bad in ({**current,'currentSource':'f'*40},{**current,'nativeCredit':True},{**current,'currentAttempt':'2'}):
            with self.assertRaises(ValueError):p.verify_receipt({**historic,**bad},historic)
    def test_original_job_ids_not_copied(self):
        class API:
            @staticmethod
            def validate_job(j,n,c,success):p.req(j['run_attempt']==c['attempt'] and j['run_id']==c['run'] and j['status']=='completed' and j['conclusion']=='success','wrong job')
            @staticmethod
            def exact_one(rows,n,_):
                hit=[r for r in rows if r['name']==n];p.req(len(hit)==1,'wrong step');return hit[0]
        jobs=[dict(id=i,name=n,run_id=p.RUN,run_attempt=1,status='completed',conclusion='success' if n in p.EXECUTED else 'skipped',steps=[dict(name=x,status='completed',conclusion='success') for x in ('Authenticate exact retained #366 predecessor (regression)','Require exact #366 retained proof without new test credit (regression)')]) for n,i in {**p.EXECUTED,**p.SKIPPED}.items()]
        p.verify_jobs(API(),jobs)
        for change in (lambda j:j[0].update(id=1),lambda j:j[0].update(run_attempt=2),lambda j:j[-1].update(conclusion='success'),lambda j:j[2]['steps'][0].update(conclusion='skipped')):
            q=copy.deepcopy(jobs);change(q)
            with self.assertRaises(ValueError):p.verify_jobs(API(),q)
    def test_dmg_log_absence_duplicate_and_order(self):
        rows=['setup']*120+[dmg.PREFIX+n+' ... ok' for n in dmg.ALLOWLIST]+[dmg.PREFIX+dmg.ACTUAL+' ... ignored, requires disposable signed DMG, key and local HTTPS fixture from Actions','test result: ok. 5 passed; 0 failed; 1 ignored; 0 measured; 42 filtered out; finished in 0.01s','hdiutil: verify: checksum of "/tmp/GitDesktop-Preview-macos-universal.dmg" is VALID','hdiutil: verify: checksum of "/tmp/GitDesktop-Preview-XYZ.dmg" is VALID','/dev/disk22 \tGUID_partition_scheme \t','/dev/disk23s1 \t41504653-0000-11AA-AA11-0030654\t/private/var/folders/test/mount','"disk22" ejected.',dmg.PREFIX+dmg.ACTUAL+' ... ok','test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 42 filtered out; finished in 0.01s']
        def raw(r):return ('\n'.join('2026-12-28T22:30:00.000Z '+x for x in r)+'\n').encode()
        proof=dmg.verify_log(raw(rows));self.assertFalse(proof['freshDmgFixtureRun']);self.assertFalse(proof['releaseVerified'])
        for i in range(120,len(rows)):
            with self.assertRaises(ValueError):dmg.verify_log(raw(rows[:i]+rows[i+1:]))
        with self.assertRaises(ValueError):dmg.verify_log(raw(rows+rows[-2:]))
        bad=rows.copy();bad[-3],bad[-2]=bad[-2],bad[-3]
        with self.assertRaises(ValueError):dmg.verify_log(raw(bad))
    def test_original_DMG_checkout_and_commands(self):
        lines=['setup']*120+[f"[command]/usr/local/bin/git fetch origin +{p.SOURCE}:refs/remotes/pull/367/merge",f"HEAD is now at {p.SOURCE[:7]} Merge {p.HEAD} into {p.BASE366}","[command]/usr/local/bin/git log -1 --format=%H",p.SOURCE,"cargo test --locked --manifest-path src-tauri/Cargo.toml preview_update::macos::tests","bash .github/scripts/check-preview-macos-dmg.sh"]
        def raw(r):return ('\n'.join('2026-12-28T23:25:00.000Z '+x for x in r)+'\n').encode()
        self.assertEqual(dmg.verify_checkout(raw(lines))['priorCheckoutSha'],p.SOURCE)
        for i in range(120,len(lines)):
            wrong=lines.copy();wrong[i]='wrong source or command'
            with self.assertRaises(ValueError):dmg.verify_checkout(raw(wrong))
    def test_actual_current_run_identity(self):
        self.assertEqual(s.run_identity(dict(GITHUB_RUN_ID=str(p.RUN+1),GITHUB_RUN_ATTEMPT='1')),(str(p.RUN+1),'1'))
        for run,attempt in [('','1'),(str(p.RUN),'1'),(str(p.RUN+1),'0')]:
            with self.assertRaises(ValueError):s.run_identity(dict(GITHUB_RUN_ID=run,GITHUB_RUN_ATTEMPT=attempt))
if __name__=='__main__':unittest.main()
