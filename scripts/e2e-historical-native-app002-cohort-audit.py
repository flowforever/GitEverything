"""Exact whole APP002 frozen native historical cohort, no signed/current admission.
Replay reviewed pure assertions from the pinned original source, not current product.
"""
import argparse,hashlib,importlib.util,io,json,os,pathlib,runpy,subprocess,tarfile,tempfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('app002_scope',HERE/'e2e-historical-scope-audit.py');h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
spec=importlib.util.spec_from_file_location('app002_desktop',HERE/'e2e-historical-desktop-audit.py');d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
req=h.req
FILE='test/e2e/catalog/historical-native-app002-cohort-proof.json'
POLICY='native-frozen-app002-three-platform-v1'
BRANCH='test/e2e-native-functional-frozen'
LHEAD='8293521f41191dad54faecc152bf8aa1d4967093';LTREE='61ed97825fc8ce1e0a90ad80a434b1101210e5f9'
WHEAD='794a41df26bed1a8e1751e2a702c7245c4ec8e9b';WTREE='17a9016adfee187b75c2ca9f795a109f6a41d499'
SOURCES={LHEAD:LTREE,WHEAD:WTREE,h.frozen.PRIOR['head']:h.frozen.TREE,'edf4e6300d27e44cb114235b9b1c8c244c596a01':'6241a5b773eac06eed6c8af057de7a0e91a7e32b'}
SCENARIOS={'linux':['app-legacy-profile','app-settings-damage','app-optional-missing','app-optional-empty','app-optional-mixed','profile-restart'],'macos':['missing','empty','mixed','damage'],'windows':['missing','empty','mixed','damage']}
KEYS={('GE-APP-002',p) for p in SCENARIOS}

def proof(root):
 b=(root/FILE).read_bytes();req(h.sha(b)==SHA,'fixed cohort manifest digest');v=h.parse(b)
 req(v['policy']==POLICY and v['baseline']=={'sha':h.B,'tree':h.BT} and v['repository']==h.REPO and v['repositoryId']==h.REPO_ID and v['caseAdmitted'] is False and v['canonicalAdmissionChanged'] is False and v['canonicalNativeDenominator']==96,'exact APP002 proof identity')
 req(v['eligible']==[{'caseId':'GE-APP-002','layer':'native','platform':p,'scenarios':[p+'/'+s for s in rows]} for p,rows in SCENARIOS.items()] and set(v['rawScenarios'])=={p+'/'+s for p,rows in SCENARIOS.items() for s in rows},'whole APP002 cohort modes')
 return v

def expected(root,case,platform):
 req((case,platform) in KEYS,'unknown CELL');v=proof(root);runs=[v['rawScenarios'][platform+'/'+s] for s in SCENARIOS[platform]];x=max(runs,key=lambda q:q['runId'])
 return dict(id=case,platform=platform,conclusion='passed',scope='historical-native-instrumented-functional',baselineSha=h.B,baselineTree=h.BT,policy=POLICY,runId=x['runId'],runAttempt=1,testedSourceSha=x['sourceSha'],testedTree=x['sourceTree'],proofFile=FILE,proofSha256=SHA,sourceRuns=runs)

def source(root,head,tree):
 # Existing historical test-only policy plus one prior exact read-only Finder probe.
 req(SOURCES[head]==tree and h.git(root,'rev-parse',head+'^{tree}').decode().strip()==tree and h.git(root,'rev-parse',h.B+'^{tree}').decode().strip()==h.BT,'exact historical tree')
 import re
 extra='scripts/e2e-native-file-manager-macos.swift';paths=h.git(root,'diff','--name-only','--no-renames','-z',h.BT,tree).decode().split('\0')
 req(all(not p or any(re.fullmatch(q,p) for q in h.SAFE) or p==extra for p in paths),'scope outside reviewed historical test-only paths')
 if extra in paths:req(h.git(root,'rev-parse',head+':'+extra).decode().strip()=='1a0035e3e2b50ebba85d6288ab05272af3add45b','foreign Finder helper')

def materialize(root,head,folder):
 # Only exact known historical tree is extracted, no remote scripts or app execution.
 req(head in (LHEAD,WHEAD),'unexpected replay source');archive=h.git(root,'archive','--format=tar',head,'scripts','test/e2e/native','src-tauri/Cargo.lock','src-tauri/Cargo.toml','src-tauri/src/lib.rs','src-tauri/capabilities/default.json')
 with tarfile.open(fileobj=io.BytesIO(archive)) as t:
  req(all(x.isfile() or x.isdir() for x in t.getmembers()),'unexpected source member type');t.extractall(folder,filter='data')
 return folder/'scripts'

