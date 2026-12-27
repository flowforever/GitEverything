"""Optional ARM64 smoke proof. No canonical admission or physical claim."""
import hashlib
import importlib.util
import json
import math
import os
import pathlib
import plistlib
import re
import struct
import zlib
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
spec = importlib.util.spec_from_file_location("signature", HERE / "e2e-packaged-signature-proof.py")
signature = importlib.util.module_from_spec(spec)
old = sys.dont_write_bytecode
try:
    sys.dont_write_bytecode = True
    spec.loader.exec_module(signature)
finally:
    sys.dont_write_bytecode = old
offline = signature.offline
require = offline.require
VERSION = "0.15.111"
ASSET = "GitDesktop-Flowforever-macos-universal.dmg"
DIGEST = "5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"
SIZE = 54890104
CPU_ARM64 = 0x0100000C
BUNDLE_ID = "io.github.flowforever.gitdesktop"
EXEC = "gitdesktop-flowforever"


def file_sha(p):
    p = offline.regular(p)
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def write_new(p, value):
    with p.open("x", encoding="utf-8") as f:
        json.dump(value, f, indent=2, sort_keys=True, allow_nan=False)
        f.write("\n")


def paths(env):
    require(env.get("GITHUB_ACTIONS") == "true" and env.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and env.get("RUNNER_OS") == "macOS" and env.get("RUNNER_ARCH") == "ARM64"
            and env.get("GITHUB_REPOSITORY") == offline.REPOSITORY, "not exact hosted ARM64 job")
    require(signature.SHA.fullmatch(env.get("GITHUB_SHA","")) and
            signature.POSITIVE.fullmatch(env.get("GITHUB_RUN_ID","")) and
            signature.POSITIVE.fullmatch(env.get("GITHUB_RUN_ATTEMPT","")), "missing source/run attempt")
    require(Path(env["GITHUB_WORKSPACE"]).resolve(strict=True)==ROOT.resolve(strict=True),"wrong checkout")
    parent=Path(env["RUNNER_TEMP"]).resolve(strict=True)
    assets=signature.directory(env["GE_PACKAGED_DIR"],parent,"ge-packaged-input")
    out=signature.directory(env["GE_E2E_OUTPUT_DIR"],parent,"ge-packaged-macos-arm64-evidence")
    root=Path(env["GE_ARM_SMOKE_ROOT"])
    require(re.fullmatch(r"ge-package-arm64\.[A-Za-z0-9]+",root.name),"unexpected owned fixture root")
    root=signature.directory(root,parent,root.name)
    require(len({assets,out,root})==3,"fixture paths overlap")
    return assets,out,root


def verify_inputs(assets,out,env):
    public,_=signature.canonical_checkout_pin(ROOT,"test/e2e/packaged/fork-updater-public-key.b64",
                                             signature.PUBLIC_KEY_FILE_SHA256,"macos",8192)
    raw_pins,_=signature.canonical_checkout_pin(ROOT,"test/e2e/packaged/releases.json",
                                               offline.RELEASE_PINS_SHA256,"macos",1024*1024)
    pins=offline.unique_json(raw_pins)
    baseline,_=signature.bounded_json(ROOT/"docs/quality/baseline/manifest.json")
    download,download_sha=signature.bounded_json(out/"download.json")
    identity,identity_sha=signature.bounded_json(out/"source-identity.json")
    prior,prior_sha=signature.bounded_json(out/"updater-signature-verification.json")
    signature.check_download(download,"macos",pins)
    signature.check_source(identity,baseline,env,ROOT)
    require(prior["platform"]=="macos" and prior["outcome"]=="subchecks-passed"
            and prior["layer"]=="packaged-updater-signature"
            and prior["githubRunId"]==env["GITHUB_RUN_ID"]
            and prior["githubRunAttempt"]==int(env["GITHUB_RUN_ATTEMPT"])
            and prior["sourceSha"]==identity["sourceSha"] and prior["sourceTree"]==identity["sourceTree"]
            and prior["inputDownloadReportSha256"]==download_sha
            and prior["inputSourceIdentitySha256"]==identity_sha
            and prior["releasePinsSha256"]==offline.RELEASE_PINS_SHA256
            and prior["publicKeyFileSha256"]==signature.PUBLIC_KEY_FILE_SHA256,
            "stale/wrong existing signature proof")
    # Independently re-read exact .111 bytes, trusted signature and both
    # Darwin manifest slots. The optional smoke never executes old .110.
    current=offline.verify_release(assets/VERSION,pins["baseline"],public,["macos"],installed="0.15.110")
    require(len(prior["releases"])==2 and prior["releases"][1]==current,"existing signed proof mismatch")
    a=current["assets"][0]
    require(a["sha256"]==DIGEST and a["bytes"]==SIZE and a["asset"]==ASSET and
            a["payloadSignatureVerified"] is True and a["trustedCommentSignatureVerified"] is True,
            "wrong exact smoke package")
    return {"schemaVersion":1,"sourceSha":identity["sourceSha"],"sourceTree":identity["sourceTree"],
            "githubRunId":env["GITHUB_RUN_ID"],"githubRunAttempt":int(env["GITHUB_RUN_ATTEMPT"]),
            "version":VERSION,"releaseCommit":current["releaseCommit"],"package":a,
            "existingSignatureProofSha256":prior_sha,"downloadReportSha256":download_sha}


