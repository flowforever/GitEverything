"""Windows/macOS immutable frozen instrumented build producer and consumer.
Manual test-only functional track; no signed-release or current recompilation claim.
"""
import hashlib,importlib.util,json,os,pathlib,platform,re,shutil,struct,subprocess,sys,tomllib
from pathlib import Path
HERE=Path(__file__).resolve().parent

def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
common=load('e2e-native-frozen-reuse');old=common.old;api=old.api;overlay=load('e2e-prepare-embedded');require=old.require
SCOPE='immutable-frozen-desktop-webdriver-functional-only'
PLATFORMS={'windows':('Windows','gitdesktop.exe','windows-2025'),'macos':('macOS','gitdesktop','macos-26-intel')}
SCENARIOS={'windows': ('core', 'desktop-branch-history', 'desktop-stash-complete', 'desktop-worktree-cross-repo', 'desktop-picker-clone', 'desktop-global-worktrees', 'desktop-diagnostics', 'desktop-repo-ingress', 'desktop-sync-failure', 'desktop-worktree-follow', 'desktop-repo-menu', 'desktop-diagnostics-export', 'desktop-security-preview', 'desktop-repo-external', 'desktop-repo-file-manager','desktop-app-profile-batch','desktop-preferences','desktop-repo-edge-native'), 'macos': ('core', 'desktop-branch-history', 'desktop-stash-complete', 'desktop-worktree-cross-repo', 'desktop-global-worktrees', 'desktop-diagnostics', 'desktop-sync-failure', 'desktop-worktree-follow', 'desktop-repo-menu', 'desktop-diagnostics-export', 'desktop-security-preview', 'desktop-repo-external', 'desktop-repo-file-manager','desktop-app-profile-batch','desktop-preferences','desktop-repo-edge-native', 'desktop-repo-clone-macos', 'desktop-repo-ingress-macos','desktop-repo-clipboard','desktop-tools-local-task')}
MEMBERS={'manifest.json','test-config.json','test-instrumentation.json','test-instrumentation.patch','overlay-Cargo.lock','frontend-dist.json','build.log'}
PIN_PATH=HERE.parent/'test/e2e/native/frozen-desktop-build-pins.json'
LOCKS=old.LOCK_PATHS

def command(*args,cwd=None):
    exe=shutil.which(args[0]);require(exe is not None,'missing tool '+args[0]);return subprocess.check_output([exe,*args[1:]],cwd=cwd,text=True,timeout=45).strip()
def digest(b):return hashlib.sha256(b).hexdigest()
def canonical(obj):return (json.dumps(obj,sort_keys=True,indent=2)+'\n').encode()
def read_plan(p=PIN_PATH):
    v=json.loads(p.read_text());require(set(v)=={'schemaVersion','windows','macos'} and v['schemaVersion']==1,'invalid producer plan')
    for p in PLATFORMS:
        row=v[p];require(row.get('mode') in ('produce-once','reuse'),'unknown explicit producer plan')
        if row['mode']=='produce-once':require(set(row)=={'mode'},'unexpected unpinned build plan')
        else:
            require(set(row)=={'mode','run','attempt','source','tree','jobId','artifactId','sha256','size','manifestSha256','binarySha256'},'incomplete immutable historical pin')
            require(all(type(row[k]) is int and row[k]>0 for k in ('run','attempt','jobId','artifactId','size')) and row['size']<old.MAX_BUILD,'invalid historical id/size')
            require(all(old.HEX40.fullmatch(row[k]) for k in ('source','tree')) and all(old.HEX64.fullmatch(row[k]) for k in ('sha256','manifestSha256','binarySha256')),'invalid historical hash')
    return v

