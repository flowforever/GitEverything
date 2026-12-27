"""Independent consumer-only proof of exact preview and signed stable archives.
No fallback to latest, no product build, no baseline admission or release.
"""
import importlib.util,json,os,re,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
spec=importlib.util.spec_from_file_location('stable_transfer',HERE/'e2e-packaged-pilot-artifacts.py')
stable=importlib.util.module_from_spec(spec);spec.loader.exec_module(stable)
shared=stable.shared;api=stable.api;require=api.require;signature=stable.signature
REF='refs/heads/test/e2e-refactor-preview-v2-coexistence'
PREVIEW_REF='refs/heads/experiment/plugin-refactor-preview'
WORKFLOW='.github/workflows/e2e-regression.yml'
PREVIEW_WORKFLOW='.github/workflows/push-preview.yml'
MATRIX={'linux':'ubuntu-24.04','windows':'windows-2025'}
EXT={'linux':'.AppImage','windows':'.exe'}
EXPECTATION_PATH=ROOT/'test/e2e/packaged/refactor-preview-v2-expectation.json'
def expectation(value=None):
    # No environment override or fallback. Only populate from independent
    # authenticated final corrected source/manifest inspection, then commit.
    x=json.loads(EXPECTATION_PATH.read_bytes()) if value is None else value
    require(set(x)=={'schemaVersion','status','source','tree','parentSource','parentTree','baseSource','baseTree','changedPaths','cumulativeChangedPaths','productScope','nativeTestRoster'} and x['schemaVersion']==1 and x['status']=='reviewed-exact-v2-source','corrected V2 source expectation not populated')
    require(all(isinstance(x[k],str) and shared.HEX40.fullmatch(x[k]) for k in ('source','tree','parentSource','parentTree','baseSource','baseTree')) and x['source']!=x['parentSource'],'bad exact corrected source expectation')
    require(x['source'] not in ('9897fa824f0afb02d04f68c771cbe2fdaab40495','fe76c77c634074bcdf8a02f9f5696dbfff7122a3','bf1ed480fc45f322272dd7bf631928a5aab9a90e'),'not final corrected V2 source')
    for k in ('changedPaths','cumulativeChangedPaths'):
        paths=x[k]
        require(isinstance(paths,list) and bool(paths) and len(paths)<=300 and all(isinstance(v,str) and v and not v.startswith('/') and '..' not in Path(v).parts and '\\' not in v for v in paths) and paths==sorted(set(paths)),'wrong exact reviewed path inventory')
    scope=x['productScope'];required={'kind','reviewedUpstream','reviewedUpstreamTree','sourceSelectionSha256','reviewedPathCount','reviewedOriginalBase','reviewedCorrectionParent','restoredFrom','restoredFromTree','omittedDormantModuleCount','remoteDeclarativeAcquisition','existingProviderTransportUnchanged','passiveSessionIncluded','passiveRegistryStampIncluded','workerProvenanceIncluded','executablePluginActivation','workerIncluded','packageCoexistenceVerified','remainingNativeTestsRequired'}
    require(set(scope)==required and scope['kind']=='declarative-source-review-v2' and shared.HEX40.fullmatch(scope['reviewedUpstream']) and shared.HEX40.fullmatch(scope['reviewedUpstreamTree']) and shared.HEX64.fullmatch(scope['sourceSelectionSha256']) and positive(scope['reviewedPathCount']) and scope['reviewedOriginalBase']==x['baseSource'] and scope['reviewedCorrectionParent']==x['parentSource'] and shared.HEX40.fullmatch(scope['restoredFrom']) and shared.HEX40.fullmatch(scope['restoredFromTree']) and type(scope['omittedDormantModuleCount']) is int and scope['omittedDormantModuleCount']==4 and scope['reviewedPathCount']+6==len(x['cumulativeChangedPaths']),'wrong exact V2 scope schema')
    require(scope['remoteDeclarativeAcquisition'] is True and scope['existingProviderTransportUnchanged'] is True and scope['executablePluginActivation'] is False and scope['workerIncluded'] is False and scope['packageCoexistenceVerified'] is False and scope['passiveSessionIncluded'] is False and scope['passiveRegistryStampIncluded'] is False and scope['workerProvenanceIncluded'] is False and scope['remainingNativeTestsRequired'] is True,'unexpected V2 enabled executable/worker or trust claim')
    require(set(x['nativeTestRoster'])=={'Linux','Windows'},'missing both actual native test rosters')
    for platform,n in [('Linux',36),('Windows',33)]:
        names=x['nativeTestRoster'][platform];require(isinstance(names,list) and len(names)==n==len(set(names)) and all(re.fullmatch(r'extensions::[a-z0-9_:]+',v) and not re.search(r'passive_session::|worker_provenance::|passive_generation_grants',v) for v in names),'invalid retained native roster')
    return x
