"""Exact historical native Linux SEC001 cohort; no signed/package/current admission."""
import argparse, hashlib, importlib.util, json, pathlib, re
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('sec001_scope',HERE/'e2e-historical-scope-audit.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
req=h.req
FILE='test/e2e/catalog/historical-native-sec001-linux-proof.json'
SHA='f327f79c37f19a2a5e87d0f562740f34874509c698b333a2801b1ec135f01db4'
POLICY='native-frozen-sec001-linux-v1'
KEYS={('GE-SEC-001','linux')}
BRANCH='test/e2e-native-functional-frozen'
MODES=('snapshot','symlink','clipboard','account','metadata')
SCENARIOS={'snapshot':'forge-gui-security-clipboard','symlink':'security-preview','clipboard':'forge-gui-security-clipboard','account':'forge-gui-security-clipboard','metadata':'forge-gui-security-clipboard'}
JOB_LABELS={**SCENARIOS,'account':'security-account','metadata':'security-metadata'}
SCOPE_JOBS={52445287496:162237986589,52461213137:162290313967,52467247877:162310138966}
USER='/api/v4/user'
CHANGES='/api/v4/projects/team%2Fproject/merge_requests/4/changes'
GIT_FIELDS=['head','index','branch','status','selected-working-file','origin','refs','worktrees','git-admin-dirs','FETCH_HEAD']
CATEGORIES=['path-traversal','symlink-refusal','cross-account','cross-repository','cross-host','stale-revision','hostile-mr-repo-text','no-unauthorized-write']

def proof(root):
    raw=(root/FILE).read_bytes();req(h.sha(raw)==SHA,'exact SEC001 cohort digest')
    p=h.parse(raw);keys=['linux/'+s for s in MODES]
    req(p['schemaVersion']==1 and p['repository']==h.REPO and p['repositoryId']==h.REPO_ID and p['baseline']=={'sha':h.B,'tree':h.BT} and p['policy']==POLICY and p['canonicalNativeDenominator']==96 and p['canonicalAdmissionChanged'] is False and p['caseAdmitted'] is False,'exact historical SEC001 identity')
    req(p['eligible']==[{'caseId':'GE-SEC-001','layer':'native','platform':'linux','scenarios':keys}] and list(p['rawScenarios'])==keys and list(p['verifiedRaw'])==keys and p['requiredCategories']==CATEGORIES and p['encodedMetadataAuthorityObservedOnly'] is True,'exact required SEC001 scope')
    return p

def expected(root,case,platform):
    req((case,platform) in KEYS,'unknown SEC001 cell');p=proof(root)
    runs=list(p['rawScenarios'].values());latest=max(runs,key=lambda r:r['runId'])
    return dict(id=case,platform=platform,conclusion='passed',scope='historical-native-instrumented-functional',baselineSha=h.B,baselineTree=h.BT,policy=POLICY,runId=latest['runId'],runAttempt=1,testedSourceSha=latest['sourceSha'],testedTree=latest['sourceTree'],proofFile=FILE,proofSha256=SHA,sourceRuns=runs)

MAC_TEST_HELPER='scripts/e2e-native-file-manager-macos.swift'
MAC_TEST_HELPER_BLOB='1a0035e3e2b50ebba85d6288ab05272af3add45b'

def source_paths(root,head,tree):
    req(h.git(root,'rev-parse',head+'^{tree}').decode().strip()==tree and h.git(root,'rev-parse',h.B+'^{tree}').decode().strip()==h.BT,'local exact SEC001 tree unavailable')
    paths=h.git(root,'diff','--name-only','--no-renames','-z',h.BT,tree).decode().split('\0')
    # The historical Linux consumer branch also carries one independent,
    # inert read-only macOS Finder AX test. Preserve the full generic SAFE
    # policy and allow only this exact immutable Swift test blob here.
    extra=[x for x in paths if x and not any(re.fullmatch(rule,x) for rule in h.SAFE)]
    req(extra==[MAC_TEST_HELPER] and h.git(root,'rev-parse',head+':'+MAC_TEST_HELPER).decode().strip()==MAC_TEST_HELPER_BLOB,'foreign SEC001 source delta outside exact reviewed test paths')

def verify_sources(root,p):
    for row in p['rawScenarios'].values():
        source_paths(root,row['sourceSha'],row['sourceTree'])
    for head,paths in p['assertionSourceBlobs'].items():
        for path,blob in paths.items():
            req(h.git(root,'rev-parse',head+':'+path).decode().strip()==blob,'exact SEC001 assertion source')

def producer_raw(raw,p):
    pin=p['rawProducer'];a=pin['artifact']
    with h.open_zip(raw,a['metadataSize'],a['sha256'],256*1024*1024) as z:
        m=h.parse(z.read('manifest.json'))
        req(h.sha(z.read('manifest.json'))==pin['manifestSha256'] and set(z.namelist())==h.old.BUILD_FILES and m['context']==pin['context'] and m['tree']==pin['tree'] and m['builderJobId']==pin['job']['jobId'],'exact original SEC producer')
        for name in h.old.BUILD_FILES-{'manifest.json'}:
            data=z.read(name);req(m['files'][name]=={'sha256':h.sha(data),'size':len(data)},'original producer member integrity')
        req(m['files']['gitdesktop']['sha256']==pin['binarySha256']==h.frozen.BINARY and m['files']['tauri-driver']['sha256']==pin['driverSha256']==h.frozen.DRIVER,'exact immutable app/driver')
    return m

def truth(d,*keys):
    req(all(d.get(k) is True for k in keys),'required SEC001 observation missing')

def report_mode(mode,r):
    if mode=='symlink':
        checks=[x for x in r['checks'] if x['id']=='GE-SEC-001']
        req(len(checks)==1 and checks[0]['name']=='actual native worktree symlink preview refusal and safe recovery preserve exact Git/outside fixture' and checks[0]['result']=='passed','missing symlink refusal')
        req(checks[0]['details']==dict(realNativeBackend=True,symlinkTargetNotChanged=True,exactGitUnchanged=True,stalePreviewCleared=True,linuxKernelNoAccessObserved=True,partialCase=True),'wrong kernel/symlink proof')
        return
    req(r['caseAdmitted'] is False and r['realAccountUsed'] is False and r['diagnosticOnly'] is False and r['remoteWrites'] is False and r['applicationSha256']==h.frozen.BINARY and r['comparisonBefore']==r['comparisonAfter'] and r['beforeGit']==r['afterGit'],'wrong actual synthetic/Git/remote state')
    req(all(x['method']=='GET' or x['method']=='POST' and x['path']=='/api/graphql' for x in r['appRequests']),'remote writes were not refused')
    checks=[x for x in r['checks'] if x['caseId']=='GE-SEC-001']
    req(len(checks)==1 and checks[0]['result']=='passed','missing exact SEC001 assertion')
    row=checks[0];d=row['details'];truth(d,'partialCase')
    if mode=='snapshot':
        req(row['name']=='actual isolated native MR snapshot traversal, absolute, invalid path, stale revision, wrong repository and lens refusals with exact positive before and after' and len(r['checks'])==1 and d['observedGitFields']==GIT_FIELDS,'wrong snapshot path safety scope')
        truth(d,'actualNativeBackend','directNativeIpc','noUiClaim','syntheticOnly','gitObservedStateUnchanged','outsideUnchanged','noOutsideBytesReturned','noKernelAccessClaim')
        receipts=d['receipts'];labels=['before','traversal','absolute','dot-segment','empty-segment','nul-path','stale-head','wrong-repository','wrong-lens','after']
        req([x['label'] for x in receipts]==labels,'missing exact refusal/positive roster')
        for x in receipts[1:-1]:req(x=={'label':x['label'],'denied':True,'kind':'invalidArgument','metadataReads':int(x['label']=='stale-head')},'wrong exact native refusal/metadata count')
        first,last=receipts[0],receipts[-1]
        req(first['positive'] is True and last=={**first,'label':'after'} and first['metadataReads']==1 and first['base']!=first['head'] and first['beforeSha256']!=first['afterSha256'],'immutable allowed controls differ')
        req(len(d['gitBoundaryDigests'])==3 and r['localGitObservedStateUnchanged'] is True,'missing three exact observed Git boundaries')
    elif mode=='clipboard':
        req(row['name']=='actual clipboard hostile origins and encoded MR path refuse navigation and Watch with approved before/after' and d==dict(actualX11Clipboard=True,approvedBeforeAfter=[5,6],hostileInputs=3,watchUnchanged=True,gitUnchanged=True,partialCase=True),'wrong hostile X11 clipboard refusal')
        req(r['localGitUnchanged'] is True,'clipboard Git state changed')
        unapproved=[x for x in r['checks'] if x['caseId']=='GE-SEC-002']
        req(len(unapproved)==1 and unapproved[0]['result']=='passed' and unapproved[0]['details']==dict(privateLoopbackListener=True,independentReachabilityBeforeAfter=True,deniedTcpConnections=0,partialCase=True),'missing independent unapproved host observation')
        # This corroborates the cross-host category only; no SEC002 admission.
    elif mode=='account':
        req(r['securityPhase']=='account' and len(r['checks'])==1 and row['name']=='actual isolated native second-account protected snapshot refused' and d['observedGitFields']==GIT_FIELDS,'wrong separate native account scope')
        truth(d,'syntheticOnly','actualNativeAccountDenial','positiveAuthorizedBeforeAfter','provider403','noUnauthorizedContent','noRemoteWrite','gitObservedStateUnchanged','watchUnchanged')
        req(r['securityObservations']==[dict(stage='cross-account-denial',originalAccountVerified=True,secondAccountVerified=True,provider403=True,noContentReturned=True)],'wrong exact account observation')
        pairs=[(x['account'],x['path'],x['status']) for x in r['appRequests'] if x['host']=='gitlab.e2e.test' and x['method']=='GET' and x['path'] in (USER,CHANGES) and x['stage']=='released']
        tail=[('fixture-user',USER,200)]*2+[('fixture-user',CHANGES,200)]+[('fixture-next',USER,200)]*2+[('fixture-next',CHANGES,403)]+[('fixture-user',USER,200)]*2+[('fixture-user',CHANGES,200)]
        req(pairs[-9:]==tail and [x for x in pairs if x[0]=='fixture-next']==tail[3:6],'exact A/B/A native provider refusal chronology')
        for account in ('fixture-user','fixture-next'):
            for route in (USER,CHANGES):req(any(x['host']=='gitlab.e2e.test' and x['method']=='GET' and x['account']==account and x['path']==route and x['processes'] for x in r['cliProcessTraces']),'missing actual app-owned CLI account route')
    elif mode=='metadata':
        req(r['securityPhase']=='metadata' and len(r['checks'])==1 and row['name']=='actual isolated native hostile MR and Repo text safe; four exact inert activations; encoded authority observed only','wrong distinct native metadata scope')
        truth(d,'syntheticOnly','actualNativeUi','metadataInertFourActions','encodedAuthorityObservedOnly','noRemoteWrite','gitObservedStateUnchanged','watchUnchanged','locationUnchanged','tabRosterUnchanged')
        shape=dict(linkShapes=True,descriptionVisible=True,titleExact=True,executed=False,dangerous=False,dangerousTitle=False,labelsExact=True)
        req(r['securityObservations']==[dict(stage='metadata-readiness',loaded=True,shape=shape),dict(stage='hostile-mr-text',safe=shape,sourceProvenInertClicks=4,encodedAuthorityObservedOnly=True,locationUnchanged=True,tabRosterUnchanged=True),dict(stage='hostile-repo-text',literalAlias=True,noExecutableMarker=True)],'wrong actual hostile metadata observation')
    else:raise ValueError('unknown exact SEC001 mode')

def raw_consumer(z,mode,pin,producer):
    j=lambda name:h.parse(z.read(name))
    q=j('frozen-build-frozen-provenance.json');ctx=q['currentTest'];head,tree=pin['sourceSha'],pin['sourceTree']
    req(ctx==dict(run=pin['runId'],attempt=1,source=head,tree=tree,sourceIdentity=h.ident(head,tree),scenario=SCENARIOS[mode]),'wrong exact consumer context')
    req(q['historicalBuild']==producer and q['caseResultsReused'] is False and q['signedReleaseClaim'] is False and q['currentBuildByteEquivalenceClaim'] is False and h.sha(z.read('frozen-build-manifest.json'))==producer['manifestSha256'],'wrong exact frozen producer')
    r=j('native-case-evidence.json' if mode=='symlink' else 'forge-gui-evidence.json')
    req(r['sourceSha']==head and r['sourceTree']==tree and r['sourceIdentity']==ctx['sourceIdentity'] and str(r['githubRunId'])==str(pin['runId']) and r['scenario']==SCENARIOS[mode] and r['platform']=='linux' and r['outcome']=='subchecks-passed','wrong successful exact native report')
    proc=j('shadow-process-summary.json');n=j('network-isolation.json')
    truth(proc,'allExited','binaryUnchanged')
    req(proc['sha256']==producer['binarySha256'] and j('shadow-driver-summary.json')=={'driverSha256':producer['driverSha256']} and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0},'wrong exact process/fixture cleanup')
    truth(n,'capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','loopbackOnly','noNonLoopbackRoutes')
    req(n['sourceSha']==head and n['scenario']==SCENARIOS[mode] and str(n['githubRunId'])==str(pin['runId']) and n['result']=='passed' and n['childExitCode']==0 and n['fixtureRoot']==proc['fixtureRoot'] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'] and n['defaultRoute'] is False and all(n[k]['interfaces']==['lo'] and n[k]['nonLoopbackRoutes']==0 and n[k]['defaultRoute'] is False for k in ('networkBefore','networkAfter')),'wrong private Linux namespaces/route')
    if mode!='symlink':
        host=j('forge-host-isolation-summary.json')
        req(host['sourceSha']==head and str(host['githubRunId'])==str(pin['runId']) and host['hostStateBefore']==host['hostStateAfter'] and host['hostStateUnchanged'] is True and host['childExitCode']==0,'wrong restored host fixture state')
    report_mode(mode,r)
    images={'symlink':['native-symlink-refusal.png'],'clipboard':['forge-security-clipboard-'+str(i)+'.png' for i in (1,2,3)],'snapshot':['native-snapshot-security-restored.png'],'account':['native-security-account-restored.png'],'metadata':['native-security-hostile-mr-metadata.png','native-security-hostile-repo-metadata.png']}
    for image in images[mode]:h.signed.q.png(z,image)
    return proc['fixtureRoot']

def replay_raw(p,read):
    producer_raw(read(p['rawProducer']['artifact']['artifactId']),p)
    checked={};roots=set()
    for mode in MODES:
        key='linux/'+mode;row=p['rawScenarios'][key]
        with h.open_zip(read(row['artifactId']),row['size'],row['sha256']) as z:
            root=raw_consumer(z,mode,row,p['rawProducer']);req(root not in roots,'reused private fixture root');roots.add(root)
        checked[key]={'artifactId':row['artifactId'],'archiveSha256':row['sha256'],'rawVerified':True}
    req(checked==p['verifiedRaw'],'exact checked SEC001 cohort')
    return p

def audit(root,get=h.old.github_get):
    p=proof(root);verify_sources(root,p)
    cache={}
    producer_zip=f"actions/artifacts/{p['rawProducer']['artifact']['artifactId']}/zip"
    def get_cached(path):
        if path != producer_zip:return get(path)
        if path not in cache:
            raw=get(path);req(len(raw)==p['rawProducer']['artifact']['metadataSize'] and h.sha(raw)==p['rawProducer']['artifact']['sha256'],'wrong exact producer bytes')
            cache[path]=raw
        return cache[path]
    prior=h.verify_producer(get_cached,root)
    req(prior['job']==p['rawProducer']['job'] and prior['artifact']==p['rawProducer']['artifact'],'wrong original live producer')
    def read(a):
        return get_cached(f'actions/artifacts/{a}/zip')
    for run,sid in SCOPE_JOBS.items():
        entries=[(k,r) for k,r in p['rawScenarios'].items() if r['runId']==run];req(entries,'missing pinned run')
        head,tree=entries[0][1]['sourceSha'],entries[0][1]['sourceTree']
        h.exact_run(get,run,head,tree,BRANCH);jobs=h.jobs_of(get,run);arts=h.arts_of(get,run)
        scope=[x for x in jobs if x['id']==sid];req(len(scope)==1 and scope[0]['head_sha']==head and scope[0]['status']=='completed' and scope[0]['conclusion']=='success','exact scope gate not successful')
        for key,row in entries:
            mode=key.split('/')[1];label=JOB_LABELS[mode];name=f'NON-ADMISSION native WebDriver functional E2E ({label})';artifact=f'nonadmission-frozen-native-functional-{label}-{run}-attempt-1'
            h.exact_job(jobs,row['jobId'],name,run,head,('Authenticate immutable prior raw binary and current frozen test source, no build','Verify exact coordinated Linux row and actual isolated native journey','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
            h.exact_artifact(get,arts,run,head,row['artifactId'],artifact,row['size'],row['sha256'])
            h.upload_log(get,row['jobId'],artifact,row['sha256'],row['artifactId'])
    return replay_raw(p,read)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--verify-manifest',action='store_true');parser.add_argument('--raw-directory',type=pathlib.Path);a=parser.parse_args();root=HERE.parent
    if a.raw_directory:
        p=proof(root);verify_sources(root,p);actual=replay_raw(p,lambda i:(a.raw_directory/f'{i}.zip').read_bytes())
    else:actual=audit(root)
    req(actual==proof(root),'independent raw SEC001 replay differs');print(json.dumps(actual,indent=2))
