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
spec=importlib.util.spec_from_file_location('supplemental_native',HERE/'e2e-historical-native-supplemental.py')
supp=importlib.util.module_from_spec(spec);spec.loader.exec_module(supp)
spec=importlib.util.spec_from_file_location('git_wt_v3',HERE/'e2e-historical-native-git-worktree-proof.py')
v3=importlib.util.module_from_spec(spec);spec.loader.exec_module(v3)
spec=importlib.util.spec_from_file_location('scope_guard',HERE/'e2e-historical-proof-scope.py')
scope_guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope_guard)

# Each new signed cell has a fixed independent raw verifier; no generic promotion.
def load_signed(name):
    spec=importlib.util.spec_from_file_location('signed_'+name,HERE/f'e2e-signed-{name}-historical.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
SIGNED_EXTRA={
 'core-mr-review-diff':('mr-review-diff','84dc80ccfc03d2cbbdfc82a71b471a17a5c0168774619fcefb8c9f12646354e2',load_signed('mr-review-diff')),
 'delivery-install-launch-remove':('portable-delivery','aa370b6b2daab3d6e91d64abebc128a7c79705aede0bb5744137044ee541cca8',load_signed('portable-delivery')),
 'core-git-index-commit':('git-commit','b2ab0eb79d6d48e11b80f5083cfa89c79fcf07de0c4109beb39600736012abc0',load_signed('git-commit')),
 'core-worktree-repo':('worktree','4fed984084efe5a382a2c723ec68275e4def2265d6d71e8c92930db543a66bdc',load_signed('worktree')),
 'core-git-local-sync':('git-sync','62592e7dba7ba50d4adf5d3c1d640b1454c0bc5240da4bd581344a22142731f2',load_signed('git-sync')),
}
SIGNED_WIN_RESTART_KEY=('core-open-restart-identity','windows')
SIGNED_WIN_RESTART_FILE='test/e2e/catalog/historical-signed-windows-restart-proof.json'
SIGNED_WIN_RESTART_SHA='545601c9f3f3d3e18dc938169f4ec9d66ccf1b9643365d203beccba7a21fc5aa'
signed_win_restart=load_signed('windows-restart')
def signed_win_restart_proof(root):
    b=(root/SIGNED_WIN_RESTART_FILE).read_bytes();req(hashlib.sha256(b).hexdigest()==SIGNED_WIN_RESTART_SHA,'exact Windows restart proof bytes changed')
    a=h.parse(b);req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(signed_win_restart.POLICY,signed_win_restart.RUN,1,signed_win_restart.HEAD,signed_win_restart.TREE,False),'Windows restart proof scope')
    req(a['workflowOutcome']=='failure' and a['failedSiblingJob']==162124478496 and a['scopeJob']==162124156105,'wrong exact failed sibling metadata')
    req(a['signedCoreDenominator']==27 and a['functionalCoverageSeparate'] is True and a['eligible']==[{'actualSignatureReplay': True, 'automaticTabRestoreClaim': False, 'coreId': 'core-open-restart-identity', 'criteria': ['real-user-entry-exact-checkout', 'restart-restores-exact-checkout-no-duplicate-instance'], 'nativeReceiptSha256': 'f5dd37e2119d2b8f33b0c022be85e3f5b082dde1bb3d1533004633d3e8dd19d1', 'nativeShellIngressAndPersistedGrid': True, 'normalBothExits': True, 'platform': 'windows', 'sameLifecycleDuplicateRetired': True, 'windowRosterSha256': 'd12d0cc70b53b94134e3909b3ba48b4ffa93dde3905367b9ff4dd647b2420494'}],'exact Windows restart whole core check')
    return a
SIGNED_MAC_RESTART_KEY=('core-open-restart-identity','macos')
SIGNED_MAC_RESTART_FILE='test/e2e/catalog/historical-signed-macos-restart-proof.json'
SIGNED_MAC_RESTART_SHA='255c3b5819aa41a71fc91269604979093e5facdce4752ea95369c8d889931e87'
signed_mac_restart=load_signed('macos-restart')
def signed_mac_restart_proof(root):
    b=(root/SIGNED_MAC_RESTART_FILE).read_bytes();req(hashlib.sha256(b).hexdigest()==SIGNED_MAC_RESTART_SHA,'exact Mac restart proof bytes changed')
    a=h.parse(b);req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(signed_mac_restart.POLICY,signed_mac_restart.RUN,1,signed_mac_restart.HEAD,signed_mac_restart.TREE,False),'Mac restart proof scope')
    req(a['signedCoreDenominator']==27 and a['functionalCoverageSeparate'] is True and a['eligible']==[{'actualSignatureReplay': True, 'automaticTabRestoreClaim': False, 'coreId': 'core-open-restart-identity', 'criteria': ['real-user-entry-exact-checkout', 'restart-restores-exact-checkout-no-duplicate-instance'], 'kernelReceiptSha256': 'a48dd8b99cba61ac560aa5593a931f6dd929f926aed92c76a2b14bc5a8cc8223', 'nativeCreateAndPersistedGrid': True, 'nativeReceiptSha256': '79a03901a0a1ed9f5c2622c75015c235f64f929df65a7ea166d903a76edbf205', 'normalBothExits': True, 'platform': 'macos', 'sameLifecycleDuplicateRetired': True}],'exact Mac whole core check')
    return a
SIGNED_AGENT_KEY=('core-agent-session','linux')
signed_agent=load_signed('agent-session')
SIGNED_WIN_SYNC_KEY=('core-git-local-sync','windows')
SIGNED_WIN_SYNC_FILE='test/e2e/catalog/historical-signed-windows-sync-proof.json'
SIGNED_WIN_SYNC_SHA='2bfa8c836af4e1a04828bc2b30460d6ea84f08e56ed46beaca472208a1092ea2'
signed_win_sync=load_signed('windows-sync')
def signed_win_sync_proof(root):
    b=(root/SIGNED_WIN_SYNC_FILE).read_bytes();req(hashlib.sha256(b).hexdigest()==SIGNED_WIN_SYNC_SHA,'exact Windows Sync proof bytes changed')
    a=h.parse(b);req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(signed_win_sync.POLICY,signed_win_sync.RUN,1,signed_win_sync.HEAD,signed_win_sync.TREE,False),'Windows Sync proof scope')
    req(a['signedCoreDenominator']==27 and a['functionalCoverageSeparate'] is True and a['eligible']==[{'actualSignatureReplay': True, 'coreId': 'core-git-local-sync', 'criteria': ['file-remote-fetch-pull-push-exact-refs', 'cancel-dirty-protection-no-write'], 'exactNativeReceipts': True, 'nativeReceiptSha256': 'a7a2d2d26f02512c7773c0a3274127bc9c01b5e798f43999b32191133ad29226', 'normalExitDirtyGitUnchanged': True, 'platform': 'windows'}],'exact Windows Sync whole core check')
    return a
SIGNED_WINDOWS_KEY=('core-git-index-commit','windows')
SIGNED_WINDOWS_FILE='test/e2e/catalog/historical-signed-windows-index-proof.json'
SIGNED_WINDOWS_SHA='ed478d8f8341fa41ea058ff81a3dbfa1f4a7726647bdffa6fe880979c9c24cc8'
signed_windows=load_signed('windows-index')
signed_mac_beta_cancel=load_signed('macos-beta-cancel')
signed_mac_index=load_signed('macos-index')
SIGNED_MAC_INDEX_KEY=signed_mac_index.KEY
def signed_windows_proof(root):
    b=(root/SIGNED_WINDOWS_FILE).read_bytes();req(hashlib.sha256(b).hexdigest()==SIGNED_WINDOWS_SHA,'exact Windows index proof bytes changed')
    a=h.parse(b);req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(signed_windows.POLICY,signed_windows.RUN,1,signed_windows.HEAD,signed_windows.TREE,False),'Windows index proof scope')
    req(a['signedCoreDenominator']==27 and a['functionalCoverageSeparate'] is True and a['eligible']==[{'coreId':SIGNED_WINDOWS_KEY[0],'platform':'windows','criteria':['stage-unstage-exact-index-working-bytes','commit-exact-parent-tree-message-clean-index'],'nativeReceiptSha256':'0ef443d4426ab5974ded5c4de2e7ca796d1d8488b227e5b2b55a4a34e5878ef9','exactNativeReceipts':True,'normalExitCleanGit':True,'actualSignatureReplay':True}],'exact Windows whole core check')
    return a
