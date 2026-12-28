"""Single reviewed existing-product test-only batch: no new native/packaged claim.
Only exact source files may skip redundant PR native compilation or the
corresponding approved squash push's preview installer. Scheduled/manual,
other bases, changed workflow/test bytes and mixed product changes fail closed.
"""
import json,os,pathlib,re,subprocess
BASE='3895a259b68868ea022f16444bbf29db9c7981f0'
BASE_TREE='b2308e16cb682ff29ade073822a0bea6b691eb63'
BASE_PARENT='768dd76349ed400cb1b118c763726d58927fe814'
FROZEN='12e765ef63790bd41900bcd0164e088ae2a8b520'
FROZEN_TREE='bdaa0a50a89c8b4f76e02c0655bef056438c1043'
REPO='flowforever/GitEverything'; REPO_ID=1460836179
WORKFLOW='.github/workflows/e2e-regression.yml'
PREVIEW='.github/workflows/push-preview.yml'
HELPER='scripts/e2e-semantic-batch-scope.py'
DISPATCHER='scripts/e2e-historical-proof-scope.py'
TEST='scripts/e2e-semantic-batch-scope.test.py'
PINS={'scripts/e2e-integration-findings-candidate-policy.mjs': '100644 blob b39daf8820f7401b8bd932fa4450a79021784c8b', 'scripts/e2e-integration-findings-candidate-policy.test.mjs': '100644 blob 2332eff26238830d99372410bedc96717e5c18dc', 'scripts/run-e2e-browser.mjs': '100644 blob dcb61bd6d477c8ef354e1ab7ea2aff5f9b76c71f', 'scripts/run-e2e-integration-findings-candidate.mjs': '100644 blob 47679660f7eb74f3cdb4de5f4c6152f20a2d644f', 'src/test/agent-file-progress.test.tsx': '100644 blob ac639022d850c00032321ed977cfd3e1f3e9bc25', 'src/test/agent-session-target-semantic.test.ts': '100644 blob 6b30b449f603e16ad5e179aeb35f1f725db39ffb', 'src/test/agent-tray-semantic.test.tsx': '100644 blob febb7f02b1e570efcc64bf8eeb21ac522254917c', 'src/test/ai-review-finding-semantic.test.tsx': '100644 blob 4fd3fc76c525d19c5e072e231f82f84dc71cbf98', 'src/test/findings-provider-provenance.test.tsx': '100644 blob fb9aba788cbeac28cd2a34c873258b02aea4857c', 'src/test/git-local-transaction-wire.test.ts': '100644 blob 4732fb2988ce1d51aa93e326831ce5034a4c2b27', 'src/test/mr-chat.test.tsx': '100644 blob 620f2748c402508541e86985e5115d1e7a40255b', 'src/test/pr-review-panel-post.test.tsx': '100644 blob d4422daf6908832f3463b29674bd3e5702164ccb', 'src/test/stashes-dialog-controls.test.tsx': '100644 blob a3f90b3ada4c06a44497bb7dc05f6d3af01f40a9', 'src/test/tools-source-read-contract.test.tsx': '100644 blob f34efccc54a7e18570f718c5bdfd3a856cec5dd3', 'test/apple-repo-browser/findings-provider-check.mjs': '100644 blob ce0a81f399211f576330d288a459fd034596b203', 'test/apple-repo-browser/findings-provider-fixture.html': '100644 blob f07f7ea89107231f8bc014979e0be7c35bad43db', 'test/apple-repo-browser/findings-provider-fixture.tsx': '100644 blob 70101e7c8ddab7ea2ae9399899ec7d4d299a7a04', 'test/apple-repo-browser/history-detached-semantic-check.mjs': '100644 blob 1083f0447cc8dec7376e2fec60282514e59eb0cd', 'test/apple-repo-browser/history-detached-semantic.html': '100644 blob 18303cdbe8b5b8a08bd970390784bc8a0868ecb5', 'test/apple-repo-browser/history-detached-semantic.tsx': '100644 blob 3f5792bf46ef27d6a9edc04ea3b812e0b8499e7f', 'test/apple-repo-browser/stash-semantic-check.mjs': '100644 blob 99792da19bc5bfef2130967ff7bf663c8bae0719', 'test/apple-repo-browser/stash-semantic.html': '100644 blob 530517a49d4b10013f55f14ca42144d18e898f95', 'test/apple-repo-browser/stash-semantic.tsx': '100644 blob a19d17f1db3b94044faffe9e479d1ccba33e54d2', 'test/apple-repo-browser/sync-conflict-semantic-check.mjs': '100644 blob ac0905c80d0a7a7d521270a927d3cde9835fe05c', 'test/apple-repo-browser/sync-conflict-semantic.html': '100644 blob df8c52228f21a5d2a1a2fdb411e62705d1d5bc43', 'test/apple-repo-browser/sync-conflict-semantic.tsx': '100644 blob 31796c4e52236d6e6b90f7f8d2a131b709edf65a', 'test/apple-repo-browser/tools-integrations-journey-check.mjs': '100644 blob 4f95c402a9127384ef635f6a14089b2c7d04f31a', 'test/apple-repo-browser/tools-integrations-journey-fixture-data.ts': '100644 blob 99325c8d1f9b781745ec182217d41d074da9fc7c', 'test/apple-repo-browser/tools-integrations-journey-fixture.html': '100644 blob 1419110bcdafae4d49a42ea45d67ef59f95e5856', 'test/apple-repo-browser/tools-integrations-journey-fixture.tsx': '100644 blob 41c059be657a9adc7ace6ec89e67fdd08c600323', 'test/apple-repo-browser/worktree-create-identity-check.mjs': '100644 blob 81bdac90ddad0d5bcfcd357a8eac785860bfb2c4', 'test/apple-repo-browser/worktree-create-identity.html': '100644 blob 1ff70b99972111aba586f29ab12d9b1e5285f15f', 'test/apple-repo-browser/worktree-create-identity.tsx': '100644 blob 5456b759b9b541f463fdba3547f73812162dd45e', 'test/apple-repo-browser/worktree-manager-semantic-check.mjs': '100644 blob 4072539ab2d34c8840ee5e2a780dbf37eb2b1444', 'test/apple-repo-browser/worktree-manager-semantic.html': '100644 blob 360b5c26f8f32dc6caa46bc8c4e88de4a01008ab', 'test/apple-repo-browser/worktree-manager-semantic.tsx': '100644 blob 50d1dccfb063796a8cf1655a60bbdcff973adea4', 'test/desktop-layout-browser/build-all.mjs': '100644 blob a7fa2f648be83e40f48428cdd69730be67175889', 'test/e2e/catalog/assertions.json': '100644 blob 22926bf0af37fb53d439704f6aa5a7b14640e43d', 'test/e2e/catalog/cases.json': '100644 blob f665104d3254fb705f1b779a2df34ffca3d97c24', 'test/e2e/catalog/renderer-assertions.json': '100644 blob d06c5a74a414e1f973afe899b6dee2c41ae7bd70', '.github/workflows/e2e-regression.yml': '100644 blob 473c441ded389b685e86b152e2e61f7817a32ef5', 'scripts/e2e-historical-frozen-batch-proof-scope.test.py': '100644 blob f4aa91d05abf8c57bb7216e2a6b4434e0d5a1aeb', 'scripts/publish-hold-routes.test.mjs': '100644 blob 96ebdd32c0d4079fca28033585982644297f8dfb', 'scripts/e2e-source-identity.mjs': '100644 blob 6b79c7f9ce1a2266230b174f0467da00f708b957', 'scripts/e2e-source-identity.test.mjs': '100644 blob 1058263e3ae73c24906602a1b3d723434a8a5112'}

