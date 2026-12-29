"""Retain exact already-exercised #376 regression proofs, not a fresh execution."""
import hashlib,importlib.util,json,os,pathlib,re,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
 spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/name);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
scope=load('e2e-post376-evidence-scope.py');h=load('e2e-historical-scope-audit.py');api=load('e2e-historical-proof-primitives.py');ret=load('e2e-post375-retained-regression.py')
req=h.req
BASE=scope.BASE;BRANCH=scope.BRANCH
PREVIOUS_BASE='ab2bbccabc7d3571b821c328023915192dbc4fe6';PREVIOUS_HEAD='ec69fba270ce865e23fcb7612ab842dce6f2204e'
PREVIOUS_SOURCE='c87fc7606bcdf65921531373b273215baa10b8a5';TREE='735ff4227da2945d51bcc707c15a01dd0587e8df';PREVIOUS_BRANCH='test/e2e-historical-sec002-linux-closure'
REG_RUN=52494298652;REG_JOB=162399990469;REG_LOG='6c358587ab065f275c7cac820dce29cff4848f96f8da766378ce0556aad01ec0';REG_LOG_BYTES=88295
DMG_RUN=52494298632;DMG_JOB=162400230337
WF='.github/workflows/e2e-regression.yml'
PIN='93af076b385717467eb8297618502c331e2b1c06818018899e13e8c2c42dc719'
def git(*args):return scope.git(ROOT,*args).decode().strip()
def source_bytes():
 req(hashlib.sha256((ROOT/'scripts/e2e-post375-retained-regression.py').read_bytes()).hexdigest()==PIN and hashlib.sha256((ROOT/'scripts/e2e-post371-fixture-predecessor.py').read_bytes()).hexdigest()=='767f5e950fd2b4d9cc5329fc1138338b0a4f22732ff086850b85c0c986fc2bd3','prior exact retained verifier changed')
def current_route(e,job,wf):
 req(e.get('GITHUB_EVENT_NAME')=='pull_request' and e.get('GITHUB_JOB')==job and e.get('RUNNER_OS')=='Linux' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('GITHUB_HEAD_REF')==BRANCH and scope.classify(ROOT,e),'wrong exact retained evidence route')
 event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_text());number=event['number'];ref=f'refs/pull/{number}/merge'
 req(type(number)is int and number>376 and e.get('GITHUB_REF')==ref and e.get('GITHUB_WORKFLOW_REF')==h.REPO+'/'+wf+'@'+ref and e.get('GITHUB_WORKFLOW_SHA')==e.get('GITHUB_SHA'),'wrong exact current PR workflow')
 return number
def previous(get,wf,run,get_pr=load('e2e-post371-fixture-predecessor.py').exact_pr_get):
 pr=h.parse(get_pr('pulls/376'));req(pr['number']==376 and pr['state']=='closed' and pr['merged'] is True and pr['merge_commit_sha']==BASE and pr['base']['sha']==PREVIOUS_BASE and pr['head']['sha']==PREVIOUS_HEAD and pr['head']['ref']==PREVIOUS_BRANCH and pr['head']['repo']['id']==pr['base']['repo']['id']==h.REPO_ID,'wrong exact merged #376')
 for c,parents in ((BASE,[PREVIOUS_BASE]),(PREVIOUS_SOURCE,[PREVIOUS_BASE,PREVIOUS_HEAD]),(PREVIOUS_HEAD,['a0e2241eaada3c6dad0d24d76c087b1004207604'])):
  x=h.parse(get('git/commits/'+c));req(x['sha']==c and x['tree']['sha']==TREE and [y['sha'] for y in x['parents']]==parents,'wrong exact previous merge/source')
 r=h.parse(get(f'actions/runs/{run}'))
 req(r['id']==run and r['run_attempt']==1 and r['head_sha']==PREVIOUS_HEAD and r['head_branch']==PREVIOUS_BRANCH and r['event']=='pull_request' and r['path'].split('@')[0]==wf and r['repository']['id']==r['head_repository']['id']==h.REPO_ID and r['status']=='completed' and r['conclusion']=='success','wrong actual #376 retained run')
 # The reviewed final master has exactly the previously CI-tested content.
 req(git('rev-parse',BASE+'^{tree}')==TREE,'wrong local actual merged tree')
 return h.jobs_of(get,run)
