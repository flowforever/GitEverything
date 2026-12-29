"""Exact next grouped AI/Agent test-only scope; no current package/native or release credit."""
import hashlib,json,os,pathlib,re,subprocess,sys
import prior as p,dmg
ROOT=pathlib.Path(__file__).resolve().parents[2]
DIR='scripts/post367-retain/'
MODULES={DIR+n for n in ('prior.py','dmg.py','scope.py','test_guard.py')}
PIN='test/e2e/packaged/post367-retain.json'
CORE={
'scripts/e2e-renderer-evidence.test.mjs':'86bb081d8524b9977e823d859b0780f18b0f47477a72634371c60739bce8aaf1',
'scripts/run-e2e-browser.mjs':'dbb52bb61943399d87339b411c9e7705fa0dae007ef3105cbf52f266dbc9deee',
'test/apple-repo-browser/agent-hooks-tray-semantic-check.mjs':'4b55c33a55d22ca417766e1da7394450a905076d977261fd0503ad0c2248bdea',
'test/apple-repo-browser/agent-hooks-tray-semantic.html':'33390c06fd233248af9ae2f3696a0a7fba0020d398f357824c836d6414abe04c',
'test/apple-repo-browser/agent-hooks-tray-semantic.tsx':'5d712eb69841e185726ffe60f91fe3ee0a3526daecce646caeebe543d27d1f96',
'test/apple-review-browser/ai-context-semantic-check.mjs':'a7a0dbdd2c3a5c47252c1336d44ea589b88031e213777275864c896b89655661',
'test/apple-review-browser/ai-context-semantic.html':'9d253eec9bb14547103afd080369767f69530dbb6ef4e9e27e9f70a7d71a2600',
'test/apple-review-browser/ai-context-semantic.tsx':'7e1e15debc7cac763a49a9b02700696e19bf89a7e259a6624831e05ebc6b3d64',
'test/desktop-layout-browser/build-all.mjs':'9a1402c30afd78566f224f2dc218da6e04a479afa5b7c703cc80b9249558dc53',
'test/e2e/catalog/cases.json':'75726815d6d19b024fd4addf72444e66d9989237c52633dc242f84dbe8404828',
'test/e2e/catalog/renderer-assertions.json':'4504b328cbf5e705b1aab450d2019d9bf1323c9c7c072f66e937c5cccf6ced80'}
UNION='581ef8ec4fd3940a869195828475af805fb78cde'
BASE_WF={'.github/workflows/'+x+'.yml' for x in ('e2e-catalog','e2e-regression','push-preview')}
DMG_WF='.github/workflows/preview-updater-check.yml'
def wf(pin):return BASE_WF|({DMG_WF} if pin['dmgProof'] is not None else set())
def roster(pin):return set(CORE)|wf(pin)|MODULES|{PIN}
def sha(b):return hashlib.sha256(b).hexdigest()
def git(root,*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=60)
def txt(root,*args):return git(root,*args).decode().strip()
def paths(root,a,b):return set(git(root,'diff','--name-only','--no-renames','-z',a,b).decode().split('\0'))-{''}
def norm(raw):
    names=MODULES|{PIN};seen=[]
    def sub(m):
        n=m[4].decode()
        if n not in names:return m[0]
        seen.append(n);return m[1]+b'0'*64+m[3]
    out=re.sub(rb"(?m)^(          echo ')([a-f0-9]{64})(  ([^'\n]+)' \| sha256sum -c)$",sub,raw)
    p.req(set(seen)==names and len(seen)==len(names),'wrong exact workflow pin list')
    return out
def fingerprint(root,ref,expected):
    rows=git(root,'ls-tree','-rz',ref).split(b'\0')
    keep=[x for x in rows if x and x.split(b'\t',1)[1].decode() not in expected]
    p.req(keep and len(keep)==len(set(keep)),'bad unchanged tree')
    return sha(b'\0'.join(sorted(keep)))
