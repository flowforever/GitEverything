"""Exact installed CLT-only synthetic Agent fixture producer; no App/package/provider."""
import hashlib,importlib.util,json,os,pathlib,re,shlex,shutil,stat,subprocess,sys,tempfile
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
def load(name):
    p=P(__file__).with_name(name+".py");spec=importlib.util.spec_from_file_location(name,p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
q=load("e2e-mac-agent-fixture-qualification")
clt=load("e2e-mac-agent-clt-inventory")
SOURCE=q.SOURCE;HEADER=q.HEADER;SOURCE_SHA=q.SOURCE_SHA;HEADER_SHA=q.HEADER_SHA
need=q.need;held=q.held;version=q.version;check_preflight=q.check_preflight;run_tool=q.run_tool
def output():
    temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    out=P(os.environ["GE_MAC_AGENT_QUALIFICATION_OUTPUT"])
    need(out==temp/"ge-agent-clt-fixture-qualification" and out.resolve(strict=True)==out and out.is_dir() and out.stat().st_uid==os.geteuid() and out.stat().st_mode&0o777==0o700)
    return out
def write_exclusive(path,raw,mode=0o400):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,"wb") as f:f.write(raw)
def read_inventory(out):
    p=out/"inventory.json";digest,identity=held(p,1024*1024)
    raw=p.read_bytes();need(hashlib.sha256(raw).hexdigest()==digest and held(p,1024*1024)==(digest,identity))
    result=json.loads(raw);need(type(result) is dict and result.get("scope")=="official-installed-clt-inert-fixture-only" and result.get("compilerExecuted") is False and result.get("baselineAdmission") is False)
    return result
def inventory_only(out):
    need(not list(out.iterdir()))
    home=P(tempfile.mkdtemp(prefix="ge-clt-inventory.",dir=out.parent)).resolve(strict=True)
    try:
        result=clt.inventory(home,os.environ)
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"CLT qualification refused: [a-zA-Z0-9 /-]+",str(e)) else type(e).__name__
        write_exclusive(out/"inventory-failure.json",(json.dumps({"schemaVersion":1,"scope":"official-installed-clt-inert-fixture-only","stage":reason,"sourceSha":os.environ["GITHUB_SHA"],"runId":os.environ["GITHUB_RUN_ID"],"compilerExecuted":False,"appLaunched":False,"baselineAdmission":False})+"\n").encode())
        raise
    finally:
        need(home.parent==out.parent and home.stat().st_uid==os.geteuid() and home.stat().st_mode&0o777==0o700)
        shutil.rmtree(home)
    write_exclusive(out/"inventory.json",(json.dumps(result,sort_keys=True,indent=2)+"\n").encode())