def png(z,n):h.signed.q.png(z,n)
def linux_raw(z,name,p,mods):
 j=lambda n:h.parse(z.read(n));r=j('native-case-evidence.json');q=j('frozen-build-frozen-provenance.json');ctx=q['currentTest'];proc=j('shadow-process-summary.json');driver=j('shadow-driver-summary.json');cleanup=j('shadow-cleanup.json');n=j('network-isolation.json')
 req(ctx==dict(run=p['runId'],attempt=1,source=LHEAD,tree=LTREE,sourceIdentity=h.ident(LHEAD,LTREE),scenario=name) and r['sourceSha']==LHEAD and r['sourceTree']==LTREE and r['sourceIdentity']==ctx['sourceIdentity'] and r['scenario']==name and r['platform']=='linux' and r['layer']=='native' and str(r['githubRunId'])==str(p['runId']) and r['outcome']=='subchecks-passed','wrong actual Linux report')
 req(q['historicalBuild']==mods['producer'] and q['caseResultsReused'] is False and q['signedReleaseClaim'] is False and q['currentBuildByteEquivalenceClaim'] is False and h.sha(z.read('frozen-build-manifest.json'))==mods['producer']['manifestSha256'],'wrong original immutable producer')
 req(proc['allExited'] is True and proc['binaryUnchanged'] is True and proc['sha256']==mods['producer']['binarySha256'] and driver=={'driverSha256':mods['producer']['driverSha256']} and cleanup=={'removedExactFixture':True,'childExitCode':0},'wrong actual cleanup')
 req(n['sourceSha']==LHEAD and n['scenario']==name and str(n['githubRunId'])==str(p['runId']) and n['fixtureRoot']==proc['fixtureRoot'] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'] and n['childExitCode']==0 and n['result']=='passed' and all(n[k] is True for k in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','loopbackOnly','noNonLoopbackRoutes')) and all(n[k]['nonLoopbackRoutes']==0 and n[k]['defaultRoute'] is False for k in ('networkBefore','networkAfter')),'wrong private Linux namespace')
 checks=[x for x in r['checks'] if x['id']=='GE-APP-002'];legacy=dict(id='GE-APP-002',name='actual old private profile startup retains registered repo, alias, watched links and optional damaged bytes',details=dict(partial=True,legacyProfile=True,visibleAlias='Legacy Fixture Alias',damagedOptionalStorePreserved=True),result='passed')
 if name.startswith('app-optional-'):
  mods['optional']['validate_raw'](ctx,r,q,j('native-optional-seed.json'),j('native-optional-result.json'),proc,driver,cleanup);png(z,'native-optional-legacy-owner.png');
  if name.endswith('mixed'):
   png(z,'native-optional-remembered-sibling.png');png(z,'native-optional-sibling-open.png')
 elif name=='app-settings-damage':
  req(legacy in checks,'legacy marker before forced damaged settings');mods['damage']['validate_raw'](ctx,r,q,j('native-settings-damage-receipt.json'),proc,driver,cleanup,j('native-settings-damage-state-observations.json'))
  for x in ('native-legacy-repository-preserved','native-settings-damage-refused','native-settings-damage-retry'):png(z,x+'.png')
 elif name=='app-legacy-profile':
  req(checks==[legacy] and len(proc['launches'])==1,'missing retained legacy profile assertions');png(z,'native-legacy-repository-preserved.png')
 else:
  req(checks==[dict(id='GE-APP-002',name='native profile restart preserves real persisted layout zoom and checkout registration',details=dict(sameNativeProfile=True,newProcess=True,compact=True,zoom=0.9,screenshots=['native-profile-before-restart.png','native-profile-restarted-settings.png']),result='passed')],'wrong restart persistence')
  reopen=[x for x in r['checks'] if x['id']=='GE-APP-001' and x['name']=='real Linux app quit and fresh native process reopens exact durable checkout without duplicate tabs'];req(len(reopen)==1 and reopen[0]['result']=='passed','wrong exact reopen marker');v=reopen[0]['details'];req(all(v[k] is True for k in ('oldSessionRetired','exactRecent','userReopened')) and len(proc['launches'])==2 and v['oldProcess']['pid']!=v['newProcess']['pid'] and [{k:str(x[k]) for k in ('pid','start')} for x in proc['launches']]==[{k:str(v[x][k]) for k in ('pid','start')} for x in ('oldProcess','newProcess')],'wrong retired/reopened native process')
  for x in ('native-profile-before-restart','native-profile-restarted-settings','native-profile-restarted-repositories','native-profile-reopened-checkout'):png(z,x+'.png')
 return proc['fixtureRoot']

