"""Exact previously built unsigned Worker in disposable hosted Linux OCI only.
No Worker/app build, host execution, production key or installed sandbox grant.
"""
import hashlib,io,json,os,re,selectors,signal,stat,struct,subprocess,sys,tarfile,tempfile,time,uuid,zipfile
from pathlib import Path
# -I -S isolate Python's ambient startup. Add ONLY the exact sibling script
# directory for reviewed relative imports; no PYTHONPATH/site files.
if __name__=='__main__':
    if not(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and Path(__file__).resolve()==Path('/home/runner/work/GitEverything/GitEverything/plugin-host/ci/static_runtime.py')):
        raise ValueError('wrong isolated hosted Python entry point')
sys.path.insert(0,str(Path(__file__).resolve().parent))
import confined_worker as w
import confined_scope as historical
import static_runtime_scope as scope
ROOT=Path(__file__).resolve().parents[2]
STATIC=(18100926714,52416481623,162141261448,'0658258c47b681c5439e5fc92bf469b8fe6e8823','211ec6e87db320f600665268f0a97c694c803def',4932239,'7ac74112782a1268b160b47c232081cd610b2352dda1f60693b5aa3f9f01a76d','unsigned-static-worker-52416481623-attempt-1-0658258c47b681c5439e5fc92bf469b8fe6e8823','test/plugin-worker-static-closure')
FIXTURE=(18036837235,52262664927,161620304513,'d9b34bab5f7dd784b5c17b427a9d79ef38c0f782','1924f586b7f82fdd8b6adec5046237290fef82b2',28080,'da4901fe4ac29b63c6cc10963d48b8a93a130cd18e0a811a2452c57a7e0f2bd7','plugin-rust-confined-worker-52262664927-attempt-1','test/plugin-platform-v1.1-compile')
IMAGE_SHA='d50add4c4a3e98aa411495c0183337155e6363901343483fd3b7caca5e6ad0e3'
IMAGE_SIZE=16397512
LOCK='a1298f15c08922baa356f32d5a9558fec2982647463aa1bbd82e370e90c7e9d5'
PARSER='9f97aae6bced0d56b3894e0e1131ec40417da7af66f7a4008e9631f60cf14bd9'
CASES=('echo','forbidden','loop','rust-transform','broker','wrong-abi','malformed-magic','malformed-digest','malformed-zero-id','malformed-trailing','cancel','outer-input-timeout','fresh-echo')
STATIC_MEMBERS={'build-1.log','build-2.log','cargo-fetch.log','ge-plugin-host-linux-x86_64.unsigned','parser-shim-compile.log','parser-test-compile.log','parser-test.log','runtime-tree.txt','unsigned-build-provenance.json'}
FIXTURE_MEMBERS={'SHA256SUMS','build-runtime.log','guard-tests.log','image-before.json','image-cleanup.json','runtime-replayed.json','runtime-result.json','rust-guest-component.wasm','rust-guest-core-a.wasm','rust-guest-core-b.wasm','scope-tests.log','source-scope.json','source-scope-after.json'}
for n in w.CASES:FIXTURE_MEMBERS.update(n+'-'+s for s in ('cleanup.json','container-before.json','container-terminal.json','request.bin','response.bin'))
FIXTURE_MEMBERS.update('cancel-'+s for s in ('cleanup.json','container-before.json','container-running.json','container-terminal.json','response.bin'))
need=w.need
sha=w.sha
def unique(raw):return historical.unique_json(raw)
def canonical(o):return json.dumps(o,sort_keys=True,separators=(',',':')).encode()+b'\n'
def write(root,name,data):w.evidence_file(root,name,data)
def exact_input(p,maxsize):
    need(p.is_absolute() and p.resolve(strict=True)==p and not p.is_symlink(),'redirected exact input')
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
    try:
        info=os.fstat(fd);need(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_uid==os.geteuid() and 0<info.st_size<=maxsize,'wrong exact owned input')
        key=lambda s:(s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_size,s.st_mtime_ns,s.st_ctime_ns,s.st_nlink)
        need(key(info)==key(p.lstat()),'exact input changed before read')
        with os.fdopen(os.dup(fd),'rb') as f:b=f.read(maxsize+1)
        need(len(b)==info.st_size and key(os.fstat(fd))==key(info) and key(p.lstat())==key(info),'exact input changed during read')
        return b
    finally:os.close(fd)
