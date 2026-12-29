"""Fixed historical instrumented Linux INT003 four native scenarios; no signed, provider or physical credit."""
import argparse,hashlib,importlib.util,json,pathlib,re
HERE=pathlib.Path(__file__).resolve().parent
def load(name):
 spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
d=load('e2e-historical-native-diagnostics-audit');h=d.h;f=h.frozen;req=h.req
sec=load('e2e-historical-native-sec001-linux-audit')
POLICY='native-frozen-int003-linux-v1';KEYS={('GE-INT-003','linux')};FILE='test/e2e/catalog/historical-native-int003-linux-proof.json'
BRANCH='test/e2e-native-functional-frozen'
OLD='8293521f41191dad54faecc152bf8aa1d4967093';OLD_TREE='61ed97825fc8ce1e0a90ad80a434b1101210e5f9'
NEW='7ff462cc701fc47e4cdfb67f7ec6decb508f8165';NEW_TREE='1cc040070d9a10974a28fe82b309857432504e9e'
PARENT='d12966691cd251a80c171d9eab7dabb968f058bc';PARENT_TREE='cb05458112caf31b1a11472a0a9547fe597d4893'
OLD_RUN=52445287496;NEW_RUN=52496727732
SCOPE={OLD_RUN:(162237986589,'NON-ADMISSION frozen functional exact scope'),NEW_RUN:(162408144397,'scope')}
def pin(run,job,art,size,digest,head,tree):return dict(runId=run,runAttempt=1,jobId=job,artifactId=art,size=size,sha256=digest,sourceSha=head,sourceTree=tree)
PINS={
 'linux/tools-task':pin(OLD_RUN,162238174212,18113083448,180511,'1604d374e9b1b0d97ca006c3be102e214610c78b3e759b1a90a95ad0cc059c2d',OLD,OLD_TREE),
 'linux/int003-terminal':pin(NEW_RUN,162408473941,18134940680,183375,'8a03bcee90c3a2900474171702aff083ef0d87ed192233d403d2c8110c4747ad',NEW,NEW_TREE),
 'linux/int003-research':pin(NEW_RUN,162408473919,18134482625,185424,'d407e22fa43ac8ed1a1804409b8e85f441274bb7a6fb89637c688e466891cc94',NEW,NEW_TREE),
 'linux/int003-automation':pin(NEW_RUN,162408473945,18132734517,193900,'d8ab478589fe5aa6adfff79da48998606c2e9878191872a541c1aa3d09f296ce',NEW,NEW_TREE),
}
COUNTS={'linux/tools-task':22,'linux/int003-terminal':23,'linux/int003-research':24,'linux/int003-automation':24}
CATEGORIES=['tools-scripts-confirmed-repo-task-cancel-literal-argv-pty-result','terminal-explicit-config-save-menu-literal-child','research-explicit-submit-readonly-synthetic-render-and-persistence','automation-exact-repo-pr-confirm-cancel-readonly-one-local-comment','observed-git-state-unchanged-private-fixture-no-egress-cleanup']
SOURCE_BLOBS={'8293521f41191dad54faecc152bf8aa1d4967093': {'.github/workflows/e2e-regression.yml': '2249ded0a12d99dcc2d4ea11f787c5634d1a9efd', 'scripts/e2e-native-linux.mjs': '8a345d137069dc744803e4e15c2620410e0f02eb', 'scripts/e2e-native-linux-frozen.sh': 'fe1bfa22ac6fc4d8eec0f3edc59c12605e03845f', 'scripts/e2e-native-network-namespace.py': '56d57822a41168d59a5a2c6399441ef453c9467d', 'scripts/e2e-native-supplemental.mjs': '94dd1a74e468e2cfcf8b00f7a561ddf433daaae0', 'scripts/e2e-native-click.mjs': '71aa48bc477a44d4a7c47c688e45e3be5286b1eb', 'scripts/e2e-native-profile-restart.mjs': '531fcc0eb3e0f5d9064bb2832eda4a3a32126600', 'scripts/e2e-native-frozen-reuse.py': '4e5f9e23a85c6d78f176414d0a46ee899ac38d89', 'scripts/e2e-native-git-gap-fixtures.mjs': 'a7fb8956ebbec4bad933bb7254da2d6225795c16', 'scripts/e2e-native-tools-task.mjs': '558fb44fe976f6429267d4b43cdbc96b42902ca9', 'scripts/e2e-native-tools-local-task.mjs': '820bdcadb59558421887f7186566b7259a01a4ee'}, '7ff462cc701fc47e4cdfb67f7ec6decb508f8165': {'.github/workflows/e2e-regression.yml': '7732b092ee3b6578850b9df149959e9d32a6ed08', 'scripts/e2e-native-linux.mjs': '314a26635a97fad1dc5d8e8b25787a734b50d2fb', 'scripts/e2e-native-linux-frozen.sh': '4c9e2f30b629fd12ea1219be459e7f6489275dcb', 'scripts/e2e-native-network-namespace.py': 'a614fc006d394f9832f55ab8977fe90bc528ea2a', 'scripts/e2e-native-supplemental.mjs': '9818f4b12235851f4f8281031f1e0f787b8ee23e', 'scripts/e2e-native-click.mjs': '71aa48bc477a44d4a7c47c688e45e3be5286b1eb', 'scripts/e2e-native-profile-restart.mjs': '531fcc0eb3e0f5d9064bb2832eda4a3a32126600', 'scripts/e2e-native-frozen-reuse.py': '65ce746536b5ccc2c9818170573b2b12776b0b6a', 'scripts/e2e-native-git-gap-fixtures.mjs': 'a7fb8956ebbec4bad933bb7254da2d6225795c16', 'scripts/e2e-native-integration-terminal.mjs': '48987b0431dc6fe51b19db78d178ddae27d124b9', 'scripts/e2e-native-integration-agent.mjs': 'e7bfa751098cec47c27fd9b571ec52fe709dfaeb', 'scripts/e2e-native-integration-agent-fixture.py': 'b9c7c554737defc404e85e32bbbdafaf13a06aee', 'scripts/e2e-native-integration-terminal-scope.py': '54a03ccb5847641b44dc1d8a6b3584af8823b710'}}
SOURCE_DELTA={'.github/workflows/e2e-regression.yml','scripts/e2e-native-integration-agent.mjs','scripts/e2e-native-integration-agent.test.mjs','scripts/e2e-native-integration-terminal-scope.py','scripts/e2e-native-integration-terminal-scope.test.py','scripts/e2e-native-integration-terminal.mjs','scripts/e2e-native-integration-terminal.test.mjs'}
REPORT='# Fixture Research Result\n\nSynthetic local report (no real web source).'
REVIEW='### [LOW] [NEW] integration.txt:1 — Fixture Automation Result\nEvidence: fixture-automation-after.\nImpact: synthetic local review only.'
TOPIC='Fixture: compare two local design alternatives'
THREAD='00000000-0000-4000-8000-000000000079'
PR='00000000-0000-4000-8000-000000000080'
def verify_sources(root):
 for head,tree in ((OLD,OLD_TREE),(NEW,NEW_TREE),(PARENT,PARENT_TREE)):sec.source_paths(root,head,tree)
 for head,paths in SOURCE_BLOBS.items():
  for name,blob in paths.items():req(h.git(root,'rev-parse',head+':'+name).decode().strip()==blob,'wrong exact INT003 assertion source')
 req(h.git(root,'show','-s','--format=%P',NEW).decode().strip()==PARENT and set(h.git(root,'diff','--name-only','--no-renames',PARENT,NEW).decode().splitlines())==SOURCE_DELTA,'wrong exact failed-only source delta')
