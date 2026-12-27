"""Live, read-only CI audit for NEW historical admissions only.
Never changes generic Case ledger, never treats candidate JSON as admission.
"""
import hashlib,importlib.util,json,os,pathlib,re,subprocess
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parent
spec=importlib.util.spec_from_file_location('historical_scope',HERE/'e2e-historical-scope-audit.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
spec=importlib.util.spec_from_file_location('desktop_scope',HERE/'e2e-historical-desktop-audit.py')
desktop=importlib.util.module_from_spec(spec);spec.loader.exec_module(desktop)
NATIVE_LEDGER='test/e2e/catalog/historical-native.json'
SIGNED_LEDGER='test/e2e/catalog/signed-core.json'
PROOFS={
 'native':('test/e2e/catalog/historical-native-proof.json','2f815b2fa72324eb4006f6eea567aa85d0565adfa0a3563582a5ac581b9792bb','native-frozen-historical-v1',h.RUN,h.HEAD,h.TREE),
 'signed':('test/e2e/catalog/historical-signed-proof.json','033639e5e647c643f99f440198beef921ee6ee9bfc06ce0561b5d9696a586d6d','signed-prior-delivery-v1',h.signed.RUN,h.signed.HEAD,h.signed.TREE),
}
SIGNED_PLATFORMS={'delivery-authenticity':('linux','windows','macos'),'delivery-upgrade-old-profile-rollback':('linux','windows','macos'),'delivery-install-launch-remove':('windows',)}
PRIOR='docs/quality/baseline/evidence/historical-signature-proof-015110-015111'
BASELINE={'sha':h.B,'tree':h.BT}
def req(ok,msg):
    if not ok:raise ValueError(msg)
def proof(kind,root):
    name,digest,policy,run,source,tree=PROOFS[kind]
    b=(root/name).read_bytes();req(hashlib.sha256(b).hexdigest()==digest,'historical manifest bytes changed')
    m=h.parse(b);a=m['audit']
    req(m['schemaVersion']==1 and m['repository']=='flowforever/GitEverything' and m['repositoryId']==1460836179 and m['baseline']==BASELINE and (a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(policy,run,1,source,tree,False),'manifest identity')
    if kind=='native':
        expect={s:{'job':j,'artifact':a,'size':n,'sha256':d,'exactChecks':h.CHECKS[s],'launches':l} for s,(j,a,n,d,l) in h.PIN.items()}
        req(m['rawScenarios']==expect and m['canonicalNativeDenominator']==96 and m['canonicalAdmissionChanged'] is False,'manifest native raw pins')
        req(m['audit']['eligible']==[{'caseId':c,'layer':'native','platform':'linux','scenarios':list(ss)} for c,ss in h.CASES.items()],'manifest whole Case scope')
    else:
        expect={p:{'producer':dict(zip(('job','artifact','size','sha256'),v[:4])),'consumer':dict(zip(('job','artifact','size','sha256'),v[4:]))} for p,v in h.signed.P.items()}
        req(m['rawPlatforms']==expect and m['signedCoreDenominator']==27 and m['functionalCoverageSeparate'] is True and m['priorProof']['path']==PRIOR,'manifest signed raw pins')
        req({(c,x['platform']) for x in a['eligible'] for c in x['eligibleCoreIds']}=={(c,p) for c,pp in SIGNED_PLATFORMS.items() for p in pp},'manifest signed scope')
    return m
def expected(kind,c,platform):
    if kind=='native' and platform!='linux':
        req((c,platform) in desktop.CELLS,'unreviewed desktop cell')
        return {'id':c,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional','baselineSha':h.B,'baselineTree':h.BT,'policy':desktop.POLICY,'runId':desktop.RUN,'runAttempt':1,'testedSourceSha':desktop.HEAD,'testedTree':desktop.TREE,'proofFile':desktop.FILE,'proofSha256':desktop.SHA}
    name,digest,policy,run,source,tree=PROOFS[kind]
    req((kind=='native' and c in h.CASES and platform=='linux') or (kind=='signed' and platform in SIGNED_PLATFORMS.get(c,())),'unreviewed historical cell')
    return {'id':c,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional' if kind=='native' else 'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':policy,'runId':run,'runAttempt':1,'testedSourceSha':source,'testedTree':tree,'proofFile':name,'proofSha256':digest}
def records(kind,doc):
    req(isinstance(doc,dict),'invalid ledger')
    if kind=='native':
        req(doc['schemaVersion']==1 and doc['scope']=='historical-native-instrumented-functional' and doc['baseline']==BASELINE and doc['canonicalNativeDenominator']==96 and doc['canonicalBaselineGateChanged'] is False,'native ledger scope')
        rows=[(x['id'],x) for x in doc['verifiedResults']]
    else:
        req(doc['schemaVersion']==1 and doc['scope']=='signed-production-package-core' and doc['functionalCoverageSeparate'] is True and doc['pilotEvidenceAdmissible'] is False and doc['release']['sourceSha']==h.B and doc['release']['sourceTree']==h.BT,'signed ledger scope')
        cells=doc['cells'];req(len(cells)==9 and len({c['id'] for c in cells})==9 and all(c['platforms']==['linux','windows','macos'] for c in cells),'signed denominator')
        rows=[]
        for c in cells:
            xs=c['verifiedResults'];req(c['admissionPolicy']==('signed-prior-delivery-v1' if xs else 'not-implemented'),'unsupported signed policy')
            rows.extend((c['id'],r) for r in xs)
    out={}
    for c,r in rows:
        k=(c,r['platform']);req(k not in out and r==expected(kind,*k),'invalid/duplicate historical admission record')
        out[k]=r
    return out
def read_base(root,base,name):
    exists=subprocess.run(['git','-C',str(root),'cat-file','-e',f'{base}:{name}'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
    if not exists:return None
    return h.parse(subprocess.check_output(['git','-C',str(root),'show',f'{base}:{name}']))
def select(old,new,changed,kind):
    req(all(new.get(k)==v for k,v in old.items()),'historical verified record removed/changed; separately review revocation')
    relevant={PROOFS[kind][0],'scripts/e2e-historical-scope-audit.py','scripts/e2e-historical-ledger-audit.py','scripts/e2e-historical-admissions.mjs','.github/workflows/e2e-catalog.yml','scripts/e2e-historical-proof-primitives.py','scripts/e2e-historical-proof-scope.py','scripts/e2e-historical-proof-scope.test.py'}
    if kind=='native':relevant|={desktop.FILE,'scripts/e2e-historical-desktop-audit.py','scripts/e2e-native-frozen-desktop.py','scripts/e2e-native-desktop-frozen-proof.mjs'}
    if kind=='signed':relevant|={'scripts/e2e-signed-core-historical.py','scripts/e2e-signed-core-readiness.mjs'}
    return bool(set(new)-set(old) or (new and (relevant&changed or (kind=='signed' and any(p.startswith(PRIOR+'/') for p in changed)))))
def verify_live(kind,root,m,need,native,signed):
    if not need:return False
    actual=native(root) if kind=='native' else signed(root,root/PRIOR)
    req(actual==m['audit'] and actual['caseAdmitted'] is False,'independently regenerated historical proof does not equal fixed manifest')
    return True

def audit(root,base,*,native=h.native_audit,signed=h.signed_audit,desktop_native=desktop.audit):
    req(re.fullmatch('[a-f0-9]{40}',base),'bad admission PR base')
    subprocess.run(['git','-C',str(root),'merge-base','--is-ancestor',h.B,base],check=True)
    changed=set(subprocess.check_output(['git','-C',str(root),'diff','--name-only','-z',base,'HEAD']).decode().split('\0'))
    results={}
    for kind,name in [('native',NATIVE_LEDGER),('signed',SIGNED_LEDGER)]:
        m=proof(kind,root)
        before=read_base(root,base,name);old=records(kind,before) if before is not None else {}
        current=records(kind,h.parse((root/name).read_bytes()))
        need=select(old,current,changed,kind)
        if kind=='native':
            dm=desktop.proof(root)
            linux_old={k:v for k,v in old.items() if k[1]=='linux'};linux_current={k:v for k,v in current.items() if k[1]=='linux'}
            desk_old={k:v for k,v in old.items() if k[1]!='linux'};desk_current={k:v for k,v in current.items() if k[1]!='linux'}
            # Historical scopes independently rerun when any of their own rows/inputs change.
            performed=verify_live(kind,root,m,select(linux_old,linux_current,changed,kind),native,signed)
            desk_need=select(desk_old,desk_current,changed,kind)
            if desk_need:
                actual=desktop_native(root,root)
                req(actual==dm['audit'] and actual['caseAdmitted'] is False,'independently regenerated desktop proof differs')
            performed=performed or desk_need
        else:
            performed=verify_live(kind,root,m,need,native,signed)
        results[kind]={'newOrChangedAuditPerformed':performed,'newRows':len(set(current)-set(old)),'verifiedLedgerRows':len(current)}
    return results
if __name__=='__main__':
    req(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('GITHUB_REPOSITORY')=='flowforever/GitEverything' and os.environ.get('GITHUB_EVENT_NAME')=='pull_request','historical admission must run in canonical read-only PR audit')
    print(json.dumps(audit(ROOT,os.environ['GE_E2E_PR_BASE']),sort_keys=True))
