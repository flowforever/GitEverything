"""Retain actual previous #371 DMG fixture on exact seven evidence-only PR."""
import hashlib,importlib.util,json,os,pathlib,re
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO='flowforever/GitEverything';BASE='4f96949d91202bbd7b57c26a2caee21fad082305';BRANCH='test/e2e-historical-contract-renderer-closure'
WF='.github/workflows/preview-updater-check.yml'
PINS={'scripts/e2e-post371-fixture-predecessor.py':'767f5e950fd2b4d9cc5329fc1138338b0a4f22732ff086850b85c0c986fc2bd3','scripts/e2e-historical-proof-primitives.py':'8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a'}
def req(ok,msg):
 if not ok:raise ValueError(msg)
def module(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def main():
 for n,digest in PINS.items():
  p=ROOT/n;req(p.is_file() and not p.is_symlink() and hashlib.sha256(p.read_bytes()).hexdigest()==digest,'prior exact verifier changed')
 e=os.environ;scope=module('scope',ROOT/'scripts/e2e-post371-evidence-scope.py')
 req(scope.BASE==BASE and scope.BRANCH==BRANCH and scope.classify(ROOT,e),'wrong exact combined evidence source')
 head=scope.git(ROOT,'rev-parse','HEAD').decode().strip();tree=scope.git(ROOT,'rev-parse','HEAD^{tree}').decode().strip()
 req(e.get('GITHUB_EVENT_NAME')=='pull_request' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS') == 'Linux' and e.get('GITHUB_JOB')=='dmg_scope' and e.get('GITHUB_SHA')==head==e.get('GITHUB_WORKFLOW_SHA'),'wrong hosted retained DMG route')
 event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_bytes());n=event['number'];pr=event['pull_request'];candidate=pr['head']['sha'];ref=f'refs/pull/{n}/merge'
 req(type(n)is int and n>371 and re.fullmatch('[a-f0-9]{40}',candidate) and e.get('GITHUB_REF')==ref and e.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WF+'@'+ref,'wrong exact current PR route')
 prior=module('predecessor',ROOT/'scripts/e2e-post371-fixture-predecessor.py');api=module('historical',ROOT/'scripts/e2e-historical-proof-primitives.py')
 prior.pr_identity(pr,n,BASE,candidate,BRANCH);live=json.loads(prior.exact_pr_get(f'pulls/{n}'));prior.pr_identity(live,n,BASE,candidate,BRANCH)
 req(live['state']=='open' and live['merged'] is False and live['merge_commit_sha']==head and scope.git(ROOT,'show','-s','--format=%P',head).decode().split()==[BASE,candidate] and scope.git(ROOT,'rev-parse',candidate+'^{tree}').decode().strip()==tree,'wrong exact current merge')
 prior.fixture_equivalence(ROOT,scope,head)
 authenticated=prior.verify_remote(prior.exact_pr_get,api.metadata_get,api.listed,api.validate_job,api.read_upload_job_log,prior.parser(ROOT))
 run=e.get('GITHUB_RUN_ID','');attempt=e.get('GITHUB_RUN_ATTEMPT','');req(re.fullmatch('[1-9][0-9]*',run) and int(run)>prior.RUN and re.fullmatch('[1-9][0-9]*',attempt),'wrong current run/attempt')
 receipt={**authenticated,'currentSource':head,'currentTree':tree,'currentBase':BASE,'currentHead':candidate,'currentPr':n,'currentRun':run,'currentAttempt':attempt,'currentJob':'dmg_scope','currentWorkflowRef':e['GITHUB_WORKFLOW_REF'],'caseAdmitted':False,'nativeCredit':False,'freshDmgFixtureRun':False,'releaseVerified':False}
 with (pathlib.Path(e['RUNNER_TEMP'])/'ge-post371-dmg-retained.json').open('x') as out:json.dump(receipt,out,sort_keys=True,indent=2)
 with pathlib.Path(e['GITHUB_OUTPUT']).open('a') as out:out.write('exact_retained=true\n')
if __name__=='__main__':main()