def source_rows():
 return [{'id':'GE-APP-001','name':'real fresh-profile WebView starts','details':{'tauri':True},'result':'passed'},{'id':'GE-REP-001','name':'native folder picker opens actual checkout and Changes','details':{'branch':'main','headUnchanged':True},'result':'passed'}]
def detail(mode):
 if mode=='terminal':return dict(scope='historical-frozen-terminal-subcheck-only',actualRepositoryMenu=True,explicitSaveThenLaunch=True,noLaunchBeforeAction=True,exactChildArgvCwd=True,exactParentPidStartExe=True,gitUnchanged=True,caseAdmitted=False,syntheticTerminalNotRealTerminal=True)
 if mode=='research':return dict(scope='research-synthetic-native-subcheck-only',explicitResearchSubmit=True,actualAppOwnedCli=True,exactReadOnlyWebArgv=True,actualSyntheticRenderedAndPersistedReport=True,noImplicitRepoWrite=True,noActualWebProvider=True,caseAdmitted=False)
 req(mode=='automation','foreign integration mode')
 return dict(scope='local-automation-synthetic-native-subcheck-only',exactPrAndModeConfirmed=True,cancelBeforeAgentAndComment=True,actualAppOwnedCli=True,exactReadOnlyArgv=True,oneExplicitLocalComment=True,noImplicitRepoWrite=True,noRemoteProviderWrite=True,caseAdmitted=False)
