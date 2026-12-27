"""Historical #70 desktop evidence: fixed whole-cell policy, not generic admission.
Only original successful job/producer/raw artifact exact authenticated evidence.
"""
import importlib.util, pathlib, re
HERE=pathlib.Path(__file__).resolve().parent
_spec=importlib.util.spec_from_file_location('scope',HERE/'e2e-historical-scope-audit.py')
h=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(h)
HEAD='8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8'
TREE='227020fdbfca6435cb91516d941225949c0f8713'
RUN=52118199801
FILE='test/e2e/catalog/historical-desktop-proof.json'
SHA='aba2f53825492da29f6f00d258c7c17f14245b15489524580c3accf6828e0313'
POLICY='native-frozen-desktop-historical-v1'
SCOPE='immutable-frozen-desktop-webdriver-functional-only'
CELLS={('GE-REP-001','windows'):['desktop-picker-clone'],('GE-GIT-003','windows'):['core','desktop-branch-history'],('GE-GIT-003','macos'):['core','desktop-branch-history'],('GE-GIT-004','windows'):['desktop-stash-complete'],('GE-WT-001','windows'):['core','desktop-worktree-cross-repo']}
req=h.req
def proof(root):
    b=(root/FILE).read_bytes();req(h.sha(b)==SHA,'desktop evidence manifest changed')
    m=h.parse(b);a=m['audit']
    req(m['schemaVersion']==1 and m['repository']==h.REPO and m['repositoryId']==h.REPO_ID and m['baseline']=={'sha':h.B,'tree':h.BT} and m['canonicalNativeDenominator']==96 and m['canonicalAdmissionChanged'] is False,'desktop manifest identity')
    req((a['policy'],a['run'],a['attempt'],a['source'],a['tree'],a['caseAdmitted'])==(POLICY,RUN,1,HEAD,TREE,False),'desktop audit identity')
    req(a['eligible']==[{'caseId':c,'layer':'native','platform':p,'scenarios':s} for (c,p),s in CELLS.items()],'desktop fixed whole scope')
    req(set(m['rawScenarios'])=={p+'/'+s for (_,p),ss in CELLS.items() for s in ss} and set(m['rawProducers'])=={'windows','macos'},'desktop fixed scenarios')
    return m
def producer(get,platform,p,jobs,arts):
    c=p['producer'];j=p['job'];a=p['artifact'];bid=j['jobId']
    actual=h.exact_job(jobs,bid,'NON-ADMISSION frozen desktop producer ('+platform+')',c['run'],c['source'])
    ctx={**c,'head':c['source']}
    req(h.api.validate_job(actual,j['name'],ctx)==j,'desktop producer job details')
    req(h.exact_artifact(get,arts,c['run'],c['source'],a['artifactId'],a['name'],a['metadataSize'],a['sha256'])==a,'desktop producer artifact')
    h.upload_log(get,bid,a['name'],a['sha256'],a['artifactId'])
    with h.open_zip(get(f"actions/artifacts/{a['artifactId']}/zip"),a['metadataSize'],a['sha256'],256*1024*1024) as z:
        m=h.parse(z.read('manifest.json'));binary='gitdesktop.exe' if platform=='windows' else 'gitdesktop'
        expected={'test-config.json','test-instrumentation.json','test-instrumentation.patch','overlay-Cargo.lock','frontend-dist.json','build.log',binary}
        req(set(z.namelist())==expected|{'manifest.json'} and set(m['files'])==expected,'desktop producer members')
        req(h.sha(z.read('manifest.json'))==p['manifestSha256'] and m['schemaVersion']==2 and m['scope']==SCOPE and m['platform']==platform and m['builderJobId']==bid and m['producer']=={**c,'sourceIdentity':h.ident(c['source'],c['tree'])} and p['sourceIdentity']==m['producer']['sourceIdentity'],'desktop producer identity')
        for n in expected:
            v=z.read(n);req(m['files'][n]=={'size':len(v),'sha256':h.sha(v)} and len(v)>0,'desktop producer member differs: '+n)
        req(m['files'][binary]['sha256']==p['binarySha256'],'desktop actual binary digest')
        t=m['toolchain'];target='x86_64-pc-windows-msvc' if platform=='windows' else 'x86_64-apple-darwin'
        req('host: '+target in t['rustc'] and t['analyticsDisabled'] is True and t['forkStable']=='1' and m['runtime']['platform']==platform,'desktop runtime/toolchain')
        i=h.parse(z.read('test-instrumentation.json'));req(i['sourceSha']==c['source'] and i['sourceTree']==c['tree'] and i['instrumented'] is True and i['existingPackageIdentitiesUnchanged'] is True and i['patchSha256']==m['files']['test-instrumentation.patch']['sha256'] and i['runtimeWindowsProfileIdentity']==(platform=='windows') and i['runtimeMacDataStoreIdentity']==(platform=='macos') and i['runtimeMacProfileIdentity']==(platform=='macos'),'desktop historical instrumentation')
    return m
def markers(rows,expected):
    req(isinstance(rows,list) and len(rows)==len(expected) and len({(r['id'],r['name']) for r in rows})==len(rows),'missing/duplicate desktop marker')
    for row,want in zip(rows,expected):
        req([row['id'],row['name']]==want[:2] and row['result']=='passed' and isinstance(row['details'],dict) and all(row['details'].get(k) is True for k in want[2]),'wrong marker or missing exact safety flag')
