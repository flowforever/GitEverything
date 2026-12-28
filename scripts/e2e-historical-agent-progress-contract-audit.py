#!/usr/bin/env python3
"""Independent frozen Agent progress contract only; no UI/native credit."""
import argparse,importlib.util,json,pathlib,re,subprocess
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
PROOF=ROOT/'test/e2e/catalog/historical-agent-progress-contract-proof.json';C=PROOF.with_name('historical-agent-progress-contract-candidates.json')
PS='2002d72381c23db805b092b7869cb53e6abaf806bdd4ebf78dd651b00ffe944a';CS='104387ff05f9c1844e2a7549863f0ba17840396538958a7a18bbe6d0b638a310';KEY='GE-AG-002/contract/linux'
def mod(name,file):
 s=importlib.util.spec_from_file_location(name,HERE/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
h=mod('historical','e2e-historical-scope-audit.py');f=mod('frozen','e2e-historical-frozen-layers-audit.py');req=h.req;j=h.parse;sha=h.sha
FLAGS={'candidateOnly':True,'caseAdmitted':False,'canonicalAdmissionChanged':False,'rendererCredit':False,'nativeCredit':False,'signedCredit':False,'physicalCredit':False}
def fixed(path,digest):
 b=path.read_bytes();req(sha(b)==digest,'changed exact immutable proof');x=j(b);req(all(x[k] is v for k,v in FLAGS.items()) and x['candidateKeys']==[KEY],'wrong Contract-only scope');return x
def txt(repo,*a):return h.git(repo,*a).decode().strip()
def raw(repo,ref,path):return h.git(repo,'show',ref+':'+path)
def file(repo,ref,path,digest):
 req(re.fullmatch(r'100644 blob [0-9a-f]{40}\t'+re.escape(path),txt(repo,'ls-tree',ref,'--',path)) is not None and sha(raw(repo,ref,path))==digest,'wrong reviewed exact source blob/mode: '+path)
def checked_source(repo,p):
 b=p['baselineSha'];s=p['sourceSha'];o=p['backendSource'];snap=p['snapshot']
 req(txt(repo,'rev-parse',b+'^{tree}')==p['baselineTree'] and txt(repo,'rev-parse',s+'^{tree}')==p['sourceTree'] and txt(repo,'rev-parse',o+'^{tree}')==p['backendTree'] and txt(repo,'rev-parse',snap+'^{tree}')==p['snapshotTree'] and txt(repo,'show','-s','--format=%P',s).split()==p['sourceParents'],'wrong historical literal trees/parents')
 for ref in (s,o):
  subprocess.run(['git','-C',str(repo),'merge-base','--is-ancestor',b,ref],check=True,timeout=15);paths=h.git(repo,'diff','--name-only','--no-renames','-z',b,ref).decode().split('\0');outside={x for x in paths if x and not any(re.fullmatch(y,x) for y in h.SAFE)};req(outside==(set(p['reviewedNonGenericPathPins']) if ref==s else set()),'unexpected product/source delta')
 for path,pins in p['reviewedNonGenericPathPins'].items():
  for ref,digest in pins.items():file(repo,ref,path,digest)
 for path,digest in p['sourcePins'].items():file(repo,s,path,digest)
 for ref in (b,s,o):file(repo,ref,p['backendTestSource'],p['backendTestSourceSha'])
 reg=j(raw(repo,s,'test/e2e/catalog/assertions.json'))['cases'];row=next(x for x in reg if x['id']=='GE-AG-002');req([(x['path'],x['title']) for x in row['assertions']]==[(x['path'],x['title']) for x in p['namedContract']],'wrong registered actual assertions')
 def load(name):return j(raw(repo,snap,'test/e2e/catalog/'+name+'.json'))
 cases=load('cases')['cases'];matrix={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases if c['scope']=='existing-product' for r in c['required_matrix']};covered={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases for r in c['verified_results'] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
 covered|={x['id']+'/native/'+x['platform'] for x in load('historical-native')['verifiedResults']};covered|={x['caseId']+'/'+x['layer']+'/'+x['platform'] for x in load('historical-business-it-153-candidates')['records']};covered|={x['case']+'/'+x['level']+'/'+x['platform'] for x in load('historical-diff-layers-candidates')['eligibleLayers']};covered|=set(load('historical-frozen-layers-candidates')['candidateKeys']);req(len(matrix)==288 and len(covered)==159 and KEY in matrix-covered,'already credited or no required contract cell')
 req(sha(raw(repo,snap,'test/e2e/catalog/historical-frozen-layers-proof.json'))==p['priorFrozenProofSha'],'wrong old immutable backend proof')
def ident(d,s,t,run):req(d['sourceSha']==s and d['sourceTree']==t and d['sourceIdentity']==h.ident(s,t) and d['githubRunId']==str(run),'wrong actual report/source identity')
def contract(b,p):
 _,_,size,digest=p['contractArtifact']
 with h.open_zip(b,size,digest) as z:
  req(set(z.namelist())=={'contract-case-evidence.json','vitest-report.json','vitest-run.log'},'wrong raw contract member roster');d=j(z.read('contract-case-evidence.json'));vr=z.read('vitest-report.json');v=j(vr);ident(d,p['sourceSha'],p['sourceTree'],p['run']);req(d['reportSha256']==sha(vr) and d['profile']=='all-contract' and d['outcome']=='passed' and d['exitCode']==0 and d['actualTests']=={'total':5715,'passed':5715,'failed':0,'pending':0},'wrong full Vitest report');req(v['success'] is True and tuple(v[k] for k in ('numTotalTests','numPassedTests','numFailedTests','numPendingTests','numTodoTests'))==(5715,5715,0,0,0),'wrong actual total tests')
  expected={(x['path'],x['title']):x['fullName'] for x in p['namedContract']+p['additionalActualContract']};actual={};prefix='/home/runner/work/GitEverything/GitEverything/';files=v['testResults'];req(len(files)==len({x['name'] for x in files}) and all(x['status']=='passed' for x in files),'duplicate/failed actual test file')
  for t in files:
   req(t['name'].startswith(prefix),'wrong actual test file prefix')
   for x in t['assertionResults']:
    k=(t['name'][len(prefix):],x['title'])
    if k in expected:req(k not in actual and x['status']=='passed' and x['fullName']==expected[k],'duplicate/failed reviewed actual test');actual[k]=x['fullName']
  req(actual==expected and len(actual)==9,'missing exact actual Agent contract tests');rows=[x for x in d['cases'] if x['id']=='GE-AG-002'];req(len(rows)==1,'wrong exact named case');r=rows[0];req(r['coverage']=='partial-subchecks' and r['result']=='subchecks-passed' and r['level']=='contract' and r['platform']=='linux' and [{k:x[k] for k in ('path','title','fullName')} for x in r['assertions']]==p['namedContract'] and all(x['status']=='passed' for x in r['assertions']),'wrong registered named case rows')
def backend(b,p):
 _,_,size,digest=p['backendArtifact']
 with h.open_zip(b,size,digest) as z:
  req(set(z.namelist())=={'backend-contract-evidence.json','backend-contract.log'},'wrong backend raw roster');d=j(z.read('backend-contract-evidence.json'));log=z.read('backend-contract.log');ident(d,p['backendSource'],p['backendTree'],p['backendRun']);req(d['logSha256']==sha(log) and d['exitCode']==0 and d['summaries'][0]=={'outcome':'ok','passed':4761,'failed':0,'ignored':0,'measured':0,'filtered':0},'wrong actual backend report/log')
  for name in p['backendTests']:req(len(re.findall(r'^test '+re.escape(name)+r' \.\.\. ok\r?$',log.decode(),re.M))==1,'missing/duplicate actual exact backend test')
def new_live(p,get):
 run=p['run'];head=p['sourceParents'][1]
 for suffix,attempt,conclusion in [('/attempts/1',1,'cancelled'),('',2,'success')]:
  x=j(get(f'actions/runs/{run}{suffix}'));req(x['id']==run and x['run_attempt']==attempt and x['head_sha']==head and x['head_branch']=='test/e2e-consolidated-semantic-batch' and x['event']=='pull_request' and x['path'].split('@')[0]==h.WF and x['repository']['id']==x['head_repository']['id']==h.REPO_ID and x['status']=='completed' and x['conclusion']==conclusion,'wrong exact attempt identity')
 c=j(get('git/commits/'+p['sourceSha']));req(c['sha']==p['sourceSha'] and c['tree']['sha']==p['sourceTree'] and [x['sha'] for x in c['parents']]==p['sourceParents'],'wrong actual merge source');aid,job,size,digest=p['contractArtifact'];name=f'e2e-contract-{run}-attempt-1';jobs=h.jobs_of(get,run);arts=h.arts_of(get,run);h.exact_job(jobs,job,'contract',run,head,('Full Vitest run with explicit named contract subchecks',));h.exact_artifact(get,arts,run,head,aid,name,size,digest);h.upload_log(get,job,name,digest,aid);return get(f'actions/artifacts/{aid}/zip')
def receipt(p):
 r=fixed(C,CS);req(r['proofSha256']==PS and r['candidateCount']==1,'wrong verified candidate manifest');return r
def offline(repo,directory):
 p=fixed(PROOF,PS);checked_source(repo,p);contract((directory/'ge-359-stash-contract.zip').read_bytes(),p);backend((directory/'ge-351-agent-backend.zip').read_bytes(),p);return receipt(p)
def audit(repo,get=h.old.github_get):
 p=fixed(PROOF,PS);checked_source(repo,p);contract(new_live(p,get),p);old=f.proof();req(sha(f.PROOF.read_bytes())==p['priorFrozenProofSha'] and old['rawArtifacts']['backend']==p['backendArtifact'],'different prior reviewed backend identity');backend(f.live_input(repo,old,get)('backend'),p);return receipt(p)
def main():
 a=argparse.ArgumentParser();a.add_argument('--repo',type=pathlib.Path,default=ROOT);a.add_argument('--local',type=pathlib.Path);a.add_argument('--verify-manifest',action='store_true');x=a.parse_args();req(not(x.local and x.verify_manifest),'offline replay cannot satisfy live proof');print(json.dumps(offline(x.repo,x.local) if x.local else audit(x.repo),indent=2))
if __name__=='__main__':main()
