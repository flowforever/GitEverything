"""Exact historical evidence-only routing; cannot attest a Case result.
Mandatory E2E catalog live audit remains independent of this path guard.
"""
import hashlib,json,os,pathlib,re,subprocess,sys,fnmatch,importlib.util
ROOT=pathlib.Path(__file__).resolve().parent.parent
BOOTSTRAP_BASE='92cccbaad9303a44ebd25797a05385ff5d14821d'
BOOTSTRAP_TREE='ff6d4da98043f39a4eca20e19f3b4639d8e9bcc4'
REPO='flowforever/GitEverything'
REPO_ID=1460836179
REGRESSION='.github/workflows/e2e-regression.yml'
CATALOG='.github/workflows/e2e-catalog.yml'
PREVIEW='.github/workflows/push-preview.yml'
PROOF_PATHS=frozenset(['.github/workflows/e2e-catalog.yml', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.110/BUILD.json', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.110/GitDesktop-Flowforever-linux-x86_64.AppImage.sig', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.110/GitDesktop-Flowforever-macos-universal.dmg.sig', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.110/GitDesktop-Flowforever-windows-x86_64.exe.sig', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.110/fork-stable.json', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.111/BUILD.json', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.111/GitDesktop-Flowforever-linux-x86_64.AppImage.sig', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.111/GitDesktop-Flowforever-macos-universal.dmg.sig', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.111/GitDesktop-Flowforever-windows-x86_64.exe.sig', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/0.15.111/fork-stable.json', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/fork-public-key.b64', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/full-result.json', 'docs/quality/baseline/evidence/historical-signature-proof-015110-015111/provenance.json', 'scripts/e2e-historical-admissions.mjs', 'scripts/e2e-historical-admissions.test.mjs', 'scripts/e2e-historical-desktop-audit.py', 'scripts/e2e-historical-desktop-audit.test.py', 'scripts/e2e-historical-ledger-audit.py', 'scripts/e2e-historical-ledger-audit.test.py', 'scripts/e2e-historical-proof-primitives.py', 'scripts/e2e-historical-proof-scope.py', 'scripts/e2e-historical-proof-scope.test.py', 'scripts/e2e-historical-scope-audit.py', 'scripts/e2e-historical-scope-audit.test.py', 'scripts/e2e-signed-core-historical.py', 'scripts/e2e-signed-core-readiness.mjs', 'scripts/e2e-signed-core-readiness.test.mjs', 'test/e2e/catalog/historical-desktop-proof.json', 'test/e2e/catalog/historical-native-proof.json', 'test/e2e/catalog/historical-native.json', 'test/e2e/catalog/historical-signed-proof.json', 'test/e2e/catalog/signed-core.json'])
WORKFLOW_HASHES={'.github/workflows/e2e-catalog.yml': 'a7e85b7d5ee63f111551a76e073936ea48a930bd5092a8e940ef13d0c6627ba0', '.github/workflows/e2e-regression.yml': '8aab02b36f2200609e968c72d4dcc6e51d7cfdbcea929d43dfb113580f3e6aaf', '.github/workflows/push-preview.yml': '901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580'}

BOOTSTRAP_ONLY_SOURCE_PATHS=frozenset(['scripts/e2e-source-identity.mjs','scripts/e2e-source-identity.test.mjs'])
# Bootstrap-only byte pins inserted after exact source files are prepared.
BOOTSTRAP_ONLY_HASHES={'scripts/e2e-source-identity.mjs': 'ef5e9918072c69c64a18ca2ab6059593c03ebb82dd8371c88fa8375965d745df', 'scripts/e2e-source-identity.test.mjs': '796e93f2b7839cc0f7719d067b5017f207e8b9a647dd03af94f460ea7c9b5964'}

def req(ok,msg):
    if not ok:raise ValueError(msg)
def git(root,*args):
    return subprocess.check_output(['git','-C',str(root),*args],timeout=30)
def paths(root,base,head):
    req(re.fullmatch('[a-f0-9]{40}',base) and re.fullmatch('[a-f0-9]{40}',head),'wrong exact checkout identity')
    raw=git(root,'diff','--name-only','--no-renames','-z',base,head)
    return set(raw.decode().split('\0'))-{''}