def current(platform_name=None,env=os.environ):
    require(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('GITHUB_REPOSITORY')==api.REPO and env.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and env.get('GITHUB_REF')==common.REF and env.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+api.WORKFLOW+'@'+common.REF,'wrong exact hosted functional workflow')
    event=json.loads(Path(env['GITHUB_EVENT_PATH']).read_text());require(event.get('ref') in (common.BRANCH,common.REF) and event.get('repository',{}).get('id')==api.REPO_ID and event.get('repository',{}).get('full_name')==api.REPO and event.get('inputs')=={'profile':'daily'},'wrong actual dispatch')
    if platform_name:require(platform_name=='windows' and env.get('RUNNER_OS')=='Windows','wrong exact failure-only desktop runner OS')
    sha=env['GITHUB_SHA'];require(old.HEX40.fullmatch(sha) and sha==env.get('GITHUB_WORKFLOW_SHA')==command('git','rev-parse','HEAD'),'wrong test checkout')
    require(command('git','diff','--name-only','HEAD')=='','modified tracked checkout')
    tree=command('git','rev-parse','HEAD^{tree}');ident=json.loads(command('node','scripts/e2e-source-identity.mjs'));common.validate_current_identity(ident,sha,tree)
    run,attempt=env['GITHUB_RUN_ID'],env['GITHUB_RUN_ATTEMPT'];require(re.fullmatch('[1-9][0-9]*',run) and re.fullmatch('[1-9][0-9]*',attempt),'wrong run attempt')
    return {'run':int(run),'attempt':int(attempt),'source':sha,'tree':tree,'sourceIdentity':ident}

def validate_run(run,commit,ctx,*,historical=False):
    branch=common.HISTORICAL_BRANCH if historical else common.BRANCH
    require(run['id']==ctx['run'] and run['run_attempt']==ctx['attempt'] and run['repository']['id']==api.REPO_ID and run['event']=='workflow_dispatch' and run['head_branch']==branch and run['head_sha']==ctx['source'] and run['path'].split('@')[0]==api.WORKFLOW,'wrong actual producer/current workflow')
    require(commit['sha']==ctx['source'] and commit['tree']['sha']==ctx['tree'],'wrong actual checkout tree')

def identity_from_source(sha,tree):
    require(command('git','rev-parse',sha+'^{tree}')==tree,'historical source object/tree differs')
    # Independently verify product delta against exact frozen baseline, not just
    # metadata inside the previous build. Use current reviewed source policy.
    subprocess.run([shutil.which('node'),'--input-type=module','-e',"import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {isTestOnlyDelta} from './scripts/e2e-source-identity.mjs';const changed=execFileSync('git',['diff','--name-only','--no-renames','-z',process.argv[1],process.argv[2]],{encoding:'utf8'}).split('\\0').filter(Boolean);assert.equal(isTestOnlyDelta(changed),true);",common.BASELINE,sha],check=True)
    return {'sourceSha':sha,'sourceTree':tree,'baselineSha':common.BASELINE,'baselineTree':common.BASE_TREE,'checkedBase':common.BASELINE,'sourceRelation':'exact-product-test-only-delta','productEquivalent':True,'nonTestChanges':[],'releaseVerified':False}

def platform_runtime(p):
    require(platform.machine().lower() in ('amd64','x86_64'),'unsupported native architecture')
    result={'platform':p,'image':{k:os.environ.get(k) for k in ('ImageOS','ImageVersion')},'node':command('node','--version'),'pnpm':command('pnpm','--version')}
    require(all(result['image'].values()),'missing runner image')
    if p=='windows':
        root=Path(os.environ['ProgramFiles(x86)'])/'Microsoft/EdgeWebView/Application';engines=sorted(q for q in root.glob('*/msedgewebview2.exe') if q.is_file())
        require(bool(engines),'actual WebView2 runtime missing');result.update(os=platform.version(),webview2=[{'version':q.parent.name,'sha256':old.filehash(q),'size':q.stat().st_size} for q in engines])
    else:
        result.update(os=command('sw_vers'),arch=command('uname','-m'),sdk=command('xcrun','--sdk','macosx','--show-sdk-version'),xcode=command('xcodebuild','-version'),webkit=command('plutil','-extract','CFBundleVersion','raw','/System/Library/Frameworks/WebKit.framework/Resources/Info.plist'))
        require(result['arch']=='x86_64','actual Intel Mac runtime required')
    return result

def tools(p):
    result={'rustc':command('rustc','-Vv'),'cargo':command('cargo','--version'),'driver':overlay.VERSION,'forkStable':'1','analyticsDisabled':True}
    target='x86_64-pc-windows-msvc' if p=='windows' else 'x86_64-apple-darwin'
    require('host: '+target in result['rustc'],'wrong compiler target');return result

