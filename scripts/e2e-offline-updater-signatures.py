"""Strict offline Tauri fork-stable updater signature proof; never installs.

Uses independent Ed25519 verification (Python cryptography/OpenSSL) and
BLAKE2b-512 for the observed prehashed Minisign ED format. Deliberately refuses
legacy Ed signatures, unpinned public keys, and unsupported release versions.
This does not prove OS signing/notarization, actual updater installation,
physical behavior or a complete E2E Case. Do not execute downloaded assets.
"""
import argparse
import base64
import hashlib
import json
import pathlib
import re
import sys

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    from cryptography.exceptions import InvalidSignature
except ImportError:
    raise SystemExit("Blocked: Python cryptography Ed25519 verifier unavailable; no fallback")

# Independently observed public key in actual successful validate jobs:
# 0.15.110 run 51920428300 job 160544966133 and
# 0.15.111 run 51945923364 job 160627566126. Only the public key fingerprint
# is pinned here. Never read private signing configuration.
FORK_KEY_SHA256 = "d243761b9259d575c5bfb13216f8692ed79430f7b954c02fb7cd53e0e07cf207"
FORK_KEY_ID = "87998856a7efef64"
# The exact previously reviewed two-release pin document. Changes require review.
RELEASE_PINS_SHA256 = "7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7"
REPOSITORY = "flowforever/GitEverything"
RELEASES = {
    "0.15.110": ("0bb96913c5fab7bff92aeb100b486742067f3d68", 51920428300, 160544966133, 160545193859),
    "0.15.111": ("12e765ef63790bd41900bcd0164e088ae2a8b520", 51945923364, 160627566126, 160627786253),
}
SLOTS = {
    "linux": ("GitDesktop-Flowforever-linux-x86_64.AppImage", ("linux-x86_64", "linux-x86_64-appimage")),
    "windows": ("GitDesktop-Flowforever-windows-x86_64.exe", ("windows-x86_64", "windows-x86_64-nsis")),
    "macos": ("GitDesktop-Flowforever-macos-universal.dmg", ("darwin-aarch64", "darwin-aarch64-app", "darwin-x86_64", "darwin-x86_64-app")),
}
HEX = re.compile(r"^[a-f0-9]{64}$")
VERSION = re.compile(r"^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})$")
TRUSTED = b"trusted comment: "
MAX_PAYLOAD = 200*1024*1024


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canon_b64(encoded):
    """Accept one canonical base64 string, not whitespace or alternate format."""
    if isinstance(encoded,str):
        encoded=encoded.encode("ascii",errors="strict")
    decoded=base64.b64decode(encoded,validate=True)
    require(base64.b64encode(decoded)==encoded,"noncanonical base64")
    return decoded


def envelope(encoded, lines):
    # Tauri .sig/pubkey files have one base64 string, optionally one trailing
    # newline. Reject extra data and non-ASCII/control bytes in decoded lines.
    if isinstance(encoded,str): encoded=encoded.encode("ascii",errors="strict")
    require(0<len(encoded)<=8192,"invalid envelope length")
    if encoded.endswith(b"\r\n"): encoded=encoded[:-2]
    elif encoded.endswith(b"\n"): encoded=encoded[:-1]
    decoded=canon_b64(encoded)
    rows=decoded.splitlines()
    require(len(rows)==lines,"wrong Minisign envelope line count")
    require(all(row and all(c==9 or 32<=c<=126 for c in row) for row in rows),"invalid Minisign text")
    # splitlines() accepts extra line separators; only LF/CRLF allowed.
    require(decoded in (b"\n".join(rows),b"\n".join(rows)+b"\n",
                        b"\r\n".join(rows),b"\r\n".join(rows)+b"\r\n"),
            "unexpected line ending or trailing data")
    return rows


def parse_key(encoded, expected_fingerprint):
    require(isinstance(expected_fingerprint,str) and HEX.fullmatch(expected_fingerprint),"missing trusted public key fingerprint")
    rows=envelope(encoded,2)
    require(rows[0].startswith(b"untrusted comment: minisign public key"),"not Minisign public key")
    raw=canon_b64(rows[1])
    require(len(raw)==42 and raw[:2]==b"Ed","unsupported public key algorithm/length")
    require(sha(raw)==expected_fingerprint,"public key differs from trusted exact identity")
    return raw[2:10],Ed25519PublicKey.from_public_bytes(raw[10:]),sha(raw)


