#!/usr/bin/env python3
"""Exact dedicated hosted activation of the independently reviewed inert probe."""
import hashlib,importlib.util,json,os,pathlib,platform,pwd,re,stat,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parents[3]
BASE='bb34adda4301039d42ea555cc0cdc77016af188b'
BASE_TREE='f791246eee1ab30dbcf0a9eb20501002e054d0ef'
INERT_TREE='d5da3c3c44390a8c94dc0793d1cb3a66130f46c0'
PRIVATE_INERT='3b59462f996214add720b0e0ec9ec490afb2ef50'
ACTUAL_INERT='58a1ac814ae7500eb1b85f9898dcef3439e631f4'
PREVIOUS='f24d0cf6542609baee0d82934221f6d93b11b855'
PREVIOUS_TREE='dc4e1618ba093d9728b4166fd347e7162ef1b791'
DEPENDENCY='2a325e7174b27c4f4e03238492d6dccbd32813b0'
DEPENDENCY_TREE='6ed5b9556f391c6b3517f7b395845b68a83d087d'
ANCHOR='027eeccd16022fa7ebaa986bce0035a306a46c59'
ANCHOR_TREE='8bc5af2c287385062f6168186ecd5535165f461c'
BWRAP_FINAL='cd5670f84f2ee7499a5b835a68d5bcb0d38e2e6c'
BWRAP_FINAL_TREE='854c5339527a8109e9a32640d418a6003c440312'
BWRAP_FINAL_SCOPE_SHA='c58f502ed23910ff1979b582d6e6c87a374d3a6c42c7ad08a9577bbd2c9ddf11'
BWRAP_FINAL_TEST_SHA='e6fb8c697324aa4fe637a34f2774a611e70fa6e00c5fe15d5b72fd1d72e2c852'
BWRAP_FINAL_WORKFLOW_SHA='7a66a8fedac556b5cc7a9d578953ed2cffdbf7ac3f31e288385b72b4cb117746'
REVIEWED_GROUP="a864434b3e85ddc61d5ba78f256c927b1817d294"
REVIEWED_GROUP_TREE="ce5be0b7c716faa7084b51f08c41218678cfd444"
REVIEWED_GROUP_SCOPE_SHA="7d897ef3d909e77d1f29a757afdc396dbae3dacded0dfe8b3468452681d5c222"
REVIEWED_GROUP_TEST_SHA="16fecb06188c9c0b1f43a60215bde6c41d7736209d3a89a3fcbec74615dffe11"
REVIEWED_GROUP_WORKFLOW_SHA="f85d289888adce2906739102ca56f365aaaeb502dc3144e72578e566cd93f2cd"
REVIEWED_GROUP_CONTROLLER_SHA="f9a008bf7dbca8b3ba3d8a413813225ddf70bb5787fedf6dbfed0bf96ffea355"
REVIEWED_GROUP_CONTROLLER_TEST_SHA="3d01dd610600a1840df5b4af763097dcee39cab3526a6e0ef5f23c6cbebddeda"
REVIEWED_DIAGNOSTIC="1cc0865764c3f28f73c9438e9f724dd2011b1ce5"
REVIEWED_DIAGNOSTIC_TREE="e0a2bd0e386f5ba005e8c4feab859436333f2c32"
REVIEWED_DIAGNOSTIC_SCOPE_SHA="cf41eeb888bd712a3c6f02c0c931957ae7398b031fdad4bf5fafc4ab7fa2711f"
REVIEWED_DIAGNOSTIC_TEST_SHA="f08f8ca2b206abec6a2cdb6278f5ad02925b7ed7d6939af754cd69ba6121cec4"
REVIEWED_DIAGNOSTIC_WORKFLOW_SHA="20e4d4a01d62a4e39e92ce4fb847c9da6c40b8ba59292a2f252c1ba0275313ec"
REVIEWED_DIAGNOSTIC_CONTROLLER_SHA="0eb41fb12c958ade9d577f69007e51d271c170d61afdbc60f4efa2e0916e2e51"
REVIEWED_DIAGNOSTIC_CONTROLLER_TEST_SHA="fde0c7b662af9d60f338e7a0880ff6568d7a5011ce6581ec4a5bea263c688e03"
REVIEWED_OCI="cd3c5a3270e41fd47fbccbf9141835d56b045c4b"
REVIEWED_OCI_TREE="0df63c7ce9b9f5eaa2c2c40df1f232735e079e80"
REVIEWED_OCI_SCOPE_SHA="ee6da1e223cefd0aa151f7b1b44a144578e1e5d18ab6c98d203fb8e15f9e23e3"
REVIEWED_OCI_TEST_SHA="733a0ffc4b40240707947530bf0e572d70a8b056eccfb6ccc34426dbf430eb04"
REVIEWED_OCI_WORKFLOW_SHA="e79110184f4f2ebbbb9822432cb98af685035b784a2c1826d45440a06e2e3eaf"
REVIEWED_OCI_CONTROLLER_SHA="86f944d48a87d647c2f08081f666ddb7e89aff7834d83abc42940d8930738591"
REVIEWED_OCI_CONTROLLER_TEST_SHA="9c91a9c428f4dcefdc28f0e9cddbe6e9a0aff8ae8112edfff32356e605192858"
OCI_SHA='d68e8ad6b5487c04c77ef65ea66237962b5d65eea7f7c1005a407e604902dd28'
OCI_TEST_SHA='d516f2048f7267edff293ba3366f2d4e53e763d6e0a2e9e45964e5e667823ae4'
OCI_PROBE_SHA='27d5ee51be24c8a14599b8cdc6cfcaafd4e4ee621d4ceafb9321e03333dae6e1'
ANCHOR_SCOPE_SHA='8a283b14cafd3518c7407cedd705887973cee5b4ef19ba159300a29afaf4fd17'
ANCHOR_BWRAP_SHA='7666f5b1b0e3b87aaff98a6d8aa586b5a44c78f4ac8fbbbd7caea5105a38fb9c'
ANCHOR_BWRAP_TEST_SHA='17bd75e20759d75a10675c286a3676e7e3613557565d66ba45f35a06b71c140a'
ANCHOR_TEST_SHA='1b533e67d8b885b189de83c1d37dbc717b19e43a8d087d5207fd7682f375f523'
ANCHOR_WORKFLOW_SHA='01003cdacd04966ff665686bae9e1e9c75ec2d1f89383142fb6cd862fd1eb19f'
DEPENDENCY_SCOPE_SHA='4cf0ee43163d69b9b29c08564e2c91f31a68ac1641bb46a887b8dc4d6495d127'
DEPENDENCY_BWRAP_SHA='7d9e3457608c356d436aea354d82fcaa688cb82bf9cead94a11cc2b97268a64a'
DEPENDENCY_BWRAP_TEST_SHA='32932be646d65fd5ea50b923c4d50d4b3831c7164f6121b7806147a19dc20391'
PREVIOUS_SCOPE_SHA='6e0396a3ec79a7ab4af9ebf9c98051ff09c0b2fddff48a319280a8c895a12911'
PREVIOUS_TEST_SHA='14def1c9acb250472b6df744cfc0279bdacaa251647f559a43469a2fb972a68c'
PREVIOUS_WORKFLOW_SHA='d3b4179e97d8769be01f495b5c93c31dfa22a6505adb8df07b69ac90eb661921'
REL='test/e2e/hosted-opencode/'
WORKFLOW='.github/workflows/e2e-regression.yml'
BASE_WORKFLOW_SHA='e2296ddef930b48e7dce306306845bdf3031b6bc62cc30d4aafa35b8b3456e11'
ACTIVATED_WORKFLOW_SHA='e509840d1859b3d79c62074f8a338d6a69b7a5124184cff470765a617c67858d'
PINS={'README.md':'0f15c38089d2bfebf7ff195d1f17ee770a1faa71c73aa12a02b9865fe8f9e892','probe.py':'a0e24d105a835b9f570900575131825884269a194c7d16407f643a9fe73eba19','probe.test.py':'bc6fdf2ac027299123d7068c0f7d0919d3fa4776c9ba6048ea2dc2bd1b9dc974','run-hosted.sh':'b360ade6244e7672bace009d521b1e7b30f1a0f06894d1b6555e65609863ddbe','scope.py':'2253ee11d1f7769f5c36458b872148967eb154f8837f925710e55756a98c1918'}
ACTIVATED_BOOTSTRAP_SHA='1e6b40089954322f8089c2c7bd273cb4f24fb1957565732216761558b73edf12'
TEST_SHA='54a27ff77817a118cb6fcc504c727ae20a3427ee386c72907515f457c7b589dd'
BWRAP_SHA='a4d04443b181ba052b7f07911b74949a79ef1af4a61ebbf72f7e440e05c89c97'
BWRAP_TEST_SHA='3c168dafb262c3f00f6229e96e4672d31e0b8868eddf9fc007f295269f32264b'
REPOSITORY='flowforever/GitEverything';OWNER='flowforever';REPO_ID='1460836179';OWNER_ID='1191872'
BRANCH='test/plugin-opencode-real-probe';REF='refs/heads/'+BRANCH;PROFILE='refactor-baseline';JOB='plugin-opencode-real-probe'
BASE_CONDITION="github.ref != 'refs/heads/test/plugin-platform-v1.1-compile'"
EXCLUSION=" && github.ref != 'refs/heads/test/plugin-opencode-real-probe' && !(github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == 'flowforever/GitEverything' && github.head_ref == 'test/plugin-opencode-real-probe')"
SHA=re.compile('[0-9a-f]{40}')

