"""Exact post-#356 historical proof-only scope. No generic exemption or canonical admission."""
import hashlib,importlib.util,json,os,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE='910d21fa1992e80c6c3b5dcaa28d9b84814e8175'
TREE='1eb653f5874eaebd2cc3955fba2030dfd7acea2e'
PATHS=frozenset(['.github/workflows/e2e-catalog.yml', '.github/workflows/e2e-regression.yml', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md', 'docs/quality/E2E-HISTORICAL-DIFF-LAYERS.md', 'scripts/e2e-historical-admissions.mjs', 'scripts/e2e-historical-admissions.test.mjs', 'scripts/e2e-historical-diff-layers-audit.py', 'scripts/e2e-historical-diff-layers-audit.test.py', 'scripts/e2e-historical-git-diff-proof-scope.py', 'scripts/e2e-historical-git-diff-proof-scope.test.py', 'scripts/e2e-historical-ledger-audit.py', 'scripts/e2e-historical-ledger-audit.test.py', 'scripts/e2e-historical-native-git-worktree-proof.py', 'scripts/e2e-historical-native-git-worktree-proof.test.py', 'scripts/e2e-historical-next-proof-scope.test.py', 'scripts/e2e-historical-proof-scope.py', 'test/e2e/catalog/historical-diff-layers-candidates.json', 'test/e2e/catalog/historical-diff-layers-proof.json', 'test/e2e/catalog/historical-native-git-worktree-v3-candidates.json', 'test/e2e/catalog/historical-native-git-worktree-v3-proof.json', 'test/e2e/catalog/historical-native.json'])
WORKFLOW_HASHES={'.github/workflows/e2e-catalog.yml': '9b06c9d2585ffb7200bccad70a55863c77e4712a2155f4a59ff894cd065295c1', '.github/workflows/e2e-regression.yml': '2d084748cf954487b031abcd8ab0d12be5eade941a5bfac200263956ebef95e0', '.github/workflows/push-preview.yml': '901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580'}
SOURCE_HASHES={'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '6d862d56b322f701af04cfebe01c1cfad83d81343338a3c691b066da99ff9c25', 'docs/quality/E2E-HISTORICAL-DIFF-LAYERS.md': 'd4ffde370781e9df05d8bac14897881f67d30cc7da34aff3a6c40dd0cf0171c0', 'scripts/e2e-historical-admissions.mjs': '6636bc5dd8e946abf1c2c85d76f65bed1c7aa138cb0e7b15d9950ae045801e99', 'scripts/e2e-historical-admissions.test.mjs': 'af706e68034408e1856a46e16cb62eeb4918bf8afb82ee6b8ae78253457fb0e1', 'scripts/e2e-historical-diff-layers-audit.py': '8e51adfc219f302e0f2fa5c0dd2979a1ff787f5edaf78fb87a4e965668168607', 'scripts/e2e-historical-diff-layers-audit.test.py': 'fa097de4e912533267e044545e21face03d17c1fd2598361889a309883012adc', 'scripts/e2e-historical-git-diff-proof-scope.test.py': 'e711604869e463a11006bde0c7dde1f51dd0ca589b92483bf45662d5da603982', 'scripts/e2e-historical-ledger-audit.py': 'c540d8375084887d4b2528833a2f7779953e990e9405b71b14700cbac18044ac', 'scripts/e2e-historical-ledger-audit.test.py': 'df68e9ada1e136f5878df2a6ea416970ffc8be9ddbf90e978ee0b47e120c4aed', 'scripts/e2e-historical-native-git-worktree-proof.py': 'f4d4461335fcbc0d014ddeaddc48a1134751bf216d9046ce3cb8b81ac1acabfe', 'scripts/e2e-historical-native-git-worktree-proof.test.py': '82aea79ce1ed584d2f2c56b9c0823cb5ad4731c5df26a5e89d0fe1c9acb2e23c', 'scripts/e2e-historical-next-proof-scope.test.py': '8762904e55367f0a97651b93281e74eb60d6b25037ba4b9c3e42e1197700b452', 'test/e2e/catalog/historical-diff-layers-candidates.json': '5f74cf8c5e03d1144e4a76a24bb28b225dd28bafedc6abeb7633013ca57cdf71', 'test/e2e/catalog/historical-diff-layers-proof.json': '47cd55b4fbfaa91f1ea3480f1751341d36f911ddc11f44601005012ff28f6a68', 'test/e2e/catalog/historical-native-git-worktree-v3-candidates.json': 'b8612b05eb322e03850b5940016d4b1bf617f2284b9deb4cd1ff00d64a8fb162', 'test/e2e/catalog/historical-native-git-worktree-v3-proof.json': '1c63e84d057a36663d5e2cb5fd9b32c8efac5a6a9d447cfdc5e6ad5ecc641d4c', 'test/e2e/catalog/historical-native.json': '44a9cfcfbe93638183512f749322bde1d81a666ddedc99cb9a0d0f67082d5538'}
WORKFLOWS=frozenset({'.github/workflows/e2e-catalog.yml','.github/workflows/e2e-regression.yml','.github/workflows/push-preview.yml'})
CYCLIC_GUARDS=frozenset({'scripts/e2e-historical-proof-scope.py','scripts/e2e-historical-git-diff-proof-scope.py'})
DIFF_FILES=frozenset({'scripts/e2e-historical-diff-layers-audit.py','scripts/e2e-historical-diff-layers-audit.test.py','test/e2e/catalog/historical-diff-layers-proof.json','test/e2e/catalog/historical-diff-layers-candidates.json'})
V3_FILES=frozenset({'scripts/e2e-historical-native-git-worktree-proof.py','scripts/e2e-historical-native-git-worktree-proof.test.py','test/e2e/catalog/historical-native-git-worktree-v3-proof.json','test/e2e/catalog/historical-native-git-worktree-v3-candidates.json'})
SHARED=frozenset({'scripts/e2e-historical-proof-primitives.py','scripts/e2e-historical-scope-audit.py','scripts/e2e-historical-git-diff-proof-scope.py','scripts/e2e-historical-proof-scope.py','.github/workflows/e2e-catalog.yml','.github/workflows/e2e-regression.yml'})
DIFF_INPUTS=DIFF_FILES|SHARED
V3_INPUTS=V3_FILES|SHARED|frozenset({'test/e2e/catalog/historical-native.json','scripts/e2e-historical-ledger-audit.py'})
def req(ok,msg):
    if not ok:raise ValueError(msg)
def filehash(root,n,d):
    p=root/n;return p.is_file() and not p.is_symlink() and hashlib.sha256(p.read_bytes()).hexdigest()==d
def hashes_match(root):
    root=pathlib.Path(root)
    return set(WORKFLOW_HASHES)==WORKFLOWS and set(SOURCE_HASHES)==PATHS-CYCLIC_GUARDS-WORKFLOWS and bool(SOURCE_HASHES) and all(filehash(root,n,d) for n,d in {**WORKFLOW_HASHES,**SOURCE_HASHES}.items())
def should_skip(changed,base,tree,pinned,same,tied,product,event):
    return bool(PATHS and changed==PATHS and base==BASE and tree==TREE and pinned and same and tied and product and event in ('push','pull_request'))
def load(name,root):
    p=root/('scripts/'+name+'.py');spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def exact_new(root,env,scope):
    base,head,changed,same,tied=scope.exact_context(root,env)
    exact=scope.supplemental_skip(root,changed,base,scope.git(root,'rev-parse',base+'^{tree}').decode().strip(),same,tied,scope.supplemental_product_equal(root,base,head),'pull_request') and base==BASE
    return base,changed,same,tied,exact
def needed(changed):
    return bool(DIFF_INPUTS&changed),bool(V3_INPUTS&changed)
# Historical evidence comes from public immutable exact refs, never a user URL.
SOURCES={
 'd0ae9725ba0f52e87448aaf6f60fdad9a0ff572a':'090214a979472d9041f135bff4e88ebe3e944c11',
 'b2a6be1cf1b495a7c156af8b8f8893f53fba989b':'090214a979472d9041f135bff4e88ebe3e944c11',
 'edf4e6300d27e44cb114235b9b1c8c244c596a01':'6241a5b773eac06eed6c8af057de7a0e91a7e32b',
 '8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8':'227020fdbfca6435cb91516d941225949c0f8713',
 'de53714946111ceece23a90a1f57717b8056c591':'752d5b051db01ec236a969cfaa879649d6ce3c41',
 '1897c418e46d8590e41d777689b236af75410c27':'79bea8aad772a281e0b901c6fb94909b539ef815'}
def prepare(root,env):
    scope=load('e2e-historical-proof-scope',root);_,changed,same,tied,_=exact_new(root,env,scope)
    if not any(needed(changed)):return {'prepared':False}
    req(same and tied,'historical source preparation requires same-repository exact PR')
    # Checkout uses persist-credentials:false. Fetch only missing fixed public
    # commits by exact SHA without updating a ref, no arbitrary origin.
    url=scope.git(root,'remote','get-url','origin').decode().strip()
    req(url in ('https://github.com/flowforever/GitEverything','https://github.com/flowforever/GitEverything.git'),'unexpected historical source origin')
    for sha,tree in SOURCES.items():
        p=subprocess.run(['git','-C',str(root),'rev-parse',sha+'^{tree}'],capture_output=True,text=True)
        if p.returncode:
            subprocess.run(['git','-C',str(root),'fetch','--no-tags','--no-write-fetch-head','origin',sha],check=True,timeout=120)
        req(scope.git(root,'rev-parse',sha+'^{tree}').decode().strip()==tree,'wrong fixed source tree')
    return {'prepared':True,'sourceCount':len(SOURCES)}
def audit_candidates(root,env,live_diff=None,live_it=None):
    scope=load('e2e-historical-proof-scope',root);base,changed,same,tied,exact=exact_new(root,env,scope)
    old=load('e2e-historical-next-proof-scope',root);diff=load('e2e-historical-diff-layers-audit',root)
    if exact:
        # The sole reviewed new scope may avoid transferring unchanged
        # scheduled #153 archives; exact previous source and receipt bytes
        # still independently match the pinned merged parent.
        prior=old.IT_FILES|frozenset({'scripts/e2e-historical-next-proof-scope.py','scripts/e2e-historical-scope-audit.py','scripts/e2e-historical-proof-primitives.py'})
        req(all((root/n).read_bytes()==scope.git(root,'show',base+':'+n) for n in prior),'prior scheduled IT proof inputs changed')
        it={'auditPerformed':False,'caseAdmitted':False,'canonicalAdmissionChanged':False}
    else:it=old.business_audit(root,env,live_it)
    if not needed(changed)[0]:return {'businessIT':it,'diff':{'auditPerformed':False,'caseAdmitted':False,'canonicalAdmissionChanged':False}}
    req(same and tied,'historical Diff candidate requires same-repository proof PR')
    expected=diff.h.parse(diff.CANDIDATES.read_bytes())
    result=diff.audit(root) if live_diff is None else live_diff(diff,root)
    req(result==expected and result['candidateCount']==25 and result['caseAdmitted'] is False and result['canonicalAdmissionChanged'] is False and result['nativeCredit'] is False and result['signedCredit'] is False and result['physicalCredit'] is False,'wrong exact independently replayed Diff candidate receipt')
    return {'businessIT':it,'diff':{'auditPerformed':True,'candidateCount':25,'caseAdmitted':False,'canonicalAdmissionChanged':False}}
if __name__=='__main__':
    if sys.argv[1:]==['prepare']:result=prepare(ROOT,os.environ)
    elif sys.argv[1:]==['audit-candidates']:result=audit_candidates(ROOT,os.environ)
    else:raise ValueError('unknown historical Git/Diff proof operation')
    print(json.dumps(result,sort_keys=True))
