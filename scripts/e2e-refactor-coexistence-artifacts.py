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
REF='refs/heads/test/e2e-refactor-preview-windows-diagnostic'
PREVIEW_REF='refs/heads/experiment/plugin-refactor-preview'
WORKFLOW='.github/workflows/e2e-regression.yml'
PREVIEW_WORKFLOW='.github/workflows/push-preview.yml'
MATRIX={'linux':'ubuntu-24.04','windows':'windows-2025','macos':'macos-26-intel','macos-arm64':'macos-15','macos-x86_64':'macos-26-intel'}
MAC_NATIVE={'macos-arm64':'arm64','macos-x86_64':'x86_64'}
EXT={'linux':'.AppImage','windows':'.exe','macos':'.dmg',**{k:'.dmg' for k in MAC_NATIVE}}
def actual_platform(variant):return 'macos' if variant in MAC_NATIVE else variant
EXPECTED_PREVIEW={'source':'9897fa824f0afb02d04f68c771cbe2fdaab40495','tree':'990ffc29eb2594bcbea3e626192eef27d605132e','run':52121200063,'attempt':1}
EXPECTED_MAC_RETRY={'source':'e8212a386cb8007a7fd203c4874f24c0ef602f55','tree':'0dc05a70884ef558ee8a57e61441144515ad242b','run':52124151802,'attempt':1,'runNumber':230}
EXPECTED_MAC_NATIVE={'source':'fe76c77c634074bcdf8a02f9f5696dbfff7122a3','tree':'27c73ab89e8f7d8ab4f34b1ff128adcd8a453ceb','run':52131886683,'attempt':1,'runNumber':233}
ID='io.github.flowforever.giteverything.refactor-preview'; NAME='GitEverything Refactor Preview'; BIN='giteverything-refactor-preview'

def positive(n):return type(n) is int and n>0

def pins(value):
    require(set(value)=={'schemaVersion','status','preview','platforms'} and value['schemaVersion']==1 and value['status']=='pinned-exact-ready-platforms','preview package pins not populated')
    p=value['preview'];require(set(p)=={'source','tree','run','attempt','runNumber','version'} and shared.HEX40.fullmatch(p['source']) and shared.HEX40.fullmatch(p['tree']) and all(positive(p[k]) for k in ('run','attempt','runNumber')) and re.fullmatch(r'\d+\.\d+\.\d+',p['version']),'bad exact producer pins')
    old=all(p[k]==v for k,v in EXPECTED_PREVIEW.items())
    mac=all(p[k]==v for k,v in EXPECTED_MAC_RETRY.items())
    native=EXPECTED_MAC_NATIVE is not None and all(p[k]==v for k,v in EXPECTED_MAC_NATIVE.items())
    require(old or mac or native,'not the exact authorized preview build')
    require((old and set(value['platforms'])<={'linux','windows'}) or (mac and set(value['platforms'])=={'macos'}) or (native and set(value['platforms'])<=set(MAC_NATIVE)),'Mac retry must use separate exact producer and no other platform')
    require(bool(value['platforms']) and set(value['platforms'])<=set(MATRIX),'at least one verified ready platform required; never infer omitted platforms')
    ids=[];jobs=[]
    for osname,row in value['platforms'].items():
        require(set(row)=={'jobId','artifactId','archiveSha256','archiveBytes','installerName','installerSha256','installerBytes','manifestSha256'},'wrong platform pin schema')
        require(all(positive(row[k]) for k in ('jobId','artifactId','archiveBytes','installerBytes')) and all(shared.HEX64.fullmatch(row[k]) for k in ('archiveSha256','installerSha256','manifestSha256')),'bad artifact hashes/ids')
        require(Path(row['installerName']).name==row['installerName'] and '\\' not in row['installerName'] and row['installerName'].endswith(EXT[osname]),'unsafe installer name')
        require(re.search(r'GitEverything[ _-]Refactor[ _-]Preview',row['installerName'],re.I),'installer identity not preview')
        ids.append(row['artifactId']);jobs.append(row['jobId'])
    require(len(set(ids))==len(ids) and len(set(jobs))==len(jobs),'duplicate platform producer IDs')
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

