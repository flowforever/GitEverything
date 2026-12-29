"""Exact #374 sealed packages and #376 completed C/R retention. No build, launch or credit."""
import hashlib,importlib.util,io,json,os,pathlib,re,stat,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/name);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
api=module('e2e-historical-proof-primitives.py');scope=module('e2e-post375-evidence-scope.py')
req=api.require
BASE=scope.BASE; BRANCH=scope.BRANCH
P374={'run':52478316020,'attempt':1,'head':'1b7c5a39b1fa1f9dcc9d3ac5104af1cd51e3482d','source':'5ce174f314c95912402fbfff50438d9d3003d1ac'}
T374='98748702d4e37e2bee89f7a7e012f672f0955771';B374='451178ee5276f644dbaa52ae249d1614aafba603'
P376={'run':52491131309,'attempt':1,'head':'a0e2241eaada3c6dad0d24d76c087b1004207604','source':'c304017ef92d07f35f859c5eee258ff649d12ced'}
T376='79578a71a7517be33c567876bdf9b9db1c81e7c7'
DOCS={'.github/workflows/deploy-user-manual.yml','README.md','docs/extension-development.md','user-manual/build.mjs','user-manual/developers/build.mjs','user-manual/developers/build.test.mjs','user-manual/developers/developer.css','user-manual/developers/developer.js'}
ROWS={
 'linux':(162346380342,'GitDesktop-Flowforever-linux-x86_64.AppImage',3,(18127627664,105636307,'3b7adbd454cc89017692facabf6b76bcec64c8f1b069ae7cf40241315b1c3202',6),(18127443517,904928,'3c862c9f1fcc49d5603f4e41016b9272e1a495481e1ceee03dc4951ad66ba454',42)),
 'windows':(162346380230,'GitDesktop-Flowforever-windows-x86_64.exe',5,(18126868560,20680057,'9493d34d86f8d5854205039ae9dbac209fc48e32f8a961dfd8eaf94eb60af56d',6),(18126728875,131809,'32dff95fdd2e5d3f57fb16be49a31c1a843081c135a103456bb914b94227e5bf',19)),
 'macos':(162346380426,'GitDesktop-Flowforever-macos-universal.dmg',3,(18129804450,54460053,'cb360fae8680dcd658f6a533be40577207ec12bd60df2fc3119e9d481228424c',6),(18130569737,346051,'d262cae4b852855b971d50b9107baa8337193c6ae7bb26b13707d45207270f40',30))}
CR={'contract':(162389278437,(18131363310,275082,'e92fc17718e8b7e3f54b931a45af77e79653160efff0edb7362c58b5a6f310ea',3),'Full Vitest run with explicit named contract subchecks'),
    'renderer':(162389278186,(18132401552,15462975,'392a385301da611b5c106fe955a6c1e00680d4390a8f9a812bf10a3d5f167a9d',120),'Run all existing renderer suites on production components')}
NATIVE={
 'linux':(162346580215,(18127531283,1408514,'7e99400abda599aa750615f1711113467fabc2e14055af367155587e5d132745',42),'Actual Tauri GUI + native folder picker and isolated Git index',{'native-case-evidence.json':('a86027430e99b4623d7631d629c521afc49160802305526c3ffeb7cc9abd522c',19)}),
 'windows':(162346580127,(18128122265,1199033,'38cda58d0488bb30f2bee0dbb3ccc4e96741e72efece46c3fe3fdef98e55c475',43),'Actual WebView2 GUI plus isolated Git index',{'native-case-evidence.json':('e0ab9d1a98a5f6586727ba314408afe7e205b36919729b9ff2ee56f93a25b25d',19)}),
 'macos':(162346580167,(18129411311,1836346,'5f5a59024f31402c6bb886b44096b8b29fe1045f3716ccfb97e6569467d8ff86',45),'Actual WKWebView GUI with isolated fixture and Git index',{'native-fresh-case-evidence.json':('97b64b265842cd653e1294a9c28c57ccf6c21991478b2b9bc5725a2b0ece66f4',1),'native-seeded-case-evidence.json':('e3ff16225ced7e57e6c649964990b31ec214897d87e7a8ab4b04a39dd7c7d3bf',18)})}
