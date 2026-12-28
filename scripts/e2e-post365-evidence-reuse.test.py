"""Exact reviewed source/recipe/receipt negatives; optional actual prior raw replay."""
import copy,importlib.util,json,os,pathlib,subprocess,unittest
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('post365_reuse',HERE/'e2e-post365-evidence-reuse.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
ROOT=HERE.parent
pair_spec=importlib.util.spec_from_file_location('post365_pair_consumer',HERE/'e2e-packaged-pair.py')
pair_consumer=importlib.util.module_from_spec(pair_spec);pair_spec.loader.exec_module(pair_consumer)
class TestPost365(unittest.TestCase):
    def test_exact_scope_and_roster(self):
        scope=m.load_scope(ROOT);head=m.text('rev-parse','HEAD')
        changed=set(m.git('diff','--name-only','--no-renames','-z',m.BASE,head).decode().split('\0'))-{''}
        self.assertTrue(scope.verify_scope(ROOT,m.BASE,head,changed,True,True))
        for wrong in (changed-{'src/test/agent-observation-scope.test.tsx'},changed|{'src/App.tsx'}):
            with self.assertRaises(ValueError):scope.verify_scope(ROOT,m.BASE,head,wrong,True,True)
        for same,tied in [(False,True),(True,False)]:
            with self.assertRaises(ValueError):scope.verify_scope(ROOT,m.BASE,head,changed,same,tied)
        for path,b in scope.PINS.items():
            wrong={**scope.PINS,path:b.replace('100644','100755',1)}
            with self.assertRaises(ValueError):scope.verify_roster(changed,wrong)
        with self.assertRaises(ValueError):scope.verify_scope(ROOT,'0'*40,head,changed,True,True)
    def test_exact_native_recipe_and_negative(self):
        p=m.pins();prior=m.git('show',m.BASE+':'+m.WORKFLOW).decode();current=m.git('show','HEAD:'+m.WORKFLOW).decode()
        for slot in m.SLOTS:
            a=m.m.native_job_section(prior,slot);b=m.m.native_job_section(current,slot);n=p['native'][slot]
            m.normalize_native_recipe(a,b,n)
            for bad in (b.replace(m.OTHER_BRANCH,b''),b.replace(m.NATIVE_DENY_STEP,b''),b+b'# changed\n'):
                with self.assertRaises(ValueError):m.normalize_native_recipe(a,bad,n)
    def test_fail_closed_workflow_matrix(self):
        s=m.git('show','HEAD:'+m.WORKFLOW).decode();p=m.git('show','HEAD:.github/workflows/push-preview.yml').decode()
        self.assertEqual(s.count('Require exact no-native-build receipt for current MR/WT/Diff test maintenance branch'),1)
        self.assertEqual(s.count('Require reuse-only package route on current MR/WT/Diff test maintenance branch'),3)
        self.assertEqual(s.count('Refuse native compilation for current MR/WT/Diff test maintenance branch'),3)
        for slot in m.SLOTS:
            section=s.split('      - name: Build and verify one disposable candidate installer ('+slot+')\n')[1].splitlines()[0]
            self.assertIn(m.OTHER_BRANCH.decode(),section);self.assertIn("steps.package-source.outputs.reuse != 'true'",section)
        self.assertIn(m.OTHER_BRANCH.decode(),p);self.assertIn("github.event.before == '"+m.BASE+"'",p)
        self.assertIn('Require exact preview no-build proof on current MR/WT/Diff test maintenance branch',p)
        self.assertEqual(s.count('      - name: Verify exact post365 canonical proof helper bytes after Windows checkout'),1)
    def test_live_pr_context(self):
        number=999;side={'id':m.api.REPO_ID,'full_name':m.api.REPO};head='b'*40
        good={'number':number,'base':{'sha':m.BASE,'ref':'master','repo':side},'head':{'sha':head,'ref':m.BRANCH,'repo':side}}
        m.verify_pr(good,number,head)
        for key,field,value in [('head','ref','wrong'),('base','sha','0'*40),('head','sha','0'*40),('head','repo',dict(id=1,full_name='foreign/repo'))]:
            bad=copy.deepcopy(good);bad[key][field]=value
            with self.assertRaises(ValueError):m.verify_pr(bad,number,head)
        with self.assertRaises(ValueError):m.verify_pr(good,365,head)
    def test_stage_source_projection_always_exact(self):
        for slot in m.SLOTS:
            expected={**pair_consumer.POST365_SOURCE,'job':'packaged-'+slot}
            full={**expected,'schemaVersion':1,'oldVersion':'0.15.111','oldSourceSha':'1'*40,'oldReleaseTag':'fork-v0.15.111','candidateVersion':'0.15.112','channel':'unpublished-disposable-pr-candidate','releaseVerified':False,'stableUpdaterContinuity':False,'caseAdmitted':False}
            self.assertEqual(m.prior_consumer_source(full),expected)
            for key in expected:
                missing={k:v for k,v in full.items() if k!=key}
                with self.assertRaises(KeyError):m.prior_consumer_source(missing)
    def test_actual_optional_prior_raw(self):
        raw=os.environ.get('GE_POST365_RAW_DIRECTORY')
        if not raw:self.skipTest('actual prior artifacts fetched and verified separately by hosted production gate')
        raw=pathlib.Path(raw);p=m.pins()
        for slot in m.SLOTS:
            entry=p['entries'][slot];consumer=p['consumers'][slot];native=p['native'][slot]
            read=lambda x:(raw/f"{x['artifactId']}.zip").read_bytes()
            a,b,c=read(entry),read(consumer),read(native)
            files,pair,receipt=m.verify_package_bytes(slot,a,b,p)
            self.assertEqual(receipt['checks'],consumer['checks']);self.assertTrue(receipt['historicalOnly'])
            # Actual raw producer output, through the same stage serializer
            # as hosted reuse, then both production cross-language proof
            # validators. Only the not-yet-created successor PR context is synthetic.
            self.assertEqual(set(receipt['source']),{'sourceSha','sourceTree','baseSha','headSha','prNumber','runId','attempt','job'})
            self.assertEqual(receipt['source'],{k:pair[k] for k in m.SOURCE_KEYS})
            now=dict(sourceSha='a'*40,sourceTree='b'*40,baseSha=m.BASE,headSha='c'*40,prNumber=999,runId=str(m.RUN+1),attempt='1',job='packaged-'+slot,inputFingerprint='d'*64,priorInputFingerprint='d'*64)
            proof=m.reuse_proof(slot,p,now,files,pair,receipt)
            d={**pair,**{k:now[k] for k in m.SOURCE_KEYS},'reuse':proof}
            prior_hash=m.sha(files['pr-candidate-pair.json'])
            pair_consumer.verify_post365_reuse(d,proof,slot)
            bad=[]
            for key,value in [('attempt','2'),('sourceSha','0'*40),('prNumber',366),('job','packaged-foreign'),('schemaVersion',1),('releaseVerified',False)]:
                x=copy.deepcopy(proof);x['priorConsumer']['source'][key]=value;bad.append(x)
            x=copy.deepcopy(proof);del x['priorConsumer']['source']['runId'];bad.append(x)
            x=copy.deepcopy(proof);x['priorPairSha256']='0'*64;bad.append(x)
            for wrong in bad:
                with self.assertRaises((ValueError,KeyError)):pair_consumer.verify_post365_reuse(d,wrong,slot)
            source_mutation=copy.deepcopy(receipt);source_mutation['source']['attempt']='2'
            with self.assertRaises(ValueError):m.reuse_proof(slot,p,now,files,pair,source_mutation)
            result=subprocess.run(['node','--input-type=module','-e',"""
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {verifyPost365Proof} from './scripts/e2e-pr-package-candidate.mjs';
const x=JSON.parse(fs.readFileSync(0,'utf8'));
verifyPost365Proof(x.now,x.slot,x.proof,x.prior,x.priorHash);
for(const invalid of x.bad) assert.throws(()=>verifyPost365Proof(x.now,x.slot,invalid,x.prior,x.priorHash));
console.log(x.slot+': actual producer receipt accepted; '+x.bad.length+' negative mutations refused');
"""],cwd=ROOT,input=json.dumps(dict(now=now,slot=slot,proof=proof,prior=pair,priorHash=prior_hash,bad=bad)),text=True,capture_output=True)
            self.assertEqual(result.returncode,0,result.stderr)
            print(result.stdout.strip())
            self.assertEqual(m.verify_native_archive(slot,c,native)['checks'],19)
            for x,y in ((a[:-1],b),(a,b[:-1])):
                with self.assertRaises(ValueError):m.verify_package_bytes(slot,x,y,p)
            with self.assertRaises(ValueError):m.verify_native_archive(slot,c[:-1],native)
if __name__=='__main__':unittest.main()