def verify_metadata(meta,run,job,pin):
    artifact,rid,jid,head,tree,size,digest,name,branch=pin
    need(meta['id']==artifact and meta['name']==name and meta['size_in_bytes']==size and meta['digest']=='sha256:'+digest and meta['expired'] is False,'wrong immutable artifact metadata')
    a=meta['workflow_run'];need(a['id']==rid and a['head_sha']==head and a['head_branch']==branch and a['repository_id']==a['head_repository_id']==1460836179,'wrong immutable artifact run')
    need(run['id']==rid and run['run_attempt']==1 and run['head_sha']==head and run['head_branch']==branch and run['event']=='workflow_dispatch' and run['path'].split('@')[0]=='.github/workflows/e2e-regression.yml' and run['repository']['id']==run['head_repository']['id']==1460836179 and run['status']=='completed' and run['conclusion']=='success','wrong exact hosted source run')
    jname='linux-static-worker' if pin==STATIC else 'plugin-platform-forward-rust-confined-worker'
    need(job['id']==jid and job['run_id']==rid and job['run_attempt']==1 and job['head_sha']==head and job['name']==jname and job['status']=='completed' and job['conclusion']=='success','wrong exact successful job')
    expected='Reproduce strict static worker twice without launching' if pin==STATIC else 'Actual isolated Rust Component and fixed worker synthetic runtime only'
    steps=job['steps'];need(len(steps)==8 and all(x['status']=='completed' and x['conclusion']=='success' for x in steps) and sum(x['name']==expected for x in steps)==1 and sum(x['name'].startswith('Run actions/upload-artifact@') for x in steps)==1,'missing exact actual fixture/build or upload step')
def verify_current_run(run,job_list,identity):
    expected=int(identity['run']);attempt=int(identity['attempt']);source=identity['sourceSha'];runner=identity['host']['runnerName']
    need(run['id']==expected and run['run_attempt']==attempt and run['head_sha']==source and run['head_branch']==scope.BRANCH.removeprefix('refs/heads/') and run['event']=='workflow_dispatch' and run['path'].split('@')[0]==scope.WORKFLOW and run['repository']['id']==run['head_repository']['id']==1460836179 and run['status']=='in_progress' and run['conclusion'] is None,'current actual GitHub run does not authorize exact synthetic scope')
    rows=[j for j in job_list['jobs'] if j['name']=='linux-static-worker-runtime'];need(len(rows)==1,'wrong current actual job roster')
    j=rows[0];need(j['run_id']==expected and j['run_attempt']==attempt and j['head_sha']==source and j['status']=='in_progress' and j['conclusion'] is None and j['runner_name']==runner and j['runner_group_name']=='GitHub Actions' and j['labels']==['ubuntu-24.04'] and type(j['id']) is int and j['id']>0,'wrong exact actual hosted runner/job')
    return {'runId':expected,'jobId':j['id'],'attempt':attempt,'runnerName':runner,'currentRunAuthenticated':True}
def archive_members(raw,pin,roster,maximum):
    need(len(raw)==pin[5] and sha(raw)==pin[6],'artifact compressed bytes mismatch')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist();need(set(z.namelist())==roster and len(infos)==len(roster) and sum(x.file_size for x in infos)<=maximum and all((x.external_attr>>16)&0o170000==0o100000 for x in infos),'foreign or excessive artifact ZIP member')
        need(z.testzip() is None,'artifact CRC failed')
        return {x.filename:z.read(x) for x in infos}
