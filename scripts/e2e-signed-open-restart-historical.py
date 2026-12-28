"""Exact #217 signed Linux core open/restart proof; no canonical admission."""
import argparse,importlib.util,json,re,struct
from pathlib import Path
from urllib.parse import quote
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load('historical',HERE/'e2e-historical-scope-audit.py');s=h.signed
req,sha,parse=h.req,h.sha,h.parse
HEAD='8b16d732dda3f451af3515d6e32c820e8d59bbe7';TREE='3042f31d938a3ebc3e2cd6f439d394413d88dc58'
RUN=52250931343;JOB=161582008374;SCOPE_JOB=161581800432;SKIPPED={161582010430,161582010689}
ARTIFACT=18031767360;SIZE=1105712;DIGEST='150e65bb82c3f52508c0d897acbd4e86e87e898e1df71494183d63e1df7dbcde'
NAME=f'nonadmission-signed-package-ui-{RUN}-attempt-1-linux-core-open-restart'
POLICY='signed-open-restart-linux-historical-v1';CORE='core-open-restart-identity'
FILE='test/e2e/catalog/historical-signed-open-restart-proof.json'
PRIOR=ROOT/'docs/quality/baseline/evidence/historical-signature-proof-015110-015111'
PAYLOAD='cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2'
PRODUCER_NAME=f'nonadmission-signed-package-input-{s.RUN}-attempt-1-linux'
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P['linux'];BRANCH='test/e2e-signed-package-pilot'
ROOT_PATH='/tmp/ge-packaged-ui.zhq93N';REPO=ROOT_PATH+'/FixtureRepo';PROFILE=ROOT_PATH+'/data/io.github.flowforever.gitdesktop'
EXE=ROOT_PATH+'/release/squashfs-root/usr/bin/gitdesktop-flowforever';EXE_SHA='47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9'
WEB_EXE=ROOT_PATH+'/release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess'
PKG={'version':'0.15.111','sha256':PAYLOAD,'signatureVerified':True,'source':h.B,'tree':h.BT}
GIT={'root':REPO,'common':REPO+'/.git','head':'b8156a11026f7bd799b07210a4f559c73cbea97a','tree':'bb8eee3d544ca257401a23e071c021cc0504a90e','branch':'main','status':'','refs':'refs/heads/main b8156a11026f7bd799b07210a4f559c73cbea97a','index':'100644 4b2836929a567a4ca2326ae42f3ed160f47bad6d 0\tREADME.md','remote':'','history':'1','message':'Initial commit','readme':'# FixtureRepo\n'}
PHASES={'first':(47,4194308,'9186',43,'9173',167),'restored':(1587,4194307,'10034',1571,'10014',1642)}
CHECKS=('actual signed package GUI creates and opens exact previously unregistered checkout','actual signed package clean restart reopens exact persisted checkout in new owned process')
BASE_FILES={'container-image.txt','duplicate-app.log','download.json','duplicate.json','executed-package.json','external-ui-report.json','external-checks.jsonl','extract-ui.log','first-checkout.json','first-complete.json','first-exit.json','initial-empty.json','producer-signature-verification.json','producer-artifact-provenance.json','producer-source-identity.json','restored-checkout.json','restored-exit.json','signed-core-open-restart.json','source-identity.json','transfer-manifest.json','updater-signature-verification.json','window-manager.log'}
PHASE_FILES={'actual-app.log','close-request.json','external-checks.jsonl','runtime.json'}
NAMES=BASE_FILES|{p+'/'+n for p in PHASES for n in PHASE_FILES}|{'first/0015-actual-create-form.png','first/0018-actual-created-repo.png','first/0019-before-native-close.png','restored/0015-actual-restored-repo.png','restored/0016-before-native-close.png'}|{f'first/{i:04d}-core-ax-observation.png' for i in (*range(1,15),16,17)}|{f'restored/{i:04d}-core-ax-observation.png' for i in range(1,15)}
CHAIN=('initial-empty.json','first/runtime.json','first/close-request.json','first/external-checks.jsonl','first-checkout.json','duplicate.json','first-exit.json')
def context(run,head):
    return {'attempt':1,'dispatchScope':'dedicated-signed-package-nonadmission','head':head,'profile':'daily','ref':'refs/heads/'+BRANCH,'run':run,'source':head}
