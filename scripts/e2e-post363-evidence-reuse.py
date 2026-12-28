"""Reviewed successor of #363 only: immutable same-product evidence and test maintenance.
Fresh package signatures/consumers still required; native evidence historical only.
"""
import importlib.util,json,os,pathlib,re,subprocess
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('post362_reuse',HERE/'e2e-post362-evidence-reuse.py')
prev=importlib.util.module_from_spec(spec);spec.loader.exec_module(prev)
old=prev.old;m=old.m;api=old.api;require=old.require;git=old.git;text=old.text;sha=old.sha
PRIOR_MERGE='fbfb7e081b4f180fd20bb7cbbcc634606b1d193e';TREE='dc64ebc7c64ddebf52e99417c72a8111e4c700fc'
CURRENT_BASE='fbfb7e081b4f180fd20bb7cbbcc634606b1d193e'
LATEST_HEAD='c0f607f9b99e47c531635338a90ab20cd0de520a';LATEST_SOURCE='4394dcf30003e019e0db1381c0a5b6656e751708';LATEST_RUN=52256519069
BRANCH='test/e2e-historical-diagnostics-restart-maintenance';POLICY='post363-exact-evidence-maintenance-package-reuse';PIN_FILE='test/e2e/packaged/post363-evidence-reuse.json';WORKFLOW=old.WORKFLOW
PRIOR_FINGERPRINT='1cb3ccade25e5e2f4ce6b6569914b1e30fded04c4f15f0fa613db523e02c7f4a'
PACKAGE_JOBS={'linux':161599857175,'windows':161599857212,'macos':161599857139};NATIVE_JOB=161599857046
PACKAGE_PINS={'linux':(18033922535,908881,'d7122c823e182bc72a8d1369af09c6dd0bf1fb2f766122481b98bf68658b9c10',44,3),'windows':(18034665929,135139,'68eacf5c212e047be66019eed7fdd5b65a3aa148894343ebb29ce9380db3ffc4',21,5),'macos':(18034641610,349403,'5e0aa86f2d1dcad6d0245c5f2adfa5bd16c94cc8c2ec2b4a1ffb67bc81704c69',32,3)}
NATIVE_PIN=(18033004684,1445,'ec2a08b60ba43f776c3c20ee4ee4ac556b04a6d74d7f022f12b1ce9edcf0543e',1)
NO_BUILD_BRANCH=f"(github.head_ref == '{BRANCH}' || github.ref_name == '{BRANCH}')"
OTHER_BRANCH=f"github.head_ref != '{BRANCH}' && github.ref_name != '{BRANCH}'"
NATIVE_GATE=prev.NATIVE_GATE.replace(prev.OTHER_BRANCH.encode(),f"{prev.OTHER_BRANCH} && {OTHER_BRANCH}".encode(),1)
NATIVE_DENY_STEP=(f"      - name: Refuse native compilation for diagnostics restart evidence branch\n        if: {NO_BUILD_BRANCH}\n        shell: bash\n        run: exit 1\n").encode()
def normalize_native_recipe(before,after):
    require(before.count(prev.NATIVE_GATE)==after.count(NATIVE_GATE)==1 and before.count(prev.NATIVE_DENY_STEP)==after.count(prev.NATIVE_DENY_STEP)==1 and after.count(NATIVE_DENY_STEP)==1,'wrong exact post363 native fail-closed gate')
    require(after.replace(NATIVE_GATE,prev.NATIVE_GATE).replace(NATIVE_DENY_STEP,b'')==before,'wrong native recipe beyond exact additional no-build guard')
    return before

