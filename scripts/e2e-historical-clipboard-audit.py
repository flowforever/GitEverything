"""Independent, exact historical MY006/Linux candidate; never admits a cell."""
import argparse, hashlib, json, re
from pathlib import Path
from importlib.util import spec_from_file_location, module_from_spec
HERE=Path(__file__).resolve().parent
spec=spec_from_file_location('scope',HERE/'e2e-historical-scope-audit.py')
scope=module_from_spec(spec);spec.loader.exec_module(scope)
req=scope.req
F=scope.frozen
SC='forge-gui-clipboard'
GL='gitlab.e2e.test'; GH='github.e2e.test'
BASE='https://'+GL+'/team/project/-/merge_requests/'
PATH='/api/v4/projects/team%2Fproject/merge_requests/'
PINS={
 'roles':(52171803419,'1897c418e46d8590e41d777689b236af75410c27','79bea8aad772a281e0b901c6fb94909b539ef815',161328415374,161328557908,18000148917,831746,'9b5d7d69b87e1d335d161db31f9cdabec6ffa09b1f1469dace7b51af7bcdf3a3','Validate exact four native lanes and isolation before consumers','Actual new isolated native clipboard role and stale-response controls (non-admission)',479),
 'bracket':(52173542843,'0d256796dc0538c8ebabfb6691be544d184a8b2a','45e224c4cc148d7901fc6129950eb285bcdbcae5',161334019897,161334202710,18000519518,112430,'75a5ae1519e0557c2c5fc41feab48e1d1dd0c8060e5a9c05f5ae6c377ad765c8','Validate sole clipboard account-bracket lane and isolation before consumer','Actual new isolated in-flight clipboard account bracket only (non-admission)',92),
}
NAMES={
 'roles':[
 'nonparticipant clipboard opens exact MR proposal and no automatic Watch',
 'explicit clipboard Watch persists one exact URL',
 'author assignee reviewer and closed MR open without Watch proposal',
 'already watched exact MR does not reoffer proposal',
 'unknown reviewers never create an automatic or explicit clipboard Watch offer',
 'held clipboard A cannot open or offer after actual B focus; exact B offer only',
 'previous account offer retires after genuine new account read and exact authored UI identity'],
 'bracket':['in-flight clipboard qualification rejects mismatched authenticated pre/post accounts without stale proposal or automatic Watch']
}
PICS={'roles':{'forge-clipboard-'+str(i)+'.png' for i in range(1,8)}|{'forge-clipboard-account-retired.png','forge-clipboard-account-unchanged.png','forge-clipboard-old-account.png'},
 'bracket':{'forge-clipboard-account-bracket-held.png','forge-clipboard-account-bracket-completed.png'}}
PIN_SHA='d642b6139f2d2e380b328ec95cb72034aae8513b464b0ec65cf667b8f224a4fc'

def getrow(path,acct='fixture-user',stage='released',**extra):
    return {'host':GL,'method':'GET','path':path,'account':acct,'stage':stage,'outcome':'normal','status':200,**extra}