def strict_static(b):
    end=lambda a,n:(a+n if a+n<1<<64 else -1)
    page=4096;maximum=512*1024*1024
    need(len(b)==IMAGE_SIZE and sha(b)==IMAGE_SHA and b[:7]==b'\x7fELF\x02\x01\x01' and b[7] in (0,3) and b[8:16]==b'\0'*8,'wrong pinned ELF image bytes')
    typ,machine,version,entry,phoff,_,flags,eh,phsize,num,*_=struct.unpack_from('<HHIQQQIHHHHHH',b,16)
    need((typ,machine,version,flags,eh,phsize)==(2,62,1,0,64,56) and entry>0 and phoff>=64 and phoff%8==0 and 0<num<=128 and 0<end(phoff,num*56)<=len(b),'wrong static ELF header')
    loads=[];files=[];stack=0;entry_ok=False
    for i in range(num):
        kind,f,o,v,_,fs,ms,align=struct.unpack_from('<IIQQQQQQ',b,phoff+i*56)
        need(f&~7==0 and 0<=end(o,fs)<=len(b) and (align<=1 or align&(align-1)==0 and o%align==v%align),'wrong static ELF segment bounds/alignment')
        if kind==1:
            need(fs<=ms and 0<ms<=maximum and v>=page and align>=page and o%page==v%page and f&4 and f&3!=3,'wrong static LOAD')
            def pages(begin,length,seen):
                upper=end(begin,length);rounded=end(upper,page-1);lo=begin&~(page-1);hi=rounded&~(page-1)
                need(upper>=0 and rounded>=0 and all(not(lo<y and x<hi) for x,y in seen),'static LOAD page overlap');seen.append((lo,hi))
            pages(v,ms,loads)
            if fs:pages(o,fs,files)
            entry_ok|=bool(f&1 and v<=entry<end(v,fs))
        elif kind==0x6474e551:need(stack==0 and f==6 and fs==ms==0,'wrong nonexec stack');stack+=1
        else:need(kind in (0,4,6,7,0x6474e550,0x6474e552,0x6474e553),'dynamic/unknown ELF program header')
    need(entry_ok and stack==1 and loads and max(y for _,y in loads)-min(x for x,_ in loads)<=maximum,'not strict static image shape')
    return {'sha256':sha(b),'size':len(b),'elf64EtExecX86_64':True,'noDynamicOrInterpreter':True,'nonExecutableStack':True,'nonOverlappingLoadPages':True,'loadSegments':len(loads),'pageBytes':page}
def verified_static(files):
    r=unique(files['unsigned-build-provenance.json']);i=r['identity'];a=i['activation'];b=files['ge-plugin-host-linux-x86_64.unsigned']
    need(i['recipeHead']==a['sourceSha']==STATIC[3] and i['recipeTree']==a['sourceTree']==STATIC[4] and i['lockSha256']==LOCK and i['lockBytes']==34071 and i['coreParserSha256']==PARSER and r['run']['id']==str(STATIC[1]) and r['run']['attempt']=='1','wrong protected static receipt')
    need(r['independentFreshBuilds']==[{'sha256':IMAGE_SHA,'size':IMAGE_SIZE}]*2 and r['artifact']=={'path':'ge-plugin-host-linux-x86_64.unsigned','sha256':IMAGE_SHA,'size':IMAGE_SIZE} and r['actualPageBytes']==4096 and r['parserTestsSha256']==sha(files['parser-test.log']) and b'test result: ok. 3 passed; 0 failed; 0 ignored' in files['parser-test.log'],'wrong two proven static builds')
    need(all(r[k] is False for k in ('workerLaunched','appBuilt','installed','deploymentReceiptCreated','signatureCreated','baselineAdmission','osConfinementVerified','windowsMacCompatibilityVerified')) and all(a[k] is False for k in ('productionAuthority','provider','workerLaunch','formalE2EAdmission')),'prior build authority changed')
    return b,strict_static(b)
def verified_fixture(files,private):
    checks=files['SHA256SUMS'].decode('ascii').splitlines();seen=set()
    for line in checks:
        m=re.fullmatch(r'([a-f0-9]{64})  \./([a-zA-Z0-9._-]+)',line);need(m and m[2] not in seen and m[2] in files and sha(files[m[2]])==m[1],'historical fixture member hash mismatch');seen.add(m[2])
    need(seen==set(files)-{'SHA256SUMS'},'incomplete historical fixture SHA roster')
    prior=unique(files['source-scope.json']);need(prior==unique(files['source-scope-after.json']) and prior['sourceSha']==FIXTURE[3] and prior['sourceTree']==FIXTURE[4] and prior['productionAuthority'] is False,'wrong pinned historical fixture source')
    private.mkdir(mode=0o700)
    for n,b in files.items():write(private,n,b)
    replay=historical.verify_result(private,prior);need(replay==unique(files['runtime-replayed.json']),'prior exact OCI replay differs')
    frames=w.fixture_frames(''.join(n+' '+files[n+'-request.bin'].hex()+'\n' for n in w.CASES).encode())
    return frames,replay