def desktop_raw(z,p,mode,pin,mods,producer):
 j=lambda n:h.parse(z.read(n));r,q,s,v,c,k=(j(n) for n in ('native-case-evidence.json','frozen-desktop-provenance.json','desktop-profile-seed.json','desktop-profile-result.json','desktop-profile-cleanup.json','frozen-desktop-reuse-pin.json'));ctx=q['currentTest'];req(ctx['run']==pin['runId'] and ctx['attempt']==1 and ctx['source']==pin['sourceSha'] and ctx['tree']==pin['sourceTree'] and ctx['sourceIdentity']==h.ident(pin['sourceSha'],pin['sourceTree']) and q['historicalBuild']==producer,'wrong exact desktop context/producer')
 req(h.sha(z.read('frozen-desktop-manifest.json'))==producer['manifestSha256'],'exact raw manifest bytes'); root,pid=mods['validate'](ctx,p,mode,r,q,s,v,c,k)
 for image in ['desktop-profile-legacy-owner.png']+(['desktop-profile-sibling-hint.png','desktop-profile-sibling-open.png'] if mode=='mixed' else ['desktop-profile-damage-refused.png','desktop-profile-damage-retry.png'] if mode=='damage' else []):png(z,image)
 if mode=='damage':mods['damage']['validate_observations'](j('desktop-profile-damage-states.json'))
 if p=='windows':
  raw=z.read('seed-profile-v1.json');mods['seed']['validate_seed'](ctx,mode,h.parse(raw),s,j('native-seed-guard-receipt.json'),raw,z.read('guard-positive-err.log'),z.read('guard-negative-err.log'),z.read('app-err.log'));wk=r['runtime']['webview2']
 else:
  import re
  wk=z.read('test-webview-id.txt').decode().strip();req(re.fullmatch('[a-f0-9]{32}',wk) is not None and ('GE_NATIVE_WEBVIEW_ID_APPLIED='+wk).encode() in z.read('app-seeded.log') and ('GE_NATIVE_RUNTIME_PROFILE_APPLIED='+s['profile']).encode() in z.read('app-seeded.log'),'actual Mac WKWebView private identity')
 return root,pid,wk

def producer_raw(raw,p,pin):
 a=pin['artifact'];withlimit=256*1024*1024
 with h.open_zip(raw,a['metadataSize'],a['sha256'],withlimit) as z:
  r=h.parse(z.read('manifest.json'));req(h.sha(z.read('manifest.json'))==pin['manifestSha256'],'exact original manifest')
  req(set(z.namelist())==set(r['files'])|{'manifest.json'},'exact producer roster')
  for n,row in r['files'].items():
   b=z.read(n);req(row=={'sha256':h.sha(b),'size':len(b)},'exact producer member '+n)
  binary='gitdesktop.exe' if p=='windows' else 'gitdesktop';req(r['files'][binary]['sha256']==pin['binarySha256'],'exact producer binary')
  if p=='linux':req(r['files']['tauri-driver']['sha256']==pin['driverSha256'] and r['context']==pin['context'] and r['tree']==pin['tree'] and r['builderJobId']==pin['job']['jobId'],'exact producer driver/context')
  else:
   c=pin['producer'];req(r['producer']=={**c,'sourceIdentity':h.ident(c['source'],c['tree'])} and r['builderJobId']==pin['job']['jobId'] and r['platform']==p and r['scope']=='immutable-frozen-desktop-webdriver-functional-only','exact desktop producer context');i=h.parse(z.read('test-instrumentation.json'));req(i['instrumented'] is True and i['existingPackageIdentitiesUnchanged'] is True and i['sourceSha']==c['source'] and i['sourceTree']==c['tree'] and i['patchSha256']==r['files']['test-instrumentation.patch']['sha256'],'exact instrumented producer metadata')
  if p=='windows':req(r['overlay']['src-tauri/src/lib.rs']=='a85bf0996c041ce32caf6f52516239a99a2e07919774fa77b1fd05222063c093','exact historical seeded overlay (cp1252 superscript literals)')
  return r

