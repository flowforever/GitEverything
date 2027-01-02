#!/usr/bin/env python3
"""Exact old/new Cargo dep-info differential; synthetic test-only, no App."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import tomllib

PACKAGE = "ge458-depinfo-probe"
UNICODE_VERSION = "1.0.24"
UNICODE_CHECKSUM = "e6e4313cd5fcd3dad5cafa179702e2b244f760991f45397d14d4ebf38247da75"
TARGET = "x86_64-apple-darwin"
SANDBOX = Path("/usr/bin/sandbox-exec")
PYTHON = Path("/usr/bin/python3")


def digest(p):
    with p.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def owned(path):
    s = path.lstat()
    assert stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid() and s.st_gid == os.getgid()
    assert stat.S_IMODE(s.st_mode) == 0o700 and path.resolve(strict=True) == path


def strict_path(p):
    assert p.is_absolute() and p.resolve(strict=True) == p and re.fullmatch(r"/[A-Za-z0-9._/-]+", str(p))


def build_policy(root, toolchain, home):
    for p in (root, toolchain, home):
        strict_path(p)
    return (f'(version 1)\n(allow default)\n(deny network*)\n'
            f'(deny file-write* (require-not (require-any (subpath "{root}") (literal "/dev/null"))))\n'
            f'(deny file-read* (require-all (subpath "{home}") (require-not (require-any (subpath "{root}") (subpath "{toolchain}")))))\n')


def build_env(root, toolchain, sdk, target_dir):
    return {
        "PATH": f"{toolchain}/bin:/usr/bin:/bin:/usr/sbin:/sbin", "HOME": str(root/"home"),
        "TMPDIR": str(root/"tmp"), "CARGO_HOME": str(root/"cargo-home"),
        "CARGO_TARGET_DIR": str(target_dir), "CARGO_INCREMENTAL": "0", "CARGO_PROFILE_DEV_DEBUG": "0",
        "CARGO_PROFILE_TEST_DEBUG": "0", "SDKROOT": str(sdk),
        "CLANG_MODULE_CACHE_PATH": str(root/"tmp"/"clang-modules"),
        "RUSTC": str(toolchain/"bin"/"rustc"), "RUSTDOC": str(toolchain/"bin"/"rustdoc"),
        "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_TERMINAL_PROMPT": "0",
    }


def invoke(command, cwd, env, out, label, timeout):
    try:
        r = subprocess.run(list(map(str,command)), cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as e:
        (out/f"{label}.stdout").write_bytes(e.stdout or b"")
        (out/f"{label}.stderr").write_bytes(e.stderr or b"")
        raise
    (out/f"{label}.stdout").write_bytes(r.stdout)
    (out/f"{label}.stderr").write_bytes(r.stderr)
    print(f"{label} exit={r.returncode}", flush=True)
    print(r.stderr.decode(errors="replace")[-12000:], flush=True)
    return r


def synthetic(root):
    # The same real registry dependency and exact crate checksum from project lock.
    lock = tomllib.loads((root/"source"/"src-tauri"/"Cargo.lock").read_text())
    matches = [p for p in lock["package"] if p["name"]=="unicode-ident" and p["version"]==UNICODE_VERSION]
    assert len(matches)==1 and matches[0]["source"]=="registry+https://github.com/rust-lang/crates.io-index"
    assert matches[0]["checksum"]==UNICODE_CHECKSUM
    probe=root/"dep-info-probe"
    probe.mkdir(mode=0o700)
    (probe/"src").mkdir(mode=0o700)
    (probe/"Cargo.toml").write_text(
        '[package]\nname = "ge458-depinfo-probe"\nversion = "0.0.0"\nedition = "2021"\n'
        '[dependencies]\nunicode-ident = "=1.0.24"\n')
    (probe/"Cargo.lock").write_text(
        'version = 4\n\n[[package]]\nname = "ge458-depinfo-probe"\nversion = "0.0.0"\n'
        'dependencies = ["unicode-ident"]\n\n[[package]]\nname = "unicode-ident"\nversion = "1.0.24"\n'
        'source = "registry+https://github.com/rust-lang/crates.io-index"\n'
        f'checksum = "{UNICODE_CHECKSUM}"\n')
    (probe/"src"/"lib.rs").write_text("pub fn fixture()->bool{unicode_ident::is_xid_start('x')}\n"
                                      "#[test] fn probe(){assert!(fixture());}\n")
    (root/"probe-target").mkdir(mode=0o700)
    return probe


def probe_cargo(root, toolchain, sdk, home, out, label):
    probe=synthetic(root)
    lock_before=digest(probe/"Cargo.lock")
    policy=root/"build.sb"
    text=build_policy(root,toolchain,home)
    if policy.exists():
        assert policy.is_file() and not policy.is_symlink() and policy.read_text()==text
    else:
        policy.write_text(text)
    shutil.copyfile(policy,out/f"{label}.sb")
    env=build_env(root,toolchain,sdk,root/"probe-target")
    command=[SANDBOX,"-f",policy,toolchain/"bin"/"cargo","test","--locked","--offline",
             "--target",TARGET,"--lib","--no-run","--manifest-path",probe/"Cargo.toml","--message-format=json"]
    result=invoke(command,probe,env,out,label,120)
    assert digest(probe/"Cargo.lock")==lock_before
    records=[json.loads(line) for line in result.stdout.decode().splitlines()]
    finished=[r for r in records if r.get("reason")=="build-finished"]
    assert len(finished)==1
    return result,records,finished[0]["success"],lock_before,digest(policy)


SCOPE_PROBE = r"""
import errno,os,pathlib,socket
root=pathlib.Path(os.environ["GE_SCOPE_BUILD"])
p=root/"scope-positive"
with p.open("xb") as f:f.write(b"synthetic build scope")
assert p.read_bytes()==b"synthetic build scope";p.unlink()
home_sentinel=pathlib.Path(os.environ["GE_SCOPE_HOME_SENTINEL"])
sibling=pathlib.Path(os.environ["GE_SCOPE_SIBLING"])
for path,mode in [(home_sentinel,"rb"),(home_sentinel,"r+b"),(sibling,"r+b")]:
    try:
        with path.open(mode):raise AssertionError("unexpected out-of-scope access")
    except OSError as e:assert e.errno in (errno.EPERM,errno.EACCES),repr(e)
