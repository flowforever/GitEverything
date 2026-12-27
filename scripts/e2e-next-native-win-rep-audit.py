"""Candidate-only exact Windows REP006 complete historical proof; no admission."""
import importlib.util,pathlib,json,re,argparse
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('prior',HERE/'e2e-next-native-git-repo-audit.py')
a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
d=a.d;h=a.h;req=h.req
PINS={
 'desktop-repo-menu':dict(run=52166309478,scope=161310722270,job=161310876483,artifact=17998673357,size=479966,sha256='a58aa803a389864109e6ae91b70dbf75e8a49d2dd8ae47b4260ade0a65ed072c',source='7fe77ba9c54363ab765392505f43afeb0c146f1c',tree='804f59c09e246b4af76b86d36ff3844d0372fea2',report='desktop-repo-menu-evidence.json',pid=2376),
 'desktop-repo-external':dict(run=52171803419,scope=161328415374,job=161328558548,artifact=17999764107,size=307028,sha256='0ffc41fba62ea757cd3cf5b1c2d8a95a180aae448a8da12a7481d5c91843c88b',source='1897c418e46d8590e41d777689b236af75410c27',tree='79bea8aad772a281e0b901c6fb94909b539ef815',report='desktop-external-evidence.json',pid=3264),
 'desktop-repo-file-manager':dict(run=52177098712,scope=161345619999,job=161345814167,artifact=18003555183,size=248366,sha256='e6678d6ce714e2d47af2698024e40e5b42f489b81ae715d51fe0f2f7a8c6ba3b',source='eea02be593dfbb14f4756c2b5835ea100ae51f29',tree='a09033a5e5979bcb763000cd1725585c9ccb246e',report='file-manager-evidence.json',pid=6176)}
MARKERS={
 'core':['actual native repository context menu copies exact name and checkout path to the OS clipboard'],
 'desktop-repo-menu':['actual Windows fresh picker and Auto Scan register three exact same-name native menu fixture identities','actual desktop repository menu default Review clone transfers exact same-origin choice and preserves separate host/port','actual desktop alias persists only exact chosen checkout and leaves sibling/default/Git identity unchanged'],
 'desktop-repo-external':['actual Windows fresh native picker precondition registers exact checkout without seeded profile','actual native repository menu launches configured private synthetic editor with exact checkout argument','actual native repository menu launches configured private synthetic terminal with exact checkout argument and cwd'],
 'desktop-repo-file-manager':['actual repository menu opens unique foreground native OS file manager at exact private checkout']}
