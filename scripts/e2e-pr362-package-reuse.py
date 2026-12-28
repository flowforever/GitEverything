"""One exact registry-only successor of product PR362's actual fresh builds.
No general cache, no fresh native claims, no stable release/admission.
"""
import hashlib, importlib.util, io, json, os, pathlib, re, stat, subprocess, sys, zipfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('prior_reuse',HERE/'e2e-pr-package-candidate-reuse.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
api=m.api;require=m.require;sha=m.sha;git=m.git;text=m.text
PR=362;BRANCH='fix/e2e-review-navigation-tray-activity';RUN=52231993987;ATTEMPT=1
BASE='e40b43774b5e29bbb8bbe375f2233ae5c8b0d407';HEAD='e9a6eae19148210d71484924103cb2207b781aba';SOURCE='a4950a69748e15c73456f00a23b914665841f478';TREE='0ce2cd6ac7eca731eb6bb7ee5d810c0f71fffc7d'
WORKFLOW=m.WORKFLOW;REGISTRY='test/e2e/catalog/renderer-assertions.json';REGISTRY_BLOB='100644 blob c42fc5a0a894172b776ab895076e6571b66f4dca';PIN_FILE='test/e2e/packaged/pr362-candidate-reuse.json';POLICY='pr362-exact-registry-only-package-reuse'
SLOTS={'linux':(161521733709,161522017206,'Linux'),'windows':(161521733810,161522017194,'Windows'),'macos':(161521733430,161522017180,'macOS')}
ALLOWED={WORKFLOW,REGISTRY,PIN_FILE,'scripts/e2e-pr362-package-reuse.py','scripts/e2e-pr362-package-reuse.test.py','scripts/e2e-pr-package-candidate-reuse.py','scripts/e2e-pr-package-candidate.mjs','scripts/e2e-pr-package-candidate.test.mjs','scripts/e2e-packaged-pair.py','scripts/e2e-packaged-pair.test.py'}
RENDERER_JOB=161521733731;CONTRACT_JOB=161521733741;SCOPE_JOB=161521733631
RENDERER_PIN={'artifactId':18024722846,'name':'e2e-renderer-52231993987-attempt-1','metadataSize':15449622,'sha256':'569e9d34cd5fb16f26131d433c0623643373466f8748826da82f58cd93dd8997','members':113}
NATIVE_GATE_362=m.NATIVE_GATE_REPIN_361.replace(b"(github.event_name == 'pull_request' && github.event.pull_request.number == 361 && github.event.pull_request.head.ref == 'test/e2e-historical-native-two-ledger' && github.event.pull_request.base.sha == 'def4cfaa2b3bb49619be2dfc78d7d120d5e56a08')) || needs.proof_scope.result ==",b"(github.event_name == 'pull_request' && github.event.pull_request.number == 361 && github.event.pull_request.head.ref == 'test/e2e-historical-native-two-ledger' && github.event.pull_request.base.sha == 'def4cfaa2b3bb49619be2dfc78d7d120d5e56a08') || (github.event_name == 'pull_request' && github.event.pull_request.number == 362 && github.event.pull_request.head.ref == 'fix/e2e-review-navigation-tray-activity' && github.event.pull_request.base.sha == 'e40b43774b5e29bbb8bbe375f2233ae5c8b0d407')) || needs.proof_scope.result ==")
ERROR_MARKERS={('actual-code-space-hunk-boundary-no-file-page',v) for v in ('vertical/light','compact/dark','horizontal/light')}|{('focused-file-navigation-arrows-tree-filter-caret-precedence',v) for v in ('vertical/light/1440','compact/dark/1440','horizontal/light/1440','compact/dark/1024')}|{('all-files-arrow-skips-unchanged-and-history-restores-source','vertical/light'),('actual-markdown-both-side-bare-caret-and-space-reverse','vertical/light')}

def pins():
    p=json.loads(pathlib.Path(PIN_FILE).read_bytes())
    require(set(p)=={'schemaVersion','run','attempt','head','source','tree','base','entries','consumers','native','rendererManifestSha256','rendererByteProofSha256'} and p['schemaVersion']==1 and (p['run'],p['attempt'],p['head'],p['source'],p['tree'],p['base'])==(RUN,ATTEMPT,HEAD,SOURCE,TREE,BASE),'wrong exact PR362 producer pin')
    require(all(set(p[k])==set(SLOTS) for k in ('entries','consumers','native')),'all three exact fresh PR362 producer/consumer/native pins required')
    require(p['rendererManifestSha256']=='11342cccf116323946741f01229994ed375f4a70bbd6978dfb3db78346b69b24' and isinstance(p['rendererByteProofSha256'],str) and m.H64.fullmatch(p['rendererByteProofSha256']),'exact output byte-equivalence proof missing')
    for slot in SLOTS:
        for group,name in [('entries',f'unpublished-pr-candidate-{slot}-{RUN}-attempt-1'),('consumers',f'e2e-packaged-{slot}-{RUN}-attempt-1'),('native',f'e2e-native-{slot}-{RUN}-attempt-1')]:
            x=p[group][slot];require(isinstance(x,dict) and x['name']==name and type(x['artifactId']) is int and x['artifactId']>0 and type(x['metadataSize']) is int and 0<x['metadataSize']<=m.LIMIT and m.H64.fullmatch(x['sha256']),'wrong artifact pin')
    return p

def verify_scope_delta(changed,registry_blob):
    require(changed==ALLOWED,'wrong exact registry-only reuse path roster')
    require(registry_blob==REGISTRY_BLOB,'wrong corrected nine-marker registry bytes')
def current(slot,env=os.environ,native=False):
    runner='Linux' if native else SLOTS[slot][2];job='proof_scope' if native else 'packaged-'+slot
    require(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')==runner and env.get('GITHUB_JOB')==job and env.get('GITHUB_REPOSITORY')==api.REPO and env.get('GITHUB_REPOSITORY_ID')==str(api.REPO_ID),'wrong hosted PR362 context')
    require(env.get('GITHUB_EVENT_NAME')=='pull_request' and env.get('GITHUB_REF')=='refs/pull/362/merge' and env.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+WORKFLOW+'@refs/pull/362/merge','wrong PR362 workflow')
    e=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes());pr=e['pull_request']
    require(e['number']==PR and pr['base']['ref']=='master' and pr['base']['sha']==BASE and pr['head']['ref']==BRANCH and all(pr[k]['repo']['id']==api.REPO_ID and pr[k]['repo']['full_name']==api.REPO for k in ('base','head')),'wrong PR362 base/head')
    source=text('rev-parse','HEAD');head=pr['head']['sha'];tree=text('rev-parse','HEAD^{tree}')
    require(all(m.H40.fullmatch(v) for v in (source,head,tree)) and source==env['GITHUB_SHA']==env['GITHUB_WORKFLOW_SHA'] and text('show','-s','--format=%P','HEAD').split()==[BASE,head] and text('rev-parse',head+'^{tree}')==tree and not text('status','--porcelain','--untracked-files=no'),'wrong or dirty current PR362 checkout')
    require(text('rev-parse',HEAD+'^{tree}')==TREE and text('show','-s','--format=%P',HEAD)==BASE and subprocess.run(['git','merge-base','--is-ancestor',HEAD,head],timeout=15).returncode==0,'wrong prior exact reachable product head')
    changed=set(git('diff','--name-only','--no-renames','-z',HEAD,source).decode().split('\0'))-{''}
    verify_scope_delta(changed,text('ls-tree',source,'--',REGISTRY).split('\t')[0])
    prior=m.fingerprint_rows(git('ls-tree','-rz',HEAD),ALLOWED);now=m.fingerprint_rows(git('ls-tree','-rz',source),ALLOWED)
    require(prior==now,'PR362 product/build input changed')
    run=env['GITHUB_RUN_ID'];attempt=env['GITHUB_RUN_ATTEMPT'];require(re.fullmatch(r'[1-9]\d*',run) and int(run)>RUN and re.fullmatch(r'[1-9]\d*',attempt),'wrong new run')
    return dict(sourceSha=source,sourceTree=tree,baseSha=BASE,headSha=head,prNumber=PR,job=job,runId=run,attempt=attempt,inputFingerprint=now,priorInputFingerprint=prior)

def raw_archive(info,ctx,artifacts,job,get,logs):
    row=api.exact_one(artifacts,info['name'],'exact prior artifact');direct=json.loads(get(f"actions/artifacts/{info['artifactId']}"));record={k:info[k] for k in ('artifactId','name','sha256','metadataSize')}
    require(api.validate_artifact(row,info['name'],ctx)==api.validate_artifact(direct,info['name'],ctx)==record and row['workflow_run']['head_repository_id']==direct['workflow_run']['head_repository_id']==api.REPO_ID,'wrong authoritative artifact')
    m.upload(logs(f"actions/jobs/{job['id']}/logs"),info['name'],record)
    raw=get(f"actions/artifacts/{info['artifactId']}/zip");require(len(raw)==info['metadataSize'] and sha(raw)==info['sha256'],'wrong prior artifact bytes')
    return raw

def strict_archive(raw,info):
    z=zipfile.ZipFile(io.BytesIO(raw));rows=z.infolist();require(len(rows)==len(set(z.namelist()))==info['members'] and all(not stat.S_ISLNK(r.external_attr>>16) and not r.filename.startswith('/') and '..' not in pathlib.PurePosixPath(r.filename).parts for r in rows) and sum(r.file_size for r in rows)<=m.LIMIT and z.testzip() is None,'bad exact raw archive roster/CRC')
    return z

def prior(get=api.metadata_get,logs=api.read_upload_job_log):
    ctx=dict(run=RUN,attempt=ATTEMPT,head=HEAD,source=SOURCE);run=json.loads(get(f'actions/runs/{RUN}'));commit=json.loads(get('git/commits/'+SOURCE))
    require(run['id']==RUN and run['run_attempt']==ATTEMPT and run['head_sha']==HEAD and run['head_branch']==BRANCH and run['event']=='pull_request' and run['path'].split('@')[0]==WORKFLOW and run['repository']['id']==api.REPO_ID and run['head_repository']['id']==api.REPO_ID and run['status']=='completed' and run['conclusion']=='failure','wrong exact original completed renderer-red workflow')
    m.verify_prior_merge(commit,dict(source=SOURCE,tree=TREE,base=BASE,head=HEAD));jobs=api.listed(get,f'actions/runs/{RUN}/attempts/1/jobs','jobs');artifacts=api.listed(get,f'actions/runs/{RUN}/artifacts','artifacts')
    expected={'renderer':RENDERER_JOB,'contract':CONTRACT_JOB,'proof_scope':SCOPE_JOB,**{'packaged-'+k:v[0] for k,v in SLOTS.items()},**{'native-'+k:v[1] for k,v in SLOTS.items()}}
    actual={j['name']:j for j in jobs};require(set(actual) in (set(expected),set(expected)|{'baseline-readiness'}) and len(actual)==len(jobs),'wrong entire prior job roster')
    for name,id in expected.items():
        job=actual[name];require(job['id']==id and job['status']=='completed' and job['conclusion']==('failure' if name=='renderer' else 'success'),'prior non-collector job failure or wrong roster')
        api.validate_job(job,name,ctx,success=name!='renderer')
    if 'baseline-readiness' in actual:require(actual['baseline-readiness']['conclusion']=='skipped','unexpected baseline job')
    raw=raw_archive(RENDERER_PIN,ctx,artifacts,actual['renderer'],get,logs)
    verify_renderer_archive(raw,RENDERER_PIN)
    return ctx,actual,artifacts

def verify_renderer_archive(raw,info):
    with strict_archive(raw,info) as z:
        report=json.loads(z.read('renderer-case-evidence.json'));suite=json.loads(z.read('browser-suite-result.json'))
        expected_errors={'Unexpected renderer marker: '+json.dumps(['review','GE-DIF-007',check,variant],separators=(',',':')) for check,variant in ERROR_MARKERS}
        require(report['sourceSha']==suite['sourceSha']==SOURCE and report['sourceTree']==suite['sourceTree']==TREE and report['githubRunId']==suite['sourceRun']==str(RUN) and report['sourceIdentity']['productEquivalent'] is False and report['sourceIdentity']['releaseVerified'] is False and report['outcome']=='failed' and len(report['checks'])==147 and all(x['result']=='passed' for x in report['checks']) and len(report['errors'])==9 and set(report['errors'])==expected_errors,'prior renderer was not exclusively the known registry mismatch')
        steps=suite['steps'];require(suite['conclusion']=='failed' and len(steps)==16 and steps[-1]['name']=='renderer-case-evidence' and steps[-1]['conclusion']=='failed' and all(x['conclusion']=='passed' and x.get('exitCode',0)==0 for x in steps[:-1]),'prior actual renderer suite failed')
        actual_markers=[json.loads(l.removeprefix('GE_RENDERER_CHECK ')) for l in z.read('review.log').decode().splitlines() if l.startswith('GE_RENDERER_CHECK ')]
        require(all(sum(x=={'id':'GE-DIF-007','check':check,'variant':variant} for x in actual_markers)==1 for check,variant in ERROR_MARKERS),'missing/duplicate real reviewed marker')
    return True

def package(slot,p,ctx,jobs,artifacts,get,logs):
    job=jobs['packaged-'+slot];build=api.exact_one(job['steps'],f'Build and verify one disposable candidate installer ({slot})','candidate build');consumer=api.exact_one(job['steps'],{'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}[slot],'actual package consumer')
    require(all(x['status']=='completed' and x['conclusion']=='success' for x in (build,consumer)),'prior fresh package/consumer not complete')
    info=p['entries'][slot];name=m.SLOTS[slot][2];raw=raw_archive(info,ctx,artifacts,job,get,logs);files=m.strict_zip(slot,raw,info)
    pair=json.loads(files['pr-candidate-pair.json']);source=json.loads(files['source.json']);context={'schemaVersion':1,'sourceSha':SOURCE,'sourceTree':TREE,'baseSha':BASE,'headSha':HEAD,'prNumber':PR,'job':'packaged-'+slot,'runId':str(RUN),'attempt':'1','oldVersion':'0.15.111','oldSourceSha':'12e765ef63790bd41900bcd0164e088ae2a8b520','oldReleaseTag':'fork-v0.15.111','candidateVersion':'0.15.112','channel':'unpublished-disposable-pr-candidate','releaseVerified':False,'stableUpdaterContinuity':False,'caseAdmitted':False}
    require(source=={**context,'platform':slot,'configDigest':sha(files['config.json'])} and set(pair)==set(context)|{'platform','oldAsset','candidateAsset','signing'} and all(pair[k]==v for k,v in context.items()) and pair['platform']==slot,'wrong exact prior sealed pair source')
    require(pair['candidateAsset']=={'name':name,'bytes':len(files[name]),'sha256':sha(files[name]),'signatureSha256':sha(files[name+'.sig'])} and pair['signing']=={'oldStableSignatureVerified':True,'ephemeralCandidateSignatureVerified':True,'candidatePublicKeySha256':sha(files['candidate.key.pub']),'candidateConfigSha256':sha(files['config.json'])},'wrong actual sealed installer/signatures')
    consumer_info=p['consumers'][slot];consumer_raw=raw_archive(consumer_info,ctx,artifacts,job,get,logs)
    with strict_archive(consumer_raw,consumer_info) as z:
        report=json.loads(z.read(f'packaged-{slot}-evidence.json'));require(z.read('pr-candidate-pair.json')==files['pr-candidate-pair.json'] and report['sourceSha']==SOURCE and report['githubRunId']==str(RUN) and report['packagePair']['pair']==pair and len(report['checks'])==consumer_info['checks'] and all(x['result']=='passed' for x in report['checks']),'prior actual package consumer/source mismatch')
        profiles=[json.loads(z.read('profile-preservation-'+phase+'.json')) for phase in ('old','upgrade','rollback')];require(all(sum(v is True for v in x.values())==7 for x in profiles) and len({x['sessionSha256'] for x in profiles})==1,'prior profile preservation mismatch')
        windows=[json.loads(z.read(n)) for n in z.namelist() if n.startswith('window-identity-') and n.endswith('.json')];require(len(windows)==3 and len({x['initial']['pid'] for x in windows})==3,'prior actual window identities mismatch')
    return files,pair,{'artifact':{k:consumer_info[k] for k in ('artifactId','name','metadataSize','sha256')},'source':context,'checks':consumer_info['checks'],'candidateAsset':pair['candidateAsset'],'historicalOnly':True}

def stage(slot):
    now=current(slot);p=pins();ctx,jobs,artifacts=prior();files,pair,consumer=package(slot,p,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    root=pathlib.Path(os.environ['RUNNER_TEMP']).resolve()/'ge-pr-candidate-reuse';require(not root.exists() and not root.is_symlink(),'preexisting candidate reuse download');root.mkdir(mode=0o700)
    for n,data in files.items():
        with (root/n).open('xb') as f:f.write(data)
    proof=dict(schemaVersion=1,policy=POLICY,producerRunId=RUN,producerAttempt=1,producerJobId=SLOTS[slot][0],producerHeadSha=HEAD,producerSourceSha=SOURCE,producerSourceTree=TREE,artifact=p['entries'][slot],priorPairSha256=sha(files['pr-candidate-pair.json']),currentSource=now,priorCandidateAsset=pair['candidateAsset'],priorConsumer=consumer,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
    (root/'reuse-provenance.json').write_text(json.dumps(proof,indent=2)+'\n');print('Authenticated exact prior PR362 fresh sealed candidate and actual consumer; current independent signature verification and consumer still required.')

def verify_native_archive(slot,raw,pin):
    # Reuse the same strict raw proof parser with this distinct exact prior source
    # in the isolated script process; no previous APP008 artifact is substituted.
    old=(m.NATIVE_SOURCE,m.NATIVE_TREE,m.NATIVE_RUN)
    m.NATIVE_SOURCE=SOURCE;m.NATIVE_TREE=TREE;m.NATIVE_RUN=RUN
    try:return m.verify_native_archive(slot,raw,pin)
    finally:m.NATIVE_SOURCE,m.NATIVE_TREE,m.NATIVE_RUN=old

def verify_native(env=os.environ,get=api.metadata_get,logs=api.read_upload_job_log):
    now=current('linux',env,native=True);p=pins();ctx,jobs,artifacts=prior(get,logs);results={}
    prev=git('show',HEAD+':'+WORKFLOW).decode();curr=git('show','HEAD:'+WORKFLOW).decode()
    for slot in SLOTS:
        pin=p['native'][slot];job=jobs['native-'+slot]
        old=m.native_job_section(prev,slot);new=m.native_job_section(curr,slot)
        require(sha(old)==pin['jobHash'] and old.count(m.NATIVE_GATE_REPIN_361)==1 and new.count(NATIVE_GATE_362)==1 and new.replace(NATIVE_GATE_362,m.NATIVE_GATE_REPIN_361)==old,'wrong native recipe beyond exact new scoped gate')
        actual=api.exact_one(job['steps'],pin['step'],'prior actual native consumer');require(actual['status']=='completed' and actual['conclusion']=='success','prior actual native consumer failed')
        raw=raw_archive(pin,ctx,artifacts,job,get,logs);results[slot]={'jobId':job['id'],'artifact':{k:pin[k] for k in ('artifactId','name','metadataSize','sha256')},**verify_native_archive(slot,raw,pin)}
    return dict(schemaVersion=1,scope='exact PR362 registry-only re-pin; prior fresh product native regression retained, no fresh native or frozen credit',originalRun=RUN,originalHead=HEAD,originalSource=SOURCE,originalTree=TREE,currentSource=now,historicalResults=results,freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False)

def native_repin():
    proof=verify_native();receipt=pathlib.Path(os.environ['RUNNER_TEMP'])/'ge-pr-native-repin.json'
    with receipt.open('x') as f:json.dump(proof,f,indent=2);f.write('\n')
    with pathlib.Path(os.environ['GITHUB_OUTPUT']).open('a') as f:f.write('skip_native_build=true\n')
    print('Exact prior PR362 actual product native regression retained; no fresh native test or canonical credit.')
