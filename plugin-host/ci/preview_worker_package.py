#!/usr/bin/env python3
"""Preview-only native worker staging/evidence. Never launches the worker or app.

Inactive helper: do not call from stable CI or install resources until the
authenticated deployment/atomic launch/OS confinement gates are implemented.
"""
import argparse
import hashlib
import json
import os
import platform as host
import re
import shutil
import stat
import struct
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INITIAL_LOCK = "00de777ee0837b254962f2c78199648a8751b467a4a98c9dd774e3d992281d2e"
LOCK = "886472b38c20f838acaadb669db6771c023e3a8f406770793677c63edf33081c"
INITIAL_LOCK_PROOF = {
    "run": 52127610868, "attempt": 1, "job": 161186864309,
    "artifact": 17983467121, "archiveBytes": 8453,
    "archiveSha256": "5340a3d5125ea87829c7e08eccc0b93c6f5f84be26673c3d0026dc850b1013da",
    "source": "92d75e3d8af64990115e6a1ff8faadbfabcabbbb",
    "tree": "1fd2928175aff05b15a7c138b514cf0a7068a52d",
    "lockSha256": INITIAL_LOCK,
    "lockBytes": 34023,
    "manifestSha256": "59a8784ddf2b54dedcb22f722efb459c8aa771f8c70f2859605bdd629f415ba0",
}
# The initial resolver artifact is historical. These exact current source
# objects were independently compared to the actual successful --locked
# Linux standalone synthetic Worker compile; that is not a release build,
# signed artifact, or a new resolver claim.
LOCK_PROOF = {
    "scope": "current-exact-source-locked-debug-compilation-only",
    "run": 52445288561, "attempt": 1, "job": 162238150994,
    "artifact": 18113322220, "archiveBytes": 18853,
    "archiveSha256": "7be395349871d45966bdd38e0082682822515cfd4d781c7d6ee3d73da41c76c4",
    "source": "e3ab7b1b5cc31ec090958b17daa1df40ff165ef7",
    "tree": "0bbd1860b9ecfc567f5d2f91901a0b0def9dbd91",
    "manifestBlob": "5740f116fa33cbc95c3ca7fb20ce59c111862781",
    "lockBlob": "2368a59d353ce31fa642405d47886cfde67e18e7",
    "lockSha256": LOCK, "lockBytes": 34080,
    "manifestSha256": "248cc77e8b2fc5af20a0b1641720976ceb2e42fa8e7ce1ffce76e16cefa094fa",
    "releaseBuild": False, "deploymentAuthenticated": False,
}
ID = "io.github.flowforever.giteverything.refactor-preview-v5"
NAME = "GitEverything Refactor Preview V5"
BIN = "giteverything-refactor-preview-v5"
REF = "refs/heads/experiment/plugin-refactor-worker-candidate-linux-macos"
WORKER_REF = "refs/heads/experiment/plugin-refactor-worker-candidate-linux-macos"
WORKER_WORKFLOW = ".github/workflows/push-preview.yml"
CROSS_REF = "refs/heads/experiment/plugin-refactor-worker-candidate-mac-arm-cross"
CROSS_GATE = "mac-arm-cross-zero-step-52471913220"
CROSS_TARGET = "aarch64-apple-darwin"
CROSS_HOST = "x86_64-apple-darwin"
ABI, REQ, RESP = "1.0.0", "GEWASM1Q", "GEWASM1R"
TARGETS = {
    (os_name, arch): f"{arch}-{suffix}"
    for os_name, suffix in (("linux", "unknown-linux-gnu"), ("macos", "apple-darwin"),
                            ("windows", "pc-windows-msvc"))
    for arch in ("x86_64", "aarch64")
}
MAX = 256 * 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def file_sha(path):
    with regular(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def regular(path):
    p = Path(path)
    require(p.is_absolute() and p.resolve(strict=True) == p and not p.is_symlink(),
            "redirected file")
    s = p.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and
            not (getattr(s, "st_file_attributes", 0) & 0x400), "not exact single-link file")
    return p


def exact_json(path):
    def pairs(items):
        result = {}
        for k, v in items:
            require(k not in result, "duplicate JSON key")
            result[k] = v
        return result
    return json.loads(regular(path).read_bytes(), object_pairs_hook=pairs)


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
            + "\n").encode()