def actual_platform(variant):return 'linux' if variant=='linux-extensions' else variant
ID='io.github.flowforever.giteverything.refactor-preview'; NAME='GitEverything Refactor Preview'; BIN='giteverything-refactor-preview'

def positive(n):return type(n) is int and n>0

def version_for(run_number,attempt):
    require(positive(run_number) and positive(attempt) and attempt<=99,'bad preview version metadata')
    sequence=(run_number-1)*100+attempt
    require(sequence<99990000,'preview version out of range')
    return f"{1+sequence//10000}.{sequence//100%100}.{sequence%100}"

def pins(value,reviewed=None):
    require(set(value)=={'schemaVersion','status','preview','platforms','extensionProbe','guardReceipts'} and value['schemaVersion']==2 and value['status']=='pinned-exact-v2-platforms','exact V2 package pins not populated')
    x=expectation(reviewed);p=value['preview']
    require(set(p)=={'source','tree','run','attempt','runNumber','version'} and all(p[k]==x[k] for k in ('source','tree')) and all(positive(p[k]) for k in ('run','attempt','runNumber')) and p['version']==version_for(p['runNumber'],p['attempt']),'wrong exact V2 producer pins')
    require(p['run'] not in (52121200063,52124151802,52131886683),'old preview run is never V2')
    require(bool(value['platforms']) and set(value['platforms'])<=set(MATRIX),'at least one verified ready Linux/Windows platform required')
    require(type(value['extensionProbe']) is bool and (not value['extensionProbe'] or 'linux' in value['platforms']),'optional independent Linux extension lane requires Linux pin')
    ids=[];jobs=[]
    for osname,row in value['platforms'].items():
        require(set(row)=={'jobId','artifactId','archiveSha256','archiveBytes','installerName','installerSha256','installerBytes','manifestSha256'},'wrong platform pin schema')
        require(all(positive(row[k]) for k in ('jobId','artifactId','archiveBytes','installerBytes')) and all(shared.HEX64.fullmatch(row[k]) for k in ('archiveSha256','installerSha256','manifestSha256')),'bad artifact hashes/ids')
        require(row['artifactId'] not in (17981322172,17980639143,17986235240) and row['jobId'] not in (161166266451,161166266249,161200451796),'cannot reuse old preview receipt')
        require(Path(row['installerName']).name==row['installerName'] and '\\' not in row['installerName'] and row['installerName'].endswith(EXT[osname]),'unsafe installer name')
        require(re.search(r'GitEverything[ _-]Refactor[ _-]Preview',row['installerName'],re.I) and p['version'] in row['installerName'],'installer identity/version not exact V2')
        ids.append(row['artifactId']);jobs.append(row['jobId'])
    receipts=value['guardReceipts'];require(set(receipts)=={'frontendJobId','native'} and positive(receipts['frontendJobId']) and set(receipts['native'])==set(MATRIX),'missing exact current three quality guard receipts')
    jobs.append(receipts['frontendJobId'])
    for platform,row in receipts['native'].items():
        require(set(row)=={'jobId','artifactId','archiveBytes','archiveSha256','logBytes','logSha256'} and all(positive(row[k]) for k in ('jobId','artifactId','archiveBytes','logBytes')) and all(shared.HEX64.fullmatch(row[k]) for k in ('archiveSha256','logSha256')),'wrong exact native guard raw receipt')
        jobs.append(row['jobId']);ids.append(row['artifactId'])
    require(len(set(ids))==len(ids) and len(set(jobs))==len(jobs),'duplicate platform or guard producer IDs')
    return value

