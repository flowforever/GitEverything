"""Native GNU-hosted musl Worker release build; no dynamic fallback or execution."""
import hashlib
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

PARSER="src-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs"
PARSER_SHA="9f97aae6bced0d56b3894e0e1131ec40417da7af66f7a4008e9631f60cf14bd9"
SHIM="plugin-host/ci/preview_worker_static_elf.rs"
MAX=256*1024*1024
# 64K maximum-page layout allows independently testing all supported kernel
# page sizes; the actual existing app parser remains the acceptance gate.
FLAGS=("-C","target-feature=+crt-static","-C","relocation-model=static","-C","linker=/usr/bin/musl-gcc",
       "-C","link-arg=-static","-C","link-arg=-no-pie","-C","link-arg=-Wl,-z,separate-code",
       "-C","link-arg=-Wl,-z,relro","-C","link-arg=-Wl,-z,now","-C","link-arg=-Wl,-z,noexecstack",
       "-C","link-arg=-Wl,-z,max-page-size=65536","-C","link-arg=-Wl,-z,common-page-size=65536")
def need(ok,msg):
    if not ok: raise ValueError(msg)
def sha(path):
    with path.open("rb") as stream:return hashlib.file_digest(stream,"sha256").hexdigest()
def targets(arch):
    need(arch in ("x86_64","aarch64"),"unsupported exact Linux worker architecture")
    return arch+"-unknown-linux-gnu",arch+"-unknown-linux-musl"
def check_env(env):
    forbidden=("RUSTFLAGS","CARGO_ENCODED_RUSTFLAGS","RUSTC","RUSTC_WRAPPER","RUSTC_WORKSPACE_WRAPPER","CARGO_BUILD_TARGET","CARGO_TARGET_DIR",
               "CC","CXX","AR","CFLAGS","CPPFLAGS","LDFLAGS","LD_PRELOAD","LD_LIBRARY_PATH","LD_AUDIT","RUSTC_BOOTSTRAP")
    need(not any(env.get(k) for k in forbidden) and not any(v for k,v in env.items() if k.startswith(("CARGO_TARGET_","CARGO_PROFILE_","CC_","CXX_","AR_","CFLAGS_","RUSTFLAGS_"))),"ambient Linux worker compiler/link override")
def run(args,root,env,**kw):
    out=subprocess.run([str(x) for x in args],cwd=root,env=env,check=True,capture_output=True,text=True,timeout=7200,**kw)
    return out.stdout.strip()
def compile_inspector(root,output,env):
    shim=output/"static-elf-inspector"
    try:
        run(["rustc","+1.98.0","--edition=2024",root/SHIM,"-o",shim],root,env)
    except subprocess.CalledProcessError as e:
        # Reveal bounded rustc error categories/messages, not full environment,
        # source snippets, paths, credentials or arbitrary stderr.
        errs=[]
        for line in (e.stderr or "").splitlines():
            if re.fullmatch(r"error(?:\[E[0-9]{4}\])?: [A-Za-z0-9_ .,:;`'()<>+&*?=^|!\-]{1,200}",line):errs.append(line)
            if len(errs)==8:break
        print("STATIC_INSPECTOR_COMPILE_FAILED exit="+str(e.returncode)+" categories="+str(len(errs)),file=sys.stderr)
        for line in errs:print(line,file=sys.stderr)
        raise
    need(shim.is_file() and not shim.is_symlink() and shim.stat().st_mode&0o111,"missing exact compiled static inspector")
    return shim

def held(path,shim,arch,page,root,env):
    path=Path(path);need(path.is_absolute() and path.resolve(strict=True)==path,"foreign static candidate path")
    before=path.lstat();fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    def identity(r):return (r.st_dev,r.st_ino,r.st_mode,r.st_nlink,r.st_size,r.st_mtime_ns,r.st_ctime_ns)
    def digest():
        os.lseek(fd,0,os.SEEK_SET);h=hashlib.sha256();remaining=before.st_size
        while remaining:
            b=os.read(fd,min(remaining,1024*1024));need(bool(b),"static candidate truncated");remaining-=len(b);h.update(b)
        need(os.read(fd,1)==b"","static candidate grew");return h.hexdigest()
    try:
        need(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and 64<=before.st_size<=MAX and before.st_mode&0o111 and identity(before)==identity(os.fstat(fd)),"wrong static candidate")
        h=digest();result=run([shim,fd,before.st_size,arch,page],root,env,pass_fds=(fd,))
        need(result=="strict-existing-static-elf-layout-ok","strict parser did not affirm exact layout")
        need(digest()==h and identity(os.fstat(fd))==identity(before)==identity(path.lstat()),"static candidate changed")
        return {"sha256":h,"bytes":before.st_size,"pageSize":page,"strictStaticElfLayout":True}
    finally:os.close(fd)