def jobs(raw,approved,root,src,header,sdk,exe,system,plugins):
    need(type(raw) is bytes and 0<len(raw)<=512*1024)
    lines=raw.decode("utf-8","strict").splitlines();need(0<len(lines)<=12)
    programs=[];front=0;link=0;pch=[];source_seen=False;header_seen=False
    def is_under(p,base):return p==base or base in p.parents
    def check_path(text):
        need(text.startswith("/") and not any(ord(x)<32 for x in text))
        p=P(os.path.normpath(text));need(str(p)==text)
        if str(p) in plugins["searchDirs"]:
            state=plugins["searchDirs"][str(p)];need(state in ("present","absent") and (p.exists() and not p.is_symlink() if state=="present" else not p.exists() and not p.is_symlink()));return
        if str(p)==plugins["inProcessServer"] or str(p)==plugins["externalServer"]:need(p.exists() and p.resolve(strict=True).is_absolute());return
        if p in (src,header):need(p.resolve(strict=True)==p);return
        if is_under(p,root):
            need(is_under(p.resolve(strict=False),root));return
        if p==clt.CLT/"usr/bin":need(p.resolve(strict=True)==p);return
        if p in {P(x) for x in approved}:
            need(str(p.resolve(strict=True))==approved[str(p)]);return
        if is_under(p,clt.CLT/"usr/lib") or is_under(p,P(sdk)) or is_under(p,clt.CLT/"SDKs/MacOSX.sdk"):
            real=p.resolve(strict=True);need(is_under(real,clt.CLT/"usr/lib") or is_under(real,P(sdk)));return
        if clt.system_prefix(p):need(system(p,p.is_dir()));return
        need(False)
    for line in lines:
        argv=shlex.split(line,posix=True);need(argv and len(argv)<=4096 and "/" in argv[0])
        p=P(argv[0]);need(p.is_absolute() and str(p) in approved and str(p.resolve(strict=True))==approved[str(p)])
        if p.name=="swift-frontend":
            need(str(sdk) in argv)
            if "-emit-pch" in argv:
                need(str(header) in argv and argv.count("-o")==1 and len(pch)==0)
                output=P(argv[argv.index("-o")+1]);need(is_under(output,root));pch.append(str(output));header_seen=True
            else:
                front+=1;need(str(src) in argv and (str(header) in argv or any(x in argv for x in pch)))
                source_seen=True;header_seen=header_seen or str(header) in argv
        if p.name in ("clang","ld"):
            link+=1;need(argv.count("-o")==1 and argv[argv.index("-o")+1]==str(exe))
            if p.name=="clang":need([x for x in argv if x.startswith("--ld-path")]==["--ld-path="+str(clt.CLT/"usr/bin/ld")])
        for i,token in enumerate(argv[1:],1):
            for flag in ("-plugin-path","-external-plugin-path","-in-process-plugin-server-path"):
                if token==flag or token.startswith(flag+"="):
                    need(token!=flag or i+1<len(argv));value=argv[i+1] if token==flag else token[len(flag)+1:]
                    if flag=="-plugin-path":need(value in plugins["searchDirs"])
                    elif flag=="-external-plugin-path":
                        pair=value.split("#");need(len(pair)==2 and pair[0] in plugins["searchDirs"] and pair[1]==plugins["externalServer"] and plugins["externalServer"] is not None)
                    else:need(value==plugins["inProcessServer"] and plugins["inProcessServer"] is not None)
            need(not token.startswith(("@","-load-plugin","-fuse-ld","-B","-vfsoverlay","-ivfsoverlay","--config","-working-directory")))
            if "/" not in token:continue
            value=token
            if not value.startswith("/"):
                m=re.fullmatch(r"(?:-plugin-path=|-external-plugin-path=|-in-process-plugin-server-path=|--ld-path=|-fmodule-map-file=|-fmodules-cache-path=|-fmodule-file=(?:[A-Za-z0-9_.]+=)?|-I|-L|-F|-isystem)(/.+)",value);need(m is not None);value=m.group(1)
            for path in value.split("#"):check_path(path)
        programs.append(p.name)
    need(front>=1 and link==1 and source_seen and header_seen)
    return programs
