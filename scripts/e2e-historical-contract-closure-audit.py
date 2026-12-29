#!/usr/bin/env python3
"""Independent six historical Contract candidates; never native/other-layer admission."""
import argparse,hashlib,importlib.util,json,pathlib,re,subprocess
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
PROOF=ROOT/'test/e2e/catalog/historical-contract-closure-proof.json'
PS='596abc04c418a7bc1bd1630ae28ea1b542ff6204f28f376f7643c4015ccf5a7f'
KEYS=['GE-NAT-001/contract/linux','GE-NAT-002/contract/linux','GE-NAT-004/contract/linux','GE-NAT-008/contract/linux','GE-PERF-001/contract/linux','GE-PERF-002/contract/linux']
def mod(name,file):
 s=importlib.util.spec_from_file_location(name,HERE/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
h=mod('historical','e2e-historical-scope-audit.py');f=mod('frozen','e2e-historical-frozen-layers-audit.py');ag=mod('ag002','e2e-historical-ag002-renderer-audit.py')
req=h.req;j=h.parse;sha=h.sha
def fixed():
 raw=PROOF.read_bytes();req(sha(raw)==PS,'changed exact Contract closure proof');p=j(raw)
 req(p['candidateOnly'] is True and all(p[k] is False for k in ('caseAdmitted','canonicalAdmissionChanged','rendererCredit','nativeCredit','signedCredit','physicalCredit','performanceCredit')) and p['candidateKeys']==KEYS and [x['key'] for x in p['cells']]==KEYS and all(x['wholeContractCandidate'] is True and x['caseAdmitted'] is False for x in p['cells']),'wrong exact six Contract keys')
 req(p['run']==52458234192 and p['attempt']==1 and p['sourceSha']=='a161a26b2377585ebab6b2e42e1f0b5437cce648' and p['sourceTree']=='597ebdbf567dd9ee62e6c85c2cec755d1bb940d9' and p['sourceParent']=='4f96949d91202bbd7b57c26a2caee21fad082305' and p['sourceParentTree']=='4282a65ae5e4cf75a166e3fc62720219f68278ba' and p['baselineSha']==h.B and p['baselineTree']==h.BT and p['wholeWorkflowConclusion']=='success','wrong fixed source')
 return p
def text(repo,*args):return h.git(repo,*args).decode().strip()
def raw(repo,ref,path):return h.git(repo,'show',ref+':'+path)
def regular(repo,ref,path):
 entry=text(repo,'ls-tree',ref,'--',path);m=re.fullmatch(r'100644 blob ([0-9a-f]{40})\t'+re.escape(path),entry);req(m is not None,'wrong source mode/path');return m[1]
def checked_source(repo,p,public=True):
 for ref,tree in ((p['sourceParent'],p['sourceParentTree']),(p['baselineSha'],p['baselineTree'])):
  req(text(repo,'rev-parse',ref+'^{tree}')==tree,'wrong exact historical tree')
 s=p['sourceSha'] if public else p['sourceTree']
 if public:req(text(repo,'rev-parse',s+'^{tree}')==p['sourceTree'] and text(repo,'show','-s','--format=%P',s)==p['sourceParent'],'wrong public source parent/tree')
 req(text(repo,'rev-parse',p['priorRawTree']+'^{tree}')==p['priorRawTree'],'wrong frozen artifact source tree')
 manifest='test/e2e/catalog/contract-closure-group.json'
 req(sha(raw(repo,s,manifest))==p['manifestSha256'],'wrong reviewed source gate manifest')
 control={'scripts/e2e-contract-closure-run.py','scripts/e2e-contract-closure-run.test.py','.github/workflows/e2e-regression.yml',manifest}
 patch={x for x in p['testFiles'] if x.startswith('src/test/') or x.startswith('scripts/e2e-contract-')}
 delta=set(text(repo,'diff','--name-only','--no-renames',p['sourceParentTree'],p['sourceTree']).splitlines())
 req(len(patch)==8 and delta==patch|control,'wrong exact eight test/control source paths')
 for path,digest in p['testFiles'].items():
  regular(repo,s,path);req(sha(raw(repo,s,path))==digest,'wrong reviewed test bytes '+path)
  if path not in patch:req(raw(repo,p['sourceParent'],path)==raw(repo,s,path),'unreviewed method code change')
 for row in p['cells']:
  for a in row['rawFrontendAssertions']:
   req(regular(repo,p['priorRawTree'],a['path'])==a['sourceBlob'],'wrong historical named test blob')
 for ref in (p['baselineSha'],p['priorRawTree']):
  req(regular(repo,ref,'src-tauri/src/shell_open.rs')==regular(repo,p['baselineSha'],'src-tauri/src/shell_open.rs'),'wrong shell backend source')
  req(regular(repo,ref,'src-tauri/src/agent_progress.rs')==regular(repo,p['baselineSha'],'src-tauri/src/agent_progress.rs'),'wrong historical activity source')
 # All original historical functional paths retain exact frozen product; tests/docs only.
 prior_delta=text(repo,'diff','--name-only','--no-renames',p['baselineTree'],p['priorRawTree']).splitlines()
 req(all(x.startswith(('src/test/','test/','scripts/','docs/quality/','.github/workflows/')) for x in prior_delta),'prior artifact product changed')
 for path in ('src-tauri/src/shell_open.rs','src-tauri/src/agent_progress.rs','src-tauri/src/preview_update.rs','.github/scripts/fork-stable-release.mjs'):
  req(raw(repo,p['baselineSha'],path)==raw(repo,p['priorRawTree'],path),'wrong frozen source bytes')
 ag.snapshot_check(repo)
 # Reconstruct the canonical and candidate union from exact prior merged master.
 def data(name):return j(raw(repo,p['sourceParent'],'test/e2e/catalog/'+name+'.json'))
 cases=data('cases')['cases'];required={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases if c['scope']=='existing-product' for r in c['required_matrix']}
 canonical={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases for r in c['verified_results'] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
 previous=canonical|{f"{x['id']}/native/{x['platform']}" for x in data('historical-native')['verifiedResults']}|{f"{x['caseId']}/{x['layer']}/{x['platform']}" for x in data('historical-business-it-153-candidates')['records']}|{f"{x['case']}/{x['level']}/{x['platform']}" for x in data('historical-diff-layers-candidates')['eligibleLayers']}|set(data('historical-frozen-layers-candidates')['candidateKeys'])|set(data('historical-359-additional-layers-candidates')['candidateKeys'])|set(data('historical-agent-progress-contract-candidates')['candidateKeys'])
 req(len(required)==288 and len(canonical)==15 and len(previous)==173 and set(KEYS)<=required-previous and ag.KEY in required-previous-set(KEYS),'wrong prior coverage, duplicate or missing candidate')
 return {'prior':len(previous),'new':len(KEYS),'prospective':len(previous|set(KEYS)|{ag.KEY}),'canonical':len(canonical)}
def closed_new(raw,p,mode):
 aid,job,size,digest=p['artifacts'][mode]
 with h.open_zip(raw,size,digest) as z:
  req(set(z.namelist())=={'dependencies.log','performance-method.log','result.json','shell-policy.log','updater-policy.log','vitest-new-contract.json','vitest.log'},'wrong new exact archive roster')
  d=j(z.read('result.json'));req(d['source']==p['sourceParent' if mode=='current' else 'baselineSha'] and d['candidate']==p['sourceSha'] and d['candidateTree']==p['sourceTree'] and d['mode']==mode and d['reviewedTestTree']==p['reviewedTestTree'] and d['manifestSha256']==p['manifestSha256'] and d['testFiles']==p['testFiles'] and all(d[k] is False for k in ('priorResultsRerun','caseAdmitted','appBuild','nativeCredit')),'wrong actual grouped source/result scope')
  expected={(r['path'],r['fullName']) for r in p['vitestExpected']};req(len(expected)==6 and len(d['actualVitest'])==6 and {tuple(x) for x in d['actualVitest']}==expected,'wrong actual six selected identities')
  report=j(z.read('vitest-new-contract.json'));req(report['success'] is True and report['numPassedTests']==6 and report['numFailedTests']==0,'actual focused tests failed')
  matches=[]
  for suite in report['testResults']:
   name=suite['name'].split('/src/test/',1);req(len(name)==2,'wrong actual runner test path')
   for x in suite['assertionResults']:
    key=('src/test/'+name[1],x['fullName'])
    if x['status']=='passed':matches.append(key)
    else:req(x['status'] in ('skipped','pending') and 'GE-CONTRACT-' not in x['fullName'],'mandatory test skipped')
  req(len(matches)==len(set(matches))==6 and set(matches)==expected,'actual full focused test roster mismatch')
  for name,count,label in (('shell-policy.log',2,'shellPolicyPassed'),('updater-policy.log',1,'updaterPolicyPassed')):
   log=z.read(name).decode();req(d[label]==count and log.count(' ... ok')==count and f'Ran {count} test' in log and log.rstrip().endswith('OK'),'actual source policy output missing')
  method=z.read('performance-method.log').decode().splitlines();req(d['methodPassed']==3 and all(x in method for x in ('# tests 3','# pass 3','# fail 0','# skipped 0')),'actual method result missing')
def old_raw(contract,backend,p):
 old=f.proof();req(sha(f.PROOF.read_bytes())==p['priorFrozenProofSha256'] and old['sourceSha']==p['priorRawSource'] and old['sourceTree']==p['priorRawTree'] and old['run']==p['priorRawRun'],'wrong exact prior frozen proof')
 expected={(r['path'],r['fullName']) for c in p['cells'] for r in c['rawFrontendAssertions']}
 with h.open_zip(contract,old['rawArtifacts']['contract'][2],old['rawArtifacts']['contract'][3]) as z:
  req(set(z.namelist())=={'vitest-report.json','contract-case-evidence.json','vitest-run.log'},'wrong prior contract roster')
  d=j(z.read('contract-case-evidence.json'));f.source_identity(d,old);report=z.read('vitest-report.json');v=j(report)
  req(d['reportSha256']==sha(report) and d['exitCode']==0 and v['success'] is True and tuple(v[k] for k in ('numTotalTests','numPassedTests','numFailedTests','numPendingTests','numTodoTests'))==(5815,5815,0,0,0),'prior actual frozen full Vitest result differs')
  actual=[]
  for suite in v['testResults']:
   prefix='/home/runner/work/GitEverything/GitEverything/';req(suite['name'].startswith(prefix) and suite['status']=='passed','wrong prior suite identity')
   path=suite['name'][len(prefix):]
   for row in suite['assertionResults']:
    k=(path,row['fullName'])
    if k in expected:req(row['status']=='passed','prior named test failed');actual.append(k)
  req(len(actual)==len(set(actual))==len(expected) and set(actual)==expected,'prior reviewed named assertions missing or ambiguous')
 with h.open_zip(backend,old['rawArtifacts']['backend'][2],old['rawArtifacts']['backend'][3]) as z:
  req(set(z.namelist())=={'backend-contract-evidence.json','backend-contract.log'},'wrong prior actual backend archive')
  d=j(z.read('backend-contract-evidence.json'));f.source_identity(d,old);log=z.read('backend-contract.log')
  req(d['exitCode']==0 and d['logSha256']==sha(log) and d['summaries'][0]=={'outcome':'ok','passed':4761,'failed':0,'ignored':0,'measured':0,'filtered':0},'wrong prior Rust full result')
  names={x for c in p['cells'] for x in c['rawBackendAssertions']}
  for name in names:req(len(re.findall(r'^test '+re.escape(name)+r' \.\.\. ok\r?$',log.decode(),re.M))==1,'prior exact backend assertion missing or duplicated')
def new_live(p,get):
 run=h.exact_run(get,p['run'],p['sourceSha'],p['sourceTree'],p['sourceBranch']);req(run['status']=='completed' and run['conclusion']=='success','wrong grouped run outcome')
 commit=j(get('git/commits/'+p['sourceSha']));req([x['sha'] for x in commit['parents']]==[p['sourceParent']],'wrong actual direct source parent')
 jobs=h.jobs_of(get,p['run']);arts=h.arts_of(get,p['run'])
 req(len(jobs)==4 and len(arts)==2,'wrong exact grouped job/artifact count')
 h.exact_job(jobs,p['scopeJob'],'scope',p['run'],p['sourceSha'],('Exact test-only source gate',))
 h.exact_job(jobs,p['aggregateJob'],'aggregate',p['run'],p['sourceSha'],('All grouped Contract modes must succeed',))
 def load(mode):
  aid,job,size,digest=p['artifacts'][mode];name=f'contract-closure-{mode}-{p["run"]}-attempt-1'
  h.exact_job(jobs,job,f'NON-ADMISSION Contract supplementary ({mode})',p['run'],p['sourceSha'],('Exact six new Contract tests and policy methods, no product build',))
  h.exact_artifact(get,arts,p['run'],p['sourceSha'],aid,name,size,digest);h.upload_log(get,job,name,digest,aid)
  return get(f'actions/artifacts/{aid}/zip')
 return load
def result(p):
 return {'schemaVersion':1,'policy':p['policy'],'candidateOnly':True,'caseAdmitted':False,'canonicalAdmissionChanged':False,'nativeCredit':False,'rendererCredit':False,'signedCredit':False,'physicalCredit':False,'performanceCredit':False,'candidateKeys':KEYS,'candidateCount':6,'sourceSha':p['sourceSha'],'sourceTree':p['sourceTree'],'run':p['run'],'attempt':1,'proofSha256':PS,'wholeWorkflowConclusion':'success'}
def offline(repo,directory):
 p=fixed();checked_source(repo,p,public=False)
 for mode in ('current','frozen'):closed_new((directory/f"github-actions-artifact-{p['artifacts'][mode][0]}.zip").read_bytes(),p,mode)
 old_raw((directory/'github-actions-artifact-17968343465.zip').read_bytes(),(directory/'github-actions-artifact-17968745350.zip').read_bytes(),p);return result(p)
def audit(repo,get=h.old.github_get):
 p=fixed()
 for ref in (p['sourceSha'],p['priorRawSource'],p['baselineSha']):
  if subprocess.run(['git','-C',str(repo),'cat-file','-e',ref+'^{commit}'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
   subprocess.run(['git','-C',str(repo),'fetch','--no-tags','https://github.com/flowforever/GitEverything.git',ref],check=True,timeout=120)
 checked_source(repo,p);load=new_live(p,get)
 for mode in ('current','frozen'):closed_new(load(mode),p,mode)
 old=f.proof();prior=f.live_input(repo,old,get);old_raw(prior('contract'),prior('backend'),p);return result(p)
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('--repo',type=pathlib.Path,default=ROOT);a.add_argument('--local',type=pathlib.Path);x=a.parse_args();print(json.dumps(offline(x.repo,x.local) if x.local else audit(x.repo),indent=2))