def write_new(path, raw):
    with path.open("xb") as f:
        f.write(raw)


def fixed_name(os_name, arch):
    require((os_name, arch) in TARGETS, "unsupported native target")
    return f"ge-plugin-host-{os_name}-{arch}" + (".exe" if os_name == "windows" else "")


def header_ok(os_name, arch, b):
    """Conservative ELF64, thin Mach-O64, PE32+ header sanity only."""
    if (os_name, arch) not in TARGETS:
        return False
    try:
        u16 = lambda n: struct.unpack_from("<H", b, n)[0]
        u32 = lambda n: struct.unpack_from("<I", b, n)[0]
        if os_name == "linux":
            return (len(b) >= 64 and b[:7] == b"\x7fELF\x02\x01\x01" and
                    u16(16) in (2, 3) and u16(18) == {"x86_64": 62, "aarch64": 183}[arch] and u32(20) == 1)
        if os_name == "macos":
            return (len(b) >= 32 and u32(0) == 0xFEEDFACF and
                    u32(4) == {"x86_64": 0x01000007, "aarch64": 0x0100000C}[arch] and u32(12) == 2)
        at = u32(0x3C)
        return (b[:2] == b"MZ" and 64 <= at <= 4096-26 and b[at:at+4] == b"PE\0\0"
                and u16(at+4) == {"x86_64": 0x8664, "aarch64": 0xAA64}[arch]
                and u16(at+20) >= 2 and u16(at+22) & 2 != 0 and u16(at+22) & 0x2000 == 0
                and u16(at+24) == 0x20B)
    except (struct.error, IndexError):
        return False


def verify_lock(root):
    manifest = root/"plugin-host/Cargo.toml"
    lock = root/"plugin-host/Cargo.lock"
    require(file_sha(manifest) == LOCK_PROOF["manifestSha256"], "worker manifest differs from reviewed locked compilation source")
    require(file_sha(lock) == LOCK and lock.stat().st_size == LOCK_PROOF["lockBytes"], "worker lock differs")
    p = tomllib.loads(lock.read_text())["package"]
    require(len(p) == 138 and [x["version"] for x in p if x["name"] == "wasmtime"] == ["52.0.1"],
            "wrong dependency lock")
    require([x["version"] for x in p if x["name"] == "ge-plugin-host"] == ["0.1.0"] and
            not any(x["name"].startswith("wasmtime-wasi") for x in p), "unexpected worker/WASI lock")
    # The target-specific low-level 'wasi' compatibility crate in Cargo.lock
    # is not wasmtime-wasi or an enabled runtime linker.
    require(all(x.get("source") == "registry+https://github.com/rust-lang/crates.io-index" and
                re.fullmatch("[0-9a-f]{64}", x.get("checksum", "")) for x in p if x["name"] != "ge-plugin-host"),
            "non-registry/checksum dependency")
    return p


def native_target():
    os_name = {"linux": "linux", "darwin": "macos", "win32": "windows"}.get(sys.platform)
    arch = {"amd64": "x86_64", "x86_64": "x86_64", "arm64": "aarch64", "aarch64": "aarch64"}.get(host.machine().lower())
    require((os_name, arch) in TARGETS, "unsupported actual native host")
    require(os.environ.get("RUNNER_OS") == {"linux": "Linux", "macos": "macOS", "windows": "Windows"}[os_name]
            and os.environ.get("RUNNER_ARCH") == {"x86_64": "X64", "aarch64": "ARM64"}[arch], "runner/native architecture mismatch")
    return os_name, arch


def cross_route(e):
    """Only the exact review-gated Intel host -> ARM package workflow."""
    cross = e.get("GE_PREVIEW_WORKER_CROSS_TARGET")
    if cross is None:
        require(e.get("GE_V5_CROSS_GATE") is None and e.get("GITHUB_REF") != CROSS_REF, "incomplete cross route")
        return False
    require(cross == CROSS_TARGET and e.get("GE_V5_CROSS_GATE") == CROSS_GATE
            and e.get("GITHUB_REF") == CROSS_REF
            and e.get("GITHUB_WORKFLOW_REF") == "flowforever/GitEverything/"+WORKER_WORKFLOW+"@"+CROSS_REF
            and e.get("RUNNER_OS") == "macOS" and e.get("RUNNER_ARCH") == "X64"
            and e.get("GE_PREVIEW_WORKER_NATIVE_TARGET") is None, "wrong exact cross package route")
    return True