def raw(s,pin,raw,p,m):
    platform,scenario=s.split('/')
    with h.open_zip(raw,pin['size'],pin['sha256']) as z:
        j=lambda n:h.parse(z.read(n));q=j('frozen-desktop-provenance.json')
        req(q=={'schemaVersion':2,'scope':SCOPE,'platform':platform,'scenario':scenario,'currentTest':{'run':RUN,'attempt':1,'source':HEAD,'tree':TREE,'sourceIdentity':h.ident(HEAD,TREE)},'historicalBuild':p,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'desktop consumer provenance')
        req(j('frozen-desktop-manifest.json')==m and h.sha(z.read('frozen-desktop-manifest.json'))==p['manifestSha256'],'desktop manifest exact producer')
        for n in ('test-config.json','test-instrumentation.json','test-instrumentation.patch','frontend-dist.json'):
            v=z.read(n);req(m['files'][n]=={'sha256':h.sha(v),'size':len(v)},'desktop consumer embedded bytes changed')
        reports={n for n in z.namelist() if n.endswith('case-evidence.json')}
        req(reports==set(pin['markers']),'desktop report names')
        pics={n for n in z.namelist() if n.endswith('.png')};req(pics,'desktop screenshot missing')
        for n in pics:h.signed.q.png(z,n)
        count=0
        for n in sorted(reports):
            r=j(n);req(r['schemaVersion']==1 and r['platform']==platform and r['layer']=='native' and r['sourceSha']==HEAD and r['sourceTree']==TREE and r['sourceIdentity']==h.ident(HEAD,TREE) and r['historicalBuildSource']==p['sourceIdentity'] and r['githubRunId']==str(RUN) and r['outcome']=='subchecks-passed','desktop report identity')
            req(r.get('scenario')==(None if scenario=='core' or n=='native-fresh-case-evidence.json' else scenario),'desktop scenario identity')
            if platform=='macos':req(r['runtimeMacDataStoreIdentityApplied'] is True and r['nativePicker']=='not-tested' and r['phase']==('fresh' if 'fresh' in n else 'seeded'),'Mac exact runtime phase')
            markers(r['checks'],pin['markers'][n]);count+=len(r['checks'])
        runtime={n:j(n) for n in z.namelist() if n.startswith('runtime-identity') and n.endswith('.json')}
        req(runtime==pin['runtime'] and all(x['pid']>0 and x['sha256']==p['binarySha256'] and x['listener']=='127.0.0.1:4444' for x in runtime.values()),'actual runtime identity')
        if platform=='windows':
            req(set(runtime)=={'runtime-identity.json'},'Windows runtime report')
            r=runtime['runtime-identity.json'];root=r['path'].rsplit('\\',1)[0]
            req(re.fullmatch(r'[A-Za-z]:\\a\\_temp\\ge-native-e2e-[a-f0-9]{32}',root) and r['path']==root+'\\gitdesktop.exe' and r['profile']==root+'\\profile' and r['webview2']==root+'\\webview2','Windows exact profile')
        else:req(set(runtime)=={'runtime-identity-fresh.json','runtime-identity-seeded.json'} and len({x['pid'] for x in runtime.values()})==2,'Mac distinct native launches')
    return {'scenario':s,'checkCount':count,'archiveSha256':pin['sha256'],'rawVerified':True}
def audit(repo,root,get=h.old.github_get):
    m=proof(root)
    h.exact_run(get,RUN,HEAD,TREE,'test/e2e-native-functional-frozen');h.local_source(repo,HEAD,TREE)
    h.exact_run(get,h.RUN,h.HEAD,h.TREE,'test/e2e-native-functional-frozen');h.local_source(repo,h.HEAD,h.TREE)
    jobs=h.jobs_of(get,RUN);arts=h.arts_of(get,RUN);oldjobs=h.jobs_of(get,h.RUN);oldarts=h.arts_of(get,h.RUN)
    h.exact_job(jobs,161156668082,'NON-ADMISSION frozen functional exact scope',RUN,HEAD,('Refuse wrong branch, profile, current product source','Exact explicit initial build or immutable previous artifact plan'))
    builds={p:producer(get,p,v,oldjobs,oldarts) for p,v in m['rawProducers'].items()}
    checked={}
    for s,pin in m['rawScenarios'].items():
        p,scenario=s.split('/');jid=pin['job'];aid=pin['artifact']
        h.exact_job(jobs,jid,f'NON-ADMISSION native WebDriver functional E2E ({p} / {scenario})',RUN,HEAD,('Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
        name=f'nonadmission-frozen-desktop-functional-{p}-{scenario}-{RUN}-attempt-1'
        h.exact_artifact(get,arts,RUN,HEAD,aid,name,pin['size'],pin['sha256']);h.upload_log(get,jid,name,pin['sha256'],aid)
        checked[s]=raw(s,pin,get(f'actions/artifacts/{aid}/zip'),m['rawProducers'][p],builds[p])
    result={'policy':POLICY,'run':RUN,'attempt':1,'source':HEAD,'tree':TREE,'caseAdmitted':False,'scope':'actual frozen desktop WebDriver candidates; no claim of successful overall workflow, physical, signed package or performance','checks':checked,'eligible':[{'caseId':c,'layer':'native','platform':p,'scenarios':ss} for (c,p),ss in CELLS.items()]}
    req(result==m['audit'],'actual desktop evidence differs from immutable manifest')
    return result
