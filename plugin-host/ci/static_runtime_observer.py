"""Read-only hosted OCI process observation. This tool never executes a Worker."""
import hashlib,json,os,pathlib,re,sys,time
P=pathlib.Path('/proc')
NS=('pid','mnt','net','ipc','uts','cgroup')
EXPECTED_SHA='d50add4c4a3e98aa411495c0183337155e6363901343483fd3b7caca5e6ad0e3'
EXPECTED_SIZE=16397512

def need(ok,msg):
    if not ok:raise ValueError(msg)
def start(p):
    return (p/'stat').read_text().rsplit(')',1)[1].split()[19]
def parse_status(raw):
    rows=dict(line.split(':',1) for line in raw.splitlines() if ':' in line)
    need(all(rows.get(k,'').split()==['65532']*4 for k in ('Uid','Gid')),'wrong effective/real/saved/filesystem UID/GID')
    need(all(re.fullmatch('0+',rows.get(k,'').strip()) for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')),'actual process capability remains')
    need(rows.get('NoNewPrivs','').strip()=='1' and rows.get('Seccomp','').strip()=='2','actual kernel privilege/seccomp failed')
    return {'uid':65532,'gid':65532,'capabilitiesZero':True,'noNewPrivs':True,'seccompFilter':True,'namespacePid':rows.get('NSpid','').split()}
def parse_mounts(raw,cid):
    need(re.fullmatch(r'[a-f0-9]{64}',cid),'wrong exact Docker container identity')
    standard={'/':{'overlay'},'/proc':{'proc'},'/dev':{'tmpfs'},'/dev/pts':{'devpts'},'/sys':{'sysfs'},'/sys/fs/cgroup':{'cgroup','cgroup2'},'/dev/mqueue':{'mqueue'},'/dev/shm':{'tmpfs'}}
    readonly={'/','/sys','/sys/fs/cgroup'}
    readonly_proc={'/proc/bus','/proc/fs','/proc/irq','/proc/sys','/proc/sysrq-trigger'}
    masked_directories={'/proc/acpi','/proc/asound','/proc/scsi','/sys/firmware','/sys/devices/virtual/powercap','/sys/firmware/efi/efivars'}
    masked_files={'/proc/interrupts','/proc/kcore','/proc/keys','/proc/latency_stats','/proc/timer_list','/proc/timer_stats','/proc/sched_debug'}
    engine_files={'/etc/hostname','/etc/hosts','/etc/resolv.conf'}
    rows={}
    for line in raw.splitlines():
        f=line.split();need(len(f)>=10 and '-' in f,'invalid actual mountinfo')
        point=f[4];root=f[3];opts=f[5].split(',');sep=f.index('-');fstype=f[sep+1]
        need(point not in rows and '\\' not in point,'ambiguous actual mountpoint')
        if point in standard:
            allowed_roots={'/'}
            if point=='/sys/fs/cgroup':allowed_roots.update(('/docker/'+cid,'/system.slice/docker-'+cid+'.scope'))
            need(fstype in standard[point] and root in allowed_roots,'foreign actual system mount source')
        elif point in readonly_proc:need(fstype=='proc' and root==point.removeprefix('/proc') and 'ro' in opts,'foreign actual readonly proc mount')
        elif point in masked_directories:need(fstype=='tmpfs' and root=='/' and 'ro' in opts,'foreign actual masked directory')
        elif point in masked_files:need(fstype=='tmpfs' and root=='/null','foreign actual masked file')
        elif point in engine_files:
            need(fstype in ('ext4','xfs','overlay','btrfs') and root in ('/var/lib/docker/containers/'+cid+'/'+point.rsplit('/',1)[1],'/containers/'+cid+'/'+point.rsplit('/',1)[1]),'foreign Docker-generated file mount')
        else:raise ValueError('unexpected actual mountpoint')
        if point in readonly:need('ro' in opts and 'rw' not in opts,'actual sensitive root/system mount not read-only')
        rows[point]={'type':fstype,'readOnly':'ro' in opts}
    need(set(standard)-{'/dev/mqueue','/dev/shm'}<=set(rows) and engine_files<=set(rows),'missing actual system/engine mounts')
    return {'readOnlyRoot':True,'mounts':rows,'onlyExactSystemAndEngineGeneratedMounts':True}
def parse_network(dev,route,v6):
    names=[line.split(':',1)[0].strip() for line in dev.splitlines()[2:] if ':' in line]
    need(names==['lo'],'actual non-loopback network interface')
    need(len(route.splitlines())==1 and route.startswith('Iface'),'actual IPv4 route exists')
    need(all(line.split()[-1]=='lo' for line in v6.splitlines() if line.strip()),'actual non-loopback IPv6 route')
    return {'interfaces':names,'nonLoopbackRoutes':False}
def hashfile(p):
    h=hashlib.sha256();count=0
    need(p.stat().st_size==EXPECTED_SIZE,'wrong observed image size')
    with p.open('rb') as f:
        while (b:=f.read(65536)):
            count+=len(b);need(count<=EXPECTED_SIZE,'oversized observed image');h.update(b)
    need(count==EXPECTED_SIZE and h.hexdigest()==EXPECTED_SHA,'actual executable bytes differ')
    return {'size':count,'sha256':h.hexdigest()}
def observed(pid,cid):
    base=P/str(pid);s=start(base)
    namespaces={n:os.readlink(base/'ns'/n) for n in NS}
    host={n:os.readlink(P/'1'/'ns'/n) for n in NS}
    need(all(re.fullmatch(n+r':\[\d+\]',namespaces[n]) and namespaces[n]!=host[n] for n in NS),'actual namespace not isolated')
    root=base/'root'/'worker';a=(base/'exe').stat();b=root.stat()
    need((a.st_dev,a.st_ino)==(b.st_dev,b.st_ino) and b.st_size==EXPECTED_SIZE and b.st_mode&0o777==0o555 and b.st_uid==0 and b.st_gid==0,'actual rootfs image identity/mode/owner mismatch')
    exe=hashfile(base/'exe');need(hashfile(root)==exe,'rootfs Worker differs from running Worker')
    env=(base/'environ').read_bytes().split(b'\0')
    expected={b'',b'PATH=',b'HOME=/nonexistent'}
    need(set(env) in (expected,expected|{b'HOSTNAME=ge-synthetic-worker'}) and len(env)==len(set(env)),'actual executable environment has unexpected values')
    fds=sorted((base/'fd').iterdir(),key=lambda p:p.name);need([p.name for p in fds]==['0','1','2'] and all(re.fullmatch(r'pipe:\[\d+\]',os.readlink(p)) for p in fds),'unexpected inherited credential/resource fd')
    out={'pid':pid,'startTicks':s,'namespaces':namespaces,'hostNamespaces':host,'actualExecutable':exe,'credentialEnvCount':0,'inheritedFds':[0,1,2],'allFdsPrivatePipes':True,
         **parse_status((base/'status').read_text()),**parse_mounts((base/'mountinfo').read_text(),cid),**parse_network((base/'net/dev').read_text(),(base/'net/route').read_text(),(base/'net/ipv6_route').read_text())}
    need(out['namespacePid'][-1:] == ['1'] and start(base)==s,'observed worker process identity changed')
    return out
def absent(pid,ticks,namespace):
    need(re.fullmatch(r'\d+',ticks) and re.fullmatch(r'pid:\[\d+\]',namespace),'wrong prior observation')
    # Linux ns symlink is "pid:[N]"; preserve exact string, never numeric PID-only cleanup.
    need(re.fullmatch(r'pid:\[\d+\]',namespace),'wrong exact pid namespace')
    base=P/str(pid)
    if base.exists():
        try:need(start(base)!=ticks,'exact Worker process remains')
        except FileNotFoundError:pass
    count=0
    for p in P.iterdir():
        if not p.name.isdigit():continue
        count+=1;need(count<=65536,'unbounded process inspection')
        try:need(os.readlink(p/'ns/pid')!=namespace,'owned container namespace descendant remains')
        except (FileNotFoundError,ProcessLookupError):pass
    return {'pid':pid,'startTicks':ticks,'pidNamespace':namespace,'exactPidAbsent':True,'namespaceDescendantCount':0}
def main():
    need(os.environ.get('GE_STATIC_OBSERVER_ROUTE')=='github-hosted-static-runtime-v1' and str(pathlib.Path(__file__).resolve())=='/home/runner/work/GitEverything/GitEverything/plugin-host/ci/static_runtime_observer.py','only exact hosted observer route')
    need(os.geteuid()==0 and len(sys.argv) in (4,5) and re.fullmatch(r'[1-9][0-9]{0,8}',sys.argv[2]),'exact elevated read-only observer arguments required')
    pid=int(sys.argv[2]);need(pid>1,'host PID forbidden')
    if sys.argv[1]=='before' and len(sys.argv)==4:result=observed(pid,sys.argv[3])
    elif sys.argv[1]=='after' and len(sys.argv)==5:result=absent(pid,sys.argv[3],sys.argv[4])
    else:raise ValueError('wrong observer operation')
    print(json.dumps(result,sort_keys=True))
if __name__=='__main__':main()
