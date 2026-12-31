"""Fixed first-party synthetic hosted parity consumer (not product launcher).
Inputs must be independently authenticated by the future scoped CI producer.
No external plugin, repo, credential or arbitrary command gets executed.
"""
import importlib.util,json,os,platform,re,subprocess,sys,threading,time
from pathlib import Path
spec=importlib.util.spec_from_file_location('proof',Path(__file__).with_name('reference-proof.py'));proof=importlib.util.module_from_spec(spec);spec.loader.exec_module(proof)
need=proof.need
# Populated only in a reviewed exact later consumer after actual producer
# run/job/attempt/artifact digest verification; renderer/user env is NOT trust.
REVIEWED_PRODUCER_PARENT="74572e4b63f7620c4315b087ec7f85f652f8ab52"
REVIEWED_PRODUCER_TREE="9e535389c85af6347d9014e06cd482c79b6eca87"
REPAIR_PARENT="307168c4774b9304ea535fc0f1d8921209e98e77"
REPAIR_TREE="fc4c49a747cdbc6e343c14c2dbc21fd60f80cdfa"

def checked_file(root,name,digest,limit,target=None):
    f=root/name
    need(f.is_file() and not f.is_symlink() and f.resolve()==f and 0<f.stat().st_size<=limit and re.fullmatch(r'[a-f0-9]{64}',digest),'missing exact private fixture input')
    raw=f.read_bytes();need(proof.sha(raw)==digest,'actual fixture digest differs')
    if target is not None:proof.native_format(raw,target)
    return f,raw