def preview_members(files, platform, p, row):
    require(len(files)==2,'unexpected preview ZIP file members')
    manifests=[name for name in files if Path(name).name=='gitdesktop-preview-build.json']
    installers=[name for name in files if Path(name).name==row['installerName']]
    require(len(manifests)==1 and len(installers)==1,'preview manifest/installer missing or duplicate')
    raw=files[manifests[0]];data=files[installers[0]]
    require(shared.digest(raw)==row['manifestSha256'] and shared.digest(data)==row['installerSha256'] and len(data)==row['installerBytes'],'preview installer/manifest pins differ')
    m=signature.offline.unique_json(raw)
    require(m['channel']=='refactor-preview' and m['commit']==p['source'] and m['runNumber']==p['runNumber'] and m['runAttempt']==p['attempt'] and m['version']==p['version'] and m['platform']==stable.PLATFORMS[actual_platform(platform)] and m['identifier']==ID and m['productName']==NAME and m['binary']==BIN and m['stableRelease'] is False and m['updaterEnabled'] is False and m['externalRegistrationsEnabled'] is False,'preview manifest wrong scope or identity')
    require(m['signing']==('ad-hoc-not-notarized' if actual_platform(platform)=='macos' else 'unsigned'),'preview signing statement mismatch')
    require(m['installer']=={'filename':row['installerName'],'bytes':row['installerBytes'],'sha256':row['installerSha256']},'wrong package content attestation')
    proof=m['packageEvidence'];require(proof['binary']==BIN+('.exe' if platform=='windows' else ''),'wrong inspected package binary')
    if platform in MAC_NATIVE:
        arch=MAC_NATIVE[platform]
        require(proof['identifier']==ID and proof['architectures']==[arch] and proof['finderService'] is False and proof['architectureScope']=='single-native' and proof['nativeRunnerArchitecture']==arch and proof['adHocSignatureIntegrityVerified'] is True,'missing exact single-architecture DMG isolation proof')
    elif platform=='macos':require(proof['identifier']==ID and proof['architectures']==['arm64','x86_64'] and proof['finderService'] is False,'missing DMG isolation proof')
    else:require(proof['stableExecutableAbsent'] is True,'missing executable isolation proof')
    if platform=='windows':require(proof['installMode']=='currentUser','wrong installer scope')
    return raw,data,m

def verify_mac_retry_source(c,get):
    # New workflow-only revision, old successful product-quality job remains
    # valid only after independently proving the exact one-file ancestry.
    old=EXPECTED_PREVIEW;new=EXPECTED_MAC_RETRY
    require(c['sha']==new['source'] and c['tree']['sha']==new['tree'] and [x['sha'] for x in c['parents']]==[old['source']],'Mac retry parent or tree differs')
    base=json.loads(get(f"git/commits/{old['source']}"))
    require(base['sha']==old['source'] and base['tree']['sha']==old['tree'],'old exact product tree differs')
    comparison=json.loads(get(f"compare/{old['source']}...{new['source']}"))
    require(comparison['status']=='ahead' and comparison['ahead_by']==1 and comparison['behind_by']==0 and [x['sha'] for x in comparison['commits']]==[new['source']] and comparison['base_commit']['sha']==old['source'] and comparison['merge_base_commit']['sha']==old['source'],'Mac retry ancestry comparison differs')
    files=comparison['files']
    require(len(files)==1 and files[0]['filename']==PREVIEW_WORKFLOW and files[0]['status']=='modified','Mac retry is not exact workflow-only change')
    prior={'source':old['source'],'head':old['source'],'run':old['run'],'attempt':old['attempt']}
    run=json.loads(get(f"actions/runs/{old['run']}"))
    require(run['id']==old['run'] and run['run_attempt']==old['attempt'] and run['repository']['id']==api.REPO_ID and run['head_sha']==old['source'] and run['event']=='workflow_dispatch' and run['head_branch']==PREVIEW_REF.removeprefix('refs/heads/') and run['path'].split('@')[0]==PREVIEW_WORKFLOW,'foreign old preview quality run')
    return prior