def fixed_frames(original,run,attempt):
    need(set(original)==set(w.CASES) and re.fullmatch('[1-9][0-9]*',run) and re.fullmatch('[1-9][0-9]*',attempt),'wrong fixed fixture generation')
    generation=hashlib.sha256(('static-runtime-v1:'+run+':'+attempt).encode()).digest()[:16]
    def make(name,base,before=None,after=None):
        n=int.from_bytes(base[104:108],'big');c=base[112:112+n];data=base[112+n:]
        if before is not None:
            need(len(before)==len(after) and c.count(before)==1,'not exact fixed same-length fixture mutation');c=c.replace(before,after,1)
        ident=hashlib.sha256(('static-runtime-v1:'+run+':'+attempt+':'+name).encode()).digest()[:16]
        return b'GEWASM1Q'+ident+generation+hashlib.sha256(c).digest()+hashlib.sha256(data).digest()+len(c).to_bytes(4,'big')+len(data).to_bytes(4,'big')+c+data
    out={n:make(n,original[n]) for n in w.CASES}
    out['broker']=make('broker',original['forbidden'],b'wasi:filesystem/types@0.2.0',b'ge:broker/credentials@0.2.0')
    out['wrong-abi']=make('wrong-abi',original['echo'],b'abi-version',b'abi-versiox')
    for name in ('malformed-magic','malformed-digest','malformed-zero-id','malformed-trailing'):
        f=make(name,original['echo'])
        if name=='malformed-magic':f=b'GEWASM9Q'+f[8:]
        elif name=='malformed-digest':f=f[:40]+bytes([f[40]^1])+f[41:]
        elif name=='malformed-zero-id':f=f[:8]+b'\0'*16+f[24:]
        else:f+=b'\0'
        out[name]=f
    out['cancel']=out['outer-input-timeout']=b''
    out['fresh-echo']=make('fresh-echo',original['echo'])
    need(set(out)==set(CASES),'wrong current fixed case roster')
    return out
def rootfs(b,archive):
    strict_static(b)
    with tarfile.open(archive,'x',format=tarfile.USTAR_FORMAT) as tar:
        e=tarfile.TarInfo('worker');e.size=len(b);e.mode=0o555;e.uid=e.gid=e.mtime=0;tar.addfile(e,io.BytesIO(b))
    with tarfile.open(archive,'r:') as tar:
        m=tar.getmembers();need(len(m)==1 and m[0].name=='worker' and m[0].isreg() and (m[0].uid,m[0].gid,m[0].mode)==(0,0,0o555) and sha(tar.extractfile(m[0]).read())==IMAGE_SHA,'wrong one-member rootfs')
    return sha(archive.read_bytes())
def fixture_receipt(work,evidence,identity,frames,root_hash):
    receipt={'schema':'ephemeral-static-worker-fixture-v1','scope':identity,'priorStaticArtifact':STATIC[0],'priorStaticArchiveSha256':STATIC[6],'workerSha256':IMAGE_SHA,'workerBytes':IMAGE_SIZE,'priorFixtureArtifact':FIXTURE[0],'priorFixtureArchiveSha256':FIXTURE[6],'rootfsSha256':root_hash,'cases':{n:sha(frames[n]) for n in CASES},'productionAuthority':False,'installedSandboxVerified':False}
    raw=canonical(receipt);write(evidence,'fixture-receipt.json',raw)
    key=work/'ephemeral-fixture.key';public=evidence/'fixture-public.pem';sig=evidence/'fixture-signature.bin';msg=evidence/'fixture-receipt.json'
    env={'PATH':'/usr/bin:/bin','HOME':str(work),'LC_ALL':'C'}
    def ssl(*args):w.command('/usr/bin/openssl',*map(str,args),timeout=15,env=env)
    ssl('genpkey','-algorithm','ED25519','-out',key);key.chmod(0o600)
    ssl('pkey','-in',key,'-pubout','-out',public);ssl('pkeyutl','-sign','-rawin','-inkey',key,'-in',msg,'-out',sig)
    key.unlink();need(len(sig.read_bytes())==64,'wrong synthetic signature size')
    public_hash=sha(public.read_bytes());sig_hash=sha(sig.read_bytes())
    def verify():
        need(msg.read_bytes()==raw and not key.exists() and sha(public.read_bytes())==public_hash and sha(sig.read_bytes())==sig_hash,'synthetic receipt/key changed/private key retained')
        ssl('pkeyutl','-verify','-rawin','-pubin','-inkey',public,'-in',msg,'-sigfile',sig)
    verify();return receipt,verify
