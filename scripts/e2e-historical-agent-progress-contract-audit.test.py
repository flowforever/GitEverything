import copy,importlib.util,io,json,os,pathlib,unittest,zipfile
H=pathlib.Path(__file__).resolve().parent;s=importlib.util.spec_from_file_location('agentproof',H/'e2e-historical-agent-progress-contract-audit.py');a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
RAW=pathlib.Path(os.environ.get('GE_AGENT_PROGRESS_RAW_DIRECTORY','/nonexistent'))
def altered(b,name,edit):
 out=io.BytesIO()
 with zipfile.ZipFile(io.BytesIO(b)) as z,zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as w:
  for n in z.namelist():w.writestr(n,edit(z.read(n)) if n==name else z.read(n))
 return out.getvalue()
class Policy(unittest.TestCase):
 def test_only_contract_and_fixed_proof(self):
  p=a.fixed(a.PROOF,a.PS);r=a.receipt(p);self.assertEqual(r['candidateKeys'],['GE-AG-002/contract/linux']);self.assertFalse(r['rendererCredit']);self.assertFalse(r['nativeCredit']);self.assertFalse(r['caseAdmitted']);self.assertEqual(r['attemptConclusion'],'cancelled')
  with self.assertRaises(ValueError):a.fixed(a.PROOF,'0'*64)
 def test_wrong_historical_tree_rejected(self):
  # Unit-negative fixture: checkout HEAD always exists, unlike old detached
  # PR merge objects which are deliberately fetched by the later live audit.
  # Exercise the real Git tree lookup and exact mismatch without changing
  # any immutable historical manifest or the live verifier's source check.
  p=a.fixed(a.PROOF,a.PS);head=a.txt(a.ROOT,'rev-parse','HEAD');tree=a.txt(a.ROOT,'rev-parse',head+'^{tree}')
  p.update(baselineSha=head,baselineTree=tree,sourceSha=head,sourceTree='0'*40)
  with self.assertRaisesRegex(ValueError,'wrong historical literal trees/parents'):a.checked_source(a.ROOT,p)
 def test_wrong_attempt_success_does_not_replace_actual_attempt1(self):
  p=a.fixed(a.PROOF,a.PS);r={'id':p['run'],'run_attempt':2,'head_sha':p['sourceParents'][1],'head_branch':'test/e2e-consolidated-semantic-batch','event':'pull_request','path':a.h.WF,'repository':{'id':a.h.REPO_ID},'head_repository':{'id':a.h.REPO_ID},'status':'completed','conclusion':'success'}
  with self.assertRaisesRegex(ValueError,'attempt identity'):a.new_live(p,lambda _:json.dumps(r).encode())
 @unittest.skipUnless((RAW/'ge-359-stash-contract.zip').exists() and (RAW/'ge-351-agent-backend.zip').exists(),'actual historical raw ZIPs not staged')
 def test_actual_both_raw_and_semantic_rejections(self):
  self.assertEqual(a.offline(a.ROOT,RAW)['candidateCount'],1);q=a.fixed(a.PROOF,a.PS);b=(RAW/'ge-359-stash-contract.zip').read_bytes();r=(RAW/'ge-351-agent-backend.zip').read_bytes()
  def corrupt(raw):
   d=json.loads(raw);next(x for x in d['cases'] if x['id']=='GE-AG-002')['assertions'].pop();return json.dumps(d).encode()
  bad=altered(b,'contract-case-evidence.json',corrupt);p=copy.deepcopy(q);p['contractArtifact'][2:]=[len(bad),a.sha(bad)]
  with self.assertRaisesRegex(ValueError,'named case'):a.contract(bad,p)
  # Replace underlying exact Rust test line and rebind ZIP/log digests so the
  # semantic missing-test guard is exercised, not merely outer hash refusal.
  with zipfile.ZipFile(io.BytesIO(r)) as z:
   log=z.read('backend-contract.log').replace(b'test agent_progress::tests::receives_only_metadata_for_real_enabled_worktrees ... ok',b'test agent_progress::tests::wrong ... ok');d=json.loads(z.read('backend-contract-evidence.json'));d['logSha256']=a.sha(log)
  bad=altered(r,'backend-contract.log',lambda _:log);bad=altered(bad,'backend-contract-evidence.json',lambda _:json.dumps(d).encode());p=copy.deepcopy(q);p['backendArtifact'][2:]=[len(bad),a.sha(bad)]
  with self.assertRaisesRegex(ValueError,'backend test'):a.backend(bad,p)
if __name__=='__main__':unittest.main()
