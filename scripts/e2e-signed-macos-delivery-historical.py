"""Fixed #175 signed macOS private DMG delivery candidate, not admission.

Exact actual signed application, native normal Quit and private removal.
Separate from canonical/native, updater, notarization and physical claims.
Only the protected read-only live audit authenticates the exact run metadata,
producer and consumer job uploads, source and immutable raw ZIP.
"""
import hashlib
import importlib.util
import json
import re
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
spec = importlib.util.spec_from_file_location("historical", HERE / "e2e-historical-scope-audit.py")
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)
s = h.signed
req, sha, parse = h.req, h.sha, h.parse

HEAD = "d9b952e8270c7127e8c041afe6182f97db378545"
TREE = "d606f5d0fe5790021a6dc774e0a34939886505d0"
RUN, JOB, SCOPE_JOB = 52200572637, 161421320010, 161421180955
SKIPPED = {161421321860, 161421322328}
ARTIFACT, SIZE = 18012111991, 124270
DIGEST = "abeefe8bd75ef11272f255fdb83664529c6448dd8b654a92790683c0c65be8c8"
NAME = f"nonadmission-signed-package-ui-{RUN}-attempt-1-macos-portable-delivery"
POLICY = "signed-portable-macos-delivery-historical-v1"
CORE_ID = "delivery-install-launch-remove"
BRANCH = "test/e2e-signed-package-pilot"
PRODUCER_NAME = f"nonadmission-signed-package-input-{s.RUN}-attempt-1-macos"
P_JOB, P_ART, P_SIZE, P_DIGEST, *_ = s.P["macos"]
ASSET = {"name": "GitDesktop-Flowforever-macos-universal.dmg", "bytes": 54890104,
         "digest": "sha256:5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"}
EXE_SHA = "8e9697cd94c8ed5470d169e6871f805dfc22889d5c32e32dca199ddf161d6225"
ROOT_PATH = "/Users/runner/work/_temp/ge-signed-mac-delivery.mfaewbvc"
BUNDLE = ROOT_PATH + "/install/GitEverything.app"
BINARY = BUNDLE + "/Contents/MacOS/gitdesktop-flowforever"
BUNDLE_ID = "io.github.flowforever.gitdesktop"
SHOT = {"path": "actual-signed-dmg-before-quit.png", "sha256": "b74a4a6a379e6666e9d0e61175a953e677be7179618038edb7277c3ff28f46c1",
        "width": 1392, "height": 912}
MEMBERS = {
    "actual-app-delivery.log", "actual-signed-dmg-before-quit.png", "codesign-delivery.log",
    "delivery-helper-build.log", "delivery-initial-window.json", "delivery-installed.json",
    "delivery-native-quit.json", "delivery-process-exit.json", "delivery-removal.json",
    "delivery-window.json", "download.json", "external-checks.jsonl", "external-ui-report.json",
    "native-ui-package-proof.json", "producer-artifact-provenance.json", "producer-signature-verification.json",
    "producer-source-identity.json", "source-identity.json", "transfer-manifest.json",
    "updater-signature-verification.json",
}
CHECKS = (
    "actual signed 0.15.111 DMG mounts read-only, private copied bundle verifies and launches exact native window",
    "actual signed macOS app exits normally after one targeted native Cmd+Q and exact process wait status zero",
    "actual private copied DMG bundle and synthetic profile removed after native exit; source payload unchanged",
)
IDENTITY = {"pid": 4473, "window": 74, "binary": BINARY, "bundle": BUNDLE}
REMOVAL = {k: True for k in (
    "gitUnchanged", "mountDetached", "noSystemOrUserApplicationsInstall", "originalSignedPayloadUnchanged",
    "ownedSyntheticProfileRemoved", "portableCopyOnly", "privateAppBundleRemoved",
    "privateFixtureRootRemoved", "syntheticRepoRemoved",
)}


def context(run, head):
    return {"attempt": 1, "dispatchScope": "dedicated-signed-package-nonadmission", "head": head,
            "profile": "daily", "ref": "refs/heads/" + BRANCH, "run": run, "source": head}


