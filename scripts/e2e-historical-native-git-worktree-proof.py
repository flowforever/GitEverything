"""Fixed whole historical Native cells, independently replayed; no canonical/signed credit."""
import argparse, importlib.util, json, pathlib, re
HERE=pathlib.Path(__file__).resolve().parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py')); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
d=module('e2e-historical-desktop-audit'); h=d.h; f=h.frozen; req=h.req
POLICY='native-frozen-git-worktree-v3'
FILE='test/e2e/catalog/historical-native-git-worktree-v3-proof.json'
BRANCH='test/e2e-native-functional-frozen'
# Run, scope job, consumer job, artifact, size, sha, source, tree, selected report / PID.
PINS={
'linux/repo-auto-scan':(52118199801,161156668082,161156815307,17980255261,413311,'78b1b32d5d17e0add479ef4f16357f67bf98dc7a8fc3f3893e196778a4717777','8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8','227020fdbfca6435cb91516d941225949c0f8713','native-case-evidence.json',None),
'windows/desktop-global-worktrees':(52122602546,161170721586,161170892954,17981557727,844046,'8ae59e645fca83feaabbbaacae77b8f0cfa172aa3a54b31233d55e304ef741bc','de53714946111ceece23a90a1f57717b8056c591','752d5b051db01ec236a969cfaa879649d6ce3c41','native-case-evidence.json',6628),
'macos/desktop-worktree-cross-repo':(52122602546,161170721586,161170892831,17981662120,959114,'938eec7e75a9998c4e3772c3d50ffc7031050caed61e240641600d35ff389db4','de53714946111ceece23a90a1f57717b8056c591','752d5b051db01ec236a969cfaa879649d6ce3c41','native-seeded-case-evidence.json',24037),
'windows/desktop-worktree-follow':(52171803419,161328415374,161328558467,18000838064,477198,'d7bbde228e774b350051014b45572e2037bdd3afe52e57e2ea47a4781ef8e4cb','1897c418e46d8590e41d777689b236af75410c27','79bea8aad772a281e0b901c6fb94909b539ef815','native-case-evidence.json',9560),
'macos/desktop-worktree-follow':(52171803419,161328415374,161328558375,18000931093,682145,'ec35bb4d5743efc65c1b123d969f493a7df05afbeab9e8b476f72dc2ad1f8b45','1897c418e46d8590e41d777689b236af75410c27','79bea8aad772a281e0b901c6fb94909b539ef815','native-seeded-case-evidence.json',66461),
}
CELLS={
('GE-REP-002','linux'):('linux/repo-auto-scan',),
('GE-WT-002','windows'):('windows/core','windows/desktop-global-worktrees'),
('GE-WT-001','macos'):('macos/core','macos/desktop-worktree-cross-repo'),
('GE-WT-003','windows'):('windows/desktop-worktree-follow',),
('GE-WT-003','macos'):('macos/desktop-worktree-follow',)}
def row_details(rows,case,names,flags):
    req(len({(r['id'],r['name']) for r in rows})==len(rows) and all(r['result']=='passed' for r in rows),'failed or duplicate report')
    got=[r for r in rows if r['id']==case]
    d.markers(got,[[case,n,fs] for n,fs in zip(names,flags)])
    return [r['details'] for r in got]
def digest40(x):return isinstance(x,str) and re.fullmatch('[a-f0-9]{40}',x) is not None
def pics(z,required=()):
    names={n for n in z.namelist() if n.endswith('.png')};req(names and set(required)<=names,'missing exact native screenshot')
    for n in names:h.signed.q.png(z,n)