def need(ok,m):
    if not ok:raise RuntimeError(m)

def h(raw):return hashlib.sha256(raw).hexdigest()

def git_raw(*args):return subprocess.check_output(['/usr/bin/git',*args],cwd=ROOT,env={'PATH':'/usr/bin:/bin','LC_ALL':'C','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null'},timeout=30)

def git(*args):return git_raw(*args).decode().strip()

def parents(rev):return git('rev-list','--parents','-n','1',rev).split()[1:]

def changes(before,after):return set(git('diff','--no-renames','--name-status',before,after).splitlines())

def verify_source():
    head=git('rev-parse','HEAD');need(SHA.fullmatch(head),'invalid checkout identity')
    pp=parents(head);need(pp==[REVIEWED_GROUP],'correction must have sole exact reviewed activation parent');inert=ACTUAL_INERT
    need(git('rev-parse',REVIEWED_GROUP+'^{tree}')==REVIEWED_GROUP_TREE and parents(REVIEWED_GROUP)==[REVIEWED_DIAGNOSTIC],'wrong exact group correction ancestry')
    need(changes(REVIEWED_GROUP,head)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'oci.py','M\t'+REL+'oci.test.py'},'unexpected HTTP diagnostic source cohort')
    need(h(git_raw('show',REVIEWED_GROUP+':'+WORKFLOW))==REVIEWED_GROUP_WORKFLOW_SHA and h(git_raw('show',REVIEWED_GROUP+':'+REL+'scope.py'))==REVIEWED_GROUP_SCOPE_SHA and h(git_raw('show',REVIEWED_GROUP+':'+REL+'scope.test.py'))==REVIEWED_GROUP_TEST_SHA and h(git_raw('show',REVIEWED_GROUP+':'+REL+'oci.py'))==REVIEWED_GROUP_CONTROLLER_SHA and h(git_raw('show',REVIEWED_GROUP+':'+REL+'oci.test.py'))==REVIEWED_GROUP_CONTROLLER_TEST_SHA,'group correction parent source drift')
    need(git('rev-parse',REVIEWED_DIAGNOSTIC+'^{tree}')==REVIEWED_DIAGNOSTIC_TREE and parents(REVIEWED_DIAGNOSTIC)==[REVIEWED_OCI],'wrong exact diagnostic ancestry')
    need(changes(REVIEWED_DIAGNOSTIC,REVIEWED_GROUP)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'oci.py','M\t'+REL+'oci.test.py'},'unexpected restored live source cohort')
    need(h(git_raw('show',REVIEWED_DIAGNOSTIC+':'+WORKFLOW))==REVIEWED_DIAGNOSTIC_WORKFLOW_SHA and h(git_raw('show',REVIEWED_DIAGNOSTIC+':'+REL+'scope.py'))==REVIEWED_DIAGNOSTIC_SCOPE_SHA and h(git_raw('show',REVIEWED_DIAGNOSTIC+':'+REL+'scope.test.py'))==REVIEWED_DIAGNOSTIC_TEST_SHA and h(git_raw('show',REVIEWED_DIAGNOSTIC+':'+REL+'oci.py'))==REVIEWED_DIAGNOSTIC_CONTROLLER_SHA and h(git_raw('show',REVIEWED_DIAGNOSTIC+':'+REL+'oci.test.py'))==REVIEWED_DIAGNOSTIC_CONTROLLER_TEST_SHA,'diagnostic parent source drift')
    need(git('rev-parse',REVIEWED_OCI+'^{tree}')==REVIEWED_OCI_TREE and parents(REVIEWED_OCI)==[BWRAP_FINAL],'wrong reviewed OCI ancestry')
    need(changes(REVIEWED_OCI,REVIEWED_DIAGNOSTIC)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'oci.py','M\t'+REL+'oci.test.py'},'unexpected diagnostic source cohort')
    need(h(git_raw('show',REVIEWED_OCI+':'+WORKFLOW))==REVIEWED_OCI_WORKFLOW_SHA and h(git_raw('show',REVIEWED_OCI+':'+REL+'scope.py'))==REVIEWED_OCI_SCOPE_SHA and h(git_raw('show',REVIEWED_OCI+':'+REL+'scope.test.py'))==REVIEWED_OCI_TEST_SHA and h(git_raw('show',REVIEWED_OCI+':'+REL+'oci.py'))==REVIEWED_OCI_CONTROLLER_SHA and h(git_raw('show',REVIEWED_OCI+':'+REL+'oci.test.py'))==REVIEWED_OCI_CONTROLLER_TEST_SHA,'prior OCI source drift')
    need(git('rev-parse',BWRAP_FINAL+'^{tree}')==BWRAP_FINAL_TREE and parents(BWRAP_FINAL)==[ANCHOR],'wrong exact historical bwrap ancestry')
    need(git('rev-parse',ANCHOR+'^{tree}')==ANCHOR_TREE and parents(ANCHOR)==[DEPENDENCY],'wrong reviewed anchor ancestry')
    need(git('rev-parse',DEPENDENCY+'^{tree}')==DEPENDENCY_TREE and parents(DEPENDENCY)==[PREVIOUS],'wrong reviewed dependency ancestry')
    need(git('rev-parse',PREVIOUS+'^{tree}')==PREVIOUS_TREE and parents(PREVIOUS)==[inert],'wrong prior hosted activation ancestry')
    # Connector-created public inert commit may have different author/time;
    # exact independently reviewed tree and sole actual public base are mandatory.
    need(git('rev-parse',inert+'^{tree}')==INERT_TREE and parents(inert)==[BASE] and git('rev-parse',BASE+'^{tree}')==BASE_TREE,'wrong exact reviewed source ancestry')
    need(changes(BASE,inert)=={'A\t'+REL+x for x in PINS},'unexpected inert source cohort')
    need(changes(inert,PREVIOUS)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'run-hosted.sh','A\t'+REL+'scope.test.py'},'unexpected prior activation source cohort')
    need(changes(PREVIOUS,DEPENDENCY)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','A\t'+REL+'bubblewrap.py','A\t'+REL+'bubblewrap.test.py'},'unexpected dependency correction cohort')
    need(changes(DEPENDENCY,ANCHOR)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'bubblewrap.py','M\t'+REL+'bubblewrap.test.py'},'unexpected anchor correction source cohort')
    need(changes(ANCHOR,BWRAP_FINAL)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'bubblewrap.py','M\t'+REL+'bubblewrap.test.py'},'unexpected privileged PATH correction source cohort')
    need(changes(BWRAP_FINAL,REVIEWED_OCI)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'probe.py','A\t'+REL+'oci.py','A\t'+REL+'oci.test.py'},'unexpected OCI source cohort')
    need(h(git_raw('show',BWRAP_FINAL+':'+REL+'scope.py'))==BWRAP_FINAL_SCOPE_SHA and h(git_raw('show',BWRAP_FINAL+':'+REL+'scope.test.py'))==BWRAP_FINAL_TEST_SHA and h(git_raw('show',BWRAP_FINAL+':'+WORKFLOW))==BWRAP_FINAL_WORKFLOW_SHA,'prior bwrap source drift')
    need(h(git_raw('show',ANCHOR+':'+REL+'scope.py'))==ANCHOR_SCOPE_SHA and h(git_raw('show',ANCHOR+':'+REL+'bubblewrap.py'))==ANCHOR_BWRAP_SHA and h(git_raw('show',ANCHOR+':'+REL+'bubblewrap.test.py'))==ANCHOR_BWRAP_TEST_SHA and h(git_raw('show',ANCHOR+':'+REL+'scope.test.py'))==ANCHOR_TEST_SHA and h(git_raw('show',ANCHOR+':'+WORKFLOW))==ANCHOR_WORKFLOW_SHA,'prior anchor correction byte drift')
    need(h(git_raw('show',DEPENDENCY+':'+REL+'scope.py'))==DEPENDENCY_SCOPE_SHA and h(git_raw('show',DEPENDENCY+':'+REL+'bubblewrap.py'))==DEPENDENCY_BWRAP_SHA and h(git_raw('show',DEPENDENCY+':'+REL+'bubblewrap.test.py'))==DEPENDENCY_BWRAP_TEST_SHA,'prior dependency correction byte drift')
    need(h(git_raw('show',PREVIOUS+':'+WORKFLOW))==PREVIOUS_WORKFLOW_SHA and h(git_raw('show',PREVIOUS+':'+REL+'scope.py'))==PREVIOUS_SCOPE_SHA and h(git_raw('show',PREVIOUS+':'+REL+'scope.test.py'))==PREVIOUS_TEST_SHA,'prior hosted activation byte drift')
    need(changes(BASE,head)=={'A\t'+REL+x for x in (*PINS,'scope.test.py','bubblewrap.py','bubblewrap.test.py','oci.py','oci.test.py')}|{'M\t'+WORKFLOW},'unexpected cumulative source cohort')
    for name,pin in PINS.items():
        need(h(git_raw('show',inert+':'+REL+name))==pin,'reviewed inert blob drift: '+name)
        if name not in ('scope.py','run-hosted.sh','probe.py'):need(h(git_raw('show',head+':'+REL+name))==pin,'reviewed inert payload changed: '+name)
    need(h(git_raw('show',head+':'+REL+'run-hosted.sh'))==ACTIVATED_BOOTSTRAP_SHA,'activated fixed-PATH bootstrap digest mismatch')
    need(h(git_raw('show',BASE+':'+WORKFLOW))==BASE_WORKFLOW_SHA and h(git_raw('show',inert+':'+WORKFLOW))==BASE_WORKFLOW_SHA,'base workflow changed')
    need(h(git_raw('show',head+':'+WORKFLOW))==ACTIVATED_WORKFLOW_SHA,'activated workflow digest mismatch')
    need(h(git_raw('show',head+':'+REL+'scope.test.py'))==TEST_SHA,'activation test changed')
    need(h(git_raw('show',head+':'+REL+'bubblewrap.py'))==BWRAP_SHA and h(git_raw('show',head+':'+REL+'bubblewrap.test.py'))==BWRAP_TEST_SHA,'dependency provisioning source drift')
    need(h(git_raw('show',BWRAP_FINAL+':'+REL+'probe.py'))==PINS['probe.py'] and h(git_raw('show',head+':'+REL+'probe.py'))==OCI_PROBE_SHA and h(git_raw('show',head+':'+REL+'oci.py'))==OCI_SHA and h(git_raw('show',head+':'+REL+'oci.test.py'))==OCI_TEST_SHA,'OCI fixture or input-closure drift')
    # Every working file must equal actual HEAD blob and have no symlink.
    for p in [WORKFLOW,*[REL+x for x in (*PINS,'scope.test.py','bubblewrap.py','bubblewrap.test.py','oci.py','oci.test.py')]]:
        f=ROOT/p;need(f.is_file() and not f.is_symlink() and f.read_bytes()==git_raw('show',head+':'+p),'dirty/symlink source: '+p)
    need(not git('status','--porcelain','--untracked-files=all'),'dirty source')
    return {'source':head,'tree':git('rev-parse','HEAD^{tree}'),'reviewedOCI':REVIEWED_OCI,'reviewedOCITree':REVIEWED_OCI_TREE,'priorGroup':REVIEWED_GROUP,'priorGroupTree':REVIEWED_GROUP_TREE,'priorDiagnostic':REVIEWED_DIAGNOSTIC,'priorDiagnosticTree':REVIEWED_DIAGNOSTIC_TREE,'diagnosticOnly':False,'priorBubblewrap':BWRAP_FINAL,'priorBubblewrapTree':BWRAP_FINAL_TREE,'priorAnchor':ANCHOR,'priorAnchorTree':ANCHOR_TREE,'priorDependency':DEPENDENCY,'priorDependencyTree':DEPENDENCY_TREE,'priorActivation':PREVIOUS,'priorActivationTree':PREVIOUS_TREE,'inert':inert,'inertTree':INERT_TREE,'base':BASE,'baseTree':BASE_TREE,'workflowSha256':ACTIVATED_WORKFLOW_SHA,'profile':PROFILE,'branch':REF,'job':JOB,'activation':True,'productionAuthority':False}

