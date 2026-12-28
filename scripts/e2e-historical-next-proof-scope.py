"""One-time exact post-#354 reviewed evidence-only scope, not admission."""
import hashlib,importlib.util,json,os,pathlib,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="204600a4a746b5ecba14f99c3cd3947d9ed7399b"
TREE="cec1baef0885d8cc218829c8c95c86d8c85e76ab"
PATHS=frozenset(['.github/workflows/e2e-catalog.yml', '.github/workflows/e2e-regression.yml', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md', 'docs/quality/E2E-HISTORICAL-BUSINESS-IT-153.md', 'scripts/e2e-historical-admissions.mjs', 'scripts/e2e-historical-admissions.test.mjs', 'scripts/e2e-historical-ledger-audit.py', 'scripts/e2e-historical-ledger-audit.test.py', 'scripts/e2e-historical-next-proof-scope.py', 'scripts/e2e-historical-next-proof-scope.test.py', 'scripts/e2e-historical-proof-scope.py', 'scripts/e2e-historical-supplemental-proof-scope.test.py', 'scripts/e2e-scheduled-business-it-audit.py', 'scripts/e2e-scheduled-business-it-audit.test.py', 'scripts/e2e-signed-core-readiness.mjs', 'scripts/e2e-signed-portable-delivery-historical.py', 'scripts/e2e-signed-portable-delivery-historical.test.py', 'src/test/repo-window-lifecycle.test.tsx', 'test/e2e/catalog/historical-business-it-153-candidates.json', 'test/e2e/catalog/historical-business-it-153-proof.json', 'test/e2e/catalog/historical-signed-portable-delivery-proof.json', 'test/e2e/catalog/signed-core.json'])
WORKFLOW_HASHES={'.github/workflows/e2e-catalog.yml': '8926457a9e9d7462536ecc9e568ac5ebaf18559606e39260756a8f64dcdea642', '.github/workflows/e2e-regression.yml': '796eb47ed08bd7c67611358dc94a0b708f618d4af4e6438dc752340a51c397a0', '.github/workflows/push-preview.yml': '901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580'}
SOURCE_HASHES={'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '713ba811bd0a40ee912c2799665d9eb8e463eb6731099107267d942d1437a984', 'docs/quality/E2E-HISTORICAL-BUSINESS-IT-153.md': '8e3e1c1d419ccc9dd261855317db5d125d5ac630edcfd53f1883e04e1b2f4729', 'scripts/e2e-historical-admissions.mjs': '5e669075283516dca5b986920d5d54b7b63c2065fab539a518052451d170721b', 'scripts/e2e-historical-admissions.test.mjs': 'c281519eb0e8cc8af1d0bb6bdf19dd20f1f12e32d6a9ed6112cc618cfd6cbf85', 'scripts/e2e-historical-ledger-audit.py': '2d9c2634c9c970034c9e39913c6fc233a0aceb151a79496c798f0ce93c059e91', 'scripts/e2e-historical-ledger-audit.test.py': 'c9a0f0ba1efab92a4e0029305dd9bde75ce8c31d170b6b3d954eb78064818ef6', 'scripts/e2e-historical-next-proof-scope.test.py': '82f8f9f0d5b2274edbbebe93db3d5086f83ddfb98b849be8a4dd1d44c56bf5fe', 'scripts/e2e-historical-supplemental-proof-scope.test.py': '407e6abc69d193eb844970af6fb0739275e83d7e598714fe4edfbb31a225c9c9', 'scripts/e2e-scheduled-business-it-audit.py': '8f8d6fe244cb3e614cea158d105a1479f1a7cfde35fa912c56dfe7c8e987d49c', 'scripts/e2e-scheduled-business-it-audit.test.py': '1a0642f9ab4b01cdccfa6330263590ce1b129918b9c50dc86407980c2b38586a', 'scripts/e2e-signed-core-readiness.mjs': '066d187c4db98c87a903b23c9f0a71a464616b06e4bb33b98b91612bb1b6722e', 'scripts/e2e-signed-portable-delivery-historical.py': '5be61132c56e295f8da43570fa146d6bfc9a64f128d5b105b5ba2cb43e91acc0', 'scripts/e2e-signed-portable-delivery-historical.test.py': 'f27b6c7aad77b31fc54cbd553e36ddf10e5c47a9b1e9480e64661cf7d2b21cfb', 'src/test/repo-window-lifecycle.test.tsx': 'e45b1bc926ac88720933cd17bec256fd4d3ee7ad6c043f3dbbb5f04e5f50f28a', 'test/e2e/catalog/historical-business-it-153-candidates.json': '7105375e55db769b88c165f451a3bac561907d9cead6c04875b3f2ad1617c164', 'test/e2e/catalog/historical-business-it-153-proof.json': '1619ba3d9eb927cbff8fb2fcec0afdc64de839e0d5f0a1a4e67d38e970927755', 'test/e2e/catalog/historical-signed-portable-delivery-proof.json': 'aa370b6b2daab3d6e91d64abebc128a7c79705aede0bb5744137044ee541cca8', 'test/e2e/catalog/signed-core.json': '704e89784519bfb633b48ecddead22d461c51aa9e11522e5e206d89ef3d1096e'}
CYCLIC_GUARDS=frozenset({"scripts/e2e-historical-proof-scope.py","scripts/e2e-historical-next-proof-scope.py"})
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml"}
IT_FILES=frozenset({"scripts/e2e-scheduled-business-it-audit.py","scripts/e2e-scheduled-business-it-audit.test.py","test/e2e/catalog/historical-business-it-153-proof.json","test/e2e/catalog/historical-business-it-153-candidates.json"})
IT_INPUTS=IT_FILES|frozenset({"scripts/e2e-historical-next-proof-scope.py","scripts/e2e-historical-proof-scope.py","scripts/e2e-historical-scope-audit.py","scripts/e2e-historical-proof-primitives.py",".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml"})
def exact_file(root,n,d):
    f=root/n
    return f.is_file() and not f.is_symlink() and hashlib.sha256(f.read_bytes()).hexdigest()==d
def source_hashes_match(root,pins,paths):
    root=pathlib.Path(root);expected=paths-CYCLIC_GUARDS-WORKFLOWS
    return bool(expected) and set(pins)==expected and all(exact_file(root,n,d) for n,d in pins.items())
def hashes_match(root):
    root=pathlib.Path(root)
    return set(WORKFLOW_HASHES)==WORKFLOWS and all(exact_file(root,n,d) for n,d in WORKFLOW_HASHES.items()) and source_hashes_match(root,SOURCE_HASHES,PATHS)
def should_skip(changed,base,tree,pinned,same_repo,checkout_tied,product_equal,event):
    return bool(PATHS and event in ("pull_request","push") and base==BASE and tree==TREE and changed==PATHS and pinned and same_repo and checkout_tied and product_equal)
def needs_business_audit(changed):
    return bool(IT_INPUTS&changed)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def business_audit(root,env,live=None):
    # New/changed exact proof inputs require independent replay. Unrelated PRs
    # need not redownload these immutable candidate-only historical artifacts.
    scope=load("scope",root/"scripts/e2e-historical-proof-scope.py")
    base,head,changed,same,tied=scope.exact_context(root,env)
    if not needs_business_audit(changed):
        return {"auditPerformed":False,"caseAdmitted":False,"canonicalAdmissionChanged":False}
    if not same or not tied:raise ValueError("historical IT audit requires exact same-repository PR")
    module=load("scheduled_business_it",root/"scripts/e2e-scheduled-business-it-audit.py")
    result=module.verify_manifest(root) if live is None else live(module,root)
    if result!={"policy":"historical-business-it-scheduled-153-v1","candidateCount":3,"canonicalAdmissionChanged":False,"rendererCredit":False,"nativeCredit":False,"signedCredit":False,"caseAdmitted":False,"wholeWorkflowConclusion":"failure"}:
        raise ValueError("wrong exact independent historical IT receipt")
    return {"auditPerformed":True,**result}
if __name__=="__main__":
    if sys.argv[1:]!=["audit-business-it"]:raise ValueError("unknown exact next proof scope operation")
    print(json.dumps(business_audit(ROOT,os.environ),sort_keys=True))