def package_target():
    actual = native_target()
    if cross_route(os.environ):
        require(actual == ("macos", "x86_64"), "not actual Intel host")
        return "macos", "aarch64"
    return actual


def package_triple(os_name, arch):
    triple = TARGETS[(os_name, arch)]
    key = "GE_PREVIEW_WORKER_CROSS_TARGET" if cross_route(os.environ) else "GE_PREVIEW_WORKER_NATIVE_TARGET"
    require(os.environ.get(key) == triple, "foreign candidate app target")
    return triple


def rust_host_for(os_name,arch):
    return CROSS_HOST if cross_route(os.environ) else TARGETS[(os_name,arch)]


def run(*args):
    p = subprocess.run(args, cwd=ROOT, check=True, capture_output=True, text=True, timeout=7200)
    return p.stdout.strip()


def scope():
    e = os.environ
    candidate = e.get("GE_PREVIEW_WORKER_CANDIDATE")
    require(candidate=="1", "exact V5 Worker candidate flag required")
    ref,workflow = (CROSS_REF if cross_route(e) else WORKER_REF),WORKER_WORKFLOW
    require(e.get("GITHUB_ACTIONS") == "true" and e.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and e.get("GITHUB_REPOSITORY") == "flowforever/GitEverything"
            and e.get("GITHUB_REPOSITORY_ID") == "1460836179"
            and e.get("GITHUB_REF") == ref and e.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and e.get("GITHUB_WORKFLOW_REF") == "flowforever/GitEverything/"+workflow+"@" + ref
            and e.get("GITDESKTOP_REFACTOR_PREVIEW") == "1"
            and e.get("VITE_GITDESKTOP_REFACTOR_PREVIEW") == "1"
            and e.get("GITDESKTOP_REFACTOR_PREVIEW_V5")=="1" and e.get("VITE_GITDESKTOP_REFACTOR_PREVIEW_V5")=="1"
            and e.get("GE_V5_SOURCE_GATE")=="partial-linux-macos-52462601834" and e.get("GE_V5_PLATFORM_SCOPE")=="linux-macos-partial" and e.get("RUNNER_OS") in ("Linux","macOS")
            and e.get("GITDESKTOP_REFACTOR_PREVIEW_V4") is None and e.get("VITE_GITDESKTOP_REFACTOR_PREVIEW_V4") is None, "not exact hosted experimental preview")
    for k in ("TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "APPLE_CERTIFICATE",
              "APPLE_SIGNING_IDENTITY", "APPLE_API_KEY", "GITDESKTOP_FORK_STABLE", "RUSTFLAGS",
              "CARGO_ENCODED_RUSTFLAGS", "RUSTC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER",
              "CARGO_BUILD_TARGET", "CARGO_TARGET_DIR"):
        require(not e.get(k), "forbidden build/signing override " + k)
    source, tree = run("git", "rev-parse", "HEAD"), run("git", "rev-parse", "HEAD^{tree}")
    require(re.fullmatch("[0-9a-f]{40}", source) and re.fullmatch("[0-9a-f]{40}", tree)
            and source == e.get("GITHUB_SHA") == e.get("GITHUB_WORKFLOW_SHA") == e.get("GE_EXPECTED_SOURCE_SHA")
            and tree == e.get("GE_EXPECTED_SOURCE_TREE") and not run("git", "diff", "--name-only", "HEAD"),
            "wrong exact clean tracked source/tree")
    if candidate=="1":
        require(not run("git","status","--porcelain","--untracked-files=all"), "dirty candidate checkout")
    temp = Path(e["RUNNER_TEMP"]).resolve(strict=True)
    return source, tree, temp