def run_fixed(exe,flag,request,limit,root):
    # Known first-party bytes from independent producer. Not safe as an
    # arbitrary native plugin launcher; no OS sandbox claim on these hosts.
    need(flag in (None,'--worker-v1','--worktree-status-v1'),'unknown fixed fixture mode')
    env={}
    if sys.platform=='win32':env['SystemRoot']=os.environ['SystemRoot']
    child=subprocess.Popen([str(exe)]+([flag] if flag else []),cwd=root,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    out=[];errs=[];write_errors=[];oversize=threading.Event()
    def read(f,cap,rows):
        try:
            b=f.read(cap+1);rows.append(b)
            if len(b)>cap:oversize.set()
        finally:f.close()
    def write():
        try:child.stdin.write(request);child.stdin.close()
        except (OSError,ValueError) as e:write_errors.append(type(e).__name__)
    threads=[threading.Thread(target=write,daemon=True),threading.Thread(target=read,args=(child.stdout,limit,out),daemon=True),threading.Thread(target=read,args=(child.stderr,4096,errs),daemon=True)]
    for t in threads:t.start()
    deadline=time.monotonic()+10
    try:
        while child.poll() is None:
            need(time.monotonic()<deadline and not oversize.is_set(),'fixed fixture wall/output budget')
            time.sleep(.005)
        for t in threads:t.join(max(.01,deadline-time.monotonic()))
        need(child.returncode==0 and not any(t.is_alive() for t in threads) and not write_errors and not oversize.is_set() and len(out)==1 and len(errs)==1 and not errs[0],'fixed fixture failed or exceeded bounds')
        return out[0]
    finally:
        if child.poll() is None:child.kill();child.wait(timeout=5)
        for t in threads:t.join(.1)
        need(child.poll() is not None and not any(t.is_alive() for t in threads),'fixed child cleanup incomplete')

def main():
    e=os.environ
    need(len(sys.argv)==1 and e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('GITHUB_REPOSITORY_ID')=='1460836179' and e.get('GITHUB_REPOSITORY')=='flowforever/GitEverything' and e.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and e.get('GITHUB_REF')=='refs/heads/test/plugin-platform-v1.1-compile','not exact synthetic hosted reference')
    repo=Path(__file__).resolve().parents[3]
    git=lambda *a:subprocess.check_output(['git','-C',str(repo),*a],text=True,timeout=15).strip()
    source=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
    need(source==e.get('GITHUB_SHA')==e.get('GE_WORKTREE_REFERENCE_EXPECTED_SOURCE') and tree==e.get('GE_WORKTREE_REFERENCE_EXPECTED_TREE') and not git('diff','--name-only','HEAD'),'wrong actual immutable reference source')
    need(git('rev-parse','HEAD^')==REPAIR_PARENT and git('rev-parse','HEAD^^{tree}')==REPAIR_TREE and git('rev-parse','HEAD^^')==REVIEWED_PRODUCER_PARENT and git('rev-parse','HEAD^^^{tree}')==REVIEWED_PRODUCER_TREE,'wrong exact reviewed producer parent')
    need('GH_TOKEN' not in e and 'GITHUB_TOKEN' not in e,'download credentials must not reach fixed child runtime')
    pins=json.loads((repo/'scripts/plugin-worktree-consumer-pins.json').read_bytes())
    need(pins['reviewedProducerParent']==REVIEWED_PRODUCER_PARENT and pins['reviewedProducerParentTree']==REVIEWED_PRODUCER_TREE,'foreign reviewed producer pins')
    root=Path(e['RUNNER_TEMP']).resolve(strict=True)/'ge-worktree-reference-input'
    need(root.is_dir() and not root.is_symlink() and root.resolve()==root,'wrong exact fixture root')
    raw_arch=platform.machine().lower();arch={'amd64':'x86_64','x86_64':'x86_64','aarch64':'aarch64','arm64':'aarch64'}.get(raw_arch)
    suffix={'linux':'unknown-linux-gnu','win32':'pc-windows-msvc','darwin':'apple-darwin'}.get(sys.platform)
    target=f'{arch}-{suffix}';lane={'linux':'linux','win32':'windows','darwin':'macos-intel'}.get(sys.platform)
    need(lane==e.get('PLATFORM') and lane in pins['producers'] and target==pins['producers'][lane]['receipt']['nativeTarget'],'wrong real sidecar architecture')
    native=pins['producers'][lane]['receipt']['nativeBinaries'];shared=pins['producers']['linux']['receipt']['sharedGuest']['component']
    approved={'component':shared['sha256'],'sidecar':native['ge-worktree-status-sidecar']['sha256'],'worker':native['ge-plugin-host']['sha256'],'exporter':native['export_fixture']['sha256']}
    binary_suffix='.exe' if sys.platform=='win32' else ''
    need({p.name for p in root.iterdir()}=={'guest.component.wasm',*[n+binary_suffix for n in ('ge-worktree-status-sidecar','ge-plugin-host','export_fixture')]},'unexpected restored fixture files')
    _,component=checked_file(root,'guest.component.wasm',approved['component'],1024*1024)
    sidecar,sidecar_raw=checked_file(root,'ge-worktree-status-sidecar'+binary_suffix,approved['sidecar'],128*1024*1024,target)
    worker,worker_raw=checked_file(root,'ge-plugin-host'+binary_suffix,approved['worker'],512*1024*1024,target)
    exporter,exporter_raw=checked_file(root,'export_fixture'+binary_suffix,approved['exporter'],128*1024*1024,target)
    out=Path(e['RUNNER_TEMP']).resolve(strict=True)/'ge-worktree-reference-proof'
    need(out.is_dir() and not out.is_symlink() and out.resolve()==out,'wrong exact reference evidence root')
    identities=json.loads((out/'producer-identities.json').read_bytes())
    roles=['linux'] if lane=='linux' else ['linux',lane]
    expected=[{x:pins['producers'][k][x] for x in ('artifactId','runId','runAttempt','jobId','sourceSha','sourceTree','archiveSha256','runConclusion')}|{'jobConclusion':'success'} for k in roles]
    need(identities=={'producerIdentities':expected,'restoredExactBytes':True,'actualParity':False,'productionAuthority':False,'sharedComponentSha256':shared['sha256']},'missing exact reviewed restored producer receipt')
    export=run_fixed(exporter,None,b'',2048,root);q,r=proof.verify_fixture_export(export)
    actual_sidecar=run_fixed(sidecar,'--worktree-status-v1',q,proof.RESPONSE_SIZE,root)
    actual_worker=run_fixed(worker,'--worker-v1',proof.worker_request(component,q),proof.MAX_FRAME,root)
    result=proof.verify_parity(component,export,actual_worker,actual_sidecar)
    for f,raw in [(sidecar,sidecar_raw),(worker,worker_raw),(exporter,exporter_raw)]:need(proof.sha(f.read_bytes())==proof.sha(raw),'fixture binary changed')
    lock=proof.sha(subprocess.check_output(['git','-C',str(repo),'show','HEAD:examples/plugins/rust-worktree-status-reference/Cargo.lock'],timeout=15))
    result.update(proof.artifact_pins(source,tree,component,sidecar_raw,target,lock));result['actualFixedSyntheticChildParity']=True;result['installedSandboxVerified']=False;result['providerExecution']=False;result['appPackage']=False;result['producerSources']={k:{x:pins['producers'][k][x] for x in ('artifactId','runId','runAttempt','jobId','sourceSha','sourceTree','archiveSha256')} for k in ({'linux'} if lane=='linux' else {'linux',lane})}
    for n,b in [('fixture-export.txt',export),('sidecar-response.bin',actual_sidecar),('worker-response.bin',actual_worker)]:
        with (out/n).open('xb') as f:f.write(b)
    print(json.dumps(result,sort_keys=True))
if __name__=='__main__':main()