def context(platform, get=shared.github_get):
    e=os.environ
    require(e['GITHUB_ACTIONS']=='true' and e['RUNNER_ENVIRONMENT']=='github-hosted' and e['RUNNER_OS']==stable.PLATFORMS[platform],'not disposable exact host')
    require(e['GITHUB_REPOSITORY']==api.REPO and e['GITHUB_EVENT_NAME']=='workflow_dispatch' and e['GITHUB_REF']==REF and e['GITHUB_WORKFLOW_REF']==api.REPO+'/'+WORKFLOW+'@'+REF,'wrong consumer branch/workflow')
    event=json.loads(Path(e['GITHUB_EVENT_PATH']).read_bytes());require(event['repository']['id']==api.REPO_ID and event['repository']['full_name']==api.REPO and event['ref'] in (REF,REF.removeprefix('refs/heads/')) and event['inputs']=={'profile':'daily'},'wrong manual event')
    sha=e['GITHUB_SHA'];tree=shared.command('git','rev-parse','HEAD^{tree}');run=int(e['GITHUB_RUN_ID']);attempt=int(e['GITHUB_RUN_ATTEMPT'])
    require(shared.HEX40.fullmatch(sha) and sha==e['GITHUB_WORKFLOW_SHA']==shared.command('git','rev-parse','HEAD') and not shared.command('git','diff','--name-only','HEAD'),'wrong actual immutable harness source')
    c=json.loads(get(f'git/commits/{sha}'));r=json.loads(get(f'actions/runs/{run}'))
    require(c['sha']==sha and c['tree']['sha']==tree and r['id']==run and r['run_attempt']==attempt and r['repository']['id']==api.REPO_ID and r['event']=='workflow_dispatch' and r['head_branch']==REF.removeprefix('refs/heads/') and r['head_sha']==sha and r['path'].split('@')[0]==WORKFLOW,'wrong actual consumer source/run')
    ident=json.loads(shared.command('node','scripts/e2e-source-identity.mjs'))
    require(ident['sourceSha']==sha and ident['sourceTree']==tree and ident['productEquivalent'] is True,'consumer must be test-only relative to stable baseline')
    return {'source':sha,'head':sha,'tree':tree,'run':run,'attempt':attempt},ident

def preview_members(files, platform, p, row,reviewed=None):
    x=expectation(reviewed)
    require(p['source']==x['source'] and p['tree']==x['tree'],'wrong exact reviewed V2 source')
    require(len(files)==2,'unexpected preview ZIP file members')
    manifests=[name for name in files if Path(name).name=='gitdesktop-preview-build.json']
    installers=[name for name in files if Path(name).name==row['installerName']]
    require(len(manifests)==1 and len(installers)==1,'preview manifest/installer missing or duplicate')
    raw=files[manifests[0]];data=files[installers[0]]
    require(shared.digest(raw)==row['manifestSha256'] and shared.digest(data)==row['installerSha256'] and len(data)==row['installerBytes'],'preview installer/manifest pins differ')
    m=signature.offline.unique_json(raw)
    require(m['channel']=='refactor-preview' and m['commit']==p['source'] and m['runNumber']==p['runNumber'] and m['runAttempt']==p['attempt'] and m['version']==p['version'] and m['platform']==stable.PLATFORMS[actual_platform(platform)] and m['identifier']==ID and m['productName']==NAME and m['binary']==BIN and m['stableRelease'] is False and m['updaterEnabled'] is False and m['externalRegistrationsEnabled'] is False,'preview manifest wrong scope or identity')
    require(m['signing']=='unsigned','preview signing statement mismatch')
    require(m['installer']=={'filename':row['installerName'],'bytes':row['installerBytes'],'sha256':row['installerSha256']},'wrong package content attestation')
    proof=m['packageEvidence']
    require(proof['binary']==BIN+('.exe' if platform=='windows' else '') and proof['stableExecutableAbsent'] is True and proof['workerExecutableAbsent'] is True,'wrong inspected package binary or missing worker isolation')
    require(m.get('productScope')==x['productScope'] and all(type(m['productScope'][k]) is type(v) for k,v in x['productScope'].items()),'wrong exact reviewed V2 product scope')
    if platform=='windows':require(proof['installMode']=='currentUser' and proof['actualInstallNotTested'] is True,'wrong installer scope')
    return raw,data,m