def core(platform,z):
    rows=h.parse(z.read('native-case-evidence.json' if platform=='windows' else 'native-seeded-case-evidence.json'))['checks']
    if platform=='windows':
        a,b=row_details(rows,'GE-WT-002',['real dirty linked-worktree preview cancel preserves data; explicit force remove keeps main checkout and branch','real clean linked-worktree removal preserves primary checkout and branch; primary removal disabled'],[['cancelPreservedDirtyFile','mainHeadUnchanged','mainIndexUnchanged','branchRetained','linkedRemoved'],['primaryRemovalDisabled','cleanPreviewVerified','repoSearchExact','noPhantomSearchMatch','searchClearRestored','mainHeadUnchanged','mainIndexUnchanged','branchRetained','linkedRemoved']])
        req(b['branchBeforeRemoval']=='e2e-native-linked-clean','exact clean branch')
    else:
        a,=row_details(rows,'GE-WT-001',['real GUI creates worktree on exact branch, opens exact checkout tab'],[['mainIndexUnchanged','linkedHeadVerified']])
        req(a['branch']=='e2e-native-linked' and digest40(a['head']),'exact initial linked checkout')
def scan(z,rows,root):
    a,b=row_details(rows,'GE-REP-002',['actual native Auto Scan GTK cancel then selects exact parent; nested main only added by explicit selected batch','actual native Auto Scan explicit remaining batch, duplicate rescan, linked/bare/nonGit excluded without clone or checkout/tab mutation'],[['linkedExcluded','bareExcluded','noNewTabs'],['noDuplicates','noGitWrites']])
    alpha=root+'/home/FixtureScanParent/FixtureScanAlpha'; nested=alpha+'/FixtureScanNested'
    req(a['selected']==nested and a['notAdded']==alpha and b['paths']==[alpha,nested],'exact selected/remaining nested main only')
    for mode in ('cancel','select','rescan'):
        t=z.read('native-auto-scan-chooser-'+mode+'.log').decode()
        req(t.endswith('Exact isolated native visible scan chooser '+mode+'\n'),'native picker observed action')
        req(('Stable exact scan chooser target Cancel ' in t) if mode=='cancel' else ('Stable exact scan chooser target Home ' in t and 'Stable exact scan chooser target FixtureScanParent ' in t),'native exact visible picker target')
def global_worktrees(z,rows,pid):
    x,y,zr=row_details(rows,'GE-WT-002',['actual desktop global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open','actual desktop global manager dirty force Remove confirms exact linked path after Cancel; both primary states and branch refs preserved','actual desktop global manager clean Remove confirms exact linked path after Cancel; both primary states and branch refs preserved'],[['linkedOnly','exactTwoRows','sameBranchAcrossBoth','exactSearchAndClear','noPhantomSearchMatch','exactBothOpen','mainStatesUnchanged'],['dirty','cancelPreserved','exactPreview','linkedPathRemoved','exactGitDirRemoved','bothMainStatesUnchanged','bothBranchRefsPreserved'],['cancelPreserved','exactPreview','linkedPathRemoved','exactGitDirRemoved','bothMainStatesUnchanged','bothBranchRefsPreserved']])
    j=lambda n:h.parse(z.read(n)); q=j('native-desktop-global-worktrees-orders.json'); fixtures=q['fixture']
    norm=lambda p:p.replace('\\','/').lower()
    req(len(fixtures)==2 and fixtures[0]['time']<fixtures[1]['time'] and len({r['repo'] for r in fixtures})==2 and len({r['head'] for r in fixtures})==2 and all(digest40(r['head']) for r in fixtures),'two exact cross-repo HEAD times')
    paths=[norm(r['linked']) for r in fixtures]; heads=[['e2e-global-same-branch',r['head']] for r in fixtures]
    req(x['newestFirst']==paths[::-1] and x['oldestFirst']==paths and [norm(p) for p in q['initial']['paths']]==paths[::-1] and [norm(p) for p in q['sorted']['paths']]==paths and q['initial']['heads']==heads[::-1] and q['sorted']['heads']==heads and q['initial']['sort']=='newest' and q['sorted']['sort']=='oldest','exact HEAD ordering, distinct from activity time')
    proof=j('native-desktop-global-sort-input.json'); req(proof['inputProof']['pid']==pid and proof['inputProof']['focusForced'] is False and proof['inputProof']['keys']==['Down','Enter'] and proof['sortTarget']=={'enabled':True,'focused':True,'options':[['newest','Newest HEAD first'],['oldest','Oldest HEAD first']],'value':'newest','visibleCount':1},'actual owned native sort')
    for row,i,mode,files in ((y,1,'dirty',['global-fixture-dirty.txt\nUntracked']),(zr,0,'clean',[])):
        p=j('native-desktop-global-remove-'+mode+'-preview.json'); fixture=fixtures[i]
        req(p['first']==p['second'] and p['head']==fixture['head'] and p['path']==fixture['linked'] and p['gitDir']==fixture['repo']+'\\.git\\worktrees\\'+fixture['linked'].rsplit('\\',1)[1] and p['first']['title']=='Delete this worktree?' and p['first']['confirmEnabled'] is True and norm(p['first']['target'])==paths[i] and p['first']['files']==files and row['dirty']==(mode=='dirty'),'exact cancel and reconfirm preview')
    req(y['remainingPaths']==[fixtures[0]['linked']] and zr['remainingPaths']==[],'exact linked removal sequence')
