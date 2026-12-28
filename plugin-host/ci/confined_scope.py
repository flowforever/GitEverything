"""Fail-closed exact branch scope and independent raw synthetic worker replay."""
import hashlib,importlib.util,json,os,re,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('worker',Path(__file__).with_name('confined_worker.py'));w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)
PARENT='cc419a511d59267658a00cfe14a6415d8b8a05f8'
PARENT_TREE='5cfb5897f682e7bf644edc261194aa5f5b6e4014'
GUARDS={'plugin-host/ci/confined_scope.py','plugin-host/ci/confined_scope.test.py'}
PINNED={
    "plugin-host/Cargo.lock": "788e04341693eb7a0866280982882b38169ad361",
    "plugin-host/Cargo.toml": "40b304a341b04d072d570c121a92542a8be79415",
    "plugin-host/ci/confined-worker.md": "dc36a003abdb2ac0e3a386bcb6d80dae72c10df9",
    "plugin-host/ci/confined_worker.py": "4bc22690fc380586cf51651e39909c8ab8f53778",
    "plugin-host/ci/confined_worker.test.py": "fca5004d5b50fcf1d08e24fcaa4271ad6fb64448",
    "plugin-host/examples/confined-fixtures.rs": "72b3a0b6541fc560edde587ed516e7b03dc8312c",
    "plugin-host/examples/rust-transform-guest/Cargo.lock": "8cf4605536404d14040d2771dc9e2deb293acdb2",
    "plugin-host/examples/rust-transform-guest/Cargo.toml": "43787b3093ec960b352f7c191e20ef43fbd8ff74",
    "plugin-host/examples/rust-transform-guest/src/lib.rs": "bb810cc589c84e3eac09e26ccba01b7918cb0471"
}
need=w.need
def git(*args):return subprocess.check_output(['git','-C',str(ROOT),*args],text=True).strip()
def exact_source(e=os.environ):
    expected={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_REPOSITORY':'flowforever/GitEverything','GITHUB_REPOSITORY_ID':'1460836179','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':'refs/heads/test/plugin-platform-v1.1-compile','PROFILE':'refactor-baseline'}
    need(all(e.get(k)==v for k,v in expected.items()),'wrong exact synthetic scope')
    head=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
    need(head==e.get('GITHUB_SHA') and git('show','-s','--format=%P','HEAD')==PARENT and git('rev-parse',PARENT+'^{tree}')==PARENT_TREE and not git('status','--porcelain','--untracked-files=no'),'wrong immutable source or dirty checkout')
    paths=set(git('diff','--no-renames','--name-only',PARENT,'HEAD').splitlines())
    # The shared immutable gate validates the complete consolidated source,
    # including this verifier, workflow, and independent app/SDK test inputs.
    # Never accept a caller-provided scope mapping.
    combined=unique_json(subprocess.check_output(['node',str(ROOT/'scripts/plugin-structured-worker-python-scope.mjs')],cwd=ROOT,env=dict(e)))
    need(combined['scope']=='structured-worker-python-mixed' and combined['sourceSha']==head and combined['sourceTree']==tree and combined['base']==PARENT and combined['baseTree']==PARENT_TREE and set(combined['changedPaths'])==paths and combined['expectedWorkerOciCases']==['echo','forbidden','loop','rust-transform','cancel'] and combined['productionAuthority'] is False and combined['packageBuild'] is False,'wrong consolidated immutable source')
    need(set(PINNED)|GUARDS <= paths,'missing exact worker source paths')
    for p,blob in PINNED.items():need(git('ls-tree','HEAD','--',p)==f'100644 blob {blob}\t{p}','wrong exact reviewed source blob')
    for p in GUARDS:need(re.fullmatch(r'100644 blob [0-9a-f]{40}\t'+re.escape(p),git('ls-tree','HEAD','--',p)),'wrong scope guard file')
    for p in ('plugin-host/src','plugin-host/wit'):
        need(git('rev-parse','HEAD:'+p)==git('rev-parse',PARENT+':'+p),'unexpected product/worker runtime change')
    return {'schemaVersion':1,'scope':'rust-confined-worker','sourceSha':head,'sourceTree':tree,'parent':PARENT,'parentTree':PARENT_TREE,'changedPaths':sorted(paths),'appBuild':False,'installedWorkerActivation':False,'productionAuthority':False}
def unique_json(raw):
    def pairs(rows):
        out={}
        for k,v in rows:
            need(k not in out,'duplicate JSON key');out[k]=v
        return out
    return json.loads(raw,object_pairs_hook=pairs)
def raw(root,name,maxbytes=2*1024*1024):
    p=root/name;need(p.is_file() and not p.is_symlink() and p.stat().st_size<=maxbytes,'missing/unsafe raw fixture evidence: '+name)
    return p.read_bytes()
def read(root,name):return unique_json(raw(root,name))
def verify_result(root,scope):
    p=read(root,'runtime-result.json')
    need(p['schemaVersion']==1 and p['source']==scope['sourceSha'] and p['tree']==scope['sourceTree'] and all(p[k] is False for k in ('productionAuthority','installedSandboxVerified','thirdPartyExecuted')) and p['syntheticOnly'] is True,'wrong runtime scope')
    digest=lambda x:re.fullmatch(r'[0-9a-f]{64}',x) is not None
    need(re.fullmatch(r'sha256:[a-f0-9]{64}',p['imageId']) and digest(p['rootfsSha256']) and p['lockSha256']==w.sha((ROOT/'plugin-host/Cargo.lock').read_bytes()) and p['files'].get('worker') and all(digest(h) for h in p['files'].values()) and 'name=seccomp,profile=builtin' in p['dockerSecurityOptions'],'wrong imported worker/lock/security receipt')
    image_tag=p['imageTag'];need(re.fullmatch(r'ge-confined-worker-fixture:[a-f0-9]{32}',image_tag),'wrong owned image tag')
    before_image=read(root,'image-before.json');image_cleanup=read(root,'image-cleanup.json')
    need(len(before_image)==1 and before_image[0]['Id']==p['imageId'] and image_tag in before_image[0]['RepoTags'] and before_image[0]['Config']['Labels'].get('ge.synthetic-image')==image_tag.split(':')[1] and image_cleanup['imageTag']==image_tag and image_cleanup['absent'] is True and image_cleanup['inspectExit']!=0 and image_cleanup['inspectStderr'] in (f'Error: No such image: {image_tag}',f'Error: No such object: {image_tag}',f'Error response from daemon: No such image: {image_tag}') and bool(image_cleanup['daemonVersion']),'wrong owned image receipt/cleanup')
    corea=raw(root,'rust-guest-core-a.wasm',w.LIMIT);coreb=raw(root,'rust-guest-core-b.wasm',w.LIMIT);component=raw(root,'rust-guest-component.wasm',w.LIMIT);g=p['rustGuest']
    need(corea==coreb and corea.startswith(b'\0asm\x01\0\0\0') and component.startswith(b'\0asm\x0d\0\x01\0') and g['target']=='wasm32-unknown-unknown' and g['compiler'].startswith('rustc 1.98.0 ') and g['linkArgs']==['--export-memory','--max-memory=16777216'] and g['guestLockSha256']==w.sha((ROOT/'plugin-host/examples/rust-transform-guest/Cargo.lock').read_bytes()) and g['WitSha256']==w.sha((ROOT/'plugin-host/wit/isolated-transform.wit').read_bytes()) and g['reproducibleIndependentBuilds']==2 and g['coreSha256']==w.sha(corea) and g['coreBytes']==len(corea) and g['componentSha256']==w.sha(component) and g['noWasi'] is True and any(x.startswith('libcore-') for x in g['targetLibrarySha256']) and all(digest(h) for h in g['targetLibrarySha256'].values()),'wrong actual Rust guest provenance')
    cases=p['cases'];need([r['case'] for r in cases]==[*w.CASES,'cancel'] and len({r['containerId'] for r in cases})==5,'wrong exact case roster')
    frames={n:raw(root,n+'-request.bin') for n in w.CASES}
    frame_lines=''.join(f'{n} {f.hex()}\n' for n,f in frames.items()).encode();w.fixture_frames(frame_lines)
    f=frames['rust-transform'];need(f[112:112+int.from_bytes(f[104:108],'big')]==component,'actual Rust Component not used')
    for c in cases:
        n=c['case'];cid=c['containerId'];need(re.fullmatch(r'[a-f0-9]{64}',cid),'invalid actual container ID')
        before=read(root,n+'-container-before.json');need(re.fullmatch(r'ge-worker-fixture-[a-f0-9]{32}',c['containerName']) and w.owned_container(before,c['containerName'],p['imageId'],cid)==cid and w.verify_container(before,p['imageId'],cid)==c['isolation'],'actual isolation receipt mismatch')
        terminal=read(root,n+'-container-terminal.json');cleanup=read(root,n+'-cleanup.json')
        need(cleanup['containerId']==cid and cleanup['absent'] is True and cleanup['inspectExit']!=0 and cleanup['inspectStderr'] in (f'Error: No such container: {cid}',f'Error: No such object: {cid}',f'Error response from daemon: No such container: {cid}') and bool(cleanup['daemonVersion']),'missing exact cleanup evidence')
        output=raw(root,n+'-response.bin',w.RESPONSE_LIMIT)
        need(terminal['Status']=='exited' and terminal['ExitCode']==c['exitCode'] and terminal['OOMKilled'] is False,'wrong actual terminal')
        if n=='cancel':
            running=read(root,n+'-container-running.json')
            need(running['Running'] is True and running['Pid']==c['startedPid']>0 and c['exitCode']==137 and c['noResultAccepted'] is True and output==b'','cancel did not terminate actual owned started child')
        else:
            need(c['exitCode']==0 and w.response(n,frames[n],output)==c['response'],'actual result differs')
    return {'schemaVersion':1,'scope':'synthetic isolated Linux OCI only','sourceSha':p['source'],'sourceTree':p['tree'],'cases':[x['case'] for x in cases],'rustCoreSha256':g['coreSha256'],'rustComponentSha256':g['componentSha256'],'reproducibleRustBuilds':2,'actualWorkerWitTransform':True,'productionAuthority':False,'installedSandboxVerified':False,'formalE2EAdmission':False}
if __name__=='__main__':
    if sys.argv[1:]==['source']:print(json.dumps(exact_source(),sort_keys=True))
    elif len(sys.argv)==3 and sys.argv[1]=='result':print(json.dumps(verify_result(Path(sys.argv[2]).resolve(strict=True),exact_source()),sort_keys=True))
    else:raise ValueError('unknown exact scope operation')
