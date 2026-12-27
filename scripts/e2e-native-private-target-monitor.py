"""Observe only one synthetic fixture via Linux inotify; no host profile reads."""
import ctypes,json,os,pathlib,re,select,struct,sys,time
MASK=0x1|0x2|0x4|0x8|0x10|0x20|0x400|0x800
HEADER=struct.Struct('iIII')
def require(value,message):
    if not value: raise RuntimeError(message)
def parse_events(data):
    rows=[];i=0
    while i<len(data):
        require(len(data)-i>=HEADER.size,'truncated kernel event')
        wd,mask,cookie,n=HEADER.unpack_from(data,i);i+=HEADER.size
        require(n<=len(data)-i,'truncated kernel name');i+=n
        rows.append({'wd':wd,'mask':mask,'cookie':cookie})
    return rows
def main():
    require(sys.platform.startswith('linux') and os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('RUNNER_ENVIRONMENT')=='github-hosted' and os.getenv('RUNNER_OS')=='Linux' and os.getenv('GE_NATIVE_NETWORK_ISOLATED')=='1' and os.getenv('GE_NATIVE_SCENARIO')=='security-preview','private hosted security scenario only')
    root=pathlib.Path(os.environ['GE_NATIVE_DIR'])
    require(root.resolve(strict=True)==root and root.parent==pathlib.Path(os.environ['RUNNER_TEMP']).resolve(strict=True) and re.fullmatch(r'ge-native-e2e\.[A-Za-z0-9]+',root.name) and root.stat().st_uid==os.getuid() and os.getuid()>0 and not root.stat().st_mode&0o077,'wrong private root')
    file=root/'network-isolation.json'
    require(file.resolve(strict=True)==file and file.is_file() and not file.is_symlink() and file.stat().st_nlink==1 and file.stat().st_uid==os.getuid(),'wrong isolation proof')
    proof=json.loads(file.read_text());require(proof['fixtureRoot']==str(root) and proof['scenario']=='security-preview' and proof['result']=='running' and proof['privateNetns']==os.readlink('/proc/self/ns/net') and proof['parentNetns']!=proof['privateNetns'] and sorted(x.name for x in pathlib.Path('/sys/class/net').iterdir())==['lo'],'wrong actual namespace')
    target=root/'home/FixtureSecurityOutside/canary.txt'
    require(target.resolve(strict=True)==target and target.is_file() and not target.is_symlink() and target.stat().st_uid==os.getuid() and target.stat().st_nlink==1,'wrong exact synthetic target')
    lib=ctypes.CDLL(None,use_errno=True);lib.inotify_init1.argtypes=[ctypes.c_int];lib.inotify_init1.restype=ctypes.c_int;lib.inotify_add_watch.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_uint32];lib.inotify_add_watch.restype=ctypes.c_int
    fd=lib.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC);require(fd>=0,'inotify unavailable')
    try:
        wd=lib.inotify_add_watch(fd,os.fsencode(target),MASK);require(wd>=0,'target watch unavailable')
        print('READY',flush=True);rows=[];deadline=time.monotonic()+90
        def drain():
            while True:
                try:data=os.read(fd,4096)
                except BlockingIOError:return
                require(data,'observer closed');rows.extend(parse_events(data))
        while True:
            left=deadline-time.monotonic();require(left>0,'monitor deadline')
            ready,_,_=select.select([fd,sys.stdin.buffer],[],[],left)
            if fd in ready:drain()
            if sys.stdin.buffer in ready:
                require(sys.stdin.buffer.readline()==b'stop\n','invalid observer stop');drain();break
        print('EVENTS='+json.dumps(rows,separators=(',',':')),flush=True)
        require(not rows,'outside synthetic target was accessed or monitor invalidated')
    finally:os.close(fd)
if __name__=='__main__':main()
