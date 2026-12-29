"""Exact #366 mixed-attempt proof; no current admission. Independent hosted route still needed."""
import json, hashlib, re, pathlib, importlib.util
import guard as g
RUN=52397810005; SOURCE='3b25db8ab63ec5ed3e38e722d6e440599523705a'; FP='adcf2bd638040f5853930dcb1f8928e8d76c950ec9f95f130447cf40c32e534f'
ORIGINAL={'proof_scope':162078339920,'contract':162078339901,'renderer':162078339790,'packaged-linux':162078339348,'packaged-windows':162078339786,'packaged-macos':162078339832}
MAC2=162087730288
# artifactId/metadataSize/sha256/members, original actual producer job+attempt bound.
RAW={
'proof_scope':(1,162078339920,18093480832,1198,'9bf9e825527f5a242f067cf0eb2d0b2402b150dea47e9ee87b13ba5af41046cf',1,'e2e-pr-native-repin'),
'contract':(1,162078339901,18094655470,274476,'7f7c1315b1b1d7d0fcb59a41d06907be5bc4de0400c100f609d7c125162816a3',3,'e2e-contract'),
'renderer':(1,162078339790,18094115440,15444988,'7a4a3f14d320707fa3ededd56c22e09b162a0b0aa00280a42ec2aecc4612258e',117,'e2e-renderer'),
'packaged-linux':(1,162078339348,18090969628,908724,'e055d34990e87939474e1cc3327119285f4545d629b0eefd40338451e4dfb50f',44,'e2e-packaged-linux'),
'packaged-windows':(1,162078339786,18093925670,135075,'e99e4df05dc2d84ef5ee70db7da6b11c3aee48ef48538ebfe7c055289749d54f',21,'e2e-packaged-windows'),
'packaged-macos':(2,MAC2,18092019606,349273,'faa7c174f848c38a59a98c38319e666d53d1c7c798e703a0c1eb90831c970dcb',32,'e2e-packaged-macos')}
ROSTER=set(ORIGINAL)|{'native-linux','native-windows','native-macos','baseline-readiness'}
def source_ctx(attempt):return dict(run=RUN,attempt=attempt,source=SOURCE,head=g.HEAD)
def pin(name):
    attempt,job,id,size,sha,members,prefix=RAW[name]
    return dict(artifactId=id,metadataSize=size,sha256=sha,members=members,name=f'{prefix}-{RUN}-attempt-{attempt}')
def require_run(run):
    g.req(run['id']==RUN and run['run_attempt']==2 and run['head_sha']==g.HEAD and run['head_branch']=='test/e2e-current-mr-wt-diff-maintenance' and run['event']=='pull_request' and run['path'].split('@')[0]=='.github/workflows/e2e-regression.yml' and run['repository']['id']==run['head_repository']['id']==g.RID and run['status']=='completed' and run['conclusion']=='success','wrong exact final #366 run')
def validate_original_jobs(api,rows1,rows2):
    # A targeted rerun's REST latest jobs may synthesize new IDs for successes
    # copied from attempt1. Never use them as actual artifact producers.
    b1={j['name']:j for j in rows1};b2={j['name']:j for j in rows2}
    g.req(set(b1)==ROSTER and len(b1)==len(rows1),'wrong original attempt1 roster')
    g.req(set(b2) in ({'packaged-macos'},ROSTER) and len(b2)==len(rows2),'unexpected attempt2 roster')
    for n,i in ORIGINAL.items():
        j=b1[n];g.req(j['id']==i and j['run_id']==RUN and j['run_attempt']==1 and j['status']=='completed','wrong original attempt1 actual job')
        if n=='packaged-macos':g.req(j['conclusion']=='cancelled' and not j.get('steps'),'attempt1 Mac unexpectedly executed')
        else:api.validate_job(j,n,source_ctx(1),success=True)
    for n in ROSTER-set(ORIGINAL):
        j=b1[n];g.req(j['run_id']==RUN and j['run_attempt']==1 and j['status']=='completed' and j['conclusion']=='skipped','unexpected original native/baseline result')
    m=b2['packaged-macos'];g.req(m['id']==MAC2 and m['run_id']==RUN and m['run_attempt']==2,'wrong actual Mac retry')
    api.validate_job(m,'packaged-macos',source_ctx(2),success=True)
    if set(b2)==ROSTER:
        for n in ROSTER-{'packaged-macos'}:
            j=b2[n];g.req(j['status']=='completed' and j['conclusion']==('success' if n in ORIGINAL else 'skipped'),'effective retry roster differs')
    return {**{n:b1[n] for n in ORIGINAL if n!='packaged-macos'},'packaged-macos':m}
def verify_actual_package(slot,z,pair):
    ctx=source_ctx(2 if slot=='macos' else 1)
    d=json.loads(z.read('pr-candidate-pair.json'));report=json.loads(z.read('packaged-'+slot+'-evidence.json'))
    g.req(d['schemaVersion']==report['schemaVersion']==1 and d['platform']==slot and d['oldVersion']=='0.15.111' and d['candidateVersion']=='0.15.112' and d['channel']=='unpublished-disposable-pr-candidate','wrong package consumer schema')
    if slot=='windows':g.req(report['outcome']=='subchecks-passed','Windows prior actual result failed')
    r=d['reuse'];old=json.loads(z.read('prior-producer-pair.json'))
    digest=lambda b:hashlib.sha256(b).hexdigest()
    g.req(r==json.loads(z.read('reuse-provenance.json')) and digest(z.read('prior-producer-pair.json'))==r['priorPairSha256'],'detached reuse provenance mismatch')
    g.req(all(d[k]==old[k] for k in ('oldAsset','candidateAsset','signing')),'prior sealed asset/signature binding mismatch')
    for path,key in (('candidate-config.json','candidateConfigSha256'),('candidate-public-key.b64','candidatePublicKeySha256')):
        g.req(digest(z.read(path))==d['signing'][key],'candidate config/key mismatch')
    g.req(digest(z.read('candidate-installer.sig'))==d['candidateAsset']['signatureSha256'] and d['signing']['oldStableSignatureVerified'] is True and d['signing']['ephemeralCandidateSignatureVerified'] is True,'signature receipt mismatch')
    return g.consumer(slot,z,ctx,FP,pair)