def config(p):
    c={'productName':'GitEverything E2E','identifier':'io.github.flowforever.giteverything.e2e'+('.mac' if p=='macos' else ''),'bundle':{'active':False},'plugins':{'updater':{'endpoints':['https://127.0.0.1:18443/latest.json']}}}
    if p=='macos':
        shipping=json.loads(Path('src-tauri/tauri.conf.json').read_text());w=shipping['app']['windows'];require(len(w)==1 and 'dataStoreIdentifier' not in w[0] and 'appDirectoriesOverride' not in shipping['app'],'unexpected shipping window configuration');c['app']={'windows':w}
    return canonical(c)

def safe_root(root,prefix):
    temp=Path(os.environ['RUNNER_TEMP']).resolve();require(root.resolve()==root and root.parent==temp and root.name.startswith(prefix) and not root.is_symlink(),'wrong isolated hosted path')

def mode(p):
    require((p=='windows' and os.environ.get('GE_WIN_NATIVE_BUILD_ONCE')=='true' and not os.environ.get('GE_MAC_RUNTIME_REUSE_PILOT')) or (p=='macos' and os.environ.get('GE_MAC_RUNTIME_REUSE_PILOT')=='true' and not os.environ.get('GE_WIN_NATIVE_BUILD_ONCE')),'wrong explicit runtime overlay mode')

def first_build_guard(p):
    now=current(p);mode(p);require(read_plan()[p]['mode']=='produce-once','historical reuse plan cannot build')
    # A second manual dispatch cannot silently rebuild after a successful
    # earlier producer, even if the tracked plan was not yet pinned. Read only
    # exact manual workflow/branch runs and inspect the same named builder job.
    import urllib.parse
    branch=urllib.parse.quote(common.BRANCH,safe='')
    for page in range(1,21):
        endpoint=f'repos/{api.REPO}/actions/workflows/e2e-regression.yml/runs?branch={branch}&event=workflow_dispatch&per_page=100&page={page}'
        proc=subprocess.run([shutil.which('gh'),'api','--method','GET',endpoint],capture_output=True,timeout=90,env={k:v for k,v in os.environ.items() if k not in ('GH_DEBUG','DEBUG')})
        require(proc.returncode==0,'cannot independently list prior functional producers')
        response=json.loads(proc.stdout);runs=response['workflow_runs'];require(isinstance(runs,list),'bad workflow run list')
        for run in runs:
            require(run['repository']['id']==api.REPO_ID and run['head_branch']==common.BRANCH and run['event']=='workflow_dispatch' and run['path'].split('@')[0]==api.WORKFLOW,'foreign run in exact branch list')
            if run['id']==now['run'] and run['run_attempt']==now['attempt']:continue
            if run['id']==now['run']:raise ValueError('rerun initial producer refused; use exact immutable pin')
            rows=old.job_list({'run':run['id'],'attempt':run['run_attempt']})
            matching=[j for j in rows if j['name']==job_name(p) and j['status']=='completed' and j['conclusion']=='success']
            require(not matching,'earlier successful producer exists: pin its exact immutable artifact before running cases')
        if len(runs)<100:return
    raise ValueError('prior workflow history exceeds bounded audit')

def prepare(p,root,out):
    current(p);mode(p);require(read_plan()[p]['mode']=='produce-once','reuse plan must never build')
    safe_root(root,'ge-frozen-desktop-overlay-');safe_root(out,'ge-frozen-desktop-build-')
    require(command('git','rev-parse','HEAD',cwd=root)==os.environ['GITHUB_SHA'] and not command('git','status','--porcelain','--untracked-files=no',cwd=root),'wrong overlay source')
    for n,text in overlay.expected_contents(Path.cwd()).items():overlay.write_text(root/n,text)
    (out/'test-config.json').write_bytes(config(p))

def frontend(root):
    require(root.is_dir() and not root.is_symlink(),'missing built frontend');result={}
    for q in sorted(root.rglob('*')):
        require(not q.is_symlink() and q.resolve()==q,'unsafe frontend member')
        if q.is_file():result[q.relative_to(root).as_posix()]={'sha256':old.filehash(q),'size':q.stat().st_size}
        else:require(q.is_dir(),'nonregular frontend entry')
    require('index.html' in result and result['index.html']['size']>0 and any(n.endswith('.js') for n in result),'incomplete built dist');return result