def observer(*args):
    # Only the hosted disposable runner may use the fixed read-only elevated
    # observer. It does not enter/execute the namespace, send signals or write.
    env={'PATH':'/usr/bin:/bin','LC_ALL':'C'}
    r=w.command('/usr/bin/sudo','-n','/usr/bin/env','-i','GE_STATIC_OBSERVER_ROUTE=github-hosted-static-runtime-v1','/usr/bin/python3','-I','-S',str(ROOT/'plugin-host/ci/static_runtime_observer.py'),*map(str,args),timeout=15,env=env,check=False)
    if r.returncode!=0:
        # Keep only the fixed exception label, not a raw /proc path or host data.
        errors=r.stderr.decode('utf8',errors='replace').splitlines();last=errors[-1] if errors else ''
        reason=last if re.fullmatch(r'ValueError: [a-zA-Z0-9 /-]{1,128}',last) else 'read-only kernel observer denied or unavailable'
        print(reason,flush=True);raise ValueError('kernel observation refused')
    return unique(r.stdout)
def bounded_negative(proc,data):
    out=bytearray();err=bytearray();offset=0;deadline=time.monotonic()+10
    with selectors.DefaultSelector() as sel:
        for f,event in [(proc.stdin,selectors.EVENT_WRITE),(proc.stdout,selectors.EVENT_READ),(proc.stderr,selectors.EVENT_READ)]:os.set_blocking(f.fileno(),False);sel.register(f,event)
        while sel.get_map():
            remain=deadline-time.monotonic();need(remain>0,'negative frame wall timeout')
            for key,_ in sel.select(min(.1,remain)):
                f=key.fileobj
                if f is proc.stdin:
                    try:offset+=os.write(f.fileno(),data[offset:offset+4096])
                    except BrokenPipeError:offset=len(data)
                    if offset==len(data):sel.unregister(f);f.close()
                else:
                    b=os.read(f.fileno(),4096)
                    if not b:sel.unregister(f);f.close();continue
                    t,limit=(out,w.RESPONSE_LIMIT) if f is proc.stdout else (err,4096);t.extend(b);need(len(t)<=limit,'negative response overflow')
        proc.wait(timeout=max(.01,deadline-time.monotonic()))
    need(proc.returncode==2 and not out and not err,'malformed frame unexpectedly accepted')
    return bytes(out)
def response_for(name,frame,raw):
    if name=='wrong-abi':
        need(raw==b'GEWASM1R'+frame[8:104]+b'\x02\0\0\0\0','wrong exact rejected ABI result')
        return {'status':2,'outputSha256':sha(b''),'requestSha256':sha(frame),'responseSha256':sha(raw)}
    base={'broker':'forbidden','fresh-echo':'echo'}.get(name,name)
    result=w.response(base,frame,raw)
    if name in ('echo','fresh-echo'):
        foreign=frame[:8]+bytes([frame[8]^1])+frame[9:]
        try:w.response(base,foreign,raw)
        except ValueError:result['foreignExpectedIdentityRejected']=True
        else:raise ValueError('foreign expected identity accepted')
    return result
