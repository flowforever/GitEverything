"""Independent fixed historical APP001 macOS native proof; never canonical or signed."""
import argparse, importlib.util, json, pathlib, re, struct
HERE=pathlib.Path(__file__).resolve().parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py')); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
d=module('e2e-historical-desktop-audit'); h=d.h; req=h.req
POLICY='native-frozen-macos-app001-historical-v1'
FILE='test/e2e/catalog/historical-native-app-macos-proof.json'
BRANCH='test/e2e-native-functional-frozen'
RUN=52215777067; JOB=161470097622; SCOPE_JOB=161469924418
HEAD='f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a'; TREE='8431d3e801c27ca3b58012f08c8cfb894942245a'
ART=18018761588; SIZE=756389; DIGEST='1610622401f6a1fe8afc900709278bd508e78a6cbc5af23de4cc3872a2aa3a1b'
NAME=f'nonadmission-frozen-desktop-functional-macos-desktop-app-restart-{RUN}-attempt-1'
SCENARIO='macos/desktop-app-restart'
ROOT='/Users/runner/work/_temp/ge-native-mac.tDHQDu'; REPO=ROOT+'/home/FreshLifecycleRepo'; BINARY=ROOT+'/gitdesktop'; PROFILE=ROOT+'/profile'
GIT={'head':'472f584a34c9c0b925aa4db4bf154e926794b6e9','tree':'d05e96733248b3cfef55472d2eb74c980a6bd893','branch':'main','status':'','readme':'# FreshLifecycleRepo\n'}
RELATION='whole-native-window-capture-css-size-contained-no-pointer-origin'
WINDOW=[320,71,1280,800]
PHASES={'first':(68375,69,'e8db2bfa8a645d26fc7c41df47acaac7'),'restored':(69161,79,'75ad2aa2579bd7a68e862706cf8334f1')}
PICS={'fresh-welcome','fresh-create-form','fresh-repo-open','fresh-close-pref-saved','close-first-before','restored-registration','restored-repo-open','close-restored-before'}
EMBED={'test-config.json','test-instrumentation.json','test-instrumentation.patch','frontend-dist.json'}
NAMES={n+'.png' for n in PICS}|EMBED|{'app-duplicate.log','app-first.log','app-restored.log','native-quit-helper-build.log','duplicate.json','restart-cleanup.json','frozen-desktop-manifest.json','frozen-desktop-provenance.json','frozen-desktop-reuse-pin.json'}
for phase in PHASES:
    NAMES.update({n+'.json' for n in (phase,'close-'+phase,'close-'+phase+'-viewport','exit-'+phase,'runtime-'+phase,*('native-'+k+'-'+phase for k in ('quit','ready','retired','window')))})
def producer_raw(raw,p):
    a=p['artifact'];c=p['producer']
    with h.open_zip(raw,a['metadataSize'],a['sha256'],256*1024*1024) as z:
        m=h.parse(z.read('manifest.json')); expected=EMBED|{'gitdesktop','build.log','overlay-Cargo.lock'}
        req(set(z.namelist())==expected|{'manifest.json'} and set(m['files'])==expected,'producer roster')
        req(h.sha(z.read('manifest.json'))==p['manifestSha256'] and m['schemaVersion']==2 and m['scope']==d.SCOPE and m['platform']=='macos' and m['producer']=={**c,'sourceIdentity':h.ident(c['source'],c['tree'])} and m['builderJobId']==p['job']['jobId'],'producer source/manifest')
        for n in expected:
            b=z.read(n);req(b and m['files'][n]=={'size':len(b),'sha256':h.sha(b)},'producer member '+n)
        b=z.read('gitdesktop');req(h.sha(b)==p['binarySha256'] and b[:4]==bytes.fromhex('cffaedfe') and struct.unpack('<I',b[4:8])[0]==0x1000007,'original actual Intel Mach-O')
        i=h.parse(z.read('test-instrumentation.json'));req(i['sourceSha']==c['source'] and i['sourceTree']==c['tree'] and i['instrumented'] is True and i['existingPackageIdentitiesUnchanged'] is True and i['runtimeMacDataStoreIdentity'] is True and i['runtimeMacProfileIdentity'] is True and i['runtimeWindowsProfileIdentity'] is False and i['patchSha256']==m['files']['test-instrumentation.patch']['sha256'],'original test instrumentation')
        req('host: x86_64-apple-darwin' in m['toolchain']['rustc'] and m['toolchain']['analyticsDisabled'] is True and m['toolchain']['forkStable']=='1' and m['runtime']['platform']=='macos','producer actual native ABI')
    return m
