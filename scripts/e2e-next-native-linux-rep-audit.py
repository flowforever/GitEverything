"""Candidate only: Linux GE-REP-006 exact successful clipboard/alias/default
and synthetic OS dispatch evidence. No ledger mutation or physical IDE claim.
"""
import importlib.util, pathlib, re, json, argparse
HERE=pathlib.Path(__file__).resolve().parent
_spec=importlib.util.spec_from_file_location('historical',HERE/'e2e-historical-scope-audit.py')
h=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(h)
req=h.req;f=h.frozen;BRANCH='test/e2e-native-functional-frozen'
PINS={
 'repo-library':(52113413746,161141406782,161141643317,17977004957,588493,'912e13f938f0147ee2a777738d989f02d375681af8f03d83c1ec0fc28c20105d','edf4e6300d27e44cb114235b9b1c8c244c596a01','6241a5b773eac06eed6c8af057de7a0e91a7e32b',9),
 'repo-identity':(52132287398,161201745535,161201900350,17984503581,415564,'fdc40fb0ef28de8cef2704179bb24ef8704dbd816d680aba98d3a24dbc308e15','d560e431dd6d9bd633ea9fda1c1ff379865aa26d','3aa18e4f376f46d4fe613f0dd6bde4ac02972803',7),
 'repo-external-actions':(52118199801,161156668082,161156815319,17979671622,192449,'7b724fb1a9b3946a66437c77b5f377356f1ffbac87ca14a179e9ed19b9fbe01b','8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8','227020fdbfca6435cb91516d941225949c0f8713',6),
}
MARKERS={
 'core':['actual native repository context menu copies exact name and checkout path to the OS clipboard'],
 'repo-library':['actual native alias persists only exact clone path and does not change the original Git identity or sibling'],
 'repo-identity':['actual native default Review clone exact same-origin path transfer while another host and port keeps separate default'],
 'repo-external-actions':['actual native repository menu launches configured private synthetic editor with exact selected checkout argument and terminal with exact argv/cwd','actual native Show in Explorer dispatches exact repository directory to isolated OS MIME handler'],
}
def detail(s,rows,root,receipt=None):
    req(isinstance(rows,list) and len({(r['id'],r['name']) for r in rows})==len(rows) and all(r['result']=='passed' and isinstance(r['details'],dict) for r in rows),'failed/duplicate report markers')
    selected=[r for r in rows if r['id']=='GE-REP-006'];req([r['name'] for r in selected]==MARKERS[s],'wrong/missing exact REP006 marker')
    a=selected[0]['details'];repo=root+'/home/FixtureCheckout'
    if s=='core':req(all(a[k] is True for k in ('repoIdentityExact','nameExact','pathExact','syntheticClipboardSentinel','headIndexUnchanged')),'actual exact clipboard and Git invariants')
    elif s=='repo-library':req(a['clone']==root+'/home/FixtureCloneParent/FixtureCloneSource' and a['original']==repo and a['platformExternalActionsNotClaimed'] is True,'exact alias and sibling identity')
    elif s=='repo-identity':
        parent=root+'/home/FixtureScanParent';req([a[x] for x in ('a','b','c')]==[parent+'/'+n+'/CommonRepo' for n in ('Alpha','Beta','Gamma')] and a['sameOrigin']=='["forge-a.example.invalid","team/commonrepo"]' and a['otherOrigin']=='["forge-b.example.invalid:8443","team/commonrepo"]' and a['providerAccountNotClaimed'] is True,'actual exact default clone origin/host/port transfer')
    else:
        expected={'editor':{'argv':[repo],'cwd':'/home/runner/work/GitEverything/GitEverything'},'terminal':{'argv':['--fixture-target',repo],'cwd':repo}}
        req(a['editor']==expected['editor'] and a['terminal']==expected['terminal'] and receipt==expected and a['syntheticExternalHandlers'] is True and a['noRealIdeOrTerminalClaim'] is True,'exact actual configured editor/terminal synthetic child dispatch')
        b=selected[1]['details'];req(b['explorer']=={'argv':[repo],'cwd':'/home/runner/work/GitEverything/GitEverything'} and b['syntheticExternalHandler'] is True,'actual OS MIME Show in Explorer exact fixture path')