def verify_v2_source(c,get,reviewed=None):
    p=expectation(reviewed);parent={'source':p['parentSource'],'tree':p['parentTree']}
    require(c['sha']==p['source'] and c['tree']['sha']==p['tree'] and [x['sha'] for x in c['parents']]==[parent['source']],'V2 parent/source/tree differs')
    base=json.loads(get(f"git/commits/{parent['source']}"))
    require(base['sha']==parent['source'] and base['tree']['sha']==parent['tree'],'wrong previous exact preview parent')
    comparison=json.loads(get(f"compare/{parent['source']}...{p['source']}"))
    require(comparison['status']=='ahead' and comparison['ahead_by']==1 and comparison['behind_by']==0 and [x['sha'] for x in comparison['commits']]==[p['source']] and comparison['base_commit']['sha']==parent['source'] and comparison['merge_base_commit']['sha']==parent['source'],'V2 exact ancestry differs')
    paths=p['changedPaths']
    require(len(comparison['files'])==len(paths) and sorted(f['filename'] for f in comparison['files'])==paths,'unexpected V2 scope delta')
    base=json.loads(get(f"git/commits/{p['baseSource']}"));require(base['sha']==p['baseSource'] and base['tree']['sha']==p['baseTree'] and [x['sha'] for x in json.loads(get(f"git/commits/{p['parentSource']}"))['parents']]==[p['baseSource']],'wrong cumulative original base')
    comp=json.loads(get(f"compare/{p['baseSource']}...{p['source']}"));require(comp['status']=='ahead' and comp['ahead_by']==2 and comp['behind_by']==0 and [x['sha'] for x in comp['commits']]==[p['parentSource'],p['source']] and comp['base_commit']['sha']==p['baseSource'] and comp['merge_base_commit']['sha']==p['baseSource'] and sorted(f['filename'] for f in comp['files'])==p['cumulativeChangedPaths'],'wrong exact cumulative source delta')

def verify_native_log(raw,platform,reviewed=None):
    roster=expectation(reviewed)['nativeTestRoster'][stable.PLATFORMS[platform]]
    n=len(roster);lines=raw.decode('utf8').replace('\r\n','\n').split('\n')
    require([line for line in lines if re.fullmatch(r'running \d+ tests',line)]==[f'running {n} tests'],'wrong actual native test run count')
    rows=[line for line in lines if line.startswith('test extensions::')]
    matches=[re.fullmatch(r'test (extensions::[a-z0-9_:]+) \.\.\. ok',line) for line in rows]
    require(len(matches)==n and all(matches) and sorted(x.group(1) for x in matches)==sorted(roster),'missing, duplicate, changed or failed actual native test name')
    summaries=[line for line in lines if line.startswith('test result:')]
    require(len(summaries)==1 and re.match(rf'^test result: ok\. {n} passed; 0 failed; 0 ignored; 0 measured; [0-9]+ filtered out;',summaries[0]),'wrong actual native result summary')
    return {'platform':platform,'passed':n,'failed':0,'ignored':0,'roster':roster}

def fetch_native_guards(pin,ctx,jobs,arts,get):
    proof={}
    for platform,runner in MATRIX.items():
        row=pin['guardReceipts']['native'][platform]
        name=f'Refactor preview native registry and package tests ({runner})'
        job=api.validate_job(api.exact_one(jobs,name,'native quality guard'),name,ctx)
        require(job['jobId']==row['jobId'],'wrong exact native guard job pin')
        label=f"Refactor-Preview-Native-Guards-{runner}-{ctx['source']}-attempt-{ctx['attempt']}"
        info=api.validate_artifact(api.exact_one(arts,label,'native quality log'),label,ctx)
        require(info=={'artifactId':row['artifactId'],'name':label,'sha256':row['archiveSha256'],'metadataSize':row['archiveBytes']},'wrong exact native raw archive pin')
        fetched,files=shared.fetch(label,ctx,arts,get=get,limit=16*1024*1024,exact_files={'refactor-preview-native-tests.log'},job=job)
        require(fetched==info,'different native guard archive detail')
        raw=files['refactor-preview-native-tests.log']
        require(len(raw)==row['logBytes'] and shared.digest(raw)==row['logSha256'],'native raw log bytes differ')
        proof[platform]={**job,**info,'logSha256':row['logSha256'],'logBytes':len(raw),'result':verify_native_log(raw,platform)}
    return proof

