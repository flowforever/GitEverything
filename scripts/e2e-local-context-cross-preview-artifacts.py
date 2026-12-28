"""Cross-build-only ARM64 Preview v3 consumer. Independent stable signature + new
artifact provenance; no old Preview fallback, package build, or formal E2E credit."""
import importlib.util,json,os,re
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
spec=importlib.util.spec_from_file_location('old_coexistence',HERE/'e2e-refactor-coexistence-artifacts.py')
old=importlib.util.module_from_spec(spec);spec.loader.exec_module(old)
shared=old.shared;api=old.api;require=old.require
SOURCE='d53e41eec11f5bf8c4e94de082019c875d713cd4'
TREE='cfd13e4842c8227976d1a3b320d182de91eb4282'
GATE_RUN=52228887378
MODE='local-companion-preview-v3-cross-build-only'
PLATFORM='macos-arm64-cross-build'
PRODUCER={'source':'03bd5e32de82d734df70d76e333aa895b4e2e44a','tree':'db6ea5a577e1aa4a9e3c797dfa05e5daa04ab8ae','run':52237470393,'attempt':1,'runNumber':245}
PACKAGING_DELTA={
    '.github/scripts/refactor-preview-artifact.mjs',
    '.github/scripts/refactor-preview-config.test.mjs',
    '.github/scripts/refactor-preview-v3-scope.mjs',
    '.github/scripts/refactor-preview-v3-scope.test.mjs',
    '.github/workflows/push-preview.yml',
}
GATE_NAMES={
    'plugin-platform-compile-gate':(161511876321,'Attest exact local companion context and SDK release dossier scope'),
    'plugin-platform-forward-companion-context-dossier-frontend':(161512017746,'Recheck source and exact scoped result'),
    'plugin-platform-forward-companion-context-dossier-native (ubuntu-24.04, linux)':(161512017940,'Single scoped native libtest actual host context and real synthetic Git'),
    'plugin-platform-forward-companion-context-dossier-native (windows-2025, windows)':(161512017873,'Single scoped native libtest actual host context and real synthetic Git'),
    'plugin-platform-forward-companion-context-dossier-native (macos-26-intel, macos-intel)':(161512017837,'Single scoped native libtest actual host context and real synthetic Git'),
    'plugin-platform-forward-result':(None,'Require exact SDK, Settings and scoped native context jobs'),
}
def pins(value):
    require(set(value)=={'schemaVersion','status','preview','platforms'} and value['schemaVersion']==1 and
            value['status']=='pinned-exact-cross-arm64-local-context-preview-v3','new exact ARM Preview package not yet pinned')
    p=value['preview'];require(set(p)=={'source','tree','run','attempt','runNumber','version'} and
        shared.HEX40.fullmatch(p['source']) and shared.HEX40.fullmatch(p['tree']) and
        all(old.positive(p[k]) for k in ('run','attempt','runNumber')) and
        re.fullmatch(r'\d+\.\d+\.\d+',p['version']) and p['run']!=GATE_RUN,'invalid actual new producer pins')
    require(all(p[k]==v for k,v in PRODUCER.items()),'foreign cross-build producer')
    require(p['source'] not in {x['source'] for x in (old.EXPECTED_PREVIEW,old.EXPECTED_MAC_RETRY,old.EXPECTED_MAC_NATIVE)},'old Preview package forbidden')
    require(set(value['platforms'])=={PLATFORM},'only actual ARM64 package allowed')
    r=value['platforms'][PLATFORM]
    require(set(r)=={'jobId','artifactId','archiveSha256','archiveBytes','installerName','installerSha256','installerBytes','manifestSha256','validationReceiptSha256'},'wrong exact artifact pin schema')
    require(all(old.positive(r[k]) for k in ('jobId','artifactId','archiveBytes','installerBytes')) and
        all(shared.HEX64.fullmatch(r[k]) for k in ('archiveSha256','installerSha256','manifestSha256','validationReceiptSha256')),'invalid exact artifact pins')
    require(Path(r['installerName']).name==r['installerName'] and '\\' not in r['installerName'] and
        r['installerName']==f"GitEverything Refactor Preview_{p['version']}_aarch64.dmg",'wrong native ARM DMG')
    return value

