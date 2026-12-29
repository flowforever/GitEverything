#!/usr/bin/python3 -I
"""Exact Ubuntu Noble security bubblewrap package, hosted disposable lane only.
No other package install/upgrade/removal, no AppArmor/sysctl changes or fallback.
"""
import errno,hashlib,importlib.util,io,json,os,pathlib,re,stat,subprocess,sys,tarfile
P=pathlib.Path;PACKAGE='bubblewrap';VERSION='0.9.0-1ubuntu0.3';ARCH='amd64'
DEB_NAME=f'{PACKAGE}_{VERSION}_{ARCH}.deb';FILENAME='pool/main/b/bubblewrap/'+DEB_NAME
URI='https://security.ubuntu.com/ubuntu';DEB_SHA='2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094';DEB_SIZE=50436;BINARY_SHA='e318903862396f96de3df57264e0158682b952fd3fb53ac23d876413e7b30f71';BINARY_SIZE=72160
KEYRING=P('/usr/share/keyrings/ubuntu-archive-keyring.gpg');KEYRING_SHA='80a36b0a6de2f69f49d2df75ef473ccde121e9e190b9ea01d20a4f63778d5c31'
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
ROOT_INSTALL = r'''import hashlib,os,pathlib,stat,subprocess,sys,tempfile
size=50436
digest="2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094"
def need(ok,reason):
    if not ok:raise RuntimeError(reason)
raw=sys.stdin.buffer.read(size+1)
need(len(raw)==size and hashlib.sha256(raw).hexdigest()==digest,"wrong privileged stdin package bytes")
need(os.getuid()==os.geteuid()==os.getgid()==os.getegid()==0,"privileged installer requires root identity")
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
        subprocess.run(["/usr/bin/dpkg","--install",str(dst)],env={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","DEBIAN_FRONTEND":"noninteractive","NEEDRESTART_SUSPEND":"1"},cwd=directory,stdin=subprocess.DEVNULL,check=True,timeout=100)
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
    need(r.get('noOtherPackageChanges') is True and r.get('actualOpenCodeLaunched') is False and r.get('productionAuthority') is False and r.get('index',{}).get('gpgvValidSignature') is True and r.get('index',{}).get('aptTrusted') is True and r.get('operations')==([] if r.get('alreadyInstalled') is True else ['Inst','Conf']),'invalid exact provisioning receipt state')
    expected=archive_identity(work/DEB_NAME,work);need(expected==r.get('installedBinary'),'wrong recorded installed binary');installed_binary(expected,work);need(security_policy()==r.get('securityPolicyBefore')==r.get('securityPolicyAfter'),'namespace security policy changed')
    now=query_roster(work);need(len(now)==r.get('afterRosterCount') and sha(json.dumps(sorted((k[0],k[1],v) for k,v in now.items()),separators=(',',':')).encode())==r.get('afterRosterSha256'),'installed package roster changed after proof')
    return r

def install(context):
    before_policy=security_policy();work=private_work();work.mkdir(mode=0o700);env=toolenv(work)
    # Validate standard root-owned Ubuntu keyring and independently observed
    # same hosted image keyring bytes; no ambient keyring or source fallback.
    st=KEYRING.stat(follow_symlinks=False);need(KEYRING.resolve(strict=True)==KEYRING and stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and digest(KEYRING)==KEYRING_SHA,'wrong Ubuntu archive keyring')
    need(cmd([QUERY,'-S',str(KEYRING)],env,work).decode().strip()=='ubuntu-keyring: /usr/share/keyrings/ubuntu-archive-keyring.gpg','wrong Ubuntu keyring owner')
    sources=work/'ubuntu-security.sources';sources.write_text('Types: deb\nURIs: '+URI+'\nSuites: noble-security\nComponents: main\nArchitectures: amd64\nSigned-By: '+str(KEYRING)+'\n')
    lists=work/'lists';lists.mkdir();(lists/'partial').mkdir()
    opts=[*SECURE,'-o','Dir::Etc::sourcelist='+str(sources),'-o','Dir::Etc::sourceparts=-','-o','Dir::State::lists='+str(lists),'-o','Dir::Cache::pkgcache=','-o','Dir::Cache::srcpkgcache=']
    update=cmd([APT,*opts,'update'],env,work,180).decode();print(update,flush=True)
    targets=records(cmd([APT,*opts,'indextargets'],env,work).decode())
    packages=[r for r in targets if r.get('Identifier')=='Packages' and r.get('Architecture')==ARCH and r.get('Component')=='main']
    need(len(packages)==1 and packages[0].get('Trusted')=='yes' and packages[0].get('Origin')=='Ubuntu' and packages[0].get('Codename')=='noble' and packages[0].get('URI','').startswith(URI+'/dists/noble-security/main/binary-amd64/Packages'),'wrong authenticated index target')
    target=P(packages[0]['Filename']);need(target.parent==lists and target.resolve(strict=True)==target and target.is_file(),'foreign index file')
    releases=list(lists.glob('*_InRelease'));need(len(releases)==1 and releases[0].is_file() and not releases[0].is_symlink(),'wrong signed InRelease roster')
    clear=work/'verified-release.txt';signature=cmd([GPGV,'--keyring',str(KEYRING),'--status-fd','1','--output',str(clear),str(releases[0])],env,work,30).decode();need('[GNUPG:] VALIDSIG ' in signature,'missing actual InRelease valid signature')
    index=cmd([HELPER,'cat-file',str(target)],env,work,60);need(len(index)<128*1024*1024,'oversized Packages index')
    proof=release_index(clear.read_text(),index);record=package_record(index.decode());proof.update({'inReleaseSha256':digest(releases[0]),'gpgvValidSignature':True,'aptTrusted':True,'sourceUri':URI,'targetUri':packages[0]['URI']})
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
    receipt={'source':context['source'],'tree':context['tree'],'runId':context['runId'],'attempt':context['attempt'],'package':record,'index':proof,'keyringSha256':KEYRING_SHA,'simulation':sim,'operations':ops,'alreadyInstalled':already,'beforeRosterCount':len(before),'afterRosterCount':len(after),'beforeRosterSha256':sha(json.dumps(sorted((k[0],k[1],v) for k,v in before.items()),separators=(',',':')).encode()),'afterRosterSha256':sha(json.dumps(sorted((k[0],k[1],v) for k,v in after.items()),separators=(',',':')).encode()),'installedBinary':expected,'securityPolicyBefore':before_policy,'securityPolicyAfter':after_policy,'noOtherPackageChanges':True,'actualOpenCodeLaunched':False,'productionAuthority':False}
    write_json(work/'receipt.json',receipt);print(json.dumps(receipt,sort_keys=True),flush=True)

if __name__=='__main__':
    need(sys.argv[1:]==['--install'],'exact hosted package provisioning only')
    spec=importlib.util.spec_from_file_location('scope',P(__file__).with_name('scope.py'));scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
    context=scope.authorize(pre_install=True);install(context)
