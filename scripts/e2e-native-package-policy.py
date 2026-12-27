"""Case-specific Windows packaged raw archive validator; live admission also requires the exact API, landed tree, and report-envelope gates.

Only GE-NAT-001/packaged/windows has a complete *package-layer* scenario in
the inspected producer. The actual Explorer desktop menu is a separate
physical cell; this validates neither that cell nor any other NAT/PERF cell.
Callers MUST source job/steps/log/manifest metadata from GitHub and verify
remote provenance independently instead of trusting values in an envelope.
"""
import hashlib
import datetime
import io
import json
import math
import pathlib
import re
import struct
import subprocess
import zipfile
import zlib

REPOSITORY = "flowforever/GitEverything"
SHELL_MARKER = "actual NSIS native shell verb and exact open-folder target, removed on uninstall"
SCOPE = "Actual NSIS install/in-place upgrade/uninstall, copied old binary rollback launch and registry/real window; synthetic profile only, no physical Explorer menu or updater install proof"
SHA = re.compile(r"^[a-f0-9]{40}$")
SHA256 = re.compile(r"^[a-f0-9]{64}$")
PHASES = (("old", "0.15.110", "0.15.110"),
          ("upgrade", "0.15.111", "0.15.111"),
          ("rollback", "0.15.110", "rollback-0.15.110"))
ASSET = "GitDesktop-Flowforever-windows-x86_64.exe"
PROFILES = ("settingsRetained", "exactRepoAliasPinRetained", "watchRetained",
            "reviewDraftRetainedExactlyOnce", "reviewHistoryRetainedExactlyOnce",
            "sessionTranscriptExact", "repoHeadUnchanged")