def ensure_objects():
 for ref in (ret.P374['source'],ret.P376['source'],PREVIOUS_SOURCE):
  if subprocess.run(['git','cat-file','-e',ref+'^{commit}'],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
   subprocess.run(['git','fetch','--no-tags','https://github.com/flowforever/GitEverything.git',ref],cwd=ROOT,check=True,timeout=120)
def equivalent():
 source_bytes();ensure_objects()
 req(git('rev-parse',PREVIOUS_SOURCE+'^{tree}')==git('rev-parse',BASE+'^{tree}')==TREE,'wrong local previous head source')
 req(scope.paths(ROOT,ret.P376['source'],BASE)==ret.CORRECTION,'previous exact retained Contract/Renderer source delta changed')
 for name in ('src','src-tauri','package.json','pnpm-lock.yaml','test/apple-repo-browser','test/apple-review-browser'):
  req(git('rev-parse',BASE+':'+name)==git('rev-parse','HEAD:'+name),'product or native fixture inputs changed')
def expected():
 return {
 'contract':{'artifact':18131363310,'freshExecution':False},
 'renderer':{'artifact':18132401552,'freshExecution':False},
 'linux':{'checks':3,'consumerArtifact':18127443517,'freshConsumer':False,'freshPackageBuild':False,'sealedArtifact':18127627664},
 'macos':{'checks':3,'consumerArtifact':18130569737,'freshConsumer':False,'freshPackageBuild':False,'sealedArtifact':18129804450},
 'windows':{'checks':5,'consumerArtifact':18126728875,'freshConsumer':False,'freshPackageBuild':False,'sealedArtifact':18126868560},
 'native-linux':{'checks':19,'freshExecution':False,'nativeArtifact':18127531283},
 'native-macos':{'checks':19,'freshExecution':False,'nativeArtifact':18129411311},
 'native-windows':{'checks':19,'freshExecution':False,'nativeArtifact':18128122265}}
def prior_log(raw):
 raw=raw.decode('utf-8').replace('\r\n','\n').encode()
 req(len(raw)==REG_LOG_BYTES and hashlib.sha256(raw).hexdigest()==REG_LOG,'wrong exact prior regression log bytes')
 lines=raw.decode('utf-8').splitlines()
 req(sum(line.endswith(' '+PREVIOUS_SOURCE) for line in lines)==1,'wrong actual prior merge checkout')
 reports=[h.parse(line[line.index('{"caseAdmitted":'):]) for line in lines if '{"caseAdmitted": false, "freshNativeCredit": false, "retained":' in line]
 req(reports==[{'caseAdmitted':False,'freshNativeCredit':False,'retained':expected(),'signedReleaseCredit':False}],'wrong exact previous eleven retained receipts')
 return {'previousRun':REG_RUN,'previousJob':REG_JOB,'logSha256':REG_LOG,'retained':expected()}
def verify_previous(get=api.metadata_get,logs=api.read_upload_job_log):
 jobs=previous(get,WF,REG_RUN)
 h.exact_job(jobs,REG_JOB,'proof_scope',REG_RUN,PREVIOUS_HEAD,('Exact post375 reviewed SEC002 Linux native historical evidence-only scope',))
 skips=['contract','renderer','packaged-linux','packaged-macos','packaged-windows','native-linux','native-macos','native-windows','baseline-readiness']
 req(len(jobs)==10 and set(j['name'] for j in jobs)==set(skips)|{'proof_scope'},'wrong actual previous complete regression roster')
 for name in skips:
  j=next(j for j in jobs if j['name']==name);req(j['status']=='completed' and j['conclusion']=='skipped' and not j.get('steps'),'unexpected previous fresh execution')
 req(not h.arts_of(get,REG_RUN),'wrong previous proof scope artifact roster')
 return prior_log(logs(f'actions/jobs/{REG_JOB}/logs'))
def main():
 current_route(os.environ,'proof_scope',WF);equivalent()
 prior=verify_previous();live=ret.live();req(live==expected(),'independent retained raw 11 replay differs')
 print(json.dumps({**prior,'freshNativeCredit':False,'signedReleaseCredit':False,'caseAdmitted':False,'freshExecution':False},sort_keys=True))
if __name__=='__main__':main()
