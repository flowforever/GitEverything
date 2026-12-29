#!/usr/bin/env python3
"""Independent OpenCode 2.3.2 real-process probe. Never launch outside verified sandbox."""
import argparse, base64, contextlib, errno, fcntl, hashlib, http.client, http.server, json, os, pathlib, queue, re, signal, socket, stat, subprocess, tarfile, threading, time, urllib.parse

VERSION='2.3.2'; COMMIT='c0ad18b402eb2827fc1ee71c171b1177b3fc02d1'
ASSET='opencode-linux-x64.tar.gz'; ASSET_ID=761404629; RELEASE_ID=449412892
ASSET_SIZE=122641607; ASSET_SHA='563b5d663637226b6e3bb4bb6803281bc39b0d2cd88db06d674b6420aab009b0'
ROOT=pathlib.Path('/fixture'); BINARY=pathlib.Path('/fixture-bin/opencode'); MAX_JSON=1024*1024; MAX_EVENTS=2048
PASS='synthetic-local-server-secret-not-an-account'; AUTH='Basic '+base64.b64encode(('opencode:'+PASS).encode()).decode()
SID={'a':'ses_ge_fixture_a','b':'ses_ge_fixture_b'}; MID={'a':'msg_ge_fixture_a','b':'msg_ge_fixture_b'}
TYPES=('session.inbox.enqueued','session.inbox.delivered','session.execution.started','session.execution.succeeded','session.execution.interrupted','session.execution.failed','session.text.started','session.text.delta','session.text.ended','session.tool.called')
TERMINAL=set(TYPES[3:6]); DURABLE=set(TYPES)-{'session.text.delta'}

def need(ok, msg):
    if not ok: raise RuntimeError(msg)

def digest(path):
    with open(path,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def unique(pairs):
    out={}
    for k,v in pairs:
        need(k not in out,'duplicate JSON field');out[k]=v
    return out

def decode(raw):
    need(len(raw)<=MAX_JSON,'oversized response')
    return json.loads(raw,object_pairs_hook=unique)

def write_json(path,obj):
    with open(path,'x') as f:json.dump(obj,f,sort_keys=True,indent=2);f.write('\n')

def validate_metadata(release,tag):
    need(release.get('id')==RELEASE_ID and release.get('immutable') is True and release.get('tag_name')=='v'+VERSION,'wrong immutable release')
    need(tag.get('ref')=='refs/tags/v'+VERSION and tag.get('object',{}).get('type')=='commit' and tag['object'].get('sha')==COMMIT,'wrong tag identity')
    items=[a for a in release.get('assets',[]) if a.get('name')==ASSET]
    u='https://github.com/anomalyco/opencode/releases/download/v'+VERSION+'/'+ASSET
    need(len(items)==1 and items[0].get('id')==ASSET_ID and items[0].get('digest')=='sha256:'+ASSET_SHA and items[0].get('size')==ASSET_SIZE and items[0].get('browser_download_url')==u,'wrong official asset identity')
    return u

def extract_bin(archive,target):
    need(archive.stat().st_size==ASSET_SIZE and digest(archive)==ASSET_SHA,'wrong exact archive bytes')
    # Do not call tar extract: only a single named regular ELF payload is copied.
    with tarfile.open(archive,'r:gz') as tf:
        files=[]
        for m in tf:
            p=pathlib.PurePosixPath(m.name)
            need(not p.is_absolute() and '..' not in p.parts and not '\\' in m.name and (m.isfile() or m.isdir()),'unsafe release member')
            if m.isfile():files.append(m)
        need(len(files)==1 and pathlib.PurePosixPath(files[0].name).name=='opencode' and 0<files[0].size<768*1024*1024,'unexpected release payload')
        f=tf.extractfile(files[0]);need(f is not None,'missing binary stream')
        with open(target,'xb') as o:
            remaining=files[0].size
            while remaining:
                chunk=f.read(min(1024*1024,remaining));need(chunk,'truncated binary');o.write(chunk);remaining-=len(chunk)
            need(not f.read(1),'trailing payload')
    with target.open('rb') as f:header=f.read(64)
    need(header[:6]==b'\x7fELF\x02\x01' and header[18:20]==b'\x3e\x00','not x86_64 ELF')
    target.chmod(0o500)
    return identity(target)

def identity(p):
    s=p.stat(follow_symlinks=False)
    need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o500,'unsafe executable file identity')
    return {'sha256':digest(p),'size':s.st_size,'uid':s.st_uid,'mode':stat.S_IMODE(s.st_mode),'dev':s.st_dev,'inode':s.st_ino}