SIGNED_MAC_KEY=('delivery-install-launch-remove','macos')
SIGNED_MAC_FILE='test/e2e/catalog/historical-signed-macos-delivery-proof.json'
SIGNED_MAC_SHA='92ad3eecccb376901f7769540a3f5e565115b3e68ddc379dfe0cb85e86735602'
signed_mac=load_signed('macos-delivery')
def signed_mac_proof(root):
    b=(root/SIGNED_MAC_FILE).read_bytes();req(hashlib.sha256(b).hexdigest()==SIGNED_MAC_SHA,'exact Mac signed proof bytes changed')
    a=h.parse(b);req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(signed_mac.POLICY,signed_mac.RUN,1,signed_mac.HEAD,signed_mac.TREE,False),'Mac signed proof scope')
    req(a['signedCoreDenominator']==27 and a['functionalCoverageSeparate'] is True and len(a['eligible'])==1 and a['eligible'][0]['coreId']==SIGNED_MAC_KEY[0] and a['eligible'][0]['platform']=='macos','exact Mac delivery proof cell')
    return a
def signed_extra_key(key):
    return key[0] in SIGNED_EXTRA and key[1]=='linux'
def signed_extra_pin(c):
    name,digest,m=SIGNED_EXTRA[c]
    return f'test/e2e/catalog/historical-signed-{name}-proof.json',digest,m.POLICY,m.RUN,m.HEAD,m.TREE
def signed_extra_proof(c,root):
    name,digest,policy,run,source,tree=signed_extra_pin(c)
    b=(root/name).read_bytes();req(hashlib.sha256(b).hexdigest()==digest,'signed core proof bytes changed')
    a=h.parse(b)
    req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(policy,run,1,source,tree,False),'signed core proof scope')
    req(a['signedCoreDenominator']==27 and a['functionalCoverageSeparate'] is True and len(a['eligible'])==1 and a['eligible'][0]['coreId']==c and a['eligible'][0]['platform']=='linux','signed core proof cell')
    return a