def build(root,output,arch):
    root=Path(root);output=Path(output);env=dict(os.environ);check_env(env)
    host,target=targets(arch)
    need(sys.platform=="linux" and os.uname().machine==arch,"not exact native Linux runner")
    need(sha(root/PARSER)==PARSER_SHA,"unexpected app static ELF parser bytes")
    rust=run(["rustc","+1.98.0","-Vv"],root,env)
    need("release: 1.98.0" in rust.splitlines() and ("host: "+host) in rust.splitlines(),"wrong native GNU Rust host")
    need(target in run(["rustup","target","list","--toolchain","1.98.0","--installed"],root,env).splitlines(),"exact musl std missing")
    linker=Path("/usr/bin/musl-gcc");real=linker.resolve(strict=True);need(real.is_file() and real.is_relative_to("/usr"),"unexpected system musl linker")
    linker_report=run([linker,"--version"],root,env);need(0<len(linker_report)<8192,"missing compiler provenance")
    rustc=Path(run(["rustup","which","--toolchain","1.98.0","rustc"],root,env)).resolve(strict=True)
    stdroot=Path(run(["rustc","+1.98.0","--print","target-libdir","--target",target],root,env)).resolve(strict=True)
    libs=sorted(stdroot.glob("libstd-*.rlib"));need(len(libs)==1 and libs[0].is_file(),"exact static musl std roster missing")
    tools={key:sha(Path(path).resolve(strict=True)) for key,path in (("gcc","/usr/bin/gcc"),("ld","/usr/bin/ld"),("ar","/usr/bin/ar"))}

    package_report=run(["/usr/bin/dpkg-query","-W","-f=${Package}=${Version} ${Architecture}\\n","musl","musl-dev","musl-tools","gcc","binutils"],root,env)
    need(all(re.fullmatch(r"[a-z0-9-]+=[^\s]+ [a-z0-9]+",line) for line in package_report.splitlines()) and len(package_report.splitlines())==5,"incomplete exact linker package provenance")
    graph=run(["cargo","+1.98.0","tree","--locked","--manifest-path","plugin-host/Cargo.toml","--target",target,"--edges","normal"],root,env)
    need("wasmtime v52.0.1" in graph and "wasmtime-wasi" not in graph,"unexpected runtime graph")
    cc_key="CC_"+target.replace("-","_");ar_key="AR_"+target.replace("-","_")
    shim=compile_inspector(root,output,env)
    import preview_worker_linker_layout as layout
    script,layout_proof=layout.preflight(root,output,arch,env,shim,rust,package_report)
    flags=FLAGS+("-C","link-arg=-Wl,-T,"+str(script))
    fixed_env={"CARGO_ENCODED_RUSTFLAGS":"\x1f".join(flags),cc_key:"/usr/bin/musl-gcc",ar_key:"/usr/bin/ar"}
    cargo_env=dict(env,**fixed_env)
    argv=["cargo","+1.98.0","build","--locked","--release","--manifest-path","plugin-host/Cargo.toml","--target",target,"--target-dir",str(output/"cargo-target"),"--bin","ge-plugin-host","--jobs","2"]
    # Qualify the tiny unchanged-parser adapter before the expensive Worker build.
    run(argv,root,cargo_env)
    exe=output/"cargo-target"/target/"release/ge-plugin-host"
    # Cargo can give the exact output its standard second hardlink. The
    # caller holds/copies it to an exclusive single-link staged file, then
    # runs the strict unchanged parser on that fresh verified copy.
    return exe,rust,graph,{"schemaVersion":1,"host":host,"target":target,"parserSha256":PARSER_SHA,
        "shimSha256":sha(root/SHIM),"inspectorBinarySha256":sha(shim),"rustcSha256":sha(rustc),"muslStdSha256":sha(libs[0]),"systemToolSha256":tools,"compilerEnvironment":fixed_env,
        "linkerSha256":sha(real),"linkerVersion":linker_report,"linkerPackageVersions":package_report,
        "argv":[("<owned-stage-target>" if x==str(output/"cargo-target") else x) for x in argv],"rustflags":list(flags),"linkerLayout":layout_proof,
        "strictStaticElfLayout":True,"executionAuthorized":False,"deploymentAuthenticated":False}
