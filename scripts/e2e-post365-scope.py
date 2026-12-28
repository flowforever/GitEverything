"""Exact current MR/WT/Diff test maintenance only. No product/native/test result admission."""
import hashlib,json,os,pathlib,re,subprocess
BASE='a005f610b14ff1d3afe0f501bdf67b56d5bc3951'
TREE='67909d9214391424c2f5fffd7ec6cc2a0d32262c'
BASE_PARENT='f47453c72a499c6abba8c74979ade7cf51e90cc8'
BRANCH='test/e2e-current-mr-wt-diff-maintenance'
REPO='flowforever/GitEverything';REPO_ID=1460836179
HELPER='scripts/e2e-post365-scope.py';DISPATCHER='scripts/e2e-historical-proof-scope.py'
PINS={'.github/workflows/e2e-regression.yml': '100644 blob 6e39219f727a8a04ba50d37e31081e4fd7e0aec4', '.github/workflows/push-preview.yml': '100644 blob ae5890e513f2be24728669bc4ef6deb7531d0296', 'scripts/e2e-packaged-pair.py': '100644 blob dee7ec1a71bff33a7640aacab8204403cd870578', 'scripts/e2e-packaged-pair.test.py': '100644 blob 1704862f71afdc6000ddbc21fdadcee02cfd3baf', 'scripts/e2e-post363-scope.test.py': '100644 blob 130b48c704bc0d62db1b75c5ae7443c9e4fd07dd', 'scripts/e2e-post365-evidence-reuse.py': '100644 blob a5873e7ab8a945b29a8cbe3b09438b00e3558e4e', 'scripts/e2e-post365-evidence-reuse.test.py': '100644 blob ada506485bd348323e36a31e7c8dc83a8ce744b4', 'scripts/e2e-pr-package-candidate-reuse.py': '100644 blob 80e686dfbf972c5b1bc17f4d76a5b19a19af260b', 'scripts/e2e-pr-package-candidate.mjs': '100644 blob 13973fe8a260df6229d4ee8b7963e5881d1a4be9', 'scripts/e2e-pr-package-candidate.test.mjs': '100644 blob 0c7ea42a16411d2e58e4f49b564f9b8b6d851200', 'scripts/e2e-renderer-evidence.test.mjs': '100644 blob 3e6bd22a19e3e765bee8f42949bd9c6f1e8a7531', 'scripts/run-e2e-browser.mjs': '100644 blob 67a938d6e250f0a62bb95dd29c25c1fcc36be983', 'src/test/agent-observation-scope.test.tsx': '100644 blob f6ad05c39f059d09cd760fa2a15f56b0d6caa680', 'src/test/mr-refresh-retained-comparison.test.tsx': '100644 blob 3c137aaa04acaedbd6ff651bafd03e7e56b6814c', 'test/apple-repo-browser/agent-observation-scope-fixture.html': '100644 blob d8ffcb986061e6f88e2988c7619f56939a649715', 'test/apple-repo-browser/agent-observation-scope-fixture.tsx': '100644 blob c6f9f3e8c2a7589602840062c78e1330ab9d583a', 'test/apple-repo-browser/agent-observation-scope-journey.mjs': '100644 blob 93af64a5fa2867013dc0bd18f36449a6569e65db', 'test/apple-repo-browser/tray-activity-semantic-check.mjs': '100644 blob ed717d63a5b51f7b788830c0f95311821754d93b', 'test/apple-review-browser/fixture.tsx': '100644 blob 03c829161481b89f55756c2357a922d1c821421a', 'test/apple-review-browser/two-code-hunks-check.mjs': '100644 blob 431645ac8f9b728f3d41557d88db7ff910b691c5', 'test/apple-review-browser/two-code-hunks-journey.mjs': '100644 blob ffcd72e903331610477817ff57f5d86aa081e3a8', 'test/desktop-layout-browser/build-all.mjs': '100644 blob 655b1e07f8987c642b5832063ce90dd9ecf39875', 'test/e2e/catalog/assertions.json': '100644 blob cd6cb98ff1a91ee8451a806f26f4adae45cefb97', 'test/e2e/catalog/cases.json': '100644 blob 1871ee031861bb16ab4d6b8df0a7067245f63321', 'test/e2e/catalog/renderer-assertions.json': '100644 blob fe6b57138998ff1dca53a1e69f7ba2401a5cf1c1', 'test/e2e/packaged/post365-evidence-reuse.json': '100644 blob 04d1aad2a28f0337339522caf17a06a7f3a58121'}
ROSTER=set(PINS)|{HELPER,DISPATCHER}
BASE_FINGERPRINT='adcf2bd638040f5853930dcb1f8928e8d76c950ec9f95f130447cf40c32e534f'
DISPATCHER_NORMALIZED_SHA='948b951519966df73312bfc2597c7a078198e902433dd4486c55a9fd82cb5daa'
def req(ok,msg):
    if not ok:raise ValueError(msg)
