#!/usr/bin/env python3
"""Build the exact Rust libtest image once; execute every selected compiled
extension/diagnostics contract, not an app, installed Worker or provider.
"""
import ctypes,hashlib,json,os,pathlib,platform as host_platform,re,shutil,subprocess,sys
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
PLAN=ROOT/"test/e2e/native/plugin-integrated-hosted-plan.json"
MAX_LOG=120_000_000
def need(ok,msg):
    if not ok:raise ValueError(msg)
def file_sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def write(path,data):
    with path.open("x",encoding="utf-8",newline="\n") as f:json.dump(data,f,indent=2,sort_keys=True);f.write("\n")
def private_env(root):
    # New private profile for every hosted job. Never inherit account/provider,
    # GitHub token, API key, user home, child fixture marker or app credentials.
    allowed={"PATH","SystemRoot","SYSTEMROOT","WINDIR","ComSpec","COMSPEC","PATHEXT","OS","NUMBER_OF_PROCESSORS","PROCESSOR_ARCHITECTURE","LANG","LC_ALL","TZ"}
    env={k:v for k,v in os.environ.items() if k in allowed}
    for n in ("home","config","data","cache","runtime","tmp","appdata","localappdata"):
        (root/n).mkdir(mode=0o700)
    config=root/"gitconfig";config.write_text("",encoding="utf-8")
    env.update({"HOME":str(root/"home"),"USERPROFILE":str(root/"home"),"XDG_CONFIG_HOME":str(root/"config"),"XDG_DATA_HOME":str(root/"data"),"XDG_CACHE_HOME":str(root/"cache"),"XDG_RUNTIME_DIR":str(root/"runtime"),"TMPDIR":str(root/"tmp"),"TMP":str(root/"tmp"),"TEMP":str(root/"tmp"),"APPDATA":str(root/"appdata"),"LOCALAPPDATA":str(root/"localappdata"),"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":str(config),"GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0","GITDESKTOP_REFACTOR_PREVIEW":"1","RUST_BACKTRACE":"0","NO_COLOR":"1"})
    return env
def tool_query(args,env):
    result=subprocess.run([str(x) for x in args],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30,check=False)
    need(result.returncode==0 and 0<len(result.stdout)<=8192 and len(result.stderr)<=65536,"exact installed Rust toolchain query failed")
    return result.stdout.decode("utf-8").strip()
def validate_discovery(home,cargo,rustc,sysroot,version,cargo_version,host):
    need(host=="x86_64-apple-darwin","recovery is exact Intel Mac only")
    home=P(home);cargo=P(cargo);rustc=P(rustc);sysroot=P(sysroot)
    need(all(x.is_absolute() and x.resolve(strict=True)==x for x in (home,cargo,rustc,sysroot)),"aliased/nonabsolute installed Rust toolchain path")
    expected=home/"toolchains"/("1.98.0-"+host)
    need(home.is_dir() and sysroot==expected and sysroot.is_dir() and cargo==expected/"bin"/"cargo" and rustc==expected/"bin"/"rustc" and all(x.is_file() and not x.is_symlink() for x in (cargo,rustc)),"wrong exact installed cargo/rustc/sysroot relation")
    fields=dict(re.findall(r"(?m)^(release|host): ([^\r\n]+)$",version))
    need(fields=={"release":"1.98.0","host":host} and version.startswith("rustc 1.98.0 ") and re.fullmatch(r"cargo 1\.98\.0(?: .*)?",cargo_version) is not None,"wrong exact installed Rust/Cargo version/host")
    return {"rustupHome":str(home),"cargo":str(cargo),"rustc":str(rustc),"sysroot":str(sysroot),"release":"1.98.0","host":host,"cargoVersion":cargo_version}