CONSUMER={'linux':'Launch both actual pinned AppImages offline','windows':'Actual NSIS install, in-place upgrade, launch and uninstall','macos':'Actual DMG copy, replacement and visible bundle window'}
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*a):return scope.git(ROOT,*a).decode().strip()
def validate_source():
    for ctx,tree,base in ((P374,T374,B374),(P376,T376,BASE)):
        req(git('rev-parse',ctx['source']+'^{tree}')==tree and git('show','-s','--format=%P',ctx['source']).split()==[base,ctx['head']],'wrong exact prior tested Git source')
    req(git('rev-parse',BASE+'^{tree}')==scope.TREE and git('show','-s','--format=%P',BASE)=='b3eb50b17c378b52a8b91d6db27099b4c30776d2','wrong actual #374 squash')
    post='b3eb50b17c378b52a8b91d6db27099b4c30776d2'
    req(git('show','-s','--format=%P',post)==B374,'wrong docs-only predecessor')
    req(scope.paths(ROOT,P374['source'],BASE)==scope.paths(ROOT,B374,post)==DOCS,'not exact tested-to-master docs-only delta')
    for n in DOCS:
        req(git('ls-tree',P374['source'],'--',n)==git('ls-tree',B374,'--',n) and git('ls-tree',BASE,'--',n)==git('ls-tree',post,'--',n),'docs-only equivalence bytes changed')
    head=git('rev-parse','HEAD')
    req(scope.paths(ROOT,P376['source'],head)==CORRECTION,'prior Contract/Renderer inputs changed')
    req(git('show','-s','--format=%P',git('rev-parse','HEAD^2')).split()==[P376['head']],'not exact single correction ancestry')
    scope.payload(ROOT,BASE,head)
# Four workflow checksum updates plus regression guard, source guard/test, two new proof files.
CORRECTION={'.github/workflows/e2e-catalog.yml','.github/workflows/e2e-regression.yml','.github/workflows/preview-updater-check.yml','.github/workflows/push-preview.yml','scripts/e2e-post375-evidence-scope.py','scripts/e2e-post375-evidence-scope.test.py','scripts/e2e-post375-retained-regression.py','scripts/e2e-post375-retained-regression.test.py'}
def context(run,ctx,branch,status):
    req(run['id']==ctx['run'] and run['run_attempt']==1 and run['head_sha']==ctx['head'] and run['head_branch']==branch and run['event']=='pull_request' and run['path'].split('@')[0]==api.WORKFLOW and run['repository']['id']==run['head_repository']['id']==api.REPO_ID and run['status']=='completed' and run['conclusion']==status,'wrong exact retained run')
def step(job,name):
    x=api.exact_one(job['steps'],name,'prior consumer step');req(x['status']=='completed' and x['conclusion']=='success','prior step not green')
def upload(log,name,info):
    s=log.decode('utf-8');start=list(re.finditer(r'Uploading artifact: '+re.escape(name)+r'\.zip(?:\r?\n|$)',s));end=list(re.finditer(r'Artifact '+re.escape(name)+r' successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)',s))
    req(len(start)==len(end)==1 and start[0].end()<end[0].start() and end[0][1]==str(info['artifactId']),'wrong exact producer upload')
    span=s[start[0].end():end[0].start()];req('Uploading artifact:' not in span and re.findall(r'SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)',span)==[info['sha256']],'wrong exact upload digest')
def metadata(get,log,ctx,artifacts,job,pin,name):
    aid,size,digest,_=pin;info={'artifactId':aid,'metadataSize':size,'sha256':digest,'name':name}
    found=api.exact_one(artifacts,name,'retained artifact');direct=json.loads(get(f'actions/artifacts/{aid}'))
    req(api.validate_artifact(found,name,ctx)==api.validate_artifact(direct,name,ctx)==info and found['workflow_run']['head_repository_id']==direct['workflow_run']['head_repository_id']==api.REPO_ID,'wrong retained artifact metadata')
    upload(log,name,info)
    return get(f'actions/artifacts/{aid}/zip')
def archive(raw,pin):
    aid,size,digest,number=pin
    req(len(raw)==size and sha(raw)==digest,'retained archive bytes differ')
    z=zipfile.ZipFile(io.BytesIO(raw));rows=z.infolist()
    req(len(rows)==len(set(z.namelist()))==number and sum(row.file_size for row in rows)<=512*1024*1024 and all(not row.is_dir() and not stat.S_ISLNK(row.external_attr>>16) and not pathlib.PurePosixPath(row.filename).is_absolute() and '..' not in pathlib.PurePosixPath(row.filename).parts and '\\' not in row.filename for row in rows) and z.testzip() is None,'unsafe retained ZIP/CRC')
    return z