def cross(z,rows):
    a,=row_details(rows,'GE-WT-001',['actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities'],[['separateGitDirs','distinctRepoHeads','exactBothCreated','exactBothTabs','globalLinkedOnly','mainStatesUnchanged']])
    req(a['secondRepoNativePicker'] is False and a['sameBranch']=='e2e-desktop-cross-same-branch','no second picker claim')
    j=lambda n:h.parse(z.read(n)); q=j('native-desktop-cross-global.json'); ps=q['proofs']; req(len(ps)==len(q['global'])==2 and len({x['head'] for x in ps})==len({x['gitDir'] for x in ps})==len({x['repo'] for x in ps})==2,'distinct cross-repo Git objects')
    for i,owner in enumerate(('original','secondary')):
        r=ps[i];c=j('native-desktop-cross-'+owner+'-created.json')
        req(r['owner']==owner and r['branch']==a['sameBranch'] and digest40(r['head']) and digest40(r['tree']) and r['status']=='' and r['refs']==['refs/heads/'+a['sameBranch']+' '+r['head'],'refs/heads/main '+r['head']] and r['paths']==sorted([r['repo'],r['linked']]) and r['gitDir']==r['repo']+'/.git/worktrees/'+r['linked'].rsplit('/',1)[1] and c['proof']=={k:v for k,v in r.items() if k not in ('owner','repo','linked')},'exact created Worktree HEAD/index/refs')
        req(c['form']=={'base':'main','branch':a['sameBranch'],'button':True,'folder':r['linked'],'full':r['linked'],'title':'New worktree'} and q['global'][i]['path']==r['linked'] and q['global'][i]['titles']==['FixtureCheckout',a['sameBranch'],r['head']],'actual exact form and global linked identity')
