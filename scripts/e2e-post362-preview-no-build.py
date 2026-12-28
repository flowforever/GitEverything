"""One exact post-#362 evidence-only preview no-app-build proof."""
import hashlib,json,pathlib,re,subprocess
BASE='a3561f64e70c341bf88a2aac978aeb42d7605a43';TREE='09f3b9acbc0baef3ed18b2f5372e6be21d558124';BRANCH='test/e2e-historical-ten-additional-layers';HELPER='scripts/e2e-post362-preview-no-build.py';DISPATCHER='scripts/e2e-historical-proof-scope.py'
PATHS={'scripts/e2e-packaged-pair.py', 'scripts/e2e-historical-agent-progress-contract-audit.py', 'scripts/e2e-pr-package-candidate.mjs', '.github/workflows/e2e-catalog.yml', 'docs/quality/E2E-HISTORICAL-AGENT-PROGRESS-CONTRACT.md', 'scripts/e2e-post362-preview-no-build.test.py', 'docs/quality/E2E-HISTORICAL-359-ADDITIONAL-LAYERS.md', '.github/workflows/push-preview.yml', 'test/e2e/catalog/historical-359-additional-layers-candidates.json', 'scripts/e2e-post362-evidence-reuse.test.py', 'scripts/e2e-historical-359-additional-layers-audit.test.py', 'scripts/e2e-post362-evidence-reuse.py', 'scripts/e2e-historical-359-additional-layers-audit.py', 'scripts/e2e-historical-proof-scope.py', 'scripts/e2e-pr-package-candidate.test.mjs', 'scripts/e2e-historical-agent-progress-contract-audit.test.py', 'test/e2e/catalog/historical-agent-progress-contract-proof.json', 'test/e2e/packaged/post362-evidence-reuse.json', 'test/e2e/catalog/historical-agent-progress-contract-candidates.json', '.github/workflows/e2e-regression.yml', 'scripts/e2e-post362-preview-no-build.py', 'scripts/e2e-pr-package-candidate-reuse.py', 'scripts/e2e-packaged-pair.test.py', 'test/e2e/catalog/historical-359-additional-layers-proof.json'}
PINS={'.github/workflows/e2e-catalog.yml': '100644 blob 1a66767433eee426ee6fc51b75cdac0fdaf80197', '.github/workflows/e2e-regression.yml': '100644 blob ea469bb2a134d6bde05af6ba49a10b5be560ffce', '.github/workflows/push-preview.yml': '100644 blob c4a6dce2c22c46f38edd5b44ecbb1beba93adb5b', 'docs/quality/E2E-HISTORICAL-359-ADDITIONAL-LAYERS.md': '100644 blob 0e3e757ce7bea21feef85ef870289b226a30bdbf', 'docs/quality/E2E-HISTORICAL-AGENT-PROGRESS-CONTRACT.md': '100644 blob a70471dc1981ec06911e2de1fd0a019193030cca', 'scripts/e2e-historical-359-additional-layers-audit.py': '100644 blob 3463d5379483679d670ef0fd2621c3db78b44ed5', 'scripts/e2e-historical-359-additional-layers-audit.test.py': '100644 blob 84cb27e9a653a3e9aac3c2c8434cd95279bcccd3', 'scripts/e2e-historical-agent-progress-contract-audit.py': '100644 blob f0b8697760f414dd996308231d9b3ec4d30f73c8', 'scripts/e2e-historical-agent-progress-contract-audit.test.py': '100644 blob cf89a78ecac5e6f4a136345e00a1a1cc5b6448e6', 'scripts/e2e-packaged-pair.py': '100644 blob 8e2f5991152fe56cbf0638b41b586b9fcca2561d', 'scripts/e2e-packaged-pair.test.py': '100644 blob c45105fc6aa050d521c5862ca83016c08422ff97', 'scripts/e2e-post362-evidence-reuse.py': '100644 blob 928412d141ae8a8788c8aef9ce0d8aa7c65d1b34', 'scripts/e2e-post362-evidence-reuse.test.py': '100644 blob 83f56c4292687462a3161c39d5cf5fbaade69747', 'scripts/e2e-post362-preview-no-build.test.py': '100644 blob 5e85d7953c3d3d9ec0d39c3938a276fe61bf5dd3', 'scripts/e2e-pr-package-candidate-reuse.py': '100644 blob 889b688c07ea3bca3b07f33a20047588cb89ce99', 'scripts/e2e-pr-package-candidate.mjs': '100644 blob 5fe06a7db84d1b07daf1d5d0c6ee2fdb985f9ff0', 'scripts/e2e-pr-package-candidate.test.mjs': '100644 blob c780fb3f829fc3283a70bbb2bc72cb9bf1f8983c', 'test/e2e/catalog/historical-359-additional-layers-candidates.json': '100644 blob b8a92a12ea3aa0595db7d1f3cb3a7e751841eead', 'test/e2e/catalog/historical-359-additional-layers-proof.json': '100644 blob 0c2de5ee16b22432874602aa9630bef81a00737a', 'test/e2e/catalog/historical-agent-progress-contract-candidates.json': '100644 blob a92f9f75e2caf283b05ac528c2e8b36dd505b719', 'test/e2e/catalog/historical-agent-progress-contract-proof.json': '100644 blob 7530005a38923c3c2b26d174554be80980e45db2', 'test/e2e/packaged/post362-evidence-reuse.json': '100644 blob 4e65840e02f4251382d00f0667991ed37ede3e23'}
BASE_FINGERPRINT='8288685ff4fe445d98cde40be8a380326c59326df0fff3df898733504ae992e7';DISPATCHER_NORMALIZED_SHA='aebe876f8623eee6e6fd4c304e3ccf145fd53e117fd9fc34fc16156869b03f9f'
def req(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(root,*a):return subprocess.check_output(['git','-C',str(root),*a],timeout=45)
def text(root,*a):return git(root,*a).decode().strip()
def normalized_dispatcher(raw):
    normalized,count=re.subn(rb"(?m)^POST362_PREVIEW_HELPER_SHA='[0-9a-f]{64}'$",b"POST362_PREVIEW_HELPER_SHA='"+b'0'*64+b"'",raw)
    req(count==1,'wrong single dispatcher helper pin');return normalized
def verify_roster(changed,blobs):
    req(changed==PATHS and blobs==PINS,'wrong exact reviewed post362 preview path/blob roster')
def fingerprint(root,ref):
    excluded={x.encode() for x in PATHS};rows=git(root,'ls-tree','-rz',ref).split(b'\0');kept=[x for x in rows if x and x.split(b'\t',1)[1] not in excluded];return sha(b'\0'.join(sorted(kept)))
def classify(root,env,base,head,changed,same,tied):
    event=env.get('GITHUB_EVENT_NAME');exact_branch=False
    if event=='pull_request':
        pr=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes())['pull_request'];exact_branch=pr['head']['ref']==BRANCH
        if not exact_branch:return False
    elif event!='push':return False
    # Ordinary or mixed product changes always retain normal preview builds.
    if changed!=PATHS and not exact_branch:return False
    req(same and tied and base==BASE and text(root,'rev-parse',base+'^{tree}')==TREE,'wrong exact post362 preview source')
    actual=set(git(root,'diff','--name-only','--no-renames','-z',base,head).decode().split('\0'))-{''};req(actual==changed,'wrong actual preview Git delta')
    if event=='push':req(text(root,'show','-s','--format=%P',head)==base,'wrong exact one-parent squash push')
    else:req(text(root,'show','-s','--format=%P',head).split()==[base,pr['head']['sha']] and text(root,'rev-parse',head+'^{tree}')==text(root,'rev-parse',pr['head']['sha']+'^{tree}'),'wrong exact PR merge source')
    blobs={path:text(root,'ls-tree',head,'--',path).split('\t')[0] for path in PINS};verify_roster(changed,blobs)
    # The dispatcher SHA-pins this helper; normalize that one self-referential
    # digest only, then require all remaining actual dispatcher bytes exactly.
    for path in (HELPER,DISPATCHER):req(re.fullmatch(r'100644 blob [0-9a-f]{40}\t'+re.escape(path),text(root,'ls-tree',head,'--',path)) is not None,'wrong helper/dispatcher Git mode')
    req(git(root,'show',head+':'+HELPER)==(root/HELPER).read_bytes(),'wrong actual checked-out preview helper bytes')
    raw=git(root,'show',head+':'+DISPATCHER);req(sha(normalized_dispatcher(raw))==DISPATCHER_NORMALIZED_SHA,'changed exact preview dispatcher')
    req(fingerprint(root,base)==fingerprint(root,head)==BASE_FINGERPRINT,'actual product/build byte fingerprint differs')
    return True