def validate_gate(receipt,get=shared.github_get):
    require(set(receipt)=={'runId','attempt','sourceSha','sourceTree','conclusion','jobs'} and
        receipt['runId']==GATE_RUN and receipt['attempt']==1 and receipt['sourceSha']==SOURCE and
        receipt['sourceTree']==TREE and receipt['conclusion']=='success','foreign source validation claim')
    run=json.loads(get(f'actions/runs/{GATE_RUN}'));commit=json.loads(get(f'git/commits/{SOURCE}'))
    require(run['id']==GATE_RUN and run['run_attempt']==1 and run['head_sha']==SOURCE and
        run['repository']['id']==api.REPO_ID and run['head_repository']['id']==api.REPO_ID and run['run_number']==203 and run['event']=='workflow_dispatch' and
        run['head_branch']=='test/plugin-platform-v1.1-compile' and
        run['path'].split('@')[0]=='.github/workflows/e2e-regression.yml' and run['status']=='completed' and
        run['conclusion']=='success' and commit['sha']==SOURCE and commit['tree']['sha']==TREE,'actual source validation not green')
    ctx={'source':SOURCE,'head':SOURCE,'run':GATE_RUN,'attempt':1}
    jobs=shared.job_list(ctx,get)
    require(len(receipt['jobs'])==6 and {j['name'] for j in receipt['jobs']}==set(GATE_NAMES),'exact six source job receipts required')
    require({j['name'] for j in jobs if j['conclusion']=='success'}==set(GATE_NAMES) and
        len({j['id'] for j in jobs})==len(jobs) and all(j['status']=='completed' and j['run_id']==GATE_RUN and
        j['run_attempt']==1 and j['head_sha']==SOURCE and j['conclusion'] in ('success','skipped') for j in jobs),'actual source job roster differs')
    for row in receipt['jobs']:
        jid,step=GATE_NAMES[row['name']];actual=api.exact_one(jobs,row['name'],'source gate job')
        proof=api.validate_job(actual,row['name'],ctx)
        require(row=={'jobId':proof['jobId'],'name':row['name'],'requiredStep':step,'conclusion':'success'} and
            (jid is None or row['jobId']==jid),'wrong exact source job receipt')
        required=api.exact_one(actual['steps'],step,'source gate step')
        require(required['status']=='completed' and required['conclusion']=='success','required actual source step failed')
    return receipt

FALLBACK={'runId':52235022642,'attempt':1,'sourceSha':'728e91bef56d170c4f1ff22972b046b7826b8d0f','sourceTree':'0a813438563963537e1dc9f53f79acffa7c0de7a','jobId':161531367247,'workflowConclusion':'failure','conclusion':'cancelled','zeroSteps':True}
def validate_fallback(receipt,get=shared.github_get):
    require(receipt==FALLBACK and receipt['zeroSteps'] is True,'foreign fallback receipt')
    r=json.loads(get(f"actions/runs/{FALLBACK['runId']}"));c=json.loads(get(f"git/commits/{FALLBACK['sourceSha']}"))
    require(r['id']==FALLBACK['runId'] and r['run_attempt']==1 and r['repository']['id']==api.REPO_ID and r['head_repository']['id']==api.REPO_ID and r['head_sha']==FALLBACK['sourceSha'] and r['head_branch']==old.PREVIEW_REF.removeprefix('refs/heads/') and r['event']=='workflow_dispatch' and r['path'].split('@')[0]==old.PREVIEW_WORKFLOW and r['status']=='completed' and r['conclusion']=='failure' and c['sha']==FALLBACK['sourceSha'] and c['tree']['sha']==FALLBACK['sourceTree'],'original native producer not exact zero-step terminal')
    ctx={'source':FALLBACK['sourceSha'],'head':FALLBACK['sourceSha'],'run':FALLBACK['runId'],'attempt':1}
    jobs=shared.job_list(ctx,get);job=api.exact_one(jobs,'Preview installer (macos-26)','original ARM allocation')
    require(job['id']==FALLBACK['jobId'] and job['conclusion']=='cancelled' and job['steps']==[] and len([j for j in jobs if j['conclusion']=='cancelled'])==1 and all(j['status']=='completed' and j['run_id']==ctx['run'] and j['run_attempt']==1 and j['head_sha']==ctx['source'] and j['conclusion'] in ('success','skipped','cancelled') for j in jobs),'original ARM producer executed or differs')
    return receipt