def follow(z,rows):
    a,b=row_details(rows,'GE-WT-003',['actual desktop shipped shell hook and external fixture process yield ordered real Git-confirmed Follow latest without stealing filter focus','actual desktop Follow latest disabled retains manual selection and re-enable follows only new external Git-observed file'],[['actualExternalWriter','syntheticHookPayload','noProviderClaim'],['noOldReplay','actualExternalWriter','noProviderClaim']])
    req(a['files']==['e2e-follow-b.txt','e2e-follow-c.txt'] and b['paused']=='e2e-follow-d.txt' and b['followed']=='e2e-follow-e.txt','exact ordered Follow/paused/new file')
    pictures=['desktop-follow-'+x+'.png' for x in ('first','second','paused','resumed')]; pics(z,pictures)
    prior=0; checkout=None; previous={}; fresh=None
    for label,letter in zip(('probe','first','second','paused','new'),'abcde'):
        name='desktop-follow-shell-fixture-follow-'+label; p=h.parse(z.read(name+'-before.json')); q=h.parse(z.read(name+'-after.json')); r=p['actual']; s=q['actual']; file='e2e-follow-'+letter+'.txt'
        req(len(r)==len(s)==1 and p['expected']['before']==r[0]['before'] and set(p['expected']['before'])==set(previous)|({fresh} if fresh else set()),'exact prewrite snapshot')
        for key in previous:req(p['expected']['before'][key]==previous[key],'exact earlier file snapshot retained')
        if fresh:
            v=p['expected']['before'][fresh];req(v['status']=='??' and v['size']==36 and re.fullmatch(r'[0-9]+',v['modified_ns']),'exact new file snapshot')
        e=r[0]['event']; o=s[0]['event']
        if checkout is None:checkout=e['worktreePath']
        req(e['provider']==o['provider']=='codex' and e['sessionId']==o['sessionId']=='00000000-0000-4000-8000-000000000093' and e['toolUseId']==o['toolUseId']=='fixture-follow-'+label and e['worktreePath']==o['worktreePath']==checkout and r[0]['common']==s[0]['common'] and e['status']=='uncertain' and e['paths']==[] and o['status']=='observed' and o['paths']==[file] and q['expected']['file']==file and prior<=p['expected']['since']<=e['timestamp']<=q['expected']['since']<=o['timestamp'],'actual shell receipt exact ordered Git observation')
        prior=o['timestamp']; previous=r[0]['before']; fresh=file
