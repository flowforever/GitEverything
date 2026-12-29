#!/usr/bin/env python3
"""Linux-only, no-app, unsigned static Worker candidate recipe. Inactive by default.
Never launch Worker, install plugin, generate trust, sign, or admit a release.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import tomllib
import urllib.request
from standalone_static_worker_scope import guard_activation, validate_hosted_environment

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "91a91212eda85298bbeefa65e2b8047c587264b1"
TREE = "a75d74bd3d71157ea4ce982f3e12ddc671759b51"
LOCK = "a1298f15c08922baa356f32d5a9558fec2982647463aa1bbd82e370e90c7e9d5"
MANIFEST = "3ea9ff46fa51363d4cff72d988e4e098ad5d4fd16d38a3e1a10dc6888e8eeb5f"
PARSER = "src-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs"
PARSER_SHA = "9f97aae6bced0d56b3894e0e1131ec40417da7af66f7a4008e9631f60cf14bd9"
SHIM = "plugin-host/ci/standalone-static-elf-shim.rs"
HOST = "x86_64-unknown-linux-gnu"
TARGET = "x86_64-unknown-linux-musl"
RUST = "1.98.0"
DIST = "https://static.rust-lang.org/dist/"
TRIPLE = "1.98.0-" + HOST
BRANCH = "refs/heads/test/plugin-worker-static-closure"
MUSL_GCC = "/usr/bin/musl-gcc"
GNU_GCC = "/usr/bin/x86_64-linux-gnu-gcc"
GNU_AR = "/usr/bin/x86_64-linux-gnu-ar"
MAX = 256 * 1024 * 1024
SHA = re.compile(r"[a-f0-9]{64}")
FILES = {
    "plugin-host/ci/standalone_static_worker.py", SHIM,
    "plugin-host/ci/standalone_static_worker.test.py",
    "plugin-host/ci/standalone-static-worker.yml",
    "plugin-host/ci/standalone-static-worker.md",
}
ACTIVE_WORKFLOW = ".github/workflows/e2e-regression.yml"
FLAGS = ["-Ctarget-feature=+crt-static", "-Crelocation-model=static",
         "-Clink-arg=-static", "-Clink-arg=-no-pie",
         "-Clink-arg=-Wl,-z,separate-code,-z,noexecstack,-z,relro,-z,now",
         # Keep RELRO; increase segment spacing rather than weaken the Core
         # parser (ordinary GNU static ELF can share a 4 KiB file page).
         "-Clink-arg=-Wl,-z,max-page-size=0x10000,-z,common-page-size=0x1000",
         "-Clink-arg=-Wl,--build-id=sha1"]
BAN = ("RUSTFLAGS", "RUSTDOCFLAGS", "RUSTC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER",
       "CARGO", "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_", "CARGO_TARGET_", "CARGO_PROFILE_",
       "CARGO_REGISTRIES_", "CARGO_SOURCE_", "RUSTUP_DIST_SERVER", "RUSTUP_UPDATE_ROOT",
       "CC", "CXX", "AR", "CFLAGS", "CPPFLAGS", "LDFLAGS", "LD_", "LIBRARY_PATH",
       "CPATH", "C_INCLUDE_PATH", "CPLUS_INCLUDE_PATH", "REALGCC", "PKG_CONFIG",
       "RUSTC_BOOTSTRAP", "SIGNING_", "TAURI_SIGNING_", "GE_WORKER_")

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)+"\n").encode()

def write_new(path, data):
    with Path(path).open("xb") as f:
        f.write(data)

def output(argv, env=None, cwd=ROOT):
    return subprocess.check_output([str(x) for x in argv], cwd=cwd, env=env, stderr=subprocess.STDOUT, timeout=120).decode().strip()

def git(*args):
    return output(["/usr/bin/git", *args],{"PATH":"/usr/bin:/bin","LC_ALL":"C","GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":"/dev/null"})

def source_identity():
    require(git("rev-parse", SOURCE+"^{tree}")==TREE, "wrong frozen source tree")
    head=git("rev-parse","HEAD")
    # This independent activation guard is fail closed and binds both the
    # exact prior inert recipe and the reviewed source/lock ancestry.
    activation=guard_activation()
    require(activation["sourceSha"]==head, "wrong activation source")
    require(not git("status","--porcelain","--untracked-files=all"), "dirty or untracked source")
    require(digest(ROOT/"plugin-host/Cargo.lock")==LOCK and (ROOT/"plugin-host/Cargo.lock").stat().st_size==34071, "wrong exact lock")
    require(digest(ROOT/"plugin-host/Cargo.toml")==MANIFEST, "wrong exact manifest")
    require(digest(ROOT/PARSER)==PARSER_SHA, "changed Core parser")
    for file in (ROOT/"plugin-host",ROOT,*ROOT.parents):
        for name in (".cargo/config",".cargo/config.toml"):
            require(not (file/name).exists(), "ambient Cargo configuration refused")
    lock=tomllib.loads((ROOT/"plugin-host/Cargo.lock").read_text())
    packages=lock["package"]
    require(lock["version"]==4 and len(packages)==138, "wrong Cargo lock graph count")
    require(sum(p.get("source")=="registry+https://github.com/rust-lang/crates.io-index" and bool(SHA.fullmatch(p.get("checksum",""))) for p in packages)==137, "unlocked or foreign dependency")
    require([p["name"] for p in packages if "source" not in p]==["ge-plugin-host"], "unexpected local dependency")
    require(any(p["name"]=="wasmtime" and p["version"]=="52.0.1" for p in packages) and not any(p["name"].startswith("wasmtime-wasi") for p in packages), "wrong Wasmtime/WASI graph")
    return {"source":SOURCE,"tree":TREE,"recipeHead":head,"recipeTree":git("rev-parse","HEAD^{tree}"),
            "lockSha256":LOCK,"lockBytes":34071,"manifestSha256":MANIFEST,"coreParserSha256":PARSER_SHA,
            "packageCount":138,"registryChecksums":137,"activation":activation}

def reject_overrides(env):
    # Runner defaults (CARGO_HOME/RUSTUP_HOME) are explicitly replaced. No
    # wrapper/compiler/flags/source replacement or signing env is inherited.
    for k in env:
        if k in ("CARGO_HOME","RUSTUP_HOME"):
            continue
        require(not any(k==p or k.startswith(p) for p in BAN), "ambient build override: "+k)

def known_host_context(env):
    require(env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and env.get("GITHUB_ACTIONS")=="true" and
            env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="Linux" and env.get("RUNNER_ARCH")=="X64" and
            env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==BRANCH and
            env.get("GE_STATIC_WORKER_PROFILE")=="unsigned-static-worker" and
            env.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+ACTIVE_WORKFLOW+"@"+BRANCH and
            env.get("GITHUB_WORKFLOW_SHA")==env.get("GITHUB_SHA")==git("rev-parse","HEAD"), "not exact hosted standalone manual route")
    require(env.get("GITHUB_RUN_ID","").isdigit() and env.get("GITHUB_RUN_ATTEMPT","").isdigit(), "missing run identity")
    event=json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
    validate_hosted_environment(env,git("rev-parse","HEAD"),event)
    require(event["repository"]["id"]==1460836179 and event["repository"]["full_name"]=="flowforever/GitEverything" and event["ref"] in (BRANCH,BRANCH.removeprefix("refs/heads/")) and event.get("inputs")=={"profile":"refactor-baseline"}, "wrong dispatch repository/ref/inputs")
    require(os.uname().machine=="x86_64" and os.sysconf("SC_PAGE_SIZE")==4096, "unsupported actual Linux host page/architecture")
    require((ROOT/ACTIVE_WORKFLOW).is_file() and guard_activation()["sourceSha"]==git("rev-parse","HEAD"),"active workflow is missing or differs from exact registered route")
    require('VERSION_ID="24.04"' in Path("/etc/os-release").read_text().splitlines(),"wrong Ubuntu release")
    reject_overrides(env)

def file_key(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)

def held(path):
    path=Path(path)
    require(path.is_absolute() and path.resolve(strict=True)==path and not path.is_symlink(), "redirected input")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        info=os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_uid==os.geteuid()
                and 0<info.st_size<=MAX and file_key(info)==file_key(path.stat()), "wrong exact regular owned image")
        return fd,file_key(info)
    except BaseException:
        os.close(fd)
        raise

def held_hash(fd,key):
    require(file_key(os.fstat(fd))==key,"held image changed before hash")
    os.lseek(fd,0,os.SEEK_SET)
    h=hashlib.sha256();n=0
    while True:
        b=os.read(fd,65536)
        if not b:break
        n+=len(b);require(n<=key[6] and n<=MAX,"image length changed")
        h.update(b)
    require(n==key[6] and file_key(os.fstat(fd))==key,"held image changed during hash")
    return {"size":n,"sha256":h.hexdigest()}

def copy_held(fd,key,stage,*,readonly=False):
    require(file_key(os.fstat(fd))==key,"source changed before stage")
    os.lseek(fd,0,os.SEEK_SET)
    copied_bytes=0
    with Path(stage).open("xb") as f:
        while True:
            b=os.read(fd,65536)
            if not b:break
            copied_bytes+=len(b)
            # Refuse growth before each individual write, including hostile
            # extension while reading a previously checked open descriptor.
            require(copied_bytes<=key[6] and copied_bytes<=MAX,"stage source exceeded exact held size")
            require(f.write(b)==len(b),"short stage write")
        require(copied_bytes==key[6] and file_key(os.fstat(fd))==key,"stage source truncated or changed")
        f.flush()
        if readonly:os.fchmod(f.fileno(),0o400)
        os.fsync(f.fileno())
        return file_key(os.fstat(f.fileno()))

def cargo_output_alias(path, info):
    # Cargo can publish its final binary by hard-linking an intermediate
    # inside its fresh target directory. Recognize only the two known
    # output layouts; never admit the multiply-linked inode as an image.
    require(info.st_nlink in (1,2),"unexpected Cargo output link count")
    if info.st_nlink==1:
        return None
    release=path.parent
    candidates=list((release/"deps").glob("ge_plugin_host-*"))
    candidates+=list((release/"build"/"ge-plugin-host").glob("*/out/ge_plugin_host"))
    matches=[]
    for alias in candidates:
        if alias.parent==release/"deps":
            valid=re.fullmatch(r"ge_plugin_host-[a-f0-9]+",alias.name)
        else:
            valid=re.fullmatch(r"[a-f0-9]+",alias.parent.parent.name)
        if not valid or alias.is_symlink() or alias.resolve(strict=True)!=alias:
            continue
        other=alias.stat()
        if file_key(other)==file_key(info):
            matches.append(alias)
    require(len(matches)==1,"missing or ambiguous exact Cargo output alias")
    return matches[0]

def snapshot_cargo_output(work, target, candidate):
    # Only the recipe's private just-built exact Cargo output may be copied.
    # Private directory and ownership guard precede any source read, and
    # every subsequent parser/hash check still uses unchanged held().
    require(work.is_absolute() and work.resolve(strict=True)==work and
            work.stat().st_uid==os.geteuid() and stat.S_IMODE(work.stat().st_mode)==0o700
            and target==work/"fresh-target" and candidate.parent==work
            and candidate.name in ("candidate-1.raw","candidate-2.raw"),"wrong private Cargo snapshot scope")
    path=target/TARGET/"release/ge-plugin-host"
    require(path.resolve(strict=True)==path and not path.is_symlink(),"redirected Cargo build output")
    original=path.lstat()
    print("Cargo output metadata: regular="+str(stat.S_ISREG(original.st_mode))+" links="+str(original.st_nlink)
          +" ownerMatch="+str(original.st_uid==os.geteuid())+" mode="+oct(stat.S_IMODE(original.st_mode))
          +" size="+str(original.st_size),flush=True)
    require(stat.S_ISREG(original.st_mode) and original.st_uid==os.geteuid()
            and 0<original.st_size<=MAX and original.st_mode&stat.S_IXUSR
            and not original.st_mode&(stat.S_ISUID|stat.S_ISGID|0o022),"wrong regular owned Cargo build output")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
    try:
        info=os.fstat(fd);key=file_key(info)
        require(key==file_key(original) and key==file_key(path.lstat()),"Cargo output changed before snapshot")
        alias=cargo_output_alias(path,info)
        before=held_hash(fd,key)
        created=copy_held(fd,key,candidate,readonly=True)
        copied,copy_key=held(candidate)
        try:
            require(copy_key==created and copy_key[:2]!=key[:2] and stat.S_IMODE(copy_key[2])==0o400
                    and held_hash(copied,copy_key)==before,"Cargo snapshot identity or bytes differ")
            require(file_key(candidate.lstat())==copy_key,"Cargo snapshot path changed")
        finally:os.close(copied)
        require(held_hash(fd,key)==before and file_key(path.lstat())==key
                and cargo_output_alias(path,os.fstat(fd))==alias,"Cargo output changed during snapshot")
        print("Exact Cargo output copied to independent single-link read-only candidate; source links="+str(info.st_nlink)
              +" size="+str(before["size"])+" SHA256="+before["sha256"],flush=True)
        return before
    finally:os.close(fd)

def inspect_image(path, shim, env, stage=None):
    fd,key=held(path)
    try:
        before=held_hash(fd,key)
        proc=subprocess.run([str(shim),str(fd),str(before["size"]),"4096"], pass_fds=(fd,), env=env,
                            stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
        require(proc.stdout==b"unchanged-Core-static-ELF-shape-accepted\n" and held_hash(fd,key)==before,"strict Core acceptance/held digest missing")
        require(file_key(Path(path).stat())==key,"source path identity changed")
        if stage:
            copy_held(fd,key,stage)
            os.chmod(stage,0o400)
            copied,copy_key=held(Path(stage))
            try:require(held_hash(copied,copy_key)==before,"staged bytes differ")
            finally:os.close(copied)
            require(held_hash(fd,key)==before and file_key(Path(path).stat())==key,"source changed during stage")
        return before
    finally:os.close(fd)

def log_run(argv,env,log,commands,timeout=3600):
    argv=[str(x) for x in argv];commands.append({"argv":argv,"env":dict(sorted(env.items()))})
    with Path(log).open("xb") as f:
        try:
            subprocess.run(argv,cwd=ROOT,env=env,stdout=f,stderr=subprocess.STDOUT,check=True,timeout=timeout)
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
            f.flush()
            with Path(log).open("rb") as detail:
                detail.seek(max(0,Path(log).stat().st_size-32000))
                sys.stderr.write(detail.read().decode(errors="replace"))
            raise

def download(url,path,max_bytes,expected=None):
    require(url.startswith(DIST) and not any(x in url for x in ("?","#","..")),"foreign Rust distribution URL")
    h=hashlib.sha256();n=0
    with urllib.request.urlopen(url,timeout=90) as r, Path(path).open("xb") as f:
        require(r.geturl()==url,"redirected Rust distribution")
        while True:
            data=r.read(1048576)
            if not data:break
            n+=len(data);require(n<=max_bytes,"oversized Rust distribution")
            h.update(data);f.write(data)
    result=h.hexdigest()
    require(expected is None or result==expected,"Rust distribution checksum mismatch")
    return {"url":url,"size":n,"sha256":result}

def rustup_install_command(rustup):
    # Manager is not the compiler; no self-update in isolated CARGO_HOME.
    # The exact compiler and target are independently authenticated below.
    return [rustup,"toolchain","install",TRIPLE,"--profile","minimal","--target",TARGET,"--no-self-update"]

def rust_provenance(work, env, commands):
    manifest=work/"channel-rust.toml";side=work/"channel-rust.toml.sha256"
    url=DIST+"channel-rust-"+RUST+".toml"
    download(url+".sha256",side,1024)
    pin=side.read_text().split()[0];require(SHA.fullmatch(pin),"missing official manifest digest")
    proof=download(url,manifest,2*1024*1024,pin)
    spec=tomllib.loads(manifest.read_text())
    require(spec["pkg"]["rust"]["version"].split()[0]==RUST,"wrong official Rust distribution")
    rustup=Path(os.environ["HOME"])/".cargo/bin/rustup"
    require(rustup.resolve(strict=True)==rustup and rustup.is_file(),"foreign rustup executable")
    manager_sha=digest(rustup)
    log_run(rustup_install_command(rustup),env,work/"rustup.log",commands,1200)
    require(digest(rustup)==manager_sha,"rustup manager unexpectedly changed")
    prefix=Path(env["RUSTUP_HOME"])/"toolchains"/TRIPLE
    rustc=prefix/"bin/rustc";cargo=prefix/"bin/cargo"
    verbose=output([rustc,"--version","--verbose"],env)
    require("release: "+RUST in verbose.splitlines() and "host: "+HOST in verbose.splitlines(),"wrong rustc release/host")
    require(output([cargo,"--version"],env).split()[1]==RUST,"wrong Cargo release")
    require(output([rustc,"--print","sysroot"],env)==str(prefix),"foreign compiler sysroot")
    pairs=[("rustc",HOST),("cargo",HOST),("rust-std",HOST),("rust-std",TARGET)]
    components=[]
    # Verify every regular installed component payload against its official
    # archive entry (not just the version text), without extracting untrusted
    # archive paths or creating another full compiler installation.
    for package,target in pairs:
        item=spec["pkg"][package]["target"][target]
        require(item["available"] and SHA.fullmatch(item["xz_hash"]),"official component unavailable")
        archive=work/(package+"-"+target+".tar.xz")
        rec=download(item["xz_url"],archive,1024*1024*1024,item["xz_hash"])
        payload={};root_prefix=None
        with tarfile.open(archive,"r|xz") as tf:
            for m in tf:
                parts=Path(m.name).parts
                require(parts and not Path(m.name).is_absolute() and ".." not in parts,"unsafe dist archive member")
                if not m.isfile() or len(parts)<3:continue
                # rust-installer layout: root/component/{bin,lib,...}.
                # Only bin/lib payload is execution-relevant, including every
                # target rlib, proc-macro shared object and compiler dylib.
                if parts[2] not in ("bin","lib","libexec"):continue
                rel=Path(*parts[2:]);installed=prefix/rel
                require(installed.is_file() and installed.resolve(strict=True).is_relative_to(prefix),"missing exact installed component payload")
                stream=tf.extractfile(m);require(stream is not None,"missing component stream")
                actual=hashlib.file_digest(stream,"sha256").hexdigest()
                require(installed.stat().st_size==m.size and digest(installed)==actual,"installed component differs from official payload")
                require(str(rel) not in payload,"duplicate component payload")
                payload[str(rel)]={"size":m.size,"sha256":actual}
        require(payload and (package!="rustc" or "bin/rustc" in payload) and (package!="cargo" or "bin/cargo" in payload),"missing official component files")
        if package=="rust-std":
            require(any(f.startswith("lib/rustlib/"+target+"/lib/") and "libstd-" in f for f in payload),"missing exact target standard library")
        components.append({"package":package,"target":target,"archive":rec,"installedPayload":payload})
        archive.unlink()
    return rustc,cargo,{"manifest":proof,"rustupSha256":manager_sha,"rustcVerbose":verbose,
                       "rustcSha256":digest(rustc),"cargoSha256":digest(cargo),"components":components}

def system_tool(path):
    path=Path(path)
    real=path.resolve(strict=True)
    require(real.is_file() and real.is_absolute() and real.is_relative_to("/usr") and os.access(real,os.X_OK),"foreign compiler/linker tool")
    return {"requested":str(path),"resolved":str(real),"size":real.stat().st_size,"sha256":digest(real)}

def toolchain_tools(env):
    # Canonical paths for host tools and musl wrapper; normal CC and target CC
    # are fixed separately. No compiler inherited from the runner environment.
    paths=[MUSL_GCC,GNU_GCC,GNU_AR,"/usr/bin/x86_64-linux-gnu-ld","/usr/bin/x86_64-linux-gnu-as"]
    tools=[system_tool(p) for p in paths]
    require(output([GNU_GCC,"-dumpmachine"],env)=="x86_64-linux-gnu","unexpected gcc target")
    for name in ("cc1","collect2"):
        resolved=Path(output([GNU_GCC,"-print-prog-name="+name],env))
        require(resolved.is_absolute(),"compiler subordinate tool not absolute")
        tools.append(system_tool(resolved))
    for name in ("ld","as"):
        expected=Path("/usr/bin/x86_64-linux-gnu-"+name).resolve(strict=True)
        resolved=output([GNU_GCC,"-print-prog-name="+name],env)
        possible=Path(resolved) if Path(resolved).is_absolute() else Path("/usr/bin")/resolved
        require(possible.resolve(strict=True)==expected,"wrong gcc-selected subordinate tool")
    musl_lib=Path("/usr/lib/x86_64-linux-musl")
    require(musl_lib.is_dir(),"missing musl static sysroot")
    for name in ("musl-gcc.specs","libc.a","crt1.o","crti.o","crtn.o"):
        p=musl_lib/name
        require(p.is_file() and not p.is_symlink(),"missing exact musl linker input")
        tools.append({"requested":str(p),"resolved":str(p),"size":p.stat().st_size,"sha256":digest(p)})
    libgcc=Path(output([GNU_GCC,"-print-file-name=libgcc.a"],env)).resolve(strict=True)
    require(libgcc.is_file() and libgcc.is_relative_to("/usr/lib/gcc"),"wrong exact libgcc")
    tools.append({"requested":str(libgcc),"resolved":str(libgcc),"size":libgcc.stat().st_size,"sha256":digest(libgcc)})
    return tools

APT_OPTIONS=["-o","APT::Get::AllowUnauthenticated=false","-o","Acquire::AllowInsecureRepositories=false",
             "-o","Acquire::AllowDowngradeToInsecureRepositories=false","-o","Acquire::Check-Valid-Until=true","-o","Acquire::Check-Date=true"]
UBUNTU_URI="http://azure.archive.ubuntu.com/ubuntu"
UBUNTU_KEYRING="/usr/share/keyrings/ubuntu-archive-keyring.gpg"
def private_apt_index(work,env,commands):
    # Independent fresh signed Ubuntu index only; do not consult the runner's
    # mixed Microsoft/Ubuntu source list or stale system package cache.
    sources=work/"worker-ubuntu.sources"
    write_new(sources,("Types: deb\nURIs: "+UBUNTU_URI+"\nSuites: noble noble-updates noble-security\n"
                       "Components: main universe\nArchitectures: amd64\nSigned-By: "+UBUNTU_KEYRING+"\n").encode())
    require(Path(UBUNTU_KEYRING).is_file(),"Ubuntu archive signing keyring unavailable")
    lists=work/"apt-lists";lists.mkdir();(lists/"partial").mkdir()
    opts=[*APT_OPTIONS,"-o","Dir::Etc::sourcelist="+str(sources),"-o","Dir::Etc::sourceparts=-",
          "-o","Dir::State::lists="+str(lists),"-o","Dir::Cache::pkgcache=","-o","Dir::Cache::srcpkgcache=",
          "-o","Acquire::Languages=none"]
    argv=[APT_GET,*opts,"update"]
    commands.append({"argv":argv,"env":dict(sorted(env.items()))})
    subprocess.run(argv,env=env,check=True,timeout=300)
    targets=control_records(output([APT_GET,*opts,"indextargets"],env))
    accepted=[r for r in targets if r.get("Trusted")=="yes" and r.get("Origin")=="Ubuntu" and
              r.get("Architecture")=="amd64" and r.get("Identifier")=="Packages" and
              r.get("URI","").startswith(UBUNTU_URI+"/dists/noble") and r.get("Codename")=="noble"]
    require(accepted and all(r.get("Trusted")=="yes" and r.get("Origin")=="Ubuntu" for r in targets),"private signed Ubuntu target unavailable")
    print("APT trusted Ubuntu index targets="+str(len(accepted))+" keyringSHA256="+digest(UBUNTU_KEYRING),flush=True)
    return opts,{"targets":[{k:r.get(k) for k in ("URI","Origin","Codename","Architecture","Trusted","Identifier","Release","Component")} for r in accepted],
                 "archiveKeyringSha256":digest(UBUNTU_KEYRING),"sourceListSha256":digest(sources)}
APT_GET="/usr/bin/apt-get"
APT_CACHE="/usr/bin/apt-cache"
PACKAGE_NAME=re.compile(r"[a-z0-9][a-z0-9+.-]*")
VERSION=re.compile(r"[0-9][A-Za-z0-9.+:~_-]*")
# Exact actual #254 hosted APT simulation: 21 existing amd64 packages, all
# from two version-locked Ubuntu compiler/binutils source package families.
# No name regex, general system upgrade, alternate version or additional
# package is permitted. Ubuntu package dependencies independently confirm
# the version lock: https://packages.ubuntu.com/noble-updates/gfortran-13-x86-64-linux-gnu
# https://packages.ubuntu.com/noble-updates/g++-13-x86-64-linux-gnu
# https://packages.ubuntu.com/noble-updates/binutils-x86-64-linux-gnu
BINUTILS_COHORT=("libgprofng0","libctf0","libctf-nobfd0","binutils-x86-64-linux-gnu","libbinutils","binutils","binutils-common","libsframe1")
GCC_COHORT=("gfortran-13-x86-64-linux-gnu","gfortran-13","libgfortran-13-dev","g++-13-x86-64-linux-gnu","g++-13",
            "gcc-13-x86-64-linux-gnu","gcc-13","cpp-13","cpp-13-x86-64-linux-gnu","libobjc-13-dev","libstdc++-13-dev","libgcc-13-dev","gcc-13-base")
OBSERVED_UPGRADE_PLAN={**{p:("2.42-4ubuntu2.11","2.42-4ubuntu2.12","amd64") for p in BINUTILS_COHORT},
                       **{p:("13.3.0-6ubuntu2~24.04.1","13.3.0-6ubuntu2~24.04.2","amd64") for p in GCC_COHORT}}
# Debian Policy 5.1 / deb822(5): field tokens are printable ASCII without
# colon, SP or control chars; # and - cannot start names; names are case-insensitive.
# https://www.debian.org/doc/debian-policy/ch-controlfields.html#syntax-of-control-files
CONTROL_FIELD=re.compile(r"[!-9;-~]+")
CONTROL_SIMPLE={k.lower():k for k in ("Package","Version","Architecture","SHA256","Filename","Trusted","Origin","Identifier","URI","Codename","Release","Component")}
def control_error(candidate,field,kind):
    # Only known tokens, never raw field values or unexpected contents.
    safe=field if isinstance(field,str) and len(field)<=64 and CONTROL_FIELD.fullmatch(field) and not field.startswith(("#","-")) else "<invalid>"
    raise ValueError("malformed apt metadata candidate="+candidate+" field="+safe+" type="+kind)
def control_records(doc,candidate="index-targets"):
    records=[];row={};seen=set();current=None
    doc=doc.replace("\r\n","\n")
    if re.search(r"[\x00-\x08\x0b-\x1f\x7f]",doc):control_error(candidate,None,"control-character")
    for line in doc.split("\n"):
        # APT may emit whitespace-only stanza delimiters; never treat these
        # as part of a simple or folded value.
        if not line.strip(" \t"):
            if row:records.append(row);row={};seen=set();current=None
            continue
        if line.startswith((" ","\t")):
            if current is None:control_error(candidate,None,"orphan-continuation")
            if current.lower() in CONTROL_SIMPLE:control_error(candidate,current,"continued-simple-field")
            row[current]+="\n"+line
            continue
        key,colon,value=line.partition(":")
        if not colon:control_error(candidate,None,"missing-colon")
        if not CONTROL_FIELD.fullmatch(key) or key.startswith(("#","-")):control_error(candidate,None,"invalid-field-name")
        folded=key.lower()
        if folded in seen:control_error(candidate,key,"duplicate-field")
        seen.add(folded);current=CONTROL_SIMPLE.get(folded,key)
        row[current]=value.strip(" \t") # first colon only; optional SP/TAB, empty optional allowed
    if row:records.append(row)
    return records

def package_tuple(doc, requested):
    fields=doc.split("\t")
    require(len(fields)==4 and fields[0]==requested.split(":")[0] and
            PACKAGE_NAME.fullmatch(fields[0]) and VERSION.fullmatch(fields[1]) and fields[2]=="amd64" and fields[3]=="installed",
            "unexpected exact installed package tuple "+requested)
    return tuple(fields[:3])

def package_pin(t):
    name,version,arch=t
    require(PACKAGE_NAME.fullmatch(name) and VERSION.fullmatch(version) and arch=="amd64","invalid package tuple")
    return name+":"+arch+"="+version

def index_digest(doc,t,allow_missing=False):
    name,version,arch=t;matches=[]
    candidate=package_pin(t)
    for row in control_records(doc,candidate):
        for key,pattern in (("Package",PACKAGE_NAME),("Version",VERSION),("Architecture",re.compile(r"[a-z0-9][a-z0-9-]*"))):
            if not pattern.fullmatch(row.get(key,"")):control_error(candidate,key,"missing-or-invalid-required-identity")
        h=row.get("SHA256");fn=row.get("Filename")
        if h is not None or fn is not None:
            if not SHA.fullmatch(h or ""):control_error(candidate,"SHA256","missing-or-invalid-required-digest")
            if not re.fullmatch(r"pool/[A-Za-z0-9_+./~-]+\.deb",fn or "") or ".." in Path(fn).parts:control_error(candidate,"Filename","missing-or-invalid-required-filename")
        if (row["Package"],row["Version"],row["Architecture"])!=(name,version,arch):continue
        if h is None and fn is None:continue # status-only stanza, both absent (never empty)
        matches.append((h,fn))
    hashes={h for h,_ in matches}
    require(len(hashes)<=1,"distinct signed-index checksums for "+package_pin(t)+": "+str(len(hashes)))
    if not hashes:
        require(allow_missing,"missing signed-index package checksum "+package_pin(t))
        return None
    return {"sha256":next(iter(hashes)),"filenames":sorted({fn for _,fn in matches}),"matchingIndexRecords":len(matches)}

def installed_tuple(package,env):
    return package_tuple(output(["/usr/bin/dpkg-query","-W","-f=${Package}\t${Version}\t${Architecture}\t${db:Status-Status}",package],env),package)

def signed_record(t,env,opts,allow_missing=False):
    pin=package_pin(t)
    doc=output([APT_CACHE,*opts,"show",t[0]+":"+t[2]],env)
    rec=index_digest(doc,t,allow_missing)
    print("APT exact tuple "+pin+" signed index records="+str(rec["matchingIndexRecords"] if rec else 0),flush=True)
    if rec:
        uri=output([APT_GET,*opts,"--print-uris","download",pin],env)
        rows=re.findall(r"^'([^']+)'\s+\S+\s+\d+(?:\s+([^\n]+))?$",uri,re.M)
        require(len(rows)==1,"missing exact APT archive URI "+pin)
        url,hash_info=rows[0]
        from urllib.parse import urlparse,unquote
        u=urlparse(url);path=unquote(u.path)
        require(u.scheme in ("http","https") and u.hostname=="azure.archive.ubuntu.com" and
                not u.username and not u.password and not u.query and not u.fragment and u.port is None and
                any(path=="/ubuntu/"+fn for fn in rec["filenames"]),"foreign exact Ubuntu archive URI "+pin)
        if hash_info.startswith("SHA256:"):
            require(hash_info=="SHA256:"+rec["sha256"],"APT URI/index digest mismatch "+pin)
        rec={**rec,"archiveUri":url}
        print("APT exact archive "+pin+" "+url+" SHA256="+rec["sha256"],flush=True)
    return rec

def candidate_tuple(t,env,opts):
    name,version,arch=t
    policy=output([APT_CACHE,*opts,"policy",name+":"+arch],env)
    matches=re.findall(r"^\s*Candidate:\s*(\S+)\s*$",policy,re.M)
    require(len(matches)==1 and VERSION.fullmatch(matches[0]) and matches[0]!=version,"no distinct authentic candidate for stale "+package_pin(t))
    require(subprocess.run(["/usr/bin/dpkg","--compare-versions",matches[0],"gt",version],env=env).returncode==0,"candidate is not a compiler upgrade "+package_pin(t))
    return name,matches[0],arch

def log_plan_operations(text):
    # APT 2.7.14 pkgSimulate::Describe/RealInstall/RealConfigure/ShortBreaks
    # logs each logical unpack/configure/remove. Escape control characters
    # rather than forwarding raw terminal sequences from an external process.
    lines=[l for l in text.splitlines() if re.match(r"^(?:Inst|Conf|Remv|Purg)(?:\s|$)",l)]
    for line in lines:print("APT simulated operation "+json.dumps(line,ensure_ascii=True),flush=True)
    return lines

def parse_upgrade_plan(text,expected_plan):
    # https://github.com/Debian/apt/blob/2.7.14/apt-pkg/algorithms.cc
    # https://github.com/Debian/apt/blob/2.7.14/apt-pkg/pkgcache.cc
    # Describe prints the current installed version (Inst only), then the
    # candidate version and comma-separated release labels, followed by arch.
    # RealInstall/RealConfigure can append ShortBreaks and dependency markers
    # reflecting temporary changes during a simulation, not extra operations.
    name=r"[a-z0-9][a-z0-9+.-]*";version=VERSION.pattern
    release=r"Ubuntu:24\.04/noble(?:-updates|-security)?"
    pattern=re.compile(rf"(Inst|Conf) ({name})(?::amd64)?(?: \[({version})\])? \(({version}) ({release}(?:, {release})*) \[amd64\]\)(.*)")
    token=rf"{name}:amd64"
    planned={};configured={};markers=[];last_suffix_names=[]
    lines=log_plan_operations(text)
    for line in lines:
        require(not line.startswith(("Remv ","Purg ","Remv\t","Purg\t")),"APT plan removes packages")
        m=pattern.fullmatch(line)
        require(m is not None,"malformed or non-amd64/non-Ubuntu APT simulation operation: "+json.dumps(line))
        op,package,previous,next_version,releases,suffix=m.groups()
        require(package in expected_plan,"unexpected expanded toolchain operation "+package)
        if op=="Inst":
            require(previous is not None and previous!=next_version and package not in planned,"not a unique existing package upgrade "+package)
            require((previous,next_version,"amd64")==expected_plan[package],"unreviewed compiler version transition "+package)
            planned[package]=(previous,next_version,"amd64")
        else:
            require(previous is None and package in planned and package not in configured and planned[package][1]==next_version,
                    "unmatched, broken, or repeated compiler configure "+package)
            configured[package]=next_version
        require(re.fullmatch(r"(?: \[[^\[\]\r\n]*\])*",suffix) is not None,"unknown APT simulation suffix "+json.dumps(suffix))
        last_suffix_names=[]
        for marker in re.findall(r" \[([^\[\]]*)\]",suffix):
            # ShortBreaks emits [] or a space-separated name:arch list with
            # a trailing space. RealInstall emits [name:arch on name:arch]
            # for temporarily unresolved predependencies. Fatal conflicts
            # or Conf Broken produce nonzero apt exit and are rejected before
            # this parser. Accept only exact narrowly reviewed planned names.
            if not marker:continue
            if re.fullmatch(rf"{token} on {token}",marker):
                names=[marker.split(" on ")[0],marker.split(" on ")[1]]
            else:
                require(re.fullmatch(rf"(?:{token} )+",marker) is not None,"unknown transient APT dependency marker "+json.dumps(marker))
                names=marker.strip().split(" ")
            last_suffix_names.extend(n.removesuffix(":amd64") for n in names)
            markers.extend(last_suffix_names)
    require(planned==expected_plan and set(configured)==set(planned),"missing, extra, or incomplete exact compiler refresh configure plan")
    require(all(n in planned for n in markers),"APT temporary dependency names exceed exact compiler plan")
    require(not last_suffix_names,"unresolved dependency marker at final compiler configure")
    return planned

def exact_upgrade_plan(text):
    return parse_upgrade_plan(text,OBSERVED_UPGRADE_PLAN)

def simulate_upgrade_plan(argv,env):
    proc=subprocess.run(argv,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,check=False,timeout=300)
    text=proc.stdout.decode(errors="strict")
    if proc.returncode!=0:
        log_plan_operations(text)
        # Include only escaped diagnostic errors; never continue on nonzero.
        for line in text.splitlines():
            if line.startswith(("E:","W:","Error:")):print("APT simulation diagnostic "+json.dumps(line,ensure_ascii=True),flush=True)
        require(False,"APT simulation exit "+str(proc.returncode))
    return exact_upgrade_plan(text)

def installed_roster(doc):
    result={}
    for line in doc.splitlines():
        fields=line.split("\t")
        require(len(fields)==4,"malformed installed package roster")
        package,version,arch,status=fields
        if status!="installed":continue
        require(PACKAGE_NAME.fullmatch(package) and VERSION.fullmatch(version) and re.fullmatch(r"[a-z0-9-]+",arch),"malformed installed package tuple")
        key=(package,arch)
        require(key not in result,"duplicate installed package tuple")
        result[key]=version
    require(result,"empty installed package roster")
    return result

def exact_installed_roster(env):
    return installed_roster(output(["/usr/bin/dpkg-query","-W","-f=${Package}\t${Version}\t${Architecture}\t${db:Status-Status}\n"],env))

def validate_refresh_rosters(before,after,plan):
    require(set(before)==set(after),"compiler refresh installed or removed unplanned package")
    actual={key:(before[key],after[key]) for key in before if before[key]!=after[key]}
    expected={(pkg,arch):(old,new) for pkg,(old,new,arch) in plan.items()}
    require(actual==expected,"compiler refresh changed packages outside exact reviewed plan")
    return sorted((p,a,old,new) for (p,a),(old,new) in actual.items())

def download_verified_archives(tuples,indexes,dl,env,commands,opts):
    require(set(tuples)==set(indexes) and len(set(tuples))==len(tuples),"wrong exact archive request roster")
    dl.mkdir()
    argv=[APT_GET,*opts,"download",*[package_pin(t) for t in tuples]]
    commands.append({"argv":argv,"env":dict(sorted(env.items())),"cwd":str(dl)})
    subprocess.run(argv,cwd=dl,env=env,check=True,timeout=300,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    result={}
    for archive in dl.glob("*.deb"):
        require(archive.is_file() and not archive.is_symlink(),"foreign downloaded archive")
        control=output(["/usr/bin/dpkg-deb","-f",archive,"Package","Version","Architecture"],env)
        records=control_records(control)
        require(len(records)==1,"wrong downloaded Debian package identity")
        t=tuple(records[0].get(k) for k in ("Package","Version","Architecture"))
        require(t in indexes and t not in result,"foreign or duplicate downloaded Debian package "+str(t))
        want=indexes[t]["sha256"]
        require(digest(archive)==want,"downloaded Debian package digest differs "+package_pin(t))
        result[t]={"archive":archive,"debSha256":want,"debBytes":archive.stat().st_size,"signedIndex":indexes[t]}
        print("APT verified downloaded control + SHA256 "+package_pin(t)+" "+want,flush=True)
    require(set(result)==set(tuples),"downloaded exact archive roster differs")
    return result

def refresh_missing_toolchain(tuples,env,commands,opts,work=None,verified=None):
    stale={}
    for t in tuples:
        if signed_record(t,env,opts,allow_missing=True) is None:
            require(t[0] in OBSERVED_UPGRADE_PLAN and (t[1],t[2])==(OBSERVED_UPGRADE_PLAN[t[0]][0],OBSERVED_UPGRADE_PLAN[t[0]][2]),"missing signed index for non-refreshable package "+package_pin(t))
            candidate=candidate_tuple(t,env,opts)
            require(candidate==(t[0],OBSERVED_UPGRADE_PLAN[t[0]][1],t[2]),"unreviewed exact compiler candidate "+package_pin(candidate))
            signed_record(candidate,env,opts)
            stale[t[0]]=candidate
    if not stale:return []
    base=[APT_GET,*opts,"--no-install-recommends","--only-upgrade"]
    requested=[package_pin(t) for t in sorted(stale.values())]
    plan=simulate_upgrade_plan([*base,"--simulate","install",*requested],env)
    require(all(name in plan and plan[name][1:]==(t[1],t[2]) for name,t in stale.items()),"requested candidate absent from exact refresh plan")
    candidates=[];indexes={}
    for name,(old,new,arch) in sorted(plan.items()):
        require(installed_tuple(name+":"+arch,env)==(name,old,arch),"planned prior compiler tuple differs")
        t=(name,new,arch);indexes[t]=signed_record(t,env,opts);candidates.append(t)
    pins=[package_pin(t) for t in candidates]
    require(simulate_upgrade_plan([*base,"--simulate","install",*pins],env)==plan,"expanded pinned compiler refresh plan changed")
    require(work is not None and verified is not None,"exact cohort archive preverification unavailable")
    verified.update(download_verified_archives(candidates,indexes,work/"exact-compiler-cohort-debs",env,commands,opts))
    before_roster=exact_installed_roster(env)
    argv=["/usr/bin/sudo","-n",*base,"-y","install",*pins]
    commands.append({"argv":argv,"env":dict(sorted(env.items()))})
    subprocess.run(argv,env=env,check=True,timeout=600)
    changes=validate_refresh_rosters(before_roster,exact_installed_roster(env),plan)
    print("APT exact actual compiler refresh "+json.dumps(changes),flush=True)
    for t in candidates:
        require(installed_tuple(t[0]+":"+t[2],env)==t,"refreshed actual compiler tuple differs")
        signed_record(t,env,opts)
    return [{"previousVersion":plan[t[0]][0],"package":t[0],"version":t[1],"architecture":t[2],
             "debSha256":verified[t]["debSha256"],"debBytes":verified[t]["debBytes"],"signedIndex":verified[t]["signedIndex"]} for t in candidates]

def groups_for_tools(tools,env):
    # Prove each execution-relevant installed file against the exact owning
    # Debian package's signed apt index hash and downloaded package bytes.
    groups={}
    for t in tools:
        file=t["resolved"]
        owner=output(["/usr/bin/dpkg-query","-S",file],env)
        require(len(owner.splitlines())==1 and ": " in owner,"ambiguous system tool package owner")
        package,listed=owner.split(": ",1)
        require(listed==file and re.fullmatch(r"[a-z0-9+.-]+(?::amd64)?",package),"unexpected exact package owner")
        groups.setdefault(installed_tuple(package,env),[]).append(t)
    # Include musl-dev headers and static linker inputs in package identity.
    for package in ("musl","musl-dev","musl-tools"):
        groups.setdefault(installed_tuple(package,env),[])
    return groups

def toolchain_provenance(work, env, commands):
    opts,index_targets=private_apt_index(work,env,commands)
    before=groups_for_tools(toolchain_tools(env),env)
    verified={}
    refresh=refresh_missing_toolchain(before,env,commands,opts,work,verified)
    tools=toolchain_tools(env)
    groups=groups_for_tools(tools,env)
    require({(t[0],t[2]) for t in before}=={(t[0],t[2]) for t in groups},"compiler owning package set changed")
    packages=[]
    for i,(t,items) in enumerate(sorted(groups.items())):
        package,version,arch=t
        pin=package_pin(t)
        if t not in verified:
            index=signed_record(t,env,opts)
            verified.update(download_verified_archives([t],{t:index},work/("deb-"+str(i)),env,commands,opts))
        entry=verified[t]
        archive=entry["archive"]
        expected=entry["debSha256"];index=entry["signedIndex"]
        require(digest(archive)==expected,"preverified Debian package changed "+pin)
        dl=work/("extract-"+str(i));dl.mkdir()
        extract=dl/"extract";extract.mkdir()
        subprocess.run(["/usr/bin/dpkg-deb","-x",str(archive),str(extract)],env=env,check=True,timeout=300)
        for item in items:
            rel=item["resolved"].lstrip("/")
            staged=extract/rel
            require(staged.is_file() and digest(staged)==item["sha256"],"installed linker/compiler input differs from verified package")
        # All installed regular musl headers and libraries are checked against
        # the extracted package, including files not enumerated above.
        if package.split(":")[0] in ("musl","musl-dev","musl-tools"):
            for p in extract.rglob("*"):
                if p.is_file() and not p.is_symlink():
                    rel=p.relative_to(extract)
                    if str(rel).startswith(("usr/include/","usr/lib/","usr/bin/","lib/")):
                        installed=Path("/")/rel
                        require(installed.is_file() and digest(installed)==digest(p),"installed musl development payload differs")
        packages.append({"name":package,"version":version,"architecture":arch,"debSha256":expected,"debBytes":entry["debBytes"],"signedIndex":index})
        shutil.rmtree(dl)
    return {"files":tools,"packages":packages,"compilerRefresh":refresh,"signedAPTIndexTargets":index_targets,"gccVersion":output([GNU_GCC,"--version"],env),
            "ldVersion":output(["/usr/bin/x86_64-linux-gnu-ld","--version"],env),
            "muslGccVersion":output([MUSL_GCC,"--version"],env)}

def explicit_env(work):
    # Deliberately construct child environment from scratch.
    return {"PATH":"/usr/bin:/bin","HOME":str(work/"home"),"RUSTUP_HOME":str(work/"rustup"),
            "CARGO_HOME":str(work/"cargo"),"RUSTUP_DIST_SERVER":"https://static.rust-lang.org",
            "RUSTUP_UPDATE_ROOT":"https://static.rust-lang.org/rustup",
            "LANG":"C.UTF-8","LC_ALL":"C.UTF-8","TZ":"UTC","CARGO_INCREMENTAL":"0",
            "SOURCE_DATE_EPOCH":git("show","-s","--format=%ct",SOURCE),
            "CARGO_REGISTRIES_CRATES_IO_PROTOCOL":"sparse","CARGO_NET_RETRY":"2",
            "CC":GNU_GCC,"AR":GNU_AR,"REALGCC":GNU_GCC,
            "CC_x86_64_unknown_linux_musl":MUSL_GCC,"AR_x86_64_unknown_linux_musl":GNU_AR,
            "CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER":MUSL_GCC}

def build_commands(cargo, rustc, work):
    manifest=ROOT/"plugin-host/Cargo.toml";target=work/"fresh-target"
    flags=FLAGS+["--remap-path-prefix="+str(ROOT)+"=/ge-source",
                 "--remap-path-prefix="+str(work)+"=/ge-build"]
    return ([cargo,"fetch","--locked","--manifest-path",manifest,"--target",TARGET],
            [cargo,"tree","--locked","--offline","--manifest-path",manifest,"--target",TARGET,"--edges","normal"],
            [cargo,"build","--frozen","--locked","--offline","--release","--manifest-path",manifest,
             "--target",TARGET,"--bin","ge-plugin-host","--target-dir",target,"--jobs","2","--verbose"],
            flags,target)

def run():
    known_host_context(os.environ)
    identity=source_identity()
    temp=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    require(temp==Path(os.environ["RUNNER_TEMP"]) and temp.is_dir(),"foreign runner temp")
    evidence=temp/"ge-static-worker-evidence"
    evidence.mkdir(mode=0o700)
    work=Path(tempfile.mkdtemp(prefix="ge-static-worker-",dir=temp))
    try:
        (work/"home").mkdir(mode=0o700)
        env=explicit_env(work);commands=[]
        for directory in (Path(env["CARGO_HOME"]),Path(env["RUSTUP_HOME"])):
            require(not directory.exists(),"prior toolchain or cargo cache refused")
        system=toolchain_provenance(work,env,commands)
        rustc,cargo,rust=rust_provenance(work,env,commands)
        env["RUSTC"]=str(rustc)
        fetch,tree,build,flags,target=build_commands(cargo,rustc,work)
        env["CARGO_ENCODED_RUSTFLAGS"]="\x1f".join(flags)
        log_run(fetch,env,evidence/"cargo-fetch.log",commands,1800)
        require(not any((Path(env["CARGO_HOME"])/n).exists() for n in ("config","config.toml")),"ambient Cargo cache configuration")
        log_run(tree,env,evidence/"runtime-tree.txt",commands,300)
        graph=(evidence/"runtime-tree.txt").read_text()
        require("wasmtime v52.0.1" in graph and "ge-plugin-host v0.1.0" in graph and not re.search(r"wasmtime-wasi(?:\s|[-])",graph),"wrong actual target runtime graph")
        # Compile and run only unchanged Core parser's own synthetic tests.
        # No Worker invocation. Standalone shim uses exact inherited file fd.
        parser=(ROOT/PARSER).resolve(strict=True)
        require(digest(parser)==PARSER_SHA,"Core parser changed before compile")
        rendered=work/"shape-shim.rs"
        template=(ROOT/SHIM).read_text()
        require(template.count("@PARSER@")==1,"unexpected shim template")
        write_new(rendered,template.replace("@PARSER@",str(parser)).encode())
        shim=work/"shape-shim";test=work/"shape-tests"
        log_run([rustc,"--edition","2024","--test",rendered,"-o",test],env,evidence/"parser-test-compile.log",commands,300)
        log_run([test,"--nocapture"],env,evidence/"parser-test.log",commands,60)
        transcript=(evidence/"parser-test.log").read_text()
        require("test result: ok." in transcript and "static_image_shape" in transcript,"Core parser actual test execution missing")
        log_run([rustc,"--edition","2024",rendered,"-o",shim],env,evidence/"parser-shim-compile.log",commands,300)
        first=work/"first-image.raw"
        records=[]
        for attempt in (1,2):
            require(not target.exists(),"unexpected prior target build state")
            log_run(build,env,evidence/f"build-{attempt}.log",commands,5400)
            require(source_identity()==identity and not any((Path(env["CARGO_HOME"])/n).exists() for n in ("config","config.toml")),"exact source/lock/parser/ambient config changed")
            candidate=work/f"candidate-{attempt}.raw"
            snapshot=snapshot_cargo_output(work,target,candidate)
            rec=inspect_image(candidate,shim,env,stage=first if attempt==1 else None)
            require(rec==snapshot,"strict parser input differs from verified Cargo snapshot")
            records.append(rec)
            # Delete only this exact private fresh build tree. Compiler home
            # contains verified compiler and locked crates, never build outputs.
            shutil.rmtree(target)
        require(records[0]==records[1],"fresh standalone builds not byte reproducible")
        final=evidence/"ge-plugin-host-linux-x86_64.unsigned"
        rec=inspect_image(first,shim,env,stage=final)
        require(rec==records[0],"post-stage image changed")
        # Re-read exact files and source after both builds. No installation,
        # executable launch, receipt/signature generation or admission.
        require(source_identity()==identity and digest(rustc)==rust["rustcSha256"] and digest(cargo)==rust["cargoSha256"],"post-build toolchain/source changed")
        for t in system["files"]:
            require(digest(t["resolved"])==t["sha256"],"post-build linker/compiler changed")
        record={"schema":"standalone-static-worker-unsigned-v1","identity":identity,"host":HOST,"target":TARGET,
                "run":{"id":os.environ["GITHUB_RUN_ID"],"attempt":os.environ["GITHUB_RUN_ATTEMPT"],"runnerImageOS":os.environ.get("ImageOS"),"runnerImageVersion":os.environ.get("ImageVersion"),"kernel":os.uname().release},
                "actualPageBytes":4096,"rust":rust,"nativeTools":system,"commands":commands,
                "runtimeGraphSha256":digest(evidence/"runtime-tree.txt"),"flags":flags,
                "shimTemplateSha256":digest(ROOT/SHIM),"renderedShimSha256":digest(rendered),
                "nativeShimSha256":digest(shim),"parserTestsSha256":digest(evidence/"parser-test.log"),
                "independentFreshBuilds":records,"artifact":{"path":final.name,**rec},
                "workerAbi":"1.0.0","workerLaunched":False,"appBuilt":False,"installed":False,
                "deploymentReceiptCreated":False,"signatureCreated":False,"baselineAdmission":False,
                "osConfinementVerified":False,"windowsMacCompatibilityVerified":False}
        write_new(evidence/"unsigned-build-provenance.json",canonical(record))
        print("Standalone static Worker bytes reproduced and accepted by unchanged Core parser; NOT deployment or launch authority.")
    finally:shutil.rmtree(work)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--run",action="store_true",help="authorized exact hosted route only")
    args=p.parse_args()
    if args.run:run()
    else:print("Inactive recipe: no build; run the local guard tests or authorize exact hosted manual lane.")