def discover_mac_toolchain(original):
    # Rustup was installed by the exact hosted workflow step before this
    # recovery. Query its real home and binaries before changing HOME. Do
    # not infer the installed toolchain from a cache directory.
    need(sys.platform=="darwin" and host_platform.machine().lower() in ("x86_64","amd64"),"wrong exact Mac Intel recovery host")
    query_env={k:v for k,v in original.items() if k in ("PATH","HOME","USERPROFILE","RUSTUP_HOME","CARGO_HOME","LANG","LC_ALL","TZ","TMPDIR","SystemRoot","SYSTEMROOT")}
    rustup=shutil.which("rustup",path=query_env.get("PATH"));need(rustup is not None,"installed hosted rustup missing")
    rustup=P(rustup).resolve(strict=True);need(rustup.is_file(),"installed hosted rustup missing")
    home=tool_query([rustup,"show","home"],query_env)
    cargo=tool_query([rustup,"which","--toolchain","1.98.0","cargo"],query_env)
    rustc=tool_query([rustup,"which","--toolchain","1.98.0","rustc"],query_env)
    # Refuse arbitrary executable returned by an unexpected toolchain layout
    # before executing the reported tools themselves.
    expected=P(home)/"toolchains/1.98.0-x86_64-apple-darwin"
    need(P(cargo)==expected/"bin/cargo" and P(rustc)==expected/"bin/rustc" and all(P(x).is_file() and not P(x).is_symlink() and P(x).resolve(strict=True)==P(x) for x in (cargo,rustc)),"wrong exact installed Rust tool paths")
    return validate_discovery(home,cargo,rustc,tool_query([rustc,"--print","sysroot"],query_env),tool_query([rustc,"-vV"],query_env),tool_query([cargo,"--version"],query_env),"x86_64-apple-darwin")
def cargo_cache(private,original):
    # CARGO_HOME is a registry/git dependency cache, not the Rustup
    # toolchain. Fresh hosted Mac images may legitimately have no .cargo.
    candidate=P(original.get("CARGO_HOME") or (P(original["HOME"])/".cargo"))
    if candidate.is_absolute() and candidate.is_dir() and not candidate.is_symlink() and not any((candidate/n).exists() for n in ("credentials","credentials.toml","config","config.toml")):
        return candidate.resolve(strict=True),"existing-hosted-cache"
    fresh=private/"cargo-cache";fresh.mkdir(mode=0o700)
    return fresh.resolve(strict=True),"fresh-private-cache"
def build_env(private,proof,reuse_cache=None):
    original=dict(os.environ)
    if sys.platform!="darwin":
        # Preserve the already proven original Windows/Linux Rustup route.
        # Both actual Worker compiles and the Windows native compile reached
        # Rust successfully; only Mac lacked a Cargo cache directory.
        env=private_env(private);home=P(original.get("USERPROFILE") or original["HOME"])
        rustup=P(original.get("RUSTUP_HOME") or (home/".rustup")).resolve();need(rustup.is_dir(),"missing exact installed Rustup home")
        cache,kind=cargo_cache(private,{**original,"HOME":str(home)})
        env.update({"CARGO_HOME":str(cache),"RUSTUP_HOME":str(rustup),"RUSTUP_TOOLCHAIN":"1.98.0","CARGO_INCREMENTAL":"0","CARGO_PROFILE_DEV_DEBUG":"0","CARGO_TERM_COLOR":"never"})
        for key in ("INCLUDE","LIB","LIBPATH","VCINSTALLDIR","VCToolsInstallDir","VSINSTALLDIR","WindowsSdkDir","WindowsSDKVersion","WindowsSdkVerBinPath","UniversalCRTSdkDir","UCRTVersion","SystemDrive","SYSTEMDRIVE","ProgramData","PROGRAMDATA","ProgramFiles","ProgramFiles(x86)","ProgramW6432","PKG_CONFIG_PATH","PKG_CONFIG_LIBDIR"):
            if key in original:env[key]=original[key]
        host="x86_64-pc-windows-msvc" if sys.platform=="win32" else "x86_64-unknown-linux-gnu"
        version=tool_query(["rustc","+1.98.0","-vV"],env);cargo_version=tool_query(["cargo","+1.98.0","--version"],env)
        need(version.startswith("rustc 1.98.0 ") and dict(re.findall(r"(?m)^(release|host): ([^\r\n]+)$",version))=={"release":"1.98.0","host":host} and re.fullmatch(r"cargo 1\.98\.0(?: .*)?",cargo_version) is not None,"wrong previously verified hosted Rust toolchain")
        write(proof,{"release":"1.98.0","host":host,"cargoVersion":cargo_version,"cargoCacheKind":kind,"privateHome":True,"productBuild":False})
        return env,["cargo","+1.98.0"]
    tool=discover_mac_toolchain(original)
    if reuse_cache is not None:original["CARGO_HOME"]=reuse_cache
    env=private_env(private);cache,kind=cargo_cache(private,original)
    if reuse_cache is not None:
        need(str(cache)==reuse_cache,"same-job standalone Cargo cache no longer exact");kind="same-job-cache"
    env.update({"CARGO_HOME":str(cache),"RUSTUP_HOME":tool["rustupHome"],"RUSTC":tool["rustc"],"RUSTUP_TOOLCHAIN":"1.98.0","CARGO_INCREMENTAL":"0","CARGO_PROFILE_DEV_DEBUG":"0","CARGO_TERM_COLOR":"never"})
    env["PATH"]=str(P(tool["cargo"]).parent)+os.pathsep+env["PATH"]
    for key in ("PKG_CONFIG_PATH","PKG_CONFIG_LIBDIR","SDKROOT","DEVELOPER_DIR"):
        if key in original:env[key]=original[key]
    need(env["HOME"]==str(private/"home") and env["USERPROFILE"]==str(private/"home") and P(env["HOME"]).is_dir(),"private build HOME not preserved")
    # Verify the actual exact direct tool binaries under the final private
    # HOME, not merely under the discovery environment.
    need(tool_query([tool["cargo"],"--version"],env)==tool["cargoVersion"] and tool_query([tool["rustc"],"--print","sysroot"],env)==tool["sysroot"],"private HOME changed pinned toolchain identity")
    write(proof,{"release":tool["release"],"host":tool["host"],"cargoVersion":tool["cargoVersion"],"cargoSha256":file_sha(P(tool["cargo"])),"rustcSha256":file_sha(P(tool["rustc"])),"cargoCacheKind":kind,"privateHome":True,"productBuild":False})
    return env,[tool["cargo"]]