def parse_signature(encoded):
    rows=envelope(encoded,4)
    require(rows[0].startswith(b"untrusted comment: signature from "),"invalid signature comment")
    body=canon_b64(rows[1])
    require(len(body)==74 and body[:2]==b"ED","only prehashed Minisign ED accepted")
    require(rows[2].startswith(TRUSTED),"missing trusted comment")
    comment=rows[2][len(TRUSTED):]
    require(0<len(comment)<=1024,"invalid trusted comment length")
    global_sig=canon_b64(rows[3])
    require(len(global_sig)==64,"invalid global signature length")
    return body[2:10],body[10:],comment,global_sig


def version_tuple(version):
    require(isinstance(version,str) and VERSION.fullmatch(version),"noncanonical signed release version")
    return tuple(map(int,version.split(".")))


def verify_prehashed(prehash, signature, public_key, *, fingerprint, version, installed=None):
    require(len(prehash)==64,"invalid BLAKE2b-512 digest")
    key_id,key,key_fingerprint=parse_key(public_key,fingerprint)
    sig_id,payload_sig,comment,global_sig=parse_signature(signature)
    require(key_id==sig_id,"signature key identity mismatch")
    # Both Ed25519 signatures MUST verify, using actual cryptography primitives.
    try:
        key.verify(payload_sig,prehash)
        key.verify(global_sig,payload_sig+comment)
    except InvalidSignature as exc:
        raise ValueError("cryptographic signature verification failed") from exc
    # Only interpret trusted version after the cryptographic comment proof.
    fields=comment.decode("ascii").split("\t")
    versions=[field.removeprefix("version:") for field in fields if field.startswith("version:")]
    require(len(versions)==1,"missing/duplicate signed version")
    require(version_tuple(versions[0])==version_tuple(version),"signed version differs from manifest/version pin")
    if installed is not None:
        require(version_tuple(version)>version_tuple(installed),"update not newer than installed version")
    return {"algorithm":"Minisign ED: Ed25519 over BLAKE2b-512; Ed25519 global trusted-comment binding",
            "keyId":key_id[::-1].hex(),"keySha256":key_fingerprint,
            "signedVersion":versions[0],"payloadSignatureVerified":True,"trustedCommentSignatureVerified":True}


def verify_bytes(payload, signature, public_key, *, fingerprint, version, installed=None):
    return verify_prehashed(hashlib.blake2b(payload).digest(),signature,public_key,
                            fingerprint=fingerprint,version=version,installed=installed)


def unique_json(data):
    def unique(pairs):
        result={}
        for k,v in pairs:
            require(k not in result,"duplicate JSON field: "+k)
            result[k]=v
        return result
    return json.loads(data,object_pairs_hook=unique)


def asset_check(pin, size, actual_sha):
    require(type(pin["bytes"]) is int and 0<pin["bytes"]<=MAX_PAYLOAD,"bad pinned asset size")
    require(size==pin["bytes"],"asset byte size mismatch: "+pin["name"])
    require(pin["digest"]=="sha256:"+actual_sha,"exact asset SHA256 mismatch: "+pin["name"])


def regular(path):
    require(path.is_file() and not path.is_symlink(),"missing/nonregular input asset: "+path.name)
    return path


def pinned_small(directory,pin,maxbytes=128*1024):
    path=regular(directory/pin["name"])
    require(path.stat().st_size<=maxbytes,"unexpected small asset length")
    data=path.read_bytes()
    asset_check(pin,len(data),sha(data))
    return data


def pinned_payload(directory,pin):
    path=regular(directory/pin["name"])
    require(path.stat().st_size==pin["bytes"] and 0<pin["bytes"]<=MAX_PAYLOAD,"invalid payload size")
    size=0
    s=hashlib.sha256()
    h=hashlib.blake2b()
    with path.open("rb") as f:
        while chunk:=f.read(1024*1024):
            size+=len(chunk)
            require(size<=pin["bytes"],"payload exceeded pin")
            s.update(chunk);h.update(chunk)
    # SHA256 and prehash describe the SAME read of the exact artifact bytes.
    asset_check(pin,size,s.hexdigest())
    return size,s.hexdigest(),h.digest()