# Helper is independently content-pinned by its old-scope dispatcher.
# Dispatcher and its independent guard test are restricted extra infra paths,
# never mutable application/build inputs. The exact corrected test-harness paths and both changed
# historic infrastructure files have exact Git blob/mode pins.
PINS[TEST]="100644 blob fe8eaa02ce9a40845cd66fe58e76cf415ac2ce28"
EXTRA={HELPER,DISPATCHER}
ROSTER=set(PINS)|EXTRA
def git(root,*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=30)
def text(root,*args):return git(root,*args).decode().strip()
def paths(root,base,head):return set(git(root,'diff','--name-only','--no-renames','-z',base,head).decode().split('\0'))-{''}
def same_product(root,base,head):
    # Compare actual tree object contents: src/test is allowed only because all
    # changed paths are exact reviewed files, no wildcard scope exemption.
    args=['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json',':(exclude)src/test/**']
    return subprocess.run(args,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
def exact_scope(root,base,head):
    if base!=BASE or text(root,'rev-parse',base+'^{tree}')!=BASE_TREE or text(root,'show','-s','--format=%P',base)!=BASE_PARENT:return False
    if text(root,'rev-parse',FROZEN+'^{tree}')!=FROZEN_TREE or not same_product(root,base,head) or not same_product(root,FROZEN,head):return False
    if paths(root,base,head)!=ROSTER:return False
    if any(text(root,'ls-tree',head,'--',p).split('\t')[0]!=pin for p,pin in PINS.items()):return False
    if any(not re.fullmatch(r'100644 blob [a-f0-9]{40}',text(root,'ls-tree',head,'--',p).split('\t')[0]) for p in EXTRA):return False
    # The package preview workflow itself is entirely unchanged.
    if text(root,'ls-tree',base,'--',PREVIEW)!=text(root,'ls-tree',head,'--',PREVIEW):return False
    before=json.loads(git(root,'show',base+':test/e2e/catalog/cases.json'))
    after=json.loads(git(root,'show',head+':test/e2e/catalog/cases.json'))
    for obj in (before,after):
        for row in obj['cases']:row.pop('candidate_evidence')
    return before==after
def classify(root,env,preview=False):
    event_name=env.get('GITHUB_EVENT_NAME')
    if event_name!=('push' if preview else 'pull_request'):return False
    if env.get('GITHUB_ACTIONS')!='true' or env.get('RUNNER_ENVIRONMENT')!='github-hosted' or env.get('GITHUB_REPOSITORY')!=REPO or env.get('GITHUB_REPOSITORY_ID')!=str(REPO_ID):return False
    try:
        head=text(root,'rev-parse','HEAD')
        if head!=env.get('GITHUB_SHA') or head!=env.get('GITHUB_WORKFLOW_SHA') or not re.fullmatch('[a-f0-9]{40}',head) or text(root,'status','--porcelain','--untracked-files=no'):return False
        e=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_text())
        if preview:
            if env.get('GITHUB_REF')!='refs/heads/master' or env.get('GITHUB_WORKFLOW_REF')!=REPO+'/'+PREVIEW+'@refs/heads/master' or e['repository']['id']!=REPO_ID or e['repository']['full_name']!=REPO or e['ref']!='refs/heads/master' or e['after']!=head:return False
            base=e['before']
            if text(root,'show','-s','--format=%P',head)!=base:return False
        else:
            pr=e['pull_request'];base=pr['base']['sha'];h=pr['head']['sha'];num=e['number']
            ref=f'refs/pull/{num}/merge'
            if type(num) is not int or num<=0 or env.get('GITHUB_REF')!=ref or env.get('GITHUB_WORKFLOW_REF')!=REPO+'/'+WORKFLOW+'@'+ref or env.get('GE_E2E_PR_BASE')!=base or pr['base']['ref']!='master' or any(pr[k]['repo']['id']!=REPO_ID or pr[k]['repo']['full_name']!=REPO for k in ('head','base')):return False
            if not re.fullmatch('[a-f0-9]{40}',h) or text(root,'show','-s','--format=%P',head)!=base+' '+h or text(root,'rev-parse',h+'^{tree}')!=text(root,'rev-parse',head+'^{tree}'):return False
        return exact_scope(root,base,head)
    except (KeyError,TypeError,ValueError,OSError,subprocess.SubprocessError):return False
