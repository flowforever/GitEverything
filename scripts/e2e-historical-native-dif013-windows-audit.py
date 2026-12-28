"""Exact #186 + #192 Windows native file-edge union. No physical or canonical admission."""
import argparse, hashlib, importlib.util, json, pathlib, struct, re
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('desktop',HERE/'e2e-historical-desktop-audit.py')
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
h=d.h;req=h.req
CASE='GE-DIF-013';PLATFORM='windows';SCENARIO='desktop-repo-edge-native'
POLICY='native-frozen-dif013-windows-v1';FILE='test/e2e/catalog/historical-native-dif013-windows-proof.json'
BRANCH='test/e2e-native-functional-frozen'
BINARY='cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0'
PINS={
 'edge':{'runId':52211253490,'scopeJobId':161455468358,'jobId':161455644131,'artifactId':18016746992,'size':638368,'sha256':'60ecc3dfdae09b31576d35ec31bd61f0ccc13fca00459bea3140e1c1ba1cad50','sourceSha':'c614323d261317e2f4344d258c17932a2a4d0ac1','sourceTree':'3cdbfe95565ee1e01809f513ed273abea93d9009','runAttempt':1,'pid':2548,'windowID':'655798','wholeConclusion':'failure'},
 'coast':{'runId':52215777067,'scopeJobId':161469924418,'jobId':161470097488,'artifactId':18017548190,'size':466928,'sha256':'42b37e8781318219373d403ef0d9d8b708a952f4b72aaee69fb2f26405a289d8','sourceSha':'f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a','sourceTree':'8431d3e801c27ca3b58012f08c8cfb894942245a','runAttempt':1,'pid':9092,'windowID':'131432','wholeConclusion':'success'}}
PHASES={'edge':('calibration','in-file-approach-1','short-release','next','reverse','top-restore','previous'),'coast':('calibration','in-file-approach-1','boundary-coast','next')}
COUNTS={'edge':(1,29,2,6,7,4,6),'coast':(1,29,7,6)}
FILES=('a-edge.txt','b-edge.txt','c-edge.txt')
SHOTS={'edge':('inside-burst-stops','short-release-stops','exact-next','reverse-cancels','exact-previous'),'coast':('coast-before','coast-after','coast-contrast-next')}
COAST=(480,360,240,120,120,120,120)
def exact_flags(label,row):
    wanted={'edge':('actual owned native OS wheel shared Repo Diff edge journey',('fromInsideBurstStops','shortReleaseStops','exactAdjacentNext','reverseCancels','exactAdjacentPrevious','pixelArmedReversal')),'coast':('actual Windows native declining boundary tail and deliberate contrast',('startedAtAlreadyReachedBoundary','decliningNativeTailStayed','actualDeliberateContrastNext'))}[label]
    req(row['id']==CASE and row['name']==wanted[0] and row['result']=='passed','wrong exact native marker')
    flags=row['details'];req(all(flags.get(i) is True for i in wanted[1]) and flags['calibration']=={'mode':0,'step':100} and flags['tracePhases']==list(PHASES[label]) and flags['physicalTrackpadVerified'] is False and flags['fullNativeCaseAdmitted'] is False,'missing actual native acceptance flags; no physical/admission claim')
    if label=='edge':req(flags['discretePendingReversal'] is False,'wrong actual reversal mode')
    return flags