# Exact inspected test producer bytes: its registry label/command checks are
# not independently printed to the archive, so changed producer bytes require
# a fresh case review rather than trusting the marker.
REVIEWED_WINDOWS_JOB_SHA256 = "0fb18dab29155e8c68c71cd31854f06d85f3a2dac72d7575d50dc1f508293166"
REVIEWED_PRODUCERS = {
    "test/e2e/packaged/releases.json": "7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7",
    "scripts/e2e-packaged-windows.ps1": "e77aa3caf307bb2875b67b85d6a39496c3c5413d80ea40d0d4a59d89b679d9ba",
    "scripts/e2e-packaged-profile.py": "99abc55b30aae3d9fc00a697f3e2ae62f1f46573cee112e8e0e582463048f6af",
    "scripts/e2e-packaged-download.mjs": "7ad67734c62da77ef27b0d79abfb72d297c458412af26c15022a50e5e4159951",
    "scripts/e2e-packaged-performance.py": "4830ae8f92f200516048c43d0a09f262e34c3b292ee6a6b994d514a1e0b07e5b",
}
CHECKS = {
    ("GE-NAT-004", "actual NSIS installed 0.15.110 and visible WebView2 startup/exit"),
    ("GE-NAT-004", "actual NSIS installed 0.15.111 and visible WebView2 startup/exit"),
    ("GE-NAT-006", "actual copied old installed binary starts after upgrade; synthetic Watch Review Session preferences retained on disk"),
    ("GE-NAT-006", "actual old version records exact synthetic shell checkout; in-place upgrade retains profile"),
    ("GE-NAT-001", SHELL_MARKER),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def classify(case_id, level, platform):
    """Non-mutating supported-policy dispatch; no implicit fallback."""
    return (case_id, level, platform) == ("GE-NAT-001", "packaged", "windows")


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def integer(n):
    return type(n) is int and n > 0


def finite(n):
    return type(n) in (float, int) and math.isfinite(n)


def equal(a, b, message):
    require(a == b, message)


def read_json(z, name):
    def unique(pairs):
        obj = {}
        for k, v in pairs:
            require(k not in obj, "duplicate JSON key: "+name)
            obj[k] = v
        return obj
    return json.loads(z.read(name).decode("utf-8-sig"), object_pairs_hook=unique)


def png(z, name):
    # Raw screenshot integrity, not automatically inferred screen contents.
    data = z.read(name)
    require(len(data) > 1000 and data[:8] == b"\x89PNG\r\n\x1a\n", "invalid PNG: " + name)
    offset, count = 8, 0
    while offset < len(data):
        require(offset + 12 <= len(data), "truncated PNG")
        length = struct.unpack_from(">I", data, offset)[0]
        typ = data[offset+4:offset+8]
        end = offset + 8 + length
        require(end + 4 <= len(data), "truncated PNG chunk")
        checksum = struct.unpack_from(">I", data, end)[0]
        require(zlib.crc32(data[offset+4:end]) == checksum, "PNG CRC mismatch")
        if count == 0:
            require(typ == b"IHDR" and length == 13, "PNG header invalid")
            width, height = struct.unpack_from(">II", data, offset+8)
            require(width > 200 and height > 200, "PNG visible window too small")
        count += 1
        offset = end + 4
        if typ == b"IEND":
            require(length == 0 and offset == len(data), "invalid PNG end")
            return
    raise ValueError("PNG missing IEND")


def verify_window_observation(z, label, phase, version, run_id, source_sha):
    report = read_json(z, f"package-performance-{label}.json")
    marker = read_json(z, f"window-identity-{label}.json")
    equal(report["schemaVersion"], 1, "wrong observation schema")
    equal(report["platform"], "Windows", "wrong observation OS")
    require(report["architecture"] in ("AMD64", "x86_64"), "wrong package architecture")
    equal(report["githubRunId"], str(run_id), "wrong observation workflow")
    equal(report["sourceSha"], source_sha, "wrong observation source")
    equal((report["phase"], report["version"]), (phase, version), "wrong package phase/version")
    equal(report["visibleMonotonicNs"], marker["visibleMonotonicNs"], "window timestamp mismatch")
    equal(report["atVisible"], marker["initial"], "window identity snapshot mismatch")
    samples = [report[k] for k in ("atVisible", "before", "after")]
    require(integer(samples[0]["pid"]) and samples[0]["pid"] > 1, "invalid process PID")
    require(isinstance(samples[0]["identity"], str) and samples[0]["identity"], "missing process identity")
    for row in samples:
        equal((row["pid"], row["identity"]), (samples[0]["pid"], samples[0]["identity"]), "different process identity")
        require(integer(row["rssBytes"]) and integer(row["observedMonotonicNs"]), "invalid snapshot")
        require(finite(row["cpuSeconds"]) and row["cpuSeconds"] >= 0, "invalid CPU sample")
    start, visible = report["startMonotonicNs"], report["visibleMonotonicNs"]
    require(integer(start) and integer(visible) and start <= visible <= samples[0]["observedMonotonicNs"] <= samples[1]["observedMonotonicNs"] < samples[2]["observedMonotonicNs"], "invalid native window timing")
    require(samples[0]["cpuSeconds"] <= samples[1]["cpuSeconds"] <= samples[2]["cpuSeconds"], "CPU counter regressed")
    actual = {
        "launchToVisibleMs": (visible-start)/1e6,
        "idleObservationMs": (samples[2]["observedMonotonicNs"]-samples[1]["observedMonotonicNs"])/1e6,
        "idleMainProcessCpuSeconds": samples[2]["cpuSeconds"]-samples[1]["cpuSeconds"],
        "idleMainProcessRssBytes": max(samples[1]["rssBytes"], samples[2]["rssBytes"]),
    }
    require(actual["idleObservationMs"] >= 5000, "observation too short")
    for k, v in actual.items():
        require(finite(report[k]) and math.isclose(report[k], v, rel_tol=1e-10, abs_tol=1e-6), "observation mismatch: "+k)
    png(z, f"installed-{label}.png")


def verify_raw_windows_shell(archive_bytes, *, meta, job_steps, job_logs, pins, manifest):
    """Validate raw success prerequisites, but NOT landed tree or admission.

    meta is independently fetched/normalized GitHub API metadata (never
    synthesized from the evidence being validated). Report is diagnostic only.
    """
    equal(meta["repository"], REPOSITORY, "wrong repository")
    equal(meta["jobName"], "packaged-windows", "wrong job")
    equal(meta["jobConclusion"], "success", "package job not successful")
    for k in ("runId", "attempt", "jobId", "artifactId", "artifactBytes"):
        require(integer(meta[k]), "invalid metadata: "+k)
    expected_name = f'e2e-packaged-windows-{meta["runId"]}-attempt-{meta["attempt"]}'
    equal(meta["artifactName"], expected_name, "wrong package artifact name")
    require(len(archive_bytes) <= 8*1024*1024, "archive too large")
    equal(len(archive_bytes), meta["artifactBytes"], "artifact bytes mismatch")
    archive_hash = sha256(archive_bytes)
    equal("sha256:"+archive_hash, meta["artifactDigest"], "artifact digest mismatch")
    for k in ("headSha", "testedSourceSha", "testedTree"):
        require(SHA.fullmatch(meta[k]), "invalid metadata hash: "+k)
    for name in ("Verify exact public release inputs",
                 "Actual NSIS install, in-place upgrade, launch and uninstall",
                 "Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"):
        matches = [s for s in job_steps if s.get("name") == name]
        require(len(matches) == 1 and matches[0].get("status") == "completed" and matches[0].get("conclusion") == "success",
                "missing successful raw job step: "+name)
    for needle in (
        meta["testedSourceSha"],
        meta["headSha"],
        "HEAD is now at "+meta["testedSourceSha"][:7],
        "##[group]Run scripts/e2e-packaged-windows.ps1",
        "Verified profile storage: old",
        "Verified profile storage: upgrade",
        "Verified profile storage: rollback",
        f"SHA256 digest of uploaded artifact is {archive_hash}",
        f"Artifact {expected_name} successfully finalized. Artifact ID {meta['artifactId']}",
    ):
        require(needle in job_logs, "raw job log binding absent: "+needle)
    # Exact unique real upload finalization and digest; no substring-only
    # acceptance of a conflicting or duplicated actual upload.
    ids=re.findall(r"Artifact "+re.escape(expected_name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",job_logs)
    hashes=re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",job_logs)
    equal(ids,[str(meta["artifactId"])],"wrong/duplicate raw upload artifact ID")
    equal(hashes,[archive_hash],"wrong/duplicate raw upload artifact digest")
    # Source and archive identity are separate from release asset byte identity.
    equal(pins["repository"], REPOSITORY, "wrong release repository")
    equal(pins["repositoryId"], 1460836179, "wrong release repository id")
    equal(pins["schemaVersion"], 1, "wrong release pins schema")
    equal(pins["baseline"]["tag"], manifest["release_tag"], "baseline release tag mismatch")
    equal(pins["baseline"]["commit"], manifest["merged_sha"], "baseline commit mismatch")
    equal(pins["baseline"]["commit"], manifest["release_sha"], "baseline release SHA mismatch")
    equal(pins["baseline"]["assets"], manifest["package_digests"], "baseline manifest digest mismatch")
    equal([pins[x]["version"] for x in ("previous","baseline")], ["0.15.110","0.15.111"], "unexpected release pair")
    with zipfile.ZipFile(io.BytesIO(archive_bytes)) as z:
        files = z.infolist()
        require(len(files) <= 64 and sum(f.file_size for f in files) <= 8*1024*1024, "oversized artifact")
        names = [f.filename for f in files]
        require(len(names) == len(set(names)), "duplicate archive members")
        require(all(re.fullmatch(r"[A-Za-z0-9._-]+", n) and n not in (".","..") for n in names), "unsafe archive member")
        required = {"source-identity.json", "download.json", "packaged-windows-evidence.json", "uninstall-state.json"}
        for phase, _, label in PHASES:
            required.update((f"profile-preservation-{phase}.json", f"package-performance-{label}.json",
                             f"window-identity-{label}.json", f"installed-{label}.png"))
        require(required.issubset(names), "missing raw package proof members")
        source = read_json(z, "source-identity.json")
        for k, expected in (
            ("sourceSha", meta["testedSourceSha"]), ("sourceTree", meta["testedTree"]),
            ("baselineSha", manifest["merged_sha"]), ("checkedBase", manifest["merged_sha"]),
            ("baselineTree", manifest["tree"]), ("sourceRelation", "exact-product-test-only-delta"),
            ("nonTestChanges", []),
        ):
            equal(source[k], expected, "source identity mismatch: "+k)
        require(source["productEquivalent"] is True, "source product equivalence not proven")
        report = read_json(z, "packaged-windows-evidence.json")
        for k, expected in (("schemaVersion", 1), ("platform", "windows"), ("layer", "packaged"),
                            ("sourceSha", meta["testedSourceSha"]), ("githubRunId", str(meta["runId"])),
                            ("outcome", "subchecks-passed"), ("scope", SCOPE)):
            equal(report[k], expected, "package record mismatch: "+k)
        checks = report["checks"]
        equal(len(checks), len(CHECKS), "package checks missing or duplicated")
        equal({(c["id"], c["name"]) for c in checks}, CHECKS, "wrong exact package assertions")
        require(all(c["result"] == "passed" for c in checks), "failed package assertion")
        for c in checks:
            if c["id"] == "GE-NAT-004":
                version = c["details"]["version"]
                require(version in ("0.15.110", "0.15.111") and version in c["name"], "installed version mismatch")
                require(c["details"]["binaryVersion"] in (version, version+".0") and c["details"]["profileRetained"] is True,
                        "installed binary/version evidence absent")
        dl = read_json(z, "download.json")
        equal(dl["platform"], "windows", "wrong download platform")
        equal(len(dl["releases"]), 2, "wrong release download pair")
        for observed, pinned in zip(dl["releases"], [pins["previous"], pins["baseline"]]):
            for k in ("version", "tag", "commit"):
                equal(observed[k], pinned[k], "wrong pinned release "+k)
            require(observed["buildIdentityVerified"] is True, "BUILD identity unverified")
            expected_assets = [a for a in pinned["assets"] if a["name"] in ("BUILD.json", "fork-stable.json", ASSET, ASSET+".sig")]
            equal(len(expected_assets), 4, "missing trusted asset pins")
            equal(observed["assets"], expected_assets, "download asset digests/sizes mismatch")
        hashes = []
        for phase, version, label in PHASES:
            profile = read_json(z, f"profile-preservation-{phase}.json")
            equal(profile["phase"], phase, "wrong preservation phase")
            require(all(profile[k] is True for k in PROFILES), "profile storage preservation failed")
            require(SHA256.fullmatch(profile["sessionSha256"]), "invalid session hash")
            hashes.append(profile["sessionSha256"])
            verify_window_observation(z, label, phase, version, meta["runId"], meta["testedSourceSha"])
        require(len(set(hashes)) == 1, "profile fixture changed across phases")
        uninstall = read_json(z, "uninstall-state.json")
        require(uninstall["binaryRemains"] is False, "installed binary remains")
        equal(uninstall["remainingVerbs"], [], "shell verb remains")
        time = datetime.datetime.fromisoformat(uninstall["checkedAt"])
        require(time.tzinfo is not None, "missing exact uninstall timezone")
    return {"scope":"raw Windows NSIS shell registration/target/uninstall evidence only",
            "caseId":"GE-NAT-001","level":"packaged","platform":"windows",
            "archiveSha256":archive_hash,"testedTree":meta["testedTree"],
            "landedTreeVerified":False,"physical":False,"performance":False}


def verify_landed_tree(root, *, meta, manifest, landed_sha):
    """Separate Git gate; never substitute a newer test-only tree for tested tree."""
    require(SHA.fullmatch(landed_sha), "invalid landed SHA")
    def git(*args):
        return subprocess.check_output(["git","-C",str(root),*args], text=True).strip()
    equal(git("rev-parse",manifest["merged_sha"]+"^{tree}"),manifest["tree"],"local baseline tree mismatch")
    equal(git("rev-parse",landed_sha+"^{tree}"),meta["testedTree"],"landed tree differs from exact tested tree")
    subprocess.run(["git","-C",str(root),"merge-base","--is-ancestor",manifest["merged_sha"],landed_sha],check=True)
    for filename, expected_hash in REVIEWED_PRODUCERS.items():
        raw = subprocess.check_output(["git","-C",str(root),"show",landed_sha+":"+filename])
        equal(sha256(raw),expected_hash,"unreviewed package producer: "+filename)
    workflow=subprocess.check_output(["git","-C",str(root),"show",landed_sha+":.github/workflows/e2e-regression.yml"])
    matches=re.findall(rb"^  packaged-windows:\n.*?(?=^  [a-z][a-z-]+:\n|\Z)",workflow,re.M|re.S)
    require(len(matches)==1 and sha256(matches[0])==REVIEWED_WINDOWS_JOB_SHA256,"unreviewed Windows package job block")
    # Use the shared test-only identity policy rather than a divergent regex.
    paths = subprocess.check_output(["git","-C",str(root),"diff","--name-only","--no-renames","-z",manifest["merged_sha"],landed_sha])
    code = 'import {isTestOnlyDelta} from "./scripts/e2e-source-identity.mjs";import fs from "node:fs";if(!isTestOnlyDelta(fs.readFileSync(0,"utf8").split("\\0").filter(Boolean))) process.exit(1);'
    subprocess.run(["node","--input-type=module","-e",code],cwd=pathlib.Path(root),input=paths,check=True)
    return True
