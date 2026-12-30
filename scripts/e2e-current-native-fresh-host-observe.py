"""Read-only observed-current-host ELF/load qualification. Never builds or installs App/driver.

Scope: exact immutable retained Linux candidate and fresh supported isolated runner.
This does NOT prove original producer runtime equivalence or every transient dlopen/JIT mapping.
Required: exact retained binaries, supported system loader, installed WebKit, and owned private App/driver processes. Optional maps/descendants are diagnostics, not full runtime attestation.
"""
import base64,hashlib,json,os,pathlib,re,stat,subprocess,sys,time
P=pathlib.Path
REPO="flowforever/GitEverything"
REF="refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3"
APP_SHA="8775814f664db67a238f583ad37c7e7b28ed77008d4de4e49b0d6c77cf5b5643"
DRIVER_SHA="1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5"
WEBKIT_SHA="18f4fcab95f3c59e53296614e863677b3f9ba67783365ac27bd9ea99cc3378c6"
WEBKIT_PACKAGE="libwebkit2gtk-4.1-0:amd64"
WEBKIT_VERSION="2.52.6-0ubuntu0.24.04.2"
LOADER="/lib64/ld-linux-x86-64.so.2"
WEBKIT_NAMES={"WebKitWebProcess","WebKitNetworkProcess","WebKitGPUProcess"}
EXACT_NEEDED=json.loads(r'''{"app":["libgdk-3.so.0","libgdk_pixbuf-2.0.so.0","libcairo.so.2","libgobject-2.0.so.0","libglib-2.0.so.0","libdbus-1.so.3","libwebkit2gtk-4.1.so.0","libgtk-3.so.0","libsoup-3.0.so.0","libgio-2.0.so.0","libjavascriptcoregtk-4.1.so.0","libgcc_s.so.1","libm.so.6","libc.so.6","ld-linux-x86-64.so.2"],"driver":["libgcc_s.so.1","libc.so.6","ld-linux-x86-64.so.2"]}''')
AUTH=("GH_TOKEN","GITHUB_TOKEN","GITHUB_AUTH_TOKEN","GH_ENTERPRISE_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")
LD=("LD_PRELOAD","LD_LIBRARY_PATH","LD_AUDIT","LD_DEBUG","LD_DEBUG_OUTPUT","GLIBC_TUNABLES")
SAFE_PATH=re.compile(r"/[a-zA-Z0-9_+./:-]+\Z")
MAX_FILE=512*1024*1024
MAX_PROC=256
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def ident(s):return (s.st_dev,s.st_ino,s.st_uid,s.st_mode,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
def path_safe(path):
    p=P(path);need(p.is_absolute() and SAFE_PATH.fullmatch(str(p)) and ".." not in p.parts,"unsupported or unsafe runtime path")
    return p
def private_scope(inside=False):
    e=os.environ
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==REF and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GE_CURRENT_FORWARD_ROW") in ("app008","repo-dock"),"wrong explicit current-host scope")
    need(not any(e.get(k) for k in AUTH+LD),"ambient credential or loader override refused")
    if inside:need(e.get("GE_NATIVE_NETWORK_ISOLATED")=="1","no actual private native namespace")
    else:need(not e.get("GE_NATIVE_NETWORK_ISOLATED"),"loader preflight must precede native launch")
    root=path_safe(e["GE_NATIVE_DIR"]);out=path_safe(e["GE_E2E_OUTPUT_DIR"]);temp=P(e["RUNNER_TEMP"]).resolve(strict=True)
    need(root.parent==out.parent==temp and root!=out and root.resolve(strict=True)==root and out.resolve(strict=True)==out and re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+",root.name),"wrong exact private runtime paths")
    for p in (root,out):
        st=p.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700,"wrong private runtime directory")
    return root,out
def trusted_system(path):
    p=path_safe(path)
    need(str(p).startswith(("/usr/lib/","/usr/bin/","/usr/libexec/","/lib/","/lib64/","/bin/")),"runtime path outside supported system roots")
    # Every original component and resolved ancestor is root-owned; symlink
    # targets must resolve into the same trusted system roots.
    for q in (p,*p.parents):
        s=q.lstat();need(s.st_uid==0 and (stat.S_ISLNK(s.st_mode) or not s.st_mode&0o022),"untrusted system path component")
    r=p.resolve(strict=True)
    need(str(r).startswith(("/usr/lib/","/usr/bin/","/usr/libexec/")),"resolved runtime path outside system roots")
    for q in (r,*r.parents):
        s=q.lstat();need(s.st_uid==0 and not s.st_mode&0o022 and not stat.S_ISLNK(s.st_mode),"untrusted resolved system path")
    st=r.lstat();need(stat.S_ISREG(st.st_mode) and not st.st_mode&0o6000,"unsafe system runtime file")
    return r
def file_pin(path,system=True):
    p=trusted_system(path) if system else path_safe(path)
    need(p.resolve(strict=True)==p,"noncanonical held runtime file")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_uid==(0 if system else os.getuid()) and not a.st_mode&0o022 and 0<a.st_size<=MAX_FILE,"wrong held runtime file")
        with os.fdopen(fd,"rb",closefd=False) as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
        need(ident(a)==ident(os.fstat(fd))==ident(p.lstat()),"runtime file changed while hashing")
        return {"path":str(p),"sha256":digest,"size":a.st_size,"device":a.st_dev,"inode":a.st_ino,"mode":stat.S_IMODE(a.st_mode),"ctimeNs":a.st_ctime_ns,"mtimeNs":a.st_mtime_ns}
    finally:os.close(fd)
