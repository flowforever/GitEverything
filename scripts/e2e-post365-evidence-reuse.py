"""One reviewed test-maintenance successor of #365, reusing only its actual fresh artifacts.
No frozen/source admission, no current native execution, no fallback to a new build.
"""
import hashlib, importlib.util, json, os, pathlib, re, sys
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('prior362_raw',HERE/'e2e-pr362-package-reuse.py')
prior_parser=importlib.util.module_from_spec(spec);spec.loader.exec_module(prior_parser)
m=prior_parser.m;api=m.api;require=m.require;sha=m.sha;git=m.git;text=m.text
BASE='a005f610b14ff1d3afe0f501bdf67b56d5bc3951'
PRIOR_BASE='f47453c72a499c6abba8c74979ade7cf51e90cc8'
HEAD='8b3dd0e84426b51929d914abd39e8bdbdba8d50a'
SOURCE='dd4289fac3b111c38632e111d16d74f0f466e07e'
TREE='67909d9214391424c2f5fffd7ec6cc2a0d32262c'
PRIOR_BRANCH='fix/command-palette-code-caret-selection'
PR=365;RUN=52312487471;ATTEMPT=1
BRANCH='test/e2e-current-mr-wt-diff-maintenance'
POLICY='post365-exact-current-test-maintenance-package-reuse'
PIN_FILE='test/e2e/packaged/post365-evidence-reuse.json'
PIN_SHA='5f46405a614fb4463fc24e26484c8066ba4ed84d2a200563083af75ff23db688'
WORKFLOW=m.WORKFLOW
SOURCE_KEYS=('sourceSha','sourceTree','baseSha','headSha','prNumber','runId','attempt','job')
SLOTS={'linux':(161786301765,161786582442,'Linux'),'windows':(161786301376,161786582051,'Windows'),'macos':(161786301664,161786582097,'macOS')}
EXACT_JOBS={'proof_scope':161786301469,'contract':161786301518,'renderer':161786301024,**{'packaged-'+k:v[0] for k,v in SLOTS.items()},**{'native-'+k:v[1] for k,v in SLOTS.items()}}
NO_BUILD_BRANCH=f"(github.head_ref == '{BRANCH}' || github.ref_name == '{BRANCH}')"
OTHER_BRANCH=f" && github.head_ref != '{BRANCH}' && github.ref_name != '{BRANCH}'".encode()
NATIVE_DENY_STEP=(f"      - name: Refuse native compilation for current MR/WT/Diff test maintenance branch\n        if: {NO_BUILD_BRANCH}\n        shell: bash\n        run: exit 1\n").encode()

def pins():
    b=pathlib.Path(PIN_FILE).read_bytes();require(sha(b)==PIN_SHA,'wrong exact #365 pin file bytes')
    p=json.loads(b)
    require((p['run'],p['attempt'],p['head'],p['source'],p['tree'],p['base'],p['priorBase'],p['branch'])==(RUN,ATTEMPT,HEAD,SOURCE,TREE,BASE,PRIOR_BASE,BRANCH),'wrong exact #365 pin identities')
    require(all(set(p[k])==set(SLOTS) for k in ('entries','consumers','native')),'all three prior #365 platforms required')
    return p

def normalize_native_recipe(before,after,pin):
    require(sha(before)==pin['jobHash'] and after.count(OTHER_BRANCH)==1 and after.count(NATIVE_DENY_STEP)==1,'invalid native recipe or no-build guard')
    require(after.replace(OTHER_BRANCH,b'').replace(NATIVE_DENY_STEP,b'')==before,'native recipe changed outside exact no-build guard')

def load_scope(root):
    file=root/'scripts/e2e-historical-proof-scope.py'
    spec=importlib.util.spec_from_file_location('post365_scope_dispatcher',file)
    dispatcher=importlib.util.module_from_spec(spec);spec.loader.exec_module(dispatcher)
    scope=dispatcher.load_post365_scope(root)
    require(scope.BASE==BASE and scope.BRANCH==BRANCH,'wrong exact #365 scope')
    return scope