def validate_frontend(data):
    require(isinstance(data,dict) and 'index.html' in data and any(n.endswith('.js') for n in data),'incomplete frontend manifest')
    for n,row in data.items():require(n and not any(x in ('','.','..') for x in n.split('/')) and '\\' not in n and ':' not in n and set(row)=={'sha256','size'} and old.HEX64.fullmatch(row['sha256']) and type(row['size']) is int and row['size']>=0,'invalid frontend manifest member')
    require(data['index.html']['size']>0,'empty index')

def binary_format(p,b):
    if p=='windows':
        require(len(b)>=256 and b[:2]==b'MZ','not PE');o=struct.unpack_from('<I',b,60)[0];require(64<=o<=len(b)-26 and b[o:o+4]==b'PE\0\0' and struct.unpack_from('<H',b,o+4)[0]==0x8664 and struct.unpack_from('<H',b,o+24)[0]==0x20b,'not x64 PE')
    else:require(len(b)>=32 and b[:4]==b'\xcf\xfa\xed\xfe' and struct.unpack_from('<I',b,4)[0]==0x01000007,'not thin Intel Mach-O')

def mac_libraries(binary):
    rows=command('otool','-L',str(binary)).splitlines()[1:];require(rows and all(r.strip().split(' (',1)[0].startswith(('/usr/lib/','/System/Library/')) for r in rows),'non-system native dependency not in artifact');return [r.strip() for r in rows]

def original_locks():return {n:old.filehash(Path(n)) for n in LOCKS}
# Observed in authenticated prior artifact 17978790862, pinned SHA and
# manifest digest in frozen-desktop-build-pins.json. This is a historic byte
# representation only; current source/working files must be exactly LF blob.
HISTORICAL_WINDOWS_LOCKS={'.node-version': 'f6bca0e7f46a94bd3349fdb86511cbec4a9091e409b62dd2d6b8c1fdb9a3ce00', 'package.json': 'eff2a45a15435278b78b37ed7b61896560e2c5e7b4bbe3a1f78113d998262f67', 'pnpm-lock.yaml': 'dde25cc87e0883b731b41c0befd76621524e92f5141ee7808b38e1570b6ffd57', 'src-tauri/Cargo.lock': 'd92170bf85a39ef0515ed2ecf7c9febdcaf7f32a6160ad6a927e7f32265e8d3c', 'src-tauri/Cargo.toml': '1896c42c6b1a49736bddb8e4af1ea50a4740dc521e54f94ec517d6c13bb34c8b', 'src-tauri/tauri.conf.json': 'd9a89d9d48a01edb1bd83840c083a1d117e1b937abf51cf7002aa21d36e99225', 'vite.config.ts': '2970b88b833fc032c41092b9fb131bcc29cd708c17648e8c18ef178808092005'}
def historical_windows_locks(producer,read_blob=None,read_work=None):
    require(producer=={'run':52113413746,'attempt':1,'source':'edf4e6300d27e44cb114235b9b1c8c244c596a01','tree':'6241a5b773eac06eed6c8af057de7a0e91a7e32b'},'wrong exact historical Windows lock source')
    require(command('git','rev-parse',producer['source']+'^{tree}')==producer['tree'],'wrong pinned Windows historical tree')
    require(set(LOCKS)==set(HISTORICAL_WINDOWS_LOCKS),'wrong fixed lock roster')
    def actual_blob(ref,n):
        return subprocess.check_output([shutil.which('git'),'cat-file','blob',ref+':'+n],cwd=HERE.parent,timeout=45)
    def actual_work(n):
        p=HERE.parent/n;require(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink(),'unsafe exact current lock')
        return p.read_bytes()
    read_blob=read_blob or actual_blob;read_work=read_work or actual_work
    result={}
    for n in LOCKS:
        historic=read_blob(producer['source'],n);current=read_blob('HEAD',n);work=read_work(n)
        require(work==current==historic and b'\r' not in historic and b'\0' not in historic and b'\n' in historic,'current/historical exact lock blob differs: '+n)
        result[n]=digest(historic.replace(b'\n',b'\r\n'))
    require(result==HISTORICAL_WINDOWS_LOCKS,'wrong exact historical Windows checkout lock digests')
    return result

def expected_overlay():return {n:digest(s.encode('utf-8')) for n,s in overlay.expected_contents(Path.cwd()).items()}
def job_name(p):return 'NON-ADMISSION frozen desktop producer ('+p+')'
def artifact_name(p,ctx):return f'nonadmission-frozen-desktop-build-{p}-{ctx["run"]}-attempt-{ctx["attempt"]}'
def build_members(p):return MEMBERS|{PLATFORMS[p][1]}

