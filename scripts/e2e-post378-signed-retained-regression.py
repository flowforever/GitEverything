"""Exact prior #378 current-product regression retention for one signed-only cohort."""
import hashlib,importlib.util,json,os,pathlib,re
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
 s=importlib.util.spec_from_file_location(name,ROOT/'scripts'/name);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
scope=load('e2e-post378-signed-evidence-scope.py');h=load('e2e-historical-scope-audit.py');api=load('e2e-historical-proof-primitives.py');req=h.req
BASE=scope.BASE;BRANCH=scope.BRANCH
PREVIOUS_BASE='20c054cec1e8104ff07066819bd16c46a04b01de';PREVIOUS_HEAD='433b1df2e0e68acc55b35c24abd53e50f6e71faf';PREVIOUS_SOURCE='422313d89d9e6bf0c9464882e0c7846e2bfbb3ca';TREE='eb666eefccda6119383b02f05f05236fba5480eb';PREVIOUS_BRANCH='fix/agent-history-safe-recovery-static-docs'
REG_RUN=52533592766;RET_JOB=162533046760;SCOPE_JOB=162533047245
REG_LOG='808c31306672a4bdcbbc284508f86d808b8da9124e4e6e4bc571845b3af39194';REG_BYTES=89097
WF='.github/workflows/e2e-regression.yml'
CR={'contract':(162533047518,18149413594,275655,'64bb2045b5f95bd8398b6b78731f2e67287b5d2f0c3efdeadac9ff685b98b4c8',3,5771),'renderer':(162533047439,18149398108,15447130,'4a8520f49c5afed20df1acd2eefb3dc9ab447621a869b54842da57a239a6219a',120,188)}
EXPECTED=[
 {'caseAdmitted':False,'checks':3,'consumerArtifact':18140115565,'freshConsumer':False,'freshPackageBuild':False,'oldJob':162441104700,'sealedArtifact':18138699110,'slot':'linux'},
 {'caseAdmitted':False,'checks':5,'consumerArtifact':18140320755,'freshConsumer':False,'freshPackageBuild':False,'oldJob':162441104683,'sealedArtifact':18140435056,'slot':'windows'},
 {'caseAdmitted':False,'checks':3,'consumerArtifact':18141487543,'freshConsumer':False,'freshPackageBuild':False,'oldJob':162441104560,'sealedArtifact':18141877934,'slot':'macos'},
 {'caseAdmitted':False,'checks':19,'freshExecution':False,'nativeArtifact':18145573271,'oldJob':162506115962,'priorRetainedConsumer':True,'producerArtifact':18145295730,'slot':'native-linux'},
 {'caseAdmitted':False,'checks':19,'freshExecution':False,'nativeArtifact':18139119970,'oldJob':162441339630,'slot':'native-windows'},
 {'caseAdmitted':False,'checks':19,'freshExecution':False,'nativeArtifact':18141660860,'oldJob':162441339652,'slot':'native-macos'}]
def git(*args):return scope.git(ROOT,*args).decode().strip()
def current_route(e,job,wf):
 req(e.get('GITHUB_EVENT_NAME')=='pull_request' and e.get('GITHUB_JOB')==job and e.get('RUNNER_OS')=='Linux' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('GITHUB_HEAD_REF')==BRANCH and scope.classify(ROOT,e),'wrong exact retained evidence route')
 event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_text());number=event['number'];ref=f'refs/pull/{number}/merge'
 req(type(number)is int and number>378 and e.get('GITHUB_REF')==ref and e.get('GITHUB_WORKFLOW_REF')==h.REPO+'/'+wf+'@'+ref and e.get('GITHUB_WORKFLOW_SHA')==e.get('GITHUB_SHA'),'wrong exact current PR workflow')
 return number
def previous(get,wf,run,get_pr=None):
 if get_pr is None:get_pr=load('e2e-post371-fixture-predecessor.py').exact_pr_get
 pr=h.parse(get_pr('pulls/378'));req(pr['number']==378 and pr['state']=='closed' and pr['merged'] is True and pr['merge_commit_sha']==BASE and pr['base']['sha']==PREVIOUS_BASE and pr['head']['sha']==PREVIOUS_HEAD and pr['head']['ref']==PREVIOUS_BRANCH and pr['head']['repo']['id']==pr['base']['repo']['id']==h.REPO_ID,'wrong exact merged #378')
 for c,parents in ((BASE,[PREVIOUS_BASE]),(PREVIOUS_SOURCE,[PREVIOUS_BASE,PREVIOUS_HEAD])):
  x=h.parse(get('git/commits/'+c));req(x['sha']==c and x['tree']['sha']==TREE and [y['sha'] for y in x['parents']]==parents,'wrong exact prior source ancestry')
 x=h.parse(get('git/commits/'+PREVIOUS_HEAD));req(x['sha']==PREVIOUS_HEAD and x['tree']['sha']==TREE,'wrong exact prior final head')
 r=h.parse(get(f'actions/runs/{run}'));req(r['id']==run and r['run_attempt']==1 and r['head_sha']==PREVIOUS_HEAD and r['head_branch']==PREVIOUS_BRANCH and r['event']=='pull_request' and r['path'].split('@')[0]==wf and r['repository']['id']==r['head_repository']['id']==h.REPO_ID and r['status']=='completed' and r['conclusion']=='success','wrong exact successful prior workflow')
 req(git('rev-parse',BASE+'^{tree}')==TREE,'wrong exact local merged tree')
 return h.jobs_of(get,run)