def execute(args,out,err,env=None,timeout=3600):
    # Evidence file creation is exclusive, one run only. No shell expansion.
    with out.open("xb") as a,err.open("xb") as b:
        proc=subprocess.run([str(x) for x in args],cwd=ROOT,env=env,stdout=a,stderr=b,timeout=timeout,check=False)
    need(out.stat().st_size<=MAX_LOG and err.stat().st_size<=MAX_LOG,"bounded test log exceeded")
    return proc.returncode
def cargo_image(proof):
    target=(ROOT/"src-tauri"/"target").resolve()
    private=proof.parent/"private-plugin-native-build";private.mkdir(mode=0o700)
    env,cargo=build_env(private,proof/"native-toolchain-discovery.json");env["CARGO_TARGET_DIR"]=str(target)
    args=[*cargo,"test","--locked","--manifest-path","src-tauri/Cargo.toml","--lib","--no-run","--jobs","2","--message-format=json"]
    need(not any(k in env for k in ("GITDESKTOP_FORK_STABLE","TAURI_CONFIG","GE_NATIVE_HARNESS_SYNTHETIC_CHILD","GE_INTERNAL_CONFINEMENT_FIXTURE_MODE","GE_INTERNAL_CONFINEMENT_PROBE_CHILD","GE_INTERNAL_PIDFD_FIXED_CHILD","GE_FIXTURE_PEER_SHA256")),"unexpected product/child authority")
    out=proof/"cargo-build.jsonl";err=proof/"cargo-build.stderr"
    code=execute(args,out,err,env,timeout=5000)
    need(code==0,"exact libtest compile failed; see cargo messages")
    artifacts=[];finished=[]
    for line in out.read_text(encoding="utf-8").splitlines():
        if not line.strip():continue
        row=json.loads(line)
        if row.get("reason")=="build-finished":finished.append(row.get("success"))
        if row.get("reason")=="compiler-artifact" and row.get("target",{}).get("name")=="gitdesktop_lib" and row.get("profile",{}).get("test") is True and row.get("executable"):
            artifacts.append(P(row["executable"]))
    need(finished==[True] and len(artifacts)==1,"ambiguous exact compiled libtest image")
    exe=artifacts[0]
    need(exe.resolve(strict=True)==exe and exe.is_file() and not exe.is_symlink() and target in exe.parents and exe.parent.name=="deps" and exe.name.startswith("gitdesktop_lib-"),"unexpected test executable identity")
    return exe