NS=('net','mnt','pid','ipc','user','uts')
WITNESS=pathlib.Path('/fixture-witness.json')
CONTROLLER=pathlib.Path('/fixture-controller.py')
MOUNT_REQUIRED={'/','/usr','/proc','/dev','/dev/pts','/dev/null','/dev/zero','/dev/full','/dev/random','/dev/urandom','/dev/tty','/tmp','/fixture','/fixture-bin','/fixture-controller.py','/fixture-witness.json'}
ROOT_ENTRIES={'usr','bin','sbin','lib','lib64','proc','dev','tmp','etc','home','root','var','run','fixture','fixture-bin','fixture-controller.py','fixture-witness.json'}
RO_MOUNTS={'/','/usr','/proc','/fixture-bin','/fixture-controller.py','/fixture-witness.json'}
DEVICES={'null':(1,3),'zero':(1,5),'full':(1,7),'random':(1,8),'urandom':(1,9),'tty':(5,0)}

def namespace_ids(base='/proc/self'):
    ids={k:os.readlink(base+'/ns/'+k) for k in NS}
    need(all(re.fullmatch(k+r':\[\d+\]',v) for k,v in ids.items()),'invalid kernel namespace identity')
    return ids

def path_identity(path):
    p=pathlib.Path(path);s=p.stat(follow_symlinks=False)
    need(not p.is_symlink(),'symlink mount source')
    return {'dev':s.st_dev,'inode':s.st_ino,'uid':s.st_uid,'gid':s.st_gid,'mode':stat.S_IMODE(s.st_mode),'kind':stat.S_IFMT(s.st_mode)}

def outer_witness(controller,work):
    # Read actual host kernel namespaces and exact mount-source identities in
    # the pinned bootstrap, before privileged namespace setup. The inner
    # process receives this file through a separate read-only bind.
    work=pathlib.Path(work);controller=pathlib.Path(controller)
    paths={'/usr':path_identity('/usr'),'/fixture':path_identity(work/'fixture'),'/fixture-bin':path_identity(work/'bin'),'/fixture-controller.py':path_identity(controller)}
    return {'namespaces':namespace_ids(),'uid':os.getuid(),'gid':os.getgid(),'mountSources':paths,'controllerSha256':digest(controller),'executable':identity(work/'bin/opencode')}

def parse_mountinfo(text):
    rows={}
    for line in text.splitlines():
        need(' - ' in line,'malformed mountinfo');pre,post=line.split(' - ',1);a=pre.split();b=post.split();need(len(a)>=6 and len(b)>=3,'malformed mountinfo fields')
        p=a[4];need(p not in rows and p.startswith('/') and '\\' not in p,'duplicate or escaped mount target')
        o=set(a[5].split(','));need(('ro' in o)^('rw' in o),'ambiguous mount access')
        rows[p]={'id':int(a[0]),'parent':int(a[1]),'dev':a[2],'ro':'ro' in o,'options':sorted(o),'type':b[0]}
    return rows

def validate_mounts(rows):
    need(set(rows)==MOUNT_REQUIRED,'unexpected or missing mount destination')
    for p,r in rows.items():
        need(r['ro']==(p in RO_MOUNTS),'wrong mount access: '+p);need('nosuid' in r['options'],'suid mount refused: '+p)
        if p not in ('/dev/null','/dev/zero','/dev/full','/dev/random','/dev/urandom','/dev/tty','/dev/pts'):need('nodev' in r['options'],'device-enabled mount refused: '+p)
        expected={'/':'tmpfs','/proc':'proc','/dev':'tmpfs','/dev/pts':'devpts','/tmp':'tmpfs'}.get(p)
        if expected:need(r['type']==expected,'wrong private mount type: '+p)
        if p=='/proc':need('noexec' in r['options'],'executable proc mount')
        if p.startswith('/dev/'):need(r['parent']==rows['/dev']['id'],'unexpected device mount parent')
        elif p!='/':need(r['parent']==rows['/']['id'],'unexpected nested mount parent')
    need(len({rows[p]['dev'] for p in ('/','/proc','/dev','/dev/pts','/tmp')})==5,'private mount device identities aliased')

