"""Verify the existing two pinned package downloads before installation.

Reads only the existing disposable hosted job inputs. No network, install,
private signing secret, OS trust assertion, or admission. The same reviewed
offline cryptographic verifier independently re-reads both payloads. Any
missing/malformed/mismatched input or unavailable verifier fails closed.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys

import cryptography
from cryptography.hazmat.backends.openssl.backend import backend

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
spec = importlib.util.spec_from_file_location("offline_signature", HERE / "e2e-offline-updater-signatures.py")
offline = importlib.util.module_from_spec(spec)
# Keep even the module import read-only; no untracked pycache in checkout.
old_bytecode = sys.dont_write_bytecode
try:
    sys.dont_write_bytecode = True
    spec.loader.exec_module(offline)
finally:
    sys.dont_write_bytecode = old_bytecode
require = offline.require
PUBLIC_KEY_FILE_SHA256 = "804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91"
OS_NAMES = {"linux": "Linux", "macos": "macOS", "windows": "Windows"}
REPORT_NAME = "updater-signature-verification.json"
SHA = re.compile(r"^[a-f0-9]{40}$")
POSITIVE = re.compile(r"^[1-9][0-9]*$")


def directory(raw, parent, name):
    path = Path(raw)
    require(not path.is_symlink() and not getattr(path, "is_junction", lambda: False)(), "fixture directory is a link")
    resolved = path.resolve(strict=True)
    require(resolved.is_dir() and resolved.parent == parent and resolved.name == name,
            "not the exact direct hosted fixture directory")
    return resolved


def fixture_paths(platform, env):
    require(platform in OS_NAMES, "unknown platform")
    require(env.get("GITHUB_ACTIONS") == "true" and env.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and env.get("RUNNER_OS") == OS_NAMES[platform] and env.get("GITHUB_REPOSITORY") == offline.REPOSITORY,
            "not the exact disposable hosted platform job")
    require(SHA.fullmatch(env.get("GITHUB_SHA", "")) and POSITIVE.fullmatch(env.get("GITHUB_RUN_ID", ""))
            and POSITIVE.fullmatch(env.get("GITHUB_RUN_ATTEMPT", "")), "missing actual hosted source/run identity")
    parent = Path(env["RUNNER_TEMP"]).resolve(strict=True)
    assets = directory(env["GE_PACKAGED_DIR"], parent, "ge-packaged-input")
    out = directory(env["GE_E2E_OUTPUT_DIR"], parent, f"ge-packaged-{platform}-evidence")
    require(assets != out, "input/output overlap")
    for version in ("0.15.110", "0.15.111"):
        directory(assets / version, assets, version)
    report=out/REPORT_NAME
    require(not report.exists() and not report.is_symlink(), "signature proof output already exists")
    return assets, out


def bounded_json(path):
    path=offline.regular(path)
    require(path.stat().st_size <= 1024*1024, "oversized existing evidence")
    raw=path.read_bytes()
    return offline.unique_json(raw), offline.sha(raw)


def canonical_checkout_pin(root,relative,expected_sha,platform,limit):
    """Read exact tracked Git blob; accept only literal or exact Windows CRLF checkout.
    No strip, generic replacement of arbitrary CR, or trusting mutable checkout bytes.
    """
    require(relative in ("test/e2e/packaged/fork-updater-public-key.b64",
                         "test/e2e/packaged/releases.json"),"unexpected pin path")
    path=offline.regular(root/relative)
    require(path.stat().st_size <= 2*limit,"oversized checkout pin")
    canonical=subprocess.check_output(["git","cat-file","blob","HEAD:"+relative],cwd=root)
    require(0<len(canonical)<=limit and offline.sha(canonical)==expected_sha,
            "exact reviewed Git pin blob differs: "+relative)
    require(b"\r" not in canonical and canonical.endswith(b"\n"),"noncanonical reviewed pin blob")
    if relative.endswith(".b64"):
        require(re.fullmatch(rb"[A-Za-z0-9+/]+={0,2}\n",canonical),"public key must be one canonical ASCII base64 line")
        offline.parse_key(canonical,offline.FORK_KEY_SHA256)
    raw=path.read_bytes()
    if raw==canonical:
        newline="exact-lf"
    else:
        require(platform=="windows" and raw==canonical.replace(b"\n",b"\r\n"),
                "checkout pin differs beyond exact Windows CRLF conversion: "+relative)
        newline="windows-crlf-exact"
    return canonical,{"gitBlobSha256":expected_sha,"checkoutSha256":offline.sha(raw),"checkoutEncoding":newline}


def check_download(report, platform, pins):
    require(report["platform"] == platform and len(report["releases"]) == 2, "wrong downloaded platform/release count")
    asset=offline.SLOTS[platform][0]
    names={"BUILD.json", "fork-stable.json", asset, asset+".sig"}
    for row, expected in zip(report["releases"], (pins["previous"],pins["baseline"])):
        for key in ("version", "tag", "commit"):
            require(row[key] == expected[key], "download report identity mismatch: "+key)
        require(row["buildIdentityVerified"] is True, "download BUILD proof missing")
        require(row["assets"] == [a for a in expected["assets"] if a["name"] in names], "download report pin/digest mismatch")


def check_source(identity, baseline, env, root):
    def git(*args):
        return subprocess.check_output(["git",*args],cwd=root,text=True).strip()
    require(identity["sourceSha"] == env["GITHUB_SHA"] == git("rev-parse","HEAD"),"downloaded source SHA mismatch")
    require(identity["sourceTree"] == git("rev-parse","HEAD^{tree}"),"downloaded source tree mismatch")
    require(identity["baselineSha"] == baseline["merged_sha"] == baseline["release_sha"],"source baseline SHA mismatch")
    require(identity["baselineTree"] == baseline["tree"] == git("rev-parse",baseline["merged_sha"]+"^{tree}"),
            "source baseline tree mismatch")
    # Package jobs may also run for feature PRs. Bind their exact source
    # identity, but do not claim equivalent or grant baseline credit. The
    # independent admission audit requires exact product-equivalent source.
    if identity["productEquivalent"] is True:
        require(identity["sourceRelation"] == "exact-product-test-only-delta"
                and identity["checkedBase"] == baseline["merged_sha"] and identity["nonTestChanges"] == [],
                "invalid product-equivalence claim")


def verify_existing(platform, env, root=ROOT):
    assets,out=fixture_paths(platform,env)
    require(Path(env["GITHUB_WORKSPACE"]).resolve(strict=True) == root.resolve(strict=True),"wrong checkout")
    manifest_path=root/"docs/quality/baseline/manifest.json"
    public,key_proof=canonical_checkout_pin(root,"test/e2e/packaged/fork-updater-public-key.b64",
                                               PUBLIC_KEY_FILE_SHA256,platform,8192)
    raw_pins,pins_proof=canonical_checkout_pin(root,"test/e2e/packaged/releases.json",
                                                offline.RELEASE_PINS_SHA256,platform,1024*1024)
    pins=offline.unique_json(raw_pins)
    pins_sha=offline.sha(raw_pins)
    baseline,_=bounded_json(manifest_path)
    download,download_sha=bounded_json(out/"download.json")
    identity,identity_sha=bounded_json(out/"source-identity.json")
    check_download(download,platform,pins)
    check_source(identity,baseline,env,root)
    result=offline.verify_pair_bytes(assets,public,raw_pins,manifest_path,[platform])
    require(result["platformsVerified"] == [platform] and len(result["releases"]) == 2,"wrong actual signature result scope")
    for release in result["releases"]:
        require(len(release["assets"]) == 1 and release["assets"][0]["platform"] == platform
                and release["assets"][0]["payloadSignatureVerified"] is True
                and release["assets"][0]["trustedCommentSignatureVerified"] is True,
                "missing exact cryptographic proof")
    require([r["version"] for r in result["releases"]] == ["0.15.110","0.15.111"],"wrong exact signed version pair")
    return out, {**result,"layer":"packaged-updater-signature","platform":platform,
        "outcome":"subchecks-passed","githubRunId":env["GITHUB_RUN_ID"],"githubRunAttempt":int(env["GITHUB_RUN_ATTEMPT"]),
        "sourceSha":identity["sourceSha"],"sourceTree":identity["sourceTree"],"sourceIdentity":identity,
        "inputDownloadReportSha256":download_sha,"inputSourceIdentitySha256":identity_sha,
        "releasePinsSha256":pins_sha,"publicKeyFileSha256":PUBLIC_KEY_FILE_SHA256,
        "canonicalCheckoutPins":{"releasePins":pins_proof,"publicKey":key_proof},
        "cryptographyVersion":cryptography.__version__,"opensslVersion":backend.openssl_version_text(),
        "installExecuted":False,"networkDownloaded":False}


def write_proof(out,result):
    target=out/REPORT_NAME
    # Exclusive creation; no reuse or overwrite from earlier attempts.
    with target.open("x",encoding="utf-8",newline="\n") as f:
        json.dump(result,f,indent=2)
        f.write("\n")
    return target


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("platform",choices=tuple(OS_NAMES))
    args=cli.parse_args(argv)
    try:
        out,result=verify_existing(args.platform,os.environ)
        write_proof(out,result)
    except (ValueError,OSError,KeyError,TypeError,subprocess.SubprocessError) as exc:
        print("Packaged signature verification failed or blocked:",exc,file=sys.stderr)
        return 1
    print("Both pinned signed payloads independently verified; no installation or OS signing claim.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