def command(argv,root,allow_missing=False):
    env={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","HOME":str(root/"home")}
    p=subprocess.run(argv,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=40,check=False)
    need(len(p.stdout)+len(p.stderr)<=4*1024*1024,"oversize runtime command")
    if allow_missing and p.returncode==1 and not p.stdout:return None
    need(p.returncode==0 and not p.stderr,"exact runtime inspection command failed")
    return p.stdout.decode("utf-8")
def pkg_pin(path,root):
    actual=trusted_system(path);tool=str(trusted_system("/usr/bin/dpkg-query"))
    names=[str(actual)]
    # Deterministic merged-/usr database alias only; same canonical file.
    if str(actual).startswith("/usr/lib/"):
        alias="/lib/"+str(actual)[len("/usr/lib/"):]
        if P(alias).exists() and trusted_system(alias)==actual:names.append(alias)
    owners=set()
    for name in names:
        out=command([tool,"-S","--",name],root,allow_missing=True)
        if out is None:continue
        for line in out.splitlines():
            pkg,sep,owned=line.partition(": ")
            need(sep and owned==name and re.fullmatch(r"[a-z0-9][a-z0-9+.-]*(?::[a-z0-9-]+)?",pkg),"ambiguous or diverted runtime package owner")
            owners.add(pkg)
    need(len(owners)==1,"missing or ambiguous runtime package owner")
    q=command([tool,"-W","-f=${Package}:${Architecture}=${Version}\t${db:Status-Abbrev}\n",next(iter(owners))],root)
    m=re.fullmatch(r"([a-z0-9][a-z0-9+.-]*:(?:amd64|all))=([A-Za-z0-9.+:~_-]+)\t(?:ii |hi )\n",q)
    need(m is not None,"runtime package is not exact installed supported architecture")
    return {"package":m[1],"version":m[2]}
def parse_readelf(text):
    interp=re.findall(r"\[Requesting program interpreter: ([^\]]+)\]",text)
    needed=re.findall(r"\(NEEDED\)\s+Shared library: \[([^\]]+)\]",text)
    need(interp==[LOADER] and bool(needed) and len(needed)==len(set(needed)) and all(re.fullmatch(r"[A-Za-z0-9_+.-]+",k) for k in needed),"unsupported ELF interpreter or needed library table")
    rows=[x for x in text.splitlines() if re.search(r"\((?:RPATH|RUNPATH)\)",x)]
    need(len(rows)<=1,"ambiguous ELF search path")
    search=[]
    if rows:
        m=re.search(r"\((?:RPATH|RUNPATH)\)\s+Library (?:runpath|rpath): \[([^\]]+)\]\s*$",rows[0]);need(m is not None,"unsupported ELF search path grammar")
        search=m[1].split(":");need(all(search) and len(search)<=16 and len(search)==len(set(search)),"unsupported ELF search path roster")
    return needed,search
def trusted_system_dir(path):
    p=path_safe(path)
    for q in (p,*p.parents):
        a=q.lstat();need(a.st_uid==0 and (stat.S_ISLNK(a.st_mode) or not a.st_mode&0o022),"untrusted runtime search directory component")
    r=p.resolve(strict=True)
    need(any(r==P(x) or P(x) in r.parents for x in ("/usr/lib","/usr/lib64","/usr/libexec")),"runtime search directory outside trusted system roots")
    for q in (r,*r.parents):
        a=q.lstat();need(stat.S_ISDIR(a.st_mode) and a.st_uid==0 and not a.st_mode&0o022,"unsafe resolved runtime search directory")
    return str(r)
def qualify_search(label,executable,needed,search):
    if label in EXACT_NEEDED:
        need(needed==EXACT_NEEDED[label] and search==[],"immutable App/driver ELF metadata differs from exact actual retained bytes")
        return []
    p=trusted_system(executable);result=[]
    for token in search:
        if token in ("$ORIGIN","${ORIGIN}"):q=p.parent
        elif token.startswith(("$ORIGIN/","${ORIGIN}/")):
            suffix=token.split("/",1)[1];need(re.fullmatch(r"[A-Za-z0-9_+./-]+",suffix) and ".." not in P(suffix).parts,"unsafe system ORIGIN search path")
            q=p.parent/suffix
        else:q=path_safe(token)
        result.append(trusted_system_dir(q))
    need(len(result)==len(set(result)),"duplicate canonical system search directory")
    return result
def loader_output(returncode,stdout,stderr,mode):
    # Standard loader outcome, not a hand-written grammar for incidental
    # glibc text. Keep bounded complete bytes (UTF-8, or lossless base64).
    need(mode in ("verify","list") and len(stdout)+len(stderr)<=256*1024,"oversize loader output")
    def captured(raw):
        try:return {"encoding":"utf-8","text":raw.decode("utf-8"),"bytes":len(raw),"sha256":sha(raw)}
        except UnicodeDecodeError:return {"encoding":"base64","text":base64.b64encode(raw).decode("ascii"),"bytes":len(raw),"sha256":sha(raw)}
    bad=bool(re.search(rb"not\s+found|cannot open shared object file|unresolved|undefined symbol|symbol lookup error|no such file or directory",stdout+b"\n"+stderr,re.I))
    return {"mode":mode,"exitCode":returncode,"stdout":captured(stdout),"stderr":captured(stderr),"unresolvedDependency":bad,"qualified":returncode==0 and not bad and (mode!="list" or bool(stdout.strip()))}
def loader_command(loader,mode,path,root):
    env={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","HOME":str(root/"home")}
    result=subprocess.run([loader,"--"+mode,path],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=40,check=False)
    return loader_output(result.returncode,result.stdout,result.stderr,mode)
def read_json(path,out):
    p=path_safe(path);need(p.parent==out and p.resolve(strict=True)==p,"wrong current-host evidence path")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_nlink==1 and 0<a.st_size<=4*1024*1024 and not a.st_mode&0o022,"unsafe bounded runtime evidence")
        with os.fdopen(fd,"rb",closefd=False) as f:b=f.read(a.st_size+1)
        need(len(b)==a.st_size and ident(a)==ident(os.fstat(fd))==ident(p.lstat()),"runtime evidence changed");return json.loads(b)
    finally:os.close(fd)
def write_json(out,name,data):
    data={**data,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"row":os.environ["GE_CURRENT_FORWARD_ROW"]}
    raw=(json.dumps(data,sort_keys=True,separators=(",",":"))+"\n").encode();need(len(raw)<=4*1024*1024,"oversize current-host runtime evidence")
    p=out/name;fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"wb") as f:f.write(raw)