def verify_mac_native_source(c,get):
    old=EXPECTED_PREVIEW;prior=EXPECTED_MAC_RETRY;new=EXPECTED_MAC_NATIVE
    require(new is not None,'native Mac producer not authorized')
    require(c['sha']==new['source'] and c['tree']['sha']==new['tree'] and [x['sha'] for x in c['parents']]==[prior['source']],'native Mac producer ancestry differs')
    previous=json.loads(get(f"git/commits/{prior['source']}"))
    require(previous['sha']==prior['source'] and previous['tree']['sha']==prior['tree'] and [x['sha'] for x in previous['parents']]==[old['source']],'native Mac prior workflow parent differs')
    base=json.loads(get(f"git/commits/{old['source']}"))
    require(base['sha']==old['source'] and base['tree']['sha']==old['tree'],'old original preview tree differs')
    comparison=json.loads(get(f"compare/{old['source']}...{new['source']}"))
    require(comparison['status']=='ahead' and comparison['ahead_by']==2 and comparison['behind_by']==0 and [x['sha'] for x in comparison['commits']]==[prior['source'],new['source']] and comparison['base_commit']['sha']==old['source'] and comparison['merge_base_commit']['sha']==old['source'],'native Mac exact source comparison differs')
    files=comparison['files']
    require(len(files)==2 and {f['filename'] for f in files}=={PREVIEW_WORKFLOW,'.github/scripts/refactor-preview-artifact.mjs'} and all(f['status']=='modified' for f in files),'native Mac build-only delta differs')
    prior_guard={'source':old['source'],'head':old['source'],'run':old['run'],'attempt':old['attempt']}
    run=json.loads(get(f"actions/runs/{old['run']}"))
    require(run['id']==old['run'] and run['run_attempt']==old['attempt'] and run['repository']['id']==api.REPO_ID and run['head_sha']==old['source'] and run['event']=='workflow_dispatch' and run['head_branch']==PREVIEW_REF.removeprefix('refs/heads/') and run['path'].split('@')[0]==PREVIEW_WORKFLOW,'foreign old preview quality run')
    return prior_guard