def detail(s,rows,root='',pid=None,j=None):
    req(isinstance(rows,list) and len({(r['id'],r['name']) for r in rows})==len(rows) and all(r['result']=='passed' and isinstance(r['details'],dict) for r in rows),'failed or duplicate marker')
    selected=[r for r in rows if r['id']=='GE-REP-006'];req([r['name'] for r in selected]==MARKERS[s] and (s=='core' or rows==selected),'exact REP006 marker set')
    v=[r['details'] for r in selected];x=v[0];repo=root+'\\home\\FixtureCheckout'
    if s=='core':req(all(x[k] is True for k in ('repoIdentityExact','nameExact','pathExact','syntheticClipboardSentinel','headIndexUnchanged')),'exact clipboard')
    elif s=='desktop-repo-menu':
        y,z=v[1:];paths=[root+'\\home\\FixtureScanParent\\'+k+'\\CommonRepo' for k in ('Alpha','Beta','Gamma')]
        req(x['selectedCheckout']==repo and x['registeredPaths']==[repo]+paths and x['noNewTabsDuringScan'] is True and x['linkedExcluded'] is True,'exact menu fixture registration')
        for t in v:req(t['seededRegistrationOnly'] is False and t['registrationMode']=='actual-windows-native-picker-and-scan' and t['gitUnchanged'] is True,'actual native registration / git invariants')
        req([y[k] for k in 'abc']==[z[k] for k in 'abc']==paths and y['sameOrigin']=='["forge-a.example.invalid","team/commonrepo"]' and y['otherOrigin']=='["forge-b.example.invalid:8443","team/commonrepo"]' and y['providerAccountNotClaimed'] is True and z['alias']=='FixtureAliasNative' and z['externalActionsNotClaimed'] is True,'exact alias and default identity isolation')
    elif s=='desktop-repo-external':
        req(x['selectedCheckout']==repo and x['seededRegistrationOnly'] is False and x['registrationMode']=='actual-windows-native-picker' and x['gitUnchanged'] is True,'exact actual checkout')
        receipts=j('desktop-external-receipts.json');req(set(receipts)=={'Editor','Terminal'},'exact dispatch receipts')
        for key,t,argv,cwd in [('Editor',v[1],[repo],'D:\\a\\GitEverything\\GitEverything'),('Terminal',v[2],['--fixture-target',repo],repo)]:
            r=t['receipt'];req(r==receipts[key] and r['argv']==argv and r['cwd']==cwd and r['executable']==root+'\\private-dispatch-handlers\\Fixture'+key+'.exe' and r['parentPid']==pid and type(r['pid']) is int and r['pid']>0 and r['pid']!=pid and re.fullmatch(r'[a-f0-9]{48}',r['nonce']) and re.fullmatch(r'[a-f0-9]{64}',t['programSha256']),'exact child PID/argv/cwd/exe/nonce')
            req(t['fixtureSeededRegistrationOnly'] is False and t['registrationMode']=='actual-windows-native-picker' and all(t[k] is True for k in ('gitUnchanged','syntheticExternalHandlers','noRealIdeOrTerminalClaim','explorerNotClaimed')),'honest synthetic dispatch')
        req(receipts['Editor']['pid']!=receipts['Terminal']['pid'] and receipts['Editor']['nonce']!=receipts['Terminal']['nonce'],'distinct children')
    else:
        before=x['before'];after=x['after'];g=j('file-manager-guard-report.json')
        req(before==x['preClick']==g['before']==j('file-manager-before-observation.json')['value'] and after==g['after']==j('file-manager-after-observation.json')['value'],'exact independent Explorer observer snapshots')
        req(before['phase']=='before' and before['foregroundPid']==pid and before['appPid']==pid and before['unknown']==before['shellObserved']==0 and before['matches']==[] and before['noObserverNavigation'] is True,'exact no-target pre-click')
        req(after['phase']=='after' and after['unknown']==0 and after['shellObserved']==1 and after['appPid']==pid and after['noObserverNavigation'] is True and after['observer']==before['observer']=='ShellWindows.Document.Folder.Self.Path' and len(after['matches'])==1,'exact observed Explorer target')
        m=after['matches'][0];req(m['path']==repo and m['ownerExe'].lower()==m['shellExe'].lower()=='c:\\windows\\explorer.exe' and m['foreground'] is True and m['visible'] is True and m['minimized'] is False and m['className']=='CabinetWClass' and m['hwnd']==after['foregroundHwnd'] and m['ownerPid']==after['foregroundPid']!=pid and re.fullmatch(r'[1-9][0-9]*',m['hwnd']),'exact actual OS foreground folder')
        req(g['beforeGit']==g['afterGit'] and g['beforeGit']['status']==' M e2e-file.txt' and g['beforeGit']['bytes']=='base\nchanged\n' and g['beforeGit']['stash']=='' and g['beforeGit']['branch']=='main' and g['beforeGit']['refs']=='refs/heads/main '+g['beforeGit']['head'],'exact Git unchanged')
        req(x['registration']==g['registration']=={'registrationMode':'actual-windows-native-picker','seededRegistrationOnly':False} and all(x[k] is True for k in ('gitUnchanged','sameNativeDirectory','managerMayReuseExistingProcess','noManagerParentPidClaim','nativeScreenshotNotClaimed')) and all(re.fullmatch(r'[1-9][0-9]*',x[k]) for k in ('destinationInode','destinationDevice')),'honest OS identity/no false physical claim')