def supplemental_raw(name,raw,producer,manifest):
    platform,scenario=name.split('/');run,_,_,aid,size,sha,source,tree,report,pid=PINS[name]
    with h.open_zip(raw,size,sha) as z:
        j=lambda n:h.parse(z.read(n));r=j(report);rows=r['checks']
        req(r['schemaVersion']==1 and r['platform']==platform and r['layer']=='native' and r['sourceSha']==source and r['sourceTree']==tree and r['sourceIdentity']==h.ident(source,tree) and r['githubRunId']==str(run) and r['outcome']=='subchecks-passed' and r['scenario']==scenario,'exact successful report')
        pics(z)
        if platform=='linux':
            v=j('frozen-build-frozen-provenance.json'); m=j('frozen-build-manifest.json'); n=j('network-isolation.json'); pr=j('shadow-process-summary.json')
            req(v['currentTest']=={'run':run,'attempt':1,'source':source,'tree':tree,'sourceIdentity':h.ident(source,tree),'scenario':scenario} and v['historicalBuild']=={'context':f.PRIOR,'tree':f.TREE,'job':producer['job'],'artifact':producer['artifact'],'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER} and m==producer['manifest'] and v['consumerAbi']==m['abi'] and h.sha(z.read('frozen-build-manifest.json'))==f.MANIFEST and h.sha(z.read('frozen-build-test-config.json'))==h.CONFIG,'Linux exact historical producer')
            req(v['caseResultsReused'] is False and v['signedReleaseClaim'] is False and v['currentBuildByteEquivalenceClaim'] is False,'no reuse of case results or package claim')
            req(n['result']=='passed' and n['childExitCode']==0 and n['scenario']==scenario and n['githubRunId']==str(run) and n['sourceSha']==source and n['uid']>0 and n['gid']>0 and n['supplementaryGroups']==[] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'],'actual isolated namespace')
            req(all(n[k] is True for k in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','sysfsRemountedPrivate','loopbackOnly','noNonLoopbackRoutes')) and n['defaultRoute'] is False,'isolation flags')
            for k in ('networkBefore','networkAfter'):
                w=n[k];req(w['interfaces']==w['sysfsInterfaces']==['lo'] and w['nonLoopbackRoutes']==0 and w['defaultRoute'] is False,'network not loopback-only')
            root=n['fixtureRoot'];req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+',root) and pr['fixtureRoot']==root and pr['allExited'] is True and pr['binaryUnchanged'] is True and pr['sha256']==f.BINARY and len(pr['launches'])==1,'owned fixture/process lifecycle')
            for x in pr['launches']:
                e=j(f"shadow-exec-{x['pid']}-{x['start']}.json");l=j(f"shadow-launch-{x['pid']}-{x['start']}.json")
                req(e['actualProcExe'] is True and e['exactProfile'] is True and e['uid']==n['uid'] and e['fixtureRoot']==root and e['binary']==root+'/gitdesktop' and e['sha256']==f.BINARY and e['pid']==x['pid'] and e['start']==x['start'] and all(e[k]==l[k] for k in ('fixtureRoot','binary','sha256','pid','start')),'actual scoped process')
            req(j('shadow-driver-summary.json')=={'driverSha256':f.DRIVER} and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0},'actual cleanup')
            scan(z,rows,root)
        else:
            p=producer;m=manifest;v=j('frozen-desktop-provenance.json')
            req(v=={'schemaVersion':2,'scope':d.SCOPE,'platform':platform,'scenario':scenario,'currentTest':{'run':run,'attempt':1,'source':source,'tree':tree,'sourceIdentity':h.ident(source,tree)},'historicalBuild':p,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'exact desktop producer/current source')
            req(j('frozen-desktop-manifest.json')==m and h.sha(z.read('frozen-desktop-manifest.json'))==p['manifestSha256'] and r['historicalBuildSource']==p['sourceIdentity'],'exact desktop manifest')
            for n in ('test-config.json','test-instrumentation.json','test-instrumentation.patch','frontend-dist.json'):
                b=z.read(n);req(m['files'][n]=={'size':len(b),'sha256':h.sha(b)},'embedded producer bytes')
            rt=j('runtime-identity.json' if platform=='windows' else 'runtime-identity-seeded.json')
            req(rt['pid']==pid and rt['sha256']==p['binarySha256'] and rt['listener']=='127.0.0.1:4444','actual native runtime')
            if platform=='windows':
                root=rt['path'].rsplit('\\',1)[0];req(re.fullmatch(r'[A-Za-z]:\\a\\_temp\\ge-native-e2e-[a-f0-9]{32}',root) and rt['path']==root+'\\gitdesktop.exe' and rt['profile']==root+'\\profile' and rt['webview2']==root+'\\webview2','exact private Windows runtime')
            else:req(r['phase']=='seeded' and r['nativePicker']=='not-tested' and r['runtimeMacDataStoreIdentityApplied'] is True,'Mac seeded and not native picker')
            if scenario=='desktop-global-worktrees':global_worktrees(z,rows,pid)
            elif scenario=='desktop-worktree-cross-repo':cross(z,rows)
            else:follow(z,rows)
    return {'artifactId':aid,'archiveSha256':sha,'rawVerified':True}
def descriptor(run,job,aid,size,sha,source,tree):
    return dict(runId=run,runAttempt=1,jobId=job,artifactId=aid,size=size,sha256=sha,sourceSha=source,sourceTree=tree)
def scope(root):
    old=d.proof(root);p={name:descriptor(v[0],v[2],*v[3:8]) for name,v in PINS.items()}
    for platform in ('windows','macos'):
        n=platform+'/core';v=old['rawScenarios'][n];p[n]=descriptor(d.RUN,v['job'],v['artifact'],v['size'],v['sha256'],d.HEAD,d.TREE)
    req(set(p)=={name for ss in CELLS.values() for name in ss},'exact required scenario set')
    return {'schemaVersion':1,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'eligible':[{'caseId':c,'platform':p,'layer':'native','scenarios':list(ss)} for (c,p),ss in CELLS.items()],'rawScenarios':p,
    'rawProducers':module('e2e-historical-native-supplemental').pins(root)[1]}
def audit(root,get=h.old.github_get):
    old=d.proof(root);report=scope(root)
    for run,source,tree in {(h.RUN,h.HEAD,h.TREE),(d.RUN,d.HEAD,d.TREE)}|{(v[0],v[6],v[7]) for v in PINS.values()}:
        h.exact_run(get,run,source,tree,BRANCH);h.local_source(root,source,tree)
    linux=h.verify_producer(get,root)
    j=h.jobs_of(get,h.RUN);a=h.arts_of(get,h.RUN)
    desktop={p:d.producer(get,p,pin,j,a) for p,pin in old['rawProducers'].items()}
    checked={}
    for name,pin in report['rawScenarios'].items():
        platform,scenario=name.split('/');run=pin['runId'];source=pin['sourceSha'];aid=pin['artifactId'];jid=pin['jobId']
        jobs=h.jobs_of(get,run);arts=h.arts_of(get,run)
        sid=161156668082 if scenario=='core' else PINS[name][1]
        h.exact_job(jobs,sid,'NON-ADMISSION frozen functional exact scope',run,source)
        if run!=d.RUN:
            for p in ('windows','macos'):
                build=h.api.exact_one(jobs,'NON-ADMISSION frozen desktop producer ('+p+')','disabled producer')
                req(build['status']=='completed' and build['conclusion']=='skipped' and build['run_id']==run and build['head_sha']==source,'new desktop build unexpectedly ran')
        if platform=='linux':
            jobname=f'NON-ADMISSION native WebDriver functional E2E ({scenario})';artifact=f'nonadmission-frozen-native-functional-{scenario}-{run}-attempt-1'
            steps=('Authenticate immutable prior raw binary and current frozen test source, no build','Actual new native WebDriver E2E in exact fresh isolated fixture')
        else:
            jobname=f'NON-ADMISSION native WebDriver functional E2E ({platform} / {scenario})';artifact=f'nonadmission-frozen-desktop-functional-{platform}-{scenario}-{run}-attempt-1'
            steps=('Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9')
        h.exact_job(jobs,jid,jobname,run,source,steps);h.exact_artifact(get,arts,run,source,aid,artifact,pin['size'],pin['sha256']);h.upload_log(get,jid,artifact,pin['sha256'],aid)
        raw=get(f'actions/artifacts/{aid}/zip')
        if scenario=='core':
            d.raw(name,old['rawScenarios'][name],raw,old['rawProducers'][platform],desktop[platform])
            with h.open_zip(raw,pin['size'],pin['sha256']) as z:core(platform,z)
            checked[name]={'artifactId':aid,'archiveSha256':pin['sha256'],'rawVerified':True}
        else:checked[name]=supplemental_raw(name,raw,linux if platform=='linux' else old['rawProducers'][platform],desktop.get(platform))
    return {**report,'verifiedRaw':checked}
def proof(root):
    data=(root/FILE).read_bytes();req(h.sha(data)==SHA,'manifest digest differs');p=h.parse(data);base=scope(root)
    req(p=={**base,'verifiedRaw':{n:{'artifactId':v['artifactId'],'archiveSha256':v['sha256'],'rawVerified':True} for n,v in base['rawScenarios'].items()}},'exact fixed manifest scope');return p
def expected(root,case,platform):
    req((case,platform) in CELLS,'unreviewed historical native cell');m=proof(root);sources=[m['rawScenarios'][n] for n in CELLS[(case,platform)]];a=max(sources,key=lambda x:x['runId'])
    return {'id':case,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional','baselineSha':h.B,'baselineTree':h.BT,'policy':POLICY,'runId':a['runId'],'runAttempt':1,'testedSourceSha':a['sourceSha'],'testedTree':a['sourceTree'],'proofFile':FILE,'proofSha256':SHA,'sourceRuns':sources}
SHA='1c63e84d057a36663d5e2cb5fd9b32c8efac5a6a9d447cfdc5e6ad5ecc641d4c'
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--verify-manifest',action='store_true');args=p.parse_args()
    result=audit(HERE.parent)
    if args.verify_manifest:req(result==proof(HERE.parent),'live replay differs from fixed manifest')
    print(json.dumps(result,indent=2))