def system_module(path,root,cache):
    canonical=str(trusted_system(path))
    if canonical not in cache:cache[canonical]={**file_pin(canonical),**pkg_pin(canonical,root)}
    else:
        a=P(canonical).lstat();v=cache[canonical]
        need((a.st_dev,a.st_ino,a.st_size,stat.S_IMODE(a.st_mode),a.st_ctime_ns,a.st_mtime_ns)==(v["device"],v["inode"],v["size"],v["mode"],v["ctimeNs"],v["mtimeNs"]),"cached observed system module changed")
    return cache[canonical]
def webkit_programs(root):
    tool=str(trusted_system("/usr/bin/dpkg-query"))
    paths=command([tool,"-L",WEBKIT_PACKAGE],root).splitlines()
    out={}
    for p in paths:
        name=P(p).name
        if name not in WEBKIT_NAMES:continue
        need(name not in out,"duplicate WebKit process executable")
        row={**file_pin(p),**pkg_pin(p,root)}
        need(row["package"]==WEBKIT_PACKAGE and row["version"]==WEBKIT_VERSION,"unsupported WebKit process package/version")
        out[name]=row
    need("WebKitWebProcess" in out,"missing supported WebKit process executable")
    return out
def loader_preflight():
    root,out=private_scope()
    for path in (P("/etc/ld.so.preload"),):
        if path.exists() or path.is_symlink():
            st=path.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and st.st_size==0,"unsupported system loader preload")
    setup=read_json(out/"current-normal-runtime-setup.json",out)
    need(setup.get("qualificationScope")=="observed-current-host" and setup.get("producerRuntimeEquivalent") is False and setup.get("qualifiedCurrentHostSetup") is True and type(setup.get("finalDpkgSha256")) is str and re.fullmatch(r"[0-9a-f]{64}",setup["finalDpkgSha256"]) and setup.get("finalDpkgSha256")==setup.get("predictedDpkgSha256")==setup.get("expectedDpkgSha256"),"missing exact current-host setup")
    app=file_pin(root/"gitdesktop",False);driver=file_pin(root/"tauri-driver",False)
    need(app["sha256"]==APP_SHA and driver["sha256"]==DRIVER_SHA and app["mode"]==driver["mode"]==0o500,"wrong immutable staged App/driver")
    webdrv={**file_pin("/usr/bin/WebKitWebDriver"),**pkg_pin("/usr/bin/WebKitWebDriver",root)}
    need(webdrv["sha256"]==WEBKIT_SHA and webdrv["package"]=="webkit2gtk-driver:amd64" and webdrv["version"]==WEBKIT_VERSION,"wrong supported WebKit driver")
    web=webkit_programs(root)
    loader=str(trusted_system(LOADER));readelf=str(trusted_system("/usr/bin/readelf"));cache={}
    loader_pin=system_module(loader,root,cache)
    entries={"app":app,"driver":driver,"WebKitWebDriver":webdrv};proof={}
    for label,entry in entries.items():
        path=entry["path"]
        if label in EXACT_NEEDED:
            needed,search=parse_readelf(command([readelf,"-W","-l","-d",path],root));qualify_search(label,path,needed,search)
        else:needed=None
        row={"executable":entry,"exactRetainedElfNeeded":needed,"loaderChecks":[]}
        proof[label]=row
        for mode in ("verify","list"):
            result=loader_command(loader,mode,path,root);row["loaderChecks"].append(result)
            if not result["qualified"]:
                write_json(out,"current-observed-loader-failure.json",{"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"nativeLaunch":False,"caseAdmission":False,"programs":proof,"failedProgram":label,"failedMode":mode})
                raise ValueError("standard dynamic loader check failed")
    proof["WebKitWebProcess"]={"executable":web["WebKitWebProcess"],"requiredOwnedPackageExecutable":True}
    write_json(out,"current-observed-loader-qualification.json",{"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"nativeLaunch":False,"caseAdmission":False,"qualifiedStandardLoader":True,"currentDpkgSha256":setup["finalDpkgSha256"],"loader":loader_pin,"programs":proof,"webkitExecutables":web})
def pidnum(v):
    need(type(v) is str and re.fullmatch(r"[1-9][0-9]{0,9}",v),"wrong owned process identifier")
    return int(v)
class RuntimeIsolationError(ValueError):pass
def isolation(ok,why):
    if not ok:raise RuntimeIsolationError(why)
def proc_info(pid):
    p=P("/proc")/str(pid);st=p.stat();isolation(st.st_uid==os.getuid(),"foreign runtime process refused")
    raw=(p/"stat").read_text();r=raw.rfind(")");need(r>0,"malformed owned process identity")
    fields=raw[r+2:].split();need(len(fields)>19,"malformed owned process state")
    return {"pid":pid,"ppid":int(fields[1]),"start":fields[19],"net":os.readlink(p/"ns/net"),"mount":os.readlink(p/"ns/mnt"),"exe":os.readlink(p/"exe")}
def parse_maps(text):
    modules={};anonymous=0
    for line in text.splitlines():
        m=re.fullmatch(r"[0-9a-f]+-[0-9a-f]+ ([rwxps-]{4}) [0-9a-f]+ ([0-9a-f]+):([0-9a-f]+) ([0-9]+)\s*(.*)",line)
        need(m is not None,"malformed owned process map")
        perm,major,minor,inode,path=m.groups()
        if "x" not in perm:continue
        if not path or path in ("[vdso]","[vsyscall]","[vvar]") or re.fullmatch(r"\[(?:anon|anon_shmem):[A-Za-z0-9_+ .:-]{1,96}\]",path):
            anonymous+=1;continue
        need(path.startswith("/") and SAFE_PATH.fullmatch(path) and int(inode)>0,"untrusted executable-backed mapping")
        pin=(int(major,16),int(minor,16),int(inode))
        need(path not in modules or modules[path]==pin,"conflicting mapped runtime file identity")
        modules[path]=pin
    need(modules,"no observed executable-backed modules")
    return modules,anonymous
def owned_children(pid):
    tasks=list((P("/proc")/str(pid)/"task").iterdir());need(len(tasks)<=MAX_PROC,"too many owned process threads")
    out=set()
    for t in tasks:
        try:row=(t/"children").read_text()
        except FileNotFoundError:continue
        need(re.fullmatch(r"(?:[0-9]+\s*)*",row) is not None,"malformed owned child roster")
        out.update(pidnum(n) for n in row.split())
    need(len(out)<=MAX_PROC,"too many owned child processes")
    return out
def discover(app,driver,pre):
    net=os.readlink("/proc/self/ns/net");mnt=os.readlink("/proc/self/ns/mnt")
    for item in (app,driver):isolation(item["net"]==net and item["mount"]==mnt,"App/driver escaped exact private namespace")
    allowed={v["path"]:k for k,v in pre["webkitExecutables"].items()}
    allowed[pre["programs"]["WebKitWebDriver"]["executable"]["path"]]="WebKitWebDriver"
    todo=[app,driver];seen={app["pid"],driver["pid"]};out={};deadline=time.monotonic()+8
    while todo:
        need(time.monotonic()<deadline,"optional descendant observation budget exhausted")
        parent=todo.pop()
        for pid in owned_children(parent["pid"]):
            if pid in seen:continue
            try:item=proc_info(pid)
            except (FileNotFoundError,ProcessLookupError):continue
            need(item["ppid"]==parent["pid"],"owned descendant identity changed")
            seen.add(pid);need(len(seen)<=MAX_PROC,"oversize owned descendant roster");todo.append(item)
            if item["exe"] in allowed:
                isolation(item["net"]==net,"observed WebKit process outside exact private network namespace")
                out[pid]=(allowed[item["exe"]],item)
    return out
def same_process(a,b):
    return all(a.get(k)==b.get(k) for k in ("pid","start","net","mount","exe"))
def actual_executable(item,label,root,pre):
    expected=pre["programs"][label]["executable"]
    path=expected["path"];pid=item["pid"]
    isolation(item["exe"]==path,"wrong actual App/driver executable path")
    held=file_pin(path,False)
    proc=(P("/proc")/str(pid)/"exe").stat()
    isolation(held==expected and (proc.st_dev,proc.st_ino)==(held["device"],held["inode"]) and same_process(proc_info(pid),item),"actual App/driver executable identity changed")
    return held
def optional_maps(item,label):
    # Optional observed names/inodes only. Do not hash/attribute every mapped
    # system module or let unrelated modules stall the actual GUI scenario.
    try:
        pid=item["pid"];raw=(P("/proc")/str(pid)/"maps").read_text()
        need(len(raw.encode())<=128*1024,"oversize optional owned maps")
        paths,anonymous=parse_maps(raw)
        isolation(same_process(proc_info(pid),item),"owned process identity changed during observation")
        row={"label":label,"identity":item,"mapsRecorded":True,"mapSha256":sha(raw.encode()),"executableMappedNamesAndInodes":paths,"anonymousExecutableMappingCount":anonymous,"moduleAttributionVerified":False,"observedSnapshotOnly":True}
        need(len(json.dumps(row).encode())<=32*1024,"oversize optional map receipt")
        return row
    except RuntimeIsolationError:raise
    except (OSError,ValueError,subprocess.SubprocessError) as exc:
        return {"label":label,"identity":item,"mapsRecorded":False,"reasonType":type(exc).__name__,"moduleAttributionVerified":False,"observedSnapshotOnly":True}
def snapshot(phase,app_pid,app_start,driver_pid):
    root,out=private_scope(inside=True);need(phase in ("start","end"),"wrong observed checkpoint")
    pre=read_json(out/"current-observed-loader-qualification.json",out)
    need(pre.get("qualificationScope")=="observed-current-host" and pre.get("producerRuntimeEquivalent") is False and pre.get("nativeLaunch") is False and pre.get("qualifiedStandardLoader") is True and pre.get("sourceSha")==os.environ["GITHUB_SHA"] and pre.get("run")==os.environ["GITHUB_RUN_ID"] and pre.get("row")==os.environ["GE_CURRENT_FORWARD_ROW"],"wrong observed loader proof")
    app=proc_info(pidnum(app_pid));driver=proc_info(pidnum(driver_pid))
    isolation(app["start"]==app_start and app["exe"]==str(root/"gitdesktop") and driver["exe"]==str(root/"tauri-driver"),"wrong actual observed App/driver identity")
    net=os.readlink("/proc/self/ns/net");mnt=os.readlink("/proc/self/ns/mnt")
    for item in (app,driver):isolation(item["net"]==net and item["mount"]==mnt,"App/driver escaped exact private namespace")
    actual_app=actual_executable(app,"app",root,pre);actual_driver=actual_executable(driver,"driver",root,pre)
    children={};descendants_read=True
    try:children=discover(app,driver,pre)
    except RuntimeIsolationError:raise
    except (OSError,ValueError,subprocess.SubprocessError):descendants_read=False
    if len(children)>32:children={};descendants_read=False
    rows=[optional_maps(app,"app"),optional_maps(driver,"driver")]
    rows.extend(optional_maps(item,label) for _,(label,item) in sorted(children.items()))
    webkit_seen={label for label,_ in children.values()}
    if phase=="end":
        before=read_json(out/"current-observed-maps-start.json",out)
        isolation(same_process(before.get("app",{}),app) and same_process(before.get("driver",{}),driver) and before.get("appExecutable")==actual_app and before.get("driverExecutable")==actual_driver,"actual App/driver identity changed between checkpoints")
    write_json(out,"current-observed-maps-"+phase+".json",{"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"observedSnapshotOnly":True,"nativeLaunchObserved":True,"caseAdmission":False,"phase":phase,"app":app,"driver":driver,"appExecutable":actual_app,"driverExecutable":actual_driver,"ownedPrivateAppDriverVerified":True,"optionalDescendantScanComplete":descendants_read,"optionalWebKitProcessesObserved":sorted(webkit_seen),"optionalMapsRecorded":descendants_read and {"WebKitWebDriver","WebKitWebProcess"}<=webkit_seen and all(x["mapsRecorded"] for x in rows),"allLoadedModulesVerified":False,"processes":rows})
if __name__=="__main__":
    try:
        if sys.argv[1:]==["loader-preflight"]:loader_preflight()
        elif len(sys.argv)==6 and sys.argv[1]=="snapshot":snapshot(*sys.argv[2:])
        else:raise ValueError("wrong sole current-host runtime observation mode")
    except ValueError as exc:
        message=str(exc);print("Current-host observation blocked: "+message[:240],file=sys.stderr);raise SystemExit(1) from None
    except (OSError,subprocess.SubprocessError) as exc:
        print("Current-host observation blocked: "+type(exc).__name__,file=sys.stderr);raise SystemExit(1) from None
