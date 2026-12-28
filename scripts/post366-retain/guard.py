"""Private draft only. No current authorization or executable hosted route."""
import json, pathlib, re, hashlib, importlib.util
PARENT='a005f610b14ff1d3afe0f501bdf67b56d5bc3951'
HEAD='ce799f200f4fdafba7ad875a59161272e44fe163'
TREE='ed41ccadf2c9c63c524b8c69007d11a85a6fcc9b'
UNION='a7cd96340a8864fb6f49a4144c4d7e841a95c148'
BRANCH='test/e2e-current-agent-accessibility-maintenance'
REPO='flowforever/GitEverything'; RID=1460836179
SLOTS=('linux','windows','macos')
def req(x,m):
    if not x:raise ValueError(m)
def module(root,name):
    s=importlib.util.spec_from_file_location(name,pathlib.Path(root)/'scripts'/name);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
def verify_remote(base,source,pr,get_commit):
    req(all(isinstance(k,str) and re.fullmatch('[a-f0-9]{40}',k) and k not in ('0'*40,HEAD,PARENT) for k in (base,source)) and base!=source,'actual merged SHA and source required')
    req(pr['number']==366 and pr['merged'] is True and pr['state']=='closed' and pr['merge_commit_sha']==base and pr['head']['sha']==HEAD and pr['head']['ref']=='test/e2e-current-mr-wt-diff-maintenance' and pr['base']['sha']==PARENT and pr['base']['ref']=='master' and all(pr[k]['repo']['id']==RID and pr[k]['repo']['full_name']==REPO for k in ('base','head')),'prior live merged source')
    for sha, parents in ((base,[PARENT]),(source,[PARENT,HEAD])):
        o=get_commit(sha);req(o['sha']==sha and o['tree']['sha']==TREE and [x['sha'] for x in o['parents']]==parents,'prior tree/parents')
def consumer(slot,z,ctx,fp,pairmod):
    data=json.loads(z.read('packaged-'+slot+'-evidence.json'));d=json.loads(z.read('pr-candidate-pair.json'))
    ex=dict(sourceSha=ctx['source'],sourceTree=TREE,baseSha=PARENT,headSha=HEAD,prNumber=366,job='packaged-'+slot,runId=str(ctx['run']),attempt=str(ctx['attempt']))
    req(data['sourceSha']==ctx['source'] and data['githubRunId']==str(ctx['run']) and data['platform']==slot and data['layer']=='packaged-pr-candidate' and data['packagePair']==dict(oldVersion='0.15.111',candidateVersion='0.15.112',layer='packaged-pr-candidate',candidate=True,pair=d),'prior package pair/source')
    req(all(d[k]==v for k,v in ex.items()) and all(d[k] is False for k in ('caseAdmitted','releaseVerified','stableUpdaterContinuity')),'prior package source/credit')
    r=d['reuse'];pairmod.verify_post365_reuse(d,r,slot)
    req(r['policy']==pairmod.POST365_POLICY and all(r[k] is False for k in ('caseResultsReused','releaseVerified','stableUpdaterContinuity','caseAdmitted')) and all(r['currentSource'][k]==v for k,v in ex.items()) and r['currentSource']['inputFingerprint']==r['currentSource']['priorInputFingerprint']==fp,'same input prior receipt')
    checks=data['checks'];req(len(checks)=={'linux':3,'windows':5,'macos':3}[slot] and all(x['result']=='passed' for x in checks) and set(x['id'] for x in checks)==({'GE-NAT-001','GE-NAT-004','GE-NAT-006'} if slot=='windows' else {'GE-NAT-004','GE-NAT-006'}),'incomplete prior actual checks')
    profiles=[json.loads(z.read('profile-preservation-'+x+'.json')) for x in ('old','upgrade','rollback')]
    req(all(sum(x is True for x in d.values())==7 for d in profiles) and len({x['sessionSha256'] for x in profiles})==1,'profile mismatch')
    windows=[json.loads(z.read(n)) for n in z.namelist() if n.startswith('window-identity-') and n.endswith('.json')]
    req(len(windows)==3 and len({x['initial']['pid'] for x in windows})==3,'window mismatch')
    return dict(source=ex,checks=len(checks),candidateAsset=d['candidateAsset'],historicalOnly=True)
def packages(root,base,prior,get_pr,get,logs):
    verify_remote(base,prior['source'],json.loads(get_pr('pulls/366')),lambda sha:json.loads(get('git/commits/'+sha)))
    p=module(root,'e2e-post365-evidence-reuse.py');scope=module(root,'e2e-post365-scope.py');pairmod=module(root,'e2e-packaged-pair.py');api=p.api
    fp=scope.fingerprint(root,base);req(fp==scope.BASE_FINGERPRINT,'unchanged prior input fingerprint')
    req(set(prior['packages'])==set(SLOTS),'all three actual receipts mandatory')
    ctx=dict(run=prior['run'],attempt=prior['attempt'],head=HEAD,source=prior['source'])
    run=json.loads(get(f"actions/runs/{ctx['run']}"))
    req(run['id']==ctx['run'] and run['run_attempt']==ctx['attempt'] and run['head_sha']==HEAD and run['head_branch']=='test/e2e-current-mr-wt-diff-maintenance' and run['event']=='pull_request' and run['path'].split('@')[0]==api.WORKFLOW and run['repository']['id']==run['head_repository']['id']==RID and run['status']=='completed' and run['conclusion']=='success','exact final prior workflow')
    jobs=api.listed(get,f"actions/runs/{ctx['run']}/attempts/{ctx['attempt']}/jobs",'jobs'); arts=api.listed(get,f"actions/runs/{ctx['run']}/artifacts",'artifacts')
    roster={'proof_scope','contract','renderer','baseline-readiness'}|{'native-'+s for s in SLOTS}|{'packaged-'+s for s in SLOTS}
    by={j['name']:j for j in jobs};req(set(by)==set(prior['jobs'])==roster and len(by)==len(jobs),'exact job roster')
    for n,j in by.items():
        skip=n.startswith('native-') or n=='baseline-readiness'
        req(j['id']==prior['jobs'][n] and j['status']=='completed' and j['conclusion']==('skipped' if skip else 'success'),'prior unsuccessful/mismatched job')
        if not skip:api.validate_job(j,n,ctx,True)
    result={}
    for s in SLOTS:
        j=by['packaged-'+s]
        for n in (f'Authenticate exact prior sealed candidate ({s})','Reverify prior candidate signatures and stage current consumer',{'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}[s]):
            step=api.exact_one(j['steps'],n,'actual prior stage');req(step['status']=='completed' and step['conclusion']=='success','missing actual stage')
        build=api.exact_one(j['steps'],f'Build and verify one disposable candidate installer ({s})','prior build');req(build['conclusion']=='skipped','unexpected prior rebuild')
        pin=prior['packages'][s];req(pin['name']==f"e2e-packaged-{s}-{ctx['run']}-attempt-{ctx['attempt']}",'artifact name')
        raw=p.prior_parser.raw_archive(pin,ctx,arts,j,get,logs)
        with p.prior_parser.strict_archive(raw,pin) as z:result[s]=consumer(s,z,ctx,fp,pairmod)
    return dict(packages=result,freshPackageRun=False,caseAdmitted=False,releaseVerified=False)
if __name__=='__main__':raise SystemExit('UNFINALIZED: actual approved merge, independently authenticated raw Mac and Linux/Windows proof, native proof, scope and CI topology still mandatory.')