def trace(label,phase,x):
    p=PINS[label];t=x['trace'];e=t['events'];s=t['samples'];plan=x['plan'];native=x['receipt']['receipt'];point=x['point'];v=x['receipt']['viewport'];n=v['nativeWindow']
    count=COUNTS[label][PHASES[label].index(phase)]
    req(x['phase']==phase and x['error'] is None and len(e)==len(plan)==len(native)==count and len(s)>=2,'exact phase count or failed trace')
    req(point=={'x':682,'y':426} and n=={'innerHeight':749,'innerWidth':1028,'innerX':8,'innerY':31,'label':'main','outerHeight':788,'outerWidth':1044,'outerX':0,'outerY':0,'scale':1} and v['devicePixelRatio']==1 and v['innerWidth']==1028 and v['innerHeight']==749,'wrong exact native geometry')
    gaps=[b['time']-a['time'] for a,b in zip(e,e[1:])]
    req(all(0<=g<160 for g in gaps),'actual event cadence stalled')
    for i,(event,step,receipt) in enumerate(zip(e,plan,native)):
        fields={'sign','pause','wheelData'} if phase=='boundary-coast' else {'sign','pause'}
        req(set(step)==fields and step['sign'] in (1,-1) and type(step['sign']) is int and type(step['pause']) is int and 20<=step['pause']<=100,'wrong bounded plan pulse')
        if phase=='boundary-coast':req(step=={'sign':1,'pause':40,'wheelData':COAST[i]},'wrong actual coast plan')
        req(event['trusted'] is True and event['onPane'] is True and event['mode']==0 and event['dx']==0 and event['dy']==100*step['sign']*step.get('wheelData',120)/120 and abs(event['x']-point['x'])<=2 and abs(event['y']-point['y'])<=2 and event['time']>=t['started'],'not actual trusted native pixel packet')
        req(receipt['index']==i and receipt['sign']==step['sign'] and receipt['pause']==step['pause'] and receipt['pid']==p['pid'] and receipt['windowID']==p['windowID'] and receipt['x']==690 and receipt['y']==457 and receipt['existingGrant'] is True and receipt['permissionsChanged'] is False and receipt['globalInputPosted'] is True,'wrong actual native receipt ownership or packet')
        if phase=='boundary-coast':req(receipt['wheelData']==step['wheelData'],'native magnitude receipt differs')
    req(all(q['focused'] is True and q['path'] in FILES for q in s) and s[-1]['cue'] is False,'lost owned pane or quiet release')
    paths=[q['path'] for i,q in enumerate(s) if i==0 or q['path']!=s[i-1]['path']]
    origin='b-edge.txt' if phase in ('reverse','top-restore','previous') else 'a-edge.txt'
    target='b-edge.txt' if phase=='next' else 'a-edge.txt' if phase=='previous' else origin
    req(x['from']==origin and paths==([origin] if origin==target else [origin,target]),'unexpected skip/repeat/transition')
    arm=next((q for q in s if q['armed'] and q['path']==origin),None);flip=next((q['time'] for q in s if q['path']==target and target!=origin),None)
    duration=e[-1]['time']-e[0]['time']
    req(bool(arm)==(phase in ('next','reverse','previous')),'wrong actual arm')
    if flip is not None:req(duration>=180 and flip-e[-1]['time']>=159,'sustained native push then quiet release')
    if phase=='calibration':req(s[0]['top']==0 and s[-1]['top']==100,'actual native interior calibration')
    if phase=='in-file-approach-1':req(s[0]['top']==100 and s[-1]['top']==s[-1]['max']==2518,'inside latch reached exact edge')
    if phase=='short-release':req(duration<180 and s[0]['top']==s[0]['max']==s[-1]['top']==2518,'short release switched')
    if phase=='reverse':
        reverse=next(q for q in e if q['dy']!=e[0]['dy']);req(arm and arm['time']<=reverse['time'] and flip is None,'armed reversal did not cancel')
    if phase=='boundary-coast':
        req([q['dy'] for q in e]==[400,300,200,100,100,100,100] and e[3]['time']-e[0]['time']<180<=duration and sum(q['dy'] for q in e)>=120,'declining native amplitude not sustained')
        req(s[0]['time']<=e[0]['time'] and s[-1]['time']-e[-1]['time']>=160 and all(0<=b['time']-a['time']<160 for a,b in zip(s,s[1:])),'passive trace missing actual quiet release')
        req(all(q['mounted'] and q['path']=='a-edge.txt' and q['top']==q['max']==2518 and not q['armed'] for q in s),'already-reached edge armed or changed')
    if phase=='next':req(s[0]['top']==s[0]['max']==2518 and s[-1]['top']==0,'deliberate contrast wrong boundary')
    if phase=='top-restore':req(s[-1]['top']==0,'top restore failed')
    if phase=='previous':req(s[-1]['top']==s[-1]['max']==2518,'exact previous bottom failed')
    return {'phase':phase,'packets':count,'maxGapMs':round(max(gaps,default=0),3),'durationMs':round(duration,3),'paths':paths,'quietAfterLastMs':round(s[-1]['time']-e[-1]['time'],3),'sampleMaxGapMs':round(max(b['time']-a['time'] for a,b in zip(s,s[1:])),3),'deltas':[q['dy'] for q in e],'armObserved':bool(arm),'transition':flip is not None}
