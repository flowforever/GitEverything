"""Closed, compiler/fixture-only Mac diagnostic. No app, package, provider or network."""
import hashlib,json,os,pathlib,re,shutil,stat,subprocess,tempfile
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
# Actual earlier image macos-26/20261215.0952 documents canonical Xcode26.6
# plus these two exact aliases. Swift compiler docs identify swift-frontend
# legacy and standalone swift-driver; preserve the exact swiftc argv0.
XCODE=P("/Applications/Xcode_26.6.app")
ALIASES={XCODE:"canonical",P("/Applications/Xcode.app"):"default-alias",P("/Applications/Xcode_26.6.0.app"):"patch-alias"}
SUFFIX=P("Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc")
SELECTED=XCODE/SUFFIX
COMPILER_NAMES={"swiftc","swift-driver","swift-frontend"}
SOURCE="test/e2e/packaged/signed-macos-agent-fixture.swift"
HEADER="test/e2e/packaged/signed-macos-diagnostic-identity.h"
SOURCE_SHA="f1011cf53b31fd63c6e0b821359ce6590f29f80128d6d173ce905b4484527b40"
HEADER_SHA="9b2f083d9de3955c6068d4a857c0634c4abfb1864a444c72a57be1948e77cb8b"
def need(ok):
    if not ok:raise ValueError("closed compiler/fixture qualification refused")
def meta(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
def held(p,limit,root_owned=False):
    need(p.resolve(strict=True)==p)
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and 0<a.st_size<=limit and a.st_nlink>=1 and (not root_owned or a.st_uid==0 and not a.st_mode&0o022))
        hashout=hashlib.sha256()
        with os.fdopen(fd,"rb",closefd=False) as h:
            for chunk in iter(lambda:h.read(1024*1024),b""):hashout.update(chunk)
        sha=hashout.hexdigest()
        need(meta(a)==meta(os.fstat(fd))==meta(p.lstat()))
        return sha,meta(a)
    finally:os.close(fd)
def selection(raw):
    need(type(raw) is bytes and 0<len(raw)<=1024)
    for path,kind in ALIASES.items():
        selected=path/SUFFIX
        if raw==(str(selected)+"\n").encode("ascii"):return selected,path,kind
    raise ValueError("closed compiler selection refused")
def canonical_shape(selected,canonical):
    return selected==SELECTED and canonical.parent==SELECTED.parent and canonical.name in COMPILER_NAMES
def version(raw):
    need(type(raw) is bytes and 0<len(raw)<=2048)
    v=raw.decode("ascii").strip()
    need(re.fullmatch(r"Apple Swift version [0-9]+(?:\.[0-9]+){1,3}[^\r\n]*\nTarget: x86_64-apple-macosx[0-9.]+",v) is not None)
    return v