def pin_shape(pin):
    p.req(set(pin)=={'schema','base','coreTree','priorSource','priorRun','workflowHashes','moduleHashes','dmgProof'} and pin['schema']==1 and isinstance(pin['base'],str) and re.fullmatch('[a-f0-9]{40}',pin['base']) and pin['base'] not in (p.HEAD,p.BASE366,p.SOURCE,'0'*40) and pin['coreTree']==UNION and pin['priorSource']==p.SOURCE and pin['priorRun']==p.RUN,'unfinalized exact merged base')
    p.req(set(pin['workflowHashes'])==wf(pin) and set(pin['moduleHashes'])==MODULES and all(re.fullmatch('[a-f0-9]{64}',v) for v in (*pin['workflowHashes'].values(),*pin['moduleHashes'].values())),'wrong exact SHA roster')
    d=pin['dmgProof']
    if d is not None:p.req(set(d)=={'run','job','attempt','normalizedLogSha256','normalizedLogBytes'} and d['run']==dmg.RUN and d['job']==dmg.JOB and d['attempt']==1 and re.fullmatch('[a-f0-9]{64}',d['normalizedLogSha256']) and type(d['normalizedLogBytes']) is int and 0<d['normalizedLogBytes']<4*1024*1024,'bad exact DMG log pin')
def verify_scope(root,pin,head):
    pin_shape(pin);base=pin['base'];expected=roster(pin)
    p.req(txt(root,'rev-parse',base+'^{tree}')==p.TREE and txt(root,'show','-s','--format=%P',base)==p.BASE366,'wrong approved actual #367 squash')
    p.req(paths(root,base,head)==expected,'wrong exact changed path roster')
    for n in expected:
        p.req(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(n),txt(root,'ls-tree',head,'--',n)),'wrong regular exact mode')
        b=git(root,'show',head+':'+n);p.req(b==(root/n).read_bytes(),'noncanonical checkout bytes')
        if n in CORE:p.req(sha(b)==CORE[n],'wrong independently reviewed union bytes')
        elif n in wf(pin):p.req(sha(norm(b))==pin['workflowHashes'][n],'wrong exact normalized workflow')
        elif n in MODULES:p.req(sha(b)==pin['moduleHashes'][n],'wrong exact module pin')
    p.req(fingerprint(root,base,expected)==fingerprint(root,head,expected),'unchanged full remaining tree mismatch')
    p.req(subprocess.run(['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json','.github/scripts','.github/actions','.github/test-fixtures'],timeout=30).returncode==0,'product or native fixture input changed')
    cases=[json.loads(git(root,'show',r+':test/e2e/catalog/cases.json')) for r in (base,head)]
    for c in cases:
        for row in c['cases']:row.pop('candidate_evidence')
    p.req(cases[0]==cases[1],'canonical case/results changed')
    if pin['dmgProof'] is not None:
        # Keep actual signed fixture exactly unchanged including runner, commands,
        # action revisions, timeout and all post-job behavior.
        marker=b'  signed-macos-dmg-fixture:\n'
        old=git(root,'show',base+':'+DMG_WF);new=git(root,'show',head+':'+DMG_WF)
        p.req(old.count(marker)==new.count(marker)==1 and old.split(marker)[1]==new.split(marker)[1],'actual native fixture job bytes changed')
def pr_identity(pr,n,base,head):
    p.req(pr['number']==n and pr['base']['ref']=='master' and pr['base']['sha']==base and pr['head']['ref']==p.BRANCH and pr['head']['sha']==head and all(pr[k]['repo']['id']==p.RID and pr[k]['repo']['full_name']==p.REPO for k in ('base','head')),'wrong current exact PR identity')
def run_identity(e):
    run=e.get('GITHUB_RUN_ID','');attempt=e.get('GITHUB_RUN_ATTEMPT','')
    p.req(re.fullmatch(r'[1-9][0-9]*',run) and int(run)>p.RUN and re.fullmatch(r'[1-9][0-9]*',attempt),'wrong current run identity')
    return run,attempt