def load(z,n):return json.loads(z.read(n))
def packages(slot,sealed,consumer):
    _,name,count,s,c=ROWS[slot]
    with archive(sealed,s) as a,archive(consumer,c) as b:
        req(set(a.namelist())=={name,name+'.sig','source.json','config.json','pr-candidate-pair.json','candidate.key.pub'},'wrong sealed roster')
        pair=load(a,'pr-candidate-pair.json');source=load(a,'source.json');e=load(b,f'packaged-{slot}-evidence.json')
        common={'sourceSha':P374['source'],'sourceTree':T374,'headSha':P374['head'],'baseSha':B374,'prNumber':374,'runId':str(P374['run']),'attempt':'1','job':'packaged-'+slot,'platform':slot,'releaseVerified':False,'stableUpdaterContinuity':False,'caseAdmitted':False}
        req(all(pair[k]==source[k]==v for k,v in common.items()) and pair==load(b,'pr-candidate-pair.json')==e['packagePair']['pair'],'wrong sealed and consumer pair')
        req(pair['candidateAsset']=={'name':name,'bytes':len(a.read(name)),'sha256':sha(a.read(name)),'signatureSha256':sha(a.read(name+'.sig'))},'installer digest mismatch')
        req(pair['signing']=={'oldStableSignatureVerified':True,'ephemeralCandidateSignatureVerified':True,'candidatePublicKeySha256':sha(a.read('candidate.key.pub')),'candidateConfigSha256':sha(a.read('config.json'))} and source['configDigest']==sha(a.read('config.json')),'prior verified signature/config receipt mismatch')
        req(e['sourceSha']==P374['source'] and e['githubRunId']==str(P374['run']) and e['platform']==slot and e['packagePair']['candidate'] is True and len(e['checks'])==count and all(x['result']=='passed' for x in e['checks']),'wrong actual package checks')
        profiles=[load(b,'profile-preservation-'+x+'.json') for x in ('old','upgrade','rollback')]
        req(all(sum(v is True for v in x.values())==7 for x in profiles) and len({x['sessionSha256'] for x in profiles})==1,'wrong retained synthetic profile checks')
    return {'sealedArtifact':s[0],'consumerArtifact':c[0],'checks':count,'freshPackageBuild':False,'freshConsumer':False}
def cr(kind,raw):
    _,pin,_=CR[kind]
    with archive(raw,pin) as z:
        if kind=='contract':
            x=load(z,'contract-case-evidence.json');req(x['sourceSha']==P376['source'] and x['sourceTree']==T376 and x['githubRunId']==str(P376['run']) and x['outcome']=='passed' and x['exitCode']==0 and x['actualTests']=={'total':5766,'passed':5766,'failed':0,'pending':0} and x['reportSha256']==sha(z.read('vitest-report.json')),'wrong actual Contract result')
        else:
            x=load(z,'browser-suite-result.json');req(x['sourceSha']==P376['source'] and x['sourceTree']==T376 and x['sourceRun']==str(P376['run']) and x['conclusion']=='passed' and len(x['steps'])==23 and all(y['conclusion']=='passed' and y['exitCode']==0 and y['timedOut'] is False for y in x['steps'][:-1]) and x['steps'][-1]['name']=='renderer-case-evidence' and x['steps'][-1]['conclusion']=='passed','wrong actual Renderer result')
    return {'artifact':pin[0],'freshExecution':False}
def native(slot,raw):
    _,pin,_,reports=NATIVE[slot]
    with archive(raw,pin) as z:
        req({n for n in z.namelist() if n.endswith('case-evidence.json')}==set(reports),'wrong exact native report roster')
        total=0
        for n,(digest,count) in reports.items():
            data=z.read(n);req(sha(data)==digest,'wrong native report digest');r=json.loads(data)
            req(r['schemaVersion']==1 and r['platform']==slot and r['layer']=='native' and r['githubRunId']==str(P374['run']) and r['sourceSha']==P374['source'] and r['sourceTree']==T374 and r['outcome']=='subchecks-passed','wrong prior native report identity')
            identity=r['sourceIdentity'];req(identity['sourceSha']==P374['source'] and identity['sourceTree']==T374 and identity['productEquivalent'] is False and identity['releaseVerified'] is False,'wrong native source scope')
            req(len(r['checks'])==count and all(x['result']=='passed' and isinstance(x['details'],dict) for x in r['checks']),'wrong exact native check roster')
            if slot=='macos':
                req(r['phase']==('fresh' if 'fresh' in n else 'seeded') and r['runtimeMacDataStoreIdentityApplied'] is True and r['instrumentation']==load(z,'test-instrumentation.json') and r['instrumentation']['sourceSha']==P374['source'] and r['instrumentation']['existingPackageIdentitiesUnchanged'] is True,'wrong actual Mac native instrumentation')
            total+=count
        req(total==19,'incomplete exact native checks')
    return {'nativeArtifact':pin[0],'checks':total,'freshExecution':False}