def run_tool(args,env,timeout,executable=None):
    # Absolute reviewed tools only. No shell, secret-bearing ambient env, network
    # API, provider, application or package path is part of this lane.
    return subprocess.run(list(map(str,args)),executable=str(executable) if executable else None,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
def observe(selected,report):
    canonical=selected.resolve(strict=True)
    report["canonicalImageClass"]=canonical.name if canonical.name in COMPILER_NAMES else "other"
    report["canonicalSameToolchainDirectory"]=canonical.parent==SELECTED.parent
    report["canonicalRegular"]=canonical.is_file() and not canonical.is_symlink()
    need(canonical_shape(selected,canonical) and report["canonicalRegular"])
    dirs=list(reversed([p for p in selected.parents if p==XCODE or XCODE in p.parents]))
    need(dirs and dirs[0]==XCODE and dirs[-1]==selected.parent)
    observations=[]
    for p in dirs:
        s=p.lstat()
        need(p.resolve(strict=True)==p and stat.S_ISDIR(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022 and not os.access(p,os.W_OK))
        observations.append(meta(s))
    report["canonicalDirectoriesRootOwnedNonWritable"]=True
    alias=selected.lstat()
    need(alias.st_uid==0 and (stat.S_ISLNK(alias.st_mode) or stat.S_ISREG(alias.st_mode) and not alias.st_mode&0o022))
    digest,identity=held(canonical,1024*1024*1024,True)
    need(os.access(canonical,os.X_OK) and not os.access(canonical,os.W_OK))
    report["compilerRootOwnedNonWritable"]=True
    return canonical,digest,tuple(observations),meta(alias),identity
def check_preflight(row,pid,parent,digest):
    need(type(row) is dict and set(row)=={"pid","ppid","pgid","startSeconds","startMicroseconds","executableExact","fixtureSha256","preflightOnly"})
    need(type(pid) is int and pid>1 and type(parent) is int and parent>1 and pid!=parent and row["pid"]==row["pgid"]==pid and row["ppid"]==parent and all(type(row[x]) is int for x in ("pid","ppid","pgid")) and row["executableExact"] is True and row["preflightOnly"] is True and row["fixtureSha256"]==digest and re.fullmatch("[a-f0-9]{64}",digest) is not None)
    need(type(row["startSeconds"]) is str and row["startSeconds"].isdigit() and int(row["startSeconds"])>0 and type(row["startMicroseconds"]) is str and row["startMicroseconds"].isdigit() and 0<=int(row["startMicroseconds"])<1000000)
def qualification(out):
    # Scope gate independently bound exact source, repo, branch and manual run.
    need(os.environ.get("RUNNER_OS")=="macOS" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted")
    temp=P(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(out==temp/"ge-agent-fixture-qualification" and out.resolve(strict=True)==out and out.is_dir() and not out.is_symlink() and not list(out.iterdir()))
    report={"schemaVersion":1,"stage":"source-inputs","sourceSha":os.environ["GITHUB_SHA"],"compileQualified":False,"preflightQualified":False,"appLaunched":False,"packageUsed":False,"providerUsed":False,"baselineAdmission":False,"cleanup":False}
    root=P(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.",dir=temp)).resolve(strict=True)
    success=False
    try:
        for d in ("home","tmp","bin","codex-home","agent-journal","FixtureRepo","FixtureRepo/.git","home/Library/Application Support/io.github.flowforever.gitdesktop"):
            (root/d).mkdir(mode=0o700,parents=True,exist_ok=False)
        src=ROOT/SOURCE;header=ROOT/HEADER;exe=root/"bin/codex"
        inputs=(held(src,1024*1024),held(header,1024*1024));need(inputs[0][0]==SOURCE_SHA and inputs[1][0]==HEADER_SHA)
        env={"PATH":"/usr/bin:/bin:/usr/sbin:/sbin","HOME":str(root/"home"),"TMPDIR":str(root/"tmp"),"LC_ALL":"C"}
        report["stage"]="default-selection"
        default=run_tool(["/usr/bin/xcrun","--find","swiftc"],env,15)
        need(default.returncode==0 and not default.stderr)
        lexical,alias_root,kind=selection(default.stdout);report["defaultSelectedAliasClass"]=kind
        report["stage"]="default-alias-topology"
        alias=alias_root.lstat();report["defaultAliasRootOwned"]=alias.st_uid==0
        report["defaultAliasMatchesDocumentedBundle"]=alias_root.resolve(strict=True)==XCODE
        need(report["defaultAliasRootOwned"] and report["defaultAliasMatchesDocumentedBundle"] and (kind=="canonical" and stat.S_ISDIR(alias.st_mode) and not alias.st_mode&0o022 or kind!="canonical" and stat.S_ISLNK(alias.st_mode)))
        # Explicit canonical developer directory, never execute a default alias.
        env["DEVELOPER_DIR"]=str(XCODE/"Contents/Developer")
        report["stage"]="explicit-selection"
        exact=run_tool(["/usr/bin/xcrun","--find","swiftc"],env,15)
        need(exact.returncode==0 and not exact.stderr and selection(exact.stdout)==(SELECTED,XCODE,"canonical"))
        report["stage"]="canonical-compiler-topology"
        observed=observe(SELECTED,report);canonical,digest,*_=observed
        need(lexical.resolve(strict=True)==canonical and meta(alias_root.lstat())==meta(alias))
        report["compilerSha256"]=digest
        def invoke(args,timeout):
            need(observe(SELECTED,report)==observed)
            result=run_tool([SELECTED,*args],env,timeout,executable=canonical)
            need(observe(SELECTED,report)==observed)
            return result
        report["stage"]="compiler-version"
        v=invoke(["--version"],15);need(v.returncode==0 and not v.stderr)
        report["compilerVersion"]=version(v.stdout)
        report["stage"]="fixture-compile"
        result=invoke(["-import-objc-header",header,src,"-o",exe],120)
        need(len(result.stdout)+len(result.stderr)<=1024*1024)
        (out/"compiler.log").write_bytes(result.stdout+result.stderr)
        need(result.returncode==0 and exe.is_file() and not exe.is_symlink())
        exe.chmod(0o700)
        st=exe.lstat();need(st.st_uid==os.geteuid() and st.st_nlink==1 and st.st_mode&0o777==0o700)
        fixture_sha,exe_id=held(exe,8*1024*1024)
        with exe.open("rb") as h:need(h.read(4) in (b"\xcf\xfa\xed\xfe",b"\xfe\xed\xfa\xcf"))
        need((held(src,1024*1024),held(header,1024*1024))==inputs and held(exe,8*1024*1024)==(fixture_sha,exe_id))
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
        need(held(exe,8*1024*1024)==(fixture_sha,exe_id) and observe(SELECTED,report)==observed)
        report["preflightQualified"]=True;report["preflight"]=receipt
        report["stage"]="complete";success=True
    finally:
        if success:
            need(root.resolve(strict=True)==root and root.parent==temp and root.stat().st_uid==os.geteuid() and root.stat().st_mode&0o777==0o700)
            shutil.rmtree(root);report["cleanup"]=not root.exists()
        # Failure keeps isolated root untouched for hosted disposal; no uncertain
        # compiler/child descendant cleanup and never signals any foreign process.
        (out/"qualification.json").write_text(json.dumps(report,indent=2)+"\n")
    need(success and report["cleanup"])
if __name__=="__main__":
    qualification(P(os.environ["GE_MAC_AGENT_QUALIFICATION_OUTPUT"]))