def review_static_names():
    # Actual compiled roster controls effective platform cfg. Every selected
    # suffix must be present in a reviewed test annotation in the exact source.
    names=set()
    for path in [*(ROOT/"src-tauri/src/extensions").rglob("*.rs"),ROOT/"src-tauri/src/diagnostics.rs",ROOT/"src-tauri/src/agent_progress.rs",*(ROOT/"src-tauri/src"/x for x in ("agent.rs","agent_control.rs","codex_live.rs","state.rs","git/status.rs"))]:
        s=path.read_text(encoding="utf-8")
        names.update(re.findall(r"(?m)^\s*#\[(?:tokio::)?test(?:\([^\]]*\))?\]\s*(?:#\[[^\]]+\]\s*)*(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(",s))
    return names
def list_roster(text):
    names=[]
    for line in text.splitlines():
        if not line.strip():continue
        m=re.fullmatch(r"([A-Za-z0-9_]+(?:::[A-Za-z0-9_]+)*): test",line)
        if m:names.append(m.group(1));continue
        if re.fullmatch(r"\d+ tests?, \d+ benchmarks?",line):continue
        if line.endswith(": benchmark"):continue
        raise ValueError("unexpected libtest listing syntax")
    need(names and len(names)==len(set(names)),"empty or duplicate compiled libtest roster")
    return names
def select(plan,names,platform,static):
    selected=[x for x in names if (any(x.startswith(p) for p in plan["testPrefixes"]) or x in plan.get("exactExtraTests",[])) and x not in plan["helperOnly"]]
    need(selected and all(any(n.startswith(prefix) for n in selected) for prefix in plan["testPrefixes"]) and all(n.rsplit("::",1)[-1] in static for n in selected),"unreviewed compiled test identity")
    required=plan["mustRunCommon"]+plan[{"linux":"mustRunLinux","windows":"mustRunWindows","macos-intel":"mustRunMacosIntel"}[platform]]
    need(len(required)==len(set(required)) and all(sum(n.endswith("::"+s) for n in selected)==1 for s in required),"mandatory integrated native test missing or ambiguous")
    need(not (set(selected)&set(plan["helperOnly"])),"child-only no-op test escaped")
    if "priorSelected" in plan:
        need(set(plan["priorSelected"][platform])<=set(selected),"prior actual native roster lost a test")
        expected=plan["newTestMandatory"]["common"]+plan["newTestMandatory"][platform]
        need(all(sum(n.endswith("::"+x) for n in selected)==1 for x in expected),"new authored native test missing or ambiguous")
    return selected
def parse_results(text,expected,special=False):
    summary=re.findall(r"(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$",text)
    need(len(summary)==1,"missing or duplicate native libtest summary")
    outcome,p,f,i,m,filtered=summary[0]
    rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)(?:,.*)?$",text)
    if special:
        need(len(expected)==1 and re.search(r"(?m)^test "+re.escape(expected[0])+r" \.\.\.",text) is not None,"missing exact special fixture result")
    else:
        need(len(rows)==len(expected) and {n for n,_ in rows}==set(expected) and len({n for n,_ in rows})==len(rows),"actual native test roster differs")
        need(all(result=="ok" for _,result in rows),"one or more native tests failed/skipped")
    need(outcome=="ok" and int(p)==len(expected) and int(f)==int(i)==int(m)==0,"native result not all exact tests passed")
    return {"passed":int(p),"failed":int(f),"ignored":int(i),"filtered":int(filtered)}
def chunks(names,limit=24000):
    # Windows process command-line limit is 32k UTF-16 units. These full
    # ASCII test names remain exact; groups reuse the SAME compiled image.
    buf=[];size=0
    for n in names:
        need(re.fullmatch(r"[A-Za-z0-9_:]+",n),"invalid test name")
        if buf and size+len(n)+1>limit:yield buf;buf=[];size=0
        buf.append(n);size+=len(n)+1
    if buf:yield buf