def standard_fds(pid,owned=None):
    base=pathlib.Path('/proc')/str(pid)/'fd';result={}
    for item in base.iterdir():
        try:dest=os.readlink(item)
        except FileNotFoundError:continue
        result[item.name]=dest
    need(result.get('0')=='/dev/null','unsafe stdin')
    need(all(re.fullmatch(r'pipe:\[\d+\]',result.get(k,'')) for k in ('1','2')),'unsafe log descriptors')
    if pid!=os.getpid():need(all(result[k]==os.readlink('/proc/self/fd/'+k) for k in ('0','1','2')),'reaper log descriptors differ')
    if pid==os.getpid():
        owned=owned or {};need(set(result)=={'0','1','2'}|set(owned) and all(result[k]==v for k,v in owned.items()),'unexpected inherited descriptor')
        for k in owned:result.pop(k)
        need(all(fcntl.fcntl(k,fcntl.F_GETFL)&os.O_ACCMODE==os.O_WRONLY for k in (1,2)),'log descriptor not write only')
    else:need(all(v=='anon_inode:[eventfd]' for k,v in result.items() if k not in ('0','1','2')),'unexpected reaper descriptor')
    return {k:('pipe' if v.startswith('pipe:') else v) for k,v in result.items()}

def mount_guard(expected_witness_sha,owned=None):
    wstat=WITNESS.stat(follow_symlinks=False);need(stat.S_ISREG(wstat.st_mode) and wstat.st_nlink==1 and stat.S_IMODE(wstat.st_mode)==0o400 and wstat.st_uid==os.getuid() and wstat.st_size<MAX_JSON,'unsafe outer witness file')
    need(re.fullmatch('[a-f0-9]{64}',expected_witness_sha) and digest(WITNESS)==expected_witness_sha,'outer witness identity mismatch')
    outer=decode(WITNESS.read_bytes());actual=namespace_ids()
    need(set(outer['namespaces'])==set(NS) and all(re.fullmatch(k+r':\[\d+\]',outer['namespaces'][k]) for k in NS),'invalid outer namespace roster')
    need(all(actual[k]!=outer['namespaces'][k] for k in NS if k!='net'),'shared mount/pid/ipc/user/uts namespace')
    need(os.getuid()==outer['uid'] and os.getgid()==outer['gid'] and os.getuid()!=0,'wrong dropped uid/gid')
    status=dict(line.split(':',1) for line in pathlib.Path('/proc/self/status').read_text().splitlines() if ':' in line)
    need(all(int(status[k].strip(),16)==0 for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')) and status['NoNewPrivs'].strip()=='1' and not status['Groups'].strip(),'privilege/capability bounding not dropped')
    pid=os.getpid();need(pid>1 and status['NSpid'].split()==[str(pid)],'not private proc/PID view')
    need(os.readlink('/proc/1/ns/pid')==actual['pid'] and os.readlink('/proc/1/ns/mnt')==actual['mnt'] and os.readlink('/proc/1/ns/ipc')==actual['ipc'],'private PID reaper namespace mismatch')
    need({int(x.name) for x in pathlib.Path('/proc').iterdir() if x.name.isdigit()}=={1,pid},'unexpected visible process before/after launch')
    rows=parse_mountinfo(pathlib.Path('/proc/self/mountinfo').read_text());validate_mounts(rows)
    need(set(os.listdir('/'))==ROOT_ENTRIES and all(not os.listdir('/'+k) for k in ('etc','home','root','var','run')),'unexpected root tree or host credential/socket path')
    for link,target in {'/bin':'usr/bin','/sbin':'usr/sbin','/lib':'usr/lib','/lib64':'usr/lib64'}.items():need(os.readlink(link)==target,'foreign system symlink')
    need(set(os.environ)=={'PATH','LANG','PWD'} and os.environ['PATH']=='/usr/bin:/bin' and os.environ['LANG']=='C.UTF-8' and os.environ['PWD']=='/fixture' and os.getcwd()=='/fixture','unexpected inherited environment or cwd')
    need(set(outer['mountSources'])=={'/usr','/fixture','/fixture-bin','/fixture-controller.py'},'incomplete outer source roster')
    for path,want in outer['mountSources'].items():
        need(path_identity(path)==want,'mount source inode/owner mismatch: '+path)
        st=os.stat(path);need(rows[path]['dev']==f'{os.major(st.st_dev)}:{os.minor(st.st_dev)}','mount device mismatch: '+path)
    need(digest(CONTROLLER)==outer['controllerSha256'] and set(os.listdir('/fixture-bin'))=={'opencode'} and identity(BINARY)==outer['executable'],'read-only executable/controller mismatch')
    for name,dev in DEVICES.items():
        s=os.stat('/dev/'+name,follow_symlinks=False);need(stat.S_ISCHR(s.st_mode) and (os.major(s.st_rdev),os.minor(s.st_rdev))==dev,'unexpected device identity')
    need(set(os.listdir('/dev'))==set(DEVICES)|{'ptmx','pts','shm','core','fd','stderr','stdout','stdin'},'unexpected private device roster')
    fds=standard_fds(pid,owned);reaper=standard_fds(1)
    return {'namespaces':actual,'outerNamespaces':outer['namespaces'],'mounts':rows,'mountSources':outer['mountSources'],'controllerSha256':outer['controllerSha256'],'exe':outer['executable'],'uid':os.getuid(),'gid':os.getgid(),'caps':{k:status[k].strip() for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')},'selfFds':fds,'reaperFds':reaper}

def network_guard(parent):
    actual=os.readlink('/proc/self/ns/net');need(re.fullmatch(r'net:\[\d+\]',parent) and actual!=parent,'shared network namespace refused')
    names=[line.split(':',1)[0].strip() for line in pathlib.Path('/proc/net/dev').read_text().splitlines()[2:] if ':' in line]
    need(names==['lo'],'unexpected network interface')
    need(not any(line.strip() for line in pathlib.Path('/proc/net/route').read_text().splitlines()[1:]),'unexpected IPv4 route')
    p=pathlib.Path('/proc/net/ipv6_route')
    if p.exists():
        need(all(line.split()[-1]=='lo' for line in p.read_text().splitlines()),'unexpected IPv6 route interface')
    with socket.socket() as server,socket.socket() as client:
        server.settimeout(2);client.settimeout(2);server.bind(('127.0.0.1',0));server.listen(1);client.connect(server.getsockname());client.sendall(b'GE');
        with server.accept()[0] as peer:need(peer.recv(2)==b'GE','loopback exchange failed')
    denied=[]
    for family,target in [(socket.AF_INET,('192.0.2.1',443)),(socket.AF_INET6,('2001:db8::1',443))]:
        try:
            with socket.socket(family,socket.SOCK_STREAM) as s:s.settimeout(1);s.connect(target)
            raise RuntimeError('unexpected egress')
        except OSError as e:
            need(e.errno in (errno.ENETUNREACH,errno.EHOSTUNREACH,errno.EAFNOSUPPORT,errno.EPROTONOSUPPORT,errno.EACCES,errno.EPERM),'unexpected egress status');denied.append(int(e.errno))
    status=dict(line.split(':',1) for line in pathlib.Path('/proc/self/status').read_text().splitlines() if ':' in line)
    need(os.getuid()!=0 and int(status['CapEff'].strip(),16)==0 and int(status['CapPrm'].strip(),16)==0 and status['NoNewPrivs'].strip()=='1','privilege not dropped')
    return {'inner':actual,'outer':parent,'interfaces':names,'egressDenied':denied,'loopback':True,'uid':os.getuid(),'caps':status['CapEff'].strip()}

def local_path(name):return '/fixture/'+name

def config(port):
    return {'model':'ge-fixture/a','update':'disable','share':'disabled','snapshots':False,'warming':False,
            'permissions':[{'action':'*','resource':'*','effect':'deny'}],
            'providers':{'ge-fixture':{'package':'@opencode/ai/providers/openai-compatible','settings':{'baseURL':f'http://127.0.0.1:{port}/v1'},
              'models':{k:{'name':'Synthetic '+k,'capabilities':{'tools':False,'input':['text'],'output':['text']},'limit':{'context':32000,'output':1024}} for k in SID}}}}

class Mock(http.server.ThreadingHTTPServer):
    daemon_threads=True;allow_reuse_address=False
    def __init__(self):
        self.entered={k:threading.Event() for k in SID};self.release={k:threading.Event() for k in SID};self.requests=[];self.errors=[];self.lock=threading.Lock()
        super().__init__(('127.0.0.1',0),MockHandler)

class MockHandler(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.0'
    def log_message(self,*args):pass
    def do_GET(self):self.server.errors.append('unexpected mock GET');self.send_error(404)
    def do_POST(self):
        srv=self.server
        try:
            need(self.path=='/v1/chat/completions','unexpected model endpoint')
            n=int(self.headers.get('Content-Length','0'));need(0<n<=MAX_JSON,'invalid model request length');body=decode(self.rfile.read(n));k=body.get('model')
            need(k in SID and body.get('stream') is True and isinstance(body.get('messages'),list) and not body.get('tools'),'foreign model or tool call requested')
            need(not self.headers.get('Authorization'),'unexpected provider credential')
            # Exactly one main request per model. Extra title/compaction calls
            # fail closed rather than silently using a provider fallback.
            with srv.lock:
                need(k not in srv.requests,'unexpected extra model request');srv.requests.append(k)
            self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
            def chunk(delta,finish=None,usage=None):
                out={'id':'chatcmpl-ge-'+k,'object':'chat.completion.chunk','created':1,'model':k,'choices':[{'index':0,'delta':delta,'finish_reason':finish}]}
                if usage:out['usage']=usage
                self.wfile.write(('data: '+json.dumps(out,separators=(',',':'))+'\n\n').encode());self.wfile.flush()
            chunk({'role':'assistant','content':'GE-'+k+'-first'});srv.entered[k].set()
            need(srv.release[k].wait(120),'mock barrier deadline')
            if k=='a':return # A has been explicitly interrupted; do not fake success.
            chunk({'content':'-last'});chunk({},'stop',{'prompt_tokens':10,'completion_tokens':4,'total_tokens':14});self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception as e:srv.errors.append(type(e).__name__+': '+str(e));self.close_connection=True

class API:
    def __init__(self,port):self.port=port;self.raw=[]
    def connection(self):return http.client.HTTPConnection('127.0.0.1',self.port,timeout=5)
    def req(self,method,path,body=None,expected=200):
        need(path.startswith('/api/') and not path.startswith('//'),'foreign API path')
        with contextlib.closing(self.connection()) as c:
            c.request(method,path,None if body is None else json.dumps(body),{'Authorization':AUTH,'Content-Type':'application/json'})
            r=c.getresponse();data=r.read(MAX_JSON+1);need(r.status==expected,f'API status {r.status} for {method} {path}');v=decode(data)
        self.raw.append({'method':method,'path':path,'status':r.status,'response':v});return v
    def stream(self, path):return SSE(self,path)

class SSE:
    def __init__(self,api,path):
        self.q=queue.Queue(MAX_EVENTS);self.raw=[];self.closed=threading.Event();self.error=None
        self.c=api.connection();self.c.request('GET',path,headers={'Authorization':AUTH,'Accept':'text/event-stream'});self.sock=self.c.sock;self.r=self.c.getresponse()
        need(self.r.status==200 and 'text/event-stream' in self.r.getheader('Content-Type',''),'SSE handshake HTTP')
        self.sock.settimeout(60)
        self.thread=threading.Thread(target=self.read,daemon=True);self.thread.start()
    def read(self):
        try:
            data=[];size=0
            while not self.closed.is_set():
                raw=self.r.readline(MAX_JSON+1);need(raw and len(raw)<=MAX_JSON,'SSE EOF or oversized frame')
                line=raw.rstrip(b'\r\n')
                if not line:
                    if data:
                        x=decode(b'\n'.join(data));need(len(self.raw)<MAX_EVENTS,'too many SSE events');self.raw.append(x);self.q.put_nowait(x);data=[];size=0
                elif line.startswith(b':'):continue
                else:
                    need(line.startswith(b'data:'),'unsupported SSE field');part=line[5:];part=part[1:] if part.startswith(b' ') else part;size+=len(part);need(size<=MAX_JSON,'large SSE frame');data.append(part)
        except Exception as e:
            if not self.closed.is_set():self.error=e
    def next(self,deadline):
        while time.monotonic()<deadline:
            if self.error:raise self.error
            try:return self.q.get(timeout=.2)
            except queue.Empty:pass
        raise RuntimeError('SSE deadline')
    def close(self):
        self.closed.set()
        if self.sock:
            with contextlib.suppress(OSError):self.sock.shutdown(socket.SHUT_RDWR)
        self.c.close();self.r.close();self.thread.join(3);need(not self.thread.is_alive(),'SSE thread not terminated')

class Binding:
    def __init__(self,k):self.k=k;self.last=-1;self.ids=set();self.frames=[]
    def accept(self,event):
        k=self.k;data=event.get('data',{});typ=event.get('type')
        need(typ in TYPES and data.get('sessionID')==SID[k] and event.get('location')=={'directory':local_path(k.upper())},'foreign session/location')
        eid=event.get('id');need(isinstance(eid,str) and eid.startswith('evt_') and eid not in self.ids and len(self.ids)<MAX_EVENTS,'stale or malformed event ID')
        need(not any(e['type'] in TERMINAL for e in self.frames),'late event after terminal')
        if typ in DURABLE:
            d=event.get('durable',{});seq=d.get('seq');need(d.get('aggregateID')==SID[k] and type(seq)==int and seq>self.last and d.get('version')==1 and type(d.get('version'))==int,'foreign or stale durable identity');self.last=seq
        else:need('durable' not in event,'ephemeral event had durable cursor')
        self.ids.add(eid);self.frames.append(event)
        need(typ!='session.tool.called','unexpected tool execution event')
    def has(self,typ):return any(e['type']==typ for e in self.frames)

def handshake(event):
    need(set(event)=={'id','created','type','data'} and isinstance(event.get('id'),str) and re.fullmatch(r'evt_[A-Za-z0-9_-]{1,124}',event['id']) and type(event.get('created')) in (int,float) and 0<=event['created']<=2**53 and event.get('type')=='server.connected' and event.get('data')=={},'invalid first stream handshake')

def route(event, bindings):
    need(event.get('type')!='server.connected','duplicate stream handshake')
    sid=event.get('data',{}).get('sessionID');matches=[b for b in bindings.values() if SID[b.k]==sid]
    need(len(matches)==1,'foreign session event');matches[0].accept(event)

def wait_for(stream,bindings,predicate,timeout=45):
    end=time.monotonic()+timeout
    while not predicate():route(stream.next(end),bindings)

def drain(stream,bindings,seconds=0):
    end=time.monotonic()+seconds
    while True:
        if stream.error:raise stream.error
        try:
            if seconds and time.monotonic()<end:frame=stream.q.get(timeout=max(.001,min(.2,end-time.monotonic())))
            else:frame=stream.q.get_nowait()
        except queue.Empty:
            if not seconds or time.monotonic()>=end:break
            continue
        route(frame,bindings)

def exactly_one_terminal(bindings):
    for k,want in (('a','session.execution.interrupted'),('b','session.execution.succeeded')):
        need([e['type'] for e in bindings[k].frames if e['type'] in TERMINAL]==[want],'wrong terminal event roster: '+k)

def eventually(fn, timeout=20):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        if fn():return
        time.sleep(.25)
    raise RuntimeError('readback deadline')

def session(api,k):
    d=api.req('GET','/api/session/'+SID[k])['data'];need(d.get('id')==SID[k] and d.get('location')=={'directory':local_path(k.upper())},'wrong session readback');return d

def active(api):return api.req('GET','/api/session/active')['data']
def inbox(api,k):return api.req('GET','/api/session/'+SID[k]+'/inbox')['data']

def terminal(api,k,outcome):
    d=session(api,k);t=d['time'];return d.get('outcome')==outcome and type(t.get('busy'))==int and type(t.get('idle'))==int and t['idle']>=t['busy'] and SID[k] not in active(api) and inbox(api,k)==[]

# All process arguments are fixed; no host files or environment propagated.
def git(*args, cwd=ROOT):
    return subprocess.check_output(['/usr/bin/git','-c','core.hooksPath=/dev/null',*args],cwd=cwd,stdin=subprocess.DEVNULL,env={'PATH':'/usr/bin:/bin','HOME':local_path('home'),'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','LANG':'C','GIT_AUTHOR_NAME':'GE fixture','GIT_AUTHOR_EMAIL':'ge@example.invalid','GIT_COMMITTER_NAME':'GE fixture','GIT_COMMITTER_EMAIL':'ge@example.invalid'},timeout=15,stderr=subprocess.STDOUT).decode().strip()

def worktrees():
    main=ROOT/'repo';main.mkdir();git('init','--template=','-b','main',cwd=main);(main/'marker.txt').write_text('GE synthetic only\n');git('add','marker.txt',cwd=main);git('commit','-m','fixture',cwd=main)
    for k in SID:git('worktree','add','-b','fixture-'+k,local_path(k.upper()),cwd=main)
    return {k:{'commit':git('rev-parse','HEAD',cwd=ROOT/k.upper()),'marker':digest(ROOT/k.upper()/'marker.txt'),'status':git('status','--porcelain','--untracked-files=all',cwd=ROOT/k.upper())} for k in SID}

def run(witness_sha):
    mount=mount_guard(witness_sha);outer=decode(WITNESS.read_bytes());parent=outer['namespaces']['net'];expected=outer['executable'];proof=network_guard(parent);need(ROOT.resolve()==ROOT and ROOT.is_dir() and not list(ROOT.iterdir()),'fixture directory not empty')
    need(identity(BINARY)==expected and expected['uid']==os.getuid(),'wrong verified executable inode or owner')
    for p in ('home','config','data','cache','state','runtime'): (ROOT/p).mkdir(mode=0o700)
    need(not pathlib.Path('/home/runner').exists() and not os.path.lexists('/root/.ssh') and not pathlib.Path('/var/run/docker.sock').exists(),'host path leaked')
    before=worktrees();need(all(not s['status'] for s in before.values()),'dirty fixture')
    mock=Mock();mt=threading.Thread(target=mock.serve_forever,daemon=True);mt.start();streams=[];process=None;api=None;success=False
    try:
        with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        env={'PATH':'/usr/bin:/bin','HOME':local_path('home'),'XDG_CONFIG_HOME':local_path('config'),'XDG_DATA_HOME':local_path('data'),'XDG_CACHE_HOME':local_path('cache'),'XDG_STATE_HOME':local_path('state'),'XDG_RUNTIME_DIR':local_path('runtime'),'TMPDIR':'/tmp','LANG':'C.UTF-8','OPENCODE_CONFIG_CONTENT':json.dumps(config(mock.server_port)),'OPENCODE_CONFIG_PROJECT_DISABLE':'1','OPENCODE_DISABLE_CLAUDE_CODE':'1','OPENCODE_DISABLE_MODELS_FETCH':'1','OPENCODE_FILEWATCHER_DISABLE':'1','OPENCODE_DISABLE_FFF':'1','OPENCODE_PASSWORD':PASS}
        mock_fd={str(mock.fileno()):os.readlink('/proc/self/fd/'+str(mock.fileno()))}
        need(re.fullmatch(r'socket:\[\d+\]',next(iter(mock_fd.values()))) and mock.server_address[0]=='127.0.0.1','mock socket identity')
        need(mount_guard(witness_sha,mock_fd)==mount and network_guard(parent)==proof,'pre-version sandbox changed')
        v=subprocess.check_output([str(BINARY),'--version'],stdin=subprocess.DEVNULL,env=env,cwd=ROOT,timeout=15,stderr=subprocess.STDOUT).decode().strip();need(v==VERSION,'wrong actual OpenCode version')
        need(identity(BINARY)==expected and mount_guard(witness_sha,mock_fd)==mount and network_guard(parent)==proof,'pre-server sandbox changed')
        with open(ROOT/'server.log','xb') as log:
            process=subprocess.Popen([str(BINARY),'serve','--hostname','127.0.0.1','--port',str(port)],stdin=subprocess.DEVNULL,cwd=ROOT/'A',env=env,stdout=log,stderr=log,start_new_session=True)
            api=API(port)
            def ready():
                need(process.poll() is None,'server exited during startup')
                try:return isinstance(active(api),dict)
                except (OSError,http.client.HTTPException):return False
            eventually(ready,45)
            # Only loopback listeners in the namespace (mock + verified server).
            tcp=pathlib.Path('/proc/net/tcp').read_text().splitlines()[1:]
            listeners=[x.split()[1] for x in tcp if x.split()[3]=='0A'];tcp6=pathlib.Path('/proc/net/tcp6');need(not tcp6.exists() or not any(x.split()[3]=='0A' for x in tcp6.read_text().splitlines()[1:]),'unexpected IPv6 listener');need(len(listeners)==2 and all(x.startswith('0100007F:') for x in listeners) and {int(x.split(':')[1],16) for x in listeners}=={port,mock.server_port},'unexpected listener')
            for k in SID:
                d=api.req('POST','/api/session',{'id':SID[k],'title':'GE synthetic '+k,'location':{'directory':local_path(k.upper())},'model':{'providerID':'ge-fixture','id':k},'permissions':[{'action':'*','resource':'*','effect':'deny'}]})['data'];need(d.get('id')==SID[k],'wrong create response');need('outcome' not in session(api,k),'session not fresh');need(inbox(api,k)==[],'session inbox not empty')
            b={k:Binding(k) for k in SID};path='/api/event?'+urllib.parse.urlencode([('types',t) for t in TYPES]);s=api.stream(path);streams.append(s);handshake(s.next(time.monotonic()+15))
            for k in SID:
                d=api.req('POST','/api/session/'+SID[k]+'/prompt',{'id':MID[k],'text':'Respond with fixed synthetic text only. No tools.','delivery':'steer'})['data'];need(d.get('id')==MID[k] and d.get('sessionID')==SID[k],'foreign admission')
            wait_for(s,b,lambda:all(x.has('session.execution.started') and x.has('session.text.delta') for x in b.values()))
            need(all(mock.entered[k].is_set() for k in SID) and set(active(api))==set(SID.values()),'two active executions not observed')
            s.close();drain(s,b);need(set(active(api))==set(SID.values()),'disconnect altered active runs')
            # Resync authoritative session/inbox/active state after disconnect.
            for k in SID:need('outcome' not in session(api,k) and not inbox(api,k),'unexpected terminal/queued state after disconnect')
            s2=api.stream(path);streams.append(s2);handshake(s2.next(time.monotonic()+15))
            need(set(active(api))==set(SID.values()),'reconnect altered active runs')
            stale=b['a'].frames[0]
            try:b['b'].accept(stale)
            except RuntimeError as e:need(str(e)=='foreign session/location','unexpected stale routing rejection')
            else:raise RuntimeError('stale A frame accepted by B')
            try:b['a'].accept(stale)
            except RuntimeError as e:need(str(e)=='stale or malformed event ID','unexpected stale duplicate rejection')
            else:raise RuntimeError('stale A frame replay accepted')
            ack=api.req('POST','/api/session/'+SID['a']+'/interrupt?resume=false');need(ack=={'interrupted':True},'interrupt A receipt not accepted')
            wait_for(s2,b,lambda:b['a'].has('session.execution.interrupted'))
            a=[e for e in b['a'].frames if e['type']=='session.execution.interrupted'];need(len(a)==1 and a[0]['data'].get('reason')=='user','not matching user terminal')
            eventually(lambda:terminal(api,'a','interrupted'));need(set(active(api))=={SID['b']} and not any(e['type'] in TERMINAL for e in b['b'].frames),'B affected by A cancel')
            mock.release['a'].set();mock.release['b'].set();wait_for(s2,b,lambda:b['b'].has('session.execution.succeeded'))
            eventually(lambda:terminal(api,'b','succeeded'));need(not any(e['type'] in TERMINAL-{'session.execution.succeeded'} for e in b['b'].frames),'wrong B terminal')
            text=''.join(e['data']['delta'] for e in b['b'].frames if e['type']=='session.text.delta');need(text=='GE-b-first-last','B stream not exact')
            ends=[e for e in b['b'].frames if e['type']=='session.text.ended'];need(len(ends)==1 and ends[0]['data'].get('text')==text,'B text terminal mismatch')
            msg=api.req('GET','/api/session/'+SID['b']+'/message/'+ends[0]['data']['assistantMessageID'])['data'];need(msg.get('id')==ends[0]['data']['assistantMessageID'] and any(x.get('type')=='text' and x.get('text')==text for x in msg.get('content',[])),'B persisted text mismatch')
            need(api.req('POST','/api/session/'+SID['a']+'/interrupt?resume=false')=={'interrupted':False},'idle interrupt not no-op')
            drain(s2,b,2);need(active(api)=={},'terminal active map not empty');need(terminal(api,'a','interrupted') and terminal(api,'b','succeeded'),'terminal state changed during quiescence');drain(s2,b,1);s2.close();drain(s2,b);exactly_one_terminal(b)
            need(sorted(mock.requests)==['a','b'] and not mock.errors,'wrong mock model traffic')
            need(identity(BINARY)==expected,'executable changed');need(network_guard(parent)==proof,'network identity changed')
            after={k:{'commit':git('rev-parse','HEAD',cwd=ROOT/k.upper()),'marker':digest(ROOT/k.upper()/'marker.txt'),'status':git('status','--porcelain','--untracked-files=all',cwd=ROOT/k.upper())} for k in SID};need(after==before,'fixture Git state changed')
            success=True
    finally:
        for s in streams:
            if not s.closed.is_set():s.close()
        for e in mock.release.values():e.set()
        mock.shutdown();mock.server_close();mt.join(3)
        if process is not None:
            with contextlib.suppress(ProcessLookupError):os.killpg(process.pid,signal.SIGTERM)
            try:process.wait(8)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid,signal.SIGKILL);process.wait(5)
            # Reap/confirm the exact dedicated process group; the outer PID
            # namespace is destroyed as a separate final cleanup boundary.
            try:os.killpg(process.pid,0)
            except ProcessLookupError:pass
            else:
                os.killpg(process.pid,signal.SIGKILL)
                end=time.monotonic()+5
                while time.monotonic()<end:
                    try:os.killpg(process.pid,0)
                    except ProcessLookupError:break
                    time.sleep(.1)
                else:raise RuntimeError('provider process group not retired')
        # Re-read kernel/mount state after all child processes retire.
        if success:need(mount_guard(witness_sha)==mount and network_guard(parent)==proof,'post-run sandbox changed')
        write_json(ROOT/'probe-result.json',{'success':success,'scope':'official-opencode-process-mock-provider-only','version':VERSION,'commit':COMMIT,'assetSha256':ASSET_SHA,'executable':expected,'namespace':proof,'mountIsolation':mount,'requests':api.raw if api else [],'streams':[s.raw for s in streams],'mockRequests':mock.requests,'mockErrors':mock.errors,'serverExit':process.returncode if process else None,'providerInteropVerified':False,'productionAuthority':False})
    need(success,'incomplete actual probe')

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--inside',action='store_true');p.add_argument('--witness-sha');args=p.parse_args();need(args.inside and args.witness_sha,'hosted sandbox runner required');run(args.witness_sha)
