#!/usr/bin/python3 -I
"""Exact Ubuntu Noble security bubblewrap package, hosted disposable lane only.
No other package install/upgrade/removal, no AppArmor/sysctl changes or fallback.
"""
import base64,datetime,email.utils,errno,fcntl,hashlib,importlib.util,io,json,os,pathlib,re,stat,subprocess,sys,tarfile
P=pathlib.Path;PACKAGE='bubblewrap';VERSION='0.9.0-1ubuntu0.3';ARCH='amd64'
DEB_NAME=f'{PACKAGE}_{VERSION}_{ARCH}.deb';FILENAME='pool/main/b/bubblewrap/'+DEB_NAME
URI='https://security.ubuntu.com/ubuntu';DEB_SHA='2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094';DEB_SIZE=50436;BINARY_SHA='e318903862396f96de3df57264e0158682b952fd3fb53ac23d876413e7b30f71';BINARY_SIZE=72160
HOST_KEYRING=P('/usr/share/keyrings/ubuntu-archive-keyring.gpg')
HOST_KEYRING_SHA='80a36b0a6de2f69f49d2df75ef473ccde121e9e190b9ea01d20a4f63778d5c31'
# Public key only: exact official Noble ubuntu-keyring_2023.11.28.1_all.deb
# SHA256 36de43b15853ccae0028e9a767613770c704833f82586f28eb262f0311adb8a8,
# member ./etc/apt/trusted.gpg.d/ubuntu-keyring-2018-archive.gpg (1167 bytes).
# Reviewed independent trust anchor, not a dynamically accepted host keyring.
KEYRING_SHA='5ebbeeb474034b1fa7e50abbe6f136e177fc826219e01f314b3623f7b3097e96'
KEYRING_FPR='F6ECB3762474EDA9D21B7022871920D1991BC93C'
KEYRING_SIZE=1167
KEYRING_BASE64='mQINBFufwdoBEADv/Gxytx/LcSXYuM0MwKojbBye81s0G1nEx+lz6VAUpIUZnbkqdXBHC+dwrGS/CeeLuAjPRLU8AoxE/jjvZVp8xFGEWHYdklqXGZ/gJfP5d3fIUBtZHZEJl8B8m9pMHf/AQQdsC+YzizSG5t5Mhnotw044LXtdEEkx2t6Jz0OGrh+5IoxqX7pZiq6Cv19BohaUioKMdp7ES6RYfN7ol6HSLFlrMXtVfh/ijpN9j3ZhVGVeRC8kKHQsJ5PkIbmvxBiUh7SJmfZUx0IQhNMaDHXfdZAGNtnhzzNReb1FqNLSVkrS/PnsAQzMhG1BDm2VOSF64jebKXffFqM5LXRQTeqTLsjUbbrqR6s/GCO8UF7jfUj6I7taLygmsHO/JD4jpKRC0gbpUBfaiJyLvuepx3kWoqL3sN0LhlMI80+fA7GTvoOx4tpqVlzlE6TajYu+jfW3QpOFS5ewEMdL26hzxsZg/geZvTbArcP+OsJKRmhv4kNo6AydyHQ/3ZV/f3X9mT3/SPLbJaumkgp3Yzd6t5PeBu+ZQk/mN5WNNuaihNEV7llb1ZhvY0Fxu9BVd/BNl0rzuxp3rIinB2TX2SCg7wE5xXkwXuQ/2eTDE0v0HlGntkuZjGowDZkxHZQSxZVOzdZCRVaX/WEFLpKa2AQpw5RJrQ4oZ/OfifXyJzP27o03wQARAQABtEJVYnVudHUgQXJjaGl2ZSBBdXRvbWF0aWMgU2lnbmluZyBLZXkgKDIwMTgpIDxmdHBtYXN0ZXJAdWJ1bnR1LmNvbT6JAjgEEwEKACIFAlufwdoCGwMGCwkIBwMCBhUIAgkKCwQWAgMBAh4BAheAAAoJEIcZINGZG8k8LHMQAKS2cnxz/5WaoCOWArf5g6UHbeOCgc5DBm0hCuFDZWWv427aGei3CPuLw0DGLCXZdyc5dqE8mvjMlOmmAKKlj1uGg3TYCbQWjWPeMnBPZbkFgkZoXJ7/6CB7bWRht1sHzpt1LTZ+SYDwOwJ68QRp7DRaZl9Y6QiUbeuhq2DUcTofVbBxbhrckN4ZteLvm+/nG9m/ciopc66LwRdkxqfJ32Cyq+1TS5VaIJDG7DWziG+Kbu6qCDM4QNlg3LH7p14CrRxAbc4lvohRgsV4eQqsIcdFkuVY5HPPj2K8TqpY6STe8Gh0aprG1RV8ZKay3KSMpnyV1fAKn4fM9byiLzQAovC0LZ9MMMsrAS/45AvC3IEKSShjLFn1X1dRCiO6/7jmZEoZtAp53hkf8SMBsi78hVNrBumZwfIdBA1v22+LY4xQK8q4XCoRcA9G+pvzU9YVW7cRnDZZGl0uwOw7z9PkQBF5KFKjWDz4fCk+K6+YtGpovGKekGBb8I7EA6UpvPgqA/QdI0t1IBP0N06RQcs1fUaAQEtz6DGy5zkRhR4pGSZn+dFET7PdAjEK84y7BdY4t+U1jcSIvBj0F2B7LwRL7xGpSpIKi/ekAXLs117bvFHaCvmUYN7JVp1GMmVFxhIdx6CFm3fxG8QjNb5tere/YqK+uOgcXny1UlwtCUzlrSaP'
APT='/usr/bin/apt-get';HELPER='/usr/lib/apt/apt-helper';DPKG='/usr/bin/dpkg';QUERY='/usr/bin/dpkg-query';DEB='/usr/bin/dpkg-deb';GPGV='/usr/bin/gpgv';BINARY=P('/usr/bin/bwrap')
PIN=f'{PACKAGE}:{ARCH}={VERSION}';DEPENDS='libc6 (>= 2.38), libcap2 (>= 1:2.10), libselinux1 (>= 3.1~)'
SECURE=['-o','APT::Get::AllowUnauthenticated=false','-o','Acquire::AllowInsecureRepositories=false','-o','Acquire::AllowDowngradeToInsecureRepositories=false','-o','Acquire::Check-Valid-Until=true','-o','Acquire::Check-Date=true','-o','APT::Update::Error-Mode=any','-o','Acquire::Languages=none']