def finalize(p,root,out,get=old.github_get):
    ctx=current(p);mode(p);require(read_plan()[p]['mode']=='produce-once','reuse plan refuses manifest producer');safe_root(root,'ge-frozen-desktop-overlay-');safe_root(out,'ge-frozen-desktop-build-')
    validate_run(json.loads(get(f"actions/runs/{ctx['run']}")),json.loads(get(f"git/commits/{ctx['source']}")),ctx)
    jobs=old.job_list(ctx,get);j=api.exact_one(jobs,job_name(p),'builder job');require(j['status']=='in_progress' and j['run_id']==ctx['run'] and j['run_attempt']==ctx['attempt'],'not exact running builder')
    require(command('git','rev-parse','HEAD',cwd=root)==ctx['source'] and set(command('git','diff','--name-only','HEAD',cwd=root).splitlines())==overlay.PATHS,'unexpected overlay delta')
    expected=expected_overlay();require(all(old.filehash(root/n)==h for n,h in expected.items()),'overlay bytes differ')
    added=overlay.verify_lock(tomllib.loads(Path('src-tauri/Cargo.lock').read_text()),tomllib.loads((root/'src-tauri/Cargo.lock').read_text()))
    require((out/'test-config.json').read_bytes()==config(p) and (out/'build.log').stat().st_size>0,'wrong build config/log')
    b=PLATFORMS[p][1];shutil.copyfile(root/'src-tauri/target/release'/b,out/b);binary_format(p,(out/b).read_bytes()[:4096])
    shutil.copyfile(root/'src-tauri/Cargo.lock',out/'overlay-Cargo.lock')
    patch=subprocess.check_output([shutil.which('git'),'-C',str(root),'diff','--binary','HEAD']);(out/'test-instrumentation.patch').write_bytes(patch)
    (out/'frontend-dist.json').write_bytes(canonical(frontend(root/'dist')))
    ins={'sourceSha':ctx['source'],'sourceTree':ctx['tree'],'driver':'tauri-plugin-wdio-webdriver','version':overlay.VERSION,'instrumented':True,'existingPackageIdentitiesUnchanged':True,'addedPackages':added,'changedPaths':sorted(overlay.PATHS),'patchSha256':digest(patch),'runtimeWindowsProfileIdentity':p=='windows','runtimeMacDataStoreIdentity':p=='macos','runtimeMacProfileIdentity':p=='macos','scope':SCOPE}
    (out/'test-instrumentation.json').write_bytes(canonical(ins));require(set(q.name for q in out.iterdir())==build_members(p)-{'manifest.json'},'wrong producer output members')
    m={'schemaVersion':2,'scope':SCOPE,'platform':p,'producer':ctx,'builderJobId':j['id'],'locks':original_locks(),'overlay':expected,'runtime':platform_runtime(p),'toolchain':tools(p),'binaryLibraries':mac_libraries(out/b) if p=='macos' else [],'files':{n:old.file_record(out/n) for n in sorted(build_members(p)-{'manifest.json'})}}
    require(os.environ.get('VITE_POSTHOG_KEY')=='' and os.environ.get('VITE_POSTHOG_HOST')=='','analytics build env must be scrubbed')
    (out/'manifest.json').write_bytes(canonical(m))

