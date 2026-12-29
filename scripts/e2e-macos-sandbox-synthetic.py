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
def process_identity(pid,ppid,exe,trace):
    # Held Popen and actual native image path plus parent/start check.
    trace['identityStage']='kernel-image-call'
    native=ctypes.CDLL('/usr/lib/libproc.dylib',use_errno=True);f=native.proc_pidpath;f.argtypes=(ctypes.c_int,ctypes.c_void_p,ctypes.c_uint32);f.restype=ctypes.c_int
    trace['identityStage']='kernel-image-read'
    buf=ctypes.create_string_buffer(4096);n=f(pid,buf,len(buf));need(0<n<len(buf),'kernel image missing')
    trace['identityStage']='kernel-image-path'
    actual=P(os.fsdecode(buf.value)).resolve(strict=True)
    trace['identityStage']='kernel-image-match'
    trace['kernelImageExact']=actual==exe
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

def child(argv):
    stage='scope'
    def setstage(value):
        nonlocal stage
        need(value in CHILD_STAGES,'unknown child stage');stage=value
    try:
        scope(os.environ,setstage);setstage('parent')
        need(os.environ.get("GE_MAC_DIAGNOSTIC_PARENT")==str(os.getppid()),"wrong diagnostic child parent")
        setstage('args');need(len(argv)==3,'wrong child arguments')
        host,port,token=argv;port=int(port)
        setstage('endpoint');ip=ipaddress.IPv4Address(host)
        need(host in ('127.0.0.1',os.environ.get('GE_MAC_DIAGNOSTIC_LOCAL_HOST')) and str(ip)==host and ip.is_private and not (ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved) and 1024<=port<=65535 and re.fullmatch(r'[0-9a-f]{64}',token),'foreign child endpoint')
        setstage('ready')
        print(json.dumps({'stage':'ready','pid':os.getpid(),'parent':os.getppid()}),flush=True)
        need(sys.stdin.readline()=='go\n','wrong child launch handshake')
        setstage('connect')
        try:s=socket.create_connection((host,port),timeout=3)
        except OSError as e:
            print(json.dumps({'stage':'result','connected':False,'errno':enum_errno(e)}),flush=True);return 0
        setstage('challenge')
        with s:
            s.settimeout(3);s.sendall(bytes.fromhex(token));need(s.recv(1)==b'K','wrong exact synthetic peer response')
        print(json.dumps({'stage':'result','connected':True,'errno':0}),flush=True);return 0
    except (OSError,ValueError,KeyError,UnicodeError) as e:
        print(json.dumps({'stage':'failure','category':stage,'errno':enum_errno(e)}),flush=True);return 1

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

