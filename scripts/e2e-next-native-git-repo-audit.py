"""Candidate-only fixed historical verification of exactly three uncovered cells.
Does not change canonical admission, any historical manifest or #353 policy.
Reuse the original independently authenticated Desktop producer proof and core
raw policy; add only exact independently successful supplemental artifacts.
"""
import importlib.util, pathlib, re, json, argparse
HERE=pathlib.Path(__file__).resolve().parent
_spec=importlib.util.spec_from_file_location('desktop',HERE/'e2e-historical-desktop-audit.py')
d=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(d)
h=d.h;req=h.req;SCOPE=d.SCOPE
BRANCH='test/e2e-native-functional-frozen'
PINS={
 'windows/desktop-sync-failure': dict(run=52160201907,scope=161291110241,job=161291266912,artifact=17996945422,size=521753,sha256='2cdaa8676a847d10116a85c17ce6f422df3f109ef4d7d78251f1df75817c004b',source='d8811cce06c883039d9088c9267fe8fb8591f90f',tree='2c1410fec1d122735767d1bfd70294db8f0a1d7b',report='native-case-evidence.json',pid=4156),
 'macos/desktop-sync-failure': dict(run=52158014488,scope=161284104940,job=161284295492,artifact=17995068026,size=736396,sha256='5e9f9ada0cdc353bb56e9f2306feac8b294350fe2c7dc493743649bbef9dc1eb',source='afb33733617b4882c2f7e4a56e6ad11776d0f712',tree='0832e014f262a0bb16b4804b9485216242bfce6d',report='native-seeded-case-evidence.json',pid=66772),
 'windows/desktop-repo-ingress': dict(run=52163728175,scope=161302402684,job=161302545311,artifact=17997701193,size=612517,sha256='db965ef331423e21e542d93651c3527572b172f43787adf0238085a73e2d0bc7',source='2022dbc9a5084f837bdda5d200b2f7a8fd61eae4',tree='736b7578e6088d107b0fa15825cf91422aa2a353',report='ingress-fresh.json',pid=8144),
}
CELLS={('GE-GIT-002','windows'):['windows/core','windows/desktop-sync-failure'],('GE-GIT-002','macos'):['macos/core','macos/desktop-sync-failure'],('GE-REP-002','windows'):['windows/desktop-repo-ingress']}
SYNC=[
 ['GE-GIT-002','actual unavailable file-only remote Fetch and Push fail explicitly; reconnect leaves exact local and bare refs and uncommitted bytes unchanged',['fileOnly','explicitBothFailures','noQueuedWriteObservedAfterReconnect','exactLocalRefsIndexBytes','exactBareRefs']],
 ['GE-GIT-002','actual stale-tracking normal Push is rejected by divergent isolated remote without overwriting either branch or uncommitted bytes',['exactRefsAndIndex','uncommittedBytesUnchanged','noForce']],
 ['GE-GIT-002','actual diverged FF Pull held; explicit merge conflict preserves three exact blobs and unrelated uncommitted bytes, Cancel and Abort restore exact pre-merge index and local branch',['ffOnlyHeld','conflictCancelledAbortPreserved','explicitAbortRestored','uncommittedBytesUnchanged','remoteAndOriginalUnchanged']],
]
INGRESS=[
 ['GE-APP-001','fresh actual native picker registers exact checkout; restart not claimed',['gitUnchanged','restartNotClaimed']],
 ['GE-REP-002','actual Windows Auto Scan cancels then selects exact parent and adds only selected nested main',['linkedExcluded','bareExcluded','noNewTabs','gitUnchanged']],
 ['GE-REP-002','actual Windows Auto Scan remaining batch and duplicate rescan preserve linked/bare/nonGit and original tabs',['noDuplicates','noGitWrites','noNewTabs']],
]
POSITIVE=[
 ['GE-GIT-002','actual GUI Fetch changes exact remote-tracking ref only',['indexUnchanged','workingTreeUnchanged']],
 ['GE-GIT-002','actual GUI fast-forward Pull reaches exact remote SHA and preserves unrelated file',['cleanIndex','unrelatedFilePreserved']],
 ['GE-GIT-002','actual GUI Push updates only isolated remote branch to exact local commit',['localHeadUnchanged','remoteContentExact']],
 ['GE-GIT-002','actual dirty Pull cancellation preserves HEAD index uncommitted file and no stash',['headUnchanged','indexUnchanged','dirtyFilePreserved','noStash']],
]
SHA40=re.compile(r'[a-f0-9]{40}\Z')
def marker_details(rows,expected):
    d.markers(rows,expected)
    return [x['details'] for x in rows]