def verify_cryptography(z, prior):
    prev = parse(z.read("producer-signature-verification.json"))
    cur = parse(z.read("updater-signature-verification.json"))
    p = parse(z.read("producer-artifact-provenance.json"))
    t = parse(z.read("transfer-manifest.json"))
    req(p["context"] == context(RUN, HEAD) and p["tree"] == TREE and p["platform"] == "macos" and
        p["producerContext"] == context(s.RUN, s.HEAD) and p["producerTree"] == s.TREE, "wrong exact current/producer")
    req(p["reusePolicy"] == "immutable-published-release-prior-producer-v1" and
        p["consumerSignatureReverified"] is True and p["caseResultsReused"] is False, "cached or unsigned package")
    pp = p["producer"]
    req((pp["jobId"], pp["artifactId"], pp["metadataSize"], pp["sha256"], pp["conclusion"], pp["name"], pp["artifactName"], pp["jobName"]) ==
        (P_JOB, P_ART, P_SIZE, P_DIGEST, "success", PRODUCER_NAME, PRODUCER_NAME,
         "NON-ADMISSION signed package producer (macos)"), "wrong immutable producer")
    req(sha(z.read("transfer-manifest.json")) == p["manifestSha256"] ==
        "c93c4014697ded9b4b7504b81de355189db1c1e7b29307256b23a58dfd1b827c" and
        t["context"] == p["producerContext"] and t["tree"] == s.TREE and t["producerJobId"] == P_JOB and
        t["platform"] == "macos", "transfer pin")
    for file, key, expected in (
        ("producer-signature-verification.json", "producerSignatureProofSha256", "b41938e8cb09714983d1a2cedb4ec42b054f5ea20925c848dfb34c9846a108ec"),
        ("producer-source-identity.json", "producerSourceIdentitySha256", "6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e"),
        ("updater-signature-verification.json", "consumerSignatureProofSha256", "5959c5473a06588f0a27aef145ca90e195d0db98e01a037377e687da9388a8da"),
    ):
        req(sha(z.read(file)) == p[key] == expected, "nested proof digest")
    for proof, run, head, tree in ((prev, s.RUN, s.HEAD, s.TREE), (cur, RUN, HEAD, TREE)):
        req(proof["sourceIdentity"] == h.ident(head, tree) and proof["githubRunId"] == str(run) and
            proof["githubRunAttempt"] == 1 and proof["sourceSha"] == head and proof["sourceTree"] == tree,
            "signature source")
        req(proof["platformsVerified"] == ["macos"] and proof["platform"] == "macos" and
            proof["outcome"] == "subchecks-passed" and
            all(proof[k] is False for k in ("caseAdmitted", "osCodeSigningVerified", "updaterInstallVerified",
                                          "physicalVerified", "installExecuted")), "signature scope")
        for k in ("keyId", "keySha256", "keyProvenance"):
            req(proof[k] == prior[k], "key provenance")
        req(len(proof["releases"]) == len(prior["releases"]) == 2, "signature release count")
        for value, original in zip(proof["releases"], prior["releases"]):
            req(value == {**original, "assets": [f for f in original["assets"] if f["platform"] == "macos"]},
                "independent cryptographic prior differs")
    req(parse(z.read("producer-source-identity.json")) == h.ident(s.HEAD, s.TREE), "wrong retained producer source")
    download = parse(z.read("download.json"))
    req(download["platform"] == "macos" and len(download["releases"]) == 2 and
        sha(z.read("download.json")) == t["files"]["download.json"]["sha256"], "download scope/transfer pin")
    assets = [a for release in download["releases"] if release["version"] == "0.15.111" and
              release["commit"] == h.B and release["buildIdentityVerified"] is True
              for a in release["assets"] if a["name"] == ASSET["name"]]
    req(assets == [ASSET] and t["files"]["0.15.111/" + ASSET["name"]] ==
        {"size": ASSET["bytes"], "sha256": ASSET["digest"][7:]}, "wrong exact downloaded signed DMG")
    ui = parse(z.read("native-ui-package-proof.json"))
    req(ui == {"asset": ASSET, "assetPath": "/Users/runner/work/_temp/ge-packaged-input/0.15.111/" + ASSET["name"],
               "context": context(RUN, HEAD), "platform": "macos", "producer": pp,
               "releaseCommit": h.B, "scope": "actual published 0.15.111 package input; no UI evidence yet",
               "signatureProofSha256": p["consumerSignatureProofSha256"], "sourceTree": TREE, "version": "0.15.111"},
        "wrong exact executed signed input")
    return pp


def exact_json(actual, expected):
    # In Python True == 1 and False == 0; an exact receipt must preserve
    # JSON types as well as values.
    return json.dumps(actual, sort_keys=True, separators=(",", ":")) == json.dumps(
        expected, sort_keys=True, separators=(",", ":"))