def raw(s,b,p,m):
    pin=PINS[s]
    with h.open_zip(b,pin['size'],pin['sha256']) as z:
        j=lambda n:h.parse(z.read(n));v=j('frozen-desktop-provenance.json')
        req(v=={'schemaVersion':2,'scope':d.SCOPE,'platform':'windows','scenario':s,'currentTest':{'run':pin['run'],'attempt':1,'source':pin['source'],'tree':pin['tree'],'sourceIdentity':h.ident(pin['source'],pin['tree'])},'historicalBuild':p,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'exact previous producer and source provenance')
        req(j('frozen-desktop-manifest.json')==m and h.sha(z.read('frozen-desktop-manifest.json'))==p['manifestSha256'],'exact producer manifest')
        for n in ('test-config.json','test-instrumentation.json','test-instrumentation.patch','frontend-dist.json'):
            w=z.read(n);req(m['files'][n]=={'sha256':h.sha(w),'size':len(w)},'exact producer bytes')
        r=j(pin['report']);req(r['schemaVersion']==1 and r['platform']=='windows' and r['layer']=='native' and r['scenario']==s and r['sourceSha']==pin['source'] and r['sourceTree']==pin['tree'] and r['sourceIdentity']==h.ident(pin['source'],pin['tree']) and r['githubRunId']==str(pin['run']) and r['attempt']=='1' and r['outcome']=='subchecks-passed','exact whole terminal report')
        rt=a.runtime_identity(z,'windows',s,pin,p);req(r['runtime']==rt,'exact runtime binding')
        pictures={n for n in z.namelist() if n.endswith('.png')};req({'windows-fresh-repository-before.png','windows-fresh-repository-after.png','native-picker-open.png','native-picker-path.png'}<=pictures,'actual native picker screenshot set')
        for n in pictures:h.signed.q.png(z,n)
        log=z.read('windows-fresh-repository-picker.log').decode().replace('\r\n','\n')
        req(re.match(r'Verified native dialog HWND [1-9][0-9]* PID '+str(pin['pid'])+r'\n',log) and 'Windows native folder picker accepted exact fixture path\n' in log,'exact native picker owner')
        detail(s,r['checks'],rt['path'].rsplit('\\',1)[0],rt['pid'],j)
    return {'scenario':s,'rawVerified':True,'artifactId':pin['artifact'],'archiveSha256':pin['sha256']}
def local_source(repo,source,tree):
    # The final file-manager lane added one Swift test helper outside the
    # narrower pre-existing test allowlist. Pin precisely its reviewed blob;
    # do not broaden the shared allowlist or allow arbitrary Swift source.
    if source!=PINS['desktop-repo-file-manager']['source']:
        return h.local_source(repo,source,tree)
    req(tree==PINS['desktop-repo-file-manager']['tree'] and h.git(repo,'rev-parse',source+'^{tree}').decode().strip()==tree and h.git(repo,'rev-parse',h.B+'^{tree}').decode().strip()==h.BT,'exact final source tree')
    paths=h.git(repo,'diff','--name-only','--no-renames','-z',h.BT,tree).decode().split('\0')
    extra={p for p in paths if p and not any(re.fullmatch(x,p) for x in h.SAFE)}
    req(extra=={'scripts/e2e-native-file-manager-macos.swift'} and h.git(repo,'rev-parse',tree+':scripts/e2e-native-file-manager-macos.swift').decode().strip()=='1a0035e3e2b50ebba85d6288ab05272af3add45b','unexpected non-reviewed test delta')
def audit(repo,root,get=h.old.github_get):
    old=d.proof(root);p=old['rawProducers']['windows']
    for run,source,tree in [(h.RUN,h.HEAD,h.TREE),(d.RUN,d.HEAD,d.TREE)]+[(x['run'],x['source'],x['tree']) for x in PINS.values()]:h.exact_run(get,run,source,tree,a.BRANCH);local_source(repo,source,tree)
    producer=d.producer(get,'windows',p,h.jobs_of(get,h.RUN),h.arts_of(get,h.RUN))
    jobs=h.jobs_of(get,d.RUN);arts=h.arts_of(get,d.RUN);pin=old['rawScenarios']['windows/core'];artifact=f'nonadmission-frozen-desktop-functional-windows-core-{d.RUN}-attempt-1'
    h.exact_job(jobs,161156668082,'NON-ADMISSION frozen functional exact scope',d.RUN,d.HEAD)
    h.exact_job(jobs,pin['job'],'NON-ADMISSION native WebDriver functional E2E (windows / core)',d.RUN,d.HEAD,('Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile'))
    h.exact_artifact(get,arts,d.RUN,d.HEAD,pin['artifact'],artifact,pin['size'],pin['sha256']);h.upload_log(get,pin['job'],artifact,pin['sha256'],pin['artifact']);b=get(f"actions/artifacts/{pin['artifact']}/zip")
    checked={'core':d.raw('windows/core',pin,b,p,producer)}
    with h.open_zip(b,pin['size'],pin['sha256']) as z:detail('core',h.parse(z.read('native-case-evidence.json'))['checks'])
    for s,pin in PINS.items():
        run=pin['run'];source=pin['source'];jobs=h.jobs_of(get,run);arts=h.arts_of(get,run);aid=pin['artifact'];name=f'nonadmission-frozen-desktop-functional-windows-{s}-{run}-attempt-1'
        h.exact_job(jobs,pin['scope'],'NON-ADMISSION frozen functional exact scope',run,source,('Refuse wrong branch, profile, current product source','Exact explicit initial build or immutable previous artifact plan'))
        for platform in ('windows','macos'):
            build=h.api.exact_one(jobs,'NON-ADMISSION frozen desktop producer ('+platform+')','disabled producer');req(build['status']=='completed' and build['conclusion']=='skipped' and build['run_id']==run and build['run_attempt']==1 and build['head_sha']==source,'new build unexpectedly ran')
        h.exact_job(jobs,pin['job'],f'NON-ADMISSION native WebDriver functional E2E (windows / {s})',run,source,('Local desktop fixture guards (UT only, no native admission)','Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile'))
        h.exact_artifact(get,arts,run,source,aid,name,pin['size'],pin['sha256']);h.upload_log(get,pin['job'],name,pin['sha256'],aid)
        checked[s]=raw(s,get(f'actions/artifacts/{aid}/zip'),p,producer)
    req(set(checked)==set(MARKERS),'all exact REP006 scenarios required')
    return {'policy':'next-native-win-rep-historical-v1','caseAdmitted':False,'canonicalNativeDenominator':96,'eligible':[{'caseId':'GE-REP-006','platform':'windows','layer':'native','scenarios':list(MARKERS)}],'proofs':checked}
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('--repo',type=pathlib.Path,default=HERE.parent);args=cli.parse_args();print(json.dumps(audit(args.repo,HERE.parent),indent=2))