def verify_release(directory, release, public_key, platforms, *, installed=None):
    version=release["version"]
    require(version in RELEASES,"unsupported stable release")
    commit,run,validate,publish=RELEASES[version]
    require(release["commit"]==commit and release["tag"]=="fork-v"+version,"release identity mismatch")
    require(directory.is_dir() and not directory.is_symlink(),"invalid version directory")
    expected={"BUILD.json","fork-stable.json"}|{name+s for name,_ in SLOTS.values() for s in ("",".sig")}
    assets={a["name"]:a for a in release["assets"]}
    require(len(assets)==len(release["assets"]) and set(assets)==expected,"missing/duplicate/unknown release asset pins")
    build=unique_json(pinned_small(directory,assets["BUILD.json"]))
    require(build["version"]==version and build["commit"]==commit,"BUILD release identity differs")
    require(build["files"]=={n:a["digest"][7:] for n,a in assets.items() if n!="BUILD.json"},"BUILD file digests differ")
    manifest=unique_json(pinned_small(directory,assets["fork-stable.json"]))
    require(manifest["version"]==version,"manifest version differs")
    entries=manifest["platforms"]
    require(set(entries)=={slot for _,slots in SLOTS.values() for slot in slots},"wrong exact manifest platform slots")
    results=[]
    for platform in platforms:
        asset,slots=SLOTS[platform]
        signature=pinned_small(directory,assets[asset+".sig"])
        for slot in slots:
            entry=entries[slot]
            # The published updater intentionally preserves the same owner's
            # legacy GitDesktop release URLs even after rename. No fetching.
            expected_url=f"https://github.com/flowforever/GitDesktop/releases/download/fork-v{version}/{asset}"
            require(entry["url"]==expected_url,"wrong pinned manifest asset URL")
            require(entry["signature"]==signature.decode("ascii").strip(),"manifest/sidecar signature mismatch")
        size,payload_sha,prehash=pinned_payload(directory,assets[asset])
        proof=verify_prehashed(prehash,signature,public_key,fingerprint=FORK_KEY_SHA256,version=version,installed=installed)
        require(proof["keyId"]==FORK_KEY_ID,"wrong fork public key ID")
        results.append({"platform":platform,"asset":asset,"bytes":size,"sha256":payload_sha,
                        "signatureSha256":sha(signature),"manifestSignatureMatchesSidecar":True,**proof})
    return {"version":version,"releaseTag":release["tag"],"releaseCommit":commit,"releaseValidationRun":run,
            "releaseValidationJob":validate,"releasePublishJob":publish,"buildIdentityVerified":True,
            "manifestSha256":assets["fork-stable.json"]["digest"][7:],"assets":results}


def verify_pair(root,key_path,pins_path,manifest_path,platforms):
    # General offline invocation remains exact-byte path based.
    return verify_pair_bytes(root,regular(key_path).read_bytes(),regular(pins_path).read_bytes(),manifest_path,platforms)


def verify_pair_bytes(root,public,raw_pins,manifest_path,platforms):
    """Same cryptographic verification from canonical, independently pinned input bytes."""
    require(platforms and len(set(platforms))==len(platforms) and set(platforms)<=set(SLOTS),"invalid requested platforms")
    parse_key(public,FORK_KEY_SHA256)
    require(sha(raw_pins)==RELEASE_PINS_SHA256,"release pin document differs from reviewed exact bytes")
    pins=unique_json(raw_pins)
    baseline=unique_json(regular(manifest_path).read_bytes())
    require(pins["schemaVersion"]==1 and pins["repository"]==REPOSITORY and pins["repositoryId"]==1460836179,"wrong release pins")
    require(pins["baseline"]["commit"]==baseline["merged_sha"]==baseline["release_sha"]==RELEASES["0.15.111"][0],"wrong baseline release")
    require(pins["baseline"]["tag"]==baseline["release_tag"]=="fork-v0.15.111","wrong baseline tag")
    require(pins["baseline"]["assets"]==baseline["package_digests"],"wrong baseline asset pins")
    require(pins["previous"]["version"]=="0.15.110" and pins["baseline"]["version"]=="0.15.111","wrong exact release pair")
    old=verify_release(root/"0.15.110",pins["previous"],public,platforms)
    new=verify_release(root/"0.15.111",pins["baseline"],public,platforms,installed="0.15.110")
    return {"schemaVersion":1,"repository":REPOSITORY,"scope":"offline exact release bytes, Tauri updater signature and signed version only",
            "platformsVerified":list(platforms),"keyId":FORK_KEY_ID,"keySha256":FORK_KEY_SHA256,
            "keyProvenance":"same fork-only public key from two successful authenticated stable release validation jobs",
            "releases":[old,new],"osCodeSigningVerified":False,"updaterInstallVerified":False,"physicalVerified":False,"caseAdmitted":False}


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__)
    for flag in ("assets-root","public-key","pins","baseline-manifest"):
        cli.add_argument("--"+flag,required=True,type=pathlib.Path)
    cli.add_argument("--platform",choices=list(SLOTS),action="append",help="omit to require all 3 platforms")
    args=cli.parse_args(argv)
    try:
        result=verify_pair(args.assets_root,args.public_key,args.pins,args.baseline_manifest,args.platform or list(SLOTS))
    except (ValueError,OSError,KeyError,TypeError) as exc:
        print("Offline verification FAILED or blocked:",exc,file=sys.stderr)
        return 1
    print(json.dumps(result,indent=2))
    return 0


if __name__=="__main__":
    raise SystemExit(main())