def verify_semantics(z):
    r = lambda n: parse(z.read(n))
    installed = r("delivery-installed.json")
    req(installed["version"] == "0.15.111" and installed["bundleId"] == BUNDLE_ID and
        installed["privateBundle"] == BUNDLE and installed["binary"] == BINARY and
        installed["binarySha256"] == EXE_SHA and installed["mount"] == ROOT_PATH + "/mount" and
        installed["device"] == "/dev/disk2s1" and installed["profile"] ==
        "/Users/runner/Library/Application Support/" + BUNDLE_ID and all(installed[k] is True for k in
        ("readOnlyAttach", "actualMountReadOnly", "localCodeSignVerified", "mountDetachedAfterCopy",
         "profileAbsentBefore", "systemInstallAbsentBefore")), "wrong exact read-only private bundle installation")
    code = z.read("codesign-delivery.log").decode("utf-8")
    req(code.splitlines() == [BUNDLE + ": valid on disk", BUNDLE + ": satisfies its Designated Requirement"],
        "actual local code signature proof differs")
    git = installed["actualGitBefore"]
    head = git["head"]
    content = b"synthetic signed delivery fixture\n"
    blob = hashlib.sha1(b"blob " + str(len(content)).encode() + b"\0" + content).hexdigest()
    req(re.fullmatch("[0-9a-f]{40}", head) and git ==
        {"head": head, "branch": "refs/heads/main", "index": "100644 " + blob + " 0\tfixture.txt",
         "refs": head + " refs/heads/main", "remotes": "", "status": "", "worktreeSha256": sha(content)},
        "wrong exact local Git fixture")
    initial = {**IDENTITY, "bundleId": BUNDLE_ID, "width": 1280, "height": 800}
    ready = {**initial, "foregroundVerified": True, "ready": {"bounds": [548, 74, 663, 106],
              "existingGrant": True, "label": "Repositories", "role": "AXRadioButton"}}
    req(exact_json(r("delivery-initial-window.json"), initial) and
        exact_json(r("delivery-window.json"), {**ready, "screenshot": SHOT}),
        "wrong original owned native window or exact AX readiness")
    shot = z.read(SHOT["path"])
    req(len(shot) > 1000 and shot[:8] == b"\x89PNG\r\n\x1a\n" and shot[12:16] == b"IHDR" and
        struct.unpack(">II", shot[16:24]) == (SHOT["width"], SHOT["height"]) and sha(shot) == SHOT["sha256"],
        "wrong actual owned screenshot")
    close = {**IDENTITY, "operation": "targeted native Cmd+Q", "foregroundVerified": True,
             "accessibilityExistingGrant": True, "eventExistingGrant": True,
             "permissionsChanged": False, "globalInputPosted": False, "signalSent": False}
    request = r("delivery-native-quit.json")
    req(exact_json(request, close) and all(type(request[k]) is bool for k in
        ("foregroundVerified", "accessibilityExistingGrant", "eventExistingGrant",
         "permissionsChanged", "globalInputPosted", "signalSent")), "native normal Quit request differs")
    retired = {**IDENTITY, "pidAbsent": True, "runningApplicationAbsent": True,
               "exactBundleNotRunning": True, "windowAbsent": True, "windowServerAvailable": True}
    exited = r("delivery-process-exit.json")
    req(exact_json(exited, {"window": ready, "request": close, "retired": retired, "waitStatus": 0,
                   "cleanupSignalUsed": False, "gitUnchanged": True}) and type(exited["waitStatus"]) is int and
        exited["cleanupSignalUsed"] is False and exited["gitUnchanged"] is True and
        all(exited["retired"][k] is True for k in retired if type(retired[k]) is bool),
        "actual direct process wait zero/retirement/no signal/Git proof")
    removal = r("delivery-removal.json")
    req(exact_json(removal, REMOVAL) and all(v is True for v in removal.values()), "private removal or payload/Git proof")
    report = r("external-ui-report.json")
    expected = [{"caseId": "GE-NAT-004", "check": name, "result": "observed-passed-subcheck",
                 "scope": "actual signed private DMG copy, native normal Quit and removal; non-admission"}
                for name in CHECKS]
    req(report == {"platform": "macos", "version": "0.15.111", "sourceSha": HEAD, "run": str(RUN),
                   "outcome": "subchecks-passed", "checks": expected, "baselineAdmission": False,
                   "scope": "actual DMG read-only mount/private copy/local codesign/owned window/normal native Cmd+Q/wait zero/removal; not Gatekeeper, notarization, updater or physical proof"} and
        report["baselineAdmission"] is False and [parse(line) for line in z.read("external-checks.jsonl").splitlines()] == expected,
        "wrong actual raw report scope or missing/duplicate journal markers")
    return {"coreId": CORE_ID, "platform": "macos", "markers": list(CHECKS), "axReady": True,
            "normalWaitStatus": 0, "nativeWindowRetired": True, "privateBundleRemoved": True,
            "privateProfileRemoved": True, "privateFixtureRootRemoved": True,
            "originalSignedPayloadUnchanged": True, "gitUnchanged": True}


