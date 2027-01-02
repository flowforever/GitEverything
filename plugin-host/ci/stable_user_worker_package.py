#!/usr/bin/env python3
"""Controlled fork-stable fixed user-mode Worker packaging. No release, App
or Worker execution, account credentials, detached/protected trust authority.
The protected stable bundle job retains compile-input and package validation.
The exact owner-dispatched Mac producers may stage one thin raw Worker each;
only separately authenticated same-attempt transport can rebind that raw Worker
into the protected consumer's own exact config/manifests/compile pins.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import struct
import subprocess
import sys
import tempfile
import tomllib

import preview_worker_package as stage
import preview_worker_resources as custody
import preview_worker_linux_static as static

ROOT=stage.ROOT
require=stage.require
ID="io.github.flowforever.gitdesktop"
BIN="gitdesktop-flowforever"
WORKFLOW=".github/workflows/fork-stable-release.yml"
ENDPOINT="https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json"
RESOURCE="worker-resources-v1"
SCHEMA="fork-stable-user-worker-inclusion-v1"
RECEIPT="fork-stable-worker-inclusion.json"
CONFIG="fork-stable-worker-config.json"
BASE="fork-stable-config.json"
SIDECAR_RESOURCE="sidecar-resources-v1/linux-x86_64"
SIDECAR_NAME="ge-worktree-status-sidecar"
SIDECAR_PIN="GE_USER_SIDECAR_MANIFEST_SHA256_LINUX_X64"
SIDECAR_TARGET="x86_64-unknown-linux-musl"
# The pinned linuxdeploy treats Rust's default static PIE (PT_DYNAMIC,
# no PT_INTERP) as dynamic and rewrites its RPATH after manifest sealing.
# Compile a genuinely static ET_EXEC before sealing, never reseal a
# modified packaged file or change the original manifest after packaging.
SIDECAR_FLAGS=("-C","target-feature=+crt-static","-C","relocation-model=static","-C","link-arg=-no-pie")
SIDECAR_MAX=16*1024*1024
SIDECAR_WORKSPACE="examples/plugins/rust-worktree-status-reference"
SIDECAR_LOCK_GIT="627613b2cfd7bfe66c2592faa44c6bb9a1c98d0c"
SIDECAR_PATHS=("sidecar-manifest.json",SIDECAR_NAME)
SLOTS={"linux":("x86_64",),"windows":("x86_64",),"macos":("x86_64","aarch64")}
RUNNERS={"linux":("Linux","X64"),"windows":("Windows","X64"),"macos":("macOS","X64")}
PINS={("linux","x86_64"):"GE_USER_WORKER_MANIFEST_SHA256_LINUX_X64",
      ("windows","x86_64"):"GE_USER_WORKER_MANIFEST_SHA256_WINDOWS_X64",
      ("macos","x86_64"):"GE_USER_WORKER_MANIFEST_SHA256_MACOS_X64",
      ("macos","aarch64"):"GE_USER_WORKER_MANIFEST_SHA256_MACOS_ARM64"}
FORBIDDEN=("TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD","APPLE_CERTIFICATE",
           "APPLE_SIGNING_IDENTITY","APPLE_API_KEY","GITDESKTOP_REFACTOR_PREVIEW",
           "VITE_GITDESKTOP_REFACTOR_PREVIEW","GE_PREVIEW_WORKER_CANDIDATE",
           "GE_USER_WORKER_MANIFEST_SHA256","GITDESKTOP_USER_LOCAL_HARNESS","GITDESKTOP_FORK_STABLE","GH_TOKEN","GITHUB_TOKEN",
           "VITE_GITDESKTOP_FORK_STABLE","RUSTFLAGS","CARGO_ENCODED_RUSTFLAGS","RUSTC",
           "RUSTC_WRAPPER","RUSTC_WORKSPACE_WRAPPER","CARGO_BUILD_TARGET","CARGO_TARGET_DIR")
def sha(raw):return hashlib.sha256(raw).hexdigest()
def git(*args):return stage.run("git",*args)
def sha40(x):return isinstance(x,str) and re.fullmatch("[a-f0-9]{40}",x) is not None
def sha64(x):return isinstance(x,str) and re.fullmatch("[a-f0-9]{64}",x) is not None and x!="0"*64
def product(slot):return "GitDesktop Flowforever" if slot=="windows" else "GitEverything"
def expected_targets(slot):
    require(slot in SLOTS,"unsupported stable slot")
    return [(slot,arch) for arch in SLOTS[slot]]
def scope_env(e,slot,mode):
    require(mode in ("stage","inspect") and slot in SLOTS,"invalid stable mode/slot")
    require(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and
            e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and
            e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_ACTOR_ID")=="1191872" and
            e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")=="refs/heads/master" and
            e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@refs/heads/master" and
            e.get("GE_STABLE_USER_WORKER_SLOT")==slot and (e.get("RUNNER_OS"),e.get("RUNNER_ARCH"))==RUNNERS[slot],
            "not exact authorized stable bundle scope")
    require(not any(e.get(k) for k in FORBIDDEN),"foreign override or signing secret in Worker helper")
    require(not any(v for k,v in e.items() if k.startswith(("CARGO_TARGET_","CARGO_PROFILE_","CC_","CXX_","AR_","CFLAGS_","RUSTFLAGS_"))),
            "ambient Worker compile override")
    require(all(sha40(e.get(k)) for k in ("FORK_STABLE_SOURCE_SHA","FORK_STABLE_SOURCE_TREE","FORK_STABLE_WORKFLOW_BLOB",
                                          "GITHUB_WORKFLOW_SHA")) and
            all(re.fullmatch("[1-9][0-9]{0,18}",e.get(k,"")) for k in ("GITHUB_RUN_ID","GITHUB_RUN_NUMBER","GITHUB_RUN_ATTEMPT")) and
            re.fullmatch(r"(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})",e.get("FORK_STABLE_VERSION","")),
            "invalid exact stable build identity")
    applicable={PINS[t] for t in expected_targets(slot)}
    require((mode=="inspect" and slot=="linux" and sha64(e.get(SIDECAR_PIN))) or
            ((mode=="stage" or slot!="linux") and SIDECAR_PIN not in e),"foreign or missing Linux Sidecar compile pin")
    if mode=="stage":
        require(all(k not in e for k in PINS.values()),"foreign preexisting stable Worker compile pin")
    else:
        require(all(sha64(e.get(k)) for k in applicable) and all(k not in e for k in set(PINS.values())-applicable),
                "wrong target-specific stable Worker pins")
def scope(slot,mode):
    e=os.environ;scope_env(e,slot,mode)
    source,tree=git("rev-parse","HEAD"),git("rev-parse","HEAD^{tree}")
    require(source==e["FORK_STABLE_SOURCE_SHA"] and tree==e["FORK_STABLE_SOURCE_TREE"] and
            git("rev-parse","HEAD:"+WORKFLOW)==e["FORK_STABLE_WORKFLOW_BLOB"] and not git("diff","--name-only","HEAD"),
            "wrong exact planned stable tracked source/tree/workflow")
    host=stage.native_target()
    require(host==(slot,"x86_64"),"foreign stable native bundle host")
    temp=Path(e["RUNNER_TEMP"]).resolve(strict=True)
    require(custody.dir_exact(temp)==temp,"foreign runner temp")
    stage.verify_lock(ROOT)
    return source,tree,temp
def output(temp,platform,arch):return temp/f"ge-stable-worker-stage-{platform}-{arch}"
def paths(platform,arch):return custody.exact_paths(platform,arch)
def destination(platform,arch,rel):return f"{RESOURCE}/{platform}-{arch}/{rel}"
def resource_plan(config,temp,slot,version,pubkey):
    # The existing protected planner creates this exact base config. Only
    # resource mapping is augmented; updater/hook/identity untouched.
    require(config.get("identifier")==ID and config.get("productName")==product(slot) and config.get("mainBinaryName")==BIN
            and config.get("version")==version,"wrong canonical stable App identity")
    bundle=config.get("bundle",{})
    require(bundle.get("resources")==custody.BASE_RESOURCES and bundle.get("createUpdaterArtifacts") is (slot!="macos"),
            "wrong existing stable base bundle")
    require(config.get("plugins",{}).get("updater")=={"endpoints":[ENDPOINT],"pubkey":pubkey,"requireSignedVersion":True}
            and isinstance(pubkey,str) and bool(pubkey),"wrong existing stable updater config")
    if slot=="macos":
        require(bundle.get("macOS")=={"bundleVersion":version,"signingIdentity":"-","infoPlist":"native/FinderInfo.plist"},
                "wrong existing Mac stable bundle")
    if slot=="windows":
        require(bundle.get("windows")=={"nsis":{"installerHooks":"windows/folder-menu.nsh"}},"wrong existing Windows stable hooks")
    mapping={}
    for platform,arch in expected_targets(slot):
        for rel in paths(platform,arch):
            mapping[str(output(temp,platform,arch)/"candidate-resources"/Path(rel))]=destination(platform,arch,rel)
    if slot=="linux":
        for rel in SIDECAR_PATHS:mapping[str(sidecar_payload(temp)/rel)]=f"{SIDECAR_RESOURCE}/{rel}"
    require(len(mapping)==3*len(expected_targets(slot))+(2 if slot=="linux" else 0) and len(set(mapping.values()))==len(mapping) and
            not set(mapping)&set(custody.BASE_RESOURCES),"duplicate stable Worker resource")
    result=copy.deepcopy(config);result["bundle"]["resources"]={**custody.BASE_RESOURCES,**mapping};return result
def metadata(temp,slot,source,tree,config):
    raw=custody.held(temp/CONFIG,custody.METADATA_MAX,contents=True)
    require(json.loads(raw["raw"])==config and stage.canonical(config)==raw["raw"],"stable config changed")
    build=stage.exact_json(temp/"fork-stable-build.json")
    require(build=={"commit":source,"version":os.environ["FORK_STABLE_VERSION"],"slot":slot,
                    "attempt":int(os.environ["GITHUB_RUN_ATTEMPT"])},"foreign stable build config")
    source_version=tomllib.loads((ROOT/"src-tauri/Cargo.toml").read_text())["package"]["version"]
    require(source_version==json.loads((ROOT/"package.json").read_bytes())["version"],"App source version mismatch")
    return {"schemaVersion":1,"channel":"fork-stable","sourceSha":source,"sourceTree":tree,
            "sourceVersion":source_version,"bundleVersion":build["version"],"appIdentifier":ID,
            "runNumber":int(os.environ["GITHUB_RUN_NUMBER"]),"runAttempt":build["attempt"],
            "appConfigSha256":raw["sha256"],"appCargoManifestSha256":stage.file_sha(ROOT/"src-tauri/Cargo.toml"),
            "appCargoLockSha256":stage.file_sha(ROOT/"src-tauri/Cargo.lock"),
            "frontendPackageSha256":stage.file_sha(ROOT/"package.json"),"frontendLockSha256":stage.file_sha(ROOT/"pnpm-lock.yaml")}
def manifest_for(identity,binary,platform,arch):
    require(identity["channel"]=="fork-stable" and identity["appIdentifier"]==ID and identity["platform"]==platform and
            identity["arch"]==arch and stage.header_ok(platform,arch,binary["header"]) and
            (platform=="windows" or binary["mode"]&0o111) and 0<binary["bytes"]<=stage.MAX and sha64(binary["sha256"]),
            "wrong exact stable Worker identity/header/mode")
    return {"appIdentifier":ID,"bundleVersion":identity["bundleVersion"],"sourceVersion":identity["sourceVersion"],
            "appManifestSha256":sha(stage.canonical(identity)),"workerVersion":"0.1.0","workerLockSha256":stage.LOCK,
            "platform":platform,"arch":arch,"abi":stage.ABI,"requestMagic":stage.REQ,"responseMagic":stage.RESP,
            "relativePath":paths(platform,arch)[2],"bytes":binary["bytes"],"binarySha256":binary["sha256"]}
def normal_runtime_graph(target):
    # Pin presentation: rust-toolchain sets CARGO_TERM_COLOR=always on bundle jobs.
    return stage.run("cargo","+1.98.0","tree","--color","never","--locked",
                     "--manifest-path","plugin-host/Cargo.toml","--target",target,"--edges","normal")
def stage_one(temp,common,platform,arch):
    out=output(temp,platform,arch);out.mkdir(mode=0o700)
    triple=stage.TARGETS[(platform,arch)]
    host=stage.TARGETS[(platform,"x86_64")]
    linux=None
    if platform=="linux":
        exe,rust,graph,linux=static.build(ROOT,out,arch)
        target=linux["target"]
    else:
        rust=stage.run("rustc","+1.98.0","-Vv")
        require("release: 1.98.0" in rust.splitlines() and "commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea" in rust.splitlines()
                and f"host: {host}" in rust.splitlines(),"wrong stable Worker compiler")
        cargo=("cargo","+1.98.0")
        require(triple in stage.run("rustup","target","list","--toolchain","1.98.0","--installed").splitlines(),"missing exact Worker target std")
        graph=normal_runtime_graph(triple)
        require("wasmtime v52.0.1" in graph and "wasmtime-wasi" not in graph,"wrong locked runtime graph")
        stage.run(*cargo,"build","--locked","--release","--manifest-path","plugin-host/Cargo.toml","--target",triple,
                  "--target-dir",str(out/"cargo-target"),"--bin","ge-plugin-host","--jobs","2")
        target=triple;exe=out/"cargo-target"/triple/"release"/("ge-plugin-host.exe" if platform=="windows" else "ge-plugin-host")
    require("commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea" in rust.splitlines(),"wrong exact Worker compiler revision")
    stage.verify_lock(ROOT)
    payload=out/"candidate-resources";(payload/"workers").mkdir(parents=True)
    rel=paths(platform,arch);worker=payload/rel[2]
    n,digest=stage.copy_cargo_output(exe,worker,out,target,platform)
    binary=custody.held(worker,stage.MAX)
    require((n,digest)==(binary["bytes"],binary["sha256"]),"stable Worker copy differs")
    identity={**common,"platform":platform,"arch":arch}
    manifest=manifest_for(identity,binary,platform,arch)
    stage.write_new(payload/rel[0],stage.canonical(identity));stage.write_new(payload/rel[1],stage.canonical(manifest))
    stage.write_new(out/"normal-runtime-tree.txt",(graph+"\n").encode())
    if linux is not None:
        linux["checks"]=[static.held(worker,out/"static-elf-inspector",arch,page,ROOT,dict(os.environ)) for page in (4096,16384,65536)]
        require(all(c["sha256"]==digest and c["bytes"]==n for c in linux["checks"]),"stable static stage drift")
    stage.write_new(out/"stage.json",stage.canonical({"schemaVersion":1,"scope":"stable-user-worker-stage-only",
        "runId":int(os.environ["GITHUB_RUN_ID"]),"runAttempt":identity["runAttempt"],"sourceSha":identity["sourceSha"],
        "sourceTree":identity["sourceTree"],"nativeTarget":target,"rustc":rust,"graphSha256":sha((graph+"\n").encode()),
        "manifestSha256":sha(stage.canonical(manifest)),"identitySha256":sha(stage.canonical(identity)),
        "binarySha256":digest,"binaryBytes":n,"workerLockSha256":stage.LOCK,"linuxStatic":linux,
        "packageInclusionVerified":False,"executionAuthorized":False,"protectedTrust":False}))
def verify_stage(temp,common,platform,arch):
    out=custody.dir_exact(output(temp,platform,arch));payload=custody.dir_exact(out/"candidate-resources")
    workers=custody.dir_exact(payload/"workers");rel=paths(platform,arch)
    require({x.name for x in payload.iterdir()}=={"app-identity.json","worker-manifest.json","workers"} and
            {x.name for x in workers.iterdir()}=={Path(rel[2]).name},"wrong stable staged resource roster")
    identity,ir=custody.raw_json(payload/rel[0]);manifest,mr=custody.raw_json(payload/rel[1]);proof,_=custody.raw_json(out/"stage.json")
    binary=custody.held(payload/rel[2],stage.MAX)
    expected={**common,"platform":platform,"arch":arch}
    graph=custody.held(out/"normal-runtime-tree.txt",2*1024*1024,contents=True)
    text=graph["raw"].decode("utf-8")
    target=static.targets(arch)[1] if platform=="linux" else stage.TARGETS[(platform,arch)]
    require(identity==expected and manifest==manifest_for(identity,binary,platform,arch) and
            "wasmtime v52.0.1" in text and "wasmtime-wasi" not in text and
            proof.get("schemaVersion")==1 and proof.get("scope")=="stable-user-worker-stage-only" and
            proof.get("runId")==int(os.environ["GITHUB_RUN_ID"]) and proof.get("runAttempt")==identity["runAttempt"] and
            proof.get("sourceSha")==identity["sourceSha"] and proof.get("sourceTree")==identity["sourceTree"] and
            proof.get("nativeTarget")==target and "release: 1.98.0" in proof.get("rustc","").splitlines() and
            "commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea" in proof.get("rustc","").splitlines() and
            f"host: {stage.TARGETS[(platform,'x86_64')]}" in proof.get("rustc","").splitlines() and
            proof.get("graphSha256")==graph["sha256"] and proof.get("manifestSha256")==mr["sha256"] and
            proof.get("identitySha256")==ir["sha256"] and proof.get("binaryBytes")==binary["bytes"] and
            proof.get("binarySha256")==binary["sha256"] and proof.get("workerLockSha256")==stage.LOCK and
            all(proof.get(k) is False for k in ("packageInclusionVerified","executionAuthorized","protectedTrust")),
            "stable staged Worker proof differs")
    if platform=="linux":
        lin=proof.get("linuxStatic");require(isinstance(lin,dict) and lin.get("target")==target and
            lin.get("parserSha256")==static.PARSER_SHA and lin.get("shimSha256")==static.sha(ROOT/static.SHIM) and
            lin.get("inspectorBinarySha256")==static.sha(out/"static-elf-inspector") and
            lin.get("strictStaticElfLayout") is True and lin.get("rustflags")==list(static.FLAGS),
            "missing static Worker proof (no dynamic fallback)")
        now=[static.held(payload/rel[2],out/"static-elf-inspector",arch,page,ROOT,dict(os.environ)) for page in (4096,16384,65536)]
        require(now==lin.get("checks") and all(c["sha256"]==binary["sha256"] and c["bytes"]==binary["bytes"] for c in now),"static stage proof changed")
    else:require(proof.get("linuxStatic") is None,"foreign stable static proof")
    return {"platform":platform,"arch":arch,"nativeTarget":target,"manifestSha256":mr["sha256"],
            "identitySha256":ir["sha256"],"binarySha256":binary["sha256"],"binaryBytes":binary["bytes"]},payload
def sidecar_payload(temp):return temp/"ge-stable-sidecar-stage"/"candidate-resources"
def sidecar_inputs():
    ws=ROOT/SIDECAR_WORKSPACE
    # Exact reviewed local-only lock closure. A changed lock must be reviewed,
    # never auto-generated or silently substituted at packaging time.
    lock=ws/"Cargo.lock"
    require(git("rev-parse","HEAD:"+SIDECAR_WORKSPACE+"/Cargo.lock")==SIDECAR_LOCK_GIT and
            git("hash-object",str(lock))==SIDECAR_LOCK_GIT,"unexpected Sidecar lock")
    value=tomllib.loads(lock.read_text(encoding="utf-8"))
    require(value=={"version":4,"package":[
        {"name":"ge-worktree-status-contract","version":"0.1.0"},
        {"name":"ge-worktree-status-guest","version":"0.1.0","dependencies":["ge-worktree-status-contract"]},
        {"name":"ge-worktree-status-host-reference","version":"0.1.0","dependencies":["ge-worktree-status-contract"]},
        {"name":SIDECAR_NAME,"version":"0.1.0","dependencies":["ge-worktree-status-contract"]}]},"unexpected Sidecar lock closure")
    return ws
def sidecar_elf(raw):
    require(len(raw)>=64 and raw[:7]==b"\x7fELF\x02\x01\x01","not Linux x64 Sidecar ELF")
    kind,machine=struct.unpack_from("<HH",raw,16)
    off=struct.unpack_from("<Q",raw,32)[0]
    size,entry,count=struct.unpack_from("<HHH",raw,52)
    require(kind==2 and machine==62 and size==64 and entry==56 and 0<count<=128 and off>=64 and
            off+entry*count<=len(raw),"invalid Sidecar ELF program headers")
    types=[struct.unpack_from("<I",raw,off+entry*i)[0] for i in range(count)]
    require(1 in types and 2 not in types and 3 not in types,"Sidecar must be static without dynamic segment or external ELF interpreter")
def sidecar_manifest(binary):
    raw=binary["raw"];sidecar_elf(raw)
    require(binary["bytes"]==len(raw) and 0<len(raw)<=SIDECAR_MAX and binary["sha256"]==sha(raw) and
            binary["mode"]&0o111,"invalid staged Sidecar binary")
    return {"schema":1,"id":"giteverything.worktree-status-sidecar","version":"0.1.0","target":"linux-x86_64",
            "protocol":"worktree-status-v1-confined","file":SIDECAR_NAME,"sha256":binary["sha256"],"bytes":binary["bytes"]}
def copy_sidecar(exe,dest,output):
    require(exe==output/"cargo-target"/SIDECAR_TARGET/"release"/SIDECAR_NAME and
            exe.resolve(strict=True)==exe and dest.parent.resolve(strict=True)==dest.parent and not dest.exists(),
            "unexpected Sidecar Cargo/stage path")
    def key(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
    before=exe.lstat()
    fd=os.open(exe,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        require(stat.S_ISREG(before.st_mode) and before.st_nlink in (1,2) and 0<before.st_size<=SIDECAR_MAX and
                key(before)==key(os.fstat(fd)),"invalid Sidecar Cargo identity")
        def read():
            raw=bytearray()
            while len(raw)<before.st_size:
                block=os.read(fd,min(before.st_size-len(raw),1024*1024));require(bool(block),"truncated Sidecar Cargo output");raw.extend(block)
            require(os.read(fd,1)==b"" and key(before)==key(os.fstat(fd))==key(exe.lstat()),"Sidecar Cargo output changed")
            return bytes(raw)
        raw=read();os.lseek(fd,0,os.SEEK_SET);require(read()==raw,"Sidecar Cargo reread changed")
        sidecar_elf(raw)
        with dest.open("xb") as f:
            require(f.write(raw)==len(raw),"short Sidecar stage write");f.flush();os.fsync(f.fileno())
        dest.chmod(0o755)
        require(key(before)==key(os.fstat(fd))==key(exe.lstat()),"Sidecar Cargo output changed during copy")
        observed=custody.held(dest,SIDECAR_MAX,contents=True)
        require(observed["raw"]==raw,"Sidecar staged copy differs")
    finally:os.close(fd)
def stage_sidecar(temp):
    ws=sidecar_inputs()
    out=temp/"ge-stable-sidecar-stage";out.mkdir(mode=0o700)
    payload=sidecar_payload(temp);payload.mkdir(mode=0o700)
    rust=stage.run("rustc","+1.98.0","-Vv")
    require("release: 1.98.0" in rust.splitlines() and "commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea" in rust.splitlines() and
            "host: x86_64-unknown-linux-gnu" in rust.splitlines(),"wrong Sidecar compiler")
    require(SIDECAR_TARGET in stage.run("rustup","target","list","--toolchain","1.98.0","--installed").splitlines(),"missing Sidecar target")
    env=dict(os.environ);static.check_env(env)
    cargo_env=dict(env,CARGO_ENCODED_RUSTFLAGS="\x1f".join(SIDECAR_FLAGS))
    try:
        static.run(["cargo","+1.98.0","build","--locked","--offline","--release","--manifest-path",
                    str(ws/"sidecar/Cargo.toml"),"--package",SIDECAR_NAME,"--bin",SIDECAR_NAME,
                    "--target",SIDECAR_TARGET,"--target-dir",str(out/"cargo-target"),"--jobs","2"],ROOT,cargo_env)
    except subprocess.CalledProcessError as exc:
        raise ValueError("locked static Sidecar compilation failed:\n"+(exc.stderr or "")[-8192:]) from exc
    sidecar_inputs()
    dest=payload/SIDECAR_NAME
    copy_sidecar(out/"cargo-target"/SIDECAR_TARGET/"release"/SIDECAR_NAME,dest,out)
    binary=custody.held(dest,SIDECAR_MAX,contents=True);manifest=sidecar_manifest(binary)
    stage.write_new(payload/"sidecar-manifest.json",stage.canonical(manifest))
def verify_sidecar(temp):
    sidecar_inputs();payload=custody.dir_exact(sidecar_payload(temp))
    require({x.name for x in payload.iterdir()}==set(SIDECAR_PATHS),"unexpected Sidecar payload roster")
    manifest,mr=custody.raw_json(payload/"sidecar-manifest.json")
    binary=custody.held(payload/SIDECAR_NAME,SIDECAR_MAX,contents=True)
    require(manifest==sidecar_manifest(binary) and mr["raw"]==stage.canonical(manifest),"Sidecar manifest/custody changed")
    return {"target":"linux-x86_64","nativeTarget":SIDECAR_TARGET,"manifestSha256":mr["sha256"],
            "binarySha256":binary["sha256"],"binaryBytes":binary["bytes"]}
def inspect_sidecar(root,temp,row):
    require(row==verify_sidecar(temp),"Sidecar stage receipt changed")
    scope=custody.dir_exact(root/"sidecar-resources-v1")
    require({x.name for x in scope.iterdir()}=={"linux-x86_64"},"wrong packaged Sidecar target roster")
    sub=custody.dir_exact(root/SIDECAR_RESOURCE)
    require({x.name for x in sub.iterdir()}==set(SIDECAR_PATHS),"wrong packaged Sidecar roster")
    for rel,digest,limit in [("sidecar-manifest.json",row["manifestSha256"],custody.METADATA_MAX),
                              (SIDECAR_NAME,row["binarySha256"],SIDECAR_MAX)]:
        staged=custody.held(sidecar_payload(temp)/rel,limit,contents=True)
        packaged=custody.held(sub/rel,limit,contents=True)
        require(staged["sha256"]==digest==packaged["sha256"] and staged["raw"]==packaged["raw"],f"packaged Sidecar differs: {rel}, staged={staged['sha256']}, packaged={packaged['sha256']}")
        if rel==SIDECAR_NAME:sidecar_manifest(packaged)

def base_config(temp,slot):
    value=stage.exact_json(temp/BASE)
    return resource_plan(value,temp,slot,os.environ["FORK_STABLE_VERSION"],os.environ["GITDESKTOP_FORK_STABLE_UPDATER_PUBKEY"])
def build(slot):
    source,tree,temp=scope(slot,"stage")
    config=base_config(temp,slot);stage.write_new(temp/CONFIG,stage.canonical(config))
    common=metadata(temp,slot,source,tree,config)
    for platform,arch in expected_targets(slot):stage_one(temp,common,platform,arch)
    if slot=="linux":stage_sidecar(temp)
    require(scope(slot,"stage")[:2]==(source,tree) and metadata(temp,slot,source,tree,base_config(temp,slot))==common,"stable stage source/config drift")
    values=[]
    for platform,arch in expected_targets(slot):
        row,_=verify_stage(temp,common,platform,arch);values.append((PINS[(platform,arch)],row["manifestSha256"]))
    if slot=="linux":values.append((SIDECAR_PIN,verify_sidecar(temp)["manifestSha256"]))
    env_path=Path(os.environ["GITHUB_ENV"]);require(env_path.resolve(strict=True)==env_path and env_path.is_file() and not env_path.is_symlink(),"wrong runner compile env file")
    with env_path.open("a",encoding="utf-8",newline="\n") as f:
        for name,value in values:require(sha64(value),"invalid compile pin");f.write(f"{name}={value}\n")
def run(argv,*,cwd=ROOT):
    result=subprocess.run([str(x) for x in argv],cwd=cwd,check=True,capture_output=True,text=True,timeout=120)
    return result.stdout
def installer_for(slot):
    pattern={"linux":"src-tauri/target/release/bundle/appimage/*.AppImage","windows":"src-tauri/target/release/bundle/nsis/*.exe",
             "macos":"src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg"}[slot]
    candidates=list(ROOT.glob(pattern));require(len(candidates)==1,"expected exactly one stable installer")
    return stage.regular(candidates[0])
def inspect_root(root,slot,expected):
    root=custody.dir_exact(root);scope=root/RESOURCE
    if slot!="linux":
        absent=root/"sidecar-resources-v1"
        require(not absent.exists() and not absent.is_symlink(),"foreign packaged Sidecar platform")
    require(custody.dir_exact(scope)==scope and {x.name for x in scope.iterdir()}=={f"{p}-{a}" for p,a in expected_targets(slot)},"wrong packaged Worker target roster")
    for row,payload in expected:
        p,a=row["platform"],row["arch"];sub=custody.dir_exact(scope/f"{p}-{a}");rel=paths(p,a)
        require({x.name for x in sub.iterdir()}=={"app-identity.json","worker-manifest.json","workers"} and
                {x.name for x in custody.dir_exact(sub/"workers").iterdir()}=={Path(rel[2]).name},"wrong native packaged Worker roster")
        for r,digest,limit in [(rel[0],row["identitySha256"],custody.METADATA_MAX),(rel[1],row["manifestSha256"],custody.METADATA_MAX),(rel[2],row["binarySha256"],stage.MAX)]:
            staged=custody.held(payload/r,limit);packaged=custody.held(sub/r,limit)
            require(staged["sha256"]==digest==packaged["sha256"] and staged["bytes"]==packaged["bytes"],"packaged stable Worker differs")
            if r==rel[2]:require(stage.header_ok(p,a,packaged["header"]) and (p=="windows" or packaged["mode"]&0o111),"wrong packaged Worker target/mode")
def inspect(slot):
    source,tree,temp=scope(slot,"inspect");config=base_config(temp,slot);common=metadata(temp,slot,source,tree,config)
    expected=[verify_stage(temp,common,p,a) for p,a in expected_targets(slot)]
    sidecar=verify_sidecar(temp) if slot=="linux" else None
    if sidecar is not None:require(os.environ[SIDECAR_PIN]==sidecar["manifestSha256"],"compiled Linux Sidecar pin differs")
    require(all(os.environ[PINS[(r["platform"],r["arch"])]]==r["manifestSha256"] for r,_ in expected),"compiled target pin differs")
    installer=installer_for(slot);before=custody.held(installer,custody.INSTALLER_MAX)
    with tempfile.TemporaryDirectory(prefix="ge-stable-worker-package-",dir=temp) as d:
        extracted=Path(d).resolve(strict=True)
        if slot=="macos":
            run(["/usr/bin/hdiutil","verify",installer])
            run(["/usr/bin/hdiutil","attach","-readonly","-nobrowse","-mountpoint",extracted,installer])
            try:
                require([x.name for x in extracted.iterdir() if x.name.endswith(".app")]==["GitEverything.app"],"wrong stable DMG App")
                app=extracted/"GitEverything.app";plist=app/"Contents/Info.plist"
                for key,value in (("CFBundleShortVersionString",common["bundleVersion"]),("CFBundleIdentifier",ID),("CFBundleExecutable",BIN)):
                    require(run(["/usr/libexec/PlistBuddy","-c",f"Print :{key}",plist]).strip()==value,"wrong Mac stable App identity")
                exe=stage.regular(app/"Contents/MacOS"/BIN);require(set(run(["/usr/bin/lipo","-archs",exe]).split())=={"x86_64","arm64"},"not exact universal stable App")
                inspect_root(app/"Contents/Resources",slot,expected)
            finally:run(["/usr/bin/hdiutil","detach",extracted])
        elif slot=="windows":
            seven=Path(r"C:\Program Files\7-Zip\7z.exe");require(seven.is_file(),"missing fixed NSIS inspector")
            listing=run([seven,"l","-slt",installer]);require(len(listing)<=16*1024*1024,"oversize NSIS roster")
            names=[x[7:].replace("\\","/") for x in listing.splitlines() if x.startswith("Path = ")]
            require(not any(re.search(r"(?:^|/)sidecar-resources-v1(?:/|$)",name,re.IGNORECASE) for name in names),"foreign Windows Sidecar resource")
            literal=[BIN+".exe"]+[destination(p,a,r) for p,a in expected_targets(slot) for r in paths(p,a)]
            for name in literal:require([x for x in names if x.casefold()==name.casefold()]==[name],"missing/duplicate/aliased stable NSIS resource")
            # Exactly the previously observed literal file names, never the installer process or wildcard extraction.
            run([seven,"x","-y","-spd",f"-o{extracted}",installer,*[x.replace("/","\\") for x in literal]])
            stage.regular(extracted/(BIN+".exe"));inspect_root(extracted,slot,expected)
        else:
            # Known built AppImage extraction runtime only, no App launch.
            run([installer,"--appimage-extract"],cwd=extracted)
            root=custody.dir_exact(extracted/"squashfs-root");stage.regular(root/"usr/bin"/BIN)
            resources=root/"usr/lib/GitEverything"
            inspect_root(resources,slot,expected)
            inspect_sidecar(resources,temp,sidecar)
    after=custody.held(installer,custody.INSTALLER_MAX)
    require((before["sha256"],before["bytes"])==(after["sha256"],after["bytes"]) and scope(slot,"inspect")[:2]==(source,tree) and
            metadata(temp,slot,source,tree,base_config(temp,slot))==common,"stable installer/source/config changed")
    stage.write_new(temp/RECEIPT,stage.canonical({"schemaVersion":1,"scope":SCHEMA,"sourceSha":source,"sourceTree":tree,
        "slot":slot,"version":common["bundleVersion"],"runId":int(os.environ["GITHUB_RUN_ID"]),"attempt":common["runAttempt"],
        "appConfigSha256":common["appConfigSha256"],"installerSha256":after["sha256"],"installerBytes":after["bytes"],
        "targets":[r for r,_ in expected],"linuxSidecar":sidecar,"packageInclusionVerified":True,"compileInputPinsVerified":True,
        "nativeRuntimeVerified":False,"protectedTrust":False,"executionAuthorizedByReceipt":False}))
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["stage","inspect"]);p.add_argument("slot",choices=SLOTS);a=p.parse_args()
    (build if a.mode=="stage" else inspect)(a.slot)
if __name__=="__main__":main()
