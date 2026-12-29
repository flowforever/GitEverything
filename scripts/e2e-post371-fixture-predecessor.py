"""Retain exactly the actual #371 disposable signed DMG fixture; never new native/Case credit."""
import hashlib, importlib.util, json, os, pathlib, re, subprocess, sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO='flowforever/GitEverything'; RID=1460836179
OLD_BASE='5cb85acaaee1ef2204e9c26391fd0bbc492223a4'
OLD_HEAD='f1d764ddb88d664e1b01c67d472bf06b3eb8528c'
OLD_SOURCE='0b53390401ae73880e08c0fd1bea9bb38552df1b'
BASE='4f96949d91202bbd7b57c26a2caee21fad082305'
TREE='4282a65ae5e4cf75a166e3fc62720219f68278ba'
OLD_BRANCH='test/e2e-historical-signed-mr-native-cohort'
RUN=52452090962; JOB=162260664922
JOBS={'windows-fork-release-policy':162260423030,'offline-preview-updater':162260423873,'dmg_scope':162260423699,'signed-macos-dmg-fixture':JOB}
LOG_SHA='222e5cdf29ff283778ae4d4268132522f13df545e3262e05c6b06530cd36fc86'
LOG_BYTES=114524
WF='.github/workflows/preview-updater-check.yml'
OLD_MODULES={'scripts/post367-retain/dmg.py':'ef78b1d4dd63ede8774f22f98e91bc54edde697652f88d01e3eb03f2752174fc','scripts/post367-retain/prior.py':'7d0aed20ce70c777a0578be6b97020ecbf1213f1e65e73046d2768c0daf7ffc7'}
def req(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def module(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def parser(root):
    for n,digest in OLD_MODULES.items():
        p=root/n;req(p.is_file() and not p.is_symlink() and sha(p.read_bytes())==digest,'prior fixture parser source changed')
    sys.path.insert(0,str(root/'scripts/post367-retain'))
    try:m=module('exact_post371_dmg_parser',root/'scripts/post367-retain/dmg.py')
    finally:sys.path.pop(0)
    req(pathlib.Path(m.p.__file__).resolve()==root/'scripts/post367-retain/prior.py','wrong prior fixture parser import')
    return m
def exact_pr_get(endpoint):
    req(re.fullmatch(r'pulls/[1-9][0-9]*',endpoint) is not None,'unexpected PR metadata endpoint')
    env={k:v for k,v in os.environ.items() if k not in ('DEBUG','GH_DEBUG')};env.update(GH_HOST='github.com',GH_PROMPT_DISABLED='1')
    p=subprocess.run(['gh','api','--method','GET',f'repos/{REPO}/{endpoint}'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180,env=env)
    req(p.returncode==0,'read-only exact PR metadata unavailable');return p.stdout
def verify_log(raw,m):
    req(m.canonical_sha(raw)==LOG_SHA and len(m.normalized(raw).encode())==LOG_BYTES,'wrong actual #371 normalized fixture log')
    rows=m.actual_lines(raw);one=lambda pred,label:m.one(rows,pred,label)
    f=one(lambda x:x.startswith('[command]') and x.endswith('+'+OLD_SOURCE+':refs/remotes/pull/371/merge'),'exact #371 merge fetch')
    c=one(lambda x:x==f'HEAD is now at {OLD_SOURCE[:7]} Merge {OLD_HEAD} into {OLD_BASE}','exact #371 merge checkout')
    g=one(lambda x:x.startswith('[command]') and x.endswith('git log -1 --format=%H'),'exact #371 SHA command')
    h=one(lambda x:x==OLD_SOURCE,'exact #371 checkout SHA')
    strip=lambda x:re.sub(r'\x1b\[[0-9;]*m','',x)
    a=one(lambda x:strip(x)=='cargo test --locked --manifest-path src-tauri/Cargo.toml preview_update::macos::tests','actual allowlist command')
    b=one(lambda x:strip(x)=='bash .github/scripts/check-preview-macos-dmg.sh','actual fixture command')
    req(f<c<g<h<a<b,'wrong actual #371 phase order')
    return {**m.verify_log(raw),'priorCheckoutSha':OLD_SOURCE,'actualAllowlistCommand':True,'actualDmgFixtureCommand':True}
def pr_identity(pr,n,base,head,branch):
    req(pr['number']==n and pr['base']['ref']=='master' and pr['base']['sha']==base and pr['head']['ref']==branch and pr['head']['sha']==head and all(pr[k]['repo']['id']==RID and pr[k]['repo']['full_name']==REPO for k in ('base','head')),'wrong exact PR identity')
def verify_remote(get_pr,get,listed,validate_job,raw_logs,m):
    pr=json.loads(get_pr('pulls/371'));pr_identity(pr,371,OLD_BASE,OLD_HEAD,OLD_BRANCH)
    req(pr['state']=='closed' and pr['merged'] is True and pr['merge_commit_sha']==BASE,'wrong actual #371 squash')
    for ref,parents in ((BASE,[OLD_BASE]),(OLD_SOURCE,[OLD_BASE,OLD_HEAD]),(OLD_HEAD,[OLD_BASE])):
        c=json.loads(get('git/commits/'+ref))
        req(c['sha']==ref and c['tree']['sha']==TREE and [p['sha'] for p in c['parents']]==parents,'wrong actual #371 source/tree/parents')
    r=json.loads(get(f'actions/runs/{RUN}'))
    req(r['id']==RUN and r['run_attempt']==1 and r['head_sha']==OLD_HEAD and r['head_branch']==OLD_BRANCH and r['event']=='pull_request' and r['path'].split('@')[0]==WF and r['repository']['id']==r['head_repository']['id']==RID and r['status']=='completed' and r['conclusion']=='success','wrong actual #371 successful preview run')
    jobs=listed(get,f'actions/runs/{RUN}/attempts/1/jobs','jobs');by={x['name']:x for x in jobs}
    req(set(by)==set(JOBS) and len(by)==len(jobs),'wrong exact #371 fixture job roster')
    for n,i in JOBS.items():
        j=by[n];req(j['id']==i and j['head_sha']==OLD_HEAD,'wrong exact #371 job identity')
        validate_job(j,n,dict(run=RUN,attempt=1,head=OLD_HEAD,source=OLD_SOURCE),True)
    j=by['signed-macos-dmg-fixture'];req(j['labels']==['macos-26-intel'] and j['runner_group_name']=='GitHub Actions' and j['runner_name'].startswith('GitHub Actions '),'wrong hosted Intel fixture')
    for n,num in (('Compile and test the native DMG URL allowlist',8),('Download, verify, quarantine and mount a real DMG without Apple credentials',9)):
        q=[x for x in j['steps'] if x['name']==n];req(len(q)==1 and q[0]['number']==num and q[0]['status']=='completed' and q[0]['conclusion']=='success','missing exact actual native fixture step')
    result=verify_log(raw_logs(f'actions/jobs/{JOB}/logs'),m)
    return {'authenticatedPredecessor':{'run':RUN,'job':JOB,'attempt':1,'source':OLD_SOURCE,'tree':TREE,'priorHost':'macos-26-intel','normalizedLogSha256':LOG_SHA,'normalizedLogBytes':LOG_BYTES},**result}
def fixture_equivalence(root,scope,head):
    # The exact combined scope verifies every changed byte; do not accept
    # any changed input of the retained native fixture or actual job block.
    marker=b'  signed-macos-dmg-fixture:\n'
    old=scope.git(root,'show',BASE+':'+WF);new=scope.git(root,'show',head+':'+WF)
    req(old.count(marker)==new.count(marker)==1 and old.split(marker)[1]==new.split(marker)[1],'actual native fixture job changed')
    req(subprocess.run(['git','-C',str(root),'diff','--quiet','--no-renames',BASE,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json','.github/scripts','.github/actions','.github/test-fixtures'],timeout=30).returncode==0,'product/native fixture input changed')