def preview_members(files,p,r,gate_verifier=validate_gate,fallback_verifier=validate_fallback):
    require(len(files)==3,'expected three exact members')
    def member(name):
        matches=[k for k in files if Path(k).name==name]
        require(len(matches)==1,'missing or ambiguous member')
        return files[matches[0]]
    raw=member('gitdesktop-preview-build.json');data=member(r['installerName']);receipt_raw=member('refactor-preview-v3-validation.json')
    require(shared.digest(raw)==r['manifestSha256'] and shared.digest(data)==r['installerSha256'] and len(data)==r['installerBytes'] and shared.digest(receipt_raw)==r['validationReceiptSha256'],'exact raw bytes differ')
    m=old.signature.offline.unique_json(raw)
    require(m['channel']=='refactor-preview' and m['commit']==p['source'] and m['runNumber']==p['runNumber'] and m['runAttempt']==p['attempt'] and m['version']==p['version'] and m['platform']=='macOS' and m['identifier']==old.ID and m['productName']==old.NAME and m['binary']==old.BIN and m['stableRelease'] is False and m['updaterEnabled'] is False and m['externalRegistrationsEnabled'] is False and m['signing']=='ad-hoc-not-notarized','wrong copied Preview identity')
    require(m['installer']=={'filename':r['installerName'],'bytes':r['installerBytes'],'sha256':r['installerSha256']} and m['validationReceiptSha256']==r['validationReceiptSha256'],'wrong payload or receipt binding')
    q=m['packageEvidence']
    require('nativeRunnerArchitecture' not in q and q['identifier']==old.ID and q['binary']==old.BIN and q['architectures']==['arm64'] and q['finderService'] is False and q['architectureScope']=='single-cross-compiled' and q['buildHostArchitecture']=='x86_64' and q['targetArchitecture']=='arm64' and q['runtimeArchitectureVerified'] is False and all(q[k] is True for k in ('adHocSignatureIntegrityVerified','workerExecutableAbsent','nativeFixtureExecutableAbsent')),'wrong cross-package proof')
    t=q['crossToolchain'];expected={'hostArchitecture':'x86_64','targetArchitecture':'arm64','target':'aarch64-apple-darwin','rustVersion':'1.98.0','rustProbeMachO':'arm64','finderObjectiveCObjectMachO':'arm64','targetExecuted':False}
    require(set(t)==set(expected)|{'macosSdkVersion'} and all(t[k]==v for k,v in expected.items()) and t['targetExecuted'] is False and re.fullmatch(r'[0-9]+(?:\.[0-9]+){1,2}',t['macosSdkVersion']),'wrong cross-toolchain proof')
    s=m['productScope'];identity={'sourceSha':SOURCE,'sourceTree':TREE,'packagingCommit':p['source'],'packagingTree':p['tree']}
    require(set(s)==set(identity)|{'kind','validation','crossFallback','buildHostArchitecture','targetArchitecture','runtimeArchitectureVerified','workerExecutableAbsent','nativeFixtureExecutableAbsent','externalProviderExecutionClaim','workerActivationClaim','stableRelease','notarized','installedUiVerified'} and s['kind']==MODE and all(s[k]==v for k,v in identity.items()) and s['buildHostArchitecture']=='x86_64' and s['targetArchitecture']=='arm64' and all(s[k] is True for k in ('workerExecutableAbsent','nativeFixtureExecutableAbsent')) and all(s[k] is False for k in ('runtimeArchitectureVerified','externalProviderExecutionClaim','workerActivationClaim','stableRelease','notarized','installedUiVerified')),'wrong cross-build-only source scope')
    receipt=old.signature.offline.unique_json(receipt_raw)
    require(receipt=={'identity':identity,'gate':s['validation'],'crossFallback':s['crossFallback']},'cross validation receipt mismatch')
    gate_verifier(receipt['gate']);fallback_verifier(receipt['crossFallback'])
    return raw,data,m,receipt_raw

