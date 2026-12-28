"""Private Linux hosted synthetic-only worker exercise. No app, external guest,
network/credential, untrusted image download, or production activation.
Requires exact reviewed checkout and standalone locked build before invocation.
"""
import hashlib,json,os,re,selectors,signal,stat,subprocess,sys,tarfile,tempfile,time,uuid
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parents[2]
LIMIT=1_048_576
RESPONSE_LIMIT=109+65536
MEM=512*1024*1024
CASES={'echo':(b'immutable-confined-fixture',{0}), 'forbidden':(b'',{3}), 'loop':(b'',{5,11}), 'rust-transform':(b'Rust pure transform\0\xff',{0})}

def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def command(*args,timeout=30,check=True,env=None):
    r=subprocess.run(args,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    if check:need(r.returncode==0,'fixed command failed: '+str(args[0]))
    return r

def fixture_frames(raw):
    result={}
    for row in raw.decode('ascii').splitlines():
        name,encoded=row.split(' ')
        need(name in CASES and name not in result and re.fullmatch(r'[0-9a-f]+',encoded),'foreign or duplicate synthetic frame')
        frame=bytes.fromhex(encoded);need(112<=len(frame)<=LIMIT+65536+112 and frame[:8]==b'GEWASM1Q','bad request framing')
        idx=list(CASES).index(name)+1
        need(frame[8:24]==bytes([idx])*16 and frame[24:40]==bytes([9])*16,'wrong fixture identity')
        c=int.from_bytes(frame[104:108],'big');n=int.from_bytes(frame[108:112],'big')
        component=frame[112:112+c];data=frame[112+c:]
        need(8<=c<=LIMIT and n<=65536 and len(frame)==112+c+n and component.startswith(b'\0asm\x0d\0\x01\0') and hashlib.sha256(component).digest()==frame[40:72] and hashlib.sha256(data).digest()==frame[72:104] and data==CASES[name][0],'wrong fixture bytes/digest')
        result[name]=frame
    need(set(result)==set(CASES),'missing fixed fixture');return result

def response(name,request,raw):
    need(109<=len(raw)<=RESPONSE_LIMIT and raw[:8]==b'GEWASM1R' and raw[8:104]==request[8:104],'invalid or stale response identity')
    status=raw[104];length=int.from_bytes(raw[105:109],'big');out=raw[109:]
    need(length==len(out)<=65536 and status in CASES[name][1],'wrong fixed status/length')
    expected=bytes(x^0xa5 for x in CASES[name][0]) if name=='rust-transform' else CASES[name][0]
    need(out==(expected if status==0 else b''),'foreign or nonempty denied output')
    return {'status':status,'outputSha256':sha(out),'requestSha256':sha(request),'responseSha256':sha(raw)}

def verify_container(info,image,cid):
    need(info['Id']==cid and info['Image']==image and info['Path']=='/worker' and info['Args']==['--worker-v1'],'foreign container identity')
    h=info['HostConfig'];c=info['Config']
    need(c['User']=='65532:65532' and set(c['Env'])=={'PATH=','HOME=/nonexistent'} and c['Hostname']=='ge-synthetic-worker' and c['OpenStdin'] is True and c['Tty'] is False,'unsafe execution configuration')
    need(h['Privileged'] is False and h['ReadonlyRootfs'] is True and h['NetworkMode']=='none' and h['IpcMode']=='none' and h['PidMode'] in ('','private') and h['UTSMode'] in ('','private') and h['CgroupnsMode']=='private','unsafe namespace/root mode')
    need(h['CapDrop']==['ALL'] and not h.get('CapAdd') and h['SecurityOpt']==['no-new-privileges'] and h.get('Memory')==MEM and h.get('MemorySwap')==MEM and h.get('NanoCpus')==1_000_000_000 and h.get('PidsLimit')==64,'missing confinement limits')
    need(not info['Mounts'] and not h.get('Binds') and not h.get('Devices') and not h.get('DeviceRequests') and not h.get('PortBindings') and not h.get('ExtraHosts') and not h.get('OomKillDisable'),'unexpected host resource')
    limits={x['Name']:(x['Soft'],x['Hard']) for x in h['Ulimits']};need(limits=={'nofile':(64,64),'core':(0,0)},'wrong ulimits')
    return {'readOnlyRoot':True,'networkMode':'none','ipcMode':'none','nonRootUser':c['User'],'capDrop':['ALL'],'noNewPrivileges':True,'memoryBytes':MEM,'memorySwapBytes':MEM,'cpuNano':h['NanoCpus'],'pidsLimit':64,'hostMountCount':0}

def safe_library_paths(raw):
    paths=set()
    for line in raw.splitlines():
        line=line.strip()
        if re.fullmatch(r'linux-vdso\.so\.1 \(0x[0-9a-f]+\)',line):continue
        m=re.fullmatch(r'(?:[A-Za-z0-9._+-]+ => )?(/(?:lib64|lib|usr/lib)/[A-Za-z0-9._+/-]+) \(0x[0-9a-f]+\)',line)
        need(m is not None,'unknown trusted loader dependency')
        path=PurePosixPath(m[1]);need('..' not in path.parts and '.' not in path.parts,'invalid library path');paths.add(str(path))
    need(any(p.endswith('/ld-linux-x86-64.so.2') for p in paths) and len(paths)<=24,'missing loader or unbounded dependency list');return sorted(paths)

def rootfs(worker,archive):
    # Only exact host-built trusted worker; no untrusted ELF/ldd invocation.
    need(worker.is_file() and not worker.is_symlink() and worker.resolve()==worker,'unexpected worker executable')
    need(0<worker.stat().st_size<=512*1024*1024,'worker size limit')
    data=worker.read_bytes();need(data[:6]==b'\x7fELF\x02\x01' and data[18:20]==b'\x3e\0','wrong native ELF64 worker')
    deps=safe_library_paths(command('/usr/bin/ldd',str(worker)).stdout.decode('ascii'))
    hashes={'worker':sha(data)}
    with tarfile.open(archive,'x') as tar:
        def add(name,data):
            import io
            entry=tarfile.TarInfo(name);entry.size=len(data);entry.mode=0o555;entry.uid=entry.gid=0;tar.addfile(entry,io.BytesIO(data))
        add('worker',data)
        for p in deps:
            f=Path(p).resolve(strict=True);need(str(f).startswith(('/usr/lib/','/lib/','/lib64/')) and f.is_file() and f.stat().st_uid==0 and not(f.stat().st_mode&0o022) and f.stat().st_size<=128*1024*1024,'unsafe host runtime dependency')
            b=f.read_bytes();add(p.lstrip('/'),b);hashes[p.lstrip('/')]=sha(b)
    return hashes

DOCKER_BASE=None
DOCKER_ENV=None
def docker(*args,timeout=20,check=True):
    need(DOCKER_BASE is not None and DOCKER_ENV is not None,'local daemon not sealed')
    r=subprocess.run([*DOCKER_BASE,*args],env=DOCKER_ENV,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    if check:need(r.returncode==0,'fixed local Docker operation failed: '+args[0])
    return r
def missing_exact(kind,identity,result):
    # No generic failed request or daemon outage is an absence proof.
    message=result.stderr.decode('utf8').strip()
    patterns=(f'Error: No such {kind}: {identity}',f'Error: No such object: {identity}',
              f'Error response from daemon: No such {kind}: {identity}')
    return result.returncode!=0 and message in patterns

def absent_container(cid):
    gone=docker('inspect','--type=container',cid,check=False)
    version=docker('info','--format','{{.ServerVersion}}').stdout.decode('ascii').strip()
    need(missing_exact('container',cid,gone) and version,'cannot prove owned container absent from responsive local daemon')
    return {'containerId':cid,'absent':True,'daemonVersion':version,'inspectExit':gone.returncode,'inspectStderr':gone.stderr.decode('utf8').strip()}

def owned_container(info,name,image,cid=None):
    need(info['Name']=='/'+name and info['Image']==image and info['Config']['Labels'].get('ge.synthetic-fixture')=='true' and re.fullmatch(r'[a-f0-9]{64}',info['Id']) and (cid is None or info['Id']==cid),'ambiguous owned container identity')
    return info['Id']

def cleanup_created_name(name,image,cid=None):
    found=docker('inspect','--type=container',name,check=False)
    if found.returncode:
        # An already-deleted owned ID is checked independently. Never remove
        # by a CID from a failed/unvalidated create response.
        absent_container(name)
        return absent_container(cid) if cid is not None else None
    info=json.loads(found.stdout)[0]
    owned=owned_container(info,name,image,cid)
    docker('rm','-f',owned)
    return absent_container(owned)

def exact_image(tag,marker,image=None):
    info=json.loads(docker('image','inspect',tag).stdout)[0]
    need(re.fullmatch(r'sha256:[a-f0-9]{64}',info['Id']) and (image is None or image==info['Id']) and
         tag in info['RepoTags'] and info['Config']['Labels'].get('ge.synthetic-image')==marker,'ambiguous imported fixture image')
    return info['Id']

def cleanup_image(tag,marker,image=None):
    result=docker('image','inspect',tag,check=False)
    if result.returncode:
        need(missing_exact('image',tag,result) and docker('info','--format','{{.ServerVersion}}').stdout.strip(),'cannot prove owned image tag absent')
        return
    exact_image(tag,marker,image)
    # Only remove our unique tag, never an arbitrary or shared image ID.
    docker('image','rm',tag)
    gone=docker('image','inspect',tag,check=False)
    version=docker('info','--format','{{.ServerVersion}}').stdout.decode('ascii').strip()
    need(missing_exact('image',tag,gone) and version,'owned image tag remains')
    return {'imageTag':tag,'absent':True,'daemonVersion':version,'inspectExit':gone.returncode,'inspectStderr':gone.stderr.decode('utf8').strip()}

def inspect(cid):return json.loads(docker('inspect','--type=container',cid).stdout)[0]

def bounded_io(proc,data,seconds=10):
    # Bounded reads/writes; no unbounded communicate buffers, no shell.
    out=bytearray();err=bytearray();offset=0;deadline=time.monotonic()+seconds
    with selectors.DefaultSelector() as sel:
        for f,event in [(proc.stdin,selectors.EVENT_WRITE),(proc.stdout,selectors.EVENT_READ),(proc.stderr,selectors.EVENT_READ)]:
            os.set_blocking(f.fileno(),False);sel.register(f,event)
        while sel.get_map():
            remaining=deadline-time.monotonic();need(remaining>0,'worker wall timeout')
            for key,_ in sel.select(min(.1,remaining)):
                f=key.fileobj
                if f is proc.stdin:
                    offset+=os.write(f.fileno(),data[offset:offset+4096])
                    if offset==len(data):sel.unregister(f);f.close()
                else:
                    b=os.read(f.fileno(),4096)
                    if not b:sel.unregister(f);f.close();continue
                    target,limit=(out,RESPONSE_LIMIT) if f is proc.stdout else (err,4096)
                    target.extend(b);need(len(target)<=limit,'worker output bound exceeded')
        need(proc.wait(timeout=max(.01,deadline-time.monotonic()))==0 and not err,'worker process failed')
    return bytes(out)

def run_case(image,name,frame,evidence):
    # Only a fixed imported rootfs, no image pull or arbitrary path/args.
    label='ge-worker-fixture-'+uuid.uuid4().hex
    args=['create','--pull=never','--name',label,'--label','ge.synthetic-fixture=true','-i','--network=none','--ipc=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--user=65532:65532','--hostname=ge-synthetic-worker','--env=PATH=','--env=HOME=/nonexistent','--cgroupns=private','--memory=512m','--memory-swap=512m','--cpus=1','--pids-limit=64','--ulimit','nofile=64:64','--ulimit','core=0:0','--entrypoint=/worker',image,'--worker-v1']
    try:
        cid=docker(*args).stdout.decode('ascii').strip();need(re.fullmatch(r'[a-f0-9]{64}',cid),'wrong created container identity')
    except BaseException:
        cleanup_created_name(label,image);raise
    proc=None
    try:
        configuration=inspect(cid);owned_container(configuration,label,image,cid);isolation=verify_container(configuration,image,cid)
        evidence_file(evidence,name+'-container-before.json',json.dumps(configuration,sort_keys=True).encode())
        if name!='cancel':evidence_file(evidence,name+'-request.bin',frame)
        proc=subprocess.Popen([*DOCKER_BASE,'start','-ai',cid],env=DOCKER_ENV,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        if name=='cancel':
            # A genuine started child blocked on its private input; cancellation
            # must kill it before any frame is accepted, then no response.
            deadline=time.monotonic()+5
            while True:
                running=inspect(cid)['State']
                if running['Running'] and running['Pid']>0:break
                need(proc.poll() is None and time.monotonic()<deadline,'cancel fixture never actually started')
                time.sleep(.05)
            evidence_file(evidence,name+'-container-running.json',json.dumps(running,sort_keys=True).encode())
            docker('kill','--signal=KILL',cid)
            proc.stdin.close();proc.wait(timeout=5)
            out=proc.stdout.read(RESPONSE_LIMIT+1);err=proc.stderr.read(4097)
            need(len(err)<=4096,'cancel stderr bound exceeded')
            state=inspect(cid)['State'];evidence_file(evidence,name+'-container-terminal.json',json.dumps(state,sort_keys=True).encode());evidence_file(evidence,name+'-response.bin',out)
            need(not out and proc.returncode!=0 and state['Status']=='exited' and state['ExitCode']==137,'cancel did not kill exact worker or returned data')
            return {'case':'cancel','containerId':cid,'containerName':label,'isolation':isolation,'startedPid':running['Pid'],'exitCode':137,'noResultAccepted':True}
        raw=bounded_io(proc,frame)
        state=inspect(cid)['State'];evidence_file(evidence,name+'-container-terminal.json',json.dumps(state,sort_keys=True).encode());evidence_file(evidence,name+'-response.bin',raw);need(state['Status']=='exited' and state['ExitCode']==0 and state['OOMKilled'] is False,'non-normal worker terminal')
        return {'case':name,'containerId':cid,'containerName':label,'isolation':isolation,'response':response(name,frame,raw),'exitCode':0}
    finally:
        # Kill/remove only exact owned container even on timeout or malformed result.
        try:cleanup=cleanup_created_name(label,image,cid)
        finally:
            if proc is not None and proc.poll() is None:proc.kill();proc.wait(timeout=5)
        evidence_file(evidence,name+'-cleanup.json',json.dumps(cleanup,sort_keys=True).encode())

def evidence_file(root,name,data):
    need(re.fullmatch(r'[a-zA-Z0-9._-]+',name),'bad evidence name')
    with (root/name).open('xb') as f:f.write(data)

def main():
    global DOCKER_BASE,DOCKER_ENV
    e=os.environ;need(len(sys.argv)==1 and e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS')=='Linux' and e.get('GITHUB_REPOSITORY_ID')=='1460836179' and e.get('GITHUB_REPOSITORY')=='flowforever/GitEverything' and e.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and e.get('GITHUB_REF')=='refs/heads/test/plugin-platform-v1.1-compile','not exact disposable synthetic hosted lane')
    need(command('uname','-m').stdout.strip()==b'x86_64' and command('git','-C',str(ROOT),'rev-parse','HEAD').stdout.decode().strip()==e.get('GITHUB_SHA') and command('git','-C',str(ROOT),'diff','--name-only','HEAD').stdout==b'','wrong exact immutable source')
    # Docker's default seccomp profile must be enabled, not unconfined. This
    # is hosted OCI evidence ONLY, not native installed worker sandbox authority.
    temp=Path(e['RUNNER_TEMP']).resolve(strict=True)
    evidence=temp/'ge-confined-worker-proof';need(evidence.is_dir() and not evidence.is_symlink() and evidence.resolve()==evidence,'wrong private proof directory')
    config=temp/'ge-confined-worker-docker-config';config.mkdir(mode=0o700)
    sock=Path('/var/run/docker.sock');sock_meta=sock.stat()
    need(stat.S_ISSOCK(sock_meta.st_mode) and sock_meta.st_uid==0 and not(sock_meta.st_mode&0o002) and sock.resolve()==Path('/run/docker.sock'),'exact root-owned local Docker daemon unavailable')
    DOCKER_BASE=['/usr/bin/docker','--host','unix:///var/run/docker.sock','--config',str(config)]
    DOCKER_ENV={'PATH':'/usr/bin:/bin','HOME':str(config),'LC_ALL':'C'}
    def interrupted(_signal,_frame):raise RuntimeError('synthetic worker interrupted')
    signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
    security=json.loads(docker('info','--format','{{json .SecurityOptions}}').stdout)
    need(any(x=='name=seccomp,profile=builtin' for x in security),'default seccomp unavailable')
    target=temp/'ge-confined-worker-target'
    need(not target.exists() and not target.is_symlink(),'fresh worker-only build target required')
    lock=ROOT/'plugin-host/Cargo.lock';lock_before=sha(lock.read_bytes())
    # Only fixed standalone crate, existing checked-in lock, no product build,
    # no arbitrary args or host path chosen by a plugin. Fresh output only.
    cargo_env=dict(os.environ,CARGO_TARGET_DIR=str(target),CARGO_INCREMENTAL='0')
    need(not any(k in cargo_env for k in ('RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTC_WRAPPER','RUSTC_WORKSPACE_WRAPPER','CARGO_BUILD_TARGET','CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS','LD_PRELOAD','LD_LIBRARY_PATH','LD_AUDIT')),'unexpected Rust build overrides')
    # Dependency-free Rust core module. Exactly two fresh target builds to
    # establish reproducible actual bytes, not a WAT or header-only substitute.
    guest=ROOT/'plugin-host/examples/rust-transform-guest'
    guest_lock_sha=sha((guest/'Cargo.lock').read_bytes());cores=[]
    rust_version=command('rustc','+1.98.0','-vV').stdout.decode('ascii')
    need(rust_version.startswith('rustc 1.98.0 '),'wrong Rust host toolchain')
    libdir=Path(command('rustc','+1.98.0','--print','target-libdir','--target','wasm32-unknown-unknown').stdout.decode().strip()).resolve(strict=True)
    target_libraries={p.name:sha(p.read_bytes()) for p in sorted(libdir.glob('*.rlib'))}
    need(any(x.startswith('libcore-') for x in target_libraries),'actual official wasm target not installed')
    for suffix in ('a','b'):
        dest=temp/('ge-confined-rust-guest-'+suffix);need(not dest.exists() and not dest.is_symlink(),'fresh Rust guest target required')
        env=dict(cargo_env,CARGO_TARGET_DIR=str(dest),CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS='-C link-arg=--export-memory -C link-arg=--max-memory=16777216')
        subprocess.run(['cargo','+1.98.0','build','--locked','--release','--manifest-path',str(guest/'Cargo.toml'),'--target','wasm32-unknown-unknown','--jobs','2'],env=env,cwd=ROOT,timeout=180,check=True,stdout=sys.stderr)
        core=dest/'wasm32-unknown-unknown/release/ge_rust_transform_guest.wasm'
        need(core.is_file() and not core.is_symlink() and core.resolve()==core and 8<=core.stat().st_size<=LIMIT,'missing exact Rust guest output')
        cores.append(core.read_bytes())
    need(cores[0]==cores[1] and cores[0].startswith(b'\0asm\x01\0\0\0') and sha((guest/'Cargo.lock').read_bytes())==guest_lock_sha,'Rust guest build not reproducible or lock changed')
    subprocess.run(['cargo','+1.98.0','build','--locked','--manifest-path',str(ROOT/'plugin-host/Cargo.toml'),'--bin','ge-plugin-host','--example','confined-fixtures','--jobs','2'],env=cargo_env,cwd=ROOT,timeout=1800,check=True,stdout=sys.stderr)
    need(sha(lock.read_bytes())==lock_before and command('git','-C',str(ROOT),'diff','--name-only','HEAD').stdout==b'','worker lock/source changed during build')
    build=target/'debug';worker=build/'ge-plugin-host';exporter=build/'examples/confined-fixtures'
    need(exporter.is_file() and not exporter.is_symlink() and exporter.resolve()==exporter,'wrong fixed exporter')
    frames=fixture_frames(command(str(exporter),timeout=10,env={'PATH':'/usr/bin:/bin','GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_TEMP':str(temp),'GE_FIXED_RUST_GUEST_SHA256':sha(cores[0])}).stdout)
    evidence_file(evidence,'rust-guest-core-a.wasm',cores[0]);evidence_file(evidence,'rust-guest-core-b.wasm',cores[1])
    frame=frames['rust-transform'];size=int.from_bytes(frame[104:108],'big');evidence_file(evidence,'rust-guest-component.wasm',frame[112:112+size])
    with tempfile.TemporaryDirectory(prefix='ge-worker-oci-',dir=e['RUNNER_TEMP']) as tmp:
        tar=Path(tmp)/'rootfs.tar';hashes=rootfs(worker,tar)
        marker=uuid.uuid4().hex;tag='ge-confined-worker-fixture:'+marker
        pre=docker('image','inspect',tag,check=False)
        need(missing_exact('image',tag,pre),'unexpected preexisting fixture image tag')
        image=None
        try:
            imported=docker('import','--platform=linux/amd64','--change','LABEL ge.synthetic-image='+marker,str(tar),tag,timeout=90).stdout.decode('ascii').strip()
            image=exact_image(tag,marker,imported)
            evidence_file(evidence,'image-before.json',docker('image','inspect',tag).stdout)
            rows=[run_case(image,name,frames[name],evidence) for name in CASES]
            rows.append(run_case(image,'cancel',b'',evidence))
            result={'schemaVersion':1,'source':e['GITHUB_SHA'],'tree':command('git','-C',str(ROOT),'rev-parse','HEAD^{tree}').stdout.decode().strip(),'imageId':image,'lockSha256':lock_before,'rustGuest':{'target':'wasm32-unknown-unknown','compiler':rust_version,'linkArgs':['--export-memory','--max-memory=16777216'],'targetLibrarySha256':target_libraries,'guestLockSha256':guest_lock_sha,'coreSha256':sha(cores[0]),'coreBytes':len(cores[0]),'reproducibleIndependentBuilds':2,'componentSha256':frames['rust-transform'][40:72].hex(),'WitSha256':sha((ROOT/'plugin-host/wit/isolated-transform.wit').read_bytes()),'noWasi':True},'rootfsSha256':sha(tar.read_bytes()),'files':hashes,'dockerSecurityOptions':security,'cases':rows,'productionAuthority':False,'installedSandboxVerified':False,'thirdPartyExecuted':False,'syntheticOnly':True}
        finally:image_cleanup=cleanup_image(tag,marker,image)
        need(image_cleanup is not None,'missing actual image tag cleanup receipt')
        evidence_file(evidence,'image-cleanup.json',json.dumps(image_cleanup,sort_keys=True).encode())
        result['imageTag']=tag;print(json.dumps(result,sort_keys=True))
if __name__=='__main__':main()