def app_identity(root, config, build, source, tree, os_name, arch, config_bytes_sha):
    require(config["identifier"] == ID and config["productName"] == NAME and config["mainBinaryName"] == BIN
            and config["plugins"]["updater"]["endpoints"] == []
            and config["bundle"]["createUpdaterArtifacts"] is False, "not isolated preview config")
    require(build["commit"] == source and build["channel"] == "refactor-preview" and build["identifier"] == ID
            and build["binary"] == BIN and build["productName"] == NAME
            and build["updaterEnabled"] is False and build["externalRegistrationsEnabled"] is False
            and build["stableRelease"] is False and build["previewGeneration"]==5 and build["sourceCiRun"]==52462601834 and build["fullSourceGate"] is False and build["platformScope"]=="linux-macos-partial" and build["excludedPlatforms"]==["windows"] and build["armRuntimeVerified"] is False and build["physicalCoexistenceVerified"] is False and os_name in ("linux","macos") and build["version"] == config["version"]
            and re.fullmatch(r"\d+\.\d+\.\d+", build["version"]), "wrong preview package identity")
    require(re.fullmatch("[0-9a-f]{64}", config_bytes_sha), "missing exact preview config bytes hash")
    source_version = tomllib.loads((root/"src-tauri/Cargo.toml").read_text())["package"]["version"]
    require(source_version == json.loads((root/"package.json").read_bytes())["version"] == build["baseVersion"],
            "app source version mismatch")
    return {
        "schemaVersion": 1, "channel": "refactor-preview", "sourceSha": source, "sourceTree": tree,
        "sourceVersion": source_version, "bundleVersion": build["version"], "appIdentifier": ID,
        "runNumber": build["runNumber"], "runAttempt": build["runAttempt"], "platform": os_name, "arch": arch,
        "appConfigSha256": config_bytes_sha,
        "appCargoManifestSha256": file_sha(root/"src-tauri/Cargo.toml"),
        "appCargoLockSha256": file_sha(root/"src-tauri/Cargo.lock"),
        "frontendPackageSha256": file_sha(root/"package.json"),
        "frontendLockSha256": file_sha(root/"pnpm-lock.yaml"),
    }


def worker_manifest(identity, worker, os_name, arch):
    require(identity["appIdentifier"] == ID and identity["channel"] == "refactor-preview"
            and identity["platform"] == os_name and identity["arch"] == arch, "wrong app identity target")
    worker = regular(worker)
    n = worker.stat().st_size
    require(0 < n <= MAX and (os_name == "windows" or worker.stat().st_mode & 0o111),
            "bad worker size/mode")
    with worker.open("rb") as f:
        require(header_ok(os_name, arch, f.read(4096)), "not exact thin native executable")
    # Exactly Rust Manifest's deny_unknown_fields shape; source/build/package
    # evidence lives OUTSIDE this canonical manifest.
    return {
        "appIdentifier": ID, "bundleVersion": identity["bundleVersion"], "sourceVersion": identity["sourceVersion"],
        "appManifestSha256": sha(canonical(identity)), "workerVersion": "0.1.0", "workerLockSha256": LOCK,
        "platform": os_name, "arch": arch, "abi": ABI, "requestMagic": REQ, "responseMagic": RESP,
        "relativePath": "workers/" + fixed_name(os_name, arch), "bytes": n, "binarySha256": file_sha(worker),
    }