def verify_members(p,files,producer,job,expected_identity,locks,expected,runtime):
    require(set(files)==build_members(p),'wrong desktop artifact members');m=json.loads(files['manifest.json'])
    require(set(m)=={'schemaVersion','scope','platform','producer','builderJobId','locks','overlay','runtime','toolchain','binaryLibraries','files'} and m['schemaVersion']==2 and m['scope']==SCOPE and m['platform']==p,'wrong desktop manifest schema')
    require(m['producer']=={**producer,'sourceIdentity':expected_identity} and m['builderJobId']==job['jobId'],'wrong independent historical producer identity')
    require(m['locks']==locks and m['overlay']==expected and m['runtime']==runtime,'wrong frozen locks, overlay or actual runtime ABI')
    t=m['toolchain'];target='x86_64-pc-windows-msvc' if p=='windows' else 'x86_64-apple-darwin';require(set(t)=={'rustc','cargo','driver','forkStable','analyticsDisabled'} and 'host: '+target in t['rustc'] and t['rustc'].startswith('rustc ') and t['cargo'].startswith('cargo ') and t['driver']==overlay.VERSION and t['forkStable']=='1' and t['analyticsDisabled'] is True,'wrong historical compiler/driver flags')
    require(m['files']=={n:{'sha256':digest(v),'size':len(v)} for n,v in files.items() if n!='manifest.json'} and all(v['size']>0 for v in m['files'].values()),'desktop member digest/size changed')
    require(files['test-config.json']==config(p),'wrong profile-neutral config');validate_frontend(json.loads(files['frontend-dist.json']))
    b=PLATFORMS[p][1];binary_format(p,files[b][:4096]);libs=m['binaryLibraries'];require(p=='windows' and libs==[] or p=='macos' and isinstance(libs,list) and libs and all(x.split(' (',1)[0].startswith(('/usr/lib/','/System/Library/')) for x in libs),'wrong native libraries')
    added=overlay.verify_lock(tomllib.loads(Path('src-tauri/Cargo.lock').read_text()),tomllib.loads(files['overlay-Cargo.lock'].decode()))
    i=json.loads(files['test-instrumentation.json']);require(i['sourceSha']==producer['source'] and i['sourceTree']==producer['tree'] and i['driver']=='tauri-plugin-wdio-webdriver' and i['version']==overlay.VERSION and i['instrumented'] is True and i['existingPackageIdentitiesUnchanged'] is True and i['addedPackages']==added and i['changedPaths']==sorted(overlay.PATHS) and i['patchSha256']==digest(files['test-instrumentation.patch']) and i['runtimeWindowsProfileIdentity']==(p=='windows') and i['runtimeMacDataStoreIdentity']==(p=='macos') and i['runtimeMacProfileIdentity']==(p=='macos') and i['scope']==SCOPE,'wrong historical instrumentation')
    return m

