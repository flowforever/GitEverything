"""Strict read-only attestation for first-party Worktree reference producer output.

Runs only on the exact reviewed hosted producer lane; never launches the
produced binary or interprets a digest as authority. The later consumer must
independently authenticate the producer job/artifact and pin exact raw hashes.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import re
import stat
import subprocess
import sys

REPO = Path(__file__).resolve().parent.parent
REFERENCE = REPO / "examples/plugins/rust-worktree-status-reference"
SPEC = importlib.util.spec_from_file_location("worktree_proof", REFERENCE / "reference-proof.py")
proof = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(proof)
NEED = proof.need
TESTS = (
    "tests::compute_budget_exhaustion_and_malformed_foreign_output",
    "tests::typed_roundtrip_clean_dirty_conflicted_and_sha256",
    "tests::actual_host_stall_deadline_is_not_guest_compute_budget",
    "tests::cancellation_revoke_and_new_scope_reject_late_result_once",
    "tests::actual_cancel_during_pending_host_call_retires_before_late_reply",
    "actual_native_sidecar_matches_shared_typed_transform",
    "actual_sidecar_crash_does_not_kill_host_or_next_child",
    "actual_stalled_sidecar_deadline_kills_reaps_no_result_then_fresh_child",
)
TARGETS = {"linux": "x86_64-unknown-linux-gnu", "windows": "x86_64-pc-windows-msvc", "macos-intel": "x86_64-apple-darwin"}


def exact_tests(raw):
    rows = raw.replace("\r", "").splitlines()
    result_rows = [line for line in rows if line.startswith("test result: ")]
    matches = [re.fullmatch(r"test result: ok\. (\d+) passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in [0-9.]+s", line) for line in result_rows]
    NEED(matches and all(matches), "standalone Rust result summary mismatch")
    NEED(sorted(int(m[1]) for m in matches if int(m[1])) == [2, 3, 3], "standalone Rust suite count mismatch")
    started = [line for line in rows if re.fullmatch(r"running \d+ tests?", line)]
    NEED(sorted(int(line.split()[1]) for line in started if int(line.split()[1])) == [2, 3, 3], "standalone Rust start count mismatch")
    records = [line for line in rows if re.match(r"^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$", line)]
    NEED(sorted(records) == sorted("test " + name + " ... ok" for name in TESTS), "exact standalone Rust named tests mismatch")
    return {"passed": len(TESTS), "tests": sorted(TESTS), "actualFixedNativeChildTests": 3}


def checked(path, limit):
    NEED(path.is_file() and not path.is_symlink() and path.resolve() == path, "missing exact producer output")
    before = path.stat()
    NEED(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= limit, "producer output size/regularity")
    raw = path.read_bytes()
    after = path.stat()
    NEED(len(raw) == before.st_size == after.st_size and before.st_ino == after.st_ino and before.st_dev == after.st_dev and before.st_mtime_ns == after.st_mtime_ns, "changed producer output")
    return raw


def record(raw):
    return {"sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)}


def validate_output(root, lane, source, tree, lock_digest, actual_host):
    NEED(lane in TARGETS and actual_host == TARGETS[lane], "actual native target differs")
    NEED(re.fullmatch(r"[a-f0-9]{40}", source) and re.fullmatch(r"[a-f0-9]{40}", tree) and re.fullmatch(r"[a-f0-9]{64}", lock_digest), "invalid producer pins")
    NEED(root.is_dir() and not root.is_symlink() and root.resolve() == root, "wrong producer path")
    tests = exact_tests(checked(root / "reference-tests.log", 1024 * 1024).decode("utf-8"))
    suffix = ".exe" if lane == "windows" else ""
    binaries = {}
    for name, cap in [("ge-worktree-status-sidecar",128*1024*1024),("ge-plugin-host",512*1024*1024),("export_fixture",128*1024*1024)]:
        raw = checked(root / (name+suffix), cap)
        binaries[name] = dict(record(raw), target=actual_host, format=proof.native_format(raw, actual_host))
    component = None
    if lane == "linux":
        core = checked(root / "guest.core.wasm", 1024 * 1024)
        shared = checked(root / "guest.component.wasm", 1024 * 1024)
        NEED(core.startswith(b"\0asm\x01\0\0\0") and shared.startswith(b"\0asm\x0d\0\x01\0"), "wrong core/Component header")
        component = {"core": record(core), "component": record(shared), "producerTarget": "wasm32-unknown-unknown"}
    else:
        NEED(not (root / "guest.core.wasm").exists() and not (root / "guest.component.wasm").exists(), "non-Linux shared Component producer forbidden")
    return {
        "schemaVersion": 1, "sourceSha": source, "sourceTree": tree,
        "lane": lane, "exampleLockSha256": lock_digest, "nativeTarget": actual_host,
        "nativeBinaries": binaries, "sharedGuest": component, "standaloneRustTests": tests,
        "producerArtifactIdentityOnly": True, "actualCrossPlatformComponentSidecarParity": False,
        "installedSandboxVerified": False, "productionAuthority": False, "providerExecution": False,
        "appPackage": False,
    }


def verify_windows_acl(before,after):
    flags={"protectedDacl","canonicalDacl","ownerFullControl","onlyOneRule","childInheritance","noReparse","existingPathRefused","syntheticOnly"}
    def pairs(items):
        result={}
        for key,value in items:
            NEED(key not in result,"duplicate Windows ACL receipt key")
            result[key]=value
        return result
    acl=json.loads(before,object_pairs_hook=pairs)
    NEED(type(acl) is dict and set(acl)==flags|{"schemaVersion","tokenUserSid","ownerSid"}
        and type(acl["schemaVersion"]) is int and acl["schemaVersion"]==1
        and all(acl[k] is True for k in flags) and before==after
        and type(acl["tokenUserSid"]) is str and acl["ownerSid"]==acl["tokenUserSid"]
        and re.fullmatch(r"S-1-[0-9]+(?:-[0-9]+)+",acl["tokenUserSid"]),"exact Windows proof directory ACL differs")
    return proof.sha(before)


def main():
    e = os.environ
    NEED(len(sys.argv) == 1 and all(e.get(k) == v for k,v in {
        "GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY_ID":"1460836179",
        "GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_EVENT_NAME":"workflow_dispatch",
        "GITHUB_REF":"refs/heads/test/plugin-platform-v1.1-compile","PROFILE":"refactor-baseline",
    }.items()), "not exact scoped hosted producer")
    lane=e.get("PLATFORM")
    NEED(lane=="windows", "only Windows producer repair is authorized")
    g=lambda *a: subprocess.check_output(["git","-C",str(REPO),*a],text=True,timeout=15).strip()
    source=g("rev-parse","HEAD"); tree=g("rev-parse","HEAD^{tree}")
    NEED(source==e.get("GITHUB_SHA")==e.get("EXPECTED_SHA") and tree==e.get("EXPECTED_TREE") and not g("status","--porcelain","--untracked-files=no"), "source mismatch")
    root=Path(e["RUNNER_TEMP"]).resolve(strict=True)/"ge-worktree-reference-producer-proof"
    observed_platform={"linux":"linux","win32":"windows","darwin":"macos-intel"}.get(sys.platform)
    NEED(observed_platform==lane and platform.machine().lower() in ("amd64","x86_64"), "not expected actual x86_64 runner")
    rust=checked(root/"rust-version.txt",8192).decode("utf-8").replace("\r","")
    hosts=re.findall(r"^host: ([a-z0-9_+-]+)$",rust,re.M)
    NEED(len(hosts)==1 and re.findall(r"^release: (.+)$",rust,re.M)==["1.98.0"],"wrong pinned Rust toolchain")
    source_scope=json.loads(checked(root/"source-scope.json",1024*1024))
    NEED(source_scope.get("sourceSha")==source and source_scope.get("sourceTree")==tree and source_scope.get("scope")=="worktree-windows-producer-repair", "foreign scope receipt")
    suffix=".exe" if lane=="windows" else ""
    expected={"source.txt","source-scope.json","rust-version.txt","cargo-version.txt","producer-guards.log","reference-proof-guards.log","reference-tests.log","exporter-build.log","worker-build.log","receipt.json"}
    expected.update(name+suffix for name in ("ge-worktree-status-sidecar","ge-plugin-host","export_fixture"))
    if lane=="linux":expected.update(("guest-build.log","guest.core.wasm","guest.component.wasm"))
    expected.update(("windows-acl-before.json","windows-acl-after.json"))
    NEED({p.name for p in root.iterdir()}==expected and all(p.is_file() and not p.is_symlink() for p in root.iterdir()),"unexpected producer proof member")
    before=checked(root/"windows-acl-before.json",8192);after=checked(root/"windows-acl-after.json",8192)
    verify_windows_acl(before,after)
    NEED(source_scope.get("producerParentSha")=="1b02ea865bf2599a94f2da8892f63db9d7ac1e02" and
        source_scope.get("producerParentTree")=="31b7781043753f1a89d5daff4a02bf1e890bd616" and
        source_scope.get("repairParentSha")=="43195337c8fd0a11f0376f37b76172c84af2a3f2" and
        source_scope.get("repairParentTree")=="9571b52d11b8e0e38e50d74b9c3556a1329f3404","wrong exact producer parent or prior failed repair")
    lock=proof.sha((REFERENCE/"Cargo.lock").read_bytes())
    result=validate_output(root,lane,source,tree,lock,hosts[0])
    result.update(workerLockSha256=proof.sha((REPO/"plugin-host/Cargo.lock").read_bytes()),workerWitSha256=proof.sha((REPO/"plugin-host/wit/isolated-transform.wit").read_bytes()))
    result.update(producerParentSha=source_scope["producerParentSha"],producerParentTree=source_scope["producerParentTree"],repairParentSha=source_scope["repairParentSha"],repairParentTree=source_scope["repairParentTree"],windowsProofAclSha256=proof.sha(before))
    print(json.dumps(result,sort_keys=True))

if __name__=="__main__":
    main()