def copy_proof(root,out):
    bundle=root/"install/GitEverything.app"
    binary=bundle/"Contents/MacOS"/EXEC
    plist=plistlib.loads(offline.regular(bundle/"Contents/Info.plist").read_bytes())
    require(plist["CFBundleIdentifier"]==BUNDLE_ID and plist["CFBundleExecutable"]==EXEC
            and plist["CFBundleShortVersionString"]==VERSION,"copied bundle identity mismatch")
    require(bundle.is_dir() and not bundle.is_symlink() and binary.resolve(strict=True)==binary,
            "copied app/executable is not exact owned path")
    lipo=subprocess.check_output(["/usr/bin/lipo","-archs",str(binary)],text=True).split()
    require(len(lipo)==2 and set(lipo)=={"arm64","x86_64"},"wrong universal slices")
    subprocess.run(["/usr/bin/codesign","--verify","--deep","--strict",str(bundle)],check=True,
                   stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    return {"bundlePath":str(bundle),"executablePath":str(binary),"binarySha256":file_sha(binary),
            "universalSlices":sorted(lipo),"strictLocalCodeSigningVerified":True}


def validate_runtime(r, copy, screenshot):
    """No runtime pass from slice inventory, wrong PID/path, dead app, or signal."""
    require(r["schemaVersion"]==1 and r["architectureProbe"]=="NSRunningApplication.executableArchitecture"
            and type(r["executingCPUType"]) is int and r["executingCPUType"]==CPU_ARM64
            and r["executingArchitecture"]=="arm64" and r["observerArchitecture"]=="arm64",
            "actual process architecture absent or not ARM64")
    require(type(r["pid"]) is int and r["pid"]>1 and r["windowOwnerPid"]==r["pid"]
            and type(r["windowId"]) is int and r["windowId"]>0 and r["windowLayer"]==0,
            "window not owned by exact process")
    require(r["bundleId"]==BUNDLE_ID and r["bundlePath"]==copy["bundlePath"]
            and r["executablePath"]==copy["executablePath"],"wrong exact running bundle")
    for k in ("requestedLaunchAt","actualLaunchAt","observedAt","stableAt","exitedAt","windowWidth","windowHeight"):
        require(type(r[k]) in (int,float) and math.isfinite(r[k]),"invalid runtime value")
    require(r["requestedLaunchAt"]-2<=r["actualLaunchAt"]<=r["observedAt"]
            and r["observedAt"]<=r["stableAt"]<=r["exitedAt"]
            and r["stableAt"]-r["observedAt"]>=4.5
            and r["windowWidth"]>200 and r["windowHeight"]>200,"stale/unstable window/process")
    for key in ("visibleWindowStable","sameProcessValidatedBeforeQuit","normalTerminateRequested","applicationRetired","ownedWindowGone"):
        require(r[key] is True,"missing exact runtime proof "+key)
    require(r["exitReason"]=="exit" and type(r["exitStatus"]) is int and r["exitStatus"]==0,
            "nonzero/forced/signal exit")
    require(r["screenshot"]=="copied-app-arm64.png","wrong screenshot reference")
    screenshot=offline.regular(screenshot)
    require(100<screenshot.stat().st_size<40*1024*1024,"invalid screenshot size")
    # Parse the actual bounded screenshot, including chunk CRCs and complete
    # non-interlaced RGB/RGBA pixel stream. A fabricated 24-byte PNG header
    # or empty/solid screenshot must not satisfy the proof.
    raw=screenshot.read_bytes()
    require(raw[:8]==b"\x89PNG\r\n\x1a\n","not actual PNG file")
    offset=8; chunks=[]; payload=[]; w=h=channels=0
    while offset<len(raw):
        require(offset+12<=len(raw),"truncated PNG chunk")
        length,kind=struct.unpack(">I4s",raw[offset:offset+8])
        require(offset+12+length<=len(raw),"invalid PNG chunk length")
        data=raw[offset+8:offset+8+length]
        crc=struct.unpack(">I",raw[offset+8+length:offset+12+length])[0]
        require(zlib.crc32(kind+data)&0xffffffff==crc,"PNG CRC mismatch")
        offset+=12+length
        if not chunks:
            require(kind==b"IHDR" and length==13,"PNG missing exact IHDR")
            w,h,bits,color,compression,filter_method,interlace=struct.unpack(">IIBBBBB",data)
            require(200<w<=8192 and 200<h<=8192 and bits==8 and color in (2,6)
                    and (compression,filter_method,interlace)==(0,0,0),"unsupported screenshot dimensions/pixel format")
            channels=3 if color==2 else 4
        elif kind==b"IHDR": raise ValueError("duplicate PNG IHDR")
        if kind==b"IDAT": payload.append(data)
        chunks.append(kind)
        if kind==b"IEND":
            require(length==0 and offset==len(raw),"PNG unexpected trailing data")
            break
        require(len(chunks)<=4096,"too many PNG chunks")
    require(chunks and chunks[-1]==b"IEND" and payload,"PNG missing data/end")
    stride=w*channels+1; expected=h*stride
    require(expected<=128*1024*1024,"oversized screenshot pixel buffer")
    decoder=zlib.decompressobj()
    pixels=decoder.decompress(b"".join(payload),expected+1)
    require(decoder.eof and not decoder.unused_data and not decoder.unconsumed_tail
            and len(pixels)==expected,"incomplete/oversized PNG pixels")
    require(all(pixels[i] in (0,1,2,3,4) for i in range(0,expected,stride)),"invalid PNG row filters")
    # A screenshot of a real app is not an empty/malformed stream. Pixel
    # diversity here is only an anti-false-pass check, not UI content OCR.
    require(len(set(pixels))>4,"screenshot lacks pixel detail")
    return {"sha256":file_sha(screenshot),"bytes":screenshot.stat().st_size,"width":w,"height":h}



def main():
    assets,out,root=paths(os.environ)
    action=sys.argv[1]
    if action=="input":
        write_new(out/"arm64-input-proof.json",verify_inputs(assets,out,os.environ))
    elif action=="copy":
        write_new(out/"arm64-copy-proof.json",copy_proof(root,out))
    elif action=="final":
        proof,_=signature.bounded_json(out/"arm64-input-proof.json")
        require(proof==verify_inputs(assets,out,os.environ),"package proof changed")
        copy,_=signature.bounded_json(out/"arm64-copy-proof.json")
        require(copy==copy_proof(root,out),"copied executable changed after launch")
        runtime,runtime_sha=signature.bounded_json(out/"arm64-runtime.json")
        shot=validate_runtime(runtime,copy,out/"copied-app-arm64.png")
        write_new(out/"macos-arm64-smoke-evidence.json",{
            **proof,"scope":"Optional GitHub-hosted ARM64 copied released DMG launch/window/normal quit smoke only",
            "layer":"optional-packaged-arm64-smoke","outcome":"smoke-passed",
            "platform":"macos","runnerArchitecture":"ARM64","copy":copy,
            "runtime":runtime,"runtimeReportSha256":runtime_sha,"windowScreenshot":shot,
            "caseAdmitted":False,"physicalVerified":False,"updaterInstallVerified":False,
            "gatekeeperVerified":False,"notarizationVerified":False,"nativeFullRegressionVerified":False,
        })
    else: raise ValueError("unknown smoke proof stage")

if __name__=="__main__":
    main()
