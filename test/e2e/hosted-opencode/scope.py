#!/usr/bin/env python3
"""Exact dedicated hosted activation of the independently reviewed inert probe."""
import hashlib,importlib.util,json,os,pathlib,platform,re,stat,subprocess,sys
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
ACTIVATED_WORKFLOW_SHA='7a66a8fedac556b5cc7a9d578953ed2cffdbf7ac3f31e288385b72b4cb117746'
PINS={'README.md':'0f15c38089d2bfebf7ff195d1f17ee770a1faa71c73aa12a02b9865fe8f9e892','probe.py':'a0e24d105a835b9f570900575131825884269a194c7d16407f643a9fe73eba19','probe.test.py':'bc6fdf2ac027299123d7068c0f7d0919d3fa4776c9ba6048ea2dc2bd1b9dc974','run-hosted.sh':'b360ade6244e7672bace009d521b1e7b30f1a0f06894d1b6555e65609863ddbe','scope.py':'2253ee11d1f7769f5c36458b872148967eb154f8837f925710e55756a98c1918'}
ACTIVATED_BOOTSTRAP_SHA='1e6b40089954322f8089c2c7bd273cb4f24fb1957565732216761558b73edf12'
TEST_SHA='e6fb8c697324aa4fe637a34f2774a611e70fa6e00c5fe15d5b72fd1d72e2c852'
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
    pp=parents(head);need(pp==[ANCHOR],'correction must have sole exact reviewed activation parent');inert=ACTUAL_INERT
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
    need(changes(ANCHOR,head)=={'M\t'+WORKFLOW,'M\t'+REL+'scope.py','M\t'+REL+'scope.test.py','M\t'+REL+'bubblewrap.py','M\t'+REL+'bubblewrap.test.py'},'unexpected privileged PATH correction source cohort')
    need(h(git_raw('show',ANCHOR+':'+REL+'scope.py'))==ANCHOR_SCOPE_SHA and h(git_raw('show',ANCHOR+':'+REL+'bubblewrap.py'))==ANCHOR_BWRAP_SHA and h(git_raw('show',ANCHOR+':'+REL+'bubblewrap.test.py'))==ANCHOR_BWRAP_TEST_SHA and h(git_raw('show',ANCHOR+':'+REL+'scope.test.py'))==ANCHOR_TEST_SHA and h(git_raw('show',ANCHOR+':'+WORKFLOW))==ANCHOR_WORKFLOW_SHA,'prior anchor correction byte drift')
    need(h(git_raw('show',DEPENDENCY+':'+REL+'scope.py'))==DEPENDENCY_SCOPE_SHA and h(git_raw('show',DEPENDENCY+':'+REL+'bubblewrap.py'))==DEPENDENCY_BWRAP_SHA and h(git_raw('show',DEPENDENCY+':'+REL+'bubblewrap.test.py'))==DEPENDENCY_BWRAP_TEST_SHA,'prior dependency correction byte drift')
    need(h(git_raw('show',PREVIOUS+':'+WORKFLOW))==PREVIOUS_WORKFLOW_SHA and h(git_raw('show',PREVIOUS+':'+REL+'scope.py'))==PREVIOUS_SCOPE_SHA and h(git_raw('show',PREVIOUS+':'+REL+'scope.test.py'))==PREVIOUS_TEST_SHA,'prior hosted activation byte drift')
    need(changes(BASE,head)=={'A\t'+REL+x for x in (*PINS,'scope.test.py','bubblewrap.py','bubblewrap.test.py')}|{'M\t'+WORKFLOW},'unexpected cumulative source cohort')
    for name,pin in PINS.items():
        need(h(git_raw('show',inert+':'+REL+name))==pin,'reviewed inert blob drift: '+name)
        if name not in ('scope.py','run-hosted.sh'):need(h(git_raw('show',head+':'+REL+name))==pin,'reviewed inert payload changed: '+name)
    need(h(git_raw('show',head+':'+REL+'run-hosted.sh'))==ACTIVATED_BOOTSTRAP_SHA,'activated fixed-PATH bootstrap digest mismatch')
    need(h(git_raw('show',BASE+':'+WORKFLOW))==BASE_WORKFLOW_SHA and h(git_raw('show',inert+':'+WORKFLOW))==BASE_WORKFLOW_SHA,'base workflow changed')
    need(h(git_raw('show',head+':'+WORKFLOW))==ACTIVATED_WORKFLOW_SHA,'activated workflow digest mismatch')
    need(h(git_raw('show',head+':'+REL+'scope.test.py'))==TEST_SHA,'activation test changed')
    need(h(git_raw('show',head+':'+REL+'bubblewrap.py'))==BWRAP_SHA and h(git_raw('show',head+':'+REL+'bubblewrap.test.py'))==BWRAP_TEST_SHA,'dependency provisioning source drift')
    # Every working file must equal actual HEAD blob and have no symlink.
    for p in [WORKFLOW,*[REL+x for x in (*PINS,'scope.test.py','bubblewrap.py','bubblewrap.test.py')]]:
        f=ROOT/p;need(f.is_file() and not f.is_symlink() and f.read_bytes()==git_raw('show',head+':'+p),'dirty/symlink source: '+p)
    need(not git('status','--porcelain','--untracked-files=all'),'dirty source')
    return {'source':head,'tree':git('rev-parse','HEAD^{tree}'),'priorAnchor':ANCHOR,'priorAnchorTree':ANCHOR_TREE,'priorDependency':DEPENDENCY,'priorDependencyTree':DEPENDENCY_TREE,'priorActivation':PREVIOUS,'priorActivationTree':PREVIOUS_TREE,'inert':inert,'inertTree':INERT_TREE,'base':BASE,'baseTree':BASE_TREE,'workflowSha256':ACTIVATED_WORKFLOW_SHA,'profile':PROFILE,'branch':REF,'job':JOB,'activation':True,'productionAuthority':False}