def qualification(out):
    # Scope gate independently bound exact source, repo, branch and manual run.
    need(os.environ.get("RUNNER_OS")=="macOS" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted")
    temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(out==output() and {p.name for p in out.iterdir()}=={"inventory.json"})
    report={"schemaVersion":2,"scope":"official-installed-clt-inert-fixture-only","stage":"source-inputs","sourceSha":os.environ["GITHUB_SHA"],"compileQualified":False,"preflightQualified":False,"appLaunched":False,"packageUsed":False,"providerUsed":False,"baselineAdmission":False,"cleanup":False}
    root=P(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.",dir=temp)).resolve(strict=True)
    success=False
    try:
        for d in ("home","tmp","bin","codex-home","agent-journal","FixtureRepo","FixtureRepo/.git","home/Library/Application Support/io.github.flowforever.gitdesktop"):
            (root/d).mkdir(mode=0o700,parents=True,exist_ok=False)
        src=ROOT/SOURCE;header=ROOT/HEADER;exe=root/"bin/codex"
        inputs=(held(src,1024*1024),held(header,1024*1024));need(inputs[0][0]==SOURCE_SHA and inputs[1][0]==HEADER_SHA)
        env={**clt.clean_env(root/"home"),"TMPDIR":str(root/"tmp")}
        report["stage"]="exact-installed-clt-recheck"
        observed=read_inventory(out)
        need(clt.inventory(root/"home",os.environ)==observed)
        selected,actual,digest=observed["compiler"]["swiftc"]
        selected=P(selected);canonical=P(actual);identity=clt.held(canonical,1024*1024*1024)
        need(identity[0]==digest and selected.resolve(strict=True)==canonical)
        report["compilerSha256"]=digest;report["inventory"]=observed
        approved={}
        for _name,(lexical,real,_sha) in observed["compiler"].items():
            approved[lexical]=real;approved[real]=real
        platform,system=clt.system_trust(env);need(platform==observed["platformTrust"])
        def invoke(args,timeout):
            need(clt.held(canonical,1024*1024*1024)==identity and selected.resolve(strict=True)==canonical)
            result=subprocess.run([str(selected),*map(str,args)],executable=str(canonical),cwd=root,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
            need(clt.held(canonical,1024*1024*1024)==identity and selected.resolve(strict=True)==canonical)
            return result
        report["stage"]="compiler-version"
        v=invoke(["--version"],15);need(v.returncode==0 and not v.stderr)
        report["compilerVersion"]=version(v.stdout)
        report["stage"]="fixture-compile"
        args=["-sdk",observed["sdk"],"-tools-directory",clt.CLT/"usr/bin","-Xclang-linker","--ld-path="+str(clt.CLT/"usr/bin/ld"),"-import-objc-header",header,src,"-o",exe]
        planned=invoke(["-driver-print-jobs",*args],30)
        need(planned.returncode==0 and not planned.stderr)
        report["driverPrograms"]=jobs(planned.stdout,approved,root,src,header,observed["sdk"],exe,system,observed["plugins"])
        result=invoke(args,120)
        need(len(result.stdout)+len(result.stderr)<=1024*1024)
        write_exclusive(out/"compiler.log",result.stdout+result.stderr)
        need(result.returncode==0 and exe.is_file() and not exe.is_symlink())
        exe.chmod(0o700)
        st=exe.lstat();need(st.st_uid==os.geteuid() and st.st_nlink==1 and st.st_mode&0o777==0o700)
        fixture_sha,exe_id=held(exe,8*1024*1024)
        with exe.open("rb") as h:need(h.read(4) in (b"\xcf\xfa\xed\xfe",b"\xfe\xed\xfa\xcf"))
        need((held(src,1024*1024),held(header,1024*1024))==inputs and held(exe,8*1024*1024)==(fixture_sha,exe_id))
        report["fixtureLinkedDependencies"]=clt.linked_closure(exe,{},system,lambda path:clt.read_loads(path,False))
        need(held(exe,8*1024*1024)==(fixture_sha,exe_id))
        report.update(compileQualified=True,sourceSha256=SOURCE_SHA,headerSha256=HEADER_SHA,fixtureSha256=fixture_sha)
        (root/"agent-seed.json").write_text(json.dumps({"fixtureSha256":fixture_sha}))
        report["stage"]="closed-native-preflight"
        private={**env,"GE_MAC_DELIVERY_ROOT":str(root),"GE_MAC_AGENT_ONLY":"1","GE_SIGNED_NATIVE_UI":"core-open-restart","GE_MAC_AGENT_PREFLIGHT":"1","GE_MAC_AGENT_PREFLIGHT_PARENT":str(os.getpid()),"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_TEMP":str(temp),"GD_SETTINGS_DIR":str(root/"home/Library/Application Support/io.github.flowforever.gitdesktop"),"CODEX_HOME":str(root/"codex-home"),"GIT_CONFIG_GLOBAL":str(root/"gitconfig"),"GIT_ALLOW_PROTOCOL":"file","GIT_CONFIG_NOSYSTEM":"1"}
        with subprocess.Popen([str(exe),"--ge-fixture-preflight"],env=private,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True) as pre:
            try:raw,err=pre.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                pre.kill();pre.communicate();raise ValueError("closed native preflight timeout")
            need(pre.returncode==0 and not err and len(raw)<=2048)
            receipt=json.loads(raw);check_preflight(receipt,pre.pid,os.getpid(),fixture_sha)
        need(held(exe,8*1024*1024)==(fixture_sha,exe_id) and clt.inventory(root/"home",os.environ)==observed)
        report["preflightQualified"]=True;report["preflight"]=receipt
        sealed=exe.read_bytes();need(hashlib.sha256(sealed).hexdigest()==fixture_sha and held(exe,8*1024*1024)==(fixture_sha,exe_id))
        report["seal"]={"name":"codex","sha256":fixture_sha,"size":len(sealed),"inertSyntheticFixture":True,"producerOnly":True}
        report["stage"]="complete";success=True
    finally:
        if success:
            need(root.resolve(strict=True)==root and root.parent==temp and root.stat().st_uid==os.geteuid() and root.stat().st_mode&0o777==0o700)
            shutil.rmtree(root);report["cleanup"]=not root.exists()
            need(report["cleanup"]);write_exclusive(out/"codex",sealed)
        # Failure keeps isolated root untouched for hosted disposal; no uncertain
        # compiler/child descendant cleanup and never signals any foreign process.
        write_exclusive(out/"qualification.json",(json.dumps(report,indent=2)+"\n").encode())
    need(success and report["cleanup"])
if __name__=="__main__":
    need(len(sys.argv)==2 and sys.argv[1] in ("--inventory","--compile"))
    if sys.argv[1]=="--inventory":inventory_only(output())
    else:qualification(output())