def retention_log(raw):
 b=raw.decode('utf-8').replace('\r\n','\n').encode();req(len(b)==REG_BYTES and hashlib.sha256(b).hexdigest()==REG_LOG,'wrong exact prior retention log bytes')
 rows=b.decode().splitlines();req(sum(x.endswith(' '+PREVIOUS_SOURCE) for x in rows)==1,'prior retained checkout source differs')
 receipts=[h.parse(x[x.index('{"caseAdmitted":'):]) for x in rows if '{"caseAdmitted": false, "checks":' in x]
 req(receipts==EXPECTED,'wrong six retained actual results')
 return receipts
def cr_raw(raw,kind):
 _,aid,size,digest,members,count=CR[kind]
 with h.open_zip(raw,size,digest) as z:
  req(len(z.namelist())==members,'wrong current prior archive roster');get=lambda n:h.parse(z.read(n))
  d=get(kind+'-case-evidence.json');req(d['sourceSha']==PREVIOUS_SOURCE and d['sourceTree']==TREE and str(d['githubRunId'])==str(REG_RUN) and d['sourceIdentity']['sourceSha']==PREVIOUS_SOURCE and d['sourceIdentity']['sourceTree']==TREE,'wrong exact current prior test source')
  if kind=='contract':
   v=get('vitest-report.json')
   req(d['outcome']=='passed' and d['actualTests']=={'total':count,'passed':count,'failed':0,'pending':0} and d['reportSha256']==hashlib.sha256(z.read('vitest-report.json')).hexdigest() and v['success'] is True and v['numTotalTests']==v['numPassedTests']==count and v['numFailedTests']==v['numPendingTests']==0 and sum(len(t['assertionResults']) for t in v['testResults'])==count and all(a['status']=='passed' for t in v['testResults'] for a in t['assertionResults']),'actual prior contract assertion scope differs')
  else:
   req(d['outcome']=='subchecks-passed' and d['errors']==[] and len(d['checks'])==len({(r['id'],r['suite'],r['check'],r['variant']) for r in d['checks']})==count and all(r['result']=='passed' for r in d['checks']),'actual prior Renderer marker scope differs')
   suite=get('browser-suite-result.json');req(suite['sourceSha']==PREVIOUS_SOURCE and suite['sourceTree']==TREE and suite['conclusion']=='passed','wrong prior full renderer suite')
  return {'artifact':aid,'checks':count,'freshExecution':False}
def equivalent():
 req(scope.git(ROOT,'diff','--name-only','--no-renames',BASE,'HEAD','--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','test/apple-repo-browser','test/apple-review-browser','vite.config.ts','vitest.config.ts','index.html','.node-version','patches','biome.json')==b'','current product/fixture changed')
def verify_previous(get=api.metadata_get,logs=api.read_upload_job_log):
 jobs=previous(get,WF,REG_RUN)
 h.exact_job(jobs,RET_JOB,'successor_retention',REG_RUN,PREVIOUS_HEAD,('Authenticate exact successful previous','Require all six authenticated old slot outputs'))
 h.exact_job(jobs,SCOPE_JOB,'proof_scope',REG_RUN,PREVIOUS_HEAD)
 skips={'packaged-linux','packaged-macos','packaged-windows','native-linux','native-macos','native-windows','baseline-readiness'}
 req(len(jobs)==11 and set(j['name'] for j in jobs)==skips|{'proof_scope','successor_retention','contract','renderer'},'wrong previous job roster')
 for name in skips:
  j=next(j for j in jobs if j['name']==name);req(j['run_id']==REG_RUN and j['head_sha']==PREVIOUS_HEAD and j['run_attempt']==1 and j['status']=='completed' and j['conclusion']=='skipped' and not j.get('steps'),'wrong previous skipped job')
 receipts=retention_log(logs(f'actions/jobs/{RET_JOB}/logs'));arts=h.arts_of(get,REG_RUN);req({x['id'] for x in arts}=={v[1] for v in CR.values()},'wrong previous artifact roster')
 out={}
 for kind,(job,aid,size,dig,_,_) in CR.items():
  step='Full Vitest run with explicit named contract subchecks' if kind=='contract' else 'Run all existing renderer suites on production components'
  h.exact_job(jobs,job,kind,REG_RUN,PREVIOUS_HEAD,(step,'Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
  name=f'e2e-{kind}-{REG_RUN}-attempt-1';h.exact_artifact(get,arts,REG_RUN,PREVIOUS_HEAD,aid,name,size,dig)
  # exact actual upload log binding (uses logs, not metadata JSON)
  h.old.verify_upload_job(logs(f'actions/jobs/{job}/logs'),name,{'artifactId':aid,'sha256':dig})
  out[kind]=cr_raw(get(f'actions/artifacts/{aid}/zip'),kind)
 return {'priorRun':REG_RUN,'priorSource':PREVIOUS_SOURCE,'priorTree':TREE,'retentionJob':RET_JOB,'retentionLogSha256':REG_LOG,'retained':receipts,'contractRenderer':out,'freshExecution':False,'freshPackageBuild':False,'caseAdmitted':False}
def main():
 current_route(os.environ,'proof_scope',WF);equivalent();print(json.dumps(verify_previous(),sort_keys=True))
if __name__=='__main__':main()