def native(platform,proof):
    plan=json.loads(PLAN.read_text());need(platform in plan["nativePlatforms"],"wrong native platform")
    proof.mkdir(mode=0o700)
    private=proof.parent/("private-plugin-native-"+platform);private.mkdir(mode=0o700)
    env=private_env(private)
    exe=cargo_image(proof);digest=file_sha(exe)
    write(proof/"native-image.json",{"name":exe.name,"bytes":exe.stat().st_size,"sha256":digest,"scope":"compiled libtest only","applicationPackage":False})
    listing=proof/"native-listed.txt";need(execute([exe,"--list","--format","terse"],listing,proof/"native-listed.stderr",env,timeout=40)==0,"native libtest list failed")
    names=list_roster(listing.read_text(encoding="utf-8"));selected=select(plan,names,platform,review_static_names())
    write(proof/"native-roster.json",{"platform":platform,"compiledTotal":len(names),"selected":selected,"excludedHelperEntries":[n for n in names if n in plan["helperOnly"]],"actualApplicationLaunch":False,"installedWorkerLaunch":False,"externalProvider":False})
    special_name="extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps"
    probe_name="extensions::confinement_probe::linux::tests::actual_query_preserves_current_thread_security_observation"
    special=[x for x in selected if x in {special_name,probe_name}]
    ordinary=[x for x in selected if x not in special]
    groups=[];failures=[];capability=None
    for idx,group in enumerate([*chunks(ordinary),*([x] for x in special)],1):
        is_special=len(group)==1 and group[0] in special
        out=proof/("native-tests-%02d.log"%idx);err=proof/("native-tests-%02d.stderr"%idx)
        args=[exe,"--exact","--test-threads=1",*(["--nocapture"] if is_special else []),*group]
        need(file_sha(exe)==digest,"compiled native libtest image changed before execution")
        try:
            code=execute(args,out,err,env,timeout=1000);text=out.read_text(encoding="utf-8")
            receipt=parse_results(text,group,is_special);need(code==0,"native libtest exit failed")
            if group==[special_name]:
                applied=text.count("GE_CONFINEMENT_FIXTURE_APPLIED landlock_tsync=true seccomp_tsync=true")==1 and "exact_child_killed_reaped=true; production_sandbox=false" in text
                blocked=text.count("GE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false")==1
                need(applied!=blocked,"ambiguous synthetic confinement capability receipt")
                capability="synthetic-only" if applied else "unavailable"
            if group==[probe_name]:need(text.count("CONFINEMENT_PROBE_DENIED ")==1 and "enforcement=false" in text,"missing actual fail-closed capability observation")
            groups.append({"testNames":group,"receipt":receipt,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
        except (ValueError,subprocess.TimeoutExpired) as exc:
            failures.append({"testNames":group,"error":str(exc)})
    need(file_sha(exe)==digest,"compiled native test image changed")
    write(proof/"native-result.json",{"platform":platform,"sourceSha":os.environ["GITHUB_SHA"],"selectedCount":len(selected),"passedCount":sum(r["receipt"]["passed"] for r in groups),"groups":groups,"failures":failures,"syntheticConfinement":capability,"installedWorkerLaunch":False,"providerLaunch":False,"appPackage":False,"productionCapabilityAdmitted":False})
    need(not failures and sum(r["receipt"]["passed"] for r in groups)==len(selected),"native compiled-test run has failures or missing executed tests")
def kernel_abi():
    need(sys.platform=="linux" and host_platform.machine().lower() in ("x86_64","amd64","aarch64","arm64"),"wrong actual Linux kernel runner")
    libc=ctypes.CDLL(None,use_errno=True);call=libc.syscall;call.restype=ctypes.c_long
    ctypes.set_errno(0)
    abi=call(ctypes.c_long(444),ctypes.c_void_p(),ctypes.c_size_t(0),ctypes.c_uint(1))
    return {"actualLandlockAbi":int(abi),"queryErrno":ctypes.get_errno() if abi<0 else 0,"requiredAbi":6}
def parse_kernel(text,name,abi):
    # The actual ignored test launches one exact same-image child with
    # --ignored; BOTH parent and child report a single successful test.
    summaries=re.findall(r"(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$",text)
    matches=re.findall(r"(?m)^test "+re.escape(name)+r" \.\.\.",text)
    need(abi["actualLandlockAbi"]>=6 and len(summaries)==2 and all(x[:5]==("ok","1","0","0","0") for x in summaries) and len(matches)==2,"actual Linux kernel bootstrap unavailable or nested test receipt failed")
    return {"passed":1,"childActualPassed":1,"actualLandlockAbi":abi["actualLandlockAbi"],"ignoredByDefault":True,"explicitIgnoredInvocation":True,"productionAuthority":False}
def mac_xpc(proof,plan,cargo_cache_path):
    script=ROOT/plan["workerMacXpcScript"];need(script.is_file() and not script.is_symlink() and script.resolve(strict=True)==script,"wrong exact Mac XPC compile-check source")
    # Exact existing helper script owns its fresh scratch target and compiles
    # the distinct release staticlib for clang ABI linking; never launch or
    # sign the linked helper. Generic Mac libtest excludes its one FFI case.
    build=proof.parent/"private-plugin-worker-xpc-build";build.mkdir(mode=0o700)
    env,cargo=build_env(build,proof/"macos-xpc-toolchain-discovery.json",cargo_cache_path);env.update({k:os.environ[k] for k in ("GITHUB_ACTIONS","RUNNER_ENVIRONMENT","RUNNER_TEMP")})
    need(shutil.which("cargo",path=env["PATH"])==cargo[0],"exact XPC cargo path differs")
    env["CARGO_BUILD_JOBS"]="2";env.pop("CARGO_PROFILE_DEV_DEBUG",None)
    out=proof/"macos-xpc-build-check.log";err=proof/"macos-xpc-build-check.stderr"
    code=execute(["/bin/bash",script],out,err,env,timeout=5000)
    raw=out.read_text(encoding="utf-8")
    receipt=parse_results(raw,[plan["workerMacXpcTest"]])
    need(code==0 and raw.count("macOS Worker XPC source/ABI link checks completed (synthetic only; no launch/signing/physical claim)")==1,"actual Mac source/ABI link check failed")
    return {"testNames":[plan["workerMacXpcTest"]],"receipt":receipt,"scriptSha256":file_sha(script),"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err),"releaseStaticLibraryAndUnsignedHelperLinked":True,"installedOrLaunched":False,"productionAuthority":False}
def empty_worker_listing(text,target,platform):
    empty=not text.strip() or re.fullmatch(r"\s*0 tests, 0 benchmarks\s*",text) is not None
    if not empty:return False
    # Rust terse listing emits zero bytes for a zero-test binary. The exact
    # standalone main target has only a Linux-cfg bootstrap test module;
    # on Mac/Windows the compiled main libtest has no applicable tests.
    need(target=="ge-plugin-host" and platform in ("windows","macos-intel"),"unexpected empty standalone Worker test target")
    main=(ROOT/"plugin-host/src/main.rs").read_text()
    need(re.search(r'#\[cfg\(target_os="linux"\)\]\s*#\[allow\(unsafe_code\)\]\s*mod linux_bootstrap;',main) and not re.search(r'#\[(?:tokio::)?test',main),"source does not prove platform-empty Worker main target")
    return True
def worker(platform,proof):
    plan=json.loads(PLAN.read_text());need(plan["runWorkerSynthetic"] is True and platform in plan["workerPlatforms"],"standalone synthetic worker tests not authorized")
    proof.mkdir(mode=0o700)
    private=proof.parent/"private-plugin-worker";private.mkdir(mode=0o700);env=private_env(private)
    target=(ROOT/"plugin-host"/"target").resolve()
    private_build=proof.parent/"private-plugin-worker-build";private_build.mkdir(mode=0o700)
    cargo_env,cargo=build_env(private_build,proof/"worker-toolchain-discovery.json");cargo_env["CARGO_TARGET_DIR"]=str(target)
    args=[*cargo,"test","--locked","--manifest-path","plugin-host/Cargo.toml","--tests","--no-run","--jobs","2","--message-format=json"]
    out=proof/"worker-build.jsonl";err=proof/"worker-build.stderr"
    need(execute(args,out,err,cargo_env,timeout=5000)==0,"standalone synthetic Worker test compile failed")
    tests=[];runtime=[];finished=[]
    for line in out.read_text(encoding="utf-8").splitlines():
        if not line.strip():continue
        j=json.loads(line)
        if j.get("reason")=="build-finished":finished.append(j.get("success"))
        if j.get("reason")!="compiler-artifact" or not j.get("executable"):continue
        name=j.get("target",{}).get("name","");exe=P(j["executable"])
        need(exe.resolve(strict=True)==exe and exe.is_file() and not exe.is_symlink() and target in exe.parents,"wrong exact Worker compiled executable path")
        if j.get("profile",{}).get("test") is True:tests.append((name,exe))
        elif name=="ge-plugin-host":runtime.append(exe)
    need(finished==[True] and len(runtime)==1 and len(tests)>=2 and len({p for _,p in tests})==len(tests),"wrong actual standalone Worker test/runtime image roster")
    worker_exe=runtime[0];worker_sha=file_sha(worker_exe);receipts=[];failures=[];all_names=[];kernel_seen=0;xpc_seen=0;empty_targets=[]
    kernel=plan["workerKernelIgnored"];xpc=plan["workerMacXpcTest"]
    for idx,(target_name,exe) in enumerate(tests,1):
        pre=file_sha(exe);listing=proof/("worker-%02d-list.txt"%idx)
        need(execute([exe,"--list","--format","terse"],listing,proof/("worker-%02d-list.stderr"%idx),env,timeout=40)==0,"standalone Worker libtest list failed")
        text=listing.read_text(encoding="utf-8")
        if empty_worker_listing(text,target_name,platform):
            empty_targets.append({"target":target_name,"testImageSha256":pre,"listingSha256":file_sha(listing),"sourceCfgProved":True});continue
        names=list_roster(text);all_names.extend(names)
        if kernel in names:kernel_seen+=1
        if xpc in names:xpc_seen+=1
        need((kernel not in names or platform=="linux") and (xpc not in names or platform=="macos-intel"),"foreign platform Worker test")
        ordinary=[n for n in names if n not in (kernel,xpc)]
        if ordinary:
            out=proof/("worker-%02d-tests.log"%idx);err=proof/("worker-%02d-tests.stderr"%idx)
            try:
                code=execute([exe,"--exact","--test-threads=1",*ordinary],out,err,env,timeout=1000)
                receipt=parse_results(out.read_text(encoding="utf-8"),ordinary);need(code==0,"Worker synthetic libtest exit failed")
                receipts.append({"target":target_name,"testNames":ordinary,"receipt":receipt,"testImageSha256":pre,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
            except (ValueError,subprocess.TimeoutExpired) as exc:failures.append({"target":target_name,"testNames":ordinary,"error":str(exc)})
        if kernel in names:
            out=proof/"linux-kernel-bootstrap.log";err=proof/"linux-kernel-bootstrap.stderr";abi=kernel_abi();write(proof/"linux-kernel-capability.json",abi)
            try:
                code=execute([exe,"--exact",kernel,"--ignored","--nocapture","--test-threads=1"],out,err,env,timeout=180)
                receipt=parse_kernel(out.read_text(encoding="utf-8"),kernel,abi);need(code==0,"actual ignored kernel bootstrap failed")
                receipts.append({"target":target_name,"testNames":[kernel],"receipt":receipt,"testImageSha256":pre,"stdoutSha256":file_sha(out),"stderrSha256":file_sha(err)})
            except (ValueError,subprocess.TimeoutExpired) as exc:failures.append({"target":target_name,"testNames":[kernel],"error":str(exc),"actualKernel":abi})
        need(file_sha(exe)==pre and file_sha(worker_exe)==worker_sha,"standalone synthetic test/worker bytes changed")
    need(kernel_seen==(1 if platform=="linux" else 0) and xpc_seen==(1 if platform=="macos-intel" else 0) and len(empty_targets)==(0 if platform=="linux" else 1),"missing exact required platform-specific Worker roster")
    if platform=="macos-intel":
        try:receipts.append(mac_xpc(proof,plan,cargo_env["CARGO_HOME"]))
        except (ValueError,subprocess.TimeoutExpired) as exc:failures.append({"testNames":[xpc],"error":str(exc)})
    seen=[n for g in receipts for n in g["testNames"]]
    need(len(set(all_names))==len(all_names) and len(set(seen))==len(seen),"duplicate actual standalone Worker test identity")
    if not any("real_component_echo_executes_exact_input_and_abi" in row["testNames"] for row in receipts):
        failures.append({"error":"actual synthetic host integration roster absent"})
    write(proof/"worker-result.json",{"sourceSha":os.environ["GITHUB_SHA"],"platform":platform,"actualStandaloneWorkerSha256":worker_sha,"groups":receipts,"compiledTestNames":all_names,"emptyPlatformTargets":empty_targets,"passedCount":len(seen),"failures":failures,"scope":"synthetic local Worker lib/integration tests and platform-specific kernel/ABI checks only","installedWorkerLaunch":False,"providerLaunch":False,"productionCapabilityAdmitted":False})
    need(not failures and set(seen)==set(all_names),"standalone synthetic Worker tests failed or incomplete")
def frontend_receipt(plan,proof):
    component=json.loads((proof/"component-tests.json").read_text())
    need(component.get("success") is True and component["numTotalTests"]==component["numPassedTests"]>=6009 and component["numTotalTestSuites"]==component["numPassedTestSuites"]>=1274 and all(component[x]==0 for x in ("numFailedTests","numPendingTests","numTodoTests","numFailedTestSuites","numPendingTestSuites")),"full component test result incomplete or lost prior coverage")
    need(all(x.get("status")=="passed" and isinstance(x.get("assertionResults"),list) and x["assertionResults"] for x in component["testResults"]),"failed or empty frontend test file")
    names=[P(x["name"]).as_posix() for x in component["testResults"]]
    need(len(names)==len(set(names)) and all(sum(n.endswith("/"+f) for n in names)==1 for f in plan["changedFrontendTests"]),"authored frontend test file absent or ambiguous")
    def tap(path,minimum):
        text=path.read_text()
        summary={k:int(v) for k,v in re.findall(r"(?m)^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$",text)}
        need(set(summary)=={"tests","pass","fail","cancelled","skipped","todo"} and summary["tests"]==summary["pass"]>=minimum and all(summary[k]==0 for k in ("fail","cancelled","skipped","todo")),"incomplete SDK/packaging TAP tests")
        return summary["tests"]
    sdk=tap(proof/"sdk-tests.log",102);config=tap(proof/"packaging-config-tests.log",plan["packagingExpected"]["nodeConfig"])
    pol=(proof/"packaging-policy-tests.log").read_text()
    counts=[int(x) for x in re.findall(r"(?m)^Ran (\d+) tests? in ",pol)]
    need(counts==plan["packagingExpected"]["pythonPolicy"] and len(re.findall(r"(?m)^OK$",pol))==3,"missing packaging policy suites or skipped tests")
    exits=json.loads((proof/"actual-exits.json").read_text())
    need(set(exits)=={"sdkExit","componentExit","appTypeExit","testTypeExit","sdkTypeExit","packagingConfigExit","packagingPolicyExit"} and all(x==0 for x in exits.values()),"frontend and packaging actual exit failure")
    return {"componentPassed":component["numPassedTests"],"componentSuitesPassed":component["numPassedTestSuites"],"sdkPassed":sdk,"packagingConfigPassed":config,"packagingPolicyPassed":sum(counts),"changedFrontendTests":plan["changedFrontendTests"],"actualExits":exits,"applicationPackage":False,"providerLaunch":False}
def main():
    if sys.argv[1:2]==["native"]:
        need(len(sys.argv)==4,"exact native runner invocation required")
        native(sys.argv[2],P(sys.argv[3]).resolve())
    elif sys.argv[1:2]==["frontend"] and len(sys.argv)==3:
        proof=P(sys.argv[2]).resolve(strict=True)
        write(proof/"frontend-result.json",frontend_receipt(json.loads(PLAN.read_text()),proof))
    else:
        raise ValueError("standalone Worker tests are not authorized in current software source lane")
if __name__=="__main__":main()