def probe(exe,script,server,target,policy,expected,env):
    record=dict(expected=expected,parentStage='spawn',readyReceipt=False,childFailure=None,identityStage=None,kernelImageExact=None,nativeParentExact=None,nativeStartPresent=None,identity=False,connected=None,errno=None,accepted=0,peerOwned=False,challengeVerified=False,receiptValid=False,retired=False,exitCode=None,stderrEmpty=None,forcedKill=False,exception=None)
    proc=None;conn=None;token=secrets.token_hex(TOKEN_BYTES)
    try:
        argv=[str(exe),'-I',str(script),'--child',target[0],str(target[1]),token]
        if policy is not None:argv=['/usr/bin/sandbox-exec','-p',policy,*argv]
        proc=subprocess.Popen(argv,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,bufsize=0)
        record['parentStage']='ready'
        ready=read_line(proc.stdout);record['childFailure']=child_failure(ready);need(ready=={'stage':'ready','pid':proc.pid,'parent':os.getpid()},'wrong child handshake')
        record['readyReceipt']=True;record['parentStage']='held-identity'
        ident=process_identity(proc.pid,os.getpid(),exe,record);record['identity']=True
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
            record['peerOwned']=peer_owned(proc.pid,peer,target,raw) and process_identity(proc.pid,os.getpid(),exe,record)==ident
            need(record['challengeVerified'] and record['peerOwned'],'exact live peer identity unavailable');conn.sendall(b'K');conn.close();conn=None
        record['parentStage']='result'
        result=read_line(proc.stdout);record['childFailure']=child_failure(result);need(type(result) is dict and set(result)=={'stage','connected','errno'} and result['stage']=='result' and type(result['connected']) is bool and type(result['errno']) is int and 0<=result['errno']<=65535,'wrong bounded child result')
        record.update(connected=result['connected'],errno=result['errno'],receiptValid=True)
        # After child exits, independently ensure no second/late accept.
        record['parentStage']='retirement'
        proc.stdin.close();proc.wait(timeout=5)
        if select.select([server],[],[],.25)[0]:
            unexpected,_=server.accept();unexpected.close();record['accepted']+=1
        record['parentStage']='complete'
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
    exe=P(sys.executable).resolve(strict=True);script=P(__file__).resolve(strict=True)
    need(exe.is_file() and script.is_file() and not script.is_symlink(),'exact synthetic executable/source absent')
    report={'schemaVersion':1,'sourceSha':os.environ['GITHUB_SHA'],'syntheticOnly':True,'productBuild':False,'baselineAdmission':False,'caseAdmitted':False,'samples':{},'policies':{},'listenersClosed':False,'complete':False,'exception':None}
    sockets=[];env={k:v for k,v in os.environ.items() if k in ('PATH','LANG','LC_ALL','TMPDIR','GITHUB_ACTIONS','RUNNER_ENVIRONMENT','RUNNER_OS','GITHUB_REPOSITORY','GITHUB_REPOSITORY_ID','GITHUB_EVENT_NAME','GITHUB_REF','RUNNER_TEMP','GE_MAC_SYNTHETIC_NETWORK_ONLY','GE_MAC_SYNTHETIC_ROOT')}
    env['GE_MAC_DIAGNOSTIC_PARENT']=str(os.getpid())
    try:
        route=command(['/sbin/route','-n','get','default']);interfaces=re.findall(r'(?m)^\s*interface:\s*([A-Za-z0-9]{1,16})\s*$',route);need(len(interfaces)==1,'unique local assigned interface unavailable')
        ipraw=command(['/usr/sbin/ipconfig','getifaddr',interfaces[0]]).strip();ip=ipaddress.IPv4Address(ipraw)
        need(str(ip)==ipraw and ip.is_private and not (ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved),'exact private nonloopback local interface unavailable')
        # Same port but distinct numeric interface; another loopback port.
        sockets.append(listener('127.0.0.1'));allowed=sockets[0].getsockname()[1]
        sockets.append(listener('127.0.0.1'));other=sockets[1].getsockname()[1]
        env['GE_MAC_DIAGNOSTIC_LOCAL_HOST']=ipraw
        sockets.append(listener(ipraw,allowed));need(other!=allowed,'duplicate local decoy port')
        targets=[('exact-loopback',sockets[0],('127.0.0.1',allowed)),('other-loopback',sockets[1],('127.0.0.1',other)),('assigned-interface',sockets[2],(ipraw,allowed))]
        for name,s,target in targets:report['samples']['baseline-'+name]=probe(exe,script,s,target,None,True,env)
        need(all(x['qualified'] for x in report['samples'].values()),'unsandboxed local baseline not proved')
        for kind in POLICIES:
            policy=profile(kind,allowed);report['policies'][kind]={'sha256':hashlib.sha256(policy.encode()).hexdigest(),'qualified':False}
            for name,s,target in targets:report['samples'][kind+'-'+name]=probe(exe,script,s,target,policy,name=='exact-loopback',env)
            report['policies'][kind]['qualified']=all(report['samples'][kind+'-'+n]['qualified'] for n,_,_ in targets)
        report['complete']=True
    except (OSError,ValueError,subprocess.SubprocessError,UnicodeError) as e:report['exception']=type(e).__name__
    finally:
        for s in sockets:s.close()
        report['listenersClosed']=all(s.fileno()==-1 for s in sockets)
        report['effectiveCandidateObserved']=report['complete'] and report['listenersClosed'] and any(x['qualified'] for x in report['policies'].values())
        out=root/'mac-sandbox-synthetic.json';need(not out.exists(),'unexpected receipt replacement')
        with out.open('x',encoding='utf-8') as f:json.dump(report,f,sort_keys=True)
    need(report['effectiveCandidateObserved'],'no exact independently bounded synthetic sandbox policy proved')

if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='--child':raise SystemExit(child(sys.argv[2:]))
    else:main()