def main():
    mode=sys.argv[1];p.req(mode in ('regression','catalog','preview','dmg'),'unknown proof mode')
    e=os.environ;pin=json.loads((ROOT/PIN).read_bytes());pin_shape(pin);head=txt(ROOT,'rev-parse','HEAD')
    p.req(e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS')=='Linux' and e.get('GITHUB_REPOSITORY')==p.REPO and e.get('GITHUB_REPOSITORY_ID')==str(p.RID) and e.get('GITHUB_SHA')==head==e.get('GITHUB_WORKFLOW_SHA') and not txt(ROOT,'status','--porcelain','--untracked-files=no'),'wrong clean hosted source')
    event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_bytes())
    oldg,_=p.old_modules(ROOT);old=oldg.module(ROOT,'e2e-post365-evidence-reuse.py');remote=oldg.module(ROOT,'e2e-post363-evidence-reuse.py')
    get_pr=remote.live_pr_get;get=old.api.metadata_get
    if e['GITHUB_EVENT_NAME']=='pull_request':
        n=event['number'];pr=event['pull_request'];h=pr['head']['sha'];ref=f'refs/pull/{n}/merge'
        p.req(type(n) is int and n>367 and re.fullmatch('[a-f0-9]{40}',h),'wrong successor PR number')
        pr_identity(pr,n,pin['base'],h)
        live=json.loads(get_pr('pulls/'+str(n)));pr_identity(live,n,pin['base'],h)
        p.req(live['state']=='open' and live['merged'] is False and live['merge_commit_sha']==head and txt(ROOT,'show','-s','--format=%P',head).split()==[pin['base'],h] and txt(ROOT,'rev-parse',h+'^{tree}')==txt(ROOT,'rev-parse',head+'^{tree}'),'wrong live successor merge identity')
    elif e['GITHUB_EVENT_NAME']=='push' and mode=='preview':
        ref='refs/heads/master';p.req(event['before']==pin['base'] and event['after']==head,'wrong preview prior base')
        # A normal mixed push retains ordinary preview app build.
        if paths(ROOT,pin['base'],head)!=roster(pin):return
        p.req(txt(ROOT,'show','-s','--format=%P',head)==pin['base'],'wrong exact successor squash')
    else:raise ValueError('wrong event')
    name={'regression':'e2e-regression','catalog':'e2e-catalog','preview':'push-preview','dmg':'preview-updater-check'}[mode]
    job={'catalog':'catalog','dmg':'dmg_scope'}.get(mode,'proof_scope')
    p.req(e['GITHUB_REF']==ref and e['GITHUB_JOB']==job and e['GITHUB_WORKFLOW_REF']==p.REPO+'/.github/workflows/'+name+'.yml@'+ref,'wrong hosted route')
    verify_scope(ROOT,pin,head)
    if mode in ('regression','dmg'):
        run,attempt=run_identity(e)
        proof=p.verify_live(ROOT,pin['base'],get_pr,get,old.api.read_upload_job_log) if mode=='regression' else dmg.verify_live(ROOT,pin['base'],pin['dmgProof'],get_pr,get,old.api.read_upload_job_log)
        receipt={**proof,'currentSource':head,'currentTree':txt(ROOT,'rev-parse',head+'^{tree}'),'currentBase':pin['base'],'currentHead':h,'currentPr':n,'currentRun':run,'currentAttempt':attempt,'currentJob':job,'currentWorkflowRef':e['GITHUB_WORKFLOW_REF']}
        path='ge-post367-retained.json' if mode=='regression' else 'ge-post367-dmg-retained.json'
        with (pathlib.Path(e['RUNNER_TEMP'])/path).open('x') as f:json.dump(receipt,f,indent=2)
    else:p.verify_remote(pin['base'],get_pr,get)
    with pathlib.Path(e['GITHUB_OUTPUT']).open('a') as f:f.write('exact_retained=true\n')
if __name__=='__main__':main()