def load_reviewed_scope(root):
    file=root/'scripts/e2e-historical-proof-scope.py'
    spec=importlib.util.spec_from_file_location('post363_scope_dispatcher',file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    require(hasattr(module,'load_post363_scope'),'exact reviewed post363 scope guard absent')
    scope=module.load_post363_scope(root)
    require(scope.BASE==CURRENT_BASE and scope.BRANCH==BRANCH,'wrong exact reviewed scope base/branch')
    return scope

def verify_pr(pr,number,head):
    require(type(number) is int and number>363 and pr.get('number',number)==number and pr['base']['ref']=='master' and pr['base']['sha']==CURRENT_BASE and pr['head']['ref']==BRANCH and pr['head']['sha']==head and all(pr[k]['repo']['id']==api.REPO_ID and pr[k]['repo']['full_name']==api.REPO for k in ('base','head')),'wrong exact post363 base/head or repo')

def live_pr_get(endpoint):
    require(re.fullmatch(r'pulls/[1-9]\d*',endpoint),'unexpected live PR endpoint')
    env={k:v for k,v in os.environ.items() if k not in ('GH_DEBUG','DEBUG')};env.update(GH_HOST='github.com',GH_PROMPT_DISABLED='1')
    r=subprocess.run(['gh','api','--method','GET',f'repos/{api.REPO}/{endpoint}'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180,env=env)
    require(r.returncode==0,'read-only exact live PR metadata unavailable')
    return r.stdout

def validate_pinfile():
    expected=dict(schemaVersion=1,base=CURRENT_BASE,priorMerge=PRIOR_MERGE,tree=TREE,branch=BRANCH,latestRun=LATEST_RUN,latestHead=LATEST_HEAD,latestSource=LATEST_SOURCE,entries=old.pins()['entries'],consumers={k:{**pin(k),'checks':PACKAGE_PINS[k][4]} for k in PACKAGE_PINS},native=pin('native'))
    require(json.loads(pathlib.Path(PIN_FILE).read_bytes())==expected,'wrong exact reviewed post363 package pin file')

def current(slot,env=os.environ,native=False,get=live_pr_get):
    runner='Linux' if native else old.SLOTS[slot][2];job='proof_scope' if native else 'packaged-'+slot
    e=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_bytes());pr=e['pull_request'];head=pr['head']['sha'];number=e['number']
    require(type(number) is int and number>363,'wrong exact successor event number')
    ref=f'refs/pull/{number}/merge'
    require(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')==runner and env.get('GITHUB_JOB')==job and env.get('GITHUB_REPOSITORY')==api.REPO and env.get('GITHUB_REPOSITORY_ID')==str(api.REPO_ID),'wrong hosted post363 context')
    require(env.get('GITHUB_EVENT_NAME')=='pull_request' and env.get('GITHUB_REF')==ref and env.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+WORKFLOW+'@'+ref,'wrong exact post363 workflow')
    verify_pr(pr,number,head)
    live=json.loads(get(f'pulls/{number}'));verify_pr(live,number,head)
    require(live['number']==number and live['state']=='open' and live['merged'] is False,'wrong live exact PR number/state')
    source=text('rev-parse','HEAD');tree=text('rev-parse','HEAD^{tree}')
    require(all(m.H40.fullmatch(v) for v in (source,head,tree)) and source==env['GITHUB_SHA']==env['GITHUB_WORKFLOW_SHA'] and text('show','-s','--format=%P','HEAD').split()==[CURRENT_BASE,head] and text('rev-parse',head+'^{tree}')==tree and not text('status','--porcelain','--untracked-files=no'),'wrong or dirty current checkout')
    require(text('rev-parse',PRIOR_MERGE+'^{tree}')==TREE and text('show','-s','--format=%P',PRIOR_MERGE)==prev.BASE,'wrong exact #363 squash parent/tree')
    require(m.fingerprint_rows(git('ls-tree','-rz',PRIOR_MERGE),prev.REUSE_PATHS|set(prev.PROOF_PINS))==PRIOR_FINGERPRINT,'prior exact #363 input fingerprint changed')
    require(text('rev-parse',CURRENT_BASE+'^{tree}') and subprocess.run(['git','merge-base','--is-ancestor',PRIOR_MERGE,CURRENT_BASE],timeout=15).returncode==0,'wrong current reviewed base chain')
    changed=set(git('diff','--name-only','--no-renames','-z',CURRENT_BASE,source).decode().split('\0'))-{''}
    root=pathlib.Path.cwd();scope=load_reviewed_scope(root)
    require(scope.verify_scope(root,CURRENT_BASE,source,changed,True,True) is True,'exact reviewed current scope missing')
    prior=scope.fingerprint(root,CURRENT_BASE);now=scope.fingerprint(root,source)
    require(prior==now,'post363 product/build input changed')
    require(live['merge_commit_sha']==source,'live PR merge source changed')
    validate_pinfile()
    run=env['GITHUB_RUN_ID'];attempt=env['GITHUB_RUN_ATTEMPT'];require(re.fullmatch(r'[1-9]\d*',run) and int(run)>LATEST_RUN and re.fullmatch(r'[1-9]\d*',attempt),'wrong new run')
    return dict(sourceSha=source,sourceTree=tree,baseSha=CURRENT_BASE,headSha=head,prNumber=number,job=job,runId=run,attempt=attempt,inputFingerprint=now,priorInputFingerprint=prior)

def latest(get=api.metadata_get):
    ctx=dict(run=LATEST_RUN,attempt=1,head=LATEST_HEAD,source=LATEST_SOURCE);run=json.loads(get(f'actions/runs/{LATEST_RUN}'));commit=json.loads(get('git/commits/'+LATEST_SOURCE))
    require(run['id']==LATEST_RUN and run['run_attempt']==1 and run['head_sha']==LATEST_HEAD and run['head_branch']==prev.BRANCH and run['event']=='pull_request' and run['path'].split('@')[0]==WORKFLOW and run['repository']['id']==api.REPO_ID and run['head_repository']['id']==api.REPO_ID and run['status']=='completed' and run['conclusion']=='success','wrong exact latest #363 successful workflow')
    m.verify_prior_merge(commit,dict(source=LATEST_SOURCE,tree=TREE,base=prev.BASE,head=LATEST_HEAD));jobs=api.listed(get,f'actions/runs/{LATEST_RUN}/attempts/1/jobs','jobs');artifacts=api.listed(get,f'actions/runs/{LATEST_RUN}/artifacts','artifacts')
    expected={'contract':161599856756,'renderer':161599857320,'proof_scope':NATIVE_JOB,**{'packaged-'+k:v for k,v in PACKAGE_JOBS.items()}}
    skipped={'native-linux':161600199623,'native-macos':161600199609,'native-windows':161600199488,'baseline-readiness':161604656261};actual={j['name']:j for j in jobs}
    require(set(actual)==set(expected)|set(skipped) and len(actual)==len(jobs),'wrong latest complete job roster')
    for name,id in expected.items():
        require(actual[name]['id']==id,'wrong latest successful job');api.validate_job(actual[name],name,ctx,success=True)
    for name,id in skipped.items():
        require(actual[name]['id']==id and actual[name]['status']=='completed' and actual[name]['conclusion']=='skipped','unexpected latest native/readiness job')
    return ctx,actual,artifacts

def latest_context(job):
    return dict(sourceSha=LATEST_SOURCE,sourceTree=TREE,baseSha=prev.BASE,headSha=LATEST_HEAD,prNumber=363,job=job,runId=str(LATEST_RUN),attempt='1')
def pin(slot):
    p=NATIVE_PIN if slot=='native' else PACKAGE_PINS[slot];name=f'e2e-pr-native-repin-{LATEST_RUN}-attempt-1' if slot=='native' else f'e2e-packaged-{slot}-{LATEST_RUN}-attempt-1'
    return dict(artifactId=p[0],name=name,metadataSize=p[1],sha256=p[2],members=p[3])

def check_current(now,job):
    require(all(now[k]==v for k,v in latest_context(job).items()) and now['inputFingerprint']==now['priorInputFingerprint']==PRIOR_FINGERPRINT,'wrong latest #363 source/fingerprint')

def latest_package(slot,files,pair,oldconsumer,ctx,jobs,artifacts,get,logs):
    job=jobs['packaged-'+slot]
    for name,conclusion in [(f'Build and verify one disposable candidate installer ({slot})','skipped'),(f'Authenticate exact prior sealed candidate ({slot})','success'),('Reverify prior candidate signatures and stage current consumer','success'),({'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}[slot],'success')]:
        step=api.exact_one(job['steps'],name,'latest actual consumer step');require(step['status']=='completed' and step['conclusion']==conclusion,'wrong latest package consumer/build step')
    info=pin(slot);raw=old.raw_archive(info,ctx,artifacts,job,get,logs)
    with old.strict_archive(raw,info) as z:
        load=lambda n:json.loads(z.read(n));current_pair=load('pr-candidate-pair.json');r=load('reuse-provenance.json');report=load(f'packaged-{slot}-evidence.json');check_current(r['currentSource'],job['name'])
        require(z.read('prior-producer-pair.json')==files['pr-candidate-pair.json'] and all(current_pair[k]==v for k,v in latest_context(job['name']).items()) and current_pair['reuse']==r and current_pair['candidateAsset']==pair['candidateAsset']==r['priorCandidateAsset'] and current_pair['oldAsset']==pair['oldAsset'] and current_pair['signing']==pair['signing'],'wrong latest pair and sealed original')
        require(r['policy']==prev.POLICY and r['artifact']==old.pins()['entries'][slot] and (r['producerRunId'],r['producerAttempt'],r['producerJobId'],r['producerHeadSha'],r['producerSourceSha'],r['producerSourceTree'])==(old.RUN,1,old.SLOTS[slot][0],old.HEAD,old.SOURCE,old.TREE) and r['priorPairSha256']==sha(files['pr-candidate-pair.json']) and r['priorConsumer']==oldconsumer,'wrong original sealed producer chain')
        require(all(current_pair[k] is False for k in ('releaseVerified','stableUpdaterContinuity','caseAdmitted')) and all(r[k] is False for k in ('caseResultsReused','releaseVerified','stableUpdaterContinuity','caseAdmitted')) and current_pair['signing']['oldStableSignatureVerified'] is current_pair['signing']['ephemeralCandidateSignatureVerified'] is True,'wrong signature/credit flags')
        require(report['sourceSha']==LATEST_SOURCE and report['githubRunId']==str(LATEST_RUN) and report['packagePair']['pair']==current_pair and len(report['checks'])==PACKAGE_PINS[slot][4] and all(x['result']=='passed' for x in report['checks']),'wrong latest actual package report')
        profiles=[load('profile-preservation-'+x+'.json') for x in ('old','upgrade','rollback')];require(all(sum(v is True for v in x.values())==7 for x in profiles) and len({x['sessionSha256'] for x in profiles})==1,'wrong latest profile preservation')
        windows=[load(n) for n in z.namelist() if n.startswith('window-identity-') and n.endswith('.json')];require(len(windows)==3 and len({x['initial']['pid'] for x in windows})==3,'wrong latest actual window identities')
    return dict(artifact={k:v for k,v in info.items() if k!='members'},source=latest_context(job['name']),checks=PACKAGE_PINS[slot][4],candidateAsset=pair['candidateAsset'],originalProducer=r['artifact'],historicalOnly=True)

def stage(slot):
    now=current(slot);p=old.pins();ctx,jobs,artifacts=old.prior();files,pair,oldconsumer=old.package(slot,p,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    ctx,jobs,artifacts=prev.latest();prevconsumer=prev.latest_package(slot,files,pair,oldconsumer,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    ctx,jobs,artifacts=latest();consumer=latest_package(slot,files,pair,prevconsumer,ctx,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
    root=pathlib.Path(os.environ['RUNNER_TEMP']).resolve()/'ge-pr-candidate-reuse';require(not root.exists() and not root.is_symlink(),'preexisting candidate reuse download');root.mkdir(mode=0o700)
    for n,data in files.items():
        with (root/n).open('xb') as f:f.write(data)
    proof=dict(schemaVersion=1,policy=POLICY,producerRunId=old.RUN,producerAttempt=1,producerJobId=old.SLOTS[slot][0],producerHeadSha=old.HEAD,producerSourceSha=old.SOURCE,producerSourceTree=old.TREE,artifact=p['entries'][slot],priorPairSha256=sha(files['pr-candidate-pair.json']),currentSource=now,priorCandidateAsset=pair['candidateAsset'],priorConsumer=consumer,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
    (root/'reuse-provenance.json').write_text(json.dumps(proof,indent=2)+'\n')
    print('Authenticated original #362 sealed package and successful #362 and #363 consumer chain; fresh signatures and consumer required.')

def verify_latest_success_reports(ctx,jobs,artifacts,get,logs):
    for key,info in [('contract',dict(artifactId=18034487604,name=f'e2e-contract-{LATEST_RUN}-attempt-1',metadataSize=271714,sha256='aa76004086bb5550a7686b9dda52b4830cbfe80269211af2fb85c3cd33521505',members=3)),('renderer',dict(artifactId=18033064388,name=f'e2e-renderer-{LATEST_RUN}-attempt-1',metadataSize=15452080,sha256='830ac82ca28ca7497226062504ac82abe90141f96151d95e1a0c6a8e39cfe2f9',members=113))]:
        raw=old.raw_archive(info,ctx,artifacts,jobs[key],get,logs)
        with old.strict_archive(raw,info) as z:
            report=json.loads(z.read(key+'-case-evidence.json'))
            require(report['sourceSha']==LATEST_SOURCE and report['sourceTree']==TREE and report['githubRunId']==str(LATEST_RUN) and report['sourceIdentity']['productEquivalent'] is False and report['sourceIdentity']['releaseVerified'] is False,'wrong latest full report source')
            if key=='contract':
                b=z.read('vitest-report.json');v=json.loads(b);require(sha(b)==report['reportSha256']=='cf78f85209e4ef9197497727c13f1b57fd2e7e04f6f9f5dbf2b8b11e101b5fde' and v['success'] is True and v['numTotalTests']==v['numPassedTests']==5730 and v['numFailedTests']==v['numPendingTests']==v['numTodoTests']==0 and report['outcome']=='passed' and report['exitCode']==0,'wrong actual latest Contract proof')
            else:
                s=json.loads(z.read('browser-suite-result.json'));require(report['outcome']=='subchecks-passed' and report['errors']==[] and len(report['checks'])==156 and all(x['result']=='passed' for x in report['checks']) and s['conclusion']=='passed' and s['sourceSha']==LATEST_SOURCE and s['sourceTree']==TREE and s['sourceRun']==str(LATEST_RUN) and len(s['steps'])==16 and all(x['conclusion']=='passed' and x.get('exitCode',0)==0 for x in s['steps']),'wrong actual latest Renderer proof')

def verify_native(env=os.environ,get=api.metadata_get,logs=api.read_upload_job_log,get_pr=live_pr_get):
    now=current('linux',env,native=True,get=get_pr);p=old.pins();ctx,jobs,artifacts=old.prior(get,logs);results={}
    previous=git('show',prev.BASE+':'+WORKFLOW).decode();prior363=git('show',PRIOR_MERGE+':'+WORKFLOW).decode();base=git('show',CURRENT_BASE+':'+WORKFLOW).decode();curr=git('show','HEAD:'+WORKFLOW).decode()
    require(base==prior363,'current reviewed base changed native/workflow bytes')
    for slot in old.SLOTS:
        pin_old=p['native'][slot];job=jobs['native-'+slot];old_section=m.native_job_section(previous,slot);before=m.native_job_section(prior363,slot);after=m.native_job_section(curr,slot)
        require(normalize_native_recipe(before,after)==before and sha(prev.normalize_native_recipe(old_section,before))==pin_old['jobHash'],'wrong matched prior native recipe hash')
        step=api.exact_one(job['steps'],pin_old['step'],'prior actual native consumer');require(step['status']=='completed' and step['conclusion']=='success','prior actual native failure')
        raw=old.raw_archive(pin_old,ctx,artifacts,job,get,logs);results[slot]={'jobId':job['id'],'artifact':{k:pin_old[k] for k in ('artifactId','name','metadataSize','sha256')},**old.verify_native_archive(slot,raw,pin_old)}
    c,j,a=prev.latest(get);prev.verify_latest_success_reports(c,j,a,get,logs);previous_info=prev.pin('native');raw=old.raw_archive(previous_info,c,a,j['proof_scope'],get,logs)
    with old.strict_archive(raw,previous_info) as z:
        require(z.namelist()==['ge-pr-native-repin.json'],'wrong prior #362 native receipt roster');r=json.loads(z.read('ge-pr-native-repin.json'));prev.check_current(r['currentSource'],'proof_scope')
        require((r['originalRun'],r['originalHead'],r['originalSource'],r['originalTree'])==(old.RUN,old.HEAD,old.SOURCE,old.TREE) and all(r[k] is False for k in ('freshNativeRun','nativeCredit','caseAdmitted','releaseVerified')) and r['historicalResults']==results,'prior #362 native receipt differs from original raw')
    expected_previous=dict(artifact={k:v for k,v in previous_info.items() if k!='members'},source=prev.latest_context('proof_scope'),historicalOnly=True)
    ctx,jobs,artifacts=latest(get);verify_latest_success_reports(ctx,jobs,artifacts,get,logs);job=jobs['proof_scope']
    for name in ('Authenticate exact already-exercised','Require exact no-native-build receipt for historical evidence branch'):
        step=api.exact_one(job['steps'],name,'latest native repin');require(step['status']=='completed' and step['conclusion']=='success','latest native repin failed')
    info=pin('native');raw=old.raw_archive(info,ctx,artifacts,job,get,logs)
    with old.strict_archive(raw,info) as z:
        require(z.namelist()==['ge-pr-native-repin.json'],'wrong latest native receipt roster');r=json.loads(z.read('ge-pr-native-repin.json'));check_current(r['currentSource'],'proof_scope')
        require((r['originalRun'],r['originalHead'],r['originalSource'],r['originalTree'])==(old.RUN,old.HEAD,old.SOURCE,old.TREE) and all(r[k] is False for k in ('freshNativeRun','nativeCredit','caseAdmitted','releaseVerified')) and r['historicalResults']==results and r['priorConsumer']==expected_previous,'latest #363 native receipt differs from original raw or preceding receipt')
    return dict(schemaVersion=1,scope='exact post363 evidence-maintenance re-pin; original actual native retained; no fresh native/frozen/canonical credit',originalRun=old.RUN,originalHead=old.HEAD,originalSource=old.SOURCE,originalTree=old.TREE,currentSource=now,historicalResults=results,priorConsumer=dict(artifact={k:v for k,v in info.items() if k!='members'},source=latest_context('proof_scope'),historicalOnly=True),freshNativeRun=False,nativeCredit=False,caseAdmitted=False,releaseVerified=False)

def native_repin():
    proof=verify_native();receipt=pathlib.Path(os.environ['RUNNER_TEMP'])/'ge-pr-native-repin.json'
    with receipt.open('x') as f:json.dump(proof,f,indent=2);f.write('\n')
    with pathlib.Path(os.environ['GITHUB_OUTPUT']).open('a') as f:f.write('skip_native_build=true\n')
    print('Original #362 native and exact successful #362/#363 receipts authenticated; no fresh native or official credit.')