def verify_raw(raw, prior):
    with h.open_zip(raw, SIZE, DIGEST) as z:
        req(set(z.namelist()) == MEMBERS and len(z.namelist()) == 20 and
            parse(z.read("source-identity.json")) == h.ident(HEAD, TREE), "wrong raw membership/source")
        verify_cryptography(z, prior)
        eligible = verify_semantics(z)
    return {"policy": POLICY, "source": HEAD, "tree": TREE, "run": RUN, "attempt": 1,
            "caseAdmitted": False, "signedCoreDenominator": 27, "functionalCoverageSeparate": True,
            "scope": "exact signed macOS private DMG delivery candidate; no Gatekeeper, notarization, updater or physical claim",
            "rawArtifact": {"jobId": JOB, "artifactId": ARTIFACT, "size": SIZE, "sha256": DIGEST},
            "producerArtifact": {"run": s.RUN, "jobId": P_JOB, "artifactId": P_ART, "size": P_SIZE, "sha256": P_DIGEST},
            "eligible": [eligible]}


def audit(repo, prior_dir, get=h.old.github_get):
    run = h.exact_run(get, RUN, HEAD, TREE, BRANCH)
    req(run["status"] == "completed" and run["conclusion"] == "success", "wrong full run")
    h.local_source(repo, HEAD, TREE, allow_docs=True)
    h.local_source(repo, s.HEAD, s.TREE, allow_docs=True)
    req(h.git(repo, "rev-parse", HEAD + "^").decode().strip() == "8ea4d7bfbbf4f38ef1d106ebaae4dcde44c4a079",
        "wrong exact signed consumer parent")
    jobs = h.jobs_of(get, RUN)
    h.exact_job(jobs, SCOPE_JOB, "NON-ADMISSION exact signed-package pilot scope", RUN, HEAD,
                ("Refuse any wrong branch event or readiness profile", "Local macOS normal Quit and removal guard (UT only)"))
    h.exact_job(jobs, JOB, "NON-ADMISSION released package (macos / portable-delivery)", RUN, HEAD,
                ("Authenticate pinned prior producer raw ZIP and independently verify signed payloads again",
                 "Actual released macOS DMG private delivery and native normal Quit",
                 "Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    req(len(jobs) == 4 and {j["id"] for j in jobs if j["conclusion"] == "success"} == {SCOPE_JOB, JOB} and
        {j["id"] for j in jobs if j["conclusion"] == "skipped"} == SKIPPED and
        all(j["status"] == "completed" for j in jobs), "wrong exact scoped job roster")
    arts = h.arts_of(get, RUN)
    req({a["id"] for a in arts} == {ARTIFACT}, "wrong sole raw artifact")
    h.exact_artifact(get, arts, RUN, HEAD, ARTIFACT, NAME, SIZE, DIGEST)
    h.upload_log(get, JOB, NAME, DIGEST, ARTIFACT)
    h.exact_run(get, s.RUN, s.HEAD, s.TREE, BRANCH)
    h.exact_job(h.jobs_of(get, s.RUN), P_JOB, "NON-ADMISSION signed package producer (macos)", s.RUN, s.HEAD,
                ("Download and independently verify exact immutable signed release pair (Unix)",
                 "Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get, h.arts_of(get, s.RUN), s.RUN, s.HEAD, P_ART, PRODUCER_NAME, P_SIZE, P_DIGEST)
    h.upload_log(get, P_JOB, PRODUCER_NAME, P_DIGEST, P_ART)
    return verify_raw(get(f"actions/artifacts/{ARTIFACT}/zip"), s.prior_proof(prior_dir))


if __name__ == "__main__":
    req(len(sys.argv) == 3, "usage: audit RAW_ZIP PRIOR_PROOF_DIR (offline candidate only)")
    print(json.dumps(verify_raw(Path(sys.argv[1]).read_bytes(), s.prior_proof(Path(sys.argv[2]))),
                     sort_keys=True, indent=2))