def fetch_preview(platform,pin,get=shared.github_get):
    require(platform in pin['platforms'],'requested platform has no verified ready pin')
    p=pin['preview'];row=pin['platforms'][platform];ctx={'source':p['source'],'head':p['source'],'run':p['run'],'attempt':p['attempt']}
    r=json.loads(get(f"actions/runs/{p['run']}"));c=json.loads(get(f"git/commits/{p['source']}"))
    require(r['id']==p['run'] and r['run_attempt']==p['attempt'] and r['run_number']==p['runNumber'] and r['repository']['id']==api.REPO_ID and r['event']=='workflow_dispatch' and r['head_branch']==PREVIEW_REF.removeprefix('refs/heads/') and r['head_sha']==p['source'] and r['path'].split('@')[0]==PREVIEW_WORKFLOW,'foreign preview producer run')
    require(c['sha']==p['source'] and c['tree']['sha']==p['tree'],'wrong exact preview product tree')
    jobs=shared.job_list(ctx,get);name=f'Preview installer ({MATRIX[platform]})';job=api.validate_job(api.exact_one(jobs,name,'producer'),name,ctx)
    require(job['jobId']==row['jobId'],'wrong producer job pin')
    guard='Refactor preview SDK, Extensions and Harness guards (no app package)'
    guardctx=verify_mac_native_source(c,get) if platform in MAC_NATIVE else (verify_mac_retry_source(c,get) if platform=='macos' else ctx)
    guardjobs=shared.job_list(guardctx,get) if actual_platform(platform)=='macos' else jobs
    guardproof=api.validate_job(api.exact_one(guardjobs,guard,'preview quality guard'),guard,guardctx)
    label=f"GitEverything-Refactor-Preview-{p['version']}-{MATRIX[platform]}"+("-"+MAC_NATIVE[platform] if platform in MAC_NATIVE else "")
    arts=api.listed(get,f"actions/runs/{p['run']}/artifacts",'artifacts')
    listed=api.validate_artifact(api.exact_one(arts,label,'preview artifact'),label,ctx)
    require(listed=={'artifactId':row['artifactId'],'name':label,'sha256':row['archiveSha256'],'metadataSize':row['archiveBytes']},'wrong raw preview artifact pin')
    info,files=shared.fetch(label,ctx,arts,get=get,limit=shared.MAX_BUILD,job=job)
    require(info==listed,'different preview artifact detail')
    raw,data,m=preview_members(files,platform,p,row)
    return raw,data,{'producer':{**job,**info},'productSource':p,'qualityGuard':guardproof,'qualityGuardSource':guardctx,'manifest':m,'manifestSha256':row['manifestSha256']}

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
    require(platform=='windows','independent diagnostic branch permits Windows only')
    variant=platform;platform=actual_platform(variant)
    if variant in MAC_NATIVE:require(shared.command('uname','-m')==MAC_NATIVE[variant],'wrong actual native Mac architecture')
    ctx,ident=context(platform);p=pins(json.loads((ROOT/'test/e2e/packaged/refactor-coexistence-pins.json').read_bytes()))
    require(set(p['platforms'])=={'windows'},'independent diagnostic branch permits exact Windows-only pin')
    require(ctx['run'] not in (p['preview']['run'],stable.PRIOR_CONTEXT['run']),'consumer must be distinct actual run')
    temp=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);out=Path(os.environ['GE_E2E_OUTPUT_DIR']).resolve(strict=True);root=Path(os.environ['GE_PACKAGED_DIR']);preview=Path(os.environ['GE_PREVIEW_DIR'])
    require(out==temp/f'ge-packaged-{platform}-evidence' and not list(out.iterdir()) and root==temp/'ge-packaged-input' and preview==temp/'ge-preview-input' and not root.exists() and not preview.exists(),'fresh exact staging roots required')
    raw,data,pp=fetch_preview(variant,p);preview.mkdir(mode=0o700);file=preview/pp['manifest']['installer']['filename'];file.write_bytes(data);require(shared.filehash(file)==pp['manifest']['installer']['sha256'],'staged preview bytes differ');(preview/'gitdesktop-preview-build.json').write_bytes(raw)
    stable_proof=fetch_stable(platform,ctx,ident)
    shared.jsonwrite(out/'coexistence-input-provenance.json',{'schemaVersion':1,'scope':'non-admission signed stable + unsigned independent preview','consumer':ctx,'platform':platform,'variant':variant,'preview':pp,'stable':stable_proof,'packageBuildExecuted':False,'caseResultsReused':False})

def ready_matrix():
    e=os.environ
    require(e['GITHUB_ACTIONS']=='true' and e['RUNNER_ENVIRONMENT']=='github-hosted' and e['GITHUB_REPOSITORY']==api.REPO and e['GITHUB_EVENT_NAME']=='workflow_dispatch' and e['GITHUB_REF']==REF and e['GITHUB_WORKFLOW_REF']==api.REPO+'/'+WORKFLOW+'@'+REF,'wrong ready matrix dispatch')
    event=json.loads(Path(e['GITHUB_EVENT_PATH']).read_bytes());require(event['repository']['id']==api.REPO_ID and event['repository']['full_name']==api.REPO and event['ref'] in (REF,REF.removeprefix('refs/heads/')) and event['inputs']=={'profile':'daily'},'wrong exact matrix event')
    require(e['GITHUB_SHA']==e['GITHUB_WORKFLOW_SHA']==shared.command('git','rev-parse','HEAD') and not shared.command('git','diff','--name-only','HEAD'),'wrong matrix checkout')
    p=pins(json.loads((ROOT/'test/e2e/packaged/refactor-coexistence-pins.json').read_bytes()))
    require(set(p['platforms'])=={'windows'},'independent diagnostic branch permits exact Windows-only pin')
    runners={'linux':'ubuntu-24.04','windows':'windows-2025','macos':'macos-15-intel',**{k:MATRIX[k] for k in MAC_NATIVE}}
    matrix={'include':[{'platform':actual_platform(n),'runner':runners[n],'variant':n,'arch':MAC_NATIVE.get(n,'')} for n in sorted(p['platforms'])]}
    print('matrix='+json.dumps(matrix,separators=(',',':')))
    print('notReady='+','.join(sorted(set(MATRIX)-set(p['platforms']))))

if __name__=='__main__':
    if sys.argv[1]=='matrix':ready_matrix()
    else:stage(sys.argv[1])