def tab_id(path):return 'work-tab-'+quote(json.dumps(['repository',path],separators=(',',':')),safe="~!*'()")
def option_id(path):return 'repo-grid-'+quote(path,safe="~!*'()")
def verify_cryptography(z,prior):
    prev=parse(z.read('producer-signature-verification.json'));cur=parse(z.read('updater-signature-verification.json'));p=parse(z.read('producer-artifact-provenance.json'));t=parse(z.read('transfer-manifest.json'))
    req(p['context']==context(RUN,HEAD) and p['tree']==TREE and p['platform']=='linux' and p['producerContext']==context(s.RUN,s.HEAD) and p['producerTree']==s.TREE,'wrong current/original distinct identity')
    req(p['reusePolicy']=='immutable-published-release-prior-producer-v1' and p['consumerSignatureReverified'] is True and p['caseResultsReused'] is False,'cached case or unsigned payload')
    pp=p['producer'];req((pp['jobId'],pp['artifactId'],pp['metadataSize'],pp['sha256'],pp['conclusion'],pp['name'],pp['artifactName'],pp['jobName'])==(P_JOB,P_ART,P_SIZE,P_DIGEST,'success',PRODUCER_NAME,PRODUCER_NAME,'NON-ADMISSION signed package producer (linux)'),'wrong immutable producer')
    req(sha(z.read('transfer-manifest.json'))==p['manifestSha256']=='3c8d3e97787a33aa7d809311e8c3fff9f618caa8c6f60e7ea996d10cd45e7933' and t['context']==p['producerContext'] and t['tree']==s.TREE and t['producerJobId']==P_JOB and t['platform']=='linux','transfer pin')
    for name,key,expected in (
      ('producer-signature-verification.json','producerSignatureProofSha256','39a0a9f22962a871e9c769dd30d06ce62ca5f054326d17d90c28e1377b7ebf61'),
      ('producer-source-identity.json','producerSourceIdentitySha256','6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e'),
      ('updater-signature-verification.json','consumerSignatureProofSha256','109ab51d2d396e42e9ac10927de3c3602d235b74847d7edce5031da01daa3a4f')):
        req(sha(z.read(name))==p[key]==expected,'exact nested proof digest')
    for proof,run,head,tree in ((prev,s.RUN,s.HEAD,s.TREE),(cur,RUN,HEAD,TREE)):
        req(proof['sourceIdentity']==h.ident(head,tree) and proof['githubRunId']==str(run) and proof['githubRunAttempt']==1 and proof['sourceSha']==head and proof['sourceTree']==tree,'signature proof source')
        req(proof['platformsVerified']==['linux'] and proof['platform']=='linux' and proof['outcome']=='subchecks-passed' and proof['caseAdmitted'] is False and proof['osCodeSigningVerified'] is False and proof['updaterInstallVerified'] is False and proof['physicalVerified'] is False,'signature proof scope')
        for key in ('keyId','keySha256','keyProvenance'):req(proof[key]==prior[key],'key provenance mismatch')
        req(len(proof['releases'])==len(prior['releases'])==2,'signature release count')
        for g,past in zip(proof['releases'],prior['releases']):req(g=={**past,'assets':[x for x in past['assets'] if x['platform']=='linux']},'independent cryptographic prior differs')
    req(parse(z.read('executed-package.json'))=={'version':'0.15.111','asset':{'name':'GitDesktop-Flowforever-linux-x86_64.AppImage','bytes':106289656,'digest':'sha256:'+PAYLOAD},'scope':'actual extracted signed release, no FUSE or install claim'},'exact executed published payload')
def png(z,name,expected=None):
    raw=z.read(name)
    if expected is not None:req(sha(raw)==expected,'exact screenshot hash '+name)
    # Exact startup prepaint AX-only observation, no input/visual credit.
    # The real rendered Repositories screenshot immediately follows it.
    if name=='first/0001-core-ax-observation.png':
        req(len(raw)==639 and sha(raw)=='32be3a73ee7e7f1ad8581f75357c137111e3ef1e9ab872e809de0a2f70491cbb' and raw.startswith(b'\x89PNG\r\n\x1a\n'),'foreign startup prepaint capture')
    else:s.q.png(z,name)
    req(struct.unpack('>II',raw[16:24])==(1280,800),'actual owned screenshot geometry '+name)
