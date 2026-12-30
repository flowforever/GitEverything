"""Read-only installed CLT trust inventory, not an Xcode fallback or product build."""
import ctypes,hashlib,json,os,pathlib,re,stat,struct,subprocess,time
P=pathlib.Path
CLT=P("/Library/Developer/CommandLineTools")
VERSION="26.6.0.0.1781586589"
PKG="com.apple.pkg.CLTools_Executables"
IMAGE="20261215.0952.1"
OS_BUILD="25G342"
MAX_ENTRIES=120000
MAX_BYTES=12*1024**3
THIN={b"\xcf\xfa\xed\xfe":"<",b"\xfe\xed\xfa\xcf":">",b"\xce\xfa\xed\xfe":"<",b"\xfe\xed\xfa\xce":">"}
FAT={b"\xca\xfe\xba\xbe":(">",20),b"\xbe\xba\xfe\xca":("<",20),b"\xca\xfe\xba\xbf":(">",32),b"\xbf\xba\xfe\xca":("<",32)}
TOOLS=("swiftc","swift-frontend","clang","ld")
OPTIONAL_TOOLS=("swift-plugin-server","swift-autolink-extract")
PLUGIN_ROOT=CLT/"usr/lib/swift/host/plugins"
OPTIONAL_PLUGIN_ROOT=CLT/"usr/local/lib/swift/host/plugins"
PLUGIN_SERVER=CLT/"usr/lib/swift/host/libSwiftInProcPluginServer.dylib"
# System platform tool paths are fixed; no inherited developer/tool path.
ENV={"PATH":"/usr/bin:/bin:/usr/sbin:/sbin","LC_ALL":"C","DEVELOPER_DIR":str(CLT)}
def need(ok,stage):
    if not ok: raise ValueError("CLT qualification refused: "+stage)