def validate_semantics(kind,q,n,r):
    rows=q['appRequests'];traces=q['cliProcessTraces'];checks=q['checks']
    req([c['name'] for c in checks]==NAMES[kind] and all(c['result']=='passed' for c in checks),'wrong/missing/failed clipboard marker')
    req([c['saved'] for c in checks]==([[]]+[[BASE+'4']]*6 if kind=='roles' else [[]]),'unexpected watch persistence')
    req(len(rows)==len(traces)==PINS[kind][-1],'incomplete genuine request trace')
    req(q['localGitUnchanged'] is True and q['remoteWrites'] is False and q['beforeGit']==q['afterGit'] and q['comparisonBefore']==q['comparisonAfter'],'Git or remote changed')
    req(q['beforeGit']['status']==' M e2e-file.txt\n' and q['beforeGit']['remotes']=='' and q['beforeGit']['fileSha256']=='b58b263c9d49d3de70505f63fff5791045c2fbf2df5d7d96670d62082d49a20b','local baseline differs')
    c=q['comparisonBefore'];req(len(c)==2 and c[0]['dir'].endswith('/FixtureCheckout') and c[1]['dir'].endswith('/FixtureLinked') and all(x['dir'].startswith(n['fixtureRoot']+'/') and x['origin']=='https://'+GL+'/team/project.git' for x in c) and [x['head'] for x in c]==['038a2783673ad9d91d816527bff8e604e60a67b5','6855eb8e9e724f3fe6f0256ef217c04d40191043'] and [x['branch'] for x in c]==['main','fixture/change-4'] and [x['status'] for x in c]==['','MM fixture.txt\n'] and [x['file'] for x in c]==['before\n','local-unstaged\n'] and [x['index'] for x in c]==['100644 90be1f3056c4f471f977a28497b8d4b392c55a02 0\tfixture.txt\n','100644 667c62f2ac475bb3a2d4edbe67b1c6460201800c 0\tfixture.txt\n'],'exact dirty comparison fixture')
    pid=r['launches'][0]['pid']
    for row,trace in zip(rows,traces):
        req(row['host'] in (GL,GH) and row['account'] in ('fixture-user','fixture-next') and row['stage']=='released' and row['status'] in (200,400,404) and 'mutation' not in row and (row['method']=='GET' or (row['method']=='POST' and row['path']=='/api/graphql')),'unexpected external request/write')
        req(trace['stage']=='received' and all(row[k]==trace[k] for k in ('host','method','path','account','outcome')),'request/trace mismatch')
        req(any(p['ppid']==pid and p['uid']==n['uid'] and p['exe']=='/opt/ge-e2e-forge-bin/'+('gh' if row['host']==GH else 'glab') and p['parentExe']==n['fixtureRoot']+'/gitdesktop' and p['netns']==p['parentNetns']==n['privateNetns'] and p['mountns']==n['privateMountns'] for p in trace['processes']),'request lacks exact app-owned genuine CLI')
    if kind=='roles':
        req(all(any(x==getrow(PATH+str(i)) for x in rows) for i in (4,5,6,7,272)),'role identity routes absent')
        a,b,c=[x['observation'] for x in checks[4:]]
        req(a=={'iid':8,'outcome':'missing-reviewers','exactActive':True,'noOffer':True,'range':[252,285]} and any(x==getrow(PATH+'8',outcome='missing-reviewers') for x in rows[252:285]),'unknown role not proven')
        cap=getrow(PATH+'12',stage='captured')
        req(b=={'a':12,'b':8,'heldBeforeB':True,'aAbsent':True,'bOffer':True,'heldSnapshot':cap,'heldBeforeRelease':cap,'clipboardB':BASE+'8','range':[295,314]} and rows[301]==getrow(PATH+'12') and any(x==getrow(PATH+'8') for x in rows[302:314]),'stale clipboard A/B not proven')
        req(c=={'iid':12,'oldAccount':'fixture-user','newAccount':'fixture-next','sameAccountOfferRetained':True,'oldOfferRetired':True,'authoredRow':{'url':BASE+'5','account':'fixture-next'},'sameAccountRange':[339,352],'range':[352,477]} and any(x==getrow('/api/v4/user') for x in rows[339:352]) and any(x==getrow('/api/v4/user','fixture-next') for x in rows[352:477]),'settled account change not proven')
    else:
        o=checks[0]['observation']; first=getrow(PATH+'16',watchDetailSequence=1);before=getrow('/api/v4/user');held=getrow(PATH+'16',stage='captured',watchDetailSequence=2);after=getrow('/api/v4/user','fixture-next')
        req(q.get('accountBracketOnly') is True and o=={'iid':16,'clipboard':BASE+'16','originalAccount':'fixture-user','finalAccount':'fixture-next','range':[14,92],'order':{'firstIndex':39,'beforeIndex':51,'detailIndex':53,'releaseBoundary':90,'afterIndex':91},'first':first,'before':before,'heldBeforeSwitch':held,'heldAfterSwitch':held,'after':after,'foregroundUnchanged':True,'noProposal':True,'sameMrActive':True,'heldSamples':2,'completedSamples':16,'completedTitle':'Synthetic change 16'},'in-flight account-bracket observation differs')
        req(rows[39]==first and rows[51]==before and rows[53]=={**held,'stage':'released'} and rows[91]==after and [i for i,x in enumerate(rows[14:],14) if x==after]==[91],'in-flight account request chronology differs')