def run_case(image,name,frame,evidence,receipt,verify):
    verify();need(receipt['cases'][name]==sha(frame),'foreign or unbound current fixture')
    label='ge-worker-fixture-'+uuid.uuid4().hex
    args=['create','--pull=never','--name',label,'--label','ge.synthetic-fixture=true','-i','--network=none','--ipc=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--user=65532:65532','--hostname=ge-synthetic-worker','--env=PATH=','--env=HOME=/nonexistent','--cgroupns=private','--memory=512m','--memory-swap=512m','--cpus=1','--pids-limit=64','--ulimit','nofile=64:64','--ulimit','core=0:0','--entrypoint=/worker',image,'--worker-v1']
    try:
        cid=w.docker(*args).stdout.decode('ascii').strip();need(re.fullmatch(r'[a-f0-9]{64}',cid),'wrong owned container id')
    except BaseException:w.cleanup_created_name(label,image);raise
    proc=None;observed=None
    try:
        configuration=w.inspect(cid);w.owned_container(configuration,label,image,cid);isolation=w.verify_container(configuration,image,cid)
        write(evidence,name+'-container-before.json',canonical(configuration))
        proc=subprocess.Popen([*w.DOCKER_BASE,'start','-ai',cid],env=w.DOCKER_ENV,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        deadline=time.monotonic()+10
        while True:
            current=w.inspect(cid);w.owned_container(current,label,image,cid);running=current['State'];pid=running['Pid']
            if running['Running'] and pid>0:
                try:observed=observer('before',pid,cid);break
                except ValueError:pass
            need(proc.poll() is None and time.monotonic()<deadline,'actual kernel preflight failed before dispatch');time.sleep(.08)
        exact=w.inspect(cid);w.owned_container(exact,label,image,cid);need(w.verify_container(exact,image,cid)==isolation,'actual running container isolation changed');need(exact['State']['Running'] and exact['State']['Pid']==pid and observed['pid']==pid,'exact observed worker no longer current')
        write(evidence,name+'-observed-before.json',canonical(observed));write(evidence,name+'-container-running.json',canonical(running))
        if name in ('cancel','outer-input-timeout'):
            # No frame has been delivered; distinct caller cancellation or
            # hard host deadline while the exact observed child awaits input.
            if name=='outer-input-timeout':
                deadline=time.monotonic()+1
                while time.monotonic()<deadline:
                    st=w.inspect(cid)['State'];need(st['Running'] and st['Pid']==pid and proc.poll() is None,'input wait did not remain on exact Worker');time.sleep(.05)
            w.docker('kill','--signal=KILL',cid);proc.stdin.close();proc.wait(timeout=5)
            raw=proc.stdout.read(w.RESPONSE_LIMIT+1);err=proc.stderr.read(4097);need(not raw and len(err)<=4096 and proc.returncode!=0,'cancel/host timeout returned result')
            expected=137;result={'noResultAccepted':True,'beforeInput':True,'hostDeadline':name=='outer-input-timeout'}
        else:
            write(evidence,name+'-request.bin',frame)
            if name.startswith('malformed-'):raw=bounded_negative(proc,frame);expected=2;result={'noResultAccepted':True,'malformedFrameRejected':True}
            else:raw=w.bounded_io(proc,frame,seconds=10);expected=0;result=response_for(name,frame,raw)
        state=w.inspect(cid)['State'];need(state['Status']=='exited' and state['ExitCode']==expected and state['OOMKilled'] is False,'wrong observed Worker terminal state')
        write(evidence,name+'-container-terminal.json',canonical(state));write(evidence,name+'-response.bin',raw)
        return {'case':name,'containerId':cid,'containerName':label,'isolation':isolation,'actualBefore':observed,'result':result,'exitCode':expected}
    finally:
        try:cleanup=w.cleanup_created_name(label,image,cid)
        finally:
            if proc is not None and proc.poll() is None:proc.kill();proc.wait(timeout=5)
        write(evidence,name+'-cleanup.json',canonical(cleanup))
        if observed is not None:
            post=observer('after',observed['pid'],observed['startTicks'],observed['namespaces']['pid'])
            need(post['exactPidAbsent'] and post['namespaceDescendantCount']==0,'actual namespace cleanup failed')
            write(evidence,name+'-observed-after.json',canonical(post))
def main():
    identity=scope.exact_hosted(os.environ);need(len(sys.argv)==1,'no arbitrary runtime arguments')
    e=os.environ;temp=Path(e['RUNNER_TEMP']).resolve(strict=True);inputs=temp/'ge-static-runtime-input';evidence=temp/'ge-static-runtime-evidence';evidence.mkdir(mode=0o700)
    need('GH_TOKEN' not in e and 'GITHUB_TOKEN' not in e and os.uname().machine=='x86_64','forbidden runtime credential/host')
    current_run=unique(exact_input(inputs/'current-run.json',1000000));current_jobs=unique(exact_input(inputs/'current-jobs.json',4000000));current=verify_current_run(current_run,current_jobs,identity)
    write(evidence,'current-run.json',canonical(current_run));write(evidence,'current-jobs.json',canonical(current_jobs));write(evidence,'current-hosted-identity.json',canonical(current))
    def bundle(pin,label,roster,limit):
        meta=unique(exact_input(inputs/(label+'-artifact.json'),1000000));run=unique(exact_input(inputs/(label+'-run.json'),1000000));job=unique(exact_input(inputs/(label+'-job.json'),1000000));verify_metadata(meta,run,job,pin)
        for n,x in [('artifact',meta),('run',run),('job',job)]:write(evidence,label+'-'+n+'.json',canonical(x))
        return archive_members(exact_input(inputs/(label+'.zip'),pin[5]),pin,roster,limit)
    static=bundle(STATIC,'static',STATIC_MEMBERS,20*1024*1024);worker,shape=verified_static(static)
    fixture=bundle(FIXTURE,'fixture',FIXTURE_MEMBERS,100000)
    with tempfile.TemporaryDirectory(prefix='ge-static-runtime-',dir=temp) as name:
        work=Path(name);original,replay=verified_fixture(fixture,work/'historical');frames=fixed_frames(original,e['GITHUB_RUN_ID'],e['GITHUB_RUN_ATTEMPT'])
        write(evidence,'static-shape.json',canonical(shape));write(evidence,'historical-fixture-replayed.json',canonical(replay))
        tar=work/'rootfs.tar';root_hash=rootfs(worker,tar);receipt,verify=fixture_receipt(work,evidence,identity,frames,root_hash)
        config=work/'docker-config';config.mkdir(mode=0o700);sock=Path('/var/run/docker.sock');st=sock.stat()
        need(stat.S_ISSOCK(st.st_mode) and st.st_uid==0 and not(st.st_mode&0o002) and sock.resolve()==Path('/run/docker.sock'),'exact local root-owned daemon unavailable')
        w.DOCKER_BASE=['/usr/bin/docker','--host','unix:///var/run/docker.sock','--config',str(config)];w.DOCKER_ENV={'PATH':'/usr/bin:/bin','HOME':str(config),'LC_ALL':'C'}
        security=unique(w.docker('info','--format','{{json .SecurityOptions}}').stdout);need('name=seccomp,profile=builtin' in security,'default seccomp unavailable')
        def interrupted(_signal,_frame):raise RuntimeError('static fixture interrupted')
        signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
        marker=uuid.uuid4().hex;tag='ge-confined-worker-fixture:'+marker
        need(w.missing_exact('image',tag,w.docker('image','inspect',tag,check=False)),'unexpected image tag')
        image=None
        try:
            verify();need(sha(tar.read_bytes())==root_hash,'rootfs changed before import')
            imported=w.docker('import','--platform=linux/amd64','--change','LABEL ge.synthetic-image='+marker,str(tar),tag,timeout=90).stdout.decode('ascii').strip();image=w.exact_image(tag,marker,imported)
            write(evidence,'image-before.json',w.docker('image','inspect',tag).stdout)
            rows=[run_case(image,n,frames[n],evidence,receipt,verify) for n in CASES]
            need(len({x['containerId'] for x in rows})==len(CASES),'reused owned container')
        finally:cleanup=w.cleanup_image(tag,marker,image)
        need(cleanup is not None,'missing exact image cleanup');write(evidence,'image-cleanup.json',canonical(cleanup));verify()
        need(scope.exact_hosted(e)==identity and sha(exact_input(inputs/'static.zip',STATIC[5]))==STATIC[6] and sha(exact_input(inputs/'fixture.zip',FIXTURE[5]))==FIXTURE[6] and sha(tar.read_bytes())==root_hash,'post-runtime source/artifact changed')
        result={'schema':'static-worker-hosted-oci-synthetic-v1','identity':identity,'static':shape,'priorFixture':replay,'cases':rows,'imageCleanup':cleanup,'rootfsSha256':root_hash,'syntheticReceiptVerified':True,'currentHostedIdentity':current,'productionAuthority':False,'installedSandboxVerified':False,'appBuild':False,'workerRebuilt':False,'deploymentReceipt':False,'formalE2EAdmission':False,'thirdPartyExecuted':False}
        write(evidence,'runtime-result.json',canonical(result));print('Exact prior unsigned static Worker executed only in disposable synthetic hosted OCI; no production authority')
if __name__=='__main__':main()