def typed_equal(a,b):
 # json canonical comparison distinguishes true/false and numeric/string identities.
 return json.dumps(a,sort_keys=True,separators=(',',':'))==json.dumps(b,sort_keys=True,separators=(',',':'))
def exact_tools(q,j,root):
 repo=root+'/home/FixtureCheckout'
 argv=['--label','hello world','|','$FIXTURE']
 rows=source_rows()+[{'id':'GE-GIT-001','name':'real GUI Stage changes only index','details':dict(exactIndex=True,headUnchanged=True,workingFileUnchanged=True,branchUnchanged=True),'result':'passed'},{'id':'GE-GIT-001','name':'real GUI Unstage preserves working file and HEAD','details':dict(indexRestored=True,workingFileUnchanged=True,headUnchanged=True,branchUnchanged=True),'result':'passed'},
 {'id':'GE-INT-003','name':'actual native Tools registers repo-scoped private Bash task and Cancel preserves no PTY execution or confirmation','details':dict(scope=repo+'/.git',source=root+'/native-task-fixture/fixture-task.sh',defaults='--preview',receiptAbsent=True),'result':'passed'},
 {'id':'GE-INT-003','name':'actual native Run spawns private Bash with exact literal argv and cwd, visible zero exit, saved defaults and Git unchanged','details':dict(cwd=repo,argv=argv,exitCode=0,savedDefaults='--preview',syntheticLocalOnly=True),'result':'passed'}]
 req(typed_equal(q['checks'],rows) and j('native-task-receipt.json')==dict(cwd=repo,argv=argv),'actual Tools/Scripts task scope or literal args/result differs')
def exact_new(q,j,root,pid,start,mode):
 repo=root+'/home/FixtureCheckout';r=detail(mode)
 req(typed_equal(q['int003GapSetup'],dict(exactInitialGit=True,stageUnstageRepeated=False,exactFinalGit=True)),'foreign or repeated initial Git setup')
 name='actual native Settings and exact repository Terminal action launch only fixed synthetic child with literal argv/cwd and unchanged Git' if mode=='terminal' else 'actual '+mode+' private synthetic native scope and explicit result with Git untouched'
 req(typed_equal(q['checks'],source_rows()+[dict(id='GE-INT-003',name=name,details=r,result='passed')]) and typed_equal(j(f'native-int003-{mode}-receipt.json'),r),'wrong actual integration assertion roster')
 owner=dict(cwd=repo,parentPid=pid,parentStart=start,parentExe=root+'/gitdesktop')
 if mode=='terminal':
  req(typed_equal(j('native-int003-terminal-child.json'),dict(**owner,argv=['--fixture-target',repo,'hello world','|','$FIXTURE'])),'wrong actual Terminal child/argv')
  return
 a=j(f'native-int003-{mode}-cli.json')
 if mode=='research':
  argv=['exec','-s','read-only','-c','web_search="live"','--skip-git-repo-check','--json','-m','fixture-model','-']
  prompt='11824ec29c5705e173746acb139c1bf0e30589103e2f2f9638dd9a036011b7c7';out=REPORT
  want=dict(repoPath=repo,agent='codex',model='fixture-model',depth='brainstorm',nativeSessionId=THREAD,origin=dict(depth='brainstorm',topic=TOPIC),report=dict(report=REPORT,title='Fixture Research Result'),reportPath=None,error=None,stopped=False)
  req(typed_equal(j('native-int003-research-actual-result.json'),want),'wrong actual rendered/persisted Research synthetic result')
 else:
  req(mode=='automation','foreign result mode')
  argv=['--cd',repo,'--ask-for-approval','never','--sandbox','read-only','-m','fixture-model','exec','--json','-']
  prompt='b2a5f3a992faba584c2bc90974ba586a578bc83da8fdc99de0aff21b09eec93d';out=REVIEW
  obs=j('native-int003-automation-actual-result.json')
  before=dict(id=PR,title='Fixture Native Automation PR',body='Synthetic exact local PR',base='main',head='fixture-automation',status='open',approved=False,labels=[],comments=[],createdAt='2026-01-01T00:00:00Z')
  after=obs['after'];req(set(obs)=={'before','after'} and typed_equal(obs['before'],before) and len(after['comments'])==1 and typed_equal({**after,'comments':[]},before),'wrong exact one local PR comment and untouched other row data')
  c=after['comments'][0];want_body='🤖 **GitDesktop AI review** · `fixture-model` · automated\n\n---\n\n'+REVIEW+'\n\n---\n\n_Posted by [GitDesktop](https://gitdesktop.app) — AI output, verify before acting on it._'
  req(set(c)=={'author','body','createdAt','id'} and c['author']=='GitDesktop' and c['body']==want_body and re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}',c['id']) and re.fullmatch(r'2026-12-29T10:04:\d\d\.\d{3}Z',c['createdAt']),'wrong exact actual automation result comment')
 req(typed_equal(a,dict(**owner,mode=mode,argv=argv,promptSha256=prompt,resultSha256=h.sha(out.encode()))),'wrong actual private app-owned read-only CLI receipt')