def exact_native_job(slot,jobs):
    jid,_,name,_=NATIVE[slot];jobname='native-'+slot
    j=api.exact_one(jobs,jobname,'exact retained native job');req(j['id']==jid,'wrong exact native job ID');api.validate_job(j,jobname,P374);step(j,name)
    return j
def exact_pr_route(e):
    return e.get('GITHUB_EVENT_NAME')=='pull_request' and e.get('GITHUB_HEAD_REF')==BRANCH and e.get('GITHUB_REF')=='refs/pull/376/merge'
def local(directory):
    raw=lambda pin:(directory/f'sec002-retained-{pin[0]}.zip').read_bytes()
    return {**{s:packages(s,raw(x[3]),raw(x[4])) for s,x in ROWS.items()},**{s:cr(s,raw(x[1])) for s,x in CR.items()},**{'native-'+s:native(s,raw(x[1])) for s,x in NATIVE.items()}}
def live(get=api.metadata_get,logs=api.read_upload_job_log):
    out={}
    for ctx,branch,status in ((P374,'fix/agent-transcript-mr-close-selection','success'),(P376,BRANCH,'cancelled')):
        run=ctx['run'];context(json.loads(get(f'actions/runs/{run}')),ctx,branch,status)
        jobs=api.listed(get,f'actions/runs/{run}/attempts/1/jobs','jobs');arts=api.listed(get,f'actions/runs/{run}/artifacts','artifacts')
        chosen=ROWS if ctx==P374 else CR
        for slot,row in chosen.items():
            jobname='packaged-'+slot if ctx==P374 else slot
            j=api.exact_one(jobs,jobname,'retained exact job');req(j['id']==row[0],'wrong retained job ID');api.validate_job(j,jobname,ctx)
            log=logs(f'actions/jobs/{j["id"]}/logs')
            if ctx==P374:
                step(j,f'Build and verify one disposable candidate installer ({slot})');step(j,CONSUMER[slot])
                a=metadata(get,log,ctx,arts,j,row[3],f'unpublished-pr-candidate-{slot}-{run}-attempt-1')
                b=metadata(get,log,ctx,arts,j,row[4],f'e2e-packaged-{slot}-{run}-attempt-1')
                out[slot]=packages(slot,a,b)
            else:
                step(j,row[2]);out[slot]=cr(slot,metadata(get,log,ctx,arts,j,row[1],f'e2e-{slot}-{run}-attempt-1'))
        if ctx==P374:
            for slot,row in NATIVE.items():
                j=exact_native_job(slot,jobs)
                log=logs(f'actions/jobs/{j["id"]}/logs')
                out['native-'+slot]=native(slot,metadata(get,log,ctx,arts,j,row[1],f'e2e-native-{slot}-{run}-attempt-1'))
    return out
def main():
    e=os.environ
    req(e.get('GITHUB_JOB')=='proof_scope' and e.get('RUNNER_OS')=='Linux' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and exact_pr_route(e) and e.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+api.WORKFLOW+'@refs/pull/376/merge' and e.get('GITHUB_WORKFLOW_SHA')==e.get('GITHUB_SHA') and scope.classify(ROOT,e),'wrong retained scope')
    for ref in (P374['source'],P376['source']):
        import subprocess
        if subprocess.run(['git','cat-file','-e',ref+'^{commit}'],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:subprocess.run(['git','fetch','--no-tags','https://github.com/flowforever/GitEverything.git',ref],cwd=ROOT,check=True,timeout=120)
    validate_source()
    result=live()
    print(json.dumps({'retained':result,'caseAdmitted':False,'freshNativeCredit':False,'signedReleaseCredit':False},sort_keys=True))
if __name__=='__main__':main()