def load_native_ai(name):
    spec=importlib.util.spec_from_file_location('native_ai_'+name,HERE/f'e2e-historical-{name}-audit.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
NATIVE_AI={('GE-MR-006','linux'):('mr-local',load_native_ai('mr-local')),('GE-MY-006','linux'):('clipboard',load_native_ai('clipboard'))}
# Exact historical two-case scope, independently live replayed on proof-only
# run 52220899440. The ordinary PR audit must replay them again before admission.
NATIVE_TWO={
 ('GE-DIF-013','windows'):load_native_ai('native-dif013-windows'),
 ('GE-APP-001','macos'):load_native_ai('native-app-macos'),
}
NATIVE_TWO_SOURCES={
 'edf4e6300d27e44cb114235b9b1c8c244c596a01':'6241a5b773eac06eed6c8af057de7a0e91a7e32b',
 'c614323d261317e2f4344d258c17932a2a4d0ac1':'3cdbfe95565ee1e01809f513ed273abea93d9009',
 'f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a':'8431d3e801c27ca3b58012f08c8cfb894942245a',
}
NATIVE_DIAGNOSTICS_KEY=('GE-NAT-007','linux')
SIGNED_RESTART_KEY=('core-open-restart-identity','linux')
diagnostics=load_native_ai('native-diagnostics')
signed_restart=load_signed('open-restart')
# Exact public source trees, fetched only when the corresponding cell needs replay.
DIAGNOSTICS_SOURCES={
 h.frozen.PRIOR['head']:h.frozen.TREE,
 'edf4e6300d27e44cb114235b9b1c8c244c596a01':'6241a5b773eac06eed6c8af057de7a0e91a7e32b',
 'afb33733617b4882c2f7e4a56e6ad11776d0f712':'0832e014f262a0bb16b4804b9485216242bfce6d',
}
SIGNED_RESTART_SOURCES={signed_restart.HEAD:signed_restart.TREE,h.signed.HEAD:h.signed.TREE}
NATIVE_AI_RECORDS={'GE-MR-006': {'id': 'GE-MR-006', 'platform': 'linux', 'conclusion': 'passed', 'scope': 'historical-native-instrumented-functional', 'baselineSha': '12e765ef63790bd41900bcd0164e088ae2a8b520', 'baselineTree': 'bdaa0a50a89c8b4f76e02c0655bef056438c1043', 'policy': 'native-frozen-historical-mr-local-v1', 'runId': 52118199801, 'runAttempt': 1, 'testedSourceSha': '8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8', 'testedTree': '227020fdbfca6435cb91516d941225949c0f8713', 'proofFile': 'test/e2e/catalog/historical-mr-local-proof.json', 'proofSha256': 'fd0fa279696fcbd55690c7221a886f5d8bb71aec11cf81cb6156b295e8e6b8cf'}, 'GE-MY-006': {'id': 'GE-MY-006', 'platform': 'linux', 'conclusion': 'passed', 'scope': 'historical-native-instrumented-functional', 'baselineSha': '12e765ef63790bd41900bcd0164e088ae2a8b520', 'baselineTree': 'bdaa0a50a89c8b4f76e02c0655bef056438c1043', 'policy': 'historical-clipboard-union-v1', 'runId': 52173542843, 'runAttempt': 1, 'testedSourceSha': '0d256796dc0538c8ebabfb6691be544d184a8b2a', 'testedTree': '45e224c4cc148d7901fc6129950eb285bcdbcae5', 'proofFile': 'test/e2e/catalog/historical-clipboard-proof.json', 'proofSha256': '518af0592387407154504202178448290c5bc58dece36d0a380c4db8142279f2'}}
def native_ai_proof(key,root):
    case,platform=key;name,_=NATIVE_AI[key];r=NATIVE_AI_RECORDS[case]
    b=(root/r['proofFile']).read_bytes();req(hashlib.sha256(b).hexdigest()==r['proofSha256'],'exact native MR/clipboard manifest bytes changed')
    m=h.parse(b);a=m['audit']
    req(m['schemaVersion']==1 and m['repository']==h.REPO and m['repositoryId']==h.REPO_ID and m['baseline']==BASELINE and m['canonicalNativeDenominator']==96 and m['canonicalAdmissionChanged'] is False and a['policy']==r['policy'] and a['caseAdmitted'] is False,'exact native MR/clipboard scope')
    if case=='GE-MR-006':
        req((a['run'],a['attempt'],a['source'],a['tree'])==(r['runId'],1,r['testedSourceSha'],r['testedTree']) and a['eligible']==[{'caseId':case,'layer':'native','platform':platform,'scenarios':['forge-gui-mr-local','forge-gui-mr-local-missing','forge-gui-mr-local-ambiguous']}] and set(m['rawScenarios'])=={'unique','missing','ambiguous'},'exact whole MR scope')
    else:
        req(a['caseId']==case and a['layer']=='native' and a['platform']==platform and a['signedReleaseClaim'] is False and a['eligibleCandidateCount']==1 and set(m['rawScenarios'])=={'roles','bracket'} and (a['checked']['bracket']['run'],a['checked']['bracket']['source'],a['checked']['bracket']['tree'])==(r['runId'],r['testedSourceSha'],r['testedTree']),'exact clipboard union scope')
    return m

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
app002=load_native_ai('native-app002-cohort')
sec001=load_native_ai('native-sec001-linux')
sec002=load_native_ai('native-sec002-linux')
int003=load_native_ai('native-int003-linux')
def expected(kind,c,platform,root=ROOT):
    if kind=='native' and (c,platform) in int003.KEYS:return int003.expected(root,c,platform)
    if kind=='native' and (c,platform) in sec002.KEYS:return sec002.expected(root,c,platform)
    if kind=='native' and (c,platform) in sec001.KEYS:return sec001.expected(root,c,platform)
    if kind=='native' and (c,platform) in app002.KEYS:return app002.expected(root,c,platform)
    if kind=='native' and c==NATIVE_DIAGNOSTICS_KEY[0]:return diagnostics.expected(root,c,platform)
    if kind=='signed' and (c,platform)==SIGNED_WIN_RESTART_KEY:
        a=signed_win_restart_proof(root);return {'id':c,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':a['policy'],'runId':a['run'],'runAttempt':1,'testedSourceSha':a['source'],'testedTree':a['tree'],'proofFile':SIGNED_WIN_RESTART_FILE,'proofSha256':SIGNED_WIN_RESTART_SHA}
    if kind=='signed' and (c,platform)==SIGNED_MAC_RESTART_KEY:
        a=signed_mac_restart_proof(root);return {'id':c,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':a['policy'],'runId':a['run'],'runAttempt':1,'testedSourceSha':a['source'],'testedTree':a['tree'],'proofFile':SIGNED_MAC_RESTART_FILE,'proofSha256':SIGNED_MAC_RESTART_SHA}
    if kind=='signed' and c==SIGNED_RESTART_KEY[0]:return signed_restart.expected(root,c,platform)
    if kind=='signed' and (c,platform)==SIGNED_AGENT_KEY:return signed_agent.expected(root,c,platform)
    if kind=='signed' and (c,platform)==SIGNED_WIN_SYNC_KEY:
        a=signed_win_sync_proof(root)
        return {'id':c,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':a['policy'],'runId':a['run'],'runAttempt':1,'testedSourceSha':a['source'],'testedTree':a['tree'],'proofFile':SIGNED_WIN_SYNC_FILE,'proofSha256':SIGNED_WIN_SYNC_SHA}
    if kind=='signed' and (c,platform) in signed_mac_beta_cancel.KEYS:return signed_mac_beta_cancel.expected(root,c,platform)
    if kind=='signed' and (c,platform)==SIGNED_MAC_INDEX_KEY:return signed_mac_index.expected(root,c,platform)
    if kind=='signed' and (c,platform)==SIGNED_WINDOWS_KEY:
        a=signed_windows_proof(root)
        return {'id':c,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':a['policy'],'runId':a['run'],'runAttempt':1,'testedSourceSha':a['source'],'testedTree':a['tree'],'proofFile':SIGNED_WINDOWS_FILE,'proofSha256':SIGNED_WINDOWS_SHA}
    if kind=='signed' and (c,platform)==SIGNED_MAC_KEY:
        a=signed_mac_proof(root)
        return {'id':c,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':a['policy'],'runId':a['run'],'runAttempt':1,'testedSourceSha':a['source'],'testedTree':a['tree'],'proofFile':SIGNED_MAC_FILE,'proofSha256':SIGNED_MAC_SHA}
    if kind=="native" and (c,platform) in NATIVE_TWO:return NATIVE_TWO[(c,platform)].expected(root,c,platform)
    if kind=="native" and (c,platform) in v3.CELLS:return v3.expected(root,c,platform)
    if kind=="native" and (c,platform) in supp.CELLS:return supp.expected(root,c,platform)
    if kind=='native' and (c,platform) in NATIVE_AI:
        native_ai_proof((c,platform),root);return dict(NATIVE_AI_RECORDS[c])
    if kind=='native' and platform!='linux':
        req((c,platform) in desktop.CELLS,'unreviewed desktop cell')
        return {'id':c,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional','baselineSha':h.B,'baselineTree':h.BT,'policy':desktop.POLICY,'runId':desktop.RUN,'runAttempt':1,'testedSourceSha':desktop.HEAD,'testedTree':desktop.TREE,'proofFile':desktop.FILE,'proofSha256':desktop.SHA}
    if kind=='signed' and signed_extra_key((c,platform)):
        name,digest,policy,run,source,tree=signed_extra_pin(c)
        return {'id':c,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':policy,'runId':run,'runAttempt':1,'testedSourceSha':source,'testedTree':tree,'proofFile':name,'proofSha256':digest}
    name,digest,policy,run,source,tree=PROOFS[kind]
    req((kind=='native' and c in h.CASES and platform=='linux') or (kind=='signed' and platform in SIGNED_PLATFORMS.get(c,())),'unreviewed historical cell')
    return {'id':c,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional' if kind=='native' else 'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':policy,'runId':run,'runAttempt':1,'testedSourceSha':source,'testedTree':tree,'proofFile':name,'proofSha256':digest}
def signed_policy(c,rows,root=ROOT):
    if not rows:return 'not-implemented'
    policies={expected('signed',c,r['platform'],root)['policy'] for r in rows}
    if len(policies)==1:return next(iter(policies))
    if c==SIGNED_MAC_RESTART_KEY[0] and len(rows)==3:
        req({r['platform'] for r in rows}=={'linux','windows','macos'} and policies=={signed_restart.POLICY,signed_mac_restart.POLICY,signed_win_restart.POLICY},'unreviewed restart triple policy');return signed_win_restart.MIXED
    if c==SIGNED_MAC_RESTART_KEY[0]:
        req(len(rows)==2 and {r['platform'] for r in rows}=={'linux','macos'} and policies=={signed_restart.POLICY,signed_mac_restart.POLICY},'unreviewed Mac restart mixed policy');return signed_mac_restart.MIXED
    if c==SIGNED_WIN_SYNC_KEY[0] and len(rows)==3:
        req({r['platform'] for r in rows}=={'linux','windows','macos'} and policies=={'signed-git-local-sync-linux-historical-v1',signed_win_sync.POLICY,signed_mac_beta_cancel.POLICY},'unreviewed Mac Sync triple policy');return signed_mac_beta_cancel.MIXED[c]
    if c=='core-worktree-repo':
        req(len(rows)==2 and {r['platform'] for r in rows}=={'linux','macos'} and policies=={'signed-worktree-linux-historical-v1',signed_mac_beta_cancel.POLICY},'unreviewed Mac Worktree mixed policy');return signed_mac_beta_cancel.MIXED[c]
    if c==SIGNED_WIN_SYNC_KEY[0]:
        req(len(rows)==2 and {r['platform'] for r in rows}=={'linux','windows'} and policies=={'signed-git-local-sync-linux-historical-v1',signed_win_sync.POLICY},'unreviewed Windows Sync mixed policy');return signed_win_sync.MIXED
    if c==SIGNED_MAC_INDEX_KEY[0] and len(rows)==3:
        req({r['platform'] for r in rows}=={'linux','windows','macos'} and policies=={'signed-git-index-commit-linux-historical-v1',signed_windows.POLICY,signed_mac_index.POLICY},'unreviewed exact signed index triple policy');return signed_mac_index.MIXED
    if c==SIGNED_WINDOWS_KEY[0]:
        req(len(rows)==2 and {r['platform'] for r in rows}=={'linux','windows'} and policies=={'signed-git-index-commit-linux-historical-v1',signed_windows.POLICY},'unreviewed Windows index mixed policy')
        return signed_windows.MIXED
    if c=='delivery-install-launch-remove' and len(rows)==3:
        req({r['platform'] for r in rows}=={'windows','linux','macos'} and policies=={'signed-prior-delivery-v1','signed-portable-linux-delivery-historical-v1','signed-portable-macos-delivery-historical-v1'},'unreviewed signed triple')
        return 'signed-portable-linux-macos-and-prior-windows-v1'
    req(c=='delivery-install-launch-remove' and len(rows)==2 and {r['platform'] for r in rows}=={'windows','linux'} and policies=={'signed-prior-delivery-v1','signed-portable-linux-delivery-historical-v1'},'unreviewed mixed signed policy')
    return 'signed-portable-linux-and-prior-windows-v1'
def records(kind,doc,root=ROOT):
    req(isinstance(doc,dict),'invalid ledger')
    if kind=='native':
        req(doc['schemaVersion']==1 and doc['scope']=='historical-native-instrumented-functional' and doc['baseline']==BASELINE and doc['canonicalNativeDenominator']==96 and doc['canonicalBaselineGateChanged'] is False,'native ledger scope')
        rows=[(x['id'],x) for x in doc['verifiedResults']]
    else:
        req(doc['schemaVersion']==1 and doc['scope']=='signed-production-package-core' and doc['functionalCoverageSeparate'] is True and doc['pilotEvidenceAdmissible'] is False and doc['release']['sourceSha']==h.B and doc['release']['sourceTree']==h.BT,'signed ledger scope')
        cells=doc['cells'];req(len(cells)==9 and len({c['id'] for c in cells})==9 and all(c['platforms']==['linux','windows','macos'] for c in cells),'signed denominator')
        rows=[]
        for c in cells:
            xs=c['verifiedResults'];req(c['admissionPolicy']==signed_policy(c['id'],xs,root),'unsupported signed policy')
            rows.extend((c['id'],r) for r in xs)
    out={}
    for c,r in rows:
        k=(c,r['platform']);req(k not in out and r==expected(kind,*k,root),'invalid/duplicate historical admission record')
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
def legacy_should_replay(old,new,changed,kind,exact_supp):
    # Always execute legacy selection first (including revocation checks).
    return select(old,new,changed,kind) and not(exact_supp and old==new)
def verify_live(kind,root,m,need,native,signed):
    if not need:return False
    actual=native(root) if kind=='native' else signed(root,root/PRIOR)
    req(actual==m['audit'] and actual['caseAdmitted'] is False,'independently regenerated historical proof does not equal fixed manifest')
    return True

def verify_signed_extra(c,root,old,new,changed,runner,skip_unchanged=False):
    # Old original signed rows never get removed/modified, and each extra cell
    # must regenerate its whole independent receipt before row addition.
    a=signed_extra_proof(c,root)
    before={k:v for k,v in old.items() if k==(c,'linux')};after={k:v for k,v in new.items() if k==(c,'linux')}
    name=SIGNED_EXTRA[c][0]
    relevant={signed_extra_pin(c)[0],f'scripts/e2e-signed-{name}-historical.py',f'scripts/e2e-signed-{name}-historical.test.py'}
    need=select(before,after,changed,'signed') or bool(after and relevant&changed)
    if not need or (skip_unchanged and before==after):return False
    actual=runner(root,root/PRIOR)
    req(actual==a and actual['caseAdmitted'] is False,'independently regenerated signed core proof differs')
    return True
def verify_signed_mac(root,old,new,changed,runner):
    a=signed_mac_proof(root)
    before={k:v for k,v in old.items() if k==SIGNED_MAC_KEY};after={k:v for k,v in new.items() if k==SIGNED_MAC_KEY}
    relevant={SIGNED_MAC_FILE,'scripts/e2e-signed-macos-delivery-historical.py','scripts/e2e-signed-macos-delivery-historical.test.py'}
    if not (select(before,after,changed,'signed') or bool(after and relevant&changed)):return False
    actual=runner(root,root/PRIOR);req(actual==a and actual['caseAdmitted'] is False,'independently regenerated Mac signed delivery proof differs')
    return True
def require_two_append(before,current):
    # New historical native pair is append-only, with every one of the old
    # ordered twenty-five records and top-level ledger byte values preserved.
    old=before['verifiedResults'];new=current['verifiedResults']
    added=[(x['id'],x['platform']) for x in new[len(old):]]
    req(len(old)==25 and len(new)==27 and new[:len(old)]==old and added==list(NATIVE_TWO),'only exact two new native rows may be appended')
    req({k:v for k,v in before.items() if k!='verifiedResults'}=={k:v for k,v in current.items() if k!='verifiedResults'},'historical ledger scope changed')
def prepare_two_sources(root):
    url=scope_guard.git(root,'remote','get-url','origin').decode().strip()
    req(url in ('https://github.com/flowforever/GitEverything','https://github.com/flowforever/GitEverything.git'),'unexpected historical source origin')
    for sha,tree in NATIVE_TWO_SOURCES.items():
        p=subprocess.run(['git','-C',str(root),'rev-parse',sha+'^{tree}'],capture_output=True,text=True)
        if p.returncode:subprocess.run(['git','-C',str(root),'fetch','--no-tags','--no-write-fetch-head','origin',sha],check=True,timeout=120)
        req(scope_guard.git(root,'rev-parse',sha+'^{tree}').decode().strip()==tree,'wrong exact historical source tree')
def two_native_need(key,root,old,new,changed):
    module=NATIVE_TWO[key];before={k:v for k,v in old.items() if k==key};after={k:v for k,v in new.items() if k==key}
    relevant={module.FILE,'scripts/'+pathlib.Path(module.__file__).name,'scripts/'+pathlib.Path(module.__file__).stem+'.test.py'}
    return select(before,after,changed,'native') or bool(after and relevant&changed)
def verify_two_native(key,root,runner):
    module=NATIVE_TWO[key];actual=runner(root)
    req(actual==module.proof(root) and actual['caseAdmitted'] is False and actual['canonicalAdmissionChanged'] is False,'independently regenerated exact native two-case proof differs')
    return True
def require_new_cell_append(kind,before,current):
    # One new verified row in each separate ledger; all historical scope and
    # pre-existing ordered records/other core cells stay exactly unchanged.
    if kind=='native':
        old=before['verifiedResults'];new=current['verifiedResults']
        req(len(old)==27 and len(new)==28 and new[:-1]==old and (new[-1]['id'],new[-1]['platform'])==NATIVE_DIAGNOSTICS_KEY,'only exact diagnostic native row may be appended')
        req({k:v for k,v in before.items() if k!='verifiedResults'}=={k:v for k,v in current.items() if k!='verifiedResults'},'native ledger scope changed')
    else:
        req({k:v for k,v in before.items() if k!='cells'}=={k:v for k,v in current.items() if k!='cells'} and len(before['cells'])==len(current['cells'])==9,'signed ledger scope changed')
        for old,new in zip(before['cells'],current['cells']):
            if old['id']!=SIGNED_RESTART_KEY[0]:req(old==new,'unrelated signed core changed');continue
            req(old['admissionPolicy']=='not-implemented' and old['verifiedResults']==[] and new['admissionPolicy']==signed_restart.POLICY and len(new['verifiedResults'])==1 and (new['verifiedResults'][0]['id'],new['verifiedResults'][0]['platform'])==SIGNED_RESTART_KEY,'only exact signed restart row may be appended')
            req({k:v for k,v in old.items() if k not in ('admissionPolicy','verifiedResults')}=={k:v for k,v in new.items() if k not in ('admissionPolicy','verifiedResults')},'signed restart Core definition changed')
        req(sum(len(c['verifiedResults']) for c in before['cells'])==12 and sum(len(c['verifiedResults']) for c in current['cells'])==13,'signed row count changed')
def prepare_new_sources(root,sources):
    url=scope_guard.git(root,'remote','get-url','origin').decode().strip()
    req(url in ('https://github.com/flowforever/GitEverything','https://github.com/flowforever/GitEverything.git'),'unexpected historical source origin')
    for sha,tree in sources.items():
        p=subprocess.run(['git','-C',str(root),'rev-parse',sha+'^{tree}'],capture_output=True,text=True)
        if p.returncode:subprocess.run(['git','-C',str(root),'fetch','--no-tags','--no-write-fetch-head','origin',sha],check=True,timeout=120)
        req(scope_guard.git(root,'rev-parse',sha+'^{tree}').decode().strip()==tree,'wrong exact new historical source tree')
def new_cell_need(kind,old,new,changed):
    key,module=(NATIVE_DIAGNOSTICS_KEY,diagnostics) if kind=='native' else (SIGNED_RESTART_KEY,signed_restart)
    before={k:v for k,v in old.items() if k==key};after={k:v for k,v in new.items() if k==key}
    relevant={module.FILE,'scripts/'+pathlib.Path(module.__file__).name,'scripts/'+pathlib.Path(module.__file__).stem+'.test.py'}
    return select(before,after,changed,kind) or bool(after and relevant&changed)
def verify_new_cell(kind,root,runner):
    module=diagnostics if kind=='native' else signed_restart
    actual=runner(root) if kind=='native' else runner(root,root/PRIOR)
    req(actual==module.proof(root) and actual['caseAdmitted'] is False,'independently regenerated new historical proof differs')
    if kind=='native':req(actual['canonicalAdmissionChanged'] is False,'canonical native gate changed')
    else:req(actual['functionalCoverageSeparate'] is True,'signed core scope conflated')
    return True
def guard_sec002_unchanged(old,current,changed):
    before={k:v for k,v in old.items() if k in sec002.KEYS}
    after={k:v for k,v in current.items() if k in sec002.KEYS}
    relevant={sec002.FILE,'scripts/e2e-historical-native-sec002-linux-audit.py','scripts/e2e-historical-native-sec002-linux-audit.test.py'}
    req(before==after and not (after and relevant&changed),'SEC002 proof changes require separately reviewed exact cohort route')

def guard_int003_unchanged(old,current,changed):
    before={k:v for k,v in old.items() if k in int003.KEYS}
    after={k:v for k,v in current.items() if k in int003.KEYS}
    relevant={int003.FILE,'scripts/e2e-historical-native-int003-linux-audit.py','scripts/e2e-historical-native-int003-linux-audit.test.py'}
    req(before==after and not (after and relevant&changed),'INT003 proof changes require separately reviewed exact cohort route')
def require_mac_beta_cancel_append(root,old_s,new_s):
    old=records('signed',old_s,root);new=records('signed',new_s,root)
    req(len(old)==20 and len(new)==22 and set(new)-set(old)==signed_mac_beta_cancel.KEYS and all(new[k]==v for k,v in old.items()),'wrong exact signed-only Mac composite append')
    expected_doc=json.loads(json.dumps(old_s))
    for c,p in sorted(signed_mac_beta_cancel.KEYS):
        cell=next(x for x in expected_doc['cells'] if x['id']==c)
        cell['admissionPolicy']=signed_mac_beta_cancel.MIXED[c];cell['verifiedResults'].append(signed_mac_beta_cancel.expected(root,c,p))
    req(expected_doc==new_s,'old signed ledger scope or ordered rows changed')
    return True

def require_mac_index_append(root,old_s,new_s):
    old=records('signed',old_s,root);new=records('signed',new_s,root)
    req(len(old)==19 and len(new)==20 and set(new)-set(old)=={SIGNED_MAC_INDEX_KEY} and all(new[k]==v for k,v in old.items()),'wrong exact signed-only Mac index append')
    expected_doc=json.loads(json.dumps(old_s));cell=next(c for c in expected_doc['cells'] if c['id']==SIGNED_MAC_INDEX_KEY[0])
    cell['admissionPolicy']=signed_mac_index.MIXED;cell['verifiedResults'].append(signed_mac_index.expected(root,*SIGNED_MAC_INDEX_KEY))
    req(expected_doc==new_s,'old signed ledger scope or ordered rows changed')
    return True

def audit(root,base,*,native=h.native_audit,signed=h.signed_audit,desktop_native=desktop.audit,signed_extra=None,supplemental_native=supp.live,native_ai=None,git_wt_native=v3.audit,signed_mac_runner=signed_mac.audit,native_two=None,diagnostics_runner=diagnostics.audit,signed_restart_runner=signed_restart.audit):
    req(re.fullmatch('[a-f0-9]{40}',base),'bad admission PR base')
    subprocess.run(['git','-C',str(root),'merge-base','--is-ancestor',h.B,base],check=True)
    changed=set(subprocess.check_output(['git','-C',str(root),'diff','--name-only','-z',base,'HEAD']).decode().split('\0'))-{''}
    head=scope_guard.git(root,'rev-parse','HEAD').decode().strip();tree=scope_guard.git(root,'rev-parse',base+'^{tree}').decode().strip()
    # Only exact reviewed one-time supplemental scope can avoid replaying
    # unchanged ORIGINAL historical rows; never waive new or altered proofs.
    exact_supp=False
    exact_new_context=False
    if os.environ.get('GITHUB_EVENT_NAME')=='pull_request':
        actual_base,actual_head,actual_paths,same,tied=scope_guard.exact_context(root,os.environ)
        if (actual_base,actual_head,actual_paths)==(base,head,changed):
            exact_new_context=bool(same and tied)
            exact_supp=scope_guard.supplemental_skip(root,changed,base,tree,same,tied,scope_guard.supplemental_product_equal(root,base,head),'pull_request')
    if base=='c329954d38b851d22cd8e932d3fbde5263aef755' and os.environ.get('GITHUB_HEAD_REF')=='test/e2e-historical-signed-macos-beta-cancel':
        spec=importlib.util.spec_from_file_location('post379_signed_scope',HERE/'e2e-post379-mac-signed-evidence-scope.py')
        signed_scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(signed_scope)
        req(exact_new_context and signed_scope.classify(root,os.environ),'exact post379 signed-only evidence audit route required')
        old_n=read_base(root,base,NATIVE_LEDGER);new_n=h.parse((root/NATIVE_LEDGER).read_bytes())
        req(old_n==new_n and len(records('native',new_n,root))==34,'native ledger changed')
        old_s=read_base(root,base,SIGNED_LEDGER);new_s=h.parse((root/SIGNED_LEDGER).read_bytes())
        require_mac_beta_cancel_append(root,old_s,new_s)
        actual=signed_mac_beta_cancel.audit(root,root/PRIOR)
        req(actual==signed_mac_beta_cancel.proof(root) and actual['caseAdmitted'] is False,'independent Mac composite replay differs')
        return {'native':{'newOrChangedAuditPerformed':False,'newRows':0,'verifiedLedgerRows':34},'signed':{'newOrChangedAuditPerformed':True,'newRows':2,'verifiedLedgerRows':22}}
    if base=='c93e12e7f69605f8c0b6f54a551969469971a1ce' and os.environ.get('GITHUB_HEAD_REF')=='test/e2e-historical-signed-macos-index':
        spec=importlib.util.spec_from_file_location('post378_signed_scope',HERE/'e2e-post378-signed-evidence-scope.py')
        signed_scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(signed_scope)
        req(exact_new_context and signed_scope.classify(root,os.environ),'exact post378 signed-only evidence audit route required')
        old_n=read_base(root,base,NATIVE_LEDGER);new_n=h.parse((root/NATIVE_LEDGER).read_bytes())
        req(old_n==new_n and len(records('native',new_n,root))==34,'native ledger changed')
        old_s=read_base(root,base,SIGNED_LEDGER);new_s=h.parse((root/SIGNED_LEDGER).read_bytes())
        require_mac_index_append(root,old_s,new_s)
        actual=signed_mac_index.audit(root,root/PRIOR)
        req(actual==signed_mac_index.proof(root) and actual['caseAdmitted'] is False,'independent Mac index replay differs')
        return {'native':{'newOrChangedAuditPerformed':False,'newRows':0,'verifiedLedgerRows':34},'signed':{'newOrChangedAuditPerformed':True,'newRows':1,'verifiedLedgerRows':20}}
    if base=='5cb85acaaee1ef2204e9c26391fd0bbc492223a4' and os.environ.get('GITHUB_HEAD_REF')=='test/e2e-historical-signed-mr-native-cohort':
        spec=importlib.util.spec_from_file_location('post370_scope',HERE/'e2e-post370-evidence-scope.py')
        scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
        req(exact_new_context and scope.classify(root,os.environ),'exact post370 evidence-only audit route required')
        old_n=read_base(root,base,NATIVE_LEDGER);new_n=h.parse((root/NATIVE_LEDGER).read_bytes())
        old=records('native',old_n,root);new=records('native',new_n,root)
        req(len(old)==28 and len(new)==31 and set(new)-set(old)==app002.KEYS and all(new[k]==v for k,v in old.items()),'wrong APP002-only append')
        expected_n=json.loads(json.dumps(old_n));expected_n['verifiedResults'] += [app002.expected(root,'GE-APP-002',p) for p in ('linux','macos','windows')]
        req(expected_n==new_n,'old historical native ledger scope or ordered rows changed')
        old_s=read_base(root,base,SIGNED_LEDGER);new_s=h.parse((root/SIGNED_LEDGER).read_bytes())
        old=records('signed',old_s,root);new=records('signed',new_s,root)
        k=('core-mr-review-diff','linux')
        req(len(old)==18 and len(new)==19 and set(new)-set(old)=={k} and all(new[x]==v for x,v in old.items()),'wrong exact signed-only append')
        expected_s=json.loads(json.dumps(old_s));cell=next(c for c in expected_s['cells'] if c['id']==k[0])
        cell['admissionPolicy']=SIGNED_EXTRA[k[0]][2].POLICY;cell['verifiedResults'].append(expected('signed',*k,root))
        req(expected_s==new_s,'old signed ledger scope or ordered rows changed')
        # Fetch only reviewed exact historical objects if checkout lacks them.
        url=h.git(root,'remote','get-url','origin').decode().strip()
        req(url in ('https://github.com/flowforever/GitEverything','https://github.com/flowforever/GitEverything.git'),'unexpected source origin')
        for source,source_tree in app002.SOURCES.items():
            p=subprocess.run(['git','-C',str(root),'rev-parse',source+'^{tree}'],capture_output=True,text=True)
            if p.returncode:subprocess.run(['git','-C',str(root),'fetch','--no-tags','--no-write-fetch-head','origin',source],check=True,timeout=120)
            req(h.git(root,'rev-parse',source+'^{tree}').decode().strip()==source_tree,'wrong exact APP002 source tree')
        actual=app002.audit(root)
        req(actual==app002.proof(root) and actual['caseAdmitted'] is False,'APP002 full independent replay differs')
        actual=SIGNED_EXTRA[k[0]][2].audit(root,root/PRIOR)
        req(actual==signed_extra_proof(k[0],root) and actual['caseAdmitted'] is False,'signed MR independent replay differs')
        return {'native':{'newOrChangedAuditPerformed':True,'newRows':3,'verifiedLedgerRows':31},'signed':{'newOrChangedAuditPerformed':True,'newRows':1,'verifiedLedgerRows':19}}
    if base=='0239ca0ae7d945330c0ec2f26d6e601eda1e831b' and os.environ.get('GITHUB_HEAD_REF')=='test/e2e-historical-signed-core-macos-restart-windows-sync':
        spec=importlib.util.spec_from_file_location('mac_scope',HERE/'e2e-signed-macos-restart-scope.py')
        ms=importlib.util.module_from_spec(spec);spec.loader.exec_module(ms)
        req(exact_new_context and ms.classify(root,os.environ),'exact Mac signed-only audit route required')
        old_n=read_base(root,base,NATIVE_LEDGER);new_n=h.parse((root/NATIVE_LEDGER).read_bytes())
        req(old_n==new_n and len(records('native',new_n,root))==28,'native ledger changed')
        old_s=read_base(root,base,SIGNED_LEDGER);new_s=h.parse((root/SIGNED_LEDGER).read_bytes())
        old=records('signed',old_s,root);new=records('signed',new_s,root)
        req(len(old)==15 and len(new)==18 and set(new)-set(old)=={SIGNED_MAC_RESTART_KEY,SIGNED_WIN_SYNC_KEY,SIGNED_WIN_RESTART_KEY} and all(new[k]==v for k,v in old.items()),'wrong exact signed-only append')
        expected_doc=json.loads(json.dumps(old_s));cell=next(c for c in expected_doc['cells'] if c['id']==SIGNED_MAC_RESTART_KEY[0])
        cell['admissionPolicy']=signed_mac_restart.MIXED;cell['verifiedResults'].append(expected('signed',*SIGNED_MAC_RESTART_KEY,root))
        cell=next(c for c in expected_doc['cells'] if c['id']==SIGNED_WIN_SYNC_KEY[0]);cell['admissionPolicy']=signed_win_sync.MIXED;cell['verifiedResults'].append(expected('signed',*SIGNED_WIN_SYNC_KEY,root))
        cell=next(c for c in expected_doc['cells'] if c['id']==SIGNED_WIN_RESTART_KEY[0]);cell['admissionPolicy']=signed_win_restart.MIXED;cell['verifiedResults'].append(expected('signed',*SIGNED_WIN_RESTART_KEY,root))
        req(expected_doc==new_s,'old signed ledger scope or ordered rows changed')
        actual=signed_mac_restart.audit(root,root/PRIOR);req(actual==signed_mac_restart_proof(root) and actual['caseAdmitted'] is False,'independent Mac restart proof differs')
        actual=signed_win_sync.audit(root,root/PRIOR);req(actual==signed_win_sync_proof(root) and actual['caseAdmitted'] is False,'independent Windows Sync proof differs')
        actual=signed_win_restart.audit(root,root/PRIOR);req(actual==signed_win_restart_proof(root) and actual['caseAdmitted'] is False,'independent Windows restart proof differs')
        return {'native':{'newOrChangedAuditPerformed':False,'newRows':0,'verifiedLedgerRows':28},'signed':{'newOrChangedAuditPerformed':True,'newRows':3,'verifiedLedgerRows':18}}
    # The two exact Windows/Agent signed-only append must not replay materially
    # unchanged old native/signed evidence or rebuild a product. All old
    # rows and source/receipt bytes remain pinned to the reviewed base;
    # any other branch/scope follows the original audit below.
    if base=='01b577d0e39114ec5ea545b752c4f714f1284dab' and os.environ.get('GITHUB_HEAD_REF')=='test/e2e-historical-signed-core-windows-agent':
        spec=importlib.util.spec_from_file_location('windows_scope',HERE/'e2e-signed-windows-index-scope.py')
        ws=importlib.util.module_from_spec(spec);spec.loader.exec_module(ws)
        req(exact_new_context and ws.classify(root,os.environ),'exact Windows signed-only audit route required')
        old_n=read_base(root,base,NATIVE_LEDGER);new_n=h.parse((root/NATIVE_LEDGER).read_bytes())
        req(old_n==new_n and len(records('native',new_n,root))==28,'native ledger changed')
        old_s=read_base(root,base,SIGNED_LEDGER);new_s=h.parse((root/SIGNED_LEDGER).read_bytes())
        old=records('signed',old_s,root);new=records('signed',new_s,root)
        req(len(old)==13 and len(new)==15 and set(new)-set(old)=={SIGNED_WINDOWS_KEY,SIGNED_AGENT_KEY} and all(new[k]==v for k,v in old.items()),'wrong signed-only append')
        expected_doc=json.loads(json.dumps(old_s));cell=next(c for c in expected_doc['cells'] if c['id']==SIGNED_WINDOWS_KEY[0])
        cell['admissionPolicy']=signed_windows.MIXED;cell['verifiedResults'].append(expected('signed',*SIGNED_WINDOWS_KEY,root))
        cell=next(c for c in expected_doc['cells'] if c['id']==SIGNED_AGENT_KEY[0])
        cell['admissionPolicy']=signed_agent.POLICY;cell['verifiedResults'].append(expected('signed',*SIGNED_AGENT_KEY,root))
        req(expected_doc==new_s,'old signed ledger scope or ordered rows changed')
        actual=signed_windows.audit(root,root/PRIOR);req(actual==signed_windows_proof(root) and actual['caseAdmitted'] is False,'independent Windows signed proof differs')
        actual=signed_agent.audit(root,root/PRIOR);req(actual==signed_agent.proof(root) and actual['caseAdmitted'] is False,'independent Agent signed proof differs')
        return {'native':{'newOrChangedAuditPerformed':False,'newRows':0,'verifiedLedgerRows':28},'signed':{'newOrChangedAuditPerformed':True,'newRows':2,'verifiedLedgerRows':15}}
    old_mac=read_base(root,base,SIGNED_LEDGER);new_mac=h.parse((root/SIGNED_LEDGER).read_bytes())
    old_rows=records('signed',old_mac,root) if old_mac is not None else {};new_rows=records('signed',new_mac,root)
    req(all(old_rows.get(k)==new_rows.get(k) for k in signed_mac_beta_cancel.KEYS) and not ({signed_mac_beta_cancel.FILE,'scripts/e2e-signed-macos-beta-cancel-historical.py','scripts/e2e-signed-macos-beta-cancel-historical.test.py'}&changed),'Mac composite changes require exact separately reviewed signed audit route')
    req(old_rows.get(SIGNED_MAC_INDEX_KEY)==new_rows.get(SIGNED_MAC_INDEX_KEY) and not ({signed_mac_index.FILE,'scripts/e2e-signed-macos-index-historical.py','scripts/e2e-signed-macos-index-historical.test.py'}&changed),'Mac index changes require exact separately reviewed signed audit route')
    next_exact=exact_supp and base==scope_guard.NEXT_SUPPLEMENTAL_BASE
    v3_exact=exact_supp and base==scope_guard.GIT_DIFF_BASE
    batch_exact=exact_supp and base==scope_guard.FROZEN_BATCH_BASE
    if exact_supp:
        # In addition to exact path and new-byte pins, independently compare
        # all old proof inputs with the fixed merged parent. Shared dispatcher
        # changes are covered by the pinned bytes and old-policy regression tests.
        legacy_inputs={PROOFS['native'][0],PROOFS['signed'][0],desktop.FILE,'scripts/e2e-historical-scope-audit.py','scripts/e2e-historical-desktop-audit.py','scripts/e2e-historical-proof-primitives.py','scripts/e2e-signed-core-historical.py'}
        req(all((root/n).read_bytes()==scope_guard.git(root,'show',base+':'+n) for n in legacy_inputs),'original historical proof implementation changed')
        if next_exact:
            prior_inputs={supp.FILE,'scripts/e2e-historical-native-supplemental.py','scripts/e2e-historical-native-supplemental.mjs','scripts/e2e-next-native-git-repo-audit.py','scripts/e2e-next-native-linux-rep-audit.py','scripts/e2e-next-native-win-rep-audit.py',NATIVE_LEDGER}
            for key,(name,_) in NATIVE_AI.items():
                prior_inputs|={f'test/e2e/catalog/historical-{name}-proof.json',f'scripts/e2e-historical-{name}-audit.py'}
            for c,(name,_,_) in SIGNED_EXTRA.items():
                if c!='delivery-install-launch-remove':prior_inputs|={signed_extra_pin(c)[0],f'scripts/e2e-signed-{name}-historical.py'}
            req(all((root/n).read_bytes()==scope_guard.git(root,'show',base+':'+n) for n in prior_inputs),'unchanged prior supplemental proof bytes differ')

    if v3_exact:
        # Keep every older policy input byte-for-byte unchanged. Only the
        # pinned dispatch changes and the exact five new rows are reviewed.
        prior_inputs={supp.FILE,'scripts/e2e-historical-native-supplemental.py','scripts/e2e-historical-native-supplemental.mjs','scripts/e2e-next-native-git-repo-audit.py','scripts/e2e-next-native-linux-rep-audit.py','scripts/e2e-next-native-win-rep-audit.py',SIGNED_LEDGER}
        for key,(name,_) in NATIVE_AI.items():prior_inputs|={f'test/e2e/catalog/historical-{name}-proof.json',f'scripts/e2e-historical-{name}-audit.py'}
        for c,(name,_,_) in SIGNED_EXTRA.items():prior_inputs|={signed_extra_pin(c)[0],f'scripts/e2e-signed-{name}-historical.py'}
        req(all((root/n).read_bytes()==scope_guard.git(root,'show',base+':'+n) for n in prior_inputs),'older native/signed proof bytes differ')
    if batch_exact:
        prior_inputs={supp.FILE,'scripts/e2e-historical-native-supplemental.py','scripts/e2e-historical-native-supplemental.mjs','scripts/e2e-next-native-git-repo-audit.py','scripts/e2e-next-native-linux-rep-audit.py','scripts/e2e-next-native-win-rep-audit.py',NATIVE_LEDGER,v3.FILE,'scripts/e2e-historical-native-git-worktree-proof.py','scripts/e2e-historical-native-git-worktree-proof.test.py'}
        for key,(name,_) in NATIVE_AI.items():prior_inputs|={f'test/e2e/catalog/historical-{name}-proof.json',f'scripts/e2e-historical-{name}-audit.py'}
        for c,(name,_,_) in SIGNED_EXTRA.items():prior_inputs|={signed_extra_pin(c)[0],f'scripts/e2e-signed-{name}-historical.py'}
        req(all((root/n).read_bytes()==scope_guard.git(root,'show',base+':'+n) for n in prior_inputs),'prior historical native/signed evidence changed')
    results={}
    for kind,name in [('native',NATIVE_LEDGER),('signed',SIGNED_LEDGER)]:
        m=proof(kind,root)
        before=read_base(root,base,name);old=records(kind,before,root) if before is not None else {}
        current_doc=h.parse((root/name).read_bytes());current=records(kind,current_doc,root)
        if kind=="native" and set(NATIVE_TWO)&(set(current)-set(old)):require_two_append(before,current_doc)
        new_key=NATIVE_DIAGNOSTICS_KEY if kind=='native' else SIGNED_RESTART_KEY
        if new_key in set(current)-set(old):require_new_cell_append(kind,before,current_doc)
        need=select(old,current,changed,kind)
        if next_exact:
            if kind=='native':req(len(old)==len(current)==20 and old==current,'next scope cannot change native evidence')
            else:req(len(old)==10 and len(current)==11 and set(current)-set(old)=={('delivery-install-launch-remove','linux')},'next scope must add only exact portable signed row')
        if v3_exact:
            if kind=='native':req(len(old)==20 and len(current)==25 and set(current)-set(old)==set(v3.CELLS),'v3 exact scope must append only five fixed native rows')
            else:req(len(old)==len(current)==11 and old==current,'v3 exact scope cannot change signed evidence')
        if batch_exact:
            if kind=='native':req(len(old)==len(current)==25 and old==current,'frozen layer batch cannot change native evidence')
            else:req(len(old)==11 and len(current)==12 and set(current)-set(old)=={SIGNED_MAC_KEY},'frozen layer batch must append only exact Mac signed delivery')
        if kind=='native':
            dm=desktop.proof(root)
            supp_old={k:v for k,v in old.items() if k in supp.CELLS};supp_current={k:v for k,v in current.items() if k in supp.CELLS}
            linux_old={k:v for k,v in old.items() if k[1]=='linux' and k not in supp.CELLS and k not in NATIVE_AI and k not in v3.CELLS and k not in NATIVE_TWO and k!=NATIVE_DIAGNOSTICS_KEY and k not in app002.KEYS and k not in sec001.KEYS and k not in sec002.KEYS and k not in int003.KEYS};linux_current={k:v for k,v in current.items() if k[1]=='linux' and k not in supp.CELLS and k not in NATIVE_AI and k not in v3.CELLS and k not in NATIVE_TWO and k!=NATIVE_DIAGNOSTICS_KEY and k not in app002.KEYS and k not in sec001.KEYS and k not in sec002.KEYS and k not in int003.KEYS}
            desk_old={k:v for k,v in old.items() if k[1]!='linux' and k not in supp.CELLS and k not in NATIVE_AI and k not in v3.CELLS and k not in NATIVE_TWO and k!=NATIVE_DIAGNOSTICS_KEY and k not in app002.KEYS and k not in sec001.KEYS and k not in sec002.KEYS and k not in int003.KEYS};desk_current={k:v for k,v in current.items() if k[1]!='linux' and k not in supp.CELLS and k not in NATIVE_AI and k not in v3.CELLS and k not in NATIVE_TWO and k!=NATIVE_DIAGNOSTICS_KEY and k not in app002.KEYS and k not in sec001.KEYS and k not in sec002.KEYS and k not in int003.KEYS}
            abefore={k:v for k,v in old.items() if k in app002.KEYS};aafter={k:v for k,v in current.items() if k in app002.KEYS}
            req(abefore==aafter and not (aafter and {app002.FILE,'scripts/e2e-historical-native-app002-cohort-audit.py'}&changed),'APP002 proof changes require a separately reviewed exact cohort route')
            sec_before={k:v for k,v in old.items() if k in sec001.KEYS};sec_after={k:v for k,v in current.items() if k in sec001.KEYS}
            req(sec_before==sec_after and not (sec_after and {sec001.FILE,'scripts/e2e-historical-native-sec001-linux-audit.py','scripts/e2e-historical-native-sec001-linux-audit.test.py'}&changed),'SEC001 proof changes require a separately reviewed exact cohort route')
            guard_sec002_unchanged(old,current,changed)
            guard_int003_unchanged(old,current,changed)
            # Historical scopes independently rerun when any of their own rows/inputs change.
            performed=verify_live(kind,root,m,legacy_should_replay(linux_old,linux_current,changed,kind,exact_supp),native,signed)
            desk_need=legacy_should_replay(desk_old,desk_current,changed,kind,exact_supp)
            if desk_need:
                actual=desktop_native(root,root)
                req(actual==dm['audit'] and actual['caseAdmitted'] is False,'independently regenerated desktop proof differs')
            performed=performed or desk_need
            sm=supp.proof(root)
            supp_relevant={supp.FILE,'scripts/e2e-historical-native-supplemental.py','scripts/e2e-next-native-git-repo-audit.py','scripts/e2e-next-native-linux-rep-audit.py','scripts/e2e-next-native-win-rep-audit.py'}
            supp_need=select(supp_old,supp_current,changed,kind) or bool(supp_current and supp_relevant&changed)
            if supp_need and not((next_exact or v3_exact or batch_exact) and supp_old==supp_current):
                actual=supplemental_native(root)
                req(actual==sm and actual['caseAdmitted'] is False,'independently regenerated supplemental native proof differs')
                performed=True
            for key,(name,module) in NATIVE_AI.items():
                am=native_ai_proof(key,root)
                before={k:v for k,v in old.items() if k==key};after={k:v for k,v in current.items() if k==key}
                relevant={f'test/e2e/catalog/historical-{name}-proof.json',f'scripts/e2e-historical-{name}-audit.py',f'scripts/e2e-historical-{name}-audit.test.py'}
                ai_need=select(before,after,changed,kind) or bool(after and relevant&changed)
                if ai_need and not((next_exact or v3_exact or batch_exact) and before==after):
                    runner=module.audit if native_ai is None else native_ai[key]
                    actual=runner(root)
                    req(actual==am['audit'] and actual['caseAdmitted'] is False,'independently regenerated MR/clipboard proof differs')
                    performed=True
            v3_old={k:v for k,v in old.items() if k in v3.CELLS};v3_current={k:v for k,v in current.items() if k in v3.CELLS}
            v3_relevant={v3.FILE,'scripts/e2e-historical-native-git-worktree-proof.py','scripts/e2e-historical-native-git-worktree-proof.test.py'}
            if (select(v3_old,v3_current,changed,kind) or bool(v3_current and v3_relevant&changed)) and not(batch_exact and v3_old==v3_current):
                actual=git_wt_native(root)
                req(actual==v3.proof(root) and actual['caseAdmitted'] is False,'independently regenerated v3 native proof differs')
                performed=True
            needed=[key for key in NATIVE_TWO if two_native_need(key,root,old,current,changed)]
            if needed:
                # New source fetches are scoped and immutable; no generic old
                # proof exemptions. Historical proofs compare against h.B/BT.
                req(exact_new_context,'new historical two-case audit requires exact same-repository PR source and changed roster')
                prepare_two_sources(root)
                for key in needed:
                    runner=NATIVE_TWO[key].audit if native_two is None else native_two[key]
                    performed=verify_two_native(key,root,runner) or performed
        else:
            legacy_old={k:v for k,v in old.items() if not signed_extra_key(k) and k!=SIGNED_MAC_KEY and k!=SIGNED_RESTART_KEY and k not in (SIGNED_WINDOWS_KEY,SIGNED_AGENT_KEY,SIGNED_MAC_RESTART_KEY,SIGNED_WIN_SYNC_KEY,SIGNED_WIN_RESTART_KEY)};legacy_current={k:v for k,v in current.items() if not signed_extra_key(k) and k!=SIGNED_MAC_KEY and k!=SIGNED_RESTART_KEY and k not in (SIGNED_WINDOWS_KEY,SIGNED_AGENT_KEY,SIGNED_MAC_RESTART_KEY,SIGNED_WIN_SYNC_KEY,SIGNED_WIN_RESTART_KEY)}
            performed=verify_live(kind,root,m,legacy_should_replay(legacy_old,legacy_current,changed,kind,exact_supp),native,signed)
            for c,(_,_,module) in SIGNED_EXTRA.items():
                runner=module.audit if signed_extra is None else signed_extra[c]
                performed=verify_signed_extra(c,root,old,current,changed,runner,skip_unchanged=next_exact or v3_exact or batch_exact) or performed
            performed=verify_signed_mac(root,old,current,changed,signed_mac_runner) or performed
            wbefore={k:v for k,v in old.items() if k==SIGNED_WINDOWS_KEY};wafter={k:v for k,v in current.items() if k==SIGNED_WINDOWS_KEY}
            relevant={SIGNED_WINDOWS_FILE,'scripts/e2e-signed-windows-index-historical.py','scripts/e2e-signed-windows-index-historical.test.py'}
            if select(wbefore,wafter,changed,'signed') or bool(wafter and relevant&changed):
                req(exact_new_context,'Windows signed index audit requires actual same-repository PR')
                actual=signed_windows.audit(root,root/PRIOR)
                req(actual==signed_windows_proof(root),'independent Windows index proof differs');performed=True
            sbefore={k:v for k,v in old.items() if k==SIGNED_WIN_SYNC_KEY};safter={k:v for k,v in current.items() if k==SIGNED_WIN_SYNC_KEY}
            relevant={SIGNED_WIN_SYNC_FILE,'scripts/e2e-signed-windows-sync-historical.py','scripts/e2e-signed-windows-sync-historical.test.py'}
            if select(sbefore,safter,changed,'signed') or bool(safter and relevant&changed):
                req(exact_new_context,'Windows signed Sync audit requires actual same-repository PR')
                actual=signed_win_sync.audit(root,root/PRIOR);req(actual==signed_win_sync_proof(root),'independent Windows Sync proof differs');performed=True
            rbefore={k:v for k,v in old.items() if k==SIGNED_WIN_RESTART_KEY};rafter={k:v for k,v in current.items() if k==SIGNED_WIN_RESTART_KEY}
            relevant={SIGNED_WIN_RESTART_FILE,'scripts/e2e-signed-windows-restart-historical.py','scripts/e2e-signed-windows-restart-historical.test.py'}
            if select(rbefore,rafter,changed,'signed') or bool(rafter and relevant&changed):
                req(exact_new_context,'Windows signed restart audit requires actual same-repository PR')
                actual=signed_win_restart.audit(root,root/PRIOR);req(actual==signed_win_restart_proof(root),'independent Windows restart proof differs');performed=True
            mbefore={k:v for k,v in old.items() if k==SIGNED_MAC_RESTART_KEY};mafter={k:v for k,v in current.items() if k==SIGNED_MAC_RESTART_KEY}
            relevant={SIGNED_MAC_RESTART_FILE,'scripts/e2e-signed-macos-restart-historical.py','scripts/e2e-signed-macos-restart-historical.test.py'}
            if select(mbefore,mafter,changed,'signed') or bool(mafter and relevant&changed):
                req(exact_new_context,'Mac signed restart audit requires actual same-repository PR');actual=signed_mac_restart.audit(root,root/PRIOR);req(actual==signed_mac_restart_proof(root),'independent Mac restart proof differs');performed=True
            abefore={k:v for k,v in old.items() if k==SIGNED_AGENT_KEY};aafter={k:v for k,v in current.items() if k==SIGNED_AGENT_KEY}
            relevant={signed_agent.FILE,'scripts/e2e-signed-agent-session-historical.py','scripts/e2e-signed-agent-session-historical.test.py'}
            if select(abefore,aafter,changed,'signed') or bool(aafter and relevant&changed):
                req(exact_new_context,'Agent signed audit requires actual same-repository PR')
                actual=signed_agent.audit(root,root/PRIOR)
                req(actual==signed_agent.proof(root),'independent Agent proof differs');performed=True
        if new_cell_need(kind,old,current,changed):
            req(exact_new_context,'new historical Linux cell requires exact same-repository PR source and changed roster')
            prepare_new_sources(root,DIAGNOSTICS_SOURCES if kind=='native' else SIGNED_RESTART_SOURCES)
            performed=verify_new_cell(kind,root,diagnostics_runner if kind=='native' else signed_restart_runner) or performed
        results[kind]={'newOrChangedAuditPerformed':performed,'newRows':len(set(current)-set(old)),'verifiedLedgerRows':len(current)}
    return results
if __name__=='__main__':
    req(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('GITHUB_REPOSITORY')=='flowforever/GitEverything' and os.environ.get('GITHUB_EVENT_NAME')=='pull_request','historical admission must run in canonical read-only PR audit')
    print(json.dumps(audit(ROOT,os.environ['GE_E2E_PR_BASE']),sort_keys=True))
