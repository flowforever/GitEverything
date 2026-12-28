"""Reviewed successor of #362 only: immutable same-product historical evidence update.
Fresh package signatures/consumers still required; native evidence historical only.
"""
import importlib.util,json,os,pathlib,re,subprocess
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('pr362_reuse',HERE/'e2e-pr362-package-reuse.py')
old=importlib.util.module_from_spec(spec);spec.loader.exec_module(old)
m=old.m;api=old.api;require=old.require;git=old.git;text=old.text;sha=old.sha
BASE='a3561f64e70c341bf88a2aac978aeb42d7605a43';TREE='09f3b9acbc0baef3ed18b2f5372e6be21d558124'
LATEST_HEAD='b128e0c18b5e99b34fa8a4d46c9d229a7c37424e';LATEST_SOURCE='2d53053ba0bdbe854672c90ebbab764c08e2a156';LATEST_RUN=52241484497
BRANCH='test/e2e-historical-ten-additional-layers';POLICY='post362-exact-evidence-only-package-reuse';PIN_FILE='test/e2e/packaged/post362-evidence-reuse.json';WORKFLOW=old.WORKFLOW
PRIOR_FINGERPRINT='7cff551a5f5f888af977c6ebe2e37ef4ef0a8d636fc2ffb321495886e3ccd71a'
PACKAGE_JOBS={'linux':161551739461,'windows':161551739596,'macos':161551739494};NATIVE_JOB=161551739591
PACKAGE_PINS={'linux':(18027313510,908601,'b55ed5eeb4d677248f30f747d7d7ba7f996e21ce833790a6daeb7579b5443df2',44,3),'windows':(18029125142,134895,'d2f6e77214f797a87c42438f9c04eb554f415ceae307706553430e976f6fb0b2',21,5),'macos':(18027578242,349152,'60fd86a5b7f465c6f92555480b54534fefc2df4a9dcd3d515bb5c5ab149f9e13',32,3)}
NATIVE_PIN=(18026869208,1219,'ca27aeba2168353156d1aa8e85d5ca3f3eebe4ee0333f40f3d33c8bb40e65e88',1)
REUSE_PATHS={WORKFLOW,PIN_FILE,'scripts/e2e-post362-evidence-reuse.py','scripts/e2e-post362-evidence-reuse.test.py','scripts/e2e-pr-package-candidate-reuse.py','scripts/e2e-pr-package-candidate.mjs','scripts/e2e-pr-package-candidate.test.mjs','scripts/e2e-packaged-pair.py','scripts/e2e-packaged-pair.test.py'}|{".github/workflows/push-preview.yml","scripts/e2e-historical-proof-scope.py","scripts/e2e-post362-preview-no-build.py","scripts/e2e-post362-preview-no-build.test.py"}
PROOF_PINS={'.github/workflows/e2e-catalog.yml': '100644 blob 1a66767433eee426ee6fc51b75cdac0fdaf80197', 'docs/quality/E2E-HISTORICAL-359-ADDITIONAL-LAYERS.md': '100644 blob 0e3e757ce7bea21feef85ef870289b226a30bdbf', 'docs/quality/E2E-HISTORICAL-AGENT-PROGRESS-CONTRACT.md': '100644 blob a70471dc1981ec06911e2de1fd0a019193030cca', 'scripts/e2e-historical-359-additional-layers-audit.py': '100644 blob a9d5b821efff47fa82e3bf75069a395094e625c5', 'scripts/e2e-historical-359-additional-layers-audit.test.py': '100644 blob 32344e6e85b93a1f68c0fd57cc2c0036b330c417', 'scripts/e2e-historical-agent-progress-contract-audit.py': '100644 blob f0b8697760f414dd996308231d9b3ec4d30f73c8', 'scripts/e2e-historical-agent-progress-contract-audit.test.py': '100644 blob cf89a78ecac5e6f4a136345e00a1a1cc5b6448e6', 'test/e2e/catalog/historical-359-additional-layers-candidates.json': '100644 blob b8a92a12ea3aa0595db7d1f3cb3a7e751841eead', 'test/e2e/catalog/historical-359-additional-layers-proof.json': '100644 blob 0c2de5ee16b22432874602aa9630bef81a00737a', 'test/e2e/catalog/historical-agent-progress-contract-candidates.json': '100644 blob a92f9f75e2caf283b05ac528c2e8b36dd505b719', 'test/e2e/catalog/historical-agent-progress-contract-proof.json': '100644 blob 7530005a38923c3c2b26d174554be80980e45db2', 'scripts/e2e-historical-proof-primitives.py': '100644 blob d6ab557ab9343959717ed06b2503e971f989a1e1', 'scripts/e2e-historical-git-diff-proof-scope.test.py': '100644 blob 24fcc9c9dfeea33f2c82881f6cefd6d708faf9fb', 'scripts/e2e-historical-frozen-batch-proof-scope.test.py': '100644 blob 6bf0d69885a621626825f3031e14e6ebe6c9b256'}
CONDITION=f"(github.event_name == 'pull_request' && github.event.pull_request.head.ref == '{BRANCH}' && github.event.pull_request.base.sha == '{BASE}')"
NO_BUILD_BRANCH=f"(github.head_ref == '{BRANCH}' || github.ref_name == '{BRANCH}')"
OTHER_BRANCH=f"github.head_ref != '{BRANCH}' && github.ref_name != '{BRANCH}'"
NATIVE_GATE=old.NATIVE_GATE_362.replace(b"always() &&",f"always() && {OTHER_BRANCH} &&".encode(),1)
NATIVE_DENY_STEP=(f"      - name: Refuse native compilation for historical evidence branch\n        if: {NO_BUILD_BRANCH}\n        shell: bash\n        run: exit 1\n").encode()
def normalize_native_recipe(before,after):
    require(before.count(old.NATIVE_GATE_362)==after.count(NATIVE_GATE)==1 and after.count(NATIVE_DENY_STEP)==1,'wrong native fail-closed gate')
    require(after.replace(NATIVE_GATE,old.NATIVE_GATE_362).replace(NATIVE_DENY_STEP,b'')==before,'wrong native recipe beyond exact no-build guards')
    return before.replace(old.NATIVE_GATE_362,m.NATIVE_GATE_REPIN_361)

