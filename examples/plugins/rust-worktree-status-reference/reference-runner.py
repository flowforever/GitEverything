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
REVIEWED_PRODUCERS={}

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
    approved=REVIEWED_PRODUCERS.get((source,tree))
    need(approved is not None,'no independently reviewed actual reference producer pins yet')
    root=Path(e['RUNNER_TEMP']).resolve(strict=True)/'ge-worktree-reference-input'
    need(root.is_dir() and not root.is_symlink() and root.resolve()==root,'wrong exact fixture root')
    raw_arch=platform.machine().lower();arch={'amd64':'x86_64','x86_64':'x86_64','aarch64':'aarch64','arm64':'aarch64'}.get(raw_arch)
    suffix={'linux':'unknown-linux-gnu','win32':'pc-windows-msvc','darwin':'apple-darwin'}.get(sys.platform)
    target=f'{arch}-{suffix}';need(target in proof.TARGETS and target==e.get('GE_WORKTREE_REFERENCE_EXPECTED_TARGET'),'wrong real sidecar architecture')
    need(approved.get(target)=={key:e.get('GE_WORKTREE_REFERENCE_EXPECTED_'+key.upper()+'_SHA256') for key in ('component','sidecar','worker','exporter')},'foreign or unreviewed actual artifact pins')
    binary_suffix='.exe' if sys.platform=='win32' else ''
    _,component=checked_file(root,'guest.component.wasm',e['GE_WORKTREE_REFERENCE_EXPECTED_COMPONENT_SHA256'],1024*1024)
    sidecar,sidecar_raw=checked_file(root,'ge-worktree-status-sidecar'+binary_suffix,e['GE_WORKTREE_REFERENCE_EXPECTED_SIDECAR_SHA256'],128*1024*1024,target)
    worker,worker_raw=checked_file(root,'ge-plugin-host'+binary_suffix,e['GE_WORKTREE_REFERENCE_EXPECTED_WORKER_SHA256'],512*1024*1024,target)
    exporter,exporter_raw=checked_file(root,'export_fixture'+binary_suffix,e['GE_WORKTREE_REFERENCE_EXPECTED_EXPORTER_SHA256'],128*1024*1024,target)
    export=run_fixed(exporter,None,b'',2048,root);q,r=proof.verify_fixture_export(export)
    actual_sidecar=run_fixed(sidecar,'--worktree-status-v1',q,proof.RESPONSE_SIZE,root)
    actual_worker=run_fixed(worker,'--worker-v1',proof.worker_request(component,q),proof.MAX_FRAME,root)
    result=proof.verify_parity(component,export,actual_worker,actual_sidecar)
    for f,raw in [(sidecar,sidecar_raw),(worker,worker_raw),(exporter,exporter_raw)]:need(proof.sha(f.read_bytes())==proof.sha(raw),'fixture binary changed')
    lock=proof.sha((Path(__file__).parent/'Cargo.lock').read_bytes())
    result.update(proof.artifact_pins(source,tree,component,sidecar_raw,target,lock));result['actualFixedSyntheticChildParity']=True;result['installedSandboxVerified']=False
    out=Path(e['RUNNER_TEMP']).resolve(strict=True)/'ge-worktree-reference-proof'
    need(out.is_dir() and not out.is_symlink() and out.resolve()==out,'wrong exact reference evidence root')
    for n,b in [('fixture-export.txt',export),('sidecar-response.bin',actual_sidecar),('worker-response.bin',actual_worker)]:
        with (out/n).open('xb') as f:f.write(b)
    print(json.dumps(result,sort_keys=True))
if __name__=='__main__':main()