def validate_hosted(env,event,head):
    expected={'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':REPOSITORY,'GITHUB_REPOSITORY_ID':REPO_ID,'GITHUB_REPOSITORY_OWNER':OWNER,'GITHUB_REPOSITORY_OWNER_ID':OWNER_ID,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':REF,'GITHUB_REF_NAME':BRANCH,'GITHUB_REF_TYPE':'branch','GITHUB_WORKFLOW_REF':REPOSITORY+'/'+WORKFLOW+'@'+REF,'GITHUB_WORKFLOW_SHA':head,'GITHUB_SHA':head,'GITHUB_JOB':JOB,'RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GE_OPENCODE_REAL_PROBE':'controlled-loopback-provider'}
    need(SHA.fullmatch(head) and all(env.get(k)==v for k,v in expected.items()),'wrong actual hosted workflow environment')
    need(all(re.fullmatch('[1-9][0-9]*',env.get(k,'')) for k in ('GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT')),'invalid hosted run identity')
    repo=event.get('repository',{});owner=repo.get('owner',{})
    need(repo.get('id')==int(REPO_ID) and repo.get('full_name')==REPOSITORY and owner.get('login')==OWNER and owner.get('id')==int(OWNER_ID),'wrong dispatch repository/owner')
    need(event.get('ref') in (REF,BRANCH) and event.get('inputs')=={'profile':PROFILE},'wrong dispatch ref/profile')
    return {'runId':env['GITHUB_RUN_ID'],'attempt':env['GITHUB_RUN_ATTEMPT'],'repoId':REPO_ID,'ownerId':OWNER_ID,'profile':PROFILE}

def require_system(pre_install=False):
    need(platform.machine()=='x86_64' and platform.system()=='Linux' and 'VERSION_ID="24.04"' in pathlib.Path('/etc/os-release').read_text().splitlines(),'wrong actual hosted OS')
    # Source-authorized provisioning may initially lack only bubblewrap.
    # All standard dependency/security tools must be root-owned before it.
    commands=('/usr/bin/bwrap','/usr/bin/unshare','/usr/bin/setpriv','/usr/bin/sudo','/usr/sbin/ip','/usr/bin/curl','/usr/bin/python3','/usr/bin/git','/usr/bin/cat','/usr/bin/bash','/usr/bin/dirname','/usr/bin/mktemp','/usr/bin/rm','/usr/bin/chmod','/usr/bin/mkdir','/usr/bin/env','/usr/bin/readlink','/usr/bin/id','/usr/bin/wc','/usr/bin/apt-get','/usr/lib/apt/apt-helper','/usr/bin/gpgv','/usr/bin/dpkg','/usr/bin/dpkg-query','/usr/bin/dpkg-deb')
    if pre_install:commands=tuple(x for x in commands if x!='/usr/bin/bwrap')
    evidence={}
    for cmd in commands:
        real=pathlib.Path(cmd).resolve(strict=True);st=real.stat();need(real.is_relative_to('/usr') and stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and os.access(real,os.X_OK),'unavailable/trust-invalid system tool: '+cmd)
        with real.open('rb') as f:d=hashlib.file_digest(f,'sha256').hexdigest()
        evidence[cmd]={'resolved':str(real),'sha256':d}
    return evidence

def verify_bwrap_flags():
    helptext=subprocess.check_output(['/usr/bin/bwrap','--help'],env={'PATH':'/usr/bin:/bin','LC_ALL':'C'},timeout=15).decode()
    need(all(flag in helptext for flag in ('--unshare-user','--unshare-pid','--unshare-ipc','--unshare-uts','--disable-userns','--assert-userns-disabled','--cap-drop','--remount-ro','--die-with-parent','--new-session','--clearenv')),'required bwrap isolation flags unavailable')

def authorize(pre_install=False):
    receipt=verify_source();env=os.environ
    eventpath=pathlib.Path(env.get('GITHUB_EVENT_PATH','/nonexistent'));need(eventpath.is_absolute() and eventpath.is_file() and not eventpath.is_symlink() and eventpath.stat().st_size<2*1024*1024,'invalid hosted event path')
    def unique(pairs):
        out={}
        for k,v in pairs:need(k not in out,'duplicate hosted event field');out[k]=v
        return out
    event=json.loads(eventpath.read_bytes(),object_pairs_hook=unique);receipt.update(validate_hosted(env,event,receipt['source']))
    need(pathlib.Path(env.get('GITHUB_WORKSPACE','/nonexistent')).resolve(strict=True)==ROOT,'wrong hosted checkout root')
    temp=pathlib.Path(env.get('RUNNER_TEMP','/nonexistent'));need(temp.is_absolute() and temp.resolve(strict=True)==temp and temp.is_dir() and not temp.is_relative_to(ROOT),'unsafe runner temporary directory')
    receipt['systemTools']=require_system(pre_install)
    if not pre_install:
        spec=importlib.util.spec_from_file_location('bubblewrap',pathlib.Path(__file__).with_name('bubblewrap.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);receipt['bubblewrap']=m.verify_receipt(receipt);verify_bwrap_flags()
    return receipt

if __name__=='__main__':
    need(sys.argv[1:] in ([],['--pre-install']),'unknown hosted gate mode')
    print(json.dumps(authorize(pre_install=sys.argv[1:]==['--pre-install']),sort_keys=True),flush=True)