def verify_live(root,base,get_pr,get,logs):
    g.verify_remote(base,SOURCE,json.loads(get_pr('pulls/366')),lambda sha:json.loads(get('git/commits/'+sha)))
    p=g.module(root,'e2e-post365-evidence-reuse.py');scope=g.module(root,'e2e-post365-scope.py');pair=g.module(root,'e2e-packaged-pair.py');api=p.api
    g.req(scope.fingerprint(root,base)==scope.BASE_FINGERPRINT==FP,'prior unchanged input fingerprint')
    require_run(json.loads(get(f'actions/runs/{RUN}')))
    orig=api.listed(get,f'actions/runs/{RUN}/attempts/1/jobs','jobs');retry=api.listed(get,f'actions/runs/{RUN}/attempts/2/jobs','jobs')
    actual=validate_original_jobs(api,orig,retry)
    artifacts=api.listed(get,f'actions/runs/{RUN}/artifacts','artifacts')
    # Explicitly bind the direct original jobs by ID, attempt listings, and upload logs.
    # Scope/contract/renderer prior job successes are authenticated but new test run is still mandatory.
    retained={}
    for s in g.SLOTS:
        name='packaged-'+s; j=actual[name]
        for n in (f'Authenticate exact prior sealed candidate ({s})','Reverify prior candidate signatures and stage current consumer',{'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}[s]):
            step=api.exact_one(j['steps'],n,'actual prior stage');g.req(step['status']=='completed' and step['conclusion']=='success','missing actual prior stage')
        b=api.exact_one(j['steps'],f'Build and verify one disposable candidate installer ({s})','prior build');g.req(b['status']=='completed' and b['conclusion']=='skipped','unexpected build')
        raw=p.prior_parser.raw_archive(pin(name),source_ctx(RAW[name][0]),artifacts,j,get,logs)
        with p.prior_parser.strict_archive(raw,pin(name)) as z:retained[s]={'jobId':j['id'],'artifact':pin(name),'attempt':RAW[name][0],**verify_actual_package(s,z,pair)}
    name='proof_scope'; raw=p.prior_parser.raw_archive(pin(name),source_ctx(1),artifacts,actual[name],get,logs)
    with p.prior_parser.strict_archive(raw,pin(name)) as z:
        g.req(z.namelist()==['ge-pr-native-repin.json'],'unexpected #366 repin archive');nr=json.loads(z.read('ge-pr-native-repin.json'))
    g.req(all(nr[k] is False for k in ('freshNativeRun','nativeCredit','caseAdmitted','releaseVerified')) and nr['originalRun']==p.RUN and nr['originalHead']==p.HEAD and nr['originalSource']==p.SOURCE and nr['originalTree']==p.TREE,'wrong original native source')
    now=nr['currentSource'];g.req(all(now[k]==v for k,v in dict(sourceSha=SOURCE,sourceTree=g.TREE,baseSha=g.PARENT,headSha=g.HEAD,prNumber=366,job='proof_scope',runId=str(RUN),attempt='1',inputFingerprint=FP,priorInputFingerprint=FP).items()),'wrong #366 repin own source')
    oldp=p.pins();oldctx,oldjobs,oldarts=p.prior(get);native={}
    for s in g.SLOTS:
        np=oldp['native'][s];j=oldjobs['native-'+s];step=api.exact_one(j['steps'],np['step'],'original actual native consumer');g.req(step['status']=='completed' and step['conclusion']=='success','original native failed')
        raw=p.prior_parser.raw_archive(np,oldctx,oldarts,j,get,logs)
        native[s]={'jobId':j['id'],'artifact':{k:np[k] for k in ('artifactId','name','metadataSize','sha256')},**p.verify_native_archive(s,raw,np)}
        seal=oldp['entries'][s];a=api.exact_one(oldarts,seal['name'],'original sealed installer metadata');direct=json.loads(get(f"actions/artifacts/{seal['artifactId']}"));expected={k:seal[k] for k in ('artifactId','name','sha256','metadataSize')}
        g.req(api.validate_artifact(a,seal['name'],oldctx)==api.validate_artifact(direct,seal['name'],oldctx)==expected and a['workflow_run']['head_repository_id']==direct['workflow_run']['head_repository_id']==g.RID,'original sealed metadata mismatch')
        p.m.upload(logs(f"actions/jobs/{oldjobs['packaged-'+s]['id']}/logs"),seal['name'],expected)
    g.req(native==nr['historicalResults'],'original actual native reports differ from #366 retained')
    return dict(packages=retained,native=native,priorSource=SOURCE,priorRun=RUN,productInputFingerprint=FP,freshPackageRun=False,freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False,stableUpdaterContinuity=False)
if __name__=='__main__':raise SystemExit('PRIVATE TEMPLATE: actual approved squash and exact current branch scope still required.')