def positive(rows):
    f,p,u,c=marker_details([r for r in rows if r['id']=='GE-GIT-002'],POSITIVE)
    req(all(SHA40.fullmatch(x or '') for x in (f['oldHead'],f['remoteHead'],p['remoteHead'],u['remoteFrom'],u['remoteTo'],c['localHead'],c['remoteHead'])),'invalid positive ref')
    req(f['oldHead']!=f['remoteHead']==p['remoteHead']==u['remoteFrom'] and u['remoteTo']!=u['remoteFrom'] and c['localHead']==u['remoteTo']!=c['remoteHead'],'positive Fetch/Pull/Push/Cancel exact ref relationship')
def failures(rows,z):
    a,b,c=marker_details([x for x in rows if x['id']=='GE-GIT-002'],SYNC)
    req(a['reconnectObservationMs']==1100,'bounded reconnect observation')
    local,remote=b['localHead'],b['remoteHead']
    req(SHA40.fullmatch(local) and SHA40.fullmatch(remote) and local!=remote and c['localHead']==local and c['remoteHead']==remote,'negative exact local/remote ref relationship')
    stages=c['stageBlobs'];req(isinstance(stages,list) and len(stages)==len(set(stages))==3 and all(SHA40.fullmatch(x) for x in stages),'exact conflict index stages')
    raw=lambda n:h.parse(z.read(n));fetch=raw('native-sync-failure-fetch-unavailable.json');push=raw('native-sync-failure-push-unavailable.json');reject=raw('native-sync-failure-push-non-fast-forward.json');conflict=raw('native-sync-real-conflict.json')
    req(fetch==push and fetch['head']==local and fetch['remote']==fetch['tracking'] and SHA40.fullmatch(fetch['remote']) and 'does not appear to be a git repository' in fetch['message'],'exact unavailable local-only remote evidence')
    req(reject['head']==local and reject['remote']==remote and reject['tracking']==fetch['tracking'] and '[rejected]' in reject['message'] and 'fetch first' in reject['message'],'exact non-fast-forward refusal')
    req(conflict['stageBlobs']==stages and conflict['mergeHead']==remote and conflict['localHead']==local and conflict['conflictFile']=='<<<<<<< HEAD\nProtected local committed conflict content\n=======\nProtected incoming committed conflict content\n>>>>>>> '+remote+'\n','exact real conflict file and all index objects')
def ingress(rows,report,z,runtime):
    a,b,c=marker_details(rows,INGRESS);root=runtime['path'].rsplit('\\',1)[0]
    parent=root+'\\home\\FixtureScanParent';alpha=parent+'\\FixtureScanAlpha';nested=alpha+'\\FixtureScanNested'
    req(report['phase']=='fresh' and report['restartNotClaimed'] is True and a['restartNotClaimed'] is True and report['profile']==runtime['profile'] and report['pid']==runtime['pid'] and report['binarySha256']==runtime['sha256'],'fresh exact profile, no restart claim')
    req(a['registrationMode']=='actual-windows-native-picker' and a['seededRegistrationOnly'] is False and a['selectedCheckout']==root+'\\home\\FixtureCheckout' and b['nested']==nested and b['notAdded']==alpha and c['paths']==[alpha,nested],'exact scan parent/nested selection, no other repo')
    g=report['git'];req(g['branch']=='main' and SHA40.fullmatch(g['head']) and g['refs']=='refs/heads/main '+g['head'] and g['stash']=='' and g['status']==' M e2e-file.txt' and g['bytes']=='base\nchanged\n','exact original tracked dirty Git fixture')
    proof=h.parse(z.read('runtime-profile-marker-proof.json'));req(proof['realpathMatched'] is True and proof['canonicalExpected']==proof['canonicalPath']==runtime['profile'].lower() and proof['emitted']=='\\\\?\\'+runtime['profile'],'exact isolated profile marker')
    pid=str(runtime['pid']);pi=lambda n:z.read(n).decode().replace('\r\n','\n')
    req(re.fullmatch(r'Verified native dialog HWND [1-9][0-9]* PID '+pid+r'\nWindows native folder picker cancelled exact fixture dialog\n',pi('ingress-scan-cancel.log')),'actual native cancel owned dialog')
    for n in ('ingress-scan-select.log','ingress-scan-rescan.log','windows-fresh-repository-picker.log'):
        text=pi(n);req(re.match(r'Verified native dialog HWND [1-9][0-9]* PID '+pid+r'\n',text) and 'Windows native folder picker accepted exact fixture path\n' in text and 'Verified native Folder edit ID=1152' in text and 'Verified native Select Folder ID=1' in text,'actual native picker path/owner proof')
        if n.startswith('ingress'):req(text.endswith('Auto Scan exact native dialog title Choose a folder to scan for Git repositories; selected fixture '+parent+'\n'),'actual exact Auto Scan parent')