def verify_pr(pr,number,head):
    require(type(number) is int and number>PR and pr['number']==number and pr['base']['ref']=='master' and pr['base']['sha']==BASE and pr['head']['ref']==BRANCH and pr['head']['sha']==head and all(pr[k]['repo']['id']==api.REPO_ID and pr[k]['repo']['full_name']==api.REPO for k in ('base','head')),'wrong exact post365 PR')

def current(slot,env=os.environ,native=False,get=None):
    # Read-only exact live metadata transport, unchanged from prior reviewed policy.
    if get is None:
        spec=importlib.util.spec_from_file_location('live_pr',HERE/'e2e-post363-evidence-reuse.py')
        helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper);get=helper.live_pr_get
    runner='Linux' if native else SLOTS[slot][2];job='proof_scope' if native else 'packaged-'+slot
    e=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes());pr=e['pull_request'];head=pr['head']['sha'];number=e['number'];ref=f'refs/pull/{number}/merge'
    require(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')==runner and env.get('GITHUB_JOB')==job and env.get('GITHUB_REPOSITORY')==api.REPO and env.get('GITHUB_REPOSITORY_ID')==str(api.REPO_ID),'wrong hosted successor context')
    require(env.get('GITHUB_EVENT_NAME')=='pull_request' and env.get('GITHUB_REF')==ref and env.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+WORKFLOW+'@'+ref,'wrong exact workflow ref')
    verify_pr(pr,number,head)
    live=json.loads(get(f'pulls/{number}'));verify_pr(live,number,head)
    source=text('rev-parse','HEAD');tree=text('rev-parse','HEAD^{tree}')
    require(live['state']=='open' and live['merged'] is False and live['merge_commit_sha']==source,'wrong live current PR source/state')
    require(all(m.H40.fullmatch(v) for v in (source,head,tree)) and source==env['GITHUB_SHA']==env['GITHUB_WORKFLOW_SHA'] and text('show','-s','--format=%P','HEAD').split()==[BASE,head] and text('rev-parse',head+'^{tree}')==tree and not text('status','--porcelain','--untracked-files=no'),'wrong current clean exact checkout')
    require(text('rev-parse',BASE+'^{tree}')==TREE and text('show','-s','--format=%P',BASE)==PRIOR_BASE,'wrong #365 approved squash provenance')
    # GitHub raw prior merge object is independently authenticated via API in prior(),
    # and local merged master is the exact same tree, not an approximation.
    root=pathlib.Path.cwd();scope=load_scope(root)
    changed=set(git('diff','--name-only','--no-renames','-z',BASE,source).decode().split('\0'))-{''}
    require(scope.verify_scope(root,BASE,source,changed,True,True),'wrong exact current scope')
    fingerprint=scope.fingerprint(root,BASE);require(scope.fingerprint(root,source)==fingerprint,'product/build input changed')
    pins()
    run=env['GITHUB_RUN_ID'];attempt=env['GITHUB_RUN_ATTEMPT']
    require(re.fullmatch(r'[1-9]\d*',run) and int(run)>RUN and re.fullmatch(r'[1-9]\d*',attempt),'wrong new run')
    return dict(sourceSha=source,sourceTree=tree,baseSha=BASE,headSha=head,prNumber=number,job=job,runId=run,attempt=attempt,inputFingerprint=fingerprint,priorInputFingerprint=fingerprint)

def prior(get=api.metadata_get):
    ctx=dict(run=RUN,attempt=ATTEMPT,head=HEAD,source=SOURCE);run=json.loads(get(f'actions/runs/{RUN}'));commit=json.loads(get('git/commits/'+SOURCE))
    require(run['id']==RUN and run['run_attempt']==ATTEMPT and run['head_sha']==HEAD and run['head_branch']==PRIOR_BRANCH and run['event']=='pull_request' and run['path'].split('@')[0]==WORKFLOW and run['repository']['id']==api.REPO_ID and run['head_repository']['id']==api.REPO_ID and run['status']=='completed' and run['conclusion']=='success','wrong exact successful prior #365')
    m.verify_prior_merge(commit,dict(source=SOURCE,tree=TREE,base=PRIOR_BASE,head=HEAD))
    jobs=api.listed(get,f'actions/runs/{RUN}/attempts/1/jobs','jobs');artifacts=api.listed(get,f'actions/runs/{RUN}/artifacts','artifacts')
    actual={j['name']:j for j in jobs};require(set(actual)==set(EXACT_JOBS)|{'baseline-readiness'} and len(actual)==len(jobs),'wrong exact prior job roster')
    for name,id in EXACT_JOBS.items():
        require(actual[name]['id']==id,'wrong prior job ID')
        api.validate_job(actual[name],name,ctx,success=True)
    require(actual['baseline-readiness']['id']==161830978592 and actual['baseline-readiness']['status']=='completed' and actual['baseline-readiness']['conclusion']=='skipped','unexpected prior baseline readiness')
    return ctx,actual,artifacts

def prior_consumer_source(verified_context):
    return {k:verified_context[k] for k in SOURCE_KEYS}

def verify_package_bytes(slot,raw,consumer_raw,p):
    info=p['entries'][slot];files=m.strict_zip(slot,raw,info)
    name=m.SLOTS[slot][2]
    pair=json.loads(files['pr-candidate-pair.json']);source=json.loads(files['source.json'])
    context={'schemaVersion':1,'sourceSha':SOURCE,'sourceTree':TREE,'baseSha':PRIOR_BASE,'headSha':HEAD,'prNumber':PR,'job':'packaged-'+slot,'runId':str(RUN),'attempt':'1','oldVersion':'0.15.111','oldSourceSha':'12e765ef63790bd41900bcd0164e088ae2a8b520','oldReleaseTag':'fork-v0.15.111','candidateVersion':'0.15.112','channel':'unpublished-disposable-pr-candidate','releaseVerified':False,'stableUpdaterContinuity':False,'caseAdmitted':False}
    require(source=={**context,'platform':slot,'configDigest':sha(files['config.json'])} and set(pair)==set(context)|{'platform','oldAsset','candidateAsset','signing'} and all(pair[k]==v for k,v in context.items()) and pair['platform']==slot,'wrong exact prior sealed pair source')
    require(pair['candidateAsset']=={'name':name,'bytes':len(files[name]),'sha256':sha(files[name]),'signatureSha256':sha(files[name+'.sig'])} and pair['signing']=={'oldStableSignatureVerified':True,'ephemeralCandidateSignatureVerified':True,'candidatePublicKeySha256':sha(files['candidate.key.pub']),'candidateConfigSha256':sha(files['config.json'])},'wrong sealed installer/signatures')
    consumer_info=p['consumers'][slot]
    require(len(consumer_raw)==consumer_info['metadataSize'] and sha(consumer_raw)==consumer_info['sha256'],'wrong actual prior consumer bytes')
    with prior_parser.strict_archive(consumer_raw,consumer_info) as z:
        report=json.loads(z.read(f'packaged-{slot}-evidence.json'));require(z.read('pr-candidate-pair.json')==files['pr-candidate-pair.json'] and report['sourceSha']==SOURCE and report['githubRunId']==str(RUN) and report['packagePair']['pair']==pair and len(report['checks'])==consumer_info['checks'] and all(x['result']=='passed' for x in report['checks']),'prior actual package consumer/source mismatch')
        profiles=[json.loads(z.read('profile-preservation-'+phase+'.json')) for phase in ('old','upgrade','rollback')]
        require(all(sum(v is True for v in x.values())==7 for x in profiles) and len({x['sessionSha256'] for x in profiles})==1,'prior profile preservation mismatch')
        windows=[json.loads(z.read(n)) for n in z.namelist() if n.startswith('window-identity-') and n.endswith('.json')]
        require(len(windows)==3 and len({x['initial']['pid'] for x in windows})==3,'prior actual window identities mismatch')
    # Only after full source, pair, asset and actual consumer verification above,
    # emit the exact cross-language eight-field source receipt.
    prior_source=prior_consumer_source(context)
    return files,pair,{'artifact':{k:consumer_info[k] for k in ('artifactId','name','metadataSize','sha256')},'source':prior_source,'checks':consumer_info['checks'],'originalProducer':info,'candidateAsset':pair['candidateAsset'],'historicalOnly':True}

def package(slot,p,ctx,jobs,artifacts,get,logs):
    job=jobs['packaged-'+slot]
    build=api.exact_one(job['steps'],f'Build and verify one disposable candidate installer ({slot})','candidate build')
    consumer=api.exact_one(job['steps'],{'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}[slot],'actual prior consumer')
    require(all(x['status']=='completed' and x['conclusion']=='success' for x in (build,consumer)),'prior package/consumer incomplete')
    return verify_package_bytes(slot,prior_parser.raw_archive(p['entries'][slot],ctx,artifacts,job,get,logs),prior_parser.raw_archive(p['consumers'][slot],ctx,artifacts,job,get,logs),p)

def reuse_proof(slot,p,now,files,pair,consumer):
    require(set(consumer['source'])==set(SOURCE_KEYS) and all(consumer['source'][k]==pair[k] for k in SOURCE_KEYS),'wrong exact serialized prior source receipt')
    return dict(schemaVersion=1,policy=POLICY,producerRunId=RUN,producerAttempt=1,producerJobId=SLOTS[slot][0],producerHeadSha=HEAD,producerSourceSha=SOURCE,producerSourceTree=TREE,artifact=p['entries'][slot],priorPairSha256=sha(files['pr-candidate-pair.json']),currentSource=now,priorCandidateAsset=pair['candidateAsset'],priorConsumer=consumer,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)

def stage(slot):
    now=current(slot);p=pins();ctx,jobs,artifacts=prior()
    files,pair,consumer=package(slot,p,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    root=pathlib.Path(os.environ['RUNNER_TEMP']).resolve()/'ge-pr-candidate-reuse'
    require(not root.exists() and not root.is_symlink(),'preexisting candidate reuse download');root.mkdir(mode=0o700)
    for n,data in files.items():
        with (root/n).open('xb') as f:f.write(data)
    proof=reuse_proof(slot,p,now,files,pair,consumer)
    with (root/'reuse-provenance.json').open('x') as f:json.dump(proof,f,indent=2);f.write('\n')
    print('Exact #365 prior sealed candidate authenticated; current signature verification and actual new isolated consumer required.')

def verify_native_archive(slot,raw,pin):
    # Isolated existing strict marker parser, bound only to exact #365 source;
    # original historical policy constants restored after use.
    old=(m.NATIVE_SOURCE,m.NATIVE_TREE,m.NATIVE_RUN)
    m.NATIVE_SOURCE=SOURCE;m.NATIVE_TREE=TREE;m.NATIVE_RUN=RUN
    try:return m.verify_native_archive(slot,raw,pin)
    finally:m.NATIVE_SOURCE,m.NATIVE_TREE,m.NATIVE_RUN=old

def verify_native(env=os.environ,get=api.metadata_get,logs=api.read_upload_job_log,get_pr=None):
    now=current('linux',env,native=True,get=get_pr);p=pins();ctx,jobs,artifacts=prior(get);results={}
    prev=git('show',BASE+':'+WORKFLOW).decode();curr=git('show','HEAD:'+WORKFLOW).decode()
    for slot in SLOTS:
        pin=p['native'][slot];job=jobs['native-'+slot]
        normalize_native_recipe(m.native_job_section(prev,slot),m.native_job_section(curr,slot),pin)
        actual=api.exact_one(job['steps'],pin['step'],'actual prior native consumer')
        require(actual['status']=='completed' and actual['conclusion']=='success','prior native consumer failed')
        raw=prior_parser.raw_archive(pin,ctx,artifacts,job,get,logs)
        results[slot]={'jobId':job['id'],'artifact':{k:pin[k] for k in ('artifactId','name','metadataSize','sha256')},**verify_native_archive(slot,raw,pin)}
    return dict(schemaVersion=1,scope='retained exact #365 actual prior native regression; no fresh native or frozen credit',originalRun=RUN,originalHead=HEAD,originalSource=SOURCE,originalTree=TREE,currentSource=now,historicalResults=results,freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False)

def native_repin():
    proof=verify_native()
    receipt=pathlib.Path(os.environ['RUNNER_TEMP'])/'ge-pr-native-repin.json'
    with receipt.open('x') as f:json.dump(proof,f,indent=2);f.write('\n')
    with pathlib.Path(os.environ['GITHUB_OUTPUT']).open('a') as f:f.write('skip_native_build=true\n')
    print('Exact #365 prior native regression retained, no fresh native or canonical credit.')
