"""Exact dedicated hosted runtime lane guard. No generic invocation route."""
import json,os,pwd,re,stat,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE='0658258c47b681c5439e5fc92bf469b8fe6e8823'
TREE='211ec6e87db320f600665268f0a97c694c803def'
BRANCH='refs/heads/test/plugin-worker-static-closure'
PROFILE='unsigned-static-runtime'
WORKFLOW='.github/workflows/e2e-regression.yml'
HOST_ROOT=Path('/home/runner/work/GitEverything/GitEverything')
HOST_TEMP=Path('/home/runner/work/_temp')
HOST_EVENT=HOST_TEMP/'_github_workflow/event.json'
GUARD='plugin-host/ci/static_runtime_scope.py'
PINS={'.github/workflows/e2e-regression.yml': '100644 blob d0eaa3ee2f2e04c140caf37ce4a3d82f9feeeb0a', 'plugin-host/ci/static_runtime.py': '100644 blob 96a54a9bb4d662c620bdb103f6bcb51ae03c54f3', 'plugin-host/ci/static_runtime.test.py': '100644 blob d08b3de88a866673a6506499719762d9b21943b8', 'plugin-host/ci/static_runtime_observer.py': '100644 blob 1ba118a8465bb05a2895f8c2d02ab6db616e1aed'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def git(*a):return subprocess.check_output(['/usr/bin/git','-C',str(ROOT),*a],env={'PATH':'/usr/bin:/bin','LC_ALL':'C','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null'},timeout=60,text=True).strip()
def validate(o,e,event):
    expected={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GITHUB_REPOSITORY':'flowforever/GitEverything','GITHUB_REPOSITORY_ID':'1460836179','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':BRANCH,'GITHUB_WORKFLOW_REF':'flowforever/GitEverything/'+WORKFLOW+'@'+BRANCH,'PROFILE':PROFILE,'GITHUB_JOB':'linux-static-worker-runtime'}
    need(all(e.get(k)==v for k,v in expected.items()),'wrong exact hosted isolated runtime route')
    need(all(re.fullmatch(r'[1-9][0-9]*',e.get(k,'')) for k in ('GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT')),'wrong run identity')
    need(event['repository']['id']==1460836179 and event['repository']['full_name']=='flowforever/GitEverything' and event['ref'] in (BRANCH,BRANCH.removeprefix('refs/heads/')) and event['inputs']=={'profile':PROFILE},'wrong exact event source/profile')
    need(re.fullmatch('[a-f0-9]{40}',o['head']) and re.fullmatch('[a-f0-9]{40}',o['tree']) and o['head']==e.get('GITHUB_SHA')==e.get('GITHUB_WORKFLOW_SHA') and o['parent']==BASE and o['parentTree']==TREE and not o['dirty'],'wrong exact source identity')
    need(o['paths']==set(PINS)|{GUARD} and o['entries']==PINS and re.fullmatch('100644 blob [a-f0-9]{40}',o['guard']),'wrong exact source path and byte pins')
    need(o['controller']=='100644 blob 4bc22690fc380586cf51651e39909c8ab8f53778' and o['historical']=='100644 blob deb7f15f4707bc1d06a70e88071f2d1314092a80','foreign exact existing OCI controller')
    need(o['workerTree']==o['baseWorkerTree'] and o['witTree']==o['baseWitTree'],'product worker or WIT source changed')
    return {'sourceSha':o['head'],'sourceTree':o['tree'],'parentSha':BASE,'parentTree':TREE,'run':e['GITHUB_RUN_ID'],'attempt':e['GITHUB_RUN_ATTEMPT'],'scope':PROFILE,'syntheticOnly':True,'workerRebuilt':False,'appBuild':False,'productionAuthority':False,'formalE2EAdmission':False}
def verify_host(e):
    # This does not claim a cryptographic attestation from a local process.
    # It makes a non-hosted or ambient local invocation fail before any fetch
    # or daemon operation; the runtime also checks the live GitHub run/job.
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode
         and ROOT==HOST_ROOT and ROOT.resolve(strict=True)==HOST_ROOT and Path.cwd().resolve()==HOST_ROOT
         and Path(e.get('GITHUB_WORKSPACE',''))==HOST_ROOT and Path(e.get('RUNNER_TEMP',''))==HOST_TEMP
         and HOST_TEMP.resolve(strict=True)==HOST_TEMP and Path(e.get('GITHUB_EVENT_PATH',''))==HOST_EVENT
         and HOST_EVENT.resolve(strict=True)==HOST_EVENT, 'noncanonical hosted checkout/temp/event or Python startup')
    uid=os.geteuid();need(uid>0 and uid==os.getuid() and pwd.getpwuid(uid).pw_name=='runner' and e.get('HOME')=='/home/runner','wrong actual hosted runner account')
    for p in (HOST_ROOT,HOST_TEMP,HOST_EVENT.parent):
        st=p.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==uid and not stat.S_ISLNK(st.st_mode),'wrong hosted owned directory')
    st=HOST_EVENT.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==uid and st.st_nlink==1 and 0<st.st_size<=1024*1024,'wrong hosted event file')
    need(e.get('ImageOS')=='ubuntu24' and re.fullmatch(r'20[0-9]{6}\.[0-9]+\.[0-9]+',e.get('ImageVersion','')) and re.fullmatch(r'GitHub Actions [0-9]+',e.get('RUNNER_NAME','')) and e.get('RUNNER_TOOL_CACHE')=='/opt/hostedtoolcache' and os.uname().machine=='x86_64','wrong actual hosted image/runner marker')
    toolcache=Path('/opt/hostedtoolcache');need(toolcache.resolve(strict=True)==toolcache and toolcache.is_dir() and toolcache.stat().st_uid in (0,uid),'wrong hosted tool cache marker')
    for path in ('/etc/os-release','/usr/bin/python3','/usr/bin/git','/usr/bin/docker','/usr/bin/openssl','/usr/bin/sudo','/usr/bin/env','/usr/bin/gh'):
        p=Path(path).resolve(strict=True);st=p.stat()
        need(str(p).startswith(('/usr/bin/','/usr/lib/','/etc/')) and stat.S_ISREG(st.st_mode) and st.st_uid==0 and not(st.st_mode&0o022),'foreign hosted OS/tool marker')
        if path!='/etc/os-release':need(st.st_mode&stat.S_IXUSR,'hosted tool is not executable')
    need('VERSION_ID="24.04"' in Path('/etc/os-release').read_text().splitlines(),'wrong actual Ubuntu release')
    need(Path(sys.executable).resolve()==Path('/usr/bin/python3').resolve(),'foreign Python interpreter')
    return {'runnerName':e['RUNNER_NAME'],'imageOS':e['ImageOS'],'imageVersion':e['ImageVersion'],'uid':uid,'canonicalHostedPaths':True,'rootOwnedTools':True,'isolatedPython':True}