def runtime_identity(z,platform,scenario,pin,p):
    name='runtime-identity-fresh.json' if scenario=='desktop-repo-ingress' else 'runtime-identity-seeded.json' if platform=='macos' else 'runtime-identity.json'
    req({n for n in z.namelist() if n.startswith('runtime-identity') and n.endswith('.json')}=={name},'exact single consumer runtime')
    r=h.parse(z.read(name));req(r['pid']==pin['pid'] and r['sha256']==p['binarySha256'] and r['listener']=='127.0.0.1:4444','actual pinned runtime identity')
    if platform=='windows':
        root=r['path'].rsplit('\\',1)[0];req(re.fullmatch(r'[A-Za-z]:\\a\\_temp\\ge-native-e2e-[a-f0-9]{32}',root) and r['path']==root+'\\gitdesktop.exe' and r['profile']==root+'\\profile','Windows isolated fixture/runtime')
        if scenario!='desktop-repo-ingress':req(r['webview2']==root+'\\webview2','isolated WebView2')
    return r
def supplemental_raw(name,raw,p,m):
    platform,scenario=name.split('/');pin=PINS[name]
    with h.open_zip(raw,pin['size'],pin['sha256']) as z:
        j=lambda n:h.parse(z.read(n));q=j('frozen-desktop-provenance.json')
        req(q=={'schemaVersion':2,'scope':SCOPE,'platform':platform,'scenario':scenario,'currentTest':{'run':pin['run'],'attempt':1,'source':pin['source'],'tree':pin['tree'],'sourceIdentity':h.ident(pin['source'],pin['tree'])},'historicalBuild':p,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'supplemental consumer provenance')
        req(j('frozen-desktop-manifest.json')==m and h.sha(z.read('frozen-desktop-manifest.json'))==p['manifestSha256'],'exact previous producer manifest')
        for n in ('test-config.json','test-instrumentation.json','test-instrumentation.patch','frontend-dist.json'):
            b=z.read(n);req(m['files'][n]=={'sha256':h.sha(b),'size':len(b)},'consumer embedded producer bytes differ')
        pictures={n for n in z.namelist() if n.endswith('.png')};req(pictures,'missing native screenshots')
        for n in pictures:h.signed.q.png(z,n)
        r=j(pin['report']);req(r['schemaVersion']==1 and r['platform']==platform and r['layer']=='native' and r['sourceSha']==pin['source'] and r['sourceTree']==pin['tree'] and r['githubRunId']==str(pin['run']) and r['historicalBuildSource']==p['sourceIdentity'] and r['outcome']=='subchecks-passed','exact terminal report identity')
        rt=runtime_identity(z,platform,scenario,pin,p)
        rows=r['checks']
        if scenario=='desktop-repo-ingress':
            req(r['attempt']=='1' and {n for n in z.namelist() if n.endswith('case-evidence.json') or n.startswith('ingress-') and n.endswith('.json')}=={'ingress-fresh.json'},'exact ingress report member')
            req({'ingress-scan-preview.png','ingress-scan-selected.png','ingress-scan-no-duplicates.png','native-scan-picker-cancel-open.png','native-scan-picker-select-path.png','native-scan-picker-rescan-path.png'}<=pictures,'exact native scan screenshots')
            ingress(rows,r,z,rt)
        else:
            req(r['scenario']==scenario and r['sourceIdentity']==h.ident(pin['source'],pin['tree']) and {n for n in z.namelist() if n.endswith('case-evidence.json')}=={pin['report']},'exact sync report member')
            if platform=='macos':req(r['phase']=='seeded' and r['nativePicker']=='not-tested' and r['runtimeMacDataStoreIdentityApplied'] is True,'exact Mac runtime phase')
            req(len(rows)==(8 if platform=='windows' else 7) and all(x['result']=='passed' for x in rows) and len({(x['id'],x['name']) for x in rows})==len(rows),'complete successful supplemental row set')
            req({'native-sync-failure-fetch-unavailable.png','native-sync-failure-push-unavailable.png','native-sync-failure-push-non-fast-forward.png','native-sync-real-conflict.png','native-sync-abort-cancel-preserves-conflict.png','native-sync-aborted-exact.png'}<=pictures,'exact failure/abort screenshot members')
            failures(rows,z)
    return {'scenario':name,'rawVerified':True,'artifactId':pin['artifact'],'archiveSha256':pin['sha256']}
def audit(repo,root,get=h.old.github_get):
    old=d.proof(root)
    for run,source,tree in [(h.RUN,h.HEAD,h.TREE),(d.RUN,d.HEAD,d.TREE)]+[(x['run'],x['source'],x['tree']) for x in PINS.values()]:
        h.exact_run(get,run,source,tree,BRANCH);h.local_source(repo,source,tree)
    jobs=h.jobs_of(get,h.RUN);arts=h.arts_of(get,h.RUN)
    producers={platform:d.producer(get,platform,p,jobs,arts) for platform,p in old['rawProducers'].items()}
    jobs=h.jobs_of(get,d.RUN);arts=h.arts_of(get,d.RUN)
    h.exact_job(jobs,161156668082,'NON-ADMISSION frozen functional exact scope',d.RUN,d.HEAD,('Refuse wrong branch, profile, current product source','Exact explicit initial build or immutable previous artifact plan'))
    checked={}
    for platform in ('windows','macos'):
        name=platform+'/core';pin=old['rawScenarios'][name];p=old['rawProducers'][platform]
        artifact=f'nonadmission-frozen-desktop-functional-{platform}-core-{d.RUN}-attempt-1'
        h.exact_job(jobs,pin['job'],f'NON-ADMISSION native WebDriver functional E2E ({platform} / core)',d.RUN,d.HEAD,('Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
        h.exact_artifact(get,arts,d.RUN,d.HEAD,pin['artifact'],artifact,pin['size'],pin['sha256']);h.upload_log(get,pin['job'],artifact,pin['sha256'],pin['artifact'])
        raw=get(f"actions/artifacts/{pin['artifact']}/zip");checked[name]=d.raw(name,pin,raw,p,producers[platform])
        with h.open_zip(raw,pin['size'],pin['sha256']) as z:positive(h.parse(z.read('native-case-evidence.json' if platform=='windows' else 'native-seeded-case-evidence.json'))['checks'])
    for name,pin in PINS.items():
        platform,scenario=name.split('/');jobs=h.jobs_of(get,pin['run']);arts=h.arts_of(get,pin['run']);source=pin['source'];run=pin['run'];aid=pin['artifact'];artifact=f'nonadmission-frozen-desktop-functional-{platform}-{scenario}-{run}-attempt-1'
        h.exact_job(jobs,pin['scope'],'NON-ADMISSION frozen functional exact scope',run,source,('Refuse wrong branch, profile, current product source','Exact explicit initial build or immutable previous artifact plan'))
        for p in ('windows','macos'):
            build=h.api.exact_one(jobs,'NON-ADMISSION frozen desktop producer ('+p+')','disabled producer');req(build['status']=='completed' and build['conclusion']=='skipped' and build['run_id']==run and build['run_attempt']==1 and build['head_sha']==source,'new build unexpectedly ran')
        h.exact_job(jobs,pin['job'],f'NON-ADMISSION native WebDriver functional E2E ({platform} / {scenario})',run,source,('Local desktop fixture guards (UT only, no native admission)','Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
        h.exact_artifact(get,arts,run,source,aid,artifact,pin['size'],pin['sha256']);h.upload_log(get,pin['job'],artifact,pin['sha256'],aid)
        checked[name]=supplemental_raw(name,get(f'actions/artifacts/{aid}/zip'),old['rawProducers'][platform],producers[platform])
    req(set(checked)=={s for ss in CELLS.values() for s in ss},'fixed required whole-cell proof set')
    return {'policy':'next-native-git-repo-historical-v1','caseAdmitted':False,'canonicalNativeDenominator':96,'eligible':[{'caseId':c,'platform':p,'layer':'native','scenarios':s} for (c,p),s in CELLS.items()],'proofs':checked}
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--repo',type=pathlib.Path,default=HERE.parent);args=parser.parse_args();print(json.dumps(audit(args.repo, HERE.parent),indent=2))
