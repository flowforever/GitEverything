"""One exact reviewed diagnostics/restart evidence + current test maintenance scope.
Never grants a native/signed Case result or changes ordinary product builds.
"""
import hashlib,json,pathlib,re,subprocess
BASE='fbfb7e081b4f180fd20bb7cbbcc634606b1d193e'
TREE='dc64ebc7c64ddebf52e99417c72a8111e4c700fc'
BRANCH='test/e2e-historical-diagnostics-restart-maintenance'
HELPER='scripts/e2e-post363-scope.py'
DISPATCHER='scripts/e2e-historical-proof-scope.py'
# Exact complete private reviewed roster, no wildcard or mutable config.
PATHS={'.github/workflows/e2e-catalog.yml', '.github/workflows/e2e-regression.yml', '.github/workflows/push-preview.yml', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md', 'scripts/e2e-historical-admissions.mjs', 'scripts/e2e-historical-admissions.test.mjs', 'scripts/e2e-historical-ledger-audit.py', 'scripts/e2e-historical-ledger-audit.test.py', 'scripts/e2e-historical-native-diagnostics-audit.py', 'scripts/e2e-historical-native-diagnostics-audit.test.py', 'scripts/e2e-historical-proof-scope.py', 'scripts/e2e-packaged-pair.py', 'scripts/e2e-packaged-pair.test.py', 'scripts/e2e-post362-evidence-reuse.test.py', 'scripts/e2e-post362-preview-no-build.test.py', 'scripts/e2e-post363-evidence-reuse.py', 'scripts/e2e-post363-evidence-reuse.test.py', 'scripts/e2e-post363-scope.py', 'scripts/e2e-post363-scope.test.py', 'scripts/e2e-pr-package-candidate-reuse.py', 'scripts/e2e-pr-package-candidate.mjs', 'scripts/e2e-pr-package-candidate.test.mjs', 'scripts/e2e-renderer-evidence.test.mjs', 'scripts/e2e-signed-open-restart-historical.py', 'scripts/e2e-signed-open-restart-historical.test.py', 'scripts/run-e2e-browser.mjs', 'test/desktop-layout-browser/build-all.mjs', 'test/e2e/catalog/assertions.json', 'test/e2e/catalog/historical-native-diagnostics-proof.json', 'test/e2e/catalog/historical-native.json', 'test/e2e/catalog/historical-signed-open-restart-proof.json', 'test/e2e/catalog/renderer-assertions.json', 'test/e2e/catalog/signed-core.json', 'test/e2e/packaged/post363-evidence-reuse.json'}
PINS={'.github/workflows/e2e-catalog.yml': '100644 blob 5c4c366323ff0a24cba374c7d910beaaceb79ccb', '.github/workflows/e2e-regression.yml': '100644 blob 6112ca4c348beaf28ad7e94d4cd4a1a379b6bbc7', '.github/workflows/push-preview.yml': '100644 blob 3e80c5b7a16939d25b45c70f9fd2238609d7affb', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '100644 blob 61f5bf4f66938456bc3fe4324b74361282a5a896', 'scripts/e2e-historical-admissions.mjs': '100644 blob 1c6bed07751da510b90a19bcbae0bf7dd5dc4f42', 'scripts/e2e-historical-admissions.test.mjs': '100644 blob 292a531a00a69dfbdef91506f4f3ef9e3edc231c', 'scripts/e2e-historical-ledger-audit.py': '100644 blob 2783a5456520b895b42bfe973806659b89810e64', 'scripts/e2e-historical-ledger-audit.test.py': '100644 blob f6212ca6c1ceee53d81243acc8c99b8379a8522f', 'scripts/e2e-historical-native-diagnostics-audit.py': '100644 blob b14f0bf2a045a4f0d914ae350b6fe7d1e16c94bf', 'scripts/e2e-historical-native-diagnostics-audit.test.py': '100644 blob 80c7eaa5a028035227d2cbf6c86600c034d5e15d', 'scripts/e2e-packaged-pair.py': '100644 blob 3d485b786db2b5727be07eceb6a9684d607d63f7', 'scripts/e2e-packaged-pair.test.py': '100644 blob 6e036a3df4653a821a6dbf17aa41d85f758fe5ac', 'scripts/e2e-post362-evidence-reuse.test.py': '100644 blob 6f8c2dfa88d30734fc4859213e02556fbabeee96', 'scripts/e2e-post362-preview-no-build.test.py': '100644 blob b76ca0aaab3e6e575e71c68fa4eaed19258efe44', 'scripts/e2e-post363-evidence-reuse.py': '100644 blob 9e493288fb69e88997b36056942b6aee7d2a131f', 'scripts/e2e-post363-evidence-reuse.test.py': '100644 blob 473d87631b5750903876d16ba1445b0d43370f46', 'scripts/e2e-post363-scope.test.py': '100644 blob efb3c65f357402d8fe0bc6f85338530e4d05638b', 'scripts/e2e-pr-package-candidate-reuse.py': '100644 blob 7a70c2b2dedd7cfdac54e0d2092903e1625775a1', 'scripts/e2e-pr-package-candidate.mjs': '100644 blob fc3e799c5ad34cd5aff38b9f3f8ce2ff076b83b5', 'scripts/e2e-pr-package-candidate.test.mjs': '100644 blob 5bfccfc086e90b1c33838829d9b4c2ad9d619422', 'scripts/e2e-renderer-evidence.test.mjs': '100644 blob 556a8d50e306a93966d8c741ec3c9ad9381f80c7', 'scripts/e2e-signed-open-restart-historical.py': '100644 blob 9bf24dabe5ae6d928b4313f98105dedcc5fe26d8', 'scripts/e2e-signed-open-restart-historical.test.py': '100644 blob 86bf0177db2fac4f1662056f4cd11fd8fff87cea', 'scripts/run-e2e-browser.mjs': '100644 blob cd46dc41db068764758509f5c3e1f977f82931da', 'test/desktop-layout-browser/build-all.mjs': '100644 blob e31ce946acfb699c178f1bdc029d92406158b105', 'test/e2e/catalog/assertions.json': '100644 blob 94b1dabd0d30b064b3108417aae8c7ffd855eb24', 'test/e2e/catalog/historical-native-diagnostics-proof.json': '100644 blob 439614bd353b5105ef977cd58b2eb80085685590', 'test/e2e/catalog/historical-native.json': '100644 blob 823ab9a526bb397812a5bf9a17fe854ad5eb39b3', 'test/e2e/catalog/historical-signed-open-restart-proof.json': '100644 blob 91af9075ad894eed8fc908ee56eb859f8e4dfb33', 'test/e2e/catalog/renderer-assertions.json': '100644 blob 377f20a778e643f74156e84e9ef478a333acc7e5', 'test/e2e/catalog/signed-core.json': '100644 blob 43dd09ff492bfd5bba880ed69a08ee7709101933', 'test/e2e/packaged/post363-evidence-reuse.json': '100644 blob 4617e0f04073528ff07b65cfb94b46a7fe26f18b'}
BASE_FINGERPRINT='dfe603fa3d61f7fc667d9317f144302149a53d66918e965badf4acdab93a8d35'
DISPATCHER_NORMALIZED_SHA='8052305d0b7b68b84af4551af806778bf9e9469f6f424e63b4e9f1483686b416'
def req(ok,msg):
    if not ok:raise ValueError(msg)
def git(root,*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=60)
def text(root,*args):return git(root,*args).decode().strip()
def sha(b):return hashlib.sha256(b).hexdigest()
def normalized_dispatcher(raw):
    normalized,count=re.subn(rb"(?m)^POST363_SCOPE_HELPER_SHA='[0-9a-f]{64}'$",b"POST363_SCOPE_HELPER_SHA='"+b'0'*64+b"'",raw)
    req(count==1,'wrong exact single scope helper pin');return normalized
def verify_roster(changed,blobs):
    req(bool(PATHS) and set(PINS)==PATHS-{HELPER,DISPATCHER} and changed==PATHS and blobs==PINS,'wrong exact reviewed post363 path/blob roster')
def fingerprint(root,ref):
    excluded={x.encode() for x in PATHS};rows=git(root,'ls-tree','-rz',ref).split(b'\0')
    kept=[x for x in rows if x and x.split(b'\t',1)[1] not in excluded];return sha(b'\0'.join(sorted(kept)))
def verify_scope(root,base,head,changed,same,tied):
    root=pathlib.Path(root)
    req(same and tied and base==BASE and text(root,'rev-parse',base+'^{tree}')==TREE,'wrong exact post363 base/source')
    actual=set(git(root,'diff','--name-only','--no-renames','-z',base,head).decode().split('\0'))-{''};req(actual==changed,'wrong actual reviewed Git delta')
    blobs={p:text(root,'ls-tree',head,'--',p).split('\t')[0] for p in PINS};verify_roster(changed,blobs)
    for p in (HELPER,DISPATCHER):
        req(re.fullmatch(r'100644 blob [0-9a-f]{40}\t'+re.escape(p),text(root,'ls-tree',head,'--',p)) is not None,'wrong scope helper/dispatcher Git mode')
        req(git(root,'show',head+':'+p)==(root/p).read_bytes(),'wrong actual checked-out scope bytes')
    req(bool(DISPATCHER_NORMALIZED_SHA) and sha(normalized_dispatcher(git(root,'show',head+':'+DISPATCHER)))==DISPATCHER_NORMALIZED_SHA,'changed exact post363 dispatcher')
    req(bool(BASE_FINGERPRINT) and fingerprint(root,base)==fingerprint(root,head)==BASE_FINGERPRINT,'actual product/build byte fingerprint differs')
    # Strict independent product input comparison; the explicitly named review
    # test fixtures live under test/ and scripts/, not product source.
    args=['git','-C',str(root),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json']
    req(subprocess.run(args,timeout=30).returncode==0,'production or build input changed')
    return True
def classify(root,env,base,head,changed,same,tied):
    event=env.get('GITHUB_EVENT_NAME');exact_branch=False
    if event=='pull_request':
        pr=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes())['pull_request'];exact_branch=pr['head']['ref']==BRANCH
        if not exact_branch:return False
    elif event!='push':return False
    if changed!=PATHS and not exact_branch:return False
    verify_scope(root,base,head,changed,same,tied)
    if event=='push':req(text(root,'show','-s','--format=%P',head)==base,'wrong exact one-parent squash push')
    else:req(text(root,'show','-s','--format=%P',head).split()==[base,pr['head']['sha']] and text(root,'rev-parse',head+'^{tree}')==text(root,'rev-parse',pr['head']['sha']+'^{tree}'),'wrong exact PR merge source')
    return True
