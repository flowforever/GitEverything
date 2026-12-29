"""Closed synthetic Mac sandbox effectiveness diagnostic; never a product test.
No actual app/glab, remote service, credentials, PF or host network changes.
Only a disposable hosted native runner and three local TCP listeners.
"""
import ctypes,errno,hashlib,ipaddress,json,os,pathlib,re,secrets,select,socket,stat,subprocess,sys,time
P=pathlib.Path
REF='refs/heads/test/e2e-macos-sandbox-synthetic-diagnostic'
POLICIES=('historical-ip-localhost','exact-tcp-localhost')
TOKEN_BYTES=32
CHILD_STAGES={'scope','root','parent','args','endpoint','ready','connect','challenge'}
PARENT_STAGES={'spawn','ready','held-identity','start','connect-observation','peer','result','retirement','complete'}
IDENTITY_STAGES={'kernel-image-call','kernel-image-read','kernel-image-path','kernel-image-match','parent-start-command','parent-start-shape','complete'}
def enum_errno(error):
    value=getattr(error,'errno',None)
    return value if type(value) is int and 0<=value<=65535 else None
def child_failure(row):
    if type(row) is not dict or set(row)!={'stage','category','errno'} or row['stage']!='failure' or type(row['category']) is not str or row['category'] not in CHILD_STAGES or not (row['errno'] is None or type(row['errno']) is int and 0<=row['errno']<=65535):return None
    return {'category':row['category'],'errno':row['errno']}


def need(ok,msg):
    if not ok:raise ValueError(msg)
def profile(kind,port):
    need(kind in POLICIES and type(port) is int and 1024<=port<=65535,'invalid exact sandbox policy')
    protocol='ip' if kind==POLICIES[0] else 'tcp'
    return f'(version 1)(allow default)(deny network*)(allow network-outbound (remote {protocol} "localhost:{port}"))'