def replay(root,p,read):
 # All raw ZIP bytes are fixed by archive SHA; original reviewed pure check modules
 # are materialized from exact immutable test-only source (never execute product).
 for head,tree in SOURCES.items():source(root,head,tree)
 for head,files in p['assertionSourceBlobs'].items():
  for path,blob in files.items():req(h.git(root,'rev-parse',head+':'+path).decode().strip()==blob,'exact assertion source '+path)
 for platform,pin in p['rawProducers'].items():producer_raw(read(pin['artifact']['artifactId']),platform,pin)
 checked={};identities={}
 with tempfile.TemporaryDirectory(prefix='app002-exact-source-') as temp:
  base=pathlib.Path(temp);ls=materialize(root,LHEAD,base/'original');ws=materialize(root,WHEAD,base/'seeded');lm={'optional':runpy.run_path(str(ls/'e2e-native-app-optional-scope.py')),'damage':runpy.run_path(str(ls/'e2e-native-app-settings-damage-scope.py')),'producer':p['rawProducers']['linux']};mac=runpy.run_path(str(ls/'e2e-native-desktop-app-profile-scope.py'));winseed=runpy.run_path(str(ws/'e2e-native-windows-seeded-raw.py'));win={**winseed['old'],'seed':winseed}
  for platform,rows in SCENARIOS.items():
   identities[platform]=[]
   for mode in rows:
    key=platform+'/'+mode;pin=p['rawScenarios'][key]
    with h.open_zip(read(pin['artifactId']),pin['size'],pin['sha256']) as z:
     val=linux_raw(z,mode,pin,lm) if platform=='linux' else desktop_raw(z,platform,mode,pin,mac if platform=='macos' else win,p['rawProducers'][platform]);identities[platform].append(val)
    checked[key]={'artifactId':pin['artifactId'],'archiveSha256':pin['sha256'],'rawVerified':True}
 req(len(set(identities['linux']))==6,'reused Linux fixture root')
 for platform in ('macos','windows'):req(all(len({x[i] for x in identities[platform]})==4 for i in range(3)),'reused native desktop root/PID/WebView')
 req(checked==p['verifiedRaw'],'exact checked cohort');return p

def audit(root,get=h.old.github_get):
 p=proof(root);linux=h.verify_producer(get,root);req(linux['job']==p['rawProducers']['linux']['job'] and linux['artifact']==p['rawProducers']['linux']['artifact'],'wrong original Linux authenticated producer')
 cache={}
 def read(a):
  if a not in cache:cache[a]=get(f'actions/artifacts/{a}/zip')
  return cache[a]
 for platform in ('macos','windows'):
  pin=p['rawProducers'][platform];c=pin['producer'];a=pin['artifact'];j=pin['job'];h.exact_run(get,c['run'],c['source'],c['tree'],BRANCH);actual=h.exact_job(h.jobs_of(get,c['run']),j['jobId'],j['name'],c['run'],c['source']);req(h.api.validate_job(actual,j['name'],{**c,'head':c['source']})==j,'exact original producer job');h.exact_artifact(get,h.arts_of(get,c['run']),c['run'],c['source'],a['artifactId'],a['name'],a['metadataSize'],a['sha256']);h.upload_log(get,j['jobId'],a['name'],a['sha256'],a['artifactId'])
 for run,head,tree,sid in ((52445287496,LHEAD,LTREE,162237986589),(52203975449,WHEAD,WTREE,161432076387)):
  h.exact_run(get,run,head,tree,BRANCH);jobs=h.jobs_of(get,run);arts=h.arts_of(get,run);j=[x for x in jobs if x['id']==sid];req(len(j)==1 and j[0]['conclusion']=='success' and j[0]['head_sha']==head and j[0]['status']=='completed','exact original successful scope gate')
  for key,pin in p['rawScenarios'].items():
   if pin['runId']!=run:continue
   platform,mode=key.split('/');jid=pin['jobId'];js=[x for x in jobs if x['id']==jid];req(len(js)==1,'exact job ID')
   if platform=='linux':name=f'NON-ADMISSION native WebDriver functional E2E ({mode})';artifact=f'nonadmission-frozen-native-functional-{mode}-{run}-attempt-1';steps=('Authenticate immutable prior raw binary and current frozen test source, no build','Verify exact coordinated Linux row and actual isolated native journey')
   elif platform=='macos':name='NON-ADMISSION native WebDriver functional E2E (macos / desktop-app-profile-batch)';artifact=f'nonadmission-frozen-desktop-functional-macos-desktop-app-profile-batch-{mode}-{run}-attempt-1';steps=('Independently authenticate exact current or pinned historical raw build artifact','Actual immutable native WebDriver application in fresh private profile')
   else:name=f'NON-ADMISSION frozen Windows seeded-profile consumer ({mode})';artifact=f'nonadmission-frozen-windows-seeded-{mode}-{run}-attempt-1';steps=('Authenticate exact same-run seeded producer raw artifact','Actual compiled guard positive and negative then exact native legacy profile')
   h.exact_job(js,jid,name,run,head,steps+('Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',));h.exact_artifact(get,arts,run,head,pin['artifactId'],artifact,pin['size'],pin['sha256']);h.upload_log(get,jid,artifact,pin['sha256'],pin['artifactId'])
 return replay(root,p,read)
SHA='bc37e0f18d4e2738976079c4b6e8d1f995782c0c35fed3beeb4cd8a7873ed335'
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--verify-manifest',action='store_true');parser.add_argument('--raw-directory',type=pathlib.Path);a=parser.parse_args();root=HERE.parent
 result=replay(root,proof(root),lambda i:(a.raw_directory/f'{i}.zip').read_bytes()) if a.raw_directory else audit(root)
 req(result==proof(root),'raw replay differs');print(json.dumps(result,indent=2))