def meta(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
def host(env):
    need(all(env.get(k)==v for k,v in {"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_ARCH":"X64","ImageVersion":IMAGE,"GITHUB_RUN_ATTEMPT":"1"}.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and re.fullmatch("[1-9][0-9]*",env.get("GITHUB_RUN_ID","")),"exact official image/run")
def safe_meta(s,writable,link=False):
    if link:return s.st_uid==0 and stat.S_ISLNK(s.st_mode) and not writable
    return s.st_uid==0 and (stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode)) and not s.st_mode&0o6022 and not writable
def acl_rows(raw,count):
    # Darwin ls -lde emits one mode row per requested literal path and
    # numbered ACL continuation rows. Deny-only ACEs cannot grant write,
    # delete-child, ownership or security rights. Reject unknown grammar.
    need(type(raw) is bytes and len(raw)<=8*1024*1024,"bounded ACL output")
    lines=raw.decode("utf-8","strict").splitlines();seen=0;index=0;plus=False;aces=[]
    for line in lines:
        if re.match(r"^[dl-][rwxStTs-]{9}(?:[+@])?\s+",line):
            need(not plus or index>0,"missing ACL entries")
            seen+=1;index=0;plus=line[10]=="+"
        else:
            m=re.fullmatch(r"\s+(\d+): (?:user|group):[^\r\n]+? (?:inherited )?deny [a-z_,]+(?: [a-z_,]+)*",line)
            need(seen>0 and m is not None and int(m.group(1))==index,"unknown or granting ACL")
            index+=1;aces.append(line.strip())
    need(seen==count and (not plus or index>0),"ACL roster")
    return aces
def receipt(raw):
    need(type(raw) is bytes and len(raw)<=4096,"package receipt")
    pairs={}
    for line in raw.decode("ascii").splitlines():
        k,sep,v=line.partition(": ");need(sep and k not in pairs,"package receipt")
        pairs[k]=v
    need(set(pairs)=={"package-id","version","volume","location","install-time"} and pairs["package-id"]==PKG and pairs["version"]==VERSION and pairs["volume"]=="/" and pairs["location"]=="/" and pairs["install-time"].isdigit() and int(pairs["install-time"])>0,"exact CLT receipt")
    return pairs
def clean_env(home):
    return {**ENV,"HOME":str(home),"TMPDIR":str(home)}
def run(args,env,timeout,max_bytes=8*1024*1024):
    r=subprocess.run(tuple(map(str,args)),env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    need(r.returncode==0 and len(r.stdout)+len(r.stderr)<=max_bytes,"fixed tool status/output")
    return r.stdout,r.stderr
def path_bytes(p):
    b=os.fsencode(p)
    need(b and len(b)<=4096 and not any(i<32 or i==127 for i in b),"path grammar")
    return b
def macho_kind(read,size):
    prefix=read(4,0)
    def filetype(offset,length):
        h=read(16,offset)
        need(len(h)==16 and h[:4] in THIN and length>=28,"Mach-O header")
        return struct.unpack(THIN[h[:4]]+"I",h[12:16])[0]
    if prefix in THIN: types=[filetype(0,size)]
    elif prefix in FAT:
        endian,width=FAT[prefix];raw=read(4,4)
        need(len(raw)==4,"fat header")
        count=struct.unpack(endian+"I",raw)[0]
        need(0<count<=16 and 8+count*width<=size,"bounded fat header")
        types=[];ranges=[]
        for i in range(count):
            h=read(width,8+i*width);need(len(h)==width,"fat arch")
            offset,length=struct.unpack(endian+("QQ" if width==32 else "II"),h[8:24] if width==32 else h[8:16])
            need(offset>=8+count*width and length>=28 and offset+length<=size and all(offset>=b or offset+length<=a for a,b in ranges),"fat slice bounds")
            ranges.append((offset,offset+length));types.append(0 if read(8,offset)==b"!<arch>\n" else filetype(offset,length))
    else:return "file"
    # MH_OBJECT/DSYM/static metadata are not executable code. Full closure
    # hash still covers all bytes; unknown mixed architecture types fail closed.
    need(len(set(types))==1 and types[0] in (0,1,2,3,4,5,6,7,8,9,10,11,12),"Mach-O type")
    return "macho" if types[0] in (2,5,6,7,8,11,12) else "non-runtime-macho"
def held(p,limit):
    need(p.resolve(strict=True)==p,"regular canonical file")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        a=os.fstat(fd);need(safe_meta(a,os.access(p,os.W_OK)) and stat.S_ISREG(a.st_mode) and 0<=a.st_size<=limit,"root immutable file")
        h=hashlib.sha256();kind=macho_kind(lambda n,o:os.pread(fd,n,o),a.st_size)
        with os.fdopen(fd,"rb",closefd=False) as f:
            while True:
                b=f.read(1024*1024)
                if not b:break
                h.update(b)
        need(meta(a)==meta(os.fstat(fd))==meta(p.lstat()),"held file unchanged")
        return h.hexdigest(),meta(a),kind
    finally:os.close(fd)
# Apple's xnu/EXTERNAL_HEADERS/mach-o/loader.h and dyld MachOFile.cpp.
# Read bytes only, never run a developer metadata tool to prove itself.
CPU_X86_64=0x01000007
DYLIB_COMMANDS={0xc,0x80000018,0x8000001f,0x20,0x80000023}
def macho_loads(read,size):
    prefix=read(4,0);offset=0;length=size
    if prefix in FAT:
        endian,width=FAT[prefix];raw=read(4,4);need(len(raw)==4,"fat header")
        n=struct.unpack(endian+"I",raw)[0];need(0<n<=16 and 8+n*width<=size,"fat count")
        matches=[];ranges=[]
        for i in range(n):
            h=read(width,8+i*width);need(len(h)==width,"fat arch")
            cpu=struct.unpack(endian+"I",h[:4])[0]
            off,num=struct.unpack(endian+("QQ" if width==32 else "II"),h[8:24] if width==32 else h[8:16])
            need(off>=8+n*width and num>=32 and off+num<=size and all(off>=b or off+num<=a for a,b in ranges),"fat slice bounds")
            ranges.append((off,off+num))
            if cpu==CPU_X86_64:matches.append((off,num))
        need(len(matches)==1,"exact Intel Mach-O slice");offset,length=matches[0]
    h=read(32,offset);need(len(h)==32 and h[:4]==b"\xcf\xfa\xed\xfe","Intel 64-bit Mach-O")
    cpu,sub,typ,ncmds,cmdbytes,flags,reserved=struct.unpack("<7I",h[4:32])
    need(cpu==CPU_X86_64 and typ in (2,6,8) and 0<ncmds<=4096 and 0<cmdbytes<=8*1024*1024 and 32+cmdbytes<=length,"bounded Intel load commands")
    cmds=read(cmdbytes,offset+32);need(len(cmds)==cmdbytes,"load command bytes")
    pos=0;loads=[];rpaths=[];dyld=[]
    for _ in range(ncmds):
        need(pos+8<=len(cmds),"load command header")
        cmd,sz=struct.unpack_from("<II",cmds,pos);need(sz>=8 and sz%8==0 and pos+sz<=len(cmds),"load command bounds")
        if cmd in DYLIB_COMMANDS|{0xd,0xe,0xf,0x8000001c}:
            minimum=24 if cmd in DYLIB_COMMANDS|{0xd} else 12
            need(sz>=minimum,"load string command size")
            nameoff=struct.unpack_from("<I",cmds,pos+8)[0];need(minimum<=nameoff<sz,"load string offset")
            data=cmds[pos+nameoff:pos+sz];value,sep,tail=data.partition(bytes([0]))
            need(sep and value and all(x==0 for x in tail) and len(value)<=4096 and not any(x<32 or x==127 for x in value),"load string grammar")
            name=value.decode("utf-8","strict")
            if cmd in DYLIB_COMMANDS:loads.append(name)
            elif cmd==0x8000001c:rpaths.append(name)
            elif cmd==0xe:dyld.append(name)
        # Old/prebound VM libraries, dyld environment injection and unknown
        # alternate dynamic loader paths are not needed by this fixture.
        need(cmd not in {0x6,0x7,0x9,0x10,0x27},"unsupported dynamic load command")
        pos+=sz
    need(pos==cmdbytes and loads and len(rpaths)<=64,"complete dynamic commands")
    need(dyld==(["/usr/lib/dyld"] if typ==2 else []),"exact Apple dynamic loader")
    return {"type":typ,"loads":loads,"rpaths":rpaths,"dyld":dyld}
def read_loads(p,root_owned):
    need(p.resolve(strict=True)==p,"held Mach-O path")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and 0<a.st_size<=MAX_BYTES and (not root_owned or safe_meta(a,os.access(p,os.W_OK))),"held Mach-O identity")
        row=macho_loads(lambda n,o:os.pread(fd,n,o),a.st_size)
        need(meta(a)==meta(os.fstat(fd))==meta(p.lstat()),"held load commands unchanged")
        return row
    finally:os.close(fd)
OS_ROOTS=(P("/usr/lib"),P("/System/Library"))
def system_prefix(path):return any(path==r or r in path.parents for r in OS_ROOTS)
def system_trust(env):
    # Apple SSV trust is rooted in the actual booted platform, not a lexical
    # /System name. No disk mutation; only fixed built-in status commands.
    for p in (P("/usr/bin/csrutil"),P("/sbin/mount")):
        need(p.resolve(strict=True)==p and safe_meta(p.lstat(),os.access(p,os.W_OK)),"immutable system status tool")
    status,err=run(["/usr/bin/csrutil","authenticated-root","status"],env,15,4096)
    need(not err and status.strip()==b"Authenticated Root status: enabled","authenticated root enabled")
    mounts,err=run(["/sbin/mount"],env,15,1024*1024);need(not err,"mount status")
    rows=[line for line in mounts.decode("utf-8","strict").splitlines() if re.fullmatch(r"/dev/disk[0-9s]+ on / \(.+\)",line)]
    need(len(rows)==1,"unique root mount")
    flags=set(rows[0].split(" (",1)[1][:-1].split(", "))
    need({"apfs","sealed","read-only"}<=flags and os.statvfs("/").f_flag&os.ST_RDONLY,"sealed read-only system volume")
    root_dev=P("/").stat().st_dev
    # Actual current dyld cache membership from Apple's loader API, not a
    # guessed nonexistent /usr/lib file. The loaded system function is used
    # only after booted SSV qualification and must exist on this image.
    lib=ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    contains=lib._dyld_shared_cache_contains_path;contains.argtypes=[ctypes.c_char_p];contains.restype=ctypes.c_bool
    uuid_fn=lib._dyld_get_shared_cache_uuid;uuid_fn.argtypes=[ctypes.POINTER(ctypes.c_ubyte)];uuid_fn.restype=ctypes.c_bool
    uuid=(ctypes.c_ubyte*16)();need(uuid_fn(uuid) and any(uuid),"actual dyld cache UUID")
    def system(path,dir_only=False):
        if not system_prefix(path):return False
        if path.exists():
            real=path.resolve(strict=True)
            need(system_prefix(real) and real.stat().st_dev==root_dev and safe_meta(real.lstat(),os.access(real,os.W_OK)),"system path on sealed volume")
            need(all(p==P("/") or p.stat().st_dev==root_dev for p in real.parents),"system path ancestors on sealed volume")
            return real.is_dir() if dir_only else real.is_file()
        return not dir_only and bool(contains(os.fsencode(path)))
    return {"authenticatedRoot":True,"sealedRoot":True,"dyldCacheUUID":bytes(uuid).hex()},system
def linked_closure(main,closure,system,reader,executable=None):
    # Dynamically linked CLT images are walked only when actually reachable
    # from an exact required executable. Unique resolution means even if dyld
    # RPATH traversal order differs it cannot pick a different image.
    executable=main if executable is None else executable
    result=[];active=set();done=set()
    def candidate(path,dir_only=False):
        path=P(os.path.normpath(path))
        if path in closure:
            canonical,kind=closure[path]
            need(kind==("directory" if dir_only else "macho"),"unexpected dynamic target type")
            need(path.parent==canonical.parent or dir_only,"dynamic alias changes loader directory")
            return canonical
        if system_prefix(path) and system(path,dir_only):return path
        need(not path.exists() and not path.is_symlink(),"existing unqualified dynamic target")
        if system_prefix(path) or CLT==path or CLT in path.parents:
            parent=path.parent
            while not parent.exists():
                need(not parent.is_symlink() and parent!=P("/"),"missing dynamic path has escaping ancestor")
                parent=parent.parent
            if system_prefix(path):need(system(parent,True),"missing system candidate ancestor outside seal")
            else:need(parent in closure and closure[parent][1]=="directory" and parent.resolve(strict=True)==closure[parent][0],"missing CLT candidate ancestor outside closure")
        return None
    def expand(v,image):
        if v.startswith("@loader_path/"):return image.parent/v[len("@loader_path/"):]
        if v.startswith("@executable_path/"):return executable.parent/v[len("@executable_path/"):]
        need(v.startswith("/"),"dynamic search path syntax")
        return P(v)
    def traverse(image,inherited):
        need(len(result)<256 and len(active)<32,"bounded linked closure")
        row=reader(image);local=[]
        for r in row["rpaths"]:
            path=expand(r,image);canonical=candidate(path,True)
            need(canonical is not None,"RPATH outside immutable closure");local.append(canonical)
        rpaths=tuple(dict.fromkeys(local+list(inherited)))
        key=(image,rpaths)
        if key in done or key in active:return
        active.add(key)
        if row["dyld"]:need(candidate(P(row["dyld"][0])) is not None,"sealed dynamic loader")
        for v in row["loads"]:
            if v.startswith("@rpath/"):
                rel=v[len("@rpath/"):];need(rel and ".." not in P(rel).parts and not P(rel).is_absolute(),"dynamic relative path")
                matches={p for base in rpaths if (p:=candidate(base/rel)) is not None}
                need(len(matches)==1,"missing or ambiguous RPATH dependency");target=next(iter(matches))
            else:
                target=candidate(expand(v,image));need(target is not None,"dynamic dependency outside immutable closure")
            need(len(result)<256,"bounded linked closure")
            result.append([str(image),v,str(target)])
            if target in closure:
                need(closure[target][1]=="macho","reachable runtime type")
                traverse(target,rpaths)
        active.remove(key);done.add(key)
    inherited=[]
    if executable!=main:
        for r in reader(executable)["rpaths"]:
            canonical=candidate(expand(r,executable),True);need(canonical is not None,"plugin executable RPATH outside closure");inherited.append(canonical)
    traverse(main,tuple(inherited))
    return result
def inventory(home,env):
    host(env);scope_env=env;need(os.geteuid()!=0 and os.geteuid()==os.getuid() and os.getegid()==os.getgid(),"unprivileged runner")
    env=clean_env(home)
    # Absolute root-owned system commands only; their platform code is outside
    # the mutable developer bundle. No developer/compiler execution here.
    system_tools=(P("/usr/sbin/pkgutil"),P("/usr/bin/codesign"),P("/bin/ls"),P("/usr/bin/sw_vers"))
    for p in system_tools:
        need(p.resolve(strict=True)==p and safe_meta(p.lstat(),os.access(p,os.W_OK)),"fixed system tool")
    build,err=run([system_tools[3],"-buildVersion"],env,15)
    need(not err and build==(OS_BUILD+"\n").encode(),"exact OS build")
    raw,err=run([system_tools[0],"--pkg-info="+PKG],env,15)
    need(not err,"receipt stderr")
    package=receipt(raw)
    platform,system_lookup=system_trust(env)
    # Roster restricted to exact official CLT root plus its actual ancestors.
    # Reject all symlinks escaping it: no compiler/SDK/system alias fallback.
    entries=[];total=0;started=time.monotonic()
    def guard_time():
        need(time.monotonic()-started<240,"bounded inventory time")
    ancestors=list(reversed(CLT.parents))
    for p in ancestors+[CLT]:
        guard_time()
        need(p.resolve(strict=True)==p and safe_meta(p.lstat(),os.access(p,os.W_OK)) and p.is_dir(),"immutable canonical ancestor")
    # Only the compiler, fixed related executable images, compiler resource
    # tree and the exact selected macOS SDK. Do not inventory unrelated CLT
    # developer apps, other SDK versions or system directories.
    binroot=CLT/"usr/bin";libroot=CLT/"usr/lib";sdkroot=CLT/"SDKs"
    sdk=sdkroot/"MacOSX.sdk";real_sdk=sdk.resolve(strict=True)
    need(real_sdk==sdkroot/"MacOSX26.5.sdk" and real_sdk.is_dir(),"exact official macOS SDK")
    fixed_dirs={CLT,CLT/"usr",binroot,libroot,sdkroot}
    # Swift driver has an optional documented usr/local host plugin search
    # path; accept absence only under an already immutable ancestor.
    need(not OPTIONAL_PLUGIN_ROOT.exists() and not OPTIONAL_PLUGIN_ROOT.is_symlink(),"optional plugin root unexpectedly present")
    for p in OPTIONAL_PLUGIN_ROOT.parents:
        if p==CLT/"usr":break
        if p.exists() or p.is_symlink():
            need(p.resolve(strict=True)==p and safe_meta(p.lstat(),os.access(p,os.W_OK)) and p.is_dir(),"optional plugin ancestor immutable")
            fixed_dirs.add(p)
    fixed_paths={sdk}
    tool_names=TOOLS+tuple(n for n in OPTIONAL_TOOLS if (binroot/n).exists() or (binroot/n).is_symlink())
    for name in tool_names:
        lexical=binroot/name;canonical=lexical.resolve(strict=True)
        need(canonical.parent==binroot,"compiler canonical directory")
        fixed_paths.update((lexical,canonical))
    walk_roots={libroot,real_sdk}
    queue=sorted(fixed_dirs|fixed_paths|walk_roots,reverse=True);visited=set()
    while queue:
        guard_time();p=queue.pop()
        if p in visited:continue
        visited.add(p);s=p.lstat();pb=path_bytes(p)
        need(len(entries)<MAX_ENTRIES and s.st_dev==CLT.lstat().st_dev,"bounded single-volume closure")
        if stat.S_ISLNK(s.st_mode):
            target=p.resolve(strict=True);need(safe_meta(s,False,True) and (target==CLT or CLT in target.parents),"closed root-owned symlink")
            t=target.lstat();need(safe_meta(t,os.access(target,os.W_OK)),"immutable link target")
            digest=hashlib.sha256(os.fsencode(os.readlink(p))).hexdigest();kind="link"
        elif stat.S_ISDIR(s.st_mode):
            need(p.resolve(strict=True)==p and safe_meta(s,os.access(p,os.W_OK)),"immutable directory")
            if p in walk_roots or any(r in p.parents for r in walk_roots):queue.extend(sorted(p.iterdir(),reverse=True))
            digest="";kind="directory"
        else:
            need(stat.S_ISREG(s.st_mode),"regular file only")
            total+=s.st_size;need(total<=MAX_BYTES,"bounded file bytes")
            digest,sm,kind=held(p,MAX_BYTES);need(sm==meta(s),"stable inventory file")
        entries.append((p,meta(s),kind,digest))
    need(entries,"nonempty closure")
    all_paths=ancestors+[p for p,_,_,_ in entries]
    acl_evidence=[]
    for i in range(0,len(all_paths),200):
        guard_time();paths=all_paths[i:i+200]
        raw,err=run([system_tools[2],"-lde",*paths],env,20)
        need(not err,"ACL lookup stderr")
        acl_evidence.extend(acl_rows(raw,len(paths)))
    bypath={p:(sm,k,h) for p,sm,k,h in entries}
    selected={}
    for name in tool_names:
        lexical=CLT/"usr/bin"/name
        canonical=lexical.resolve(strict=True);need(lexical in bypath and canonical in bypath and bypath[canonical][1]=="macho" and os.access(canonical,os.X_OK),"required signed compiler component")
        selected[name]=[str(lexical),str(canonical),bypath[canonical][2]]
    need(sdk in bypath and real_sdk in bypath and bypath[real_sdk][1]=="directory","closed SDK identity")
    closure={}
    for p,_,k,_ in entries:
        real=p.resolve(strict=True)
        need(real in bypath,"closed resource link target")
        closure[p]=(real,bypath[real][1])
    linked={}
    for name,(_lexical,real,_digest) in selected.items():
        linked[name]=linked_closure(P(real),closure,system_lookup,lambda path:read_loads(path,True))
    # Prequalify only the fixed built-in plugin search directory and exact
    # Swift in-process server if present, using the actual frontend as loader
    # executable. No third-party plugin or arbitrary external search.
    plugin_dirs={str(OPTIONAL_PLUGIN_ROOT):"absent"}
    plugin_linked={}
    frontend=P(selected["swift-frontend"][1]);external_tool=selected.get("swift-plugin-server")
    if PLUGIN_ROOT.exists() or PLUGIN_ROOT.is_symlink():
        need(PLUGIN_ROOT in closure and closure[PLUGIN_ROOT][1]=="directory","built-in plugin directory closure")
        plugin_dirs[str(PLUGIN_ROOT)]="present"
        for p,(real,kind) in closure.items():
            if PLUGIN_ROOT in p.parents and kind=="macho" and str(real) not in plugin_linked:
                plugin_linked[str(real)]={"frontend":linked_closure(real,closure,system_lookup,lambda path:read_loads(path,True),frontend)}
                if external_tool is not None:
                    plugin_linked[str(real)]["external"]=linked_closure(real,closure,system_lookup,lambda path:read_loads(path,True),P(external_tool[1]))
    else:plugin_dirs[str(PLUGIN_ROOT)]="absent"
    inprocess=None
    if PLUGIN_SERVER.exists() or PLUGIN_SERVER.is_symlink():
        need(PLUGIN_SERVER in closure and closure[PLUGIN_SERVER][1]=="macho","in-process plugin server closure")
        real=closure[PLUGIN_SERVER][0];inprocess=str(PLUGIN_SERVER)
        plugin_linked.setdefault(str(real),{})["frontend"]=linked_closure(real,closure,system_lookup,lambda path:read_loads(path,True),frontend)
    external=external_tool[0] if external_tool is not None else None
    # The whole immutable compiler resource/SDK closure is hashed, but only
    # actual required driver, linked and approved fixed plugin runtime images
    # are Apple-signature checked; do not elevate unused resource dylibs.
    reached={P(real) for _lex,real,_sha in selected.values()} | {P(real) for real in plugin_linked}
    graphs=list(linked.values())+[rows for contexts in plugin_linked.values() for rows in contexts.values()]
    for graph in graphs:
        for image,_load,target in graph:
            for v in (image,target):
                if P(v) in bypath:reached.add(P(v))
    signed=[]
    for p in sorted(reached):
        guard_time();sm,kind,digest=bypath[p];need(kind=="macho","reachable signed runtime type")
        r,e=run([system_tools[1],"--verify","--strict","-R","anchor apple",p],env,25,65536)
        need(not r and meta(p.lstat())==sm,"Apple signed held runtime image")
        signed.append((str(p.relative_to(CLT)),digest))
    for p,sm,_,_ in entries:need(meta(p.lstat())==sm,"full resource metadata stable")
    def digest_json(rows):return hashlib.sha256(json.dumps(rows,separators=(",",":"),ensure_ascii=True).encode()).hexdigest()
    ordered=sorted((str(p.relative_to(CLT)),sm,k,h) for p,sm,k,h in entries)
    need(len({x[0] for x in ordered})==len(ordered),"unique closure paths")
    need(all(p.resolve(strict=True) in bypath for p,_,k,_ in entries if k=="link"),"all closure symlinks retained")
    return {"sourceSha":scope_env["GITHUB_SHA"],"runId":scope_env["GITHUB_RUN_ID"],"runAttempt":scope_env["GITHUB_RUN_ATTEMPT"],"schemaVersion":1,"scope":"official-installed-clt-inert-fixture-only","image":IMAGE,"osBuild":OS_BUILD,"packageReceipt":package,"packageReceiptIsVersionMetadataOnly":True,"platformTrust":platform,"entryCount":len(entries),"fileBytes":total,"closureSha256":digest_json(ordered),"aceCount":len(acl_evidence),"aclSha256":digest_json(sorted(acl_evidence)),"appleSignedMachOCount":len(signed),"appleSignedMachOSha256":digest_json(sorted(signed)),"compiler":selected,"linkedDependencies":linked,"plugins":{"searchDirs":plugin_dirs,"inProcessServer":inprocess,"externalServer":external,"linkedDependencies":plugin_linked},"sdk":str(real_sdk),"compilerExecuted":False,"appLaunched":False,"packageUsed":False,"providerUsed":False,"baselineAdmission":False}