def authenticate(p,dest,get=old.github_get):
    now=current(p);mode(p);safe_root(dest,'ge-frozen-desktop-input-');require(not dest.exists(),'nonfresh input')
    scenario=os.environ.get('GE_FROZEN_DESKTOP_SCENARIO');require(scenario in SCENARIOS[p],'unknown desktop scenario')
    validate_run(json.loads(get(f"actions/runs/{now['run']}")),json.loads(get(f"git/commits/{now['source']}")),now)
    plan=read_plan()[p]
    if plan['mode']=='produce-once':producer={k:now[k] for k in ('run','attempt','source','tree')}
    else:
        producer={k:plan[k] for k in ('run','attempt','source','tree')};require(producer['run']!=now['run'],'reuse requires distinct earlier run')
    validate_run(json.loads(get(f"actions/runs/{producer['run']}")),json.loads(get(f"git/commits/{producer['source']}")),producer,historical=plan['mode']=='reuse')
    historical=identity_from_source(producer['source'],producer['tree']);ctx={**producer,'head':producer['source']}
    job=api.validate_job(api.exact_one(old.job_list(ctx,get),job_name(p),'exact desktop builder'),job_name(p),ctx)
    name=artifact_name(p,producer);listed=api.listed(get,f"actions/runs/{producer['run']}/artifacts",'artifacts');info=api.validate_artifact(api.exact_one(listed,name,'exact desktop artifact'),name,ctx)
    require(info==api.validate_artifact(json.loads(get(f"actions/artifacts/{info['artifactId']}")),name,ctx) and info['metadataSize']<=old.MAX_BUILD,'desktop artifact API list/detail mismatch')
    old.verify_upload_job(get(f"actions/jobs/{job['jobId']}/logs"),name,info);raw=get(f"actions/artifacts/{info['artifactId']}/zip");require(len(raw)==info['metadataSize'],'desktop archive size differs')
    files=old.strict_zip(raw,info['sha256'],old.MAX_BUILD,build_members(p));m=verify_members(p,files,producer,job,historical,historical_windows_locks(producer),expected_overlay(),platform_runtime(p));b=PLATFORMS[p][1]
    if plan['mode']=='reuse':require(plan['jobId']==job['jobId'] and plan['artifactId']==info['artifactId'] and plan['sha256']==info['sha256'] and plan['size']==len(raw) and plan['manifestSha256']==digest(files['manifest.json']) and plan['binarySha256']==digest(files[b]),'historical pinned proof differs')
    dest.mkdir(mode=0o700)
    for n,v in files.items():(dest/n).write_bytes(v)
    proof={'schemaVersion':2,'scope':SCOPE,'platform':p,'scenario':scenario,'currentTest':now,'historicalBuild':{'producer':producer,'sourceIdentity':historical,'job':job,'artifact':info,'manifestSha256':digest(files['manifest.json']),'binarySha256':digest(files[b])},'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False}
    (dest/'frozen-desktop-provenance.json').write_bytes(canonical(proof))
    # Machine-readable immutable pin derived only from independently authenticated
    # actual producer. The controller may adopt it for subsequent Case-only runs.
    pin={'mode':'reuse',**producer,'jobId':job['jobId'],'artifactId':info['artifactId'],'sha256':info['sha256'],'size':info['metadataSize'],'manifestSha256':digest(files['manifest.json']),'binarySha256':digest(files[b])}
    (dest/'frozen-desktop-reuse-pin.json').write_bytes(canonical(pin))

def stage(p,src,fixture,out):
    now=current(p);mode(p);safe_root(src,'ge-frozen-desktop-input-');safe_root(fixture,'ge-native-e2e-' if p=='windows' else 'ge-native-mac.');require(out.resolve()==out and Path(os.environ['RUNNER_TEMP']).resolve() in out.parents,'wrong output directory')
    require(set(q.name for q in src.iterdir())==build_members(p)|{'frozen-desktop-provenance.json','frozen-desktop-reuse-pin.json'},'wrong staged files')
    require(all(q.is_file() and not q.is_symlink() and q.resolve()==q for q in src.iterdir()),'unsafe staged member')
    proof=json.loads((src/'frozen-desktop-provenance.json').read_text());h=proof['historicalBuild'];producer=h['producer'];b=PLATFORMS[p][1]
    require(proof['scope']==SCOPE and proof['platform']==p and proof['currentTest']==now and proof['scenario']==os.environ['GE_FROZEN_DESKTOP_SCENARIO'] and proof['caseResultsReused'] is False and proof['signedReleaseClaim'] is False and proof['currentBuildByteEquivalenceClaim'] is False,'wrong staged current proof')
    files={n:(src/n).read_bytes() for n in build_members(p)};m=verify_members(p,files,producer,h['job'],identity_from_source(producer['source'],producer['tree']),historical_windows_locks(producer),expected_overlay(),platform_runtime(p))
    require(digest(files['manifest.json'])==h['manifestSha256'] and digest(files[b])==h['binarySha256'],'staged build digest changed')
    pin=json.loads((src/'frozen-desktop-reuse-pin.json').read_text());require(pin=={'mode':'reuse',**producer,'jobId':h['job']['jobId'],'artifactId':h['artifact']['artifactId'],'sha256':h['artifact']['sha256'],'size':h['artifact']['metadataSize'],'manifestSha256':h['manifestSha256'],'binarySha256':h['binarySha256']},'staged immutable pin changed')
    target=fixture/b;require(not target.exists() and not target.is_symlink(),'preexisting executable');shutil.copyfile(src/b,target);target.chmod(0o500);require(old.filehash(target)==h['binarySha256'],'actual copied binary differs')
    if p=='macos':require(mac_libraries(target)==m['binaryLibraries'],'native dylib identity changed')
    for n in ('manifest.json','test-config.json','test-instrumentation.json','test-instrumentation.patch','frontend-dist.json','frozen-desktop-provenance.json','frozen-desktop-reuse-pin.json'):
        shutil.copyfile(src/n,out/('frozen-desktop-manifest.json' if n=='manifest.json' else n))

if __name__=='__main__':
    op=sys.argv[1]
    if op=='scope':
        current();plan=read_plan();print('windows_build='+str(plan['windows']['mode']=='produce-once').lower());print('macos_build='+str(plan['macos']['mode']=='produce-once').lower())
    elif op=='first-build-guard':first_build_guard(sys.argv[2])
    elif op in ('prepare','finalize'):globals()[op](sys.argv[2],*(Path(x).resolve() for x in sys.argv[3:]))
    elif op=='fetch':authenticate(sys.argv[2],Path(sys.argv[3]).resolve())
    elif op=='stage':stage(sys.argv[2],*(Path(x).resolve() for x in sys.argv[3:]))
    else:raise ValueError('unknown operation')