def copy_cargo_output(exe, staged, output, build_target, os_name):
    """Only the exact Cargo output may have its standard second hardlink."""
    exe=Path(exe);staged=Path(staged);output=Path(output)
    name="ge-plugin-host.exe" if os_name=="windows" else "ge-plugin-host"
    require(exe==output/"cargo-target"/build_target/"release"/name and exe.resolve(strict=True)==exe
            and staged.parent.resolve(strict=True)==staged.parent and not staged.exists(),"foreign Cargo output or staging path")
    created=False
    try:
        with staged.open("xb") as dest:
            created=True
            if os_name=="windows" and os.name=="nt":
                from preview_worker_native_handle import windows_held
                source=windows_held(exe,MAX,cargo_output=dest)
                n,digest=source["bytes"],source["sha256"]
            else:
                before=exe.lstat();fd=os.open(exe,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
                def key(x):return (x.st_dev,x.st_ino,x.st_mode,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
                try:
                    require(stat.S_ISREG(before.st_mode) and before.st_nlink in (1,2) and 0<before.st_size<=MAX
                            and key(before)==key(os.fstat(fd)),"wrong exact Cargo output identity")
                    h=hashlib.sha256();remaining=before.st_size
                    while remaining:
                        block=os.read(fd,min(remaining,1024*1024));require(bool(block),"Cargo output truncated")
                        remaining-=len(block);h.update(block);require(dest.write(block)==len(block),"short staged Worker write")
                    require(os.read(fd,1)==b"" and key(before)==key(os.fstat(fd))==key(exe.lstat()),"Cargo output changed during copy")
                    os.lseek(fd,0,os.SEEK_SET);check=hashlib.sha256();remaining=before.st_size
                    while remaining:
                        block=os.read(fd,min(remaining,1024*1024));require(bool(block),"Cargo output reread truncated")
                        remaining-=len(block);check.update(block)
                    require(os.read(fd,1)==b"" and check.digest()==h.digest() and key(before)==key(os.fstat(fd))==key(exe.lstat()),"Cargo output changed during reread")
                    n,digest=before.st_size,h.hexdigest()
                finally:os.close(fd)
            dest.flush();os.fsync(dest.fileno())
        if os_name!="windows":staged.chmod(0o755)
        require(regular(staged).stat().st_size==n and file_sha(staged)==digest,"exact fresh staged Worker differs")
        return n,digest
    except BaseException:
        if created and staged.exists() and staged.is_file() and not staged.is_symlink():staged.unlink()
        raise


def stage():
    source, tree, temp = scope()
    os_name, arch = package_target()
    triple = package_triple(os_name, arch)
    verify_lock(ROOT)
    config = exact_json(temp/"gitdesktop-preview.json")
    build = exact_json(temp/"gitdesktop-preview-build.json")
    identity = app_identity(ROOT, config, build, source, tree, os_name, arch, file_sha(temp/"gitdesktop-preview.json"))
    require(build["runNumber"] == int(os.environ["GITHUB_RUN_NUMBER"]) and build["runAttempt"] == int(os.environ["GITHUB_RUN_ATTEMPT"]),
            "foreign app run")
    output = temp/f"ge-preview-worker-stage-{os_name}-{arch}"
    output.mkdir(mode=0o700)  # fail on preexistence
    target = output/"cargo-target"
    linux_static = None
    if os_name=="linux" and os.environ.get("GE_PREVIEW_WORKER_CANDIDATE")=="1":
        import preview_worker_linux_static as static
        exe,rust,graph,linux_static=static.build(ROOT,output,arch)
        build_target=linux_static["target"]
    else:
        rust = run("rustc", "+1.98.0", "-Vv")
        require("release: 1.98.0" in rust.splitlines() and f"host: {rust_host_for(os_name,arch)}" in rust.splitlines(), "wrong actual Rust host toolchain")
        cargo = ("cargo", "+1.98.0")
        graph = run(*cargo, "tree", "--locked", "--manifest-path", "plugin-host/Cargo.toml", "--target", triple, "--edges", "normal")
        require("wasmtime v52.0.1" in graph and "wasmtime-wasi" not in graph, "unexpected normal runtime graph")
        run(*cargo, "build", "--locked", "--release", "--manifest-path", "plugin-host/Cargo.toml",
            "--target", triple, "--target-dir", str(target), "--bin", "ge-plugin-host", "--jobs", "2")
        build_target=triple
        exe = target/triple/"release"/("ge-plugin-host.exe" if os_name == "windows" else "ge-plugin-host")
    require(scope()[:2] == (source, tree), "source changed during build")
    verify_lock(ROOT)
    payload = output/"candidate-resources"
    (payload/"workers").mkdir(parents=True)
    staged=payload/"workers"/fixed_name(os_name,arch)
    copied_bytes,copied_sha=copy_cargo_output(exe,staged,output,build_target,os_name)
    expected=worker_manifest(identity,staged,os_name,arch)
    require(expected["bytes"]==copied_bytes and expected["binarySha256"]==copied_sha,"staged worker bytes differ")
    write_new(payload/"app-identity.json", canonical(identity))
    write_new(payload/"worker-manifest.json", canonical(expected))
    write_new(output/"normal-runtime-tree.txt", (graph+"\n").encode())
    if linux_static is not None:
        linux_static["checks"]=[static.held(staged,output/"static-elf-inspector",arch,page,ROOT,dict(os.environ)) for page in (4096,16384,65536)]
        linux_static["stagedChecks"]=list(linux_static["checks"])
        require(all(x["bytes"]==copied_bytes and x["sha256"]==copied_sha for x in linux_static["checks"]),"staged static Worker differs")
    write_new(output/"unsigned-stage-evidence.json", canonical({
        "schemaVersion": 1, "scope": "untrusted-preview-worker-stage-only",
        "sourceSha": source, "sourceTree": tree, "runId": int(os.environ["GITHUB_RUN_ID"]),
        "runAttempt": int(os.environ["GITHUB_RUN_ATTEMPT"]), "rustc": rust,
        **({"crossTarget":build_target,"rustHost":CROSS_HOST,"armRuntimeVerified":False}
           if cross_route(os.environ) else {"nativeTarget":build_target}),
        **({"linuxStaticImage":linux_static} if linux_static is not None else {}),
        "initialWorkerLockResolver": INITIAL_LOCK_PROOF, "currentWorkerLockedCompilation": LOCK_PROOF, "workerManifestSha256": sha(canonical(expected)),
        "appIdentitySha256": sha(canonical(identity)), "runtimeTreeSha256": sha((graph+"\n").encode()),
        "workerBinarySha256": expected["binarySha256"], "workerBytes": expected["bytes"],
        "packageInclusionVerified": False, "deploymentAuthenticated": False, "executionAuthorized": False,
    }))
    print(output)


def link_package():
    """Bind inspected actual app installer bytes; NOT proof worker was bundled."""
    source, tree, temp = scope()
    os_name, arch = package_target()
    package_triple(os_name,arch)
    output = temp/f"ge-preview-worker-stage-{os_name}-{arch}"
    require(output.resolve(strict=True) == output, "redirected stage")
    payload = output/"candidate-resources"
    identity = exact_json(payload/"app-identity.json")
    manifest = exact_json(payload/"worker-manifest.json")
    proof = exact_json(output/"unsigned-stage-evidence.json")
    config = exact_json(temp/"gitdesktop-preview.json")
    build = exact_json(temp/"gitdesktop-preview-build.json")
    require(identity == app_identity(ROOT, config, build, source, tree, os_name, arch, file_sha(temp/"gitdesktop-preview.json")), "app identity differs after packaging")
    require(manifest == worker_manifest(identity, payload/("workers/"+fixed_name(os_name, arch)), os_name, arch)
            and proof["workerManifestSha256"] == file_sha(payload/"worker-manifest.json")
            and proof["appIdentitySha256"] == file_sha(payload/"app-identity.json")
            and proof["workerBinarySha256"] == manifest["binarySha256"]
            and proof["initialWorkerLockResolver"] == INITIAL_LOCK_PROOF and proof["currentWorkerLockedCompilation"] == LOCK_PROOF
            and proof["sourceSha"] == source and proof["sourceTree"] == tree
            and proof["runId"] == int(os.environ["GITHUB_RUN_ID"])
            and proof["runAttempt"] == int(os.environ["GITHUB_RUN_ATTEMPT"])
            and proof["packageInclusionVerified"] is False and proof["deploymentAuthenticated"] is False
            and proof["executionAuthorized"] is False, "stage evidence differs")
    # Explicit exact path, no user-controlled lookup. Must be an actual
    # inspected preview installer beneath the checkout's Tauri target tree.
    installer = regular(Path(os.environ["GE_PREVIEW_INSTALLER"]).absolute())
    require(ROOT/"src-tauri/target" in installer.parents
            and installer.name == build["installer"]["filename"]
            and installer.stat().st_size == build["installer"]["bytes"]
            and file_sha(installer) == build["installer"]["sha256"], "actual preview installer differs")
    require(build.get("packageEvidence", {}).get("binary") in (BIN, BIN+".exe"), "missing actual app inspector")
    write_new(output/"unsigned-package-link.json", canonical({
        "schemaVersion": 1, "scope": "untrusted-preview-app-package-and-worker-stage-link",
        "sourceSha": source, "sourceTree": tree, "appIdentitySha256": file_sha(payload/"app-identity.json"),
        "workerManifestSha256": file_sha(payload/"worker-manifest.json"),
        "workerBinarySha256": manifest["binarySha256"], "workerLockSha256": LOCK,
        "appInstallerSha256": file_sha(installer), "appInstallerBytes": installer.stat().st_size,
        "appPackageInspectionManifestSha256": file_sha(temp/"gitdesktop-preview-build.json"),
        "stageEvidenceSha256": file_sha(output/"unsigned-stage-evidence.json"),
        "packageInclusionVerified": False, "deploymentAuthenticated": False, "executionAuthorized": False,
    }))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=("stage", "link-package"))
    args = parser.parse_args()
    stage() if args.operation == "stage" else link_package()