def git(root,*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=60)
def text(root,*args):return git(root,*args).decode().strip()
def sha(b):return hashlib.sha256(b).hexdigest()
def normalize(raw):
    normalized,count=re.subn(rb"(?m)^POST365_SCOPE_HELPER_SHA='[0-9a-f]{64}'$",b"POST365_SCOPE_HELPER_SHA='"+b'0'*64+b"'",raw)
    req(count==1,'wrong exact #365 helper digest pin');return normalized
def verify_roster(changed,blobs):
    req(bool(PINS) and changed==ROSTER and blobs==PINS,'wrong exact #365 reviewed paths/modes/blobs')
def fingerprint(root,ref):
    rows=git(root,'ls-tree','-rz',ref).split(b'\0');excluded={x.encode() for x in ROSTER}
    kept=[x for x in rows if x and x.split(b'\t',1)[1] not in excluded]
    req(kept and len(kept)==len(set(kept)),'invalid exact full tree fingerprint')
    return sha(b'\0'.join(sorted(kept)))
def verify_scope(root,base,head,changed,same,tied):
    root=pathlib.Path(root)
    req(same and tied and base==BASE and text(root,'rev-parse',base+'^{tree}')==TREE and text(root,'show','-s','--format=%P',base)==BASE_PARENT,'wrong exact approved #365 source')
    actual=set(git(root,'diff','--name-only','--no-renames','-z',base,head).decode().split('\0'))-{''}
    req(actual==changed,'wrong actual change roster')
    blobs={p:text(root,'ls-tree',head,'--',p).split('\t')[0] for p in PINS};verify_roster(changed,blobs)
    for p in (HELPER,DISPATCHER):
        req(re.fullmatch(r'100644 blob [0-9a-f]{40}\t'+re.escape(p),text(root,'ls-tree',head,'--',p)) is not None,'wrong helper Git mode/path')
        req(git(root,'show',head+':'+p)==(root/p).read_bytes(),'wrong canonical checked-out scope bytes')
    req(sha(normalize(git(root,'show',head+':'+DISPATCHER)))==DISPATCHER_NORMALIZED_SHA,'wrong exact dispatcher')
    req(re.fullmatch('[a-f0-9]{64}',BASE_FINGERPRINT) and fingerprint(root,base)==fingerprint(root,head)==BASE_FINGERPRINT,'actual full unchanged tree fingerprint differs')
    # Only the two exact reviewed src/test files are excluded, never a product source wildcard.
    args=['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json',':(exclude,literal)src/test/agent-observation-scope.test.tsx',':(exclude,literal)src/test/mr-refresh-retained-comparison.test.tsx']
    req(subprocess.run(args,timeout=30).returncode==0,'production or build input changed')
    before=json.loads(git(root,'show',base+':test/e2e/catalog/cases.json'));after=json.loads(git(root,'show',head+':test/e2e/catalog/cases.json'))
    for obj in (before,after):
        for row in obj['cases']:row.pop('candidate_evidence')
    req(before==after,'canonical cases/results changed in test-only branch')
    return True
def classify(root,env,base,head,changed,same,tied):
    event=env.get('GITHUB_EVENT_NAME')
    if event=='pull_request':
        pr=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes())['pull_request']
        if pr['head']['ref']!=BRANCH:return False
    elif event=='push':
        if changed!=ROSTER:return False # mixed/product push maintains original bundle
    else:return False
    req(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_REPOSITORY_ID')==str(REPO_ID) and env.get('GITHUB_SHA')==head==env.get('GITHUB_WORKFLOW_SHA') and not text(root,'status','--porcelain','--untracked-files=no'),'wrong hosted clean source')
    req(verify_scope(root,base,head,changed,same,tied),'exact reviewed #365 scope missing')
    if event=='push':
        req(env.get('GITHUB_REF')=='refs/heads/master' and env.get('GITHUB_WORKFLOW_REF')==REPO+'/.github/workflows/push-preview.yml@refs/heads/master' and text(root,'show','-s','--format=%P',head)==base,'wrong one-parent exact squash push')
    else:
        e=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes());n=e['number'];ref=f'refs/pull/{n}/merge'
        req(type(n) is int and n>365 and pr['base']['sha']==BASE and pr['base']['ref']=='master' and all(pr[k]['repo']['id']==REPO_ID and pr[k]['repo']['full_name']==REPO for k in ('base','head')),'wrong reviewed PR context')
        req(env.get('GITHUB_REF')==ref and env.get('GITHUB_WORKFLOW_REF') in (REPO+'/.github/workflows/push-preview.yml@'+ref,REPO+'/.github/workflows/e2e-catalog.yml@'+ref) and text(root,'show','-s','--format=%P',head).split()==[base,pr['head']['sha']] and text(root,'rev-parse',head+'^{tree}')==text(root,'rev-parse',pr['head']['sha']+'^{tree}'),'wrong reviewed PR merge source/ref/tree')
    return True