def semantics(j,p):
    req(j('frozen-desktop-provenance.json')=={'schemaVersion':2,'scope':d.SCOPE,'platform':'macos','scenario':'desktop-app-restart','currentTest':{'run':RUN,'attempt':1,'source':HEAD,'tree':TREE,'sourceIdentity':h.ident(HEAD,TREE)},'historicalBuild':p,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'exact no-build current/original provenance')
    c=p['producer'];a=p['artifact']
    req(j('frozen-desktop-reuse-pin.json')=={**c,'artifactId':a['artifactId'],'jobId':p['job']['jobId'],'binarySha256':p['binarySha256'],'manifestSha256':p['manifestSha256'],'size':a['metadataSize'],'sha256':a['sha256'],'mode':'reuse'},'exact immutable producer pin')
    req(j('duplicate.json')=={'primary':68375,'child':68842,'exit':0,'onlyPrimary':True,'listener':'127.0.0.1:4444'},'actual singleton/no duplicate instance')
    req(j('restart-cleanup.json')=={'root':ROOT,'removed':True,'cleanExits':2,'scenarioStatus':0},'actual isolated cleanup')
    for phase,(pid,win,wk) in PHASES.items():
        req(j(phase+'.json')=={'phase':phase,'source':h.ident(HEAD,TREE),'root':ROOT,'profile':PROFILE,'repo':REPO,'pid':pid,'handle':'main','webview':wk,'git':GIT,'registration':True,'closeToTray':False},'exact durable registration and Git state '+phase)
        req(j('runtime-'+phase+'.json')=={'pid':pid,'sha256':p['binarySha256'],'webview':wk},'exact real runtime '+phase)
        ready={'layout':'horizontal','active':['repositories'],'rows':[REPO],'repoTabs':1,'documentFocused':True}
        native={'label':'main','scale':1,'innerX':320,'innerY':71,'innerWidth':1280,'innerHeight':800,'outerX':320,'outerY':71,'outerWidth':1280,'outerHeight':800}
        v={'cssHeight':768,'cssWidth':1280,'devicePixelRatio':1,'geometryRelation':RELATION,'nativeWindow':native}
        req(j('close-'+phase+'.json')=={'phase':'close-'+phase,'pid':pid,'handle':'main','nativePreQuitReady':True,'ready':ready,'viewport':{**v,'pid':pid},'screenshot':{'width':1280,'height':800}},'actual same native window and DOM readiness '+phase)
        req(j('close-'+phase+'-viewport.json')=={'rawViewport':v,'pid':pid,'ready':ready},'actual same viewport diagnostic '+phase)
        base={'binary':BINARY,'pid':pid,'window':win}
        ax={'axBounds':WINDOW,'cssHeight':768,'cssWidth':1280,'existingGrant':True,'focusedAttributeObserved':True,'geometryRelation':RELATION,'nativeLabel':'main','nativeOuterBounds':WINDOW,'pid':pid,'quartzBounds':WINDOW,'role':'AXWindow'}
        req(j('native-window-'+phase+'.json')=={**base,'bounds':WINDOW,'height':800,'width':1280,'observedBundleId':''},'owned native CG window '+phase)
        req(j('native-ready-'+phase+'.json')=={**base,'foregroundVerified':True,'height':800,'width':1280,'observedBundleId':'','ready':ax},'owned foreground actual AXWindow '+phase)
        req(j('native-quit-'+phase+'.json')=={**base,'accessibilityExistingGrant':True,'eventExistingGrant':True,'foregroundVerified':True,'globalInputPosted':False,'nativeWindowProof':ax,'operation':'targeted native Cmd+Q','permissionsChanged':False,'signalSent':False},'actual targeted native Cmd+Q '+phase)
        req(j('exit-'+phase+'.json')=={'pid':pid,'exit':0,'noListener':True,'forced':False},'actual clean exit '+phase)
        req(j('native-retired-'+phase+'.json')=={**base,'exactExecutableNotRunning':True,'pidAbsent':True,'runningApplicationAbsent':True,'windowAbsent':True,'windowServerAvailable':True},'native process and window retired '+phase)
def consumer_raw(raw,p,m):
    with h.open_zip(raw,SIZE,DIGEST) as z:
        req(set(z.namelist())==NAMES,'exact historical raw roster')
        j=lambda n:h.parse(z.read(n))
        semantics(j,p)
        req(j('frozen-desktop-manifest.json')==m and h.sha(z.read('frozen-desktop-manifest.json'))==p['manifestSha256'],'same original manifest')
        for n in EMBED:
            b=z.read(n);req(m['files'][n]=={'size':len(b),'sha256':h.sha(b)},'exact embedded producer member '+n)
        for n in PICS:
            name=n+'.png'; h.signed.q.png(z,name)
            req(struct.unpack('>II',z.read(name)[16:24])==(1280,800),'exact actual full-window screenshot '+name)
        for phase,wk in [('first',PHASES['first'][2]),('restored',PHASES['restored'][2]),('duplicate','161e953cad8c1c75fe5f15b9ba414d63')]:
            lines=z.read('app-'+phase+'.log').decode().splitlines()
            req(lines.count('GE_NATIVE_RUNTIME_PROFILE_APPLIED='+PROFILE)==1 and lines.count('GE_NATIVE_WEBVIEW_ID_APPLIED='+wk)==1,'exact private profile and separate WK identity '+phase)
    return {'artifactId':ART,'archiveSha256':DIGEST,'rawVerified':True}
def scope(root):
    p=d.proof(root)['rawProducers']['macos']
    return {'schemaVersion':1,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'eligible':[{'caseId':'GE-APP-001','layer':'native','platform':'macos','scenarios':[SCENARIO]}],'rawScenarios':{SCENARIO:{'runId':RUN,'runAttempt':1,'jobId':JOB,'artifactId':ART,'size':SIZE,'sha256':DIGEST,'sourceSha':HEAD,'sourceTree':TREE}},'rawProducers':{'macos':p}}
def verify_source(root,head,tree):
    if head!=HEAD:
        h.local_source(root,head,tree); return
    req(tree==TREE and h.git(root,'rev-parse',head+'^{tree}').decode().strip()==TREE and h.git(root,'rev-parse',h.B+'^{tree}').decode().strip()==h.BT,'exact historical tree')
    extra='scripts/e2e-native-file-manager-macos.swift'
    paths=h.git(root,'diff','--name-only','--no-renames','-z',h.BT,tree).decode().split('\0')
    req(all(not path or any(re.fullmatch(x,path) for x in h.SAFE) or path==extra for path in paths),'outside exact reviewed test-only paths')
    req(h.git(root,'rev-parse',head+':'+extra).decode().strip()=='1a0035e3e2b50ebba85d6288ab05272af3add45b','exact unrelated read-only Finder test helper')
def audit(root,get=h.old.github_get):
    report=scope(root);p=report['rawProducers']['macos'];c=p['producer']
    for run,source,tree in ((RUN,HEAD,TREE),(c['run'],c['source'],c['tree'])):
        h.exact_run(get,run,source,tree,BRANCH);verify_source(root,source,tree)
    # This consumer's run also includes a separate Windows Diff lane; no credit here.
    jobs=h.jobs_of(get,RUN);arts=h.arts_of(get,RUN)
    h.exact_job(jobs,SCOPE_JOB,'NON-ADMISSION frozen functional exact scope',RUN,HEAD)
    h.exact_job(jobs,JOB,'NON-ADMISSION native WebDriver functional E2E (macos / desktop-app-restart)',RUN,HEAD,('Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
    req({j['id']:j['conclusion'] for j in jobs}=={SCOPE_JOB:'success',JOB:'success',161470097488:'success',161470098974:'skipped',161470099780:'skipped',161470099083:'skipped',161469926655:'skipped'},'exact observed no-build topology')
    req(all(j['status']=='completed' and j['run_id']==RUN and j['run_attempt']==1 and j['head_sha']==HEAD for j in jobs),'foreign job')
    m=d.producer(get,'macos',p,h.jobs_of(get,c['run']),h.arts_of(get,c['run']))
    req(producer_raw(get(f"actions/artifacts/{p['artifact']['artifactId']}/zip"),p)==m,'independent original archive byte proof')
    h.exact_artifact(get,arts,RUN,HEAD,ART,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ART)
    checked=consumer_raw(get(f'actions/artifacts/{ART}/zip'),p,m)
    return {**report,'verifiedRaw':{SCENARIO:checked}}
def proof(root):
    data=(root/FILE).read_bytes();req(h.sha(data)==SHA,'fixed APP001 historical manifest digest')
    report=scope(root);want={**report,'verifiedRaw':{SCENARIO:{'artifactId':ART,'archiveSha256':DIGEST,'rawVerified':True}}}
    req(h.parse(data)==want,'exact historical native macOS APP001 scope')
    return want
def expected(root,case,platform):
    req((case,platform)==('GE-APP-001','macos'),'unreviewed historical native cell')
    p=proof(root)
    return {'id':case,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional','baselineSha':h.B,'baselineTree':h.BT,'policy':POLICY,'runId':RUN,'runAttempt':1,'testedSourceSha':HEAD,'testedTree':TREE,'proofFile':FILE,'proofSha256':SHA,'sourceRuns':[p['rawScenarios'][SCENARIO]]}
SHA='80a871188dfba6f4780fe967cbf4fd7ef08946a77630fb29f7f49b7145a048a3'
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--verify-manifest',action='store_true');p.add_argument('--consumer-zip',type=pathlib.Path);p.add_argument('--producer-zip',type=pathlib.Path);a=p.parse_args()
    if a.consumer_zip or a.producer_zip:
        req(a.consumer_zip and a.producer_zip,'both exact raw archives required')
        s=scope(HERE.parent);p=s['rawProducers']['macos'];verify_source(HERE.parent,HEAD,TREE);c=p['producer'];h.local_source(HERE.parent,c['source'],c['tree'])
        result={**s,'verifiedRaw':{SCENARIO:consumer_raw(a.consumer_zip.read_bytes(),p,producer_raw(a.producer_zip.read_bytes(),p))}}
    else:result=audit(HERE.parent)
    if a.verify_manifest:req(result==proof(HERE.parent),'replay differs from fixed historical manifest')
    print(json.dumps(result,indent=2))