def verify_controls(z,phase,obs):
    pid,win,start,dp,ds,web=PHASES[phase];tid=tab_id(REPO);oid=option_id(REPO)
    base=['work-tab-repositories']*3+['Open repository','All worktrees','Local repositories']
    roster=base+(['Create','Create a new repository','Name','Name','Name','Local path','Local path','Local path','Create repository',tid] if phase=='first' else ['Open repository','All worktrees','Local repositories','repo-list-listbox','repo-list-listbox',oid,tid,tid])
    req([a['semanticTarget'] for a in obs]==roster,'missing/duplicate/foreign actual AX observation roster')
    clicks=[2,6,8,11,14] if phase=='first' else [2,11]
    req([i for i,a in enumerate(obs) if 'nativeClick' in a]==clicks,'actual exact native click count/order')
    for a in obs:
        n=a['node'];req(a['ocrFallback'] is False and n['pid']==web and n['executable']==WEB_EXE and n['attrs']['toolkit']=='WebKitGTK' and all(n['states'][k] is True for k in ('VISIBLE','SHOWING')) and n['states']['DEFUNCT'] is False,'foreign/nonvisible/OCR AX observation')
        png(z,phase+'/'+a['screenshot'],a['screenshotSha256'])
        if 'nativeClick' in a:
            x,y=a['nativeClick'];l,t,w,ht=n['rect']
            req(all(type(v) is int for v in (x,y,l,t,w,ht)) and l<=x<l+w and t<=y<t+ht and n['states']['ENABLED'] is True and n['states']['SENSITIVE'] is True,'actual native click outside owned control')
    req(obs[2]['node']['attrs']['id']=='work-tab-repositories' and ['page tab list','Work documents'] in obs[2]['node']['ancestry'],'exact Repositories tab entry')
    if phase=='first':
        req(obs[6]['node']['name']=='Create' and ['panel','Repository actions'] in obs[6]['node']['ancestry'] and obs[7]['node']['name']=='Create a new repository' and obs[7]['node']['role']=='dialog','actual Create route/dialog')
        for i,label,placeholder,value in ((8,'Name','repository name','FixtureRepo'),(11,'Local path','Type, paste, or choose a folder…',ROOT_PATH)):
            nodes=[a['node'] for a in obs[i:i+3]]
            req(all(n['name']==label and n['role']=='entry' and n['attrs']['placeholder-text']==placeholder and ['dialog','Create a new repository'] in n['ancestry'] and n['states']['EDITABLE'] is True for n in nodes) and nodes[1]['states']['FOCUSED'] is True and nodes[2]['states']['FOCUSED'] is True and nodes[2]['text']==value,'exact focused actual Create field readback')
        req(obs[14]['node']['name']=='Create repository' and ['dialog','Create a new repository'] in obs[14]['node']['ancestry'],'explicit actual Create confirmation')
        selected=obs[15:]
    else:
        req(obs[9]['node']['attrs']['id']==obs[10]['node']['attrs']['id']=='repo-list-listbox','exact registered listbox')
        n=obs[11]['node'];req(n['attrs']['id']==oid and n['attrs']['computed-role']=='option' and n['name']=='FixtureRepo main' and ['list box','Repositories'] in n['ancestry'],'exact restored registered checkout option')
        selected=obs[12:]
    req(all(a['node']['attrs']['id']==tid and a['node']['attrs']['computed-role']=='tab' and a['node']['name']=='FixtureRepo' and a['node']['states']['SELECTED'] is True and ['page tab list','Work documents'] in a['node']['ancestry'] for a in selected),'actual exact selected repository destination')