def scope(env,stage=lambda _:None):
    stage('scope')
    need(sys.platform=='darwin' and env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')=='macOS' and env.get('GITHUB_REPOSITORY')=='flowforever/GitEverything' and env.get('GITHUB_REPOSITORY_ID')=='1460836179' and env.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and env.get('GITHUB_REF')==REF and env.get('GE_MAC_SYNTHETIC_NETWORK_ONLY')=='1','wrong exact diagnostic scope')
    stage('root')
    root=P(env['GE_MAC_SYNTHETIC_ROOT']);temp=P(env['RUNNER_TEMP']).resolve(strict=True)
    need(root.parent==temp and root.resolve(strict=True)==root and root.is_dir() and not root.is_symlink() and re.fullmatch(r'ge-mac-network-[0-9a-f]{32}',root.name),'wrong synthetic root')
    return root

def strict_json(line):
    need(0<len(line)<=4096,'bounded receipt missing')
    def unique(rows):
        d={}
        for k,v in rows:need(k not in d,'duplicate receipt field');d[k]=v
        return d
    return json.loads(line,object_pairs_hook=unique)
def read_line(stream,timeout=6):
    end=time.monotonic()+timeout;data=bytearray()
    while len(data)<=4096:
        remain=end-time.monotonic();need(remain>0 and select.select([stream],[],[],remain)[0],'bounded child receipt timeout')
        b=os.read(stream.fileno(),1);need(b,'child receipt closed')
        if b==b'\n':return strict_json(bytes(data))
        data.extend(b)
    raise ValueError('oversized child receipt')
def command(args,timeout=5):
    r=subprocess.run(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    need(r.returncode==0 and len(r.stdout)<=65536 and not r.stderr,'native diagnostic command failed')
    return r.stdout.decode('ascii','strict')
def file_stamp(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
def held_image(root):
    image=root/'client';need(image.resolve(strict=True)==image and image.is_file() and not image.is_symlink(),'wrong exact native synthetic executable path')
    fd=os.open(image,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        stamp=os.fstat(fd)
        need(stat.S_ISREG(stamp.st_mode) and stat.S_IMODE(stamp.st_mode)==0o700 and stamp.st_uid==os.geteuid() and stamp.st_nlink==1 and 0<stamp.st_size<1024*1024,'wrong exact native fixture file identity')
        raw=os.read(fd,1024*1024+1)
        need(len(raw)==stamp.st_size and raw[:4] in (b"\xcf\xfa\xed\xfe",b"\xfe\xed\xfa\xcf") and file_stamp(os.fstat(fd))==file_stamp(stamp)==file_stamp(image.lstat()),'wrong exact native Mach-O bytes')
        digest=hashlib.sha256(raw).hexdigest()
        build=strict_json((root/'build.json').read_bytes())
        source=P(__file__).resolve().parent.parent/'test/e2e/packaged/macos-synthetic-network-client.c'
        need(type(build) is dict and build.get('fixtureSha256')==digest and build.get('sourceSha256')==hashlib.sha256(source.read_bytes()).hexdigest() and build.get('syntheticOnly') is True and build.get('productBuild') is False,'wrong exact native build receipt')
        return fd,image,stamp,digest
    except BaseException:os.close(fd);raise
def recheck_image(fd,image,stamp,digest):
    need(file_stamp(os.fstat(fd))==file_stamp(stamp)==file_stamp(image.lstat()) and image.resolve(strict=True)==image,'held native fixture changed')
    os.lseek(fd,0,os.SEEK_SET);raw=os.read(fd,1024*1024+1)
    need(len(raw)==stamp.st_size and hashlib.sha256(raw).hexdigest()==digest and file_stamp(os.fstat(fd))==file_stamp(stamp)==file_stamp(image.lstat()),'held native fixture digest changed')
def process_identity(pid,ppid,exe,trace,held):
    # Held Popen and actual native image path plus parent/start check.
    trace['identityStage']='kernel-image-call'
    native=ctypes.CDLL('/usr/lib/libproc.dylib',use_errno=True);f=native.proc_pidpath;f.argtypes=(ctypes.c_int,ctypes.c_void_p,ctypes.c_uint32);f.restype=ctypes.c_int
    trace['identityStage']='kernel-image-read'
    buf=ctypes.create_string_buffer(4096);n=f(pid,buf,len(buf));need(0<n<len(buf),'kernel image missing')
    trace['identityStage']='kernel-image-path'
    actual=P(os.fsdecode(buf.value)).resolve(strict=True)
    trace['identityStage']='kernel-image-match'
    recheck_image(*held)
    trace['kernelImageExact']=actual==exe and file_stamp(actual.lstat())==file_stamp(held[2])
    need(trace['kernelImageExact'],'wrong exact native executable')
    trace['identityStage']='parent-start-command'
    raw=command(['/bin/ps','-p',str(pid),'-o','ppid=','-o','lstart=']).strip()
    trace['identityStage']='parent-start-shape'
    parts=raw.split(None,1)
    trace['nativeParentExact']=len(parts)==2 and parts[0]==str(ppid)
    trace['nativeStartPresent']=len(parts)==2 and len(parts[1])>10
    need(trace['nativeParentExact'] and trace['nativeStartPresent'],'wrong exact child process identity')
    trace['identityStage']='complete'
    return (pid,ppid,parts[1],actual)
def peer_owned(pid,peer,target,raw):
    # lsof -Fpn is machine-oriented; no arbitrary reporting of addresses.
    rows=raw.splitlines();need(rows and rows[0]==f'p{pid}' and sum(x.startswith('p') for x in rows)==1,'foreign native socket owner')
    name=f'n{peer[0]}:{peer[1]}->{target[0]}:{target[1]}'
    return sum(x==name for x in rows)==1 and sum(x.startswith('n') for x in rows)==1

def listener(host,port=0):
    s=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
    try:s.bind((host,port));s.listen(1);s.settimeout(4);return s
    except BaseException:s.close();raise

def exact_receive(conn,token):
    conn.settimeout(2);data=bytearray()
    while len(data)<TOKEN_BYTES:
        block=conn.recv(TOKEN_BYTES-len(data));need(block,'synthetic peer challenge truncated');data.extend(block)
    return bytes(data)==bytes.fromhex(token)

def qualifies(row,expected):
    return (row['expected']==expected and row['parentStage']=='complete' and row['readyReceipt'] is True and row['childFailure'] is None and row['identityStage']=='complete' and row['kernelImageExact'] is True and row['nativeParentExact'] is True and row['nativeStartPresent'] is True and row['identity'] and row['retired'] and row['exitCode']==0 and row['stderrEmpty'] and row['receiptValid'] and not row['exception'] and row['forcedKill'] is False and
            ((row['connected'] is True and row['errno']==0 and row['accepted']==1 and row['peerOwned'] and row['challengeVerified']) if expected else
             (row['connected'] is False and row['errno'] in (errno.EPERM,errno.EACCES) and row['accepted']==0)))

def probe(held,server,target,policy,expected,env):
    exe=held[1]
    record=dict(expected=expected,parentStage='spawn',readyReceipt=False,childFailure=None,identityStage=None,kernelImageExact=None,nativeParentExact=None,nativeStartPresent=None,identity=False,connected=None,errno=None,accepted=0,peerOwned=False,challengeVerified=False,receiptValid=False,retired=False,exitCode=None,stderrEmpty=None,forcedKill=False,exception=None)
    proc=None;conn=None;token=secrets.token_hex(TOKEN_BYTES)
    try:
        recheck_image(*held)
        argv=[str(exe),'--child',target[0],str(target[1]),token]
        if policy is not None:argv=['/usr/bin/sandbox-exec','-p',policy,*argv]
        proc=subprocess.Popen(argv,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,bufsize=0)
        record['parentStage']='ready'
        ready=read_line(proc.stdout);record['childFailure']=child_failure(ready);need(ready=={'stage':'ready','pid':proc.pid,'parent':os.getpid()},'wrong child handshake')
        record['readyReceipt']=True;record['parentStage']='held-identity'
        ident=process_identity(proc.pid,os.getpid(),exe,record,held);record['identity']=True
        record['parentStage']='start'
        proc.stdin.write(b'go\n');proc.stdin.flush()
        # Wait on either the live local server or exact child result. Never
        # infer denied from timeout, unavailable listener, or sandbox parser.
        record['parentStage']='connect-observation'
        wait=select.select([server,proc.stdout],[],[],5)[0];need(wait,'no exact local outcome')
        if server in wait:
            record['parentStage']='peer'
            conn,peer=server.accept();record['accepted']+=1
            need(peer[0]==target[0] and 1024<=peer[1]<=65535,'wrong exact local peer address')
            record['challengeVerified']=exact_receive(conn,token)
            raw=command(['/usr/sbin/lsof','-nP','-a','-p',str(proc.pid),'-iTCP','-sTCP:ESTABLISHED','-Fpn'])
            record['peerOwned']=peer_owned(proc.pid,peer,target,raw) and process_identity(proc.pid,os.getpid(),exe,record,held)==ident
            need(record['challengeVerified'] and record['peerOwned'],'exact live peer identity unavailable');conn.sendall(b'K');conn.close();conn=None
        record['parentStage']='result'
        result=read_line(proc.stdout);record['childFailure']=child_failure(result);need(type(result) is dict and set(result)=={'stage','connected','errno'} and result['stage']=='result' and type(result['connected']) is bool and type(result['errno']) is int and 0<=result['errno']<=65535,'wrong bounded child result')
        record.update(connected=result['connected'],errno=result['errno'],receiptValid=True)
        # After child exits, independently ensure no second/late accept.
        record['parentStage']='retirement'
        proc.stdin.close();proc.wait(timeout=5)
        if select.select([server],[],[],.25)[0]:
            unexpected,_=server.accept();unexpected.close();record['accepted']+=1
        recheck_image(*held);record['parentStage']='complete'
    except (OSError,ValueError,subprocess.SubprocessError,UnicodeError) as e:record['exception']=type(e).__name__
    finally:
        if conn is not None:conn.close()
        if proc is not None:
            if proc.poll() is None:
                try:proc.stdin.close()
                except OSError:pass
                try:proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    record['forcedKill']=True;proc.kill();proc.wait(timeout=5)
            record['retired']=proc.poll() is not None;record['exitCode']=proc.poll()
            if record['retired']:
                record['stderrEmpty']=not proc.stderr.read(4097)
                # On a failure before GO, the exact child may report its
                # own closed enum as stdin closes. No raw output persisted.
                rest=proc.stdout.read(4097)
                if record['childFailure'] is None and rest and len(rest)<=4096:
                    try:record['childFailure']=child_failure(strict_json(rest))
                    except (ValueError,UnicodeError):pass
            for f in (proc.stdin,proc.stdout,proc.stderr):
                if not f.closed:f.close()
    record['qualified']=qualifies(record,expected);return record

def main():
    root=scope(os.environ);need(sys.argv[1:]==[],'unexpected diagnostic arguments')
    script=P(__file__).resolve(strict=True);need(script.is_file() and not script.is_symlink(),'exact synthetic source absent')
    report={'schemaVersion':1,'sourceSha':os.environ['GITHUB_SHA'],'syntheticOnly':True,'productBuild':False,'baselineAdmission':False,'caseAdmitted':False,'samples':{},'policies':{},'listenersClosed':False,'complete':False,'exception':None}
    sockets=[];held=None;env={k:v for k,v in os.environ.items() if k in ('PATH','LANG','LC_ALL','TMPDIR','GITHUB_ACTIONS','RUNNER_ENVIRONMENT','RUNNER_OS','GITHUB_REPOSITORY','GITHUB_REPOSITORY_ID','GITHUB_EVENT_NAME','GITHUB_REF','RUNNER_TEMP','GE_MAC_SYNTHETIC_NETWORK_ONLY','GE_MAC_SYNTHETIC_ROOT')}
    env['GE_MAC_DIAGNOSTIC_PARENT']=str(os.getpid())
    try:
        held=held_image(root);report['nativeFixtureSha256']=held[3]
        route=command(['/sbin/route','-n','get','default']);interfaces=re.findall(r'(?m)^\s*interface:\s*([A-Za-z0-9]{1,16})\s*$',route);need(len(interfaces)==1,'unique local assigned interface unavailable')
        ipraw=command(['/usr/sbin/ipconfig','getifaddr',interfaces[0]]).strip();ip=ipaddress.IPv4Address(ipraw)
        need(str(ip)==ipraw and any(ip in ipaddress.IPv4Network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')) and not (ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved),'exact private nonloopback local interface unavailable')
        # Same port but distinct numeric interface; another loopback port.
        sockets.append(listener('127.0.0.1'));allowed=sockets[0].getsockname()[1]
        sockets.append(listener('127.0.0.1'));other=sockets[1].getsockname()[1]
        env['GE_MAC_DIAGNOSTIC_LOCAL_HOST']=ipraw
        sockets.append(listener(ipraw,allowed));need(other!=allowed,'duplicate local decoy port')
        targets=[('exact-loopback',sockets[0],('127.0.0.1',allowed)),('other-loopback',sockets[1],('127.0.0.1',other)),('assigned-interface',sockets[2],(ipraw,allowed))]
        for name,s,target in targets:report['samples']['baseline-'+name]=probe(held,s,target,None,True,env)
        need(all(x['qualified'] for x in report['samples'].values()),'unsandboxed local baseline not proved')
        for kind in POLICIES:
            policy=profile(kind,allowed);report['policies'][kind]={'sha256':hashlib.sha256(policy.encode()).hexdigest(),'qualified':False}
            for name,s,target in targets:report['samples'][kind+'-'+name]=probe(held,s,target,policy,name=='exact-loopback',env)
            report['policies'][kind]['qualified']=all(report['samples'][kind+'-'+n]['qualified'] for n,_,_ in targets)
        report['complete']=True
    except (OSError,ValueError,subprocess.SubprocessError,UnicodeError) as e:report['exception']=type(e).__name__
    finally:
        for s in sockets:s.close()
        if held is not None:os.close(held[0])
        report['listenersClosed']=all(s.fileno()==-1 for s in sockets)
        report['effectiveCandidateObserved']=report['complete'] and report['listenersClosed'] and any(x['qualified'] for x in report['policies'].values())
        out=root/'mac-sandbox-synthetic.json';need(not out.exists(),'unexpected receipt replacement')
        with out.open('x',encoding='utf-8') as f:json.dump(report,f,sort_keys=True)
    need(report['effectiveCandidateObserved'],'no exact independently bounded synthetic sandbox policy proved')

if __name__=='__main__':main()
