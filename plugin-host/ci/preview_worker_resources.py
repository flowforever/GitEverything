#!/usr/bin/env python3
"""Inactive Preview Worker resource planning and package-byte comparison.

No installer execution, signing key, deployment receipt, trust-policy root,
native owner issuance, runtime activation, app build or stable publication.
The package inspector supplies its freshly extracted local root. This is a
candidate evidence verifier, not an installed-resource authority.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

import preview_worker_package as stage
from preview_worker_native_handle import windows_held

require = stage.require
BASE_RESOURCES = {"../LICENSE": "LICENSE", "../NOTICE": "NOTICE"}
METADATA_MAX = 64 * 1024
INSTALLER_MAX = 2 * 1024 * 1024 * 1024
SCHEMA = "unsigned-preview-worker-package-inclusion-candidate-v1"


def dir_exact(path):
    p = Path(path)
    require(p.is_absolute() and p.resolve(strict=True) == p, "redirected candidate directory")
    s = p.lstat()
    require(stat.S_ISDIR(s.st_mode) and not (getattr(s, "st_file_attributes", 0) & 0x400),
            "not exact candidate directory")
    return p


def held(path, maximum, *, contents=False):
    """Single-link contained regular object, checked before and after streaming.

    POSIX O_NOFOLLOW; Windows reparse attribute and same held object identity
    are checked before/after. No claim of native installed launch trust.
    """
    p = stage.regular(Path(path))
    if os.name == "nt":
        result = windows_held(p, maximum, contents)
        require(p.resolve(strict=True) == p and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(), "redirected candidate after native read")
        return result
    before = p.lstat()
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(p, flags)
    def identity(s):
        return (s.st_dev, s.st_ino, s.st_mode, s.st_nlink, s.st_size,
                s.st_mtime_ns, s.st_ctime_ns, getattr(s, "st_file_attributes", 0))
    try:
        live = os.fstat(fd)
        compare = identity
        require(stat.S_ISREG(live.st_mode) and live.st_nlink == 1 and
                live.st_ino != 0 and 0 < live.st_size <= maximum and
                compare(before) == compare(live), "candidate file identity/size changed")
        h = hashlib.sha256()
        remaining = live.st_size
        body = bytearray() if contents else None
        head = bytearray()
        with os.fdopen(fd, "rb", closefd=False) as stream:
            while remaining:
                block = stream.read(min(remaining, 1024 * 1024))
                require(bool(block), "candidate file truncated")
                remaining -= len(block)
                h.update(block)
                if len(head) < 4096:
                    head.extend(block[:4096-len(head)])
                if contents:
                    body.extend(block)
            require(stream.read(1) == b"", "candidate file grew")
        require(compare(live) == compare(os.fstat(fd)) and identity(before) == identity(p.lstat())
                and p.resolve(strict=True) == p, "candidate object changed during inspection")
        return {"sha256": h.hexdigest(), "bytes": live.st_size, "mode": live.st_mode,
                "header": bytes(head), "raw": bytes(body) if contents else None}
    finally:
        os.close(fd)


def raw_json(path):
    r = held(path, METADATA_MAX, contents=True)
    def pairs(items):
        out = {}
        for k, v in items:
            require(k not in out, "duplicate candidate JSON field")
            out[k] = v
        return out
    def bad_constant(_):
        raise ValueError("nonfinite candidate JSON")
    value = json.loads(r["raw"], object_pairs_hook=pairs, parse_constant=bad_constant)
    require(isinstance(value, dict) and stage.canonical(value) == r["raw"], "noncanonical staged metadata")
    return value, r


def exact_paths(platform, arch):
    return ("app-identity.json", "worker-manifest.json", "workers/" + stage.fixed_name(platform, arch))


def stage_dir(temp, platform, arch):
    require((platform, arch) in stage.TARGETS, "unsupported candidate target")
    return Path(temp)/f"ge-preview-worker-stage-{platform}-{arch}"


def resource_plan(config, temp, platform, arch, package_arches):
    """Return a *draft* exact mapping, never edit the generated Preview config.

    Existing universal macOS package is intentionally refused: one native
    manifest cannot describe both thin workers. Do not silently reuse one arch.
    """
    require((platform, arch) in stage.TARGETS and list(package_arches) == [arch],
            "single exact native package architecture required; universal manifest pending")
    require(config.get("identifier") == stage.ID and config.get("productName") == stage.NAME
            and config.get("mainBinaryName") == stage.BIN
            and re.fullmatch(r"\d+\.\d+\.\d+", config.get("version", "")), "not isolated Preview identity")
    bundle = config.get("bundle", {})
    require(bundle.get("createUpdaterArtifacts") is False and bundle.get("resources") == BASE_RESOURCES
            and not bundle.get("fileAssociations") and not bundle.get("macOS", {}).get("infoPlist")
            and not any(bundle.get("windows", {}).get("nsis", {}).get(k) for k in ("installerHooks", "template"))
            and not bundle.get("windows", {}).get("wix", {}).get("template"), "unexpected Preview resources/registration")
    plugins = config.get("plugins", {})
    require(plugins.get("updater", {}).get("endpoints") == [] and plugins.get("updater", {}).get("pubkey") == ""
            and not plugins.get("deep-link"), "Preview updater or external registration enabled")
    payload = stage_dir(temp, platform, arch)/"candidate-resources"
    mapping = {str(payload/Path(rel)): rel for rel in exact_paths(platform, arch)}
    require(len(mapping) == 3 and not set(mapping) & set(BASE_RESOURCES), "ambiguous exact resource mapping")
    result = copy.deepcopy(config)
    result["bundle"]["resources"] = {**BASE_RESOURCES, **mapping}
    return result


def verify_stage(output, identity, platform, arch):
    output = dir_exact(output)
    payload = dir_exact(output/"candidate-resources")
    workers = dir_exact(payload/"workers")
    paths = exact_paths(platform, arch)
    require({x.name for x in payload.iterdir()} == {"app-identity.json","worker-manifest.json","workers"}
            and {x.name for x in workers.iterdir()} == {Path(paths[2]).name}, "unexpected staged Worker roster")
    actual, ir = raw_json(payload/paths[0])
    manifest, mr = raw_json(payload/paths[1])
    proof, pr = raw_json(output/"unsigned-stage-evidence.json")
    require(actual == identity and identity["appIdentifier"] == stage.ID
            and identity["channel"] == "refactor-preview"
            and identity["platform"] == platform and identity["arch"] == arch, "foreign staged app identity")
    graph = held(output/"normal-runtime-tree.txt", 2*1024*1024, contents=True)
    graph_text = graph["raw"].decode("utf-8")
    require("wasmtime v52.0.1" in graph_text and "wasmtime-wasi" not in graph_text, "unexpected staged runtime graph")
    binary = held(payload/paths[2], stage.MAX)
    require(stage.header_ok(platform, arch, binary["header"]) and
            (platform == "windows" or binary["mode"] & 0o111), "wrong staged thin Worker header/mode")
    expected = {"appIdentifier": stage.ID, "bundleVersion": identity["bundleVersion"],
                "sourceVersion": identity["sourceVersion"], "appManifestSha256": ir["sha256"],
                "workerVersion": "0.1.0", "workerLockSha256": stage.LOCK, "platform": platform,
                "arch": arch, "abi": stage.ABI, "requestMagic": stage.REQ, "responseMagic": stage.RESP,
                "relativePath": paths[2], "bytes": binary["bytes"], "binarySha256": binary["sha256"]}
    cross=stage.cross_route(os.environ)
    if cross:
        require(platform=="macos" and arch=="aarch64" and proof.get("crossTarget")==stage.CROSS_TARGET and proof.get("rustHost")==stage.CROSS_HOST and proof.get("armRuntimeVerified") is False and "nativeTarget" not in proof,"wrong exact cross worker proof")
    else:
        require("crossTarget" not in proof and "rustHost" not in proof,"unexpected cross proof in native route")
    linux_static = platform=="linux" and proof.get("nativeTarget")==arch+"-unknown-linux-musl"
    if linux_static:
        import preview_worker_linux_static as static
        supplied=proof.get("linuxStaticImage",{})
        require(supplied.get("parserSha256")==static.PARSER_SHA and supplied.get("host")==stage.TARGETS[(platform,arch)] and supplied.get("target")==static.targets(arch)[1] and supplied.get("rustflags")==list(static.FLAGS) and supplied.get("shimSha256")==static.sha(stage.ROOT/static.SHIM) and supplied.get("inspectorBinarySha256")==static.sha(output/"static-elf-inspector") and supplied.get("strictStaticElfLayout") is True and supplied.get("executionAuthorized") is False and supplied.get("deploymentAuthenticated") is False,"wrong static Worker provenance")
        actual_checks=[static.held(payload/paths[2],output/"static-elf-inspector",arch,page,stage.ROOT,dict(os.environ)) for page in (4096,16384,65536)]
        require(actual_checks==supplied.get("checks")==supplied.get("stagedChecks") and all(x["sha256"]==binary["sha256"] and x["bytes"]==binary["bytes"] for x in actual_checks),"static Worker exact staged parser proof differs")
    elif platform=="linux" and os.environ.get("GE_PREVIEW_WORKER_CANDIDATE")=="1":
        raise ValueError("strict musl Worker required; dynamic fallback refused")
    require(manifest == expected and proof.get("schemaVersion") == 1
            and proof.get("scope") == "untrusted-preview-worker-stage-only"
            and proof.get("sourceSha") == identity["sourceSha"] and proof.get("sourceTree") == identity["sourceTree"]
            and (cross or proof.get("nativeTarget") == (arch+"-unknown-linux-musl" if linux_static else stage.TARGETS[(platform, arch)]))
            and type(proof.get("runId")) is int and proof["runId"] > 0
            and proof.get("runAttempt") == identity.get("runAttempt")
            and isinstance(proof.get("rustc"),str) and "release: 1.98.0" in proof["rustc"].splitlines()
            and f"host: {stage.rust_host_for(platform,arch)}" in proof["rustc"].splitlines()
            and proof.get("runtimeTreeSha256") == graph["sha256"]
            and proof.get("initialWorkerLockResolver") == stage.INITIAL_LOCK_PROOF
            and proof.get("currentWorkerLockedCompilation") == stage.LOCK_PROOF
            and proof.get("appIdentitySha256") == ir["sha256"] and proof.get("workerManifestSha256") == mr["sha256"]
            and proof.get("workerBinarySha256") == binary["sha256"] and proof.get("workerBytes") == binary["bytes"]
            and all(proof.get(k) is False for k in ("packageInclusionVerified", "deploymentAuthenticated", "executionAuthorized")),
            "staged candidate identity, lock or evidence differs")
    return {"identity": actual, "manifest": manifest, "proof": proof,
            "stageEvidenceSha256": pr["sha256"], "workerManifestSha256": mr["sha256"],
            "appIdentitySha256": ir["sha256"],
            "files": {paths[0]: ir, paths[1]: mr, paths[2]: binary}}


def package_resource_root(extracted, platform, arch):
    """Exact Tauri 2.10.1 native resource root, not arbitrary search or PATH."""
    extracted = dir_exact(extracted)
    stage.fixed_name(platform, arch)
    if platform == "linux":
        # PackageInfo.name is Preview productName (Tauri v2.12.2 codegen).
        root = extracted/"usr/lib"/stage.NAME
        exe = extracted/"usr/bin"/stage.BIN
    elif platform == "macos":
        app = extracted/(stage.NAME+".app")
        root = app/"Contents/Resources"
        exe = app/"Contents/MacOS"/stage.BIN
    else:
        # NSIS exact root listing is required by the native inspector.
        root = extracted
        exe = extracted/(stage.BIN+".exe")
    stage.regular(exe)
    return dir_exact(root)


def inspect_candidate(output, identity, extracted, platform, arch, package_arches, installer,
                      installer_sha256, installer_bytes, inspection_metadata_sha256):
    """Compare actual extracted fixed resource bytes to exact staged files.

    The observed extraction is not OS signature verification, independent
    installer authentication, or a runnable static-image closure.
    """
    require(list(package_arches) == [arch], "wrong exact single package architecture")
    require(re.fullmatch("[0-9a-f]{64}", installer_sha256 or "")
            and re.fullmatch("[0-9a-f]{64}", inspection_metadata_sha256 or ""),
            "missing native package inspection digest")
    initial = held(Path(installer), INSTALLER_MAX)
    require(initial["sha256"] == installer_sha256 and initial["bytes"] == installer_bytes,
            "exact inspected installer changed")
    staged = verify_stage(output, identity, platform, arch)
    root = package_resource_root(extracted, platform, arch)
    workers = dir_exact(root/"workers")
    require({x.name for x in workers.iterdir()} == {stage.fixed_name(platform, arch)},
            "wrong packaged Worker roster")
    observed = []
    for rel, expected in staged["files"].items():
        is_metadata = rel.endswith(".json")
        r = held(root/Path(rel), METADATA_MAX if is_metadata else stage.MAX, contents=is_metadata)
        require((r["sha256"], r["bytes"]) == (expected["sha256"], expected["bytes"])
                and (not is_metadata or r["raw"] == expected["raw"])
                and (is_metadata or stage.header_ok(platform, arch, r["header"])
                     and (platform == "windows" or r["mode"] & 0o111)), "packaged Worker bytes differ")
        if not is_metadata and staged["proof"].get("linuxStaticImage") is not None:
            import preview_worker_linux_static as static
            actual_checks=[static.held(root/Path(rel),output/"static-elf-inspector",arch,page,stage.ROOT,dict(os.environ)) for page in (4096,16384,65536)]
            require(actual_checks==staged["proof"]["linuxStaticImage"]["checks"],"packaged static Worker exact parser proof differs")
        observed.append({"relativePath": rel, "sha256": r["sha256"], "bytes": r["bytes"]})
    final = held(Path(installer), INSTALLER_MAX)
    require((final["sha256"],final["bytes"]) == (initial["sha256"],initial["bytes"]),
            "installer changed during resource inspection")
    return {"schemaVersion":1,"scope":SCHEMA,"sourceSha":identity["sourceSha"],"sourceTree":identity["sourceTree"],
            "appIdentifier":stage.ID,"bundleVersion":identity["bundleVersion"],"sourceVersion":identity["sourceVersion"],
            "platform":platform,"arch":arch,"installerSha256":installer_sha256,"installerBytes":installer_bytes,
            "packageInspectionMetadataSha256":inspection_metadata_sha256,"workerLockSha256":stage.LOCK,
            "stageEvidenceSha256":staged["stageEvidenceSha256"],"workerManifestSha256":staged["workerManifestSha256"],
            "appIdentitySha256":staged["appIdentitySha256"],"files":observed,"packageBytesMatched":True,
            "packageInclusionVerified":False,"platformCodeSignatureVerified":False,"installedResourceOwnerVerified":False,
            "workerStaticImageVerified":False,"deploymentAuthenticated":False,"executionAuthorized":False,
            "receiptIssued":False,"signerProvisioned":False,"stableRelease":False}


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("operation",choices=("plan","inspect-candidate"))
    ap.add_argument("--extracted",type=Path)
    ap.add_argument("--installer",type=Path)
    args=ap.parse_args()
    source,tree,temp=stage.scope()
    platform,arch=stage.package_target();stage.verify_lock(stage.ROOT)
    config_path=temp/"gitdesktop-preview.json";build_path=temp/"gitdesktop-preview-build.json"
    config=stage.exact_json(config_path);build=stage.exact_json(build_path)
    require(build["commit"]==source and build["identifier"]==stage.ID and build["channel"]=="refactor-preview"
            and build["stableRelease"] is False,"foreign preview metadata")
    require(os.environ.get("GE_PREVIEW_WORKER_CANDIDATE")=="1" and stage.package_triple(platform,arch)==stage.TARGETS[(platform,arch)],"exact dedicated native candidate required")

    if args.operation=="plan":
        require(args.extracted is None and args.installer is None,"unexpected plan arguments")
        draft=resource_plan(config,temp,platform,arch,[arch])
        stage.write_new(temp/"preview-worker-resource-config-draft.json",stage.canonical(draft))
        return
    require(os.environ.get("GE_PREVIEW_WORKER_CANDIDATE")=="1" and args.extracted is not None and args.installer is not None,
            "candidate package inspector opt-in required")
    # Exact native inspector directory; no arbitrary installed/user path.
    extracted=dir_exact(args.extracted.absolute())
    if platform=="linux" and arch=="x86_64":
        require(extracted.name=="squashfs-root" and extracted.parent.parent==temp
                and extracted.parent.name.startswith("refactor-preview-package-"),"wrong native AppImage extraction root")
    else:
        require(extracted.parent==temp and extracted.name.startswith("refactor-preview-package-"),
                "wrong native NSIS/DMG/Debian extraction root")
    installer=stage.regular(args.installer.absolute())
    require(stage.ROOT/"src-tauri/target" in installer.parents and installer.name==build["installer"]["filename"],
            "wrong package inspector path")
    base=copy.deepcopy(config);base["bundle"]["resources"]=copy.deepcopy(BASE_RESOURCES)
    require(config==resource_plan(base,temp,platform,arch,[arch]),"wrong exact Worker resource config mapping")
    identity=stage.app_identity(stage.ROOT,config,build,source,tree,platform,arch,stage.file_sha(config_path))
    ev=build.get("packageEvidence",{})
    require(ev.get("binary")==stage.BIN+(".exe" if platform=="windows" else "")
            and (ev.get("stableExecutableAbsent") is True or (platform=="macos" and ev.get("identifier")==stage.ID and ev.get("architectures")==["arm64" if arch=="aarch64" else arch] and ev.get("finderService") is False)),"missing prior native package inspector")
    if platform=="linux" and arch=="aarch64":
        require(installer.suffix==".deb" and ev.get("packageFormat")=="deb" and ev.get("architecture")=="arm64" and ev.get("package")=="git-everything-refactor-preview-v5" and ev.get("version")==config["version"] and ev.get("maintainerScriptsAbsent") is True and ev.get("actualInstallNotTested") is True,"missing exact native Debian identity")
        binary=held(extracted/"usr/bin"/stage.BIN,INSTALLER_MAX)
        require(stage.header_ok("linux","aarch64",binary["header"]) and binary["mode"]&0o111 and ev.get("appBinarySha256")==binary["sha256"] and ev.get("appBinaryBytes")==binary["bytes"],"exact extracted ARM64 app differs")
    if stage.cross_route(os.environ):
        require(build.get("buildHost")==stage.CROSS_HOST and build.get("packageTarget")==stage.CROSS_TARGET and build.get("crossCompiled") is True and build.get("armRuntimeVerified") is False,"wrong cross app metadata")
        exe=extracted/(stage.NAME+".app")/"Contents/MacOS"/stage.BIN
        b=held(exe,INSTALLER_MAX)
        require(stage.header_ok("macos","aarch64",b["header"]) and b["mode"]&0o111 and ev.get("appBinarySha256")==b["sha256"] and ev.get("appBinaryBytes")==b["bytes"] and ev.get("workerArchitectures")==["arm64"] and ev.get("adHocAppAndWorkerSignaturesVerified") is True and ev.get("buildHost")==stage.CROSS_HOST and ev.get("packageTarget")==stage.CROSS_TARGET and ev.get("crossCompiled") is True and ev.get("armRuntimeVerified") is False,"wrong held ARM app Mach-O")
    result=inspect_candidate(stage_dir(temp,platform,arch),identity,extracted,platform,arch,[arch],installer,
                             build["installer"]["sha256"],build["installer"]["bytes"],stage.file_sha(build_path))
    stage_proof=verify_stage(stage_dir(temp,platform,arch),identity,platform,arch)["proof"]
    require(stage_proof["runId"]==int(os.environ["GITHUB_RUN_ID"]) and stage_proof["runAttempt"]==int(os.environ["GITHUB_RUN_ATTEMPT"]), "foreign stage run")
    require(result["sourceSha"]==source and result["sourceTree"]==tree and stage.scope()[:2]==(source,tree),
            "candidate source changed during native inspection")
    if stage.cross_route(os.environ):
        worker_path="workers/"+stage.fixed_name(platform,arch)
        observed=[x for x in result["files"] if x["relativePath"]==worker_path]
        require(len(observed)==1 and observed[0]["sha256"]==ev.get("workerBinarySha256"),"wrong held ARM worker inspection digest")
        result.update(buildHost=stage.CROSS_HOST,packageTarget=stage.CROSS_TARGET,crossCompiled=True,armRuntimeVerified=False)
    stage.write_new(temp/"unsigned-preview-worker-inclusion-evidence.json",stage.canonical(result))


if __name__=="__main__":
    main()