def verify_semantics(z):
    r=parse(z.read('external-ui-report.json'));rows=r['checks']
    req({k:v for k,v in r.items() if k!='checks'}=={'schemaVersion':1,'platform':'linux','version':'0.15.111','caseLane':'core-open-restart','sourceSha':HEAD,'run':str(RUN),'attempt':'1','scope':'actual signed package external UI subchecks; no admission','outcome':'subchecks-passed','baselineAdmission':False},'wrong signed report scope')
    req(len(rows)==2 and tuple(x['check'] for x in rows)==CHECKS and all(x['caseId']=='GE-APP-001' and x['result']=='observed-passed-subcheck' for x in rows),'missing actual phase markers')
    req([parse(x) for x in z.read('external-checks.jsonl').splitlines()]==rows,'aggregate live receipt differs')
    req(parse(z.read('initial-empty.json'))=={'root':ROOT_PATH,'profile':PROFILE,'repo':REPO,'registration':[],'repoAbsent':True},'actual fresh registration/checkout absent')
    chain={n:{'size':len(z.read(n)),'sha256':sha(z.read(n))} for n in CHAIN}
    req(parse(z.read('first-complete.json'))=={'root':ROOT_PATH,'repo':REPO,'profile':PROFILE,'files':chain},'exact cross-interpreter first receipt chain')
    runtimes={};exits=[]
    for i,(phase,(pid,win,start,dp,ds,web)) in enumerate(PHASES.items()):
        runtime={'phase':phase,'pid':pid,'pgid':pid,'window':win,'exe':EXE,'exeSha256':EXE_SHA,'processStart':start,'driverProcessPid':dp,'driverProcessStart':ds,'profile':PROFILE,'package':PKG,'webProcesses':[web]}
        req(parse(z.read(phase+'/runtime.json'))==runtime,'exact app, WebKit and fresh driver process '+phase);runtimes[phase]=runtime
        req(parse(z.read(phase+'-checkout.json'))=={'git':GIT,'registered':REPO,'selectedRepo':True},'actual exact Git/selected registration '+phase)
        row=rows[i];p=parse(z.read(phase+'/external-checks.jsonl'))
        req(row=={**p,'phaseEvidenceDirectory':phase} and row['pid']==pid and row['window']==win and row['binaryPath']==EXE and row['details']['interaction']=='AX-targeted native X11; no OCR' and row['details']['git']==GIT and row['details']['noNativePickerClaim'] is True and row['details']['freshRegistration' if phase=='first' else 'persistedRegistration'] is True,'exact owned live phase '+phase)
        observation=row['observation'];png(z,phase+'/'+observation['screenshot'],observation['sha256'])
        verify_controls(z,phase,row['details']['AXObservations'])
        c=parse(z.read(phase+'/close-request.json'))
        req(all(c[k]==runtime[k] for k in ('pid','window','exe','exeSha256','processStart')) and c['nativeClose']=='Alt+F4' and c['foregroundOwned'] is True and c['forcedTermination'] is False,'actual owned normal close '+phase)
        png(z,phase+'/'+c['screenshot'],c['screenshotSha256'])
        e={'pid':pid,'window':win,'exit':0,'nativeClose':'Alt+F4','pidAbsent':True,'processGroupAbsent':True,'windowAbsent':True,'exactExecutableAbsent':True,'forcedTermination':False}
        req(parse(z.read(phase+'-exit.json'))==e,'actual app and native window retired without force '+phase);exits.append(e)
    dup={'primary':47,'child':1496,'exit':0,'sameProfile':True,'onlyPrimary':True,'onlyPrimaryWindow':True,'duplicateGroupAbsent':True,'primaryIdentityUnchanged':True,'polls':1}
    req(parse(z.read('duplicate.json'))==dup,'actual duplicate attempt no extra instance')
    req(parse(z.read('signed-core-open-restart.json'))=={'scope':'actual published Linux package; non-admission candidate only','version':'0.15.111','first':runtimes['first'],'restored':runtimes['restored'],'duplicate':dup,'exits':exits,'gitBefore':GIT,'gitAfter':GIT,'exactOneRegistration':True,'originalPackageUnchanged':True,'nativePickerClaim':False,'automaticTabRestoreClaim':False,'physicalClaim':False,'caseAdmitted':False},'complete exact signed lifecycle')
    for n in NAMES:
        if n.endswith('.png'):png(z,n)
    return {'coreId':CORE,'platform':'linux','markers':list(CHECKS),'axObservations':30,'renderedAXObservations':29,'startupPrepaintAXOnly':1,'actualNativeQuits':2,'actualRepositorySelections':2,'duplicateRejected':True,'exactGitUnchanged':True,'actualOpenUserEntry':True,'automaticTabRestoreClaim':False}