def fetch_preview(pin,get=shared.github_get):
    p=pin['preview'];r=pin['platforms'][PLATFORM];ctx={'source':p['source'],'head':p['source'],'run':p['run'],'attempt':p['attempt']}
    run=json.loads(get(f"actions/runs/{p['run']}"));c=json.loads(get(f"git/commits/{p['source']}"))
    require(run['id']==p['run'] and run['run_attempt']==p['attempt'] and run['run_number']==p['runNumber'] and
        run['repository']['id']==api.REPO_ID and run['head_repository']['id']==api.REPO_ID and run['event']=='workflow_dispatch' and
        run['head_branch']==old.PREVIEW_REF.removeprefix('refs/heads/') and run['head_sha']==p['source'] and
        run['path'].split('@')[0]==old.PREVIEW_WORKFLOW and run['status']=='completed' and run['conclusion']=='success' and
        c['sha']==p['source'] and c['tree']['sha']==p['tree'],'actual new Preview producer not green/exact')
    # Independent actual GitHub comparison, not a producer-authored source
    # similarity flag. The validated product source must be the merge base;
    # only the exact five reviewed packaging/verification files may differ.
    comparison=json.loads(get(f"compare/{SOURCE}...{p['source']}"))
    require(comparison['status']=='ahead' and comparison['behind_by']==0 and
        comparison['base_commit']['sha']==SOURCE and comparison['merge_base_commit']['sha']==SOURCE and
        len(comparison['files'])==len(PACKAGING_DELTA) and {f['filename'] for f in comparison['files']}==PACKAGING_DELTA and
        all(f['status'] in ('modified','added') for f in comparison['files']),'new package differs from the actual validated product source')
    job_name='Preview installer (macos-26-intel)'
    actual=api.exact_one(shared.job_list(ctx,get),job_name,'new ARM Preview producer')
    job=api.validate_job(actual,job_name,ctx)
    for name in ('Prove exact ARM cross-toolchain on Intel without executing target','Build preview installer','Verify installer output','Verify and label distinct refactor artifact','Upload preview'):
        step=api.exact_one(actual['steps'],name,'exact cross producer step')
        require(step['status']=='completed' and step['conclusion']=='success','required cross producer step failed')
    require(job['jobId']==r['jobId'],'wrong actual ARM producer job')
    label=f"GitEverything-Refactor-Preview-{p['version']}-macos-26-intel-cross-arm64"
    arts=api.listed(get,f"actions/runs/{p['run']}/artifacts",'artifacts')
    listed=api.validate_artifact(api.exact_one(arts,label,'new Preview artifact'),label,ctx)
    require(listed=={'artifactId':r['artifactId'],'name':label,'sha256':r['archiveSha256'],'metadataSize':r['archiveBytes']},'wrong actual new archive metadata')
    info,files=shared.fetch(label,ctx,arts,get=get,limit=shared.MAX_BUILD,job=job)
    require(info==listed,'different actual archive detail')
    raw,data,m,receipt=preview_members(files,p,r,lambda v:validate_gate(v,get),lambda v:validate_fallback(v,get))
    return raw,data,receipt,{'producer':{**job,**info},'productSource':p,'manifest':m,'manifestSha256':r['manifestSha256'],'validationReceiptSha256':r['validationReceiptSha256']}

def stage():
    require(shared.command('uname','-m')=='arm64','wrong actual native Mac architecture')
    ctx,ident=old.context('macos')
    p=pins(json.loads((ROOT/'test/e2e/packaged/local-context-cross-preview-pins.json').read_bytes()))
    require(ctx['run'] not in (p['preview']['run'],old.stable.PRIOR_CONTEXT['run'],GATE_RUN),'consumer distinct from producers')
    temp=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);out=Path(os.environ['GE_E2E_OUTPUT_DIR']).resolve(strict=True)
    root=Path(os.environ['GE_PACKAGED_DIR']);preview=Path(os.environ['GE_PREVIEW_DIR'])
    require(out==temp/'ge-packaged-macos-evidence' and not list(out.iterdir()) and root==temp/'ge-packaged-input' and
        preview==temp/'ge-preview-input' and not root.exists() and not preview.exists(),'fresh exact staging roots required')
    raw,data,receipt,pp=fetch_preview(p)
    preview.mkdir(mode=0o700);file=preview/pp['manifest']['installer']['filename'];file.write_bytes(data)
    require(shared.filehash(file)==pp['manifest']['installer']['sha256'],'staged new Preview bytes differ')
    (preview/'gitdesktop-preview-build.json').write_bytes(raw)
    (preview/'refactor-preview-v3-validation.json').write_bytes(receipt)
    stable=old.fetch_stable('macos',ctx,ident)
    shared.jsonwrite(out/'coexistence-input-provenance.json',{'schemaVersion':1,'scope':'non-admission cross-build-only ARM Preview delivery and signed stable','consumer':ctx,'platform':'macos','variant':PLATFORM,'preview':pp,'stable':stable,'packageBuildExecuted':False,'caseResultsReused':False})
if __name__=='__main__':stage()