def raw(label,b,producer,manifest=None):
    p=PINS[label]
    with h.open_zip(b,p['size'],p['sha256']) as z:
        j=lambda n:h.parse(z.read(n))
        r=j('owned-edge-native-evidence.json');v=j('owned-edge-coast-raw-receipt.json' if label=='coast' else 'owned-edge-raw-receipt.json')
        q=j('frozen-desktop-provenance.json')
        source=p['sourceSha'];tree=p['sourceTree'];run=p['runId'];identity=h.ident(source,tree)
        req(q=={'schemaVersion':2,'scope':d.SCOPE,'platform':PLATFORM,'scenario':SCENARIO,'currentTest':{'run':run,'attempt':1,'source':source,'tree':tree,'sourceIdentity':identity},'historicalBuild':producer,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'wrong exact source/binary provenance')
        req(producer['binarySha256']==BINARY and h.sha(z.read('frozen-desktop-manifest.json'))==producer['manifestSha256'],'prior manifest/binary pin')
        if manifest is not None:
            req(j('frozen-desktop-manifest.json')==manifest,'consumer and authenticated producer manifest differ')
        req(r['sourceIdentity']==identity and r['sourceSha']==v['sourceSha']==source and r['sourceTree']==v['sourceTree']==tree and r['githubRunId']==v['run']==str(run) and r['attempt']==v['attempt']=='1' and r['platform']==v['platform']==PLATFORM and r['scenario']==v['scenario']==SCENARIO and r['layer']=='native' and r['outcome']=='subchecks-passed','wrong exact raw scenario/source/run')
        req(r['runtime']==j('runtime-identity.json') and r['runtime']['sha256']==BINARY and r['runtime']['pid']==v['pid']==p['pid'] and r['runtime']['listener']=='127.0.0.1:4444' and v['windowID']==p['windowID'] and v['rawActualValidated'] is True and v['caseAdmitted'] is v['physicalTrackpadVerified'] is False,'wrong actual runtime/receipt or admission claim')
        req(len(r['checks'])==1 and v['phases']==list(PHASES[label]) and v['calibrated']=={'mode':0,'step':100},'unexpected checks/phases');exact_flags(label,r['checks'][0])
        if label=='coast':req(v['decliningNativeScriptedOnly'] is v['priorWholeCellUnionRequired'] is True,'coast proof scope')
        req({n for n in z.namelist() if re.fullmatch(r'owned-edge-(calibration|in-file-approach-[123]|short-release|boundary-coast|next|reverse|top-restore|previous)\.json',n)}=={'owned-edge-'+n+'.json' for n in PHASES[label]},'missing/extra phase files')
        metrics=[trace(label,n,j('owned-edge-'+n+'.json')) for n in PHASES[label]]
        g=j('owned-edge-final-git.json');req(g['before']==g['after'] and [x['file'] for x in g['before']]==['e2e-file.txt',*FILES],'Git snapshot changed')
        for row in g['before']:
            f=row['file'];s=row['snapshot'];req(s['branch']=='main' and s['status']==' M a-edge.txt\n M b-edge.txt\n M c-edge.txt' and s['refs']=='refs/heads/main '+s['head'] and re.fullmatch('[a-f0-9]{40}',s['head']) and not s['stash'] and 'remote.' not in s['config'],'Git branch/index/remote changed')
            text='base\n' if f=='e2e-file.txt' else ''.join(f'NEW native edge {f} row {i:03d}\n' for i in range(1,81));old=text.replace('NEW native edge','OLD native edge');blob=hashlib.sha1(f'blob {len(old.encode())}\x00'.encode()+old.encode()).hexdigest()
            req(s['bytes']==text and f'100644 {blob} 0\t{f}' in s['index'].splitlines(),'exact synthetic Git bytes/index differs')
        for name in SHOTS[label]:
            png=z.read('owned-edge-'+name+'.png');req(png[:8]==b'\x89PNG\r\n\x1a\n' and struct.unpack('>II',png[16:24])==(1028,749),'actual screenshot missing/wrong dimensions')
        return {'artifactId':p['artifactId'],'archiveSha256':p['sha256'],'rawVerified':True,'phases':metrics,'packets':sum(COUNTS[label]),'gitUnchanged':True,'physicalTrackpadVerified':False}
def scope(root):
    old=d.proof(root);prod=old['rawProducers']['windows'];req(prod['binarySha256']==BINARY and prod['artifact']['artifactId']==17978790862,'wrong immutable Windows producer')
    cases=json.loads((root/'test/e2e/catalog/cases.json').read_text())['cases'];row=next(x for x in cases if x['id']==CASE);req({'level':'native','platform':PLATFORM} in row['required_matrix'] and {'level':'physical','platform':'macos'} in row['required_matrix'],'catalog requirement changed')
    return {'schemaVersion':1,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'physicalCredit':False,'signedCredit':False,'eligible':[{'caseId':CASE,'layer':'native','platform':PLATFORM,'scenarios':['edge','coast']}],'rawScenarios':PINS,'rawProducer':prod}
EXTRA_TEST_HELPER='scripts/e2e-native-file-manager-macos.swift'
EXTRA_TEST_BLOB='1a0035e3e2b50ebba85d6288ab05272af3add45b'
def exact_source_paths(paths,extra_entry):
    # Already independently reviewed native Finder-only test helper. Both
    # exact source trees include the identical fixed blob; never widen the
    # shared old historical test-only path classifier.
    req(extra_entry==f'100644 blob {EXTRA_TEST_BLOB}\t{EXTRA_TEST_HELPER}' and EXTRA_TEST_HELPER in paths,'exact reviewed test helper missing/changed')
    req(all(not p or p==EXTRA_TEST_HELPER or any(re.fullmatch(x,p) for x in h.SAFE) for p in paths),'outside exact reviewed test-only paths')
def local_source(root,source,tree):
    req(any((source,tree)==(p['sourceSha'],p['sourceTree']) for p in PINS.values()),'unreviewed exact tested source')
    req(h.git(root,'rev-parse',source+'^{tree}').decode().strip()==tree and h.git(root,'rev-parse',h.B+'^{tree}').decode().strip()==h.BT,'wrong local frozen source/tree')
    paths=h.git(root,'diff','--name-only','--no-renames','-z',h.BT,tree).decode().split('\0')
    exact_source_paths(paths,h.git(root,'ls-tree',tree,'--',EXTRA_TEST_HELPER).decode().strip())
JOB_ROSTER={
 'edge':{161455468358:('NON-ADMISSION frozen functional exact scope','success'),161455470355:('NON-ADMISSION Windows actual compiler and child fixture diagnostic only','skipped'),161455643796:('NON-ADMISSION native WebDriver functional E2E (forge-gui-review-default-account)','success'),161455644131:('NON-ADMISSION native WebDriver functional E2E (windows / desktop-repo-edge-native)','success'),161455644325:('NON-ADMISSION native WebDriver functional E2E (macos / desktop-repo-edge-native)','failure'),161455644373:('NON-ADMISSION native WebDriver functional E2E (macos / desktop-app-restart)','failure'),161455645987:('NON-ADMISSION frozen desktop producer (windows)','skipped'),161455646374:('NON-ADMISSION frozen desktop producer (macos)','skipped')},
 'coast':{161469924418:('NON-ADMISSION frozen functional exact scope','success'),161469926655:('NON-ADMISSION Windows actual compiler and child fixture diagnostic only','skipped'),161470097488:('NON-ADMISSION native WebDriver functional E2E (windows / desktop-repo-edge-native)','success'),161470097622:('NON-ADMISSION native WebDriver functional E2E (macos / desktop-app-restart)','success'),161470098974:('NON-ADMISSION frozen desktop producer (windows)','skipped'),161470099083:('NON-ADMISSION native WebDriver functional E2E (${{ matrix.scenario }})','skipped'),161470099780:('NON-ADMISSION frozen desktop producer (macos)','skipped')}}
def validate_roster(label,jobs):
    pin=PINS[label]
    req(len(jobs)==len(JOB_ROSTER[label]) and len({j['id'] for j in jobs})==len(jobs) and {j['id']:(j['name'],j['conclusion']) for j in jobs}==JOB_ROSTER[label],'unexpected consumer/producer roster')
    req(all(j['status']=='completed' and j['run_id']==pin['runId'] and j['run_attempt']==1 and j['head_sha']==pin['sourceSha'] for j in jobs),'job exact source/run/attempt mismatch')
def audit(root,get=h.old.github_get):
    result=scope(root);prod=result['rawProducer'];c=prod['producer'];h.exact_run(get,c['run'],c['source'],c['tree'],BRANCH);h.local_source(root,c['source'],c['tree'])
    manifest=d.producer(get,PLATFORM,prod,h.jobs_of(get,c['run']),h.arts_of(get,c['run']))
    verified={}
    for label,p in PINS.items():
        run=p['runId'];source=p['sourceSha'];tree=p['sourceTree'];r=h.exact_run(get,run,source,tree,BRANCH);local_source(root,source,tree);req(r['status']=='completed' and r['conclusion']==p['wholeConclusion'],'wrong actual workflow conclusion')
        jobs=h.jobs_of(get,run);arts=h.arts_of(get,run);validate_roster(label,jobs)
        h.exact_job(jobs,p['scopeJobId'],'NON-ADMISSION frozen functional exact scope',run,source)
        for platform in ('windows','macos'):
            job=h.api.exact_one(jobs,'NON-ADMISSION frozen desktop producer ('+platform+')','disabled producer');req(job['status']=='completed' and job['conclusion']=='skipped' and job['head_sha']==source,'unexpected new producer')
        jobname='NON-ADMISSION native WebDriver functional E2E (windows / desktop-repo-edge-native)'
        h.exact_job(jobs,p['jobId'],jobname,run,source,('Local desktop fixture guards (UT only, no native admission)','Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
        artifact=f'nonadmission-frozen-desktop-functional-windows-desktop-repo-edge-native-{run}-attempt-1'
        h.exact_artifact(get,arts,run,source,p['artifactId'],artifact,p['size'],p['sha256']);h.upload_log(get,p['jobId'],artifact,p['sha256'],p['artifactId'])
        verified[label]=raw(label,get(f'actions/artifacts/{p["artifactId"]}/zip'),prod,manifest)
    return {**result,'verifiedRaw':verified}
def proof(root):
    b=(root/FILE).read_bytes();req(h.sha(b)==SHA,'fixed DIF013 evidence manifest changed');m=h.parse(b);base=scope(root);req({k:v for k,v in m.items() if k!='verifiedRaw'}==base and set(m['verifiedRaw'])==set(PINS),'wrong evidence scope');return m
def expected(root,case,platform):
    req((case,platform)==(CASE,PLATFORM),'unreviewed case/platform');m=proof(root);p=PINS['coast'];sources=[{k:x[k] for k in ('runId','runAttempt','jobId','artifactId','size','sha256','sourceSha','sourceTree')} for x in m['rawScenarios'].values()]
    return {'id':CASE,'platform':PLATFORM,'conclusion':'passed','scope':'historical-native-instrumented-functional','baselineSha':h.B,'baselineTree':h.BT,'policy':POLICY,'runId':p['runId'],'runAttempt':1,'testedSourceSha':p['sourceSha'],'testedTree':p['sourceTree'],'proofFile':FILE,'proofSha256':SHA,'sourceRuns':sources}
SHA='58c31aab86228cd2fbe1009a42aeb6dfc768e88acd7eb855d30fc64c9aab8eed'
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--verify-manifest',action='store_true');args=p.parse_args();r=audit(HERE.parent)
    if args.verify_manifest:req(r==proof(HERE.parent),'live replay differs from fixed manifest')
    print(json.dumps(r,indent=2))
