"""One-time exact frozen-layer/Mac signed historical evidence scope, no canonical gate change."""
import hashlib,importlib.util,json,os,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
# Exact owner-approved merged #357 master; immutable reviewed tree.
BASE='768dd76349ed400cb1b118c763726d58927fe814'
TREE='2ada9f32fac2a9ab65c331d0fc76e26e1c72db95'
PATHS=frozenset(['.github/workflows/e2e-catalog.yml', '.github/workflows/e2e-regression.yml', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md', 'docs/quality/E2E-HISTORICAL-FROZEN-LAYERS.md', 'docs/quality/E2E-HISTORICAL-SIGNED-MACOS-DELIVERY.md', 'scripts/e2e-historical-admissions.mjs', 'scripts/e2e-historical-admissions.test.mjs', 'scripts/e2e-historical-frozen-batch-proof-scope.py', 'scripts/e2e-historical-frozen-batch-proof-scope.test.py', 'scripts/e2e-historical-frozen-layers-audit.py', 'scripts/e2e-historical-frozen-layers-audit.test.py', 'scripts/e2e-historical-frozen-layers-replay.mjs', 'scripts/e2e-historical-git-diff-proof-scope.test.py', 'scripts/e2e-historical-ledger-audit.py', 'scripts/e2e-historical-ledger-audit.test.py', 'scripts/e2e-historical-proof-scope.py', 'scripts/e2e-signed-macos-delivery-historical.py', 'scripts/e2e-signed-macos-delivery-historical.test.py', 'test/e2e/catalog/historical-frozen-layers-candidates.json', 'test/e2e/catalog/historical-frozen-layers-proof.json', 'test/e2e/catalog/historical-signed-macos-delivery-proof.json', 'test/e2e/catalog/signed-core.json'])
WORKFLOW_HASHES={'.github/workflows/e2e-catalog.yml': '4c8bab92f843b12349128416c747e724c519d3f51946f0162377ebbdedcfce83', '.github/workflows/e2e-regression.yml': 'b490bed49abf52b473cc5e6e09e476a73ee6a0f24120b41b917e1a85fa1adfa6', '.github/workflows/push-preview.yml': '901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580'}
SOURCE_HASHES={'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '165987f1be3da0429318084871e04a7826d74c7c128d43a26486560be5296e4b', 'docs/quality/E2E-HISTORICAL-FROZEN-LAYERS.md': '1ba8a52704571bab7d64832a2803e3e037aeb7e3e263e497b7b6c8fad7081224', 'docs/quality/E2E-HISTORICAL-SIGNED-MACOS-DELIVERY.md': '1bf12501c5c77bada3390f16a6e516992b7d5df4f0e34e0d5f1f733aaa03ce5e', 'scripts/e2e-historical-admissions.mjs': '7c953850422fbdc5937a4cfa501cb98e2bf22bbfe447e39843218f03ad401c58', 'scripts/e2e-historical-admissions.test.mjs': '082883390e2162c70d88eb89dfa709f053d68789d17ffeccd0c8655f55ed1a1e', 'scripts/e2e-historical-frozen-batch-proof-scope.test.py': 'fba8aba1859bed0a802439fcefeee7e2ba2d2dae557df7b79c115d3b22978f23', 'scripts/e2e-historical-frozen-layers-audit.py': '5cf07a8bbeaaa66b5c523b94f6bcb6f79624c7c486051f9283fd03152d425c6b', 'scripts/e2e-historical-frozen-layers-audit.test.py': '5ebca14f0a3e2ce31a33979d506e51c98282ebee2bb235613e8f8cf5bbbf75a3', 'scripts/e2e-historical-frozen-layers-replay.mjs': 'efac95416626dc59d23e200cfc3f17784d5da2065c0689b62a6737ddf9b1d8c4', 'scripts/e2e-historical-git-diff-proof-scope.test.py': 'fd6b6674e942b4e455517a1f157b9490f6529cf7488a0eac0557eec37e771ea4', 'scripts/e2e-historical-ledger-audit.py': '791dab812789fc1ee46f9fb7a79a96edf5effcfa66c77a1f769b2a6c588e608a', 'scripts/e2e-historical-ledger-audit.test.py': '19abc75876e452f02370b497542174d2ad51ef7b51d38d9a76e3ab15042db413', 'scripts/e2e-signed-macos-delivery-historical.py': '84b8f81b3b0d2be9f7780ed1f3718e50e9a1d20f0995a38484ca211ebc57ff90', 'scripts/e2e-signed-macos-delivery-historical.test.py': '2f3ac81775c7d738b7e7965042aa0fcc76c3d2e8050c548d511d973d5d5b3929', 'test/e2e/catalog/historical-frozen-layers-candidates.json': '6220573391cbfe526a9c47f8b9d537529bfcb4ec9b48481883bf89805329ca55', 'test/e2e/catalog/historical-frozen-layers-proof.json': '3e41a489810ef3d34266eb5eb699127bc7bf84c037caf39bdd725a10663b5623', 'test/e2e/catalog/historical-signed-macos-delivery-proof.json': '92ad3eecccb376901f7769540a3f5e565115b3e68ddc379dfe0cb85e86735602', 'test/e2e/catalog/signed-core.json': '14ba672a05e067fe364cc1f7fa755c5b8581bab74c307069e260e305091f629b'}
WORKFLOWS=frozenset({'.github/workflows/e2e-catalog.yml','.github/workflows/e2e-regression.yml','.github/workflows/push-preview.yml'})
CYCLIC_GUARDS=frozenset({'scripts/e2e-historical-proof-scope.py','scripts/e2e-historical-frozen-batch-proof-scope.py'})
BATCH_FILES=frozenset({'scripts/e2e-historical-frozen-layers-audit.py','scripts/e2e-historical-frozen-layers-audit.test.py','scripts/e2e-historical-frozen-layers-replay.mjs','test/e2e/catalog/historical-frozen-layers-proof.json','test/e2e/catalog/historical-frozen-layers-candidates.json'})
MAC_FILES=frozenset({'scripts/e2e-signed-macos-delivery-historical.py','scripts/e2e-signed-macos-delivery-historical.test.py','test/e2e/catalog/historical-signed-macos-delivery-proof.json','test/e2e/catalog/signed-core.json'})
SHARED=frozenset({'scripts/e2e-historical-proof-primitives.py','scripts/e2e-historical-scope-audit.py','scripts/e2e-historical-frozen-batch-proof-scope.py','scripts/e2e-historical-proof-scope.py','.github/workflows/e2e-catalog.yml','.github/workflows/e2e-regression.yml'})
BATCH_INPUTS=BATCH_FILES|SHARED
MAC_INPUTS=MAC_FILES|SHARED|frozenset({'scripts/e2e-historical-ledger-audit.py'})
SOURCES={
'd0ae9725ba0f52e87448aaf6f60fdad9a0ff572a':'090214a979472d9041f135bff4e88ebe3e944c11',
'b2a6be1cf1b495a7c156af8b8f8893f53fba989b':'090214a979472d9041f135bff4e88ebe3e944c11',
'910d21fa1992e80c6c3b5dcaa28d9b84814e8175':'1eb653f5874eaebd2cc3955fba2030dfd7acea2e',
'75bd61556c1bf2026760e052e3c9d289ca9c8c8d':'2ada9f32fac2a9ab65c331d0fc76e26e1c72db95',
'd9b952e8270c7127e8c041afe6182f97db378545':'d606f5d0fe5790021a6dc774e0a34939886505d0',
'65e824068998a0c4ade0506ddbd786241e090520':'26b35425cf22c51585f0449e1569716400f05898'}
def req(ok,msg):
    if not ok:raise ValueError(msg)
def exact_file(root,n,d):
    p=root/n;return p.is_file() and not p.is_symlink() and hashlib.sha256(p.read_bytes()).hexdigest()==d
def hashes_match(root):
    root=pathlib.Path(root)
    return set(WORKFLOW_HASHES)==WORKFLOWS and set(SOURCE_HASHES)==PATHS-CYCLIC_GUARDS-WORKFLOWS and bool(SOURCE_HASHES) and all(exact_file(root,n,d) for n,d in {**WORKFLOW_HASHES,**SOURCE_HASHES}.items())
def should_skip(changed,base,tree,pinned,same,tied,product,event):
    return bool(PATHS and changed==PATHS and base==BASE and tree==TREE and pinned and same and tied and product and event in ('push','pull_request'))
def load(name,root):
    spec=importlib.util.spec_from_file_location(name,root/('scripts/'+name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def exact_new(root,env,scope):
    base,head,changed,same,tied=scope.exact_context(root,env)
    exact=base==BASE and scope.supplemental_skip(root,changed,base,scope.git(root,'rev-parse',base+'^{tree}').decode().strip(),same,tied,scope.supplemental_product_equal(root,base,head),'pull_request')
    return base,changed,same,tied,exact
def needed(changed):return bool(BATCH_INPUTS&changed),bool(MAC_INPUTS&changed)
def prepare(root,env):
    scope=load('e2e-historical-proof-scope',root);_,changed,same,tied,exact=exact_new(root,env,scope)
    if not exact:
        prior=load('e2e-historical-git-diff-proof-scope',root);prior.prepare(root,env)
    if not any(needed(changed)):return {'prepared':False}
    req(same and tied,'historical source preparation requires exact same-repository PR')
    url=scope.git(root,'remote','get-url','origin').decode().strip()
    req(url in ('https://github.com/flowforever/GitEverything','https://github.com/flowforever/GitEverything.git'),'unexpected historical source origin')
    for sha,tree in SOURCES.items():
        p=subprocess.run(['git','-C',str(root),'rev-parse',sha+'^{tree}'],capture_output=True,text=True)
        if p.returncode:subprocess.run(['git','-C',str(root),'fetch','--no-tags','--no-write-fetch-head','origin',sha],check=True,timeout=120)
        req(scope.git(root,'rev-parse',sha+'^{tree}').decode().strip()==tree,'wrong exact historical source tree')
    return {'prepared':True,'sourceCount':len(SOURCES)}
def audit_candidates(root,env,live_batch=None,live_prior=None):
    scope=load('e2e-historical-proof-scope',root);base,changed,same,tied,exact=exact_new(root,env,scope)
    prior=load('e2e-historical-git-diff-proof-scope',root);it=load('e2e-historical-next-proof-scope',root);batch=load('e2e-historical-frozen-layers-audit',root)
    if exact:
        # Explicitly verify all older historical candidate inputs against the
        # fixed merged parent. Never suppress live verification for changes.
        inputs=prior.DIFF_FILES|it.IT_FILES|frozenset({'scripts/e2e-historical-next-proof-scope.py','scripts/e2e-historical-git-diff-proof-scope.py','scripts/e2e-historical-scope-audit.py','scripts/e2e-historical-proof-primitives.py'})
        req(all((root/n).read_bytes()==scope.git(root,'show',base+':'+n) for n in inputs),'previous candidate verifier/receipt bytes changed')
        old={'businessIT':{'auditPerformed':False,'caseAdmitted':False,'canonicalAdmissionChanged':False},'diff':{'auditPerformed':False,'caseAdmitted':False,'canonicalAdmissionChanged':False}}
    else:old=prior.audit_candidates(root,env) if live_prior is None else live_prior(prior,root,env)
    if not needed(changed)[0]:return {**old,'frozenLayers':{'auditPerformed':False,'caseAdmitted':False,'canonicalAdmissionChanged':False}}
    req(same and tied,'historical candidate batch requires exact same-repository PR')
    actual=batch.audit(root) if live_batch is None else live_batch(batch,root)
    req(actual==batch.expected() and actual['candidateCount']==89 and actual['caseAdmitted'] is False and actual['canonicalAdmissionChanged'] is False and actual['nativeCredit'] is False and actual['signedCredit'] is False and actual['physicalCredit'] is False,'wrong exact independent frozen layer receipt')
    return {**old,'frozenLayers':{'auditPerformed':True,'candidateCount':89,'caseAdmitted':False,'canonicalAdmissionChanged':False}}
if __name__=='__main__':
    if sys.argv[1:]==['prepare']:result=prepare(ROOT,os.environ)
    elif sys.argv[1:]==['audit-candidates']:result=audit_candidates(ROOT,os.environ)
    else:raise ValueError('unknown historical frozen batch proof operation')
    print(json.dumps(result,sort_keys=True))
