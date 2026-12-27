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
LOCK = "00de777ee0837b254962f2c78199648a8751b467a4a98c9dd774e3d992281d2e"
LOCK_PROOF = {
    "run": 52127610868, "attempt": 1, "job": 161186864309,
    "artifact": 17983467121, "archiveBytes": 8453,
    "archiveSha256": "5340a3d5125ea87829c7e08eccc0b93c6f5f84be26673c3d0026dc850b1013da",
    "source": "92d75e3d8af64990115e6a1ff8faadbfabcabbbb",
    "tree": "1fd2928175aff05b15a7c138b514cf0a7068a52d",
    "lockSha256": LOCK,
    "lockBytes": 34023,
    "manifestSha256": "59a8784ddf2b54dedcb22f722efb459c8aa771f8c70f2859605bdd629f415ba0",
}
ID = "io.github.flowforever.giteverything.refactor-preview"
NAME = "GitEverything Refactor Preview"
BIN = "giteverything-refactor-preview"
REF = "refs/heads/experiment/plugin-refactor-preview"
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
    require(file_sha(manifest) == LOCK_PROOF["manifestSha256"], "worker manifest differs from authenticated resolver")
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


def run(*args):
    p = subprocess.run(args, cwd=ROOT, check=True, capture_output=True, text=True, timeout=7200)
    return p.stdout.strip()


def scope():
    e = os.environ
    require(e.get("GITHUB_ACTIONS") == "true" and e.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and e.get("GITHUB_REPOSITORY") == "flowforever/GitEverything"
            and e.get("GITHUB_REPOSITORY_ID") == "1460836179"
            and e.get("GITHUB_REF") == REF and e.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and e.get("GITHUB_WORKFLOW_REF") == "flowforever/GitEverything/.github/workflows/push-preview.yml@" + REF
            and e.get("GITDESKTOP_REFACTOR_PREVIEW") == "1"
            and e.get("VITE_GITDESKTOP_REFACTOR_PREVIEW") == "1", "not exact hosted experimental preview")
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
    temp = Path(e["RUNNER_TEMP"]).resolve(strict=True)
    return source, tree, temp


def app_identity(root, config, build, source, tree, os_name, arch, config_bytes_sha):
    require(config["identifier"] == ID and config["productName"] == NAME and config["mainBinaryName"] == BIN
            and config["plugins"]["updater"]["endpoints"] == []
            and config["bundle"]["createUpdaterArtifacts"] is False, "not isolated preview config")
    require(build["commit"] == source and build["channel"] == "refactor-preview" and build["identifier"] == ID
            and build["binary"] == BIN and build["productName"] == NAME
            and build["updaterEnabled"] is False and build["externalRegistrationsEnabled"] is False
            and build["stableRelease"] is False and build["version"] == config["version"]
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


def stage():
    source, tree, temp = scope()
    os_name, arch = native_target()
    triple = TARGETS[(os_name, arch)]
    verify_lock(ROOT)
    config = exact_json(temp/"gitdesktop-preview.json")
    build = exact_json(temp/"gitdesktop-preview-build.json")
    identity = app_identity(ROOT, config, build, source, tree, os_name, arch, file_sha(temp/"gitdesktop-preview.json"))
    require(build["runNumber"] == int(os.environ["GITHUB_RUN_NUMBER"]) and build["runAttempt"] == int(os.environ["GITHUB_RUN_ATTEMPT"]),
            "foreign app run")
    output = temp/f"ge-preview-worker-stage-{os_name}-{arch}"
    output.mkdir(mode=0o700)  # fail on preexistence
    target = output/"cargo-target"
    rust = run("rustc", "+1.98.0", "-Vv")
    require("release: 1.98.0" in rust.splitlines() and f"host: {triple}" in rust.splitlines(), "wrong native Rust toolchain")
    cargo = ("cargo", "+1.98.0")
    graph = run(*cargo, "tree", "--locked", "--manifest-path", "plugin-host/Cargo.toml", "--target", triple, "--edges", "normal")
    require("wasmtime v52.0.1" in graph and "wasmtime-wasi" not in graph, "unexpected normal runtime graph")
    run(*cargo, "build", "--locked", "--release", "--manifest-path", "plugin-host/Cargo.toml",
        "--target", triple, "--target-dir", str(target), "--bin", "ge-plugin-host", "--jobs", "2")
    require(scope()[:2] == (source, tree), "source changed during build")
    verify_lock(ROOT)
    exe = target/triple/"release"/("ge-plugin-host.exe" if os_name == "windows" else "ge-plugin-host")
    payload = output/"candidate-resources"
    (payload/"workers").mkdir(parents=True)
    expected = worker_manifest(identity, exe, os_name, arch)
    staged = payload/expected["relativePath"]
    shutil.copyfile(exe, staged)
    if os_name != "windows":
        staged.chmod(0o755)
    require(worker_manifest(identity, staged, os_name, arch) == expected, "staged worker bytes differ")
    write_new(payload/"app-identity.json", canonical(identity))
    write_new(payload/"worker-manifest.json", canonical(expected))
    write_new(output/"normal-runtime-tree.txt", (graph+"\n").encode())
    write_new(output/"unsigned-stage-evidence.json", canonical({
        "schemaVersion": 1, "scope": "untrusted-preview-worker-stage-only",
        "sourceSha": source, "sourceTree": tree, "runId": int(os.environ["GITHUB_RUN_ID"]),
        "runAttempt": int(os.environ["GITHUB_RUN_ATTEMPT"]), "nativeTarget": triple, "rustc": rust,
        "workerLockResolver": LOCK_PROOF, "workerManifestSha256": sha(canonical(expected)),
        "appIdentitySha256": sha(canonical(identity)), "runtimeTreeSha256": sha((graph+"\n").encode()),
        "workerBinarySha256": expected["binarySha256"], "workerBytes": expected["bytes"],
        "packageInclusionVerified": False, "deploymentAuthenticated": False, "executionAuthorized": False,
    }))
    print(output)


def link_package():
    """Bind inspected actual app installer bytes; NOT proof worker was bundled."""
    source, tree, temp = scope()
    os_name, arch = native_target()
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