def fetch_preview(platform,pin,get=shared.github_get):
    require(platform in pin['platforms'],'requested platform has no verified ready pin')
    p=pin['preview'];row=pin['platforms'][platform];ctx={'source':p['source'],'head':p['source'],'run':p['run'],'attempt':p['attempt']}
    r=json.loads(get(f"actions/runs/{p['run']}"));c=json.loads(get(f"git/commits/{p['source']}"))
    require(r['id']==p['run'] and r['run_attempt']==p['attempt'] and r['run_number']==p['runNumber'] and r['repository']['id']==api.REPO_ID and r['event']=='workflow_dispatch' and r['head_branch']==PREVIEW_REF.removeprefix('refs/heads/') and r['head_sha']==p['source'] and r['path'].split('@')[0]==PREVIEW_WORKFLOW,'foreign preview producer run')
    verify_v2_source(c,get)
    jobs=shared.job_list(ctx,get);name=f'Preview installer ({MATRIX[platform]})';job=api.validate_job(api.exact_one(jobs,name,'producer'),name,ctx)
    require(job['jobId']==row['jobId'],'wrong producer job pin')
    guard='Refactor preview SDK, Extensions and Harness guards (no app package)'
    guardctx=ctx
    guardjobs=jobs
    guardproof=api.validate_job(api.exact_one(guardjobs,guard,'preview quality guard'),guard,guardctx)
    require(guardproof['jobId']==pin['guardReceipts']['frontendJobId'],'wrong exact current frontend guard pin')
    label=f"GitEverything-Refactor-Preview-{p['version']}-{MATRIX[platform]}"
    arts=api.listed(get,f"actions/runs/{p['run']}/artifacts",'artifacts')
    native=fetch_native_guards(pin,ctx,jobs,arts,get)
    listed=api.validate_artifact(api.exact_one(arts,label,'preview artifact'),label,ctx)
    require(listed=={'artifactId':row['artifactId'],'name':label,'sha256':row['archiveSha256'],'metadataSize':row['archiveBytes']},'wrong raw preview artifact pin')
    info,files=shared.fetch(label,ctx,arts,get=get,limit=shared.MAX_BUILD,job=job)
    require(info==listed,'different preview artifact detail')
    raw,data,m=preview_members(files,platform,p,row)
    return raw,data,{'producer':{**job,**info},'productSource':p,'qualityGuard':guardproof,'qualityGuardSource':guardctx,'nativeQualityGuards':native,'manifest':m,'manifestSha256':row['manifestSha256']}

def fetch_stable(platform,ctx,ident,get=shared.github_get):
    prior=stable.PRIOR_CONTEXT
    stable.dispatch.validate_dispatch_run(json.loads(get(f"actions/runs/{prior['run']}")),json.loads(get(f"git/commits/{prior['source']}")),prior,stable.PRIOR_TREE)
    name=stable.job_name(platform);job=api.validate_job(api.exact_one(shared.job_list(prior,get),name,'stable producer'),name,prior)
    arts=api.listed(get,f"actions/runs/{prior['run']}/artifacts",'artifacts');label=stable.artifact_name(platform,prior)
    info,files=shared.fetch(label,prior,arts,get=get,limit=shared.MAX_BUILD,job=job)
    m=stable.verify_prior_manifest(files,platform,job,info,ident)
    root=Path(os.environ['GE_PACKAGED_DIR']);out=Path(os.environ['GE_E2E_OUTPUT_DIR']);root.mkdir(mode=0o700)
    for n in stable.expected_names(platform)-stable.METADATA:
        q=root/n;q.parent.mkdir(exist_ok=True);q.write_bytes(files[n]);require(shared.filehash(q)==m['files'][n]['sha256'],'stable staged file differs')
    (out/'download.json').write_bytes(files['download.json']);shared.jsonwrite(out/'source-identity.json',ident)
    target,proof=signature.verify_existing(platform,os.environ);signature.write_proof(target,proof)
    stable.validate_proof(platform,proof,ctx,ctx['tree'])
    return {'producer':{**job,**info},'source':prior,'tree':stable.PRIOR_TREE,'proofSha256':shared.filehash(out/'updater-signature-verification.json'),'signedStableVersion':'0.15.111'}