def validate_hosted(env,event,head):
    expected={'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':REPOSITORY,'GITHUB_REPOSITORY_ID':REPO_ID,'GITHUB_REPOSITORY_OWNER':OWNER,'GITHUB_REPOSITORY_OWNER_ID':OWNER_ID,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':REF,'GITHUB_REF_NAME':BRANCH,'GITHUB_REF_TYPE':'branch','GITHUB_WORKFLOW_REF':REPOSITORY+'/'+WORKFLOW+'@'+REF,'GITHUB_WORKFLOW_SHA':head,'GITHUB_SHA':head,'GITHUB_JOB':JOB,'RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GE_OPENCODE_REAL_PROBE':'controlled-loopback-provider'}
    need(SHA.fullmatch(head) and all(env.get(k)==v for k,v in expected.items()),'wrong actual hosted workflow environment')
    need(all(re.fullmatch('[1-9][0-9]*',env.get(k,'')) for k in ('GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT')),'invalid hosted run identity')
    repo=event.get('repository',{});owner=repo.get('owner',{})
    need(repo.get('id')==int(REPO_ID) and repo.get('full_name')==REPOSITORY and owner.get('login')==OWNER and owner.get('id')==int(OWNER_ID),'wrong dispatch repository/owner')
    need(event.get('ref') in (REF,BRANCH) and event.get('inputs')=={'profile':PROFILE},'wrong dispatch ref/profile')
    return {'runId':env['GITHUB_RUN_ID'],'attempt':env['GITHUB_RUN_ATTEMPT'],'repoId':REPO_ID,'ownerId':OWNER_ID,'profile':PROFILE}

def require_system():
    need(platform.machine()=='x86_64' and platform.system()=='Linux' and 'VERSION_ID="24.04"' in pathlib.Path('/etc/os-release').read_text().splitlines(),'wrong actual hosted OS')
    commands=('/usr/bin/docker','/usr/bin/sudo','/usr/bin/curl','/usr/bin/python3','/usr/bin/git','/usr/bin/env','/usr/bin/bash')
    evidence={}
    for cmd in commands:
        real=pathlib.Path(cmd).resolve(strict=True);st=real.stat();need(real.is_relative_to('/usr') and stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and os.access(real,os.X_OK),'unavailable/trust-invalid system tool: '+cmd)
        with real.open('rb') as f:d=hashlib.file_digest(f,'sha256').hexdigest()
        evidence[cmd]={'resolved':str(real),'sha256':d}
    return evidence

HOST_ROOT=pathlib.Path('/home/runner/work/GitEverything/GitEverything')
HOST_TEMP=pathlib.Path('/home/runner/work/_temp')
HOST_EVENT=HOST_TEMP/'_github_workflow/event.json'
def verify_host(e):
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and ROOT==HOST_ROOT and ROOT.resolve(strict=True)==HOST_ROOT and pathlib.Path.cwd().resolve()==HOST_ROOT and pathlib.Path(e.get('GITHUB_WORKSPACE',''))==HOST_ROOT and pathlib.Path(e.get('RUNNER_TEMP',''))==HOST_TEMP and HOST_TEMP.resolve(strict=True)==HOST_TEMP and pathlib.Path(e.get('GITHUB_EVENT_PATH',''))==HOST_EVENT and HOST_EVENT.resolve(strict=True)==HOST_EVENT,'noncanonical hosted checkout/temp/event or Python startup')
    uid=os.geteuid();need(uid>0 and uid==os.getuid() and pwd.getpwuid(uid).pw_name=='runner' and e.get('HOME')=='/home/runner','wrong actual hosted runner account')
    for p in (HOST_ROOT,HOST_TEMP,HOST_EVENT.parent):
        st=p.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==uid and not stat.S_ISLNK(st.st_mode),'wrong hosted owned directory')
    st=HOST_EVENT.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==uid and st.st_nlink==1 and 0<st.st_size<=1024*1024,'wrong hosted event file')
    need(e.get('ImageOS')=='ubuntu24' and re.fullmatch(r'20[0-9]{6}\.[0-9]+\.[0-9]+',e.get('ImageVersion','')) and re.fullmatch(r'GitHub Actions [0-9]+',e.get('RUNNER_NAME','')) and e.get('RUNNER_TOOL_CACHE')=='/opt/hostedtoolcache' and os.uname().machine=='x86_64','wrong actual hosted image/runner marker')
    cache=pathlib.Path('/opt/hostedtoolcache');need(cache.resolve(strict=True)==cache and cache.is_dir() and cache.stat().st_uid in (0,uid),'wrong hosted tool cache marker')
    osr=pathlib.Path('/etc/os-release').resolve(strict=True);st=osr.stat();need(osr.is_relative_to('/usr/lib') or osr.is_relative_to('/etc'),'foreign OS release path');need(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022,'foreign OS release file')
    need(pathlib.Path(sys.executable).resolve()==pathlib.Path('/usr/bin/python3').resolve(),'foreign Python interpreter')
    return {'runnerName':e['RUNNER_NAME'],'imageOS':e['ImageOS'],'imageVersion':e['ImageVersion'],'uid':uid,'canonicalHostedPaths':True,'rootOwnedTools':True,'isolatedPython':True}