def need(ok,reason):
    if not ok:raise RuntimeError(reason)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def digest(p):
    with P(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def unique(pairs):
    d={}
    for k,v in pairs:need(k not in d,'duplicate JSON field');d[k]=v
    return d
def read_json(p):return json.loads(P(p).read_bytes(),object_pairs_hook=unique)
def write_json(p,v):
    with P(p).open('x') as f:json.dump(v,f,sort_keys=True,indent=2);f.write('\n')
def records(text):
    # Strict Debian control paragraphs including multiline Description and
    # Release digest tables; continuation belongs only to a preceding field.
    rows=[];row={};key=None
    for line in text.splitlines()+['']:
        if not line:
            if row:rows.append(row);row={}
            key=None;continue
        if line.startswith((' ','\t')):
            need(key is not None,'orphan control continuation');row[key]+='\n'+line;continue
        k,sep,v=line.partition(':');need(sep and re.fullmatch(r'[A-Za-z0-9-]+',k) and k not in row,'malformed/duplicate control field');key=k;row[k]=v.lstrip(' ')
    return rows

def release_index(release,raw):
    rows=records(release);need(len(rows)==1,'invalid signed release record');r=rows[0]
    need(r.get('Origin')=='Ubuntu' and r.get('Codename')=='noble' and r.get('Suite')=='noble-security' and ARCH in r.get('Architectures','').split() and 'main' in r.get('Components','').split(),'wrong official signed Ubuntu security release')
    hashes=[]
    for line in r.get('SHA256','').splitlines():
        if not line.strip():continue
        cols=line.split();need(len(cols)==3 and re.fullmatch('[0-9a-f]{64}',cols[0]) and cols[1].isdigit(),'malformed signed index digest')
        if cols[2]=='main/binary-amd64/Packages':hashes.append((cols[0],int(cols[1])))
    need(len(hashes)==1 and hashes[0]==(sha(raw),len(raw)),'Packages bytes differ from signed InRelease')
    return {'origin':'Ubuntu','suite':'noble-security','architecture':ARCH,'component':'main','indexSha256':hashes[0][0],'indexSize':hashes[0][1]}

def host_keyring_diagnostic():
    # Diagnostic only: never trust or use an ambient host ring. Do not follow
    # a noncanonical/symlink/nonregular path or read arbitrary target bytes.
    result={'path':str(HOST_KEYRING),'usedForTrust':False,'expectedSha256':HOST_KEYRING_SHA}
    try:
        st=HOST_KEYRING.lstat()
        result.update({'canonical':HOST_KEYRING.resolve(strict=True)==HOST_KEYRING,'regular':stat.S_ISREG(st.st_mode),'symlink':stat.S_ISLNK(st.st_mode),'uid':st.st_uid,'gid':st.st_gid,'mode':oct(stat.S_IMODE(st.st_mode)),'size':st.st_size})
        if result['canonical'] and result['regular'] and st.st_uid==0 and not st.st_mode&0o022 and 0<st.st_size<1024*1024:
            fd=os.open(HOST_KEYRING,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
            with os.fdopen(fd,'rb') as f:
                opened=os.fstat(f.fileno())
                if (opened.st_dev,opened.st_ino,opened.st_size,opened.st_uid,opened.st_mode)==(st.st_dev,st.st_ino,st.st_size,st.st_uid,st.st_mode):
                    raw=f.read(st.st_size+1)
                    if len(raw)==st.st_size:result['actualSha256']=sha(raw)
        result['matchesOfficialFullRing']=result.get('actualSha256')==HOST_KEYRING_SHA
    except OSError as e:result['errorType']=type(e).__name__;result['errno']=e.errno
    return result

def pinned_key_bytes():
    raw=base64.b64decode(KEYRING_BASE64,validate=True);need(len(raw)==KEYRING_SIZE and sha(raw)==KEYRING_SHA,'reviewed Ubuntu archive anchor digest mismatch');return raw

def anchor_file(work):
    p=work/'ubuntu-2018-archive.gpg'
    fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
    with os.fdopen(fd,'wb') as f:f.write(pinned_key_bytes())
    return p

def confirm_anchor_file(p):
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
    with os.fdopen(fd,'rb') as f:
        st=os.fstat(f.fileno());need(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and st.st_size==KEYRING_SIZE and not st.st_mode&0o022 and f.read(KEYRING_SIZE+1)==pinned_key_bytes(),'wrong pinned APT anchor bytes')

def signed_fingerprint(text):
    rows=[line.split() for line in text.splitlines() if line.startswith('[GNUPG:] ')]
    need(not any(len(r)>1 and r[1] in ('BADSIG','ERRSIG','EXPSIG','EXPKEYSIG','REVKEYSIG','KEYEXPIRED','SIGEXPIRED','NO_PUBKEY','NODATA','FAILURE') for r in rows),'bad/expired/revoked Ubuntu archive signature')
    valid=[r for r in rows if len(r)>1 and r[1]=='VALIDSIG']
    need(len(valid)==1 and len(valid[0])==12 and valid[0][2]==KEYRING_FPR and valid[0][-1]==KEYRING_FPR,'wrong exact Ubuntu archive signing fingerprint')
    return KEYRING_FPR

def release_age(text,now=None):
    r=records(text);need(len(r)==1 and 'Date' in r[0],'missing authenticated release date')
    def parse(value):
        dt=email.utils.parsedate_to_datetime(value);need(dt.tzinfo is not None,'unsigned timezone in release date');return dt
    now=now or datetime.datetime.now(datetime.timezone.utc);issued=parse(r[0]['Date']);age=(now-issued).total_seconds()
    need(-10<=age<=7*86400,'stale/future authenticated Ubuntu security release')
    if 'Valid-Until' in r[0]:need(issued<=now<=parse(r[0]['Valid-Until']),'expired authenticated Ubuntu security release')
    return {'signedDate':r[0]['Date'],'signedValidUntil':r[0].get('Valid-Until'),'maxAgeDays':7}

def verify_signed_release(release,work,raw_index):
    # Independent signature verification uses an immutable anonymous keyring
    # fd. A same-UID mutation of the on-disk APT anchor cannot alter this trust.
    fd=os.memfd_create('ge-ubuntu-2018-archive',os.MFD_CLOEXEC|os.MFD_ALLOW_SEALING)
    try:
        raw=pinned_key_bytes();need(os.write(fd,raw)==len(raw),'short pinned key write');os.lseek(fd,0,os.SEEK_SET)
        seals=fcntl.F_SEAL_SEAL|fcntl.F_SEAL_SHRINK|fcntl.F_SEAL_GROW|fcntl.F_SEAL_WRITE
        fcntl.fcntl(fd,fcntl.F_ADD_SEALS,seals);need(fcntl.fcntl(fd,fcntl.F_GET_SEALS)==seals,'Ubuntu verifier keyring not sealed')
        proc=subprocess.run([GPGV,'--homedir',str(work),'--keyring',f'/proc/self/fd/{fd}','--status-fd','2','--output','-',str(release)],env=toolenv(work),cwd=work,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,pass_fds=(fd,),timeout=30,check=False)
        need(proc.returncode==0,'Ubuntu archive signature verification failed')
        fingerprint=signed_fingerprint(proc.stderr.decode(errors='replace'))
        clear=proc.stdout.decode();proof=release_index(clear,raw_index);proof.update(release_age(clear));proof.update({'inReleaseSha256':digest(release),'gpgvValidSignature':True,'signerFingerprint':fingerprint,'keyringSha256':KEYRING_SHA});return proof
    finally:os.close(fd)

def package_record(text):
    rows=[r for r in records(text) if r.get('Package')==PACKAGE and r.get('Architecture')==ARCH and r.get('Version')==VERSION]
    need(rows and all(r.get('Filename')==FILENAME and r.get('SHA256')==DEB_SHA and r.get('Size')==str(DEB_SIZE) and r.get('Depends')==DEPENDS for r in rows),'missing/conflicting exact signed package tuple')
    return {'package':PACKAGE,'version':VERSION,'architecture':ARCH,'filename':FILENAME,'sha256':DEB_SHA,'size':DEB_SIZE,'dependencies':DEPENDS,'matchingRecords':len(rows)}

def plan(text,already=False):
    ops=[]
    for line in text.splitlines():
        if not re.match(r'^(Inst|Conf|Remv|Purg|Del|ReInst)(?: |$)',line):continue
        m=re.fullmatch(r'(Inst|Conf) bubblewrap(?::amd64)? \(0\.9\.0-1ubuntu0\.3 Ubuntu:24\.04/noble-security \[amd64\]\)',line)
        need(m is not None,'unapproved APT operation: '+line);ops.append(m.group(1))
    need(ops==([] if already else ['Inst','Conf']),'unexpected APT operation count/order')
    # Summary is independent confirmation; reject new dependency or upgrade even
    # if a future apt emits unknown operation syntax not parsed above.
    sums=re.findall(r'^([0-9]+) upgraded, ([0-9]+) newly installed, ([0-9]+) to remove and [0-9]+ not upgraded\.$',text,re.M)
    need(sums==[('0','0' if already else '1','0')],'unexpected APT simulation summary')
    return ops

def roster(text):
    rows={}
    for line in text.splitlines():
        cols=line.split('\t');need(len(cols)==4 and all(cols),'malformed dpkg roster')
        name,version,arch,status=cols
        if status!='installed':continue
        k=(name,arch);need(k not in rows,'duplicate dpkg roster');rows[k]=version
    return rows

def compare_roster(before,after,already):
    want=dict(before);k=(PACKAGE,ARCH)
    if already:need(before.get(k)==VERSION,'wrong pre-existing exact version')
    else:need(k not in want,'unexpected pre-installed package');want[k]=VERSION
    need(after==want,'unapproved installed package roster change')

def exact_control(text):
    r=records(text);need(len(r)==1 and r[0].get('Package')==PACKAGE and r[0].get('Version')==VERSION and r[0].get('Architecture')==ARCH and r[0].get('Depends')==DEPENDS,'wrong exact deb control');return r[0]

def binary_entry(raw):
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:') as tf:
        found=[]
        for m in tf:
            p=pathlib.PurePosixPath(m.name)
            need(not p.is_absolute() and '..' not in p.parts,'unsafe exact deb path')
            if str(p)=='usr/bin/bwrap':
                need(m.isfile() and m.uid==m.gid==0 and m.mode==0o755 and 0<m.size<1024*1024,'unsafe bwrap archive identity')
                f=tf.extractfile(m);need(f is not None,'missing bwrap archive payload');b=f.read();need(len(b)==m.size and b[:6]==b'\x7fELF\x02\x01' and b[18:20]==b'\x3e\x00','wrong bwrap ELF');found.append({'sha256':sha(b),'size':len(b),'mode':m.mode,'uid':m.uid,'gid':m.gid})
        need(len(found)==1 and found[0]['sha256']==BINARY_SHA and found[0]['size']==BINARY_SIZE,'missing/duplicate or different bwrap archive executable');return found[0]

def cmd(argv,env,cwd,timeout=60):
    p=subprocess.run(argv,env=env,cwd=cwd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    need(p.returncode==0,'command failed '+str(argv[0])+': '+p.stderr.decode(errors='replace')[-1000:]);return p.stdout

def toolenv(work):return {'PATH':'/usr/bin:/bin','HOME':str(work),'LANG':'C','LC_ALL':'C','DEBIAN_FRONTEND':'noninteractive','NEEDRESTART_SUSPEND':'1'}
def query_roster(work):return roster(cmd([QUERY,'-W','-f=${binary:Package}\t${Version}\t${Architecture}\t${db:Status-Status}\n'],toolenv(work),work).decode())
def archive_identity(archive,work):
    st=archive.stat(follow_symlinks=False);need(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and st.st_size==DEB_SIZE and digest(archive)==DEB_SHA,'wrong exact deb bytes')
    e=toolenv(work);exact_control(cmd([DEB,'-f',str(archive)],e,work).decode());return binary_entry(cmd([DEB,'--fsys-tarfile',str(archive)],e,work))
def read_exact_deb(path):
    # Open once; subsequent rename or link substitution cannot change this fd.
    # Copy only bounded exact authenticated bytes across sudo's stdin, never give
    # a caller-writable path to a privileged package installer.
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as f:
        st=os.fstat(f.fileno());need(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and st.st_size==DEB_SIZE,'unsafe exact deb input')
        raw=f.read(DEB_SIZE+1);need(len(raw)==DEB_SIZE and sha(raw)==DEB_SHA,'wrong privileged deb bytes')
        end=os.fstat(f.fileno());need((st.st_dev,st.st_ino,st.st_mode,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)==(end.st_dev,end.st_ino,end.st_mode,end.st_nlink,end.st_size,end.st_mtime_ns,end.st_ctime_ns),'deb input changed during read')
    return raw

# Privileged literal: only fixed interpreter/modules, stdin bytes, root-owned
# staging under trusted /var/lib, and one exact dpkg package operation. No
# code, destination, hash, user-writable path or command provided by caller.
ROOT_INSTALL = r'''import hashlib,os,pathlib,shutil,stat,subprocess,sys,tempfile
size=50436
digest="2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094"
def need(ok,reason):
    if not ok:raise RuntimeError(reason)
def trusted_dpkg_path():
    # Ubuntu's dpkg preflight requires ldconfig and start-stop-daemon in
    # /usr/sbin. Its authenticated bubblewrap postinst uses sysctl. Check
    # the exact root-owned canonical directories and executable resolution
    # before dpkg, never add /usr/local or ambient caller PATH.
    directories=("/usr/sbin","/usr/bin")
    path=":".join(directories)
    for name in ("/","/usr",*directories):
        p=pathlib.Path(name);st=p.lstat()
        need(p.resolve(strict=True)==p and stat.S_ISDIR(st.st_mode) and st.st_uid==st.st_gid==0 and not st.st_mode&0o022,"unsafe privileged PATH directory: "+name)
    for name in ("ldconfig","start-stop-daemon","sysctl","dpkg"):
        expected=pathlib.Path(("/usr/bin/" if name=="dpkg" else "/usr/sbin/")+name)
        need(shutil.which(name,path=path)==str(expected),"unexpected privileged executable PATH resolution: "+name)
        entry=expected.lstat();real=expected.resolve(strict=True);st=real.lstat()
        need(entry.st_uid==entry.st_gid==0 and (stat.S_ISREG(entry.st_mode) or stat.S_ISLNK(entry.st_mode)) and real.parent==expected.parent,"unsafe privileged executable entry: "+name)
        if stat.S_ISLNK(entry.st_mode):
            raw=pathlib.Path(os.readlink(expected))
            target=raw if raw.is_absolute() else expected.parent/raw
            need(target==real and target.parent==expected.parent and stat.S_ISREG(target.lstat().st_mode),"unsafe privileged executable symlink chain: "+name)
        else:need(expected==real,"noncanonical privileged executable: "+name)
        need(stat.S_ISREG(st.st_mode) and st.st_uid==st.st_gid==0 and not st.st_mode&0o022 and st.st_mode&0o111 and os.access(real,os.X_OK),"unsafe privileged executable target: "+name)
    return path
raw=sys.stdin.buffer.read(size+1)
need(len(raw)==size and hashlib.sha256(raw).hexdigest()==digest,"wrong privileged stdin package bytes")
need(os.getuid()==os.geteuid()==os.getgid()==os.getegid()==0,"privileged installer requires root identity")
trusted_path=trusted_dpkg_path()
parent=pathlib.Path("/var/lib")
for p in (pathlib.Path("/"),pathlib.Path("/var"),parent):
    st=p.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==st.st_gid==0 and not st.st_mode&0o022,"unsafe privileged staging ancestor")
need(parent.resolve(strict=True)==parent,"noncanonical staging parent")
os.chdir(parent);os.umask(0o077)
with tempfile.TemporaryDirectory(prefix="ge-opencode-bwrap-",dir=parent) as name:
    directory=pathlib.Path(name);st=directory.lstat()
    need(directory.parent==parent and stat.S_ISDIR(st.st_mode) and st.st_uid==st.st_gid==0 and stat.S_IMODE(st.st_mode)==0o700,"unsafe privileged staging directory")
    dst=directory/"bubblewrap_0.9.0-1ubuntu0.3_amd64.deb"
    fd=os.open(dst,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o400)
    with os.fdopen(fd,"wb") as f:
        f.write(raw);f.flush();os.fsync(f.fileno())
    fd=os.open(dst,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    with os.fdopen(fd,"rb") as f:
        st=os.fstat(f.fileno());need(stat.S_ISREG(st.st_mode) and st.st_uid==st.st_gid==0 and st.st_nlink==1 and st.st_size==size and stat.S_IMODE(st.st_mode)==0o400,"unsafe privileged package file")
        proof=f.read(size+1);need(len(proof)==size and hashlib.sha256(proof).hexdigest()==digest,"privileged staged package digest mismatch")
        end=dst.lstat();need((st.st_dev,st.st_ino,st.st_mode,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)==(end.st_dev,end.st_ino,end.st_mode,end.st_nlink,end.st_size,end.st_mtime_ns,end.st_ctime_ns),"privileged staged package identity mismatch")
        subprocess.run(["/usr/bin/dpkg","--install",str(dst)],env={"PATH":trusted_path,"LANG":"C","LC_ALL":"C","DEBIAN_FRONTEND":"noninteractive","NEEDRESTART_SUSPEND":"1"},cwd=directory,stdin=subprocess.DEVNULL,check=True,timeout=100)
'''
def privileged_install(archive,work):
    raw=read_exact_deb(archive)
    proc=subprocess.run(['/usr/bin/sudo','-n','/usr/bin/env','-i','PATH=/usr/bin:/bin','LANG=C','LC_ALL=C','/usr/bin/python3','-I','-c',ROOT_INSTALL],input=raw,env=toolenv(work),cwd='/var/lib',stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120,check=False)
    need(proc.returncode==0,'exact privileged dpkg failed: '+proc.stderr.decode(errors='replace')[-1000:])

def installed_binary(expected,work):
    st=BINARY.stat(follow_symlinks=False);need(BINARY.resolve(strict=True)==BINARY and stat.S_ISREG(st.st_mode) and st.st_nlink==1 and st.st_uid==st.st_gid==0 and stat.S_IMODE(st.st_mode)==expected['mode']==0o755 and st.st_size==expected['size'] and digest(BINARY)==expected['sha256'],'installed bwrap differs from exact signed deb')
    try:os.getxattr(BINARY,'security.capability');raise RuntimeError('unexpected executable file capability')
    except OSError as e:need(e.errno in (errno.ENODATA,getattr(errno,'ENOTSUP',95)),'cannot confirm no bwrap file capability')
    env=toolenv(work);need(cmd([QUERY,'-S',str(BINARY)],env,work).decode().strip()=='bubblewrap: /usr/bin/bwrap','wrong installed bwrap package owner')
    need(query_roster(work).get((PACKAGE,ARCH))==VERSION,'wrong installed bubblewrap tuple');return expected

def security_policy():
    # Noble's authenticated package postinst applies the bundled sysctl.d
    # userns setting (=1). Never use installation to enable a disabled kernel
    # feature or relax AppArmor. Require it already enabled and verify unchanged.
    paths={'usernsClone':P('/proc/sys/kernel/unprivileged_userns_clone'),'apparmorUsernsRestriction':P('/proc/sys/kernel/apparmor_restrict_unprivileged_userns')}
    out={k:p.read_text().strip() if p.is_file() else 'unavailable' for k,p in paths.items()}
    need(out['usernsClone']=='1' and out['apparmorUsernsRestriction'] in ('0','1','unavailable'),'existing namespace security policy does not permit this exact package install')
    return out

def private_work():
    tmp=P(os.environ['RUNNER_TEMP']).resolve(strict=True);return tmp/'ge-opencode-bwrap'

def verify_receipt(context):
    work=private_work();need(work.is_dir() and not work.is_symlink() and work.resolve(strict=True)==work and work.stat().st_uid==os.getuid() and stat.S_IMODE(work.stat().st_mode)==0o700,'wrong private bwrap work directory')
    p=work/'receipt.json';need(p.is_file() and not p.is_symlink() and p.stat().st_uid==os.getuid() and p.stat().st_size<1024*1024,'wrong bwrap receipt')
    r=read_json(p);need(r.get('source')==context['source'] and r.get('tree')==context['tree'] and r.get('runId')==context['runId'] and r.get('attempt')==context['attempt'] and r.get('package',{}).get('sha256')==DEB_SHA and r.get('keyringSha256')==KEYRING_SHA,'foreign package receipt')
    need(r.get('noOtherPackageChanges') is True and r.get('actualOpenCodeLaunched') is False and r.get('productionAuthority') is False and r.get('index',{}).get('gpgvValidSignature') is True and r.get('index',{}).get('aptTrusted') is True and r.get('index',{}).get('signerFingerprint')==KEYRING_FPR and r.get('index',{}).get('keyringSha256')==KEYRING_SHA and r.get('operations')==([] if r.get('alreadyInstalled') is True else ['Inst','Conf']),'invalid exact provisioning receipt state')
    confirm_anchor_file(work/'ubuntu-2018-archive.gpg')
    index_receipt=r['index'];names=[index_receipt.get('indexFilename',''),index_receipt.get('releaseFilename','')]
    need(all(isinstance(n,str) and re.fullmatch(r'[A-Za-z0-9_.-]+',n) and n not in ('.','..') for n in names),'invalid signed index receipt path')
    index_path,release_path=(work/'lists'/n for n in names)
    need(all(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p for p in (index_path,release_path)),'foreign signed index receipt path')
    raw=cmd([HELPER,'cat-file',str(index_path)],toolenv(work),work,60);need(len(raw)<128*1024*1024,'oversized receipt Packages index')
    proof=verify_signed_release(release_path,work,raw)
    need(all(index_receipt.get(k)==v for k,v in proof.items()) and package_record(raw.decode())==r['package'],'signed index receipt changed')
    expected=archive_identity(work/DEB_NAME,work);need(expected==r.get('installedBinary'),'wrong recorded installed binary');installed_binary(expected,work);need(security_policy()==r.get('securityPolicyBefore')==r.get('securityPolicyAfter'),'namespace security policy changed')
    now=query_roster(work);need(len(now)==r.get('afterRosterCount') and sha(json.dumps(sorted((k[0],k[1],v) for k,v in now.items()),separators=(',',':')).encode())==r.get('afterRosterSha256'),'installed package roster changed after proof')
    return r

def install(context):
    before_policy=security_policy();work=private_work();work.mkdir(mode=0o700);env=toolenv(work)
    diagnostic=host_keyring_diagnostic();print(json.dumps({'ambientUbuntuKeyringDiagnostic':diagnostic},sort_keys=True),flush=True)
    keyring=anchor_file(work);confirm_anchor_file(keyring)
    sources=work/'ubuntu-security.sources';sources.write_text('Types: deb\nURIs: '+URI+'\nSuites: noble-security\nComponents: main\nArchitectures: amd64\nSigned-By: '+str(keyring)+' '+KEYRING_FPR+'!\n')
    lists=work/'lists';lists.mkdir();(lists/'partial').mkdir()
    opts=[*SECURE,'-o','Dir::Etc::sourcelist='+str(sources),'-o','Dir::Etc::sourceparts=-','-o','Dir::Etc::trusted=/dev/null','-o','Dir::Etc::trustedparts=-','-o','Dir::State::lists='+str(lists),'-o','Dir::Cache::pkgcache=','-o','Dir::Cache::srcpkgcache=']
    update=cmd([APT,*opts,'update'],env,work,180).decode();print(update,flush=True)
    targets=records(cmd([APT,*opts,'indextargets'],env,work).decode())
    packages=[r for r in targets if r.get('Identifier')=='Packages' and r.get('Architecture')==ARCH and r.get('Component')=='main']
    need(len(packages)==1 and packages[0].get('Trusted')=='yes' and packages[0].get('Origin')=='Ubuntu' and packages[0].get('Codename')=='noble' and packages[0].get('URI','').startswith(URI+'/dists/noble-security/main/binary-amd64/Packages'),'wrong authenticated index target')
    target=P(packages[0]['Filename']);need(target.parent==lists and target.resolve(strict=True)==target and target.is_file(),'foreign index file')
    releases=list(lists.glob('*_InRelease'));need(len(releases)==1 and releases[0].is_file() and not releases[0].is_symlink(),'wrong signed InRelease roster')
    index=cmd([HELPER,'cat-file',str(target)],env,work,60);need(len(index)<128*1024*1024,'oversized Packages index')
    confirm_anchor_file(keyring);proof=verify_signed_release(releases[0],work,index);record=package_record(index.decode());proof.update({'aptTrusted':True,'sourceUri':URI,'targetUri':packages[0]['URI'],'indexFilename':target.name,'releaseFilename':releases[0].name})
    archive=work/DEB_NAME
    cmd(['/usr/bin/curl','-q','--fail','--silent','--show-error','--proto','=https','--proto-redir','=https','--connect-timeout','20','--max-time','60','--max-filesize',str(DEB_SIZE),URI+'/'+FILENAME,'-o',str(archive)],env,work,70)
    expected=archive_identity(archive,work)
    before=query_roster(work);old=before.get((PACKAGE,ARCH));need(old in (None,VERSION),'refuse bubblewrap upgrade or downgrade');already=old==VERSION
    need(not cmd([DPKG,'--audit'],env,work).strip(),'unhealthy dpkg state')
    sim=cmd([APT,*opts,'-s','--no-install-recommends','install',PIN],env,work,60).decode();print(sim,flush=True);ops=plan(sim,already)
    if not already:
        need(not os.path.lexists(BINARY),'foreign pre-existing bwrap path')
        # No apt resolver at mutation time: one independently verified local
        # archive only, so no download, dependency upgrade, or removal possible.
        privileged_install(archive,work)
    after_policy=security_policy();need(after_policy==before_policy,'namespace security policy changed during package install');after=query_roster(work);compare_roster(before,after,already);need(not cmd([DPKG,'--audit'],env,work).strip(),'dpkg audit failed after exact install');installed_binary(expected,work)
    receipt={'source':context['source'],'tree':context['tree'],'runId':context['runId'],'attempt':context['attempt'],'package':record,'index':proof,'keyringSha256':KEYRING_SHA,'ambientUbuntuKeyringDiagnostic':diagnostic,'simulation':sim,'operations':ops,'alreadyInstalled':already,'beforeRosterCount':len(before),'afterRosterCount':len(after),'beforeRosterSha256':sha(json.dumps(sorted((k[0],k[1],v) for k,v in before.items()),separators=(',',':')).encode()),'afterRosterSha256':sha(json.dumps(sorted((k[0],k[1],v) for k,v in after.items()),separators=(',',':')).encode()),'installedBinary':expected,'securityPolicyBefore':before_policy,'securityPolicyAfter':after_policy,'noOtherPackageChanges':True,'actualOpenCodeLaunched':False,'productionAuthority':False}
    write_json(work/'receipt.json',receipt);print(json.dumps(receipt,sort_keys=True),flush=True)

if __name__=='__main__':
    need(sys.argv[1:]==['--install'],'exact hosted package provisioning only')
    spec=importlib.util.spec_from_file_location('scope',P(__file__).with_name('scope.py'));scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
    context=scope.authorize(pre_install=True);install(context)