def stage(platform):
    variant=platform;platform=actual_platform(variant)
    require(platform in MATRIX,'only exact V2 Linux/Windows variants')
    ctx,ident=context(platform);p=pins(json.loads((ROOT/'test/e2e/packaged/refactor-coexistence-pins.json').read_bytes()))
    require(platform in p['platforms'] and (variant!='linux-extensions' or p['extensionProbe']),'requested V2 platform/probe not selected')
    require(ctx['run'] not in (p['preview']['run'],stable.PRIOR_CONTEXT['run']),'consumer must be distinct actual run')
    temp=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);out=Path(os.environ['GE_E2E_OUTPUT_DIR']).resolve(strict=True);root=Path(os.environ['GE_PACKAGED_DIR']);preview=Path(os.environ['GE_PREVIEW_DIR'])
    require(out==temp/f'ge-packaged-{platform}-evidence' and not list(out.iterdir()) and root==temp/'ge-packaged-input' and preview==temp/'ge-preview-input' and not root.exists() and not preview.exists(),'fresh exact staging roots required')
    raw,data,pp=fetch_preview(platform,p);preview.mkdir(mode=0o700);file=preview/pp['manifest']['installer']['filename'];file.write_bytes(data);require(shared.filehash(file)==pp['manifest']['installer']['sha256'],'staged preview bytes differ');(preview/'gitdesktop-preview-build.json').write_bytes(raw)
    stable_proof=fetch_stable(platform,ctx,ident)
    shared.jsonwrite(out/'coexistence-input-provenance.json',{'schemaVersion':2,'scope':'non-admission signed stable + unsigned independent declarative preview V2','consumer':ctx,'platform':platform,'variant':variant,'preview':pp,'stable':stable_proof,'packageBuildExecuted':False,'caseResultsReused':False})

def ready_matrix():
    e=os.environ
    require(e['GITHUB_ACTIONS']=='true' and e['RUNNER_ENVIRONMENT']=='github-hosted' and e['GITHUB_REPOSITORY']==api.REPO and e['GITHUB_EVENT_NAME']=='workflow_dispatch' and e['GITHUB_REF']==REF and e['GITHUB_WORKFLOW_REF']==api.REPO+'/'+WORKFLOW+'@'+REF,'wrong ready matrix dispatch')
    event=json.loads(Path(e['GITHUB_EVENT_PATH']).read_bytes());require(event['repository']['id']==api.REPO_ID and event['repository']['full_name']==api.REPO and event['ref'] in (REF,REF.removeprefix('refs/heads/')) and event['inputs']=={'profile':'daily'},'wrong exact matrix event')
    require(e['GITHUB_SHA']==e['GITHUB_WORKFLOW_SHA']==shared.command('git','rev-parse','HEAD') and not shared.command('git','diff','--name-only','HEAD'),'wrong matrix checkout')
    p=pins(json.loads((ROOT/'test/e2e/packaged/refactor-coexistence-pins.json').read_bytes()))
    rows=[{'platform':n,'runner':MATRIX[n],'variant':n,'extensionProbe':'0'} for n in sorted(p['platforms'])]
    if p['extensionProbe']:rows.append({'platform':'linux','runner':MATRIX['linux'],'variant':'linux-extensions','extensionProbe':'1'})
    print('matrix='+json.dumps({'include':rows},separators=(',',':')))
    print('notReady='+','.join(sorted((set(MATRIX)-set(p['platforms']))|{'macos-arm64','macos-x86_64'})))

if __name__=='__main__':
    if sys.argv[1]=='matrix':ready_matrix()
    else:stage(sys.argv[1])