def authorize():
    env=os.environ;need(all(env.get(k)==v for k,v in {'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':REF,'GITHUB_JOB':JOB,'GE_OPENCODE_REAL_PROBE':'controlled-loopback-provider'}.items()),'wrong exact hosted OCI route')
    host=verify_host(env);tools=require_system();receipt=verify_source()
    eventpath=pathlib.Path(env.get('GITHUB_EVENT_PATH','/nonexistent'));need(eventpath.is_absolute() and eventpath.is_file() and not eventpath.is_symlink() and eventpath.stat().st_size<2*1024*1024,'invalid hosted event path')
    def unique(pairs):
        out={}
        for k,v in pairs:need(k not in out,'duplicate hosted event field');out[k]=v
        return out
    event=json.loads(eventpath.read_bytes(),object_pairs_hook=unique);receipt.update(validate_hosted(env,event,receipt['source']))
    need(pathlib.Path(env.get('GITHUB_WORKSPACE','/nonexistent')).resolve(strict=True)==ROOT,'wrong hosted checkout root')
    temp=pathlib.Path(env.get('RUNNER_TEMP','/nonexistent'));need(temp.is_absolute() and temp.resolve(strict=True)==temp and temp.is_dir() and not temp.is_relative_to(ROOT),'unsafe runner temporary directory')
    receipt['host']=host;receipt['systemTools']=tools;receipt['route']='controlled-oci-loopback';return receipt

if __name__=='__main__':
    need(sys.argv[1:]==['--oci-preflight'],'historical bwrap route disabled')
    print(json.dumps(authorize(),sort_keys=True),flush=True)