def verify_raw(kind,raw,producer):
    run,head,tree,_,_,_,size,digest,_,_,_=PINS[kind]
    with scope.open_zip(raw,size,digest) as z:
        j=lambda name:scope.parse(z.read(name))
        p=j('frozen-build-frozen-provenance.json');m=j('frozen-build-manifest.json');q=j('forge-gui-evidence.json');n=j('network-isolation.json');r=j('shadow-process-summary.json');h=j('forge-host-isolation-summary.json')
        ident=scope.ident(head,tree)
        req(p['schemaVersion']==1 and p['scope']==F.SCOPE and p['currentTest']=={'run':run,'attempt':1,'source':head,'tree':tree,'sourceIdentity':ident,'scenario':SC},'wrong current source')
        req(all(p[k] is False for k in ('caseResultsReused','signedReleaseClaim','currentBuildByteEquivalenceClaim')),'invalid scope claim')
        req(p['historicalBuild']=={'context':F.PRIOR,'tree':F.TREE,'job':producer['job'],'artifact':producer['artifact'],'manifestSha256':F.MANIFEST,'binarySha256':F.BINARY,'driverSha256':F.DRIVER},'wrong prior provenance')
        req(scope.sha(z.read('frozen-build-manifest.json'))==F.MANIFEST and scope.sha(z.read('frozen-build-test-config.json'))==scope.CONFIG and m==producer['manifest'] and p['consumerAbi']==m['abi'],'wrong producer bytes/config/ABI')
        req(q['schemaVersion']==1 and q['journey']=='clipboard' and q['platform']=='linux' and q['layer']=='native-forge-gui-candidate' and q['scenario']==SC and q['sourceSha']==head and q['sourceTree']==tree and q['sourceIdentity']==ident and q['githubRunId']==str(run) and q['outcome']=='subchecks-passed' and q['applicationSha256']==F.BINARY and q['pinsSha256']==PIN_SHA and all(q[k] is False for k in ('caseAdmitted','realAccountUsed','diagnosticOnly','remoteWrites')),'wrong clipboard report identity')
        req(n['result']=='passed' and n['childExitCode']==0 and n['scenario']==SC and n['githubRunId']==str(run) and n['sourceSha']==head and n['uid']>0 and n['gid']>0 and n['supplementaryGroups']==[] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'],'namespace identity')
        req(all(n[k] is True for k in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','sysfsRemountedPrivate','loopbackOnly','noNonLoopbackRoutes')) and n['defaultRoute'] is False,'private namespace flags')
        req(n['networkBefore']==n['networkAfter'] and n['networkBefore']['interfaces']==n['networkBefore']['sysfsInterfaces']==['lo'] and n['networkBefore']['nonLoopbackRoutes']==0 and n['networkBefore']['defaultRoute'] is False,'network egress')
        req(n['forgeIsolation']=={'privateHostsReadOnly':True,'hostsSha256':'2e17770ae006bf10ed8896d2a28c314cf86d19f95718e9994eccf1afa85c7c01','unprivilegedPortStartBefore':1024,'unprivilegedPortStartAfter':443} and h['sourceSha']==head and h['githubRunId']==str(run) and h['hostStateBefore']==h['hostStateAfter'] and h['hostStateBefore']['unprivilegedPortStart']==1024 and h['hostStateUnchanged'] is True and h['childExitCode']==0,'host unaffected')
        req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+',n['fixtureRoot']) and r['fixtureRoot']==n['fixtureRoot'] and r['allExited'] is True and r['binaryUnchanged'] is True and r['sha256']==F.BINARY and len(r['launches'])==1,'process lifecycle')
        v=r['launches'][0];e=j(f"shadow-exec-{v['pid']}-{v['start']}.json");l=j(f"shadow-launch-{v['pid']}-{v['start']}.json")
        req(e['actualProcExe'] is True and e['exactProfile'] is True and e['uid']==n['uid'] and e['fixtureRoot']==n['fixtureRoot'] and e['binary']==n['fixtureRoot']+'/gitdesktop' and e['sha256']==F.BINARY and e['pid']==v['pid'] and e['start']==v['start'] and all(e[k]==l[k] for k in ('fixtureRoot','binary','sha256','pid','start')),'exact app process')
        req(j('shadow-driver-summary.json')=={'driverSha256':F.DRIVER} and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0},'cleanup/driver')
        pre=q['preflight']
        req([(x['tool'],x['kind'],x['version'],x['verifiedRows']) for x in pre]==[('gh','version','2.94.0',0),('glab','version','1.105.0',0),('gh','user','2.94.0',1),('glab','user','1.105.0',1),('glab','auth','1.105.0',1),('gh','queue','2.94.0',100),('glab','queue','1.105.0',100)] and pre[4]['syntheticHostConfig']=={'host':GL,'account':'fixture-user','source':'synthetic-private-host-config','tokenStored':False,'sha256':'f55459c6aa49ee39dcc3f40e713dab7e831d39cc95b3eb159da9f58d310875f6'},'genuine synthetic CLI preflight')
        pics={a for a in z.namelist() if a.endswith('.png')};req(pics==PICS[kind],'missing/foreign screenshot')
        for a in pics: scope.signed.q.png(z,a)
        validate_semantics(kind,q,n,r)
    return {'run':run,'source':head,'tree':tree,'archiveSha256':digest,'rawVerified':True,'checks':NAMES[kind]}

def audit(repo,get=scope.old.github_get):
    producer=scope.verify_producer(get,repo); checked={}
    for kind,(run,head,tree,sid,jid,aid,size,digest,guard,step,_) in PINS.items():
        scope.exact_run(get,run,head,tree,'test/e2e-native-functional-frozen');scope.local_source(repo,head,tree)
        req(scope.sha(scope.git(repo,'show',head+':test/e2e/forge/cli-pins.json'))==PIN_SHA,'local CLI pins')
        jobs=scope.jobs_of(get,run)
        scope.exact_job(jobs,sid,'NON-ADMISSION frozen functional exact scope',run,head,('Refuse wrong branch, profile, current product source',guard))
        scope.exact_job(jobs,jid,'NON-ADMISSION native WebDriver functional E2E ('+SC+')',run,head,('Authenticate immutable prior raw binary and current frozen test source, no build',step))
        name=f'nonadmission-frozen-native-functional-{SC}-{run}-attempt-1'
        scope.exact_artifact(get,scope.arts_of(get,run),run,head,aid,name,size,digest);scope.upload_log(get,jid,name,digest,aid)
        checked[kind]=verify_raw(kind,get(f'actions/artifacts/{aid}/zip'),producer)
    return {'policy':'historical-clipboard-union-v1','caseId':'GE-MY-006','layer':'native','platform':'linux','caseAdmitted':False,'signedReleaseClaim':False,'eligibleCandidateCount':1,'checked':checked}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--repo',type=Path,required=True);a=p.parse_args();print(json.dumps(audit(a.repo),indent=2))