def verify_scope_delta(changed,blobs):
    require(changed==REUSE_PATHS|set(PROOF_PINS),'wrong exact post362 reviewed evidence path roster')
    require(blobs==PROOF_PINS,'wrong exact reviewed evidence blob')

def verify_pr(pr,number,head):
    require(type(number) is int and number>362 and pr.get('number',number)==number and pr['base']['ref']=='master' and pr['base']['sha']==BASE and pr['head']['ref']==BRANCH and pr['head']['sha']==head and all(pr[k]['repo']['id']==api.REPO_ID and pr[k]['repo']['full_name']==api.REPO for k in ('base','head')),'wrong exact post362 base/head or repo')

def live_pr_get(endpoint):
    require(re.fullmatch(r'pulls/[1-9]\d*',endpoint),'unexpected live PR endpoint')
    env={k:v for k,v in os.environ.items() if k not in ('GH_DEBUG','DEBUG')};env.update(GH_HOST='github.com',GH_PROMPT_DISABLED='1')
    r=subprocess.run(['gh','api','--method','GET',f'repos/{api.REPO}/{endpoint}'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180,env=env)
    require(r.returncode==0,'read-only exact live PR metadata unavailable')
    return r.stdout

def validate_pinfile():
    expected=dict(schemaVersion=1,base=BASE,tree=TREE,branch=BRANCH,latestRun=LATEST_RUN,latestHead=LATEST_HEAD,latestSource=LATEST_SOURCE,entries=old.pins()['entries'],consumers={k:{**pin(k),'checks':PACKAGE_PINS[k][4]} for k in PACKAGE_PINS},native=pin('native'))
    require(json.loads(pathlib.Path(PIN_FILE).read_bytes())==expected,'wrong exact reviewed post362 package pin file')

def current(slot,env=os.environ,native=False,get=live_pr_get):
    runner='Linux' if native else old.SLOTS[slot][2];job='proof_scope' if native else 'packaged-'+slot
    e=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes());pr=e['pull_request'];head=pr['head']['sha'];number=e['number']
    require(type(number) is int and number>362,'wrong exact successor event number')
    ref=f'refs/pull/{number}/merge'
    require(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')==runner and env.get('GITHUB_JOB')==job and env.get('GITHUB_REPOSITORY')==api.REPO and env.get('GITHUB_REPOSITORY_ID')==str(api.REPO_ID),'wrong hosted post362 context')
    require(env.get('GITHUB_EVENT_NAME')=='pull_request' and env.get('GITHUB_REF')==ref and env.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+WORKFLOW+'@'+ref,'wrong exact post362 workflow')
    verify_pr(pr,number,head)
    live=json.loads(get(f'pulls/{number}'));verify_pr(live,number,head)
    require(live['number']==number and live['state']=='open' and live['merged'] is False,'wrong live exact PR number/state')
    source=text('rev-parse','HEAD');tree=text('rev-parse','HEAD^{tree}')
    require(all(m.H40.fullmatch(v) for v in (source,head,tree)) and source==env['GITHUB_SHA']==env['GITHUB_WORKFLOW_SHA'] and text('show','-s','--format=%P','HEAD').split()==[BASE,head] and text('rev-parse',head+'^{tree}')==tree and not text('status','--porcelain','--untracked-files=no'),'wrong or dirty current checkout')
    require(text('rev-parse',BASE+'^{tree}')==TREE and text('show','-s','--format=%P',BASE)==old.BASE,'wrong exact #362 squash parent/tree')
    require(m.fingerprint_rows(git('ls-tree','-rz',BASE),old.ALLOWED)==PRIOR_FINGERPRINT,'prior exact #362 input fingerprint changed')
    changed=set(git('diff','--name-only','--no-renames','-z',BASE,source).decode().split('\0'))-{''}
    verify_scope_delta(changed,{path:text('ls-tree',source,'--',path).split('\t')[0] for path in PROOF_PINS})
    prior=m.fingerprint_rows(git('ls-tree','-rz',BASE),changed);now=m.fingerprint_rows(git('ls-tree','-rz',source),changed)
    require(prior==now,'post362 product/build input changed')
    require(live['merge_commit_sha']==source,'live PR merge source changed')
    validate_pinfile()
    run=env['GITHUB_RUN_ID'];attempt=env['GITHUB_RUN_ATTEMPT'];require(re.fullmatch(r'[1-9]\d*',run) and int(run)>LATEST_RUN and re.fullmatch(r'[1-9]\d*',attempt),'wrong new run')
    return dict(sourceSha=source,sourceTree=tree,baseSha=BASE,headSha=head,prNumber=number,job=job,runId=run,attempt=attempt,inputFingerprint=now,priorInputFingerprint=prior)

def latest(get=api.metadata_get):
    ctx=dict(run=LATEST_RUN,attempt=1,head=LATEST_HEAD,source=LATEST_SOURCE);run=json.loads(get(f'actions/runs/{LATEST_RUN}'));commit=json.loads(get('git/commits/'+LATEST_SOURCE))
    require(run['id']==LATEST_RUN and run['run_attempt']==1 and run['head_sha']==LATEST_HEAD and run['head_branch']==old.BRANCH and run['event']=='pull_request' and run['path'].split('@')[0]==WORKFLOW and run['repository']['id']==api.REPO_ID and run['head_repository']['id']==api.REPO_ID and run['status']=='completed' and run['conclusion']=='success','wrong exact latest #362 successful workflow')
    m.verify_prior_merge(commit,dict(source=LATEST_SOURCE,tree=TREE,base=old.BASE,head=LATEST_HEAD));jobs=api.listed(get,f'actions/runs/{LATEST_RUN}/attempts/1/jobs','jobs');artifacts=api.listed(get,f'actions/runs/{LATEST_RUN}/artifacts','artifacts')
    expected={'contract':161551739117,'renderer':161551739419,'proof_scope':NATIVE_JOB,**{'packaged-'+k:v for k,v in PACKAGE_JOBS.items()}}
    skipped={'native-linux':161551958434,'native-macos':161551958707,'native-windows':161551959367,'baseline-readiness':161555338624};actual={j['name']:j for j in jobs}
    require(set(actual)==set(expected)|set(skipped) and len(actual)==len(jobs),'wrong latest complete job roster')
    for name,id in expected.items():
        require(actual[name]['id']==id,'wrong latest successful job');api.validate_job(actual[name],name,ctx,success=True)
    for name,id in skipped.items():
        require(actual[name]['id']==id and actual[name]['status']=='completed' and actual[name]['conclusion']=='skipped','unexpected latest native/readiness job')
    return ctx,actual,artifacts

def latest_context(job):
    return dict(sourceSha=LATEST_SOURCE,sourceTree=TREE,baseSha=old.BASE,headSha=LATEST_HEAD,prNumber=362,job=job,runId=str(LATEST_RUN),attempt='1')
def pin(slot):
    p=NATIVE_PIN if slot=='native' else PACKAGE_PINS[slot];name=f'e2e-pr-native-repin-{LATEST_RUN}-attempt-1' if slot=='native' else f'e2e-packaged-{slot}-{LATEST_RUN}-attempt-1'
    return dict(artifactId=p[0],name=name,metadataSize=p[1],sha256=p[2],members=p[3])

def check_current(now,job):
    require(all(now[k]==v for k,v in latest_context(job).items()) and now['inputFingerprint']==now['priorInputFingerprint']==PRIOR_FINGERPRINT,'wrong latest #362 source/fingerprint')

def latest_package(slot,files,pair,oldconsumer,ctx,jobs,artifacts,get,logs):
    job=jobs['packaged-'+slot]
    for name,conclusion in [(f'Build and verify one disposable candidate installer ({slot})','skipped'),(f'Authenticate exact prior sealed candidate ({slot})','success'),('Reverify prior candidate signatures and stage current consumer','success'),({'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}[slot],'success')]:
        step=api.exact_one(job['steps'],name,'latest actual consumer step');require(step['status']=='completed' and step['conclusion']==conclusion,'wrong latest package consumer/build step')
    info=pin(slot);raw=old.raw_archive(info,ctx,artifacts,job,get,logs)
    with old.strict_archive(raw,info) as z:
        load=lambda n:json.loads(z.read(n));current_pair=load('pr-candidate-pair.json');r=load('reuse-provenance.json');report=load(f'packaged-{slot}-evidence.json');check_current(r['currentSource'],job['name'])
        require(z.read('prior-producer-pair.json')==files['pr-candidate-pair.json'] and all(current_pair[k]==v for k,v in latest_context(job['name']).items()) and current_pair['reuse']==r and current_pair['candidateAsset']==pair['candidateAsset']==r['priorCandidateAsset'] and current_pair['oldAsset']==pair['oldAsset'] and current_pair['signing']==pair['signing'],'wrong latest pair and sealed original')
        require(r['policy']==old.POLICY and r['artifact']==old.pins()['entries'][slot] and (r['producerRunId'],r['producerAttempt'],r['producerJobId'],r['producerHeadSha'],r['producerSourceSha'],r['producerSourceTree'])==(old.RUN,1,old.SLOTS[slot][0],old.HEAD,old.SOURCE,old.TREE) and r['priorPairSha256']==sha(files['pr-candidate-pair.json']) and r['priorConsumer']==oldconsumer,'wrong original sealed producer chain')
        require(all(current_pair[k] is False for k in ('releaseVerified','stableUpdaterContinuity','caseAdmitted')) and all(r[k] is False for k in ('caseResultsReused','releaseVerified','stableUpdaterContinuity','caseAdmitted')) and current_pair['signing']['oldStableSignatureVerified'] is current_pair['signing']['ephemeralCandidateSignatureVerified'] is True,'wrong signature/credit flags')
        require(report['sourceSha']==LATEST_SOURCE and report['githubRunId']==str(LATEST_RUN) and report['packagePair']['pair']==current_pair and len(report['checks'])==PACKAGE_PINS[slot][4] and all(x['result']=='passed' for x in report['checks']),'wrong latest actual package report')
        profiles=[load('profile-preservation-'+x+'.json') for x in ('old','upgrade','rollback')];require(all(sum(v is True for v in x.values())==7 for x in profiles) and len({x['sessionSha256'] for x in profiles})==1,'wrong latest profile preservation')
        windows=[load(n) for n in z.namelist() if n.startswith('window-identity-') and n.endswith('.json')];require(len(windows)==3 and len({x['initial']['pid'] for x in windows})==3,'wrong latest actual window identities')
    return dict(artifact={k:v for k,v in info.items() if k!='members'},source=latest_context(job['name']),checks=PACKAGE_PINS[slot][4],candidateAsset=pair['candidateAsset'],originalProducer=r['artifact'],historicalOnly=True)

def stage(slot):
    now=current(slot);p=old.pins();ctx,jobs,artifacts=old.prior();files,pair,oldconsumer=old.package(slot,p,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    ctx,jobs,artifacts=latest();consumer=latest_package(slot,files,pair,oldconsumer,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    root=pathlib.Path(os.environ['RUNNER_TEMP']).resolve()/'ge-pr-candidate-reuse';require(not root.exists() and not root.is_symlink(),'preexisting candidate reuse download');root.mkdir(mode=0o700)
    for n,data in files.items():
        with (root/n).open('xb') as f:f.write(data)
    proof=dict(schemaVersion=1,policy=POLICY,producerRunId=old.RUN,producerAttempt=1,producerJobId=old.SLOTS[slot][0],producerHeadSha=old.HEAD,producerSourceSha=old.SOURCE,producerSourceTree=old.TREE,artifact=p['entries'][slot],priorPairSha256=sha(files['pr-candidate-pair.json']),currentSource=now,priorCandidateAsset=pair['candidateAsset'],priorConsumer=consumer,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
    (root/'reuse-provenance.json').write_text(json.dumps(proof,indent=2)+'\n')
    print('Authenticated original #362 sealed package and successful latest consumer; fresh signatures and consumer required.')

def verify_latest_success_reports(ctx,jobs,artifacts,get,logs):
    for key,info in [('contract',dict(artifactId=18028911094,name=f'e2e-contract-{LATEST_RUN}-attempt-1',metadataSize=271063,sha256='1b02adc4c916710dbe793d3015a01efe81a2dd5bd0ef642a448231355d32a6dd',members=3)),('renderer',dict(artifactId=18028237279,name=f'e2e-renderer-{LATEST_RUN}-attempt-1',metadataSize=15453049,sha256='6439fc30e9cee15a550bc48e4949b11e49a158847769dee68cdfe88a7f113de0',members=113))]:
        raw=old.raw_archive(info,ctx,artifacts,jobs[key],get,logs)
        with old.strict_archive(raw,info) as z:
            report=json.loads(z.read(key+'-case-evidence.json'))
            require(report['sourceSha']==LATEST_SOURCE and report['sourceTree']==TREE and report['githubRunId']==str(LATEST_RUN) and report['sourceIdentity']['productEquivalent'] is False and report['sourceIdentity']['releaseVerified'] is False,'wrong latest full report source')
            if key=='contract':
                b=z.read('vitest-report.json');v=json.loads(b);require(sha(b)==report['reportSha256']=='3063c2b292d7912719f37f0c3081bb74936097ef236ed5de667eef8014d0d408' and v['success'] is True and v['numTotalTests']==v['numPassedTests']==5730 and v['numFailedTests']==v['numPendingTests']==v['numTodoTests']==0 and report['outcome']=='passed' and report['exitCode']==0,'wrong actual latest Contract proof')
            else:
                s=json.loads(z.read('browser-suite-result.json'));require(report['outcome']=='subchecks-passed' and report['errors']==[] and len(report['checks'])==156 and all(x['result']=='passed' for x in report['checks']) and s['conclusion']=='passed' and s['sourceSha']==LATEST_SOURCE and s['sourceTree']==TREE and s['sourceRun']==str(LATEST_RUN) and len(s['steps'])==16 and all(x['conclusion']=='passed' and x.get('exitCode',0)==0 for x in s['steps']),'wrong actual latest Renderer proof')

def verify_native(env=os.environ,get=api.metadata_get,logs=api.read_upload_job_log,get_pr=live_pr_get):
    now=current('linux',env,native=True,get=get_pr);p=old.pins();ctx,jobs,artifacts=old.prior(get,logs);results={}
    prev=git('show',BASE+':'+WORKFLOW).decode();curr=git('show','HEAD:'+WORKFLOW).decode()
    for slot in old.SLOTS:
        pin_old=p['native'][slot];job=jobs['native-'+slot];before=m.native_job_section(prev,slot);after=m.native_job_section(curr,slot)
        require(sha(normalize_native_recipe(before,after))==pin_old['jobHash'],'wrong prior scoped native recipe hash')
        step=api.exact_one(job['steps'],pin_old['step'],'prior actual native consumer');require(step['status']=='completed' and step['conclusion']=='success','prior actual native failure')
        raw=old.raw_archive(pin_old,ctx,artifacts,job,get,logs);results[slot]={'jobId':job['id'],'artifact':{k:pin_old[k] for k in ('artifactId','name','metadataSize','sha256')},**old.verify_native_archive(slot,raw,pin_old)}
    ctx,jobs,artifacts=latest(get);verify_latest_success_reports(ctx,jobs,artifacts,get,logs);job=jobs['proof_scope'];step=api.exact_one(job['steps'],'Authenticate exact already-exercised','latest native repin');require(step['status']=='completed' and step['conclusion']=='success','latest native repin failed')
    info=pin('native');raw=old.raw_archive(info,ctx,artifacts,job,get,logs)
    with old.strict_archive(raw,info) as z:
        require(z.namelist()==['ge-pr-native-repin.json'],'wrong native receipt roster');r=json.loads(z.read('ge-pr-native-repin.json'));check_current(r['currentSource'],'proof_scope')
        require((r['originalRun'],r['originalHead'],r['originalSource'],r['originalTree'])==(old.RUN,old.HEAD,old.SOURCE,old.TREE) and all(r[k] is False for k in ('freshNativeRun','nativeCredit','caseAdmitted','releaseVerified')) and r['historicalResults']==results,'latest native receipt differs from original raw')
    return dict(schemaVersion=1,scope='exact post362 evidence-only re-pin; original actual native retained; no fresh native/frozen/canonical credit',originalRun=old.RUN,originalHead=old.HEAD,originalSource=old.SOURCE,originalTree=old.TREE,currentSource=now,historicalResults=results,priorConsumer=dict(artifact={k:v for k,v in info.items() if k!='members'},source=latest_context('proof_scope'),historicalOnly=True),freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False)

def native_repin():
    proof=verify_native();receipt=pathlib.Path(os.environ['RUNNER_TEMP'])/'ge-pr-native-repin.json'
    with receipt.open('x') as f:json.dump(proof,f,indent=2);f.write('\n')
    with pathlib.Path(os.environ['GITHUB_OUTPUT']).open('a') as f:f.write('skip_native_build=true\n')
    print('Original #362 native and latest exact receipt authenticated; no fresh native or official credit.')