def verify_raw(raw,prior):
    with h.open_zip(raw,SIZE,DIGEST) as z:
        req(set(z.namelist())==NAMES and len(NAMES)==65,'unexpected raw archive roster')
        req(parse(z.read('source-identity.json'))==h.ident(HEAD,TREE),'wrong reviewed product-equivalent source')
        verify_cryptography(z,prior);checks=verify_semantics(z)
    return {'policy':POLICY,'source':HEAD,'tree':TREE,'run':RUN,'attempt':1,'caseAdmitted':False,'signedCoreDenominator':27,'functionalCoverageSeparate':True,'scope':'exact signed Linux core-open-restart-identity candidate only','eligible':[checks]}
def verify_source(root):
    h.local_source(root,HEAD,TREE,allow_docs=True);h.local_source(root,s.HEAD,s.TREE,allow_docs=True)
    for path,blob in {'scripts/e2e-packaged-linux-open-restart.py':'9752c43996c77cdd9d58251a7d33bbeaa822da11','scripts/e2e-packaged-linux-ui.sh':'74be857a1102b7e0eeb99d396429927893a0237a','scripts/e2e-packaged-linux-open-restart.test.py':'e52d53600bbc262c4ac4ab8dc852a5cc031b560e'}.items():
        req(h.git(root,'rev-parse',HEAD+':'+path).decode().strip()==blob,'exact reviewed signed assertions source')
def audit(repo,prior_dir,get=h.old.github_get):
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(run['status']=='completed' and run['conclusion']=='success','signed run not fully successful')
    verify_source(repo)
    jobs=h.jobs_of(get,RUN)
    h.exact_job(jobs,SCOPE_JOB,'NON-ADMISSION exact signed-package pilot scope',RUN,HEAD,('Refuse any wrong branch event or readiness profile','Local signed Linux lifecycle guard (UT only)','Exact reviewed Linux-only scenario scope'))
    h.exact_job(jobs,JOB,'NON-ADMISSION released package (linux / core-open-restart)',RUN,HEAD,('Authenticate pinned prior producer raw ZIP and independently verify signed payloads again','Prepare only Linux runtime dependencies (not the application)','Actual released Linux GUI with owned external AT-SPI and real pointer','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
    req(len(jobs)==4 and {j['id'] for j in jobs if j['conclusion']=='success'}=={SCOPE_JOB,JOB} and {j['id'] for j in jobs if j['conclusion']=='skipped'}==SKIPPED,'unreviewed run jobs')
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ARTIFACT,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ARTIFACT)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,'NON-ADMISSION signed package producer (linux)',s.RUN,s.HEAD,('Download and independently verify exact immutable signed release pair (Unix)','Bind transfer manifest to actual current producer job'))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,PRODUCER_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,PRODUCER_NAME,P_DIGEST,P_ART)
    return verify_raw(get(f'actions/artifacts/{ARTIFACT}/zip'),s.prior_proof(prior_dir))
SHA='e8eabb8e6d2e5e054e39566961baa382bd369281a4ed63cca0e6eda5ad487f9d'
def proof(root):
    b=(root/FILE).read_bytes();req(sha(b)==SHA,'fixed signed historical proof changed');return parse(b)
def expected(root,case,platform):
    req((case,platform)==(CORE,'linux'),'unreviewed signed cell')
    p=proof(root);req(p['policy']==POLICY and p['caseAdmitted'] is False and len(p['eligible'])==1 and p['eligible'][0]['coreId']==CORE and p['eligible'][0]['platform']=='linux','wrong fixed signed proof scope')
    return {'id':case,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':POLICY,'runId':RUN,'runAttempt':1,'testedSourceSha':HEAD,'testedTree':TREE,'proofFile':FILE,'proofSha256':SHA}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--raw-zip',type=Path);p.add_argument('--verify-manifest',action='store_true');a=p.parse_args()
    if a.raw_zip:
        verify_source(ROOT);result=verify_raw(a.raw_zip.read_bytes(),s.prior_proof(PRIOR))
    else:result=audit(ROOT,PRIOR)
    if a.verify_manifest:req(result==proof(ROOT),'live/offline replay differs from fixed historical proof')
    print(json.dumps(result,sort_keys=True,indent=2))