def raw(key,data,producer):
 p=PINS[key];scenario=key.split('/')[1];run=p['runId'];head=p['sourceSha'];tree=p['sourceTree']
 with h.open_zip(data,p['size'],p['sha256']) as z:
  req(len(z.namelist())==COUNTS[key],'wrong exact INT003 ZIP member count')
  j=lambda n:h.parse(z.read(n))
  v=j('frozen-build-frozen-provenance.json');m=j('frozen-build-manifest.json');q=j('native-case-evidence.json');n=j('network-isolation.json');pr=j('shadow-process-summary.json')
  req(typed_equal(v,{'schemaVersion':1,'scope':f.SCOPE,'currentTest':{'run':run,'attempt':1,'source':head,'tree':tree,'sourceIdentity':h.ident(head,tree),'scenario':scenario},'historicalBuild':{'context':f.PRIOR,'tree':f.TREE,'job':producer['job'],'artifact':producer['artifact'],'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER},'consumerAbi':m['abi'],'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False}),'wrong exact immutable producer/current consumer proof')
  req(m==producer['manifest'] and h.sha(z.read('frozen-build-manifest.json'))==f.MANIFEST and h.sha(z.read('frozen-build-test-config.json'))==h.CONFIG,'wrong exact embedded producer manifest/config')
  req(q['schemaVersion']==1 and q['platform']=='linux' and q['layer']=='native' and q['sourceSha']==head and q['sourceTree']==tree and q['sourceIdentity']==h.ident(head,tree) and q['githubRunId']==str(run) and q['scenario']==scenario and q['outcome']=='subchecks-passed','wrong exact actual source/report')
  root=n['fixtureRoot'];req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+',root) and n['sourceSha']==head and n['githubRunId']==str(run) and n['scenario']==scenario and n['result']=='passed' and type(n['childExitCode']) is int and n['childExitCode']==0 and type(n['uid']) is int and n['uid']>0 and type(n['gid']) is int and n['gid']>0 and n['supplementaryGroups']==[] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'] and n['networkBefore']==n['networkAfter'],'wrong actual isolated namespaces/user or result')
  req(all(n[x] is True for x in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','sysfsRemountedPrivate','loopbackOnly','noNonLoopbackRoutes')) and n['defaultRoute'] is False,'wrong actual network/credential scope')
  for k in ('networkBefore','networkAfter'):
   x=n[k];req(x['interfaces']==x['sysfsInterfaces']==['lo'] and type(x['nonLoopbackRoutes']) is int and x['nonLoopbackRoutes']==0 and x['defaultRoute'] is False,'wrong actual routes')
  req(pr['fixtureRoot']==root and pr['allExited'] is True and pr['binaryUnchanged'] is True and pr['sha256']==f.BINARY and len(pr['launches'])==1,'actual exact native process retirement missing')
  launch=pr['launches'][0];pid=launch['pid'];start=launch['start']
  req(type(pid) is int and 0<pid<=0x7fffffff and isinstance(start,str) and re.fullmatch('[1-9][0-9]*',start),'wrong native owner identity')
  common=dict(binary=root+'/gitdesktop',fixtureRoot=root,pid=pid,sha256=f.BINARY,start=start)
  req(typed_equal(j(f'shadow-exec-{pid}-{start}.json'),dict(**common,actualProcExe=True,exactProfile=True,uid=n['uid'])) and typed_equal(j(f'shadow-launch-{pid}-{start}.json'),common),'wrong held actual binary/profile')
  req(typed_equal(j('shadow-cleanup.json'),dict(removedExactFixture=True,childExitCode=0)) and j('shadow-driver-summary.json')==dict(driverSha256=f.DRIVER),'wrong actual exact fixture and driver cleanup')
  pics=[x for x in z.namelist() if x.endswith('.png')];req(len(pics)>=6,'missing actual native screenshots')
  for x in pics:h.signed.q.png(z,x)
  if scenario=='tools-task':exact_tools(q,j,root)
  else:exact_new(q,j,root,pid,start,scenario.removeprefix('int003-'))
 return dict(artifactId=p['artifactId'],archiveSha256=p['sha256'],rawVerified=True,crcMembers=COUNTS[key],actualNativeChecks=2 if scenario=='tools-task' else 1,exactOwnedProcessAndCleanup=True,observedGitUnchanged=True)
def log_replay(key,data):
 p=PINS[key];scenario=key.split('/')[1];name=f"nonadmission-frozen-native-functional-{scenario}-{p['runId']}-attempt-1"
 h.old.verify_upload_job(data,name,{'artifactId':p['artifactId'],'sha256':p['sha256']})
 mode=scenario.removeprefix('int003-')
 prefix={'tools-task':'Native native Tools task click ','terminal':'Native INT003 exact Terminal click ','research':'Native INT003 private research click ','automation':'Native INT003 private automation click '}[mode]
 rows=[]
 for line in data.decode('utf-8').splitlines():
  if prefix not in line:continue
  row=h.parse(line.split(prefix,1)[1]);req(row['hit']['ready'] is True and row['attempt']==1,'wrong exact actual native action hit')
  rows.append(row)
 labels=[r['hit']['label'] for r in rows]
 if mode=='tools-task':want=['Create task','Cancel','Run']
 elif mode=='terminal':want=['Save changes','Open in terminal']
 elif mode=='automation':want=['Cancel','Run']
 else:
  want=[]
  matched=[x for x in rows if x['hit']['label']=='Research']
  req(len(matched)==2 and '//*[@role="tab"' in matched[0]['value'] and matched[1]['value']=="//textarea[@aria-label='Describe a topic to research']/parent::div//button[not(@role='tab') and not(@disabled) and not(@aria-disabled='true') and not(ancestor-or-self::*[@hidden or @inert]) and normalize-space(.)='Research']" and matched[1]['hit']['hit']=='BUTTON','wrong actual Research tab then owned composer submission')
 if want:req([x for x in labels if x in want]==want,'wrong exact actual ordered confirmation action')
 return {'matchedActualUpload':True,'nativeOrderedConfirmationActions':2 if mode=='research' else len(want)}
def scope():
 return {'schemaVersion':1,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'eligible':[{'caseId':'GE-INT-003','layer':'native','platform':'linux','scenarios':list(PINS)}],'rawScenarios':PINS,'rawProducer':{'context':f.PRIOR,'tree':f.TREE,'job':d.JOB,'artifact':d.ART,'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER},'assertionSourceBlobs':SOURCE_BLOBS,'requiredCategories':CATEGORIES,'boundedSyntheticHandlersAndProvider':True,'realExternalTerminalClaimed':False,'realWebOrProviderClaimed':False,'reportFileExportClaimed':False,'signedReleaseClaimed':False,'physicalCredit':False}
def checked_defaults():
 return {key:dict(artifactId=p['artifactId'],archiveSha256=p['sha256'],rawVerified=True,crcMembers=COUNTS[key],actualNativeChecks=2 if key.endswith('tools-task') else 1,exactOwnedProcessAndCleanup=True,observedGitUnchanged=True) for key,p in PINS.items()}
def log_defaults():
 return {key:dict(matchedActualUpload=True,nativeOrderedConfirmationActions=3 if key.endswith('tools-task') else 2) for key in PINS}
def proof(root):
 b=(root/FILE).read_bytes();req(h.sha(b)==SHA,'fixed INT003 manifest digest')
 want={**scope(),'verifiedRaw':checked_defaults(),'verifiedJobLogs':log_defaults()}
 req(h.parse(b)==want,'wrong exact INT003 one-cell manifest');return want
def expected(root,case,platform):
 req((case,platform) in KEYS,'unreviewed INT003 cell');p=proof(root);runs=list(p['rawScenarios'].values());latest=max(runs,key=lambda r:r['runId'])
 return dict(id=case,platform=platform,conclusion='passed',scope='historical-native-instrumented-functional',baselineSha=h.B,baselineTree=h.BT,policy=POLICY,runId=latest['runId'],runAttempt=1,testedSourceSha=latest['sourceSha'],testedTree=latest['sourceTree'],proofFile=FILE,proofSha256=SHA,sourceRuns=runs)
def replay_raw(read,producer):
 checked={key:raw(key,read(p['artifactId']),producer) for key,p in PINS.items()}
 req(checked==checked_defaults(),'wrong exact joined INT003 actual raw');return checked
def audit(root,get=h.old.github_get):
 verify_sources(root);producer=h.verify_producer(get,root)
 req(producer['artifact']==d.ART and producer['job']==d.JOB,'wrong exact immutable live producer')
 runs={}
 for key,p in PINS.items():
  run=p['runId'];head=p['sourceSha'];tree=p['sourceTree']
  if run not in runs:
   r=h.exact_run(get,run,head,tree,BRANCH)
   req(r['status']=='completed' and (run==OLD_RUN or r['conclusion']=='success'),'wrong exact actual run result')
   jobs=h.jobs_of(get,run);arts=h.arts_of(get,run);sid,label=SCOPE[run]
   steps=('Exact source, retained historical Tools and all three failed-only proofs','Focused integration fixture and isolation guards only (no application)') if run==NEW_RUN else ('Verify coordinated native candidate matrix and immutable frozen scope',)
   h.exact_job(jobs,sid,label,run,head,steps);runs[run]=(jobs,arts)
  jobs,arts=runs[run];scenario=key.split('/')[1];step='Verify exact coordinated Linux row and actual isolated native journey' if run==OLD_RUN else 'Actual isolated INT003 distinct missing subcheck only'
  h.exact_job(jobs,p['jobId'],f'NON-ADMISSION native WebDriver functional E2E ({scenario})',run,head,('Authenticate immutable prior raw binary and current frozen test source, no build',step,'Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
  name=f'nonadmission-frozen-native-functional-{scenario}-{run}-attempt-1'
  h.exact_artifact(get,arts,run,head,p['artifactId'],name,p['size'],p['sha256'])
 logs={key:log_replay(key,get(f'actions/jobs/{p["jobId"]}/logs')) for key,p in PINS.items()}
 req(logs==log_defaults(),'wrong joined confirmation logs')
 checked=replay_raw(lambda aid:get(f'actions/artifacts/{aid}/zip'),producer)
 return {**scope(),'verifiedRaw':checked,'verifiedJobLogs':logs}
SHA='05469625ad3ef6969090e920f1ff134ed87b42723175dbb48fdddb861a72c60e'
if __name__=='__main__':
 root=HERE.parent;p=argparse.ArgumentParser();p.add_argument('--raw-directory',type=pathlib.Path);p.add_argument('--log-directory',type=pathlib.Path);a=p.parse_args()
 if a.raw_directory:
  verify_sources(root);prod=d.producer_raw((a.raw_directory/f'{f.ARTIFACT}.zip').read_bytes());checked=replay_raw(lambda aid:(a.raw_directory/f'{aid}.zip').read_bytes(),prod)
  req(checked==proof(root)['verifiedRaw'],'raw replay differs')
  if a.log_directory:req({key:log_replay(key,(a.log_directory/f"job-{p['jobId']}.log").read_bytes()) for key,p in PINS.items()}==proof(root)['verifiedJobLogs'],'actual log replay differs')
  print(json.dumps(dict(actualRawVerified=checked,actualLogReplayed=bool(a.log_directory),liveMetadataNotRechecked=True,caseAdmitted=False),indent=2))
 else:
  result=audit(root);req(result==proof(root),'actual live INT003 raw/log replay differs');print(json.dumps(result,indent=2))
