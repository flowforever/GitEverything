#!/usr/bin/env python3
import copy,importlib.util,io,json,os,pathlib,unittest,zipfile
from unittest import mock
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('candidate',HERE/'e2e-historical-359-additional-layers-audit.py');a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
RAW=pathlib.Path(os.environ.get('GE_359_ADDITIONAL_RAW_DIRECTORY','/nonexistent'))
def altered(raw,name,edit):
    out=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as z,zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as w:
        for n in z.namelist():
            body=z.read(n)
            if n==name:body=edit(body)
            w.writestr(n,body)
    return out.getvalue()
def edit_json(field):
    def mutate(raw):
        d=json.loads(raw);field(d);return json.dumps(d).encode()
    return mutate
class Policy(unittest.TestCase):
    def test_exact_candidate_roster_and_non_admission(self):
        p=a.proof();r=a.read_fixed(a.C,a.CS);self.assertEqual(r['candidateKeys'],a.KEYS);self.assertEqual(len(r['candidateKeys']),9);self.assertTrue(r['candidateOnly']);self.assertFalse(r['caseAdmitted']);self.assertEqual(r['attemptConclusion'],'cancelled');self.assertEqual(r['latestVerifiedConclusion'],'success')
    def test_exact_integration_roster_and_scope_never_waive_existing_proofs(self):
        self.assertFalse(a.verify_integration(a.ROOT,'unrelated','unrelated',{'src/App.tsx'},False,False))
        for changed,base,same,tied in [(a.INTEGRATION_PATHS|{'src/App.tsx'},a.INTEGRATION_BASE,True,True),(a.OWN_PATHS,a.INTEGRATION_BASE,True,True),(a.INTEGRATION_PATHS,'0'*40,True,True),(a.INTEGRATION_PATHS,a.INTEGRATION_BASE,False,True),(a.INTEGRATION_PATHS,a.INTEGRATION_BASE,True,False)]:
            with self.assertRaises(ValueError):a.verify_integration(a.ROOT,base,a.INTEGRATION_BASE,changed,same,tied)
        self.assertTrue(a.verify_integration(a.ROOT,a.INTEGRATION_BASE,a.INTEGRATION_BASE,a.INTEGRATION_PATHS,True,True))
    def test_combined_exact_ten_receipt_disjoint_and_not_admission(self):
        nine=a.read_fixed(a.C,a.CS);agent=a.mod('agent_progress','e2e-historical-agent-progress-contract-audit.py');one=agent.receipt(agent.fixed(agent.PROOF,agent.PS));r=a.combined_receipt(nine,one)
        self.assertEqual((r['candidateCount'],r['priorUniqueEvidenceCells'],r['prospectiveUniqueEvidenceCells']),(10,159,169));self.assertFalse(r['caseAdmitted']);self.assertEqual(r['canonicalVerifiedCells'],15)
        bad=dict(one,candidateKeys=[nine['candidateKeys'][0]])
        with self.assertRaises(ValueError):a.combined_receipt(nine,bad)
        with self.assertRaises(ValueError):a.combined_receipt(nine,dict(one,nativeCredit=True))
    def test_wrong_manifest_digest_fails(self):
        with self.assertRaises(ValueError):a.read_fixed(a.C,'0'*64)
    def test_literal_attempt_metadata_read_only_transport(self):
        p=a.h.frozen
        exact='actions/runs/52215109820/attempts/1'
        wrong=['actions/runs/52215109821/attempts/1','actions/runs/52215109820/attempts/2',exact+'/',exact+'?per_page=100&page=1',exact.replace('/1','/%31'),'https://evil.invalid/'+exact,'../'+exact,exact+'/../2']
        with mock.patch.object(p.subprocess,'run',return_value=mock.Mock(returncode=0,stdout=b'{}')) as call:
            for endpoint in wrong:
                with self.assertRaisesRegex(ValueError,'unexpected API endpoint'):p.metadata_get(endpoint)
            call.assert_not_called()
            with mock.patch.dict(os.environ,{'GH_HOST':'evil.invalid','GH_DEBUG':'api','DEBUG':'1'}):
                self.assertEqual(p.metadata_get(exact),b'{}')
            call.assert_called_once()
            args,kwargs=call.call_args
            self.assertEqual(args[0],['gh','api','--method','GET','repos/flowforever/GitEverything/'+exact])
            self.assertEqual(kwargs['env']['GH_HOST'],'github.com');self.assertEqual(kwargs['env']['GH_PROMPT_DISABLED'],'1')
            self.assertNotIn('GH_DEBUG',kwargs['env']);self.assertNotIn('DEBUG',kwargs['env'])
    def test_wrong_attempt_rejected_even_if_other_attempt_green(self):
        p=a.proof();q=p['newSource'];rows={}
        for suffix,t,conclusion in [('/attempts/1',1,'success'),('',2,'success')]:rows[f"actions/runs/{q['run']}{suffix}"]={'id':q['run'],'run_attempt':t,'event':'pull_request','head_sha':q['head'],'head_branch':q['branch'],'path':a.h.WF,'repository':{'id':a.h.REPO_ID},'head_repository':{'id':a.h.REPO_ID},'status':'completed','conclusion':conclusion}
        with self.assertRaisesRegex(ValueError,'attempt identity'):a.checked_run(lambda k:json.dumps(rows[k]).encode(),q,p)
    def test_wrong_source_rejected_even_with_same_report(self):
        p=a.proof();x=copy.deepcopy(p);x['newSource']['sha']=p['snapshot']
        with self.assertRaises(ValueError):a.source_check(a.ROOT,x)
    @unittest.skipUnless((RAW/'ge-359-stash-contract.zip').is_file() and (RAW/'ge-359-stash-renderer.zip').is_file() and (RAW/'ge-351-stash-renderer.zip').is_file(),'three actual historical raw ZIPs not staged')
    def test_actual_three_raw_and_semantic_negatives(self):
        self.assertEqual(a.offline(a.ROOT,RAW)['candidateCount'],9)
        p=a.proof();raw=(RAW/'ge-359-stash-contract.zip').read_bytes();r=(RAW/'ge-359-stash-renderer.zip').read_bytes();old=(RAW/'ge-351-stash-renderer.zip').read_bytes()
        # Recompute modified archive transport pins to reach semantic guards;
        # committed fixed manifest bytes cannot be changed in real replay.
        def check_contract(mut):
            changed=altered(raw,'contract-case-evidence.json',edit_json(mut));q=copy.deepcopy(p);q['newSource']['artifacts']['contract'][2:]=[len(changed),a.sha(changed)]
            with self.assertRaises(ValueError):a.contract(changed,q)
        check_contract(lambda d:next(x for x in d['cases'] if x['id']=='GE-GIT-004')['assertions'].pop());check_contract(lambda d:next(x for x in d['cases'] if x['id']=='GE-GIT-002')['assertions'][-1].update(status='failed'));check_contract(lambda d:d.update(sourceSha=p['priorSource']['sha']))
        def check_renderer(blob,prior,mut):
            changed=altered(blob,'renderer-case-evidence.json',edit_json(mut));q=copy.deepcopy(p);pin=q['priorSource']['artifact'] if prior else q['newSource']['artifacts']['renderer'];pin[2:]=[len(changed),a.sha(changed)]
            with self.assertRaises(ValueError):a.renderer(changed,q,prior)
        check_renderer(r,False,lambda d:d['checks'].remove(next(x for x in d['checks'] if x['suite']=='stash-semantic')));check_renderer(r,False,lambda d:d['checks'].append(d['checks'][0]));check_renderer(old,True,lambda d:next(x for x in d['checks'] if x['id']=='GE-GIT-002').update(result='failed'))
        changed=altered(r,'stash-semantic.log',lambda b:b'');q=copy.deepcopy(p);q['newSource']['artifacts']['renderer'][2:]=[len(changed),a.sha(changed)]
        with self.assertRaisesRegex(ValueError,'raw marker'):a.renderer(changed,q)
        with self.assertRaises(ValueError):a.renderer(r+b'wrong',p)
if __name__=='__main__':unittest.main()