def product_equal(root,base,head):
    # Name-only path scope is backed by Git's exact content/mode comparison for
    # the build inputs; no version string or claimed source identity is enough.
    args=['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json']
    return subprocess.run(args,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
def hashes_match(root):
    return all((root/n).is_file() and hashlib.sha256((root/n).read_bytes()).hexdigest()==digest for n,digest in WORKFLOW_HASHES.items())
def bootstrap_hashes_match(root):
    return hashes_match(root) and set(BOOTSTRAP_ONLY_HASHES)==BOOTSTRAP_ONLY_SOURCE_PATHS and all((root/n).is_file() and hashlib.sha256((root/n).read_bytes()).hexdigest()==d for n,d in BOOTSTRAP_ONLY_HASHES.items())
def proof_only(changed,bootstrap=False):
    allowed=PROOF_PATHS|(({REGRESSION,PREVIEW}|BOOTSTRAP_ONLY_SOURCE_PATHS) if bootstrap else set())
    return bool(changed) and changed<=allowed
def should_skip_native(changed,base,tree,pinned_workflows,same_repo,checkout_tied,exact_product):
    return bool(same_repo and checkout_tied and exact_product and base==BOOTSTRAP_BASE and tree==BOOTSTRAP_TREE and REGRESSION in changed and CATALOG in changed and proof_only(changed,bootstrap=True) and pinned_workflows)
def exact_context(root,env):
    base=env['GE_E2E_PR_BASE'];head=git(root,'rev-parse','HEAD').decode().strip()
    req(env.get('GITHUB_ACTIONS')=='true' and env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_EVENT_NAME')=='pull_request' and env.get('GITHUB_SHA')==head,'wrong hosted PR')
    event=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_text());pr=event['pull_request']
    req(pr['base']['sha']==base and pr['base']['ref']=='master' and pr['base']['repo']['id']==REPO_ID,'wrong actual base')
    same=pr['head']['repo']['id']==REPO_ID and pr['head']['repo']['full_name']==REPO
    tied=subprocess.run(['git','-C',str(root),'merge-base','--is-ancestor',base,head],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0 and subprocess.run(['git','-C',str(root),'merge-base','--is-ancestor',pr['head']['sha'],head],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
    req(tied,'PR head/base not ancestors of actual tested checkout')
    return base,head,paths(root,base,head),same,tied
SUPPLEMENTAL_BASE='4ca15e66d6b4682a839b8c20665fc9afe94b2095'
SUPPLEMENTAL_HELPER='scripts/e2e-historical-supplemental-proof-scope.py'
SUPPLEMENTAL_HELPER_SHA='248b3258ce900d44f3219be416a35f757b503936781f2343cdeac641462a71de'
NEXT_SUPPLEMENTAL_BASE='204600a4a746b5ecba14f99c3cd3947d9ed7399b'
NEXT_SUPPLEMENTAL_HELPER='scripts/e2e-historical-next-proof-scope.py'
NEXT_SUPPLEMENTAL_HELPER_SHA='0117edb6c6330039428c31f27ae5474d911cd08fbe4c77516d97535ada7d3a75'

GIT_DIFF_BASE='910d21fa1992e80c6c3b5dcaa28d9b84814e8175'
GIT_DIFF_HELPER='scripts/e2e-historical-git-diff-proof-scope.py'
GIT_DIFF_HELPER_SHA='9b1fd5b604ae68704643d368b5653720dbffe3e5ab18351da0a757612252c401'

FROZEN_BATCH_BASE='768dd76349ed400cb1b118c763726d58927fe814'
FROZEN_BATCH_HELPER='scripts/e2e-historical-frozen-batch-proof-scope.py'
FROZEN_BATCH_HELPER_SHA='7288e2db572ec9d4e84524d740f1174af752192be95459e64772c09be0b7a82f'

POST362_PREVIEW_BASE='a3561f64e70c341bf88a2aac978aeb42d7605a43'
POST362_PREVIEW_HELPER='scripts/e2e-post362-preview-no-build.py'
POST362_PREVIEW_HELPER_SHA='7cc2e24130b25c1941d24a06970d63b3502ec350dc8f47dbdbafd46d86cc1833'
POST363_SCOPE_BASE='fbfb7e081b4f180fd20bb7cbbcc634606b1d193e'
POST363_SCOPE_HELPER='scripts/e2e-post363-scope.py'
POST363_SCOPE_HELPER_SHA='3faa585b92d3fd2565f896500cb0187ae6151f3d8146b76dfbc714bd9d7fb7ee'
POST365_SCOPE_BASE='a005f610b14ff1d3afe0f501bdf67b56d5bc3951'
POST365_SCOPE_HELPER='scripts/e2e-post365-scope.py'
POST365_SCOPE_HELPER_SHA='cf49ddc032c94da57897e22b5c78e4678ece0e80c187a95fe3f53a9a682bad13'
SEMANTIC_BASE='3895a259b68868ea022f16444bbf29db9c7981f0'
SEMANTIC_HELPER='scripts/e2e-semantic-batch-scope.py'
SEMANTIC_HELPER_SHA='ba30b3ad4f3c47ae692e38fa93904eb5badee63b8a37c211a388e9af7205026a'
def semantic_scope(root,env,preview=False):
    file=root/SEMANTIC_HELPER
    if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=SEMANTIC_HELPER_SHA:return False
    spec=importlib.util.spec_from_file_location('semantic_scope',file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module.classify(root,env,preview=preview)

NEXT_REVIEWED_TEST='src/test/repo-window-lifecycle.test.tsx'
def supplemental_product_equal(root,base,head):
    # Generic product equality, and all older exceptions, stay unchanged.
    # Only the exact next same-parent/hash-pinned scope may ignore this single
    # reviewed test assertion synchronization change, never another src path.
    if product_equal(root,base,head):return True
    if base!=NEXT_SUPPLEMENTAL_BASE:return False
    args=['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json',':(exclude,literal)'+NEXT_REVIEWED_TEST]
    return subprocess.run(args,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
def supplemental_skip(root,changed,base,tree,same,tied,product,event):
    if base==SUPPLEMENTAL_BASE:name,digest=SUPPLEMENTAL_HELPER,SUPPLEMENTAL_HELPER_SHA
    elif base==NEXT_SUPPLEMENTAL_BASE:name,digest=NEXT_SUPPLEMENTAL_HELPER,NEXT_SUPPLEMENTAL_HELPER_SHA
    elif base==GIT_DIFF_BASE:name,digest=GIT_DIFF_HELPER,GIT_DIFF_HELPER_SHA
    elif base==FROZEN_BATCH_BASE:name,digest=FROZEN_BATCH_HELPER,FROZEN_BATCH_HELPER_SHA
    else:return False
    file=root/name
    if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=digest:return False
    spec=importlib.util.spec_from_file_location('supplemental_scope',file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module.should_skip(changed,base,tree,module.hashes_match(root),same,tied,product,event)
def classify(root,env):
    if env.get('GITHUB_EVENT_NAME')!='pull_request':return False
    base,head,changed,same,tied=exact_context(root,env)
    tree=git(root,'rev-parse',base+'^{tree}').decode().strip()
    product=product_equal(root,base,head)
    return supplemental_skip(root,changed,base,tree,same,tied,supplemental_product_equal(root,base,head),"pull_request") or should_skip_native(changed,base,tree,bootstrap_hashes_match(root),same,tied,product)
def should_skip_preview(changed,base,tree,pinned_workflows,same_repo,checkout_tied,exact_product,event):
    # Bootstrap only. Later pure historical pushes are excluded by exact
    # filename patterns, not a claimed passing bundle.
    return bool(event in ('pull_request','push') and PREVIEW in changed and should_skip_native(changed,base,tree,pinned_workflows,same_repo,checkout_tied,exact_product))
def load_post363_scope(root):
    file=root/POST363_SCOPE_HELPER
    req(file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest()==POST363_SCOPE_HELPER_SHA,'wrong exact post363 scope helper')
    spec=importlib.util.spec_from_file_location('post363_scope',file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module
def load_post365_scope(root):
    file=root/POST365_SCOPE_HELPER
    req(file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest()==POST365_SCOPE_HELPER_SHA,'wrong exact post365 scope helper')
    spec=importlib.util.spec_from_file_location('post365_scope',file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module
def classify_preview(root,env):
    event_name=env.get('GITHUB_EVENT_NAME')
    if event_name not in ('pull_request','push'):return False
    if event_name=='pull_request':
        base,head,changed,same,tied=exact_context(root,env)
    else:
        # The original master before/after identities are independently
        # bound to this actual hosted push, not inferred from current HEAD.
        head=git(root,'rev-parse','HEAD').decode().strip()
        req(env.get('GITHUB_ACTIONS')=='true' and env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_REF')=='refs/heads/master' and env.get('GITHUB_SHA')==head,'wrong exact hosted push')
        event=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_text())
        req(event['repository']['id']==REPO_ID and event['repository']['full_name']==REPO and event['ref']=='refs/heads/master' and event['after']==head,'wrong actual push identity')
        base=event['before'];same=True
        if not re.fullmatch('[a-f0-9]{40}',base) or base=='0'*40:return False
        tied=subprocess.run(['git','-C',str(root),'merge-base','--is-ancestor',base,head],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
        if not tied:return False
        changed=paths(root,base,head)
    if base==POST365_SCOPE_BASE:
        return load_post365_scope(root).classify(root,env,base,head,changed,same,tied)
    if base==POST363_SCOPE_BASE:
        return load_post363_scope(root).classify(root,env,base,head,changed,same,tied)
    if base==POST362_PREVIEW_BASE:
        # Exact one-time post-#362 evidence-only proof. Any missing/changed
        # reviewed helper fails closed for this exact before-source; ordinary
        # mixed/product changes are never classified as no-build.
        file=root/POST362_PREVIEW_HELPER
        req(file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest()==POST362_PREVIEW_HELPER_SHA,'wrong exact post362 preview proof helper')
        spec=importlib.util.spec_from_file_location('post362_preview',file)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        return module.classify(root,env,base,head,changed,same,tied)
    if base==SEMANTIC_BASE and event_name=='push':return semantic_scope(root,env,preview=True)
    if base not in (BOOTSTRAP_BASE,SUPPLEMENTAL_BASE,NEXT_SUPPLEMENTAL_BASE,GIT_DIFF_BASE,FROZEN_BATCH_BASE):return False
    tree=git(root,'rev-parse',base+'^{tree}').decode().strip()
    if supplemental_skip(root,changed,base,tree,same,tied,supplemental_product_equal(root,base,head),event_name):return True
    return should_skip_preview(changed,base,tree,bootstrap_hashes_match(root),same,tied,product_equal(root,base,head),event_name)
def verify_catalog(root,env):
    base,head,changed,same,tied=exact_context(root,env)
    event=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_text())
    if event['pull_request']['head']['ref']=='test/e2e-current-mr-wt-diff-maintenance':
        req(base==POST365_SCOPE_BASE and load_post365_scope(root).classify(root,env,base,head,changed,same,tied),'wrong exact post365 Catalog scope')
        # All normal current Contract/Renderer and old historical audit stages remain independent.
        return
    if event['pull_request']['head']['ref']=='test/e2e-historical-diagnostics-restart-maintenance':
        req(base==POST363_SCOPE_BASE and load_post363_scope(root).classify(root,env,base,head,changed,same,tied),'wrong exact post363 Catalog scope')
        # Ledger and historical verifier stages run independently as before.
        return
    if base in (SUPPLEMENTAL_BASE,NEXT_SUPPLEMENTAL_BASE,GIT_DIFF_BASE,FROZEN_BATCH_BASE) and {CATALOG,REGRESSION}<=changed and supplemental_product_equal(root,base,head):
        tree=git(root,'rev-parse',base+'^{tree}').decode().strip()
        if supplemental_skip(root,changed,base,tree,same,tied,True,"pull_request"):return
        # Wrong exact scope is not eligible for exemption; ordinary mixed/test
        # regression remains required. The separate ledger audit still runs.
    if not proof_only(changed,bootstrap=REGRESSION in changed):return
    # A catalog-only edit is excluded from ordinary regression dispatch. It
    # must not alter unrelated generic validation steps under that exemption.
    req(same and tied and product_equal(root,base,head) and hashes_match(root),'historical proof-only workflow bytes differ; normal review and regression required')
    if REGRESSION in changed:
        tree=git(root,'rev-parse',base+'^{tree}').decode().strip()
        req(should_skip_native(changed,base,tree,bootstrap_hashes_match(root),same,tied,product_equal(root,base,head)),'unexpected proof-only topology bootstrap')
if __name__=='__main__':
    if sys.argv[1]=='classify':
        result=classify(ROOT,os.environ)
        with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('skip_native_build='+str(result).lower()+'\n')
        print('Exact proof-only bootstrap: native app builds skipped (not E2E pass)' if result else 'Normal canonical E2E native matrix required')
    elif sys.argv[1]=='classify-semantic':
        result=semantic_scope(ROOT,os.environ)
        with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('skip_native_build='+str(result).lower()+'\n')
        print('Exact reviewed test-only semantic batch: no redundant native build; no new native evidence' if result else 'Normal canonical E2E native matrix required')
    elif sys.argv[1]=='classify-preview':
        result=classify_preview(ROOT,os.environ)
        with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('skip_preview_bundle='+str(result).lower()+'\n')
        print('Exact historical proof-only bootstrap: preview installer skipped (not an installer test pass)' if result else 'Normal preview installer workflow required')
    elif sys.argv[1]=='verify-catalog':
        verify_catalog(ROOT,os.environ)
    else:raise ValueError('unknown proof scope operation')