try:
    with socket.create_connection(("127.0.0.1",int(os.environ["GE_SCOPE_PORT"])),timeout=2):
        raise AssertionError("sandbox allowed network")
except OSError as e:assert e.errno in (errno.EPERM,errno.EACCES),repr(e)
print("GE_MACOS_BUILD_SCOPE_OK")
"""


def qualify_scope(old,new,toolchain,sdk,home,out):
    # Actual HOME sentinel is inside the old authorized synthetic build root;
    # sibling is under the new private parent but OUTSIDE the new build root.
    assert old.is_relative_to(home) and not new.is_relative_to(home)
    home_sentinel=old/"scope-home-sentinel";sibling=new.parent/"scope-sibling-sentinel"
    for p in (home_sentinel,sibling):
        with p.open("xb") as f:f.write(b"owned synthetic scope sentinel")
        p.chmod(0o600)
        assert p.read_bytes()==b"owned synthetic scope sentinel"
        with p.open("r+b"):pass
    policy=new/"build.sb";policy.write_text(build_policy(new,toolchain,home))
    env=build_env(new,toolchain,sdk,new/"target")
    with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1",0));listener.listen(2);listener.settimeout(2)
        port=listener.getsockname()[1]
        assert port>1023
        with socket.create_connection(("127.0.0.1",port),timeout=2):
            peer,addr=listener.accept()
            with peer:assert addr[0]=="127.0.0.1"
        env.update(GE_SCOPE_BUILD=str(new),GE_SCOPE_HOME_SENTINEL=str(home_sentinel),
                   GE_SCOPE_SIBLING=str(sibling),GE_SCOPE_PORT=str(port))
        result=invoke([SANDBOX,"-f",policy,PYTHON,"-c",SCOPE_PROBE],new,env,out,"build-new-scope",30)
        assert result.returncode==0 and result.stdout.decode().splitlines().count("GE_MACOS_BUILD_SCOPE_OK")==1
    for p in (home_sentinel,sibling):assert p.read_bytes()==b"owned synthetic scope sentinel"
    return digest(policy)


def run():
    os.umask(0o077)
    assert sys.platform=="darwin" and platform.machine()=="x86_64"
    assert os.getuid()!=0 and os.getuid()==os.geteuid() and os.getgid()==os.getegid()
    e=os.environ
    old=Path(e["GE_BUILD_ROOT"]);out=Path(e["GE_EVIDENCE"])
    toolchain=Path(e["GE_TOOLCHAIN"]);sdk=Path(e["GE_SDK"]);home=Path(e["HOME"]).resolve(strict=True)
    workspace=Path(e["GITHUB_WORKSPACE"]).resolve(strict=True)
    run_id=e["GITHUB_RUN_ID"];attempt=e["GITHUB_RUN_ATTEMPT"]
    assert re.fullmatch(r"[1-9][0-9]*",run_id) and attempt=="1"
    for p in (old,out,toolchain,sdk,home,workspace):strict_path(p)
    owned(old);owned(out)
    assert old.is_relative_to(home)
    assert old.name==f"ge458-macos-build-{run_id}-{attempt}"
    assert not (old/"build.sb").exists() and not (old/"dep-info-probe").exists()
    # Actual compiler and project lock identities were verified upstream.
    source=json.loads((out/"source.json").read_text())
    assert source["sourceSha"]==e["GITHUB_SHA"] and source["runId"]==run_id
    assert digest(old/"source"/"src-tauri"/"Cargo.lock")==source["cargoLockSha256"]
    old_result,old_records,old_success,old_lock,old_policy=probe_cargo(old,toolchain,sdk,home,out,"cargo-old-depinfo")
    old_error=old_result.stderr.decode()
    # Require the same exact post-rustc Cargo error on the actual registry
    # dependency. A different failure OR old success stops; no guessing.
    old_pattern=(r"(?m)^error: could not parse/generate dep info at: "+re.escape(str(old/"probe-target"))+
                 r"/[^\n]*unicode_ident-[a-f0-9]+\.d\n[ \t]*\nCaused by:\n[ \t]+Operation not permitted \(os error 1\)[ \t]*$")
    assert old_result.returncode==101 and old_success is False
    assert re.search(old_pattern,old_error)
    assert not re.search(r"could not compile|error\[E\d+\]",old_error)
    # No broad HOME read exception; /private/tmp itself is NEVER a writable
    # sandbox grant. Create new private run-owned canonical parent.
    temp=Path("/private/tmp").resolve(strict=True)
    assert temp==Path("/private/tmp") and not temp.is_relative_to(home)
    isolation=Path(tempfile.mkdtemp(prefix=f"ge458-macos-isolation-{run_id}-{attempt}-",dir=temp))
    owned(isolation);assert isolation.parent==temp
    new=isolation/"build";new.mkdir(mode=0o700);owned(new)
    for child in ("source","home","cargo-home","target","tmp"):
        p=new/child;p.mkdir(mode=0o700);owned(p)
    # Exact public source rematerialized from approved archive, not old dirty probe output.
    with tempfile.TemporaryFile(dir=new) as archive:
        subprocess.run(["/usr/local/bin/git","archive","--format=tar","HEAD"],cwd=workspace,stdout=archive,check=True)
        archive.seek(0)
        subprocess.run(["/usr/bin/tar","-x","-C",str(new/"source")],stdin=archive,check=True)
    verifier=new/"verify-source.py";shutil.copyfile(old/"verify-source.py",verifier)
    assert digest(verifier)==digest(old/"verify-source.py")
    confirmed=subprocess.check_output([sys.executable,"-B",str(verifier),str(new/"source")],cwd=workspace)
    (out/"source-before-new-build.txt").write_bytes(confirmed)
    (new/"source"/"dist").mkdir()
    (new/"source"/"dist"/"index.html").write_text("<!doctype html>\n")
    assert digest(new/"source"/"src-tauri"/"Cargo.lock")==source["cargoLockSha256"]
    # Fresh locked public fetch into this new private cache, never host HOME cache.
    env=build_env(new,toolchain,sdk,new/"target")
    fetched=invoke([toolchain/"bin"/"cargo","fetch","--locked","--target",TARGET,
                    "--manifest-path",new/"source"/"src-tauri"/"Cargo.toml"],new/"source",env,out,"cargo-new-fetch",180)
    assert fetched.returncode==0
    scope_sha=qualify_scope(old,new,toolchain,sdk,home,out)
    new_result,new_records,new_success,new_lock,new_policy=probe_cargo(new,toolchain,sdk,home,out,"cargo-new-depinfo")
    assert scope_sha==new_policy and old_lock==new_lock and new_result.returncode==0 and new_success is True
    unicode=[r for r in new_records if r.get("reason")=="compiler-artifact" and r.get("target",{}).get("name")=="unicode_ident"]
    assert len(unicode)==1 and unicode[0]["fresh"] is False
    u=unicode[0]
    assert u["package_id"]==f"registry+https://github.com/rust-lang/crates.io-index#unicode-ident@{UNICODE_VERSION}"
    manifest=Path(u["manifest_path"]);assert manifest.name=="Cargo.toml" and manifest.parent.name==f"unicode-ident-{UNICODE_VERSION}"
    assert manifest.resolve(strict=True)==manifest and manifest.is_relative_to(new/"cargo-home"/"registry"/"src")
    exact=[r for r in new_records if r.get("reason")=="compiler-artifact" and r.get("target",{}).get("name")=="ge458_depinfo_probe" and r.get("profile",{}).get("test") is True and r.get("executable")]
    assert len(exact)==1 and exact[0]["fresh"] is False
    selected=exact[0];probe=new/"dep-info-probe"
    assert selected["package_id"]==f"path+file://{probe}#{PACKAGE}@0.0.0"
    assert selected["manifest_path"]==str(probe/"Cargo.toml") and selected["target"]["src_path"]==str(probe/"src"/"lib.rs")
    assert selected["target"]["test"] is True and selected["filenames"]==[selected["executable"]]
    path=Path(selected["executable"]);assert path.resolve(strict=True)==path and path.is_relative_to(new/"probe-target")
    assert path.is_file() and os.access(path,os.X_OK)
    # Full build target remains freshly empty; probe uses separate target dir.
    assert next((new/"target").iterdir(),None) is None
    receipt={"sourceSha":source["sourceSha"],"sourceTree":source["sourceTree"],"runId":run_id,"attempt":attempt,
             "oldBuildRoot":str(old),"newBuildRoot":str(new),"isolatedParent":str(isolation),
             "oldExactCargoDepInfoEPERM":True,"newExactCargoDepInfoPassed":True,"sameLockedRegistryDependency":True,
             "unicodeIdentChecksum":UNICODE_CHECKSUM,"syntheticLockSha256":new_lock,"oldSandboxSha256":old_policy,
             "newSandboxSha256":new_policy,"actualNewBuildScopeVerified":True,"homeReadDenied":True,
             "outsideWriteDenied":True,"networkDenied":True,"insideWriteVerified":True,
             "fullBuildTargetEmpty":True,"diagnosticOnly":True,"caseAdmitted":False}
    (out/"build-root-differential.json").write_text(json.dumps(receipt,indent=2)+"\n")
    print("GE_MACOS_DEPINFO_DIFFERENTIAL "+json.dumps(receipt,sort_keys=True),flush=True)
    # Only actual qualified differential can select new root for subsequent full compile.
    with open(e["GITHUB_ENV"],"a") as f:f.write(f"GE_BUILD_ROOT={new}\nGE_ISOLATION_ROOT={isolation}\n")


if __name__=="__main__":
    run()
