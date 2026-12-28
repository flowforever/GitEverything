"""Fail-closed exact no-build successor scope. No product/ledger exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
import guard as g, mixed
ROOT=pathlib.Path(__file__).resolve().parents[2]
DIR='scripts/post366-retain/'
MODULES={DIR+x for x in ('guard.py','mixed.py','scope.py','test_guard.py')}
PIN='test/e2e/packaged/post366-retain.json'
WF={'.github/workflows/'+x+'.yml' for x in ('e2e-catalog','e2e-regression','push-preview')}
CORE={
'scripts/e2e-renderer-evidence.test.mjs':'84caa4303e89fa385f2ee310698b66c065231c80f8265337788cb6b63e80d664',
'scripts/run-e2e-browser.mjs':'e05d2d916728ced8ce72a4fc58a8b71f8f3284085ef51dc04f20cb36c7444d80',
'test/apple-repo-browser/agent-remaining-semantic-check.mjs':'0c1e88b0600e9e4c9d221abcff4b8af447f0fe9326cf3df04cd84e4bbbf516f0',
'test/apple-repo-browser/agent-remaining-semantic.html':'f196fc28bf7acbd7e2ed9a9fe185666f6e9bcc3fbb2fc67dc0575206c9fd6f81',
'test/apple-repo-browser/agent-remaining-semantic.tsx':'6dd5daf5244366a01ab5e9677b5c5a310e29770c8c07e7f2c522f2e32b195b1e',
'test/desktop-layout-browser/build-all.mjs':'cae0ebd8f8d965b65067a706a91aad9a23696f637119dc46d956870b3791b375',
'test/e2e/catalog/cases.json':'597b4fc121ded2b9cfc19e8d1fb9ccff31887c6b403b29b2ab9b5010c5fec74b',
'test/e2e/catalog/renderer-assertions.json':'a76b4c386789b628a5144dd1df32befe86dcedd3dd687d918413e1cee36415fc',
'test/modal-layout-browser/check.mjs':'34215b8a276f55bf25cc32dfdea1364e5d106d4cb46ec8fa0c64f450bc1c56a5',
'test/modal-layout-browser/fixture.tsx':'a5304b6e5c967da38c6556817229b1a1dd01bc8c50c878152f9cca586e29ae5c'}
ROSTER=set(CORE)|WF|MODULES|{PIN}
def req(ok,msg):g.req(ok,msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(root,*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=60)
def txt(root,*args):return git(root,*args).decode().strip()
def paths(root,a,b):return set(git(root,'diff','--name-only','--no-renames','-z',a,b).decode().split('\0'))-{''}
def norm(raw):
    names=MODULES|{PIN};seen=[]
    pattern=rb"(?m)^(          echo ')([a-f0-9]{64})(  ([^'\n]+)' \| sha256sum -c)$"
    def sub(m):
        n=m[4].decode()
        if n not in names:return m[0]
        seen.append(n);return m[1]+b'0'*64+m[3]
    out=re.sub(pattern,sub,raw)
    req(set(seen)==names and len(seen)==len(names),'wrong exact workflow pin list')
    return out
def fingerprint(root,ref):
    rows=git(root,'ls-tree','-rz',ref).split(b'\0');keep=[x for x in rows if x and x.split(b'\t',1)[1].decode() not in ROSTER]
    req(keep and len(keep)==len(set(keep)),'bad whole unchanged tree')
    return sha(b'\0'.join(sorted(keep)))
def pin_shape(p):
    req(set(p)=={'schema','base','coreTree','priorSource','priorRun','workflowHashes','moduleHashes'} and p['schema']==1 and isinstance(p['base'],str) and re.fullmatch('[a-f0-9]{40}',p['base']) and p['base'] not in (g.HEAD,g.PARENT,'0'*40) and p['coreTree']==g.UNION and p['priorSource']==mixed.SOURCE and p['priorRun']==mixed.RUN,'unfinalized exact merged base')
    req(set(p['workflowHashes'])==WF and set(p['moduleHashes'])==MODULES and all(re.fullmatch('[a-f0-9]{64}',s) for s in (*p['workflowHashes'].values(),*p['moduleHashes'].values())),'incomplete exact scope pins')
def verify_scope(root,p,head):
    pin_shape(p);base=p['base']
    req(txt(root,'rev-parse',base+'^{tree}')==g.TREE and txt(root,'show','-s','--format=%P',base)==g.PARENT,'wrong local exact approved prior squash')
    req(paths(root,base,head)==ROSTER,'wrong exact changed path roster')
    for n in ROSTER:
        req(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(n),txt(root,'ls-tree',head,'--',n)),'wrong regular exact file mode')
        b=git(root,'show',head+':'+n);req(b==(root/n).read_bytes(),'noncanonical checkout bytes')
        if n in CORE:req(sha(b)==CORE[n],'wrong reviewed union byte pin')
        elif n in WF:req(sha(norm(b))==p['workflowHashes'][n],'wrong exact workflow normalized pin')
        elif n in MODULES:req(sha(b)==p['moduleHashes'][n],'wrong exact module pin')
    req(fingerprint(root,base)==fingerprint(root,head),'full remaining tree changed')
    req(subprocess.run(['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json'],timeout=30).returncode==0,'product or build input changed')
    cases=[json.loads(git(root,'show',r+':test/e2e/catalog/cases.json')) for r in (base,head)]
    for c in cases:
        for row in c['cases']:row.pop('candidate_evidence')
    req(cases[0]==cases[1],'canonical case/status/result changed')
def pr_identity(pr,n,base,head):
    req(pr['number']==n and pr['base']['ref']=='master' and pr['base']['sha']==base and pr['head']['ref']==g.BRANCH and pr['head']['sha']==head and all(pr[k]['repo']['id']==g.RID and pr[k]['repo']['full_name']==g.REPO for k in ('base','head')),'wrong exact current PR identity')
def run_identity(e):
    run=e.get('GITHUB_RUN_ID','');attempt=e.get('GITHUB_RUN_ATTEMPT','')
    req(re.fullmatch(r'[1-9][0-9]*',run) and int(run)>mixed.RUN and re.fullmatch(r'[1-9][0-9]*',attempt),'wrong current hosted run identity')
    return run,attempt
def main():
    mode=sys.argv[1];req(mode in ('regression','catalog','preview'),'unknown mode')
    e=os.environ;p=json.loads((ROOT/PIN).read_bytes());pin_shape(p);head=txt(ROOT,'rev-parse','HEAD')
    req(e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS')=='Linux' and e.get('GITHUB_REPOSITORY')==g.REPO and e.get('GITHUB_REPOSITORY_ID')==str(g.RID) and e.get('GITHUB_SHA')==head==e.get('GITHUB_WORKFLOW_SHA') and not txt(ROOT,'status','--porcelain','--untracked-files=no'),'wrong clean hosted exact source')
    event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_bytes())
    old=g.module(ROOT,'e2e-post365-evidence-reuse.py');remote=g.module(ROOT,'e2e-post363-evidence-reuse.py')
    get_pr=remote.live_pr_get;get=old.api.metadata_get
    if e['GITHUB_EVENT_NAME']=='pull_request':
        n=event['number'];pr=event['pull_request'];h=pr['head']['sha'];ref=f'refs/pull/{n}/merge'
        req(type(n) is int and n>366 and re.fullmatch('[a-f0-9]{40}',h),'invalid successor PR')
        pr_identity(pr,n,p['base'],h)
        live=json.loads(get_pr('pulls/'+str(n)));pr_identity(live,n,p['base'],h)
        req(live['state']=='open' and live['merged'] is False and live['merge_commit_sha']==head and txt(ROOT,'show','-s','--format=%P',head).split()==[p['base'],h] and txt(ROOT,'rev-parse',h+'^{tree}')==txt(ROOT,'rev-parse',head+'^{tree}'),'wrong live successor tested merge')
    elif e['GITHUB_EVENT_NAME']=='push' and mode=='preview':
        ref='refs/heads/master';req(event['before']==p['base'] and event['after']==head,'wrong preview prior base')
        # Ordinary mixed push does not qualify and remains eligible for original build.
        if paths(ROOT,p['base'],head)!=ROSTER:return
        req(txt(ROOT,'show','-s','--format=%P',head)==p['base'],'wrong exact successor squash')
    else:raise ValueError('wrong event')
    wf={'regression':'e2e-regression','catalog':'e2e-catalog','preview':'push-preview'}[mode]
    job='catalog' if mode=='catalog' else 'proof_scope'
    req(e['GITHUB_REF']==ref and e['GITHUB_JOB']==job and e['GITHUB_WORKFLOW_REF']==g.REPO+'/.github/workflows/'+wf+'.yml@'+ref,'wrong hosted workflow')
    verify_scope(ROOT,p,head)
    if mode=='regression':
        run,attempt=run_identity(e)
        proof=mixed.verify_live(ROOT,p['base'],get_pr,get,old.api.read_upload_job_log)
        with (pathlib.Path(e['RUNNER_TEMP'])/'ge-post366-retained.json').open('x') as f:
            json.dump({**proof,'currentSource':head,'currentTree':txt(ROOT,'rev-parse',head+'^{tree}'),'currentBase':p['base'],'currentHead':h,'currentPr':n,'currentRun':run,'currentAttempt':attempt,'currentJob':job,'currentWorkflowRef':e['GITHUB_WORKFLOW_REF']},f,indent=2)
    else:g.verify_remote(p['base'],mixed.SOURCE,json.loads(get_pr('pulls/366')),lambda c:json.loads(get('git/commits/'+c)))
    with pathlib.Path(e['GITHUB_OUTPUT']).open('a') as f:f.write('exact_retained=true\n')
if __name__=='__main__':main()