def raw(s,raw,p):
    run,_,_,aid,size,sha,source,tree,count=PINS[s]
    with h.open_zip(raw,size,sha) as z:
        j=lambda n:h.parse(z.read(n));v=j('frozen-build-frozen-provenance.json');m=j('frozen-build-manifest.json');q=j('native-case-evidence.json');n=j('network-isolation.json');r=j('shadow-process-summary.json')
        req(v['schemaVersion']==1 and v['scope']==f.SCOPE and v['currentTest']=={'run':run,'attempt':1,'source':source,'tree':tree,'sourceIdentity':h.ident(source,tree),'scenario':s},'exact current source and test identity')
        req(v['caseResultsReused'] is False and v['signedReleaseClaim'] is False and v['currentBuildByteEquivalenceClaim'] is False,'invalid scope claims')
        req(v['historicalBuild']=={'context':f.PRIOR,'tree':f.TREE,'job':p['job'],'artifact':p['artifact'],'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER},'historical producer differs')
        req(h.sha(z.read('frozen-build-manifest.json'))==f.MANIFEST and h.sha(z.read('frozen-build-test-config.json'))==h.CONFIG and m==p['manifest'] and v['consumerAbi']==m['abi'],'immutable binary/driver manifest/config and ABI')
        req(q['platform']=='linux' and q['layer']=='native' and q['sourceSha']==source and q['sourceTree']==tree and q['sourceIdentity']==h.ident(source,tree) and q['githubRunId']==str(run) and q['outcome']=='subchecks-passed' and q['scenario']==s and len(q['checks'])==count,'complete successful native report identity')
        req(n['result']=='passed' and n['childExitCode']==0 and n['scenario']==s and n['githubRunId']==str(run) and n['sourceSha']==source and n['uid']>0 and n['gid']>0 and n['supplementaryGroups']==[] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'],'actual isolated namespace')
        req(all(n[k] is True for k in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','sysfsRemountedPrivate','loopbackOnly','noNonLoopbackRoutes')) and n['defaultRoute'] is False,'isolation flags')
        for k in ('networkBefore','networkAfter'):
            w=n[k];req(w['interfaces']==w['sysfsInterfaces']==['lo'] and w['nonLoopbackRoutes']==0 and w['defaultRoute'] is False,'network not loopback-only')
        root=n['fixtureRoot'];req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+',root) and r['fixtureRoot']==root and r['allExited'] is True and r['binaryUnchanged'] is True and r['sha256']==f.BINARY and len(r['launches'])==1,'exact native fixture/process lifecycle')
        for runpid in r['launches']:
            e=j(f"shadow-exec-{runpid['pid']}-{runpid['start']}.json");l=j(f"shadow-launch-{runpid['pid']}-{runpid['start']}.json")
            req(e['actualProcExe'] is True and e['exactProfile'] is True and e['uid']==n['uid'] and e['fixtureRoot']==root and e['binary']==root+'/gitdesktop' and e['sha256']==f.BINARY and e['pid']==runpid['pid'] and e['start']==runpid['start'] and all(e[k]==l[k] for k in ('fixtureRoot','binary','sha256','pid','start')),'actual scoped process identity')
        req(j('shadow-driver-summary.json')=={'driverSha256':f.DRIVER} and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0},'exact driver and cleanup')
        pics=[x for x in z.namelist() if x.endswith('.png')];req(pics,'native screenshots required')
        for x in pics:h.signed.q.png(z,x)
        for row in q['checks']:req(all(x in pics for x in row['details'].get('screenshots',[])),'named screen proof missing')
        detail(s,q['checks'],root,j('native-repository-launch-receipts.json') if s=='repo-external-actions' else None)
    return {'scenario':s,'artifactId':aid,'archiveSha256':sha,'rawVerified':True}
def audit(repo,get=h.old.github_get):
    producer=h.verify_producer(get,repo)
    h.exact_run(get,h.RUN,h.HEAD,h.TREE,BRANCH);h.local_source(repo,h.HEAD,h.TREE)
    jobs=h.jobs_of(get,h.RUN);arts=h.arts_of(get,h.RUN);h.exact_job(jobs,h.SCOPE_JOB,'NON-ADMISSION frozen functional exact scope',h.RUN,h.HEAD)
    jid,aid,size,sha,_=h.PIN['core'];name=f'nonadmission-frozen-native-functional-core-{h.RUN}-attempt-1'
    steps=('Authenticate immutable prior raw binary and current frozen test source, no build','Actual new native WebDriver E2E in exact fresh isolated fixture')
    h.exact_job(jobs,jid,'NON-ADMISSION native WebDriver functional E2E (core)',h.RUN,h.HEAD,steps)
    h.exact_artifact(get,arts,h.RUN,h.HEAD,aid,name,size,sha);h.upload_log(get,jid,name,sha,aid)
    b=get(f'actions/artifacts/{aid}/zip');checked={'core':h.verify_raw('core',b,producer)}
    with h.open_zip(b,size,sha) as z:detail('core',h.parse(z.read('native-case-evidence.json'))['checks'],h.parse(z.read('network-isolation.json'))['fixtureRoot'])
    for s,(run,scope,jid,aid,size,sha,source,tree,_) in PINS.items():
        h.exact_run(get,run,source,tree,BRANCH);h.local_source(repo,source,tree)
        jobs=h.jobs_of(get,run);arts=h.arts_of(get,run)
        h.exact_job(jobs,scope,'NON-ADMISSION frozen functional exact scope',run,source)
        h.exact_job(jobs,jid,f'NON-ADMISSION native WebDriver functional E2E ({s})',run,source,steps)
        name=f'nonadmission-frozen-native-functional-{s}-{run}-attempt-1';h.exact_artifact(get,arts,run,source,aid,name,size,sha);h.upload_log(get,jid,name,sha,aid)
        checked[s]=raw(s,get(f'actions/artifacts/{aid}/zip'),producer)
    req(set(checked)==set(MARKERS),'exact mandatory REP006 scenario union')
    return {'policy':'next-native-linux-rep-historical-v1','caseAdmitted':False,'canonicalNativeDenominator':96,'eligible':[{'caseId':'GE-REP-006','platform':'linux','layer':'native','scenarios':list(MARKERS)}],'proofs':checked}
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--repo',type=pathlib.Path,default=HERE.parent);args=parser.parse_args();print(json.dumps(audit(args.repo),indent=2))
