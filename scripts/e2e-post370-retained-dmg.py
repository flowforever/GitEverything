"""Retain the exact #369 fixture through #370 without new native credit."""
import hashlib, importlib.util, io, json, os, pathlib, re, subprocess, zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO='flowforever/GitEverything';RID=1460836179
BASE='5cb85acaaee1ef2204e9c26391fd0bbc492223a4';TREE='14938a79680577505db71d089ec4a9892b650db1'
OLD_BASE='0239ca0ae7d945330c0ec2f26d6e601eda1e831b';OLD_HEAD='4bcd364ec3b6148ee6f16fce5da79cbc45c0e0b8';OLD_SOURCE='ad0f7cac2f03b88d93dca17f9d714e8e4b67f6dc'
OLD_BRANCH='test/e2e-historical-signed-core-macos-restart-windows-sync';BRANCH='test/e2e-historical-signed-mr-native-cohort'
RUN=52441157303;JOB=162224280221;ART=18112235093
JOBS={'windows-fork-release-policy':162224279962,'offline-preview-updater':162224280355,'dmg_scope':JOB,'signed-macos-dmg-fixture':162224537176}
ART_NAME='e2e-post369-dmg-retained-52441157303-attempt-1';ART_SHA='472b7a14652385e54e28f0cbfbe8029f24626786e2280fca0135f97522d2436a';ART_BYTES=1035
MEMBER='ge-post369-dmg-retained.json';MEMBER_SHA='02e9513163f8b9a84f33397f49a3f7ccb804d6d5342377fab215ef2cc88004e0';MEMBER_BYTES=1659
WF='.github/workflows/preview-updater-check.yml'
PINS={'scripts/e2e-post369-retained-dmg.py':'2d3902a1a5dffb5ab13cfa7d089ce1c05b237864163255322cde1a52ed003e64','scripts/e2e-historical-proof-primitives.py':'8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a','scripts/e2e-signed-macos-restart-scope.py':'3dc1fb054497e8550e8b0a6aed7cbec9e15d3c995302674d87a229fa53c08ee7'}
def req(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def module(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def exact_pr(pr,n,base,head,branch):
    req(pr['number']==n and pr['base']['ref']=='master' and pr['base']['sha']==base and pr['head']['ref']==branch and pr['head']['sha']==head and all(pr[k]['repo']['id']==RID and pr[k]['repo']['full_name']==REPO for k in ('base','head')),'wrong current/prior PR identity')
def expected_prior(oldproof):
    return {**oldproof,'currentSource':OLD_SOURCE,'currentTree':TREE,'currentBase':OLD_BASE,'currentHead':OLD_HEAD,'currentPr':370,'currentRun':str(RUN),'currentAttempt':'1','currentJob':'dmg_scope','currentWorkflowRef':REPO+'/'+WF+'@refs/pull/370/merge'}
def receipt(raw,oldproof):
    req(len(raw)==ART_BYTES and sha(raw)==ART_SHA,'wrong #370 retained ZIP digest/size')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        req(z.namelist()==[MEMBER] and z.getinfo(MEMBER).file_size==MEMBER_BYTES and z.testzip() is None,'wrong #370 retained ZIP member/CRC')
        b=z.read(MEMBER)
    req(sha(b)==MEMBER_SHA and len(b)==MEMBER_BYTES,'wrong #370 retained receipt bytes')
    value=json.loads(b)
    req(value==expected_prior(oldproof) and all(value[k] is False for k in ('caseAdmitted','nativeCredit','freshDmgFixtureRun','releaseVerified')),'wrong #370 retained receipt semantics')
    return value
def log_check(raw,m):
    rows=m.actual_lines(raw);one=lambda pred,label:m.one(rows,pred,label)
    a=one(lambda x:x.startswith('[command]') and x.endswith('+'+OLD_SOURCE+':refs/remotes/pull/370/merge'),'exact #370 checkout fetch')
    b=one(lambda x:x==f'HEAD is now at {OLD_SOURCE[:8]} Merge {OLD_HEAD} into {OLD_BASE}','exact #370 checkout')
    c=one(lambda x:x==OLD_SOURCE,'exact #370 checkout SHA')
    d=one(lambda x:x==f'Uploading artifact: {ART_NAME}.zip','exact #370 upload')
    e=one(lambda x:x==f'Uploaded bytes {ART_BYTES}','exact #370 upload size')
    f=one(lambda x:x==f'SHA256 digest of uploaded artifact is {ART_SHA}','exact #370 upload digest')
    g=one(lambda x:x==f'Artifact {ART_NAME} successfully finalized. Artifact ID {ART}','exact #370 upload id')
    req(a<b<c<d<e<f<g,'wrong #370 artifact upload order')
def verify_predecessor(old,f):
    m=old.parser(ROOT);prior=old.verify_remote(old.exact_pr_get,f.metadata_get,f.listed,f.validate_job,f.read_upload_job_log,m)
    pr=json.loads(old.exact_pr_get('pulls/370'));exact_pr(pr,370,OLD_BASE,OLD_HEAD,OLD_BRANCH)
    req(pr['state']=='closed' and pr['merged'] is True and pr['merge_commit_sha']==BASE,'wrong actual #370 squash')
    for ref,parents in ((BASE,[OLD_BASE]),(OLD_SOURCE,[OLD_BASE,OLD_HEAD]),(OLD_HEAD,[OLD_BASE])):
        c=json.loads(f.metadata_get('git/commits/'+ref));req(c['sha']==ref and c['tree']['sha']==TREE and [p['sha'] for p in c['parents']]==parents,'wrong #370 source/tree/parents')
    r=json.loads(f.metadata_get(f'actions/runs/{RUN}'));req(r['id']==RUN and r['run_attempt']==1 and r['head_sha']==OLD_HEAD and r['head_branch']==OLD_BRANCH and r['event']=='pull_request' and r['path'].split('@')[0]==WF and r['repository']['id']==r['head_repository']['id']==RID and r['status']=='completed' and r['conclusion']=='success','wrong #370 preview run')
    ctx=dict(run=RUN,attempt=1,head=OLD_HEAD,source=OLD_SOURCE)
    jobs=f.listed(f.metadata_get,f'actions/runs/{RUN}/attempts/1/jobs','jobs');by={x['name']:x for x in jobs}
    req(set(by)==set(JOBS) and len(by)==len(jobs),'wrong #370 job roster')
    for name,i in JOBS.items():
        j=by[name];req(j['id']==i and j['head_sha']==OLD_HEAD,'wrong #370 job identity')
        f.validate_job(j,name,ctx,name!='signed-macos-dmg-fixture')
    req(by['signed-macos-dmg-fixture']['conclusion']=='skipped','wrong #370 reused fixture status')
    stages=by['dmg_scope']['steps']
    for n,name in ((8,'Authenticate exact retained'),(9,'Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9')):
        req(len([s for s in stages if s['number']==n and s['name']==name and s['status']=='completed' and s['conclusion']=='success'])==1,'missing actual #370 guard/upload step')
    a=f.exact_one(f.listed(f.metadata_get,f'actions/runs/{RUN}/artifacts','artifacts'),ART_NAME,'#370 receipt')
    proof=f.validate_artifact(a,ART_NAME,ctx);req(proof['artifactId']==ART and proof['sha256']==ART_SHA and proof['metadataSize']==ART_BYTES,'wrong #370 artifact metadata')
    log_check(f.read_upload_job_log(f'actions/jobs/{JOB}/logs'),m)
    v=receipt(f.metadata_get(f'actions/artifacts/{ART}/zip'),prior)
    return v

def unchanged(root,scope,head):
    marker=b'  signed-macos-dmg-fixture:\n';old=scope.git(root,'show',BASE+':'+WF);new=scope.git(root,'show',head+':'+WF)
    req(old.count(marker)==new.count(marker)==1 and old.split(marker)[1]==new.split(marker)[1],'native DMG fixture job changed')
    for a,b in ((OLD_BASE,BASE),(BASE,head)):
        req(subprocess.run(['git','-C',str(root),'diff','--quiet','--no-renames',a,b,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json','.github/scripts','.github/actions','.github/test-fixtures'],timeout=30).returncode==0,'native DMG fixture input changed')
def main():
    for n,d in PINS.items():
        p=ROOT/n;req(p.is_file() and not p.is_symlink() and sha(p.read_bytes())==d,'prior exact verifier changed')
    e=os.environ;scope=module('exact_post370_scope',ROOT/'scripts/e2e-post370-evidence-scope.py')
    req(scope.BASE==BASE and scope.BRANCH==BRANCH and scope.classify(ROOT,e),'wrong exact combined evidence source')
    head=scope.git(ROOT,'rev-parse','HEAD').decode().strip();tree=scope.git(ROOT,'rev-parse','HEAD^{tree}').decode().strip()
    req(e.get('GITHUB_EVENT_NAME')=='pull_request' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS')=='Linux' and e.get('GITHUB_JOB')=='dmg_scope' and e.get('GITHUB_SHA')==head==e.get('GITHUB_WORKFLOW_SHA'),'wrong hosted retained DMG route')
    event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_bytes());n=event['number'];pr=event['pull_request'];h=pr['head']['sha'];ref=f'refs/pull/{n}/merge'
    req(type(n)is int and n>370 and re.fullmatch('[a-f0-9]{40}',h) and e.get('GITHUB_REF')==ref and e.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WF+'@'+ref,'wrong current PR route')
    old=module('exact_old370_retention',ROOT/'scripts/e2e-post369-retained-dmg.py');f=module('exact_historical_http',ROOT/'scripts/e2e-historical-proof-primitives.py')
    exact_pr(pr,n,BASE,h,BRANCH);live=json.loads(old.exact_pr_get(f'pulls/{n}'));exact_pr(live,n,BASE,h,BRANCH)
    req(live['state']=='open' and live['merged'] is False and live['merge_commit_sha']==head and scope.git(ROOT,'show','-s','--format=%P',head).decode().split()==[BASE,h] and scope.git(ROOT,'rev-parse',h+'^{tree}').decode().strip()==tree,'wrong actual current merge')
    unchanged(ROOT,scope,head);prior=verify_predecessor(old,f)
    run=e.get('GITHUB_RUN_ID','');attempt=e.get('GITHUB_RUN_ATTEMPT','');req(re.fullmatch('[1-9][0-9]*',run) and int(run)>RUN and re.fullmatch('[1-9][0-9]*',attempt),'wrong current run/attempt')
    value={**prior,'retained370':{'artifact':ART,'sha256':ART_SHA,'memberSha256':MEMBER_SHA,'run':RUN,'job':JOB,'source':OLD_SOURCE,'tree':TREE,'master':BASE},'currentSource':head,'currentTree':tree,'currentBase':BASE,'currentHead':h,'currentPr':n,'currentRun':run,'currentAttempt':attempt,'currentJob':'dmg_scope','currentWorkflowRef':e['GITHUB_WORKFLOW_REF']}
    with (pathlib.Path(e['RUNNER_TEMP'])/'ge-post370-dmg-retained.json').open('x') as out:json.dump(value,out,sort_keys=True,indent=2)
    with pathlib.Path(e['GITHUB_OUTPUT']).open('a') as out:out.write('exact_retained=true\n')
if __name__=='__main__':main()