def exact_hosted(e):
    # Validate cheap route before any command or event-file access.
    need(e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and e.get('GITHUB_REF')==BRANCH and e.get('PROFILE')==PROFILE and e.get('GITHUB_JOB')=='linux-static-worker-runtime','wrong exact hosted isolated runtime route')
    host=verify_host(e)
    event=json.loads(HOST_EVENT.read_bytes())
    entry=lambda p:git('ls-tree','HEAD','--',p).split('\t')[0]
    git('diff','--check',BASE,'HEAD')
    identity=validate({'head':git('rev-parse','HEAD'),'tree':git('rev-parse','HEAD^{tree}'),'parent':git('show','-s','--format=%P','HEAD'),'parentTree':git('rev-parse',BASE+'^{tree}'),'dirty':git('status','--porcelain','--untracked-files=no'),'paths':set(git('diff','--no-renames','--name-only',BASE,'HEAD').splitlines()),'entries':{p:entry(p) for p in PINS},'guard':entry(GUARD),'controller':entry('plugin-host/ci/confined_worker.py'),'historical':entry('plugin-host/ci/confined_scope.py'),'workerTree':git('rev-parse','HEAD:plugin-host/src'),'baseWorkerTree':git('rev-parse',BASE+':plugin-host/src'),'witTree':git('rev-parse','HEAD:plugin-host/wit'),'baseWitTree':git('rev-parse',BASE+':plugin-host/wit')},e,event)
    return {**identity,'host':host}
if __name__=='__main__':print(json.dumps(exact_hosted(os.environ),sort_keys=True))
