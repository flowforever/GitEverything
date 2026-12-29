"""Exact #367 predecessor proof. Retained historical receipts are not fresh tests."""
import json,pathlib,re,sys
ROOT=pathlib.Path(__file__).resolve().parents[2]
REPO='flowforever/GitEverything';RID=1460836179
BRANCH='test/e2e-current-ai-agent-interactions'
OLD_BRANCH='test/e2e-current-agent-accessibility-maintenance'
BASE366='05b0ee65d31f40ecc50317f6171f9095982dc9db'
HEAD='e5371c3ca1caad9590a586b15a9a69c92917f8eb'
TREE='b25b02a53e7bf78bb6c99ed50715d98bb00e0ad1'
SOURCE='68ecd73055dac0ac2dae30d27d54628017bf99bc'
RUN=52407925506;ATTEMPT=1
PROOF_JOB=162112466786
PROOF_PIN=dict(artifactId=18096008006,metadataSize=1965,sha256='8278a3ef181f774713cc19b627ef79aa098fe622d4230e16721ad7a437f8a6aa',members=1,name='e2e-post366-retained-52407925506-attempt-1')
EXECUTED={'renderer':162112466137,'contract':162112466545,'proof_scope':PROOF_JOB}
SKIPPED={'packaged-linux':162112468005,'packaged-windows':162112468434,'packaged-macos':162112468394,'native-linux':162112865846,'native-windows':162112864548,'native-macos':162112865884,'baseline-readiness':162117110259}
def req(ok,msg):
    if not ok:raise ValueError(msg)
def old_modules(root):
    directory=str(root/'scripts/post366-retain')
    if directory not in sys.path:sys.path.insert(0,directory)
    import guard as oldg,mixed as oldmix
    req(pathlib.Path(oldg.__file__).resolve()==root/'scripts/post366-retain/guard.py' and pathlib.Path(oldmix.__file__).resolve()==root/'scripts/post366-retain/mixed.py','wrong old proof helpers')
    return oldg,oldmix
def verify_remote(base,get_pr,get):
    req(isinstance(base,str) and re.fullmatch('[a-f0-9]{40}',base) and base not in (HEAD,BASE366,SOURCE,'0'*40),'actual approved #367 squash required')
    pr=json.loads(get_pr('pulls/367'))
    req(pr['number']==367 and pr['merged'] is True and pr['state']=='closed' and pr['merge_commit_sha']==base and pr['head']['sha']==HEAD and pr['head']['ref']==OLD_BRANCH and pr['base']['sha']==BASE366 and pr['base']['ref']=='master' and all(pr[k]['repo']['id']==RID and pr[k]['repo']['full_name']==REPO for k in ('base','head')),'wrong actual merged #367')
    for ref,parents in ((base,[BASE366]),(SOURCE,[BASE366,HEAD])):
        c=json.loads(get('git/commits/'+ref))
        req(c['sha']==ref and c['tree']['sha']==TREE and [x['sha'] for x in c['parents']]==parents,'wrong exact #367 source/parent')
def ctx():return dict(run=RUN,attempt=ATTEMPT,head=HEAD,source=SOURCE)
def verify_run(run):
    req(run['id']==RUN and run['run_attempt']==1 and run['head_sha']==HEAD and run['head_branch']==OLD_BRANCH and run['event']=='pull_request' and run['path'].split('@')[0]=='.github/workflows/e2e-regression.yml' and run['repository']['id']==run['head_repository']['id']==RID and run['status']=='completed' and run['conclusion']=='success','wrong actual #367 daily run')
def verify_jobs(api,rows):
    by={x['name']:x for x in rows};req(set(by)==set(EXECUTED)|set(SKIPPED) and len(by)==len(rows),'unexpected actual #367 job roster')
    for n,i in EXECUTED.items():
        req(by[n]['id']==i,'wrong actual #367 job ID');api.validate_job(by[n],n,ctx(),True)
    for n,i in SKIPPED.items():
        x=by[n];req(x['id']==i and x['run_id']==RUN and x['run_attempt']==1 and x['status']=='completed' and x['conclusion']=='skipped','unexpected current package/native/readiness job')
    for n in ('Authenticate exact retained #366 predecessor (regression)','Require exact #366 retained proof without new test credit (regression)'):
        s=api.exact_one(by['proof_scope']['steps'],n,'actual #367 retained scope step');req(s['status']=='completed' and s['conclusion']=='success','missing actual #367 retention guard')
    return by
def verify_receipt(receipt,historical):
    current=dict(currentSource=SOURCE,currentTree=TREE,currentBase=BASE366,currentHead=HEAD,currentPr=367,currentRun=str(RUN),currentAttempt='1',currentJob='proof_scope',currentWorkflowRef=REPO+'/.github/workflows/e2e-regression.yml@refs/pull/367/merge')
    req(receipt=={**historical,**current},'actual #367 retained receipt differs from independently reauthenticated old package/native evidence')
    req(all(receipt[k] is False for k in ('freshPackageRun','freshNativeRun','nativeCredit','caseAdmitted','releaseVerified','stableUpdaterContinuity')),'old proof wrongly credits new work')
def verify_live(root,base,get_pr,get,logs):
    verify_remote(base,get_pr,get)
    oldg,oldmix=old_modules(root)
    p=oldg.module(root,'e2e-post365-evidence-reuse.py');api=p.api
    verify_run(json.loads(get(f'actions/runs/{RUN}')))
    by=verify_jobs(api,api.listed(get,f'actions/runs/{RUN}/attempts/1/jobs','jobs'))
    arts=api.listed(get,f'actions/runs/{RUN}/artifacts','artifacts')
    raw=p.prior_parser.raw_archive(PROOF_PIN,ctx(),arts,by['proof_scope'],get,logs)
    with p.prior_parser.strict_archive(raw,PROOF_PIN) as zip:
        req(zip.namelist()==['ge-post366-retained.json'],'wrong original #367 retained proof archive')
        prior=json.loads(zip.read('ge-post366-retained.json'))
    # Reauthenticate original #366 package consumers (Linux/Win attempt1,
    # actual Mac attempt2) and actual #365 native proof, not a chain-of-trust shortcut.
    historical=oldmix.verify_live(root,BASE366,get_pr,get,logs)
    verify_receipt(prior,historical)
    return dict(retainedHistorical=historical,authenticatedPredecessor=dict(run=RUN,attempt=1,source=SOURCE,tree=TREE,proofScopeJob=PROOF_JOB,artifact=PROOF_PIN,priorReceipt=prior),freshPackageRun=False,freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False,stableUpdaterContinuity=False)
