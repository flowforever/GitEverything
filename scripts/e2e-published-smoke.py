#!/usr/bin/env python3
"""Read-only, non-admitting smoke of precisely pinned published installers.

Download only public assets from the two approved release tags; verify exact bytes,
BUILD roster and both levels of the stable updater signature before execution.
Runner checks use immutable pin digests again on the exact staged input.
"""
import base64
import hashlib
import json
import os
import pathlib
import re
import sys
import urllib.parse
import urllib.request

PIN_PATH = pathlib.Path(__file__).with_name("e2e-published-smoke-pins.json")
LAYOUT = {
    "linux": "GitDesktop-Flowforever-linux-x86_64.AppImage",
    "windows": "GitDesktop-Flowforever-windows-x86_64.exe",
    "macos": "GitDesktop-Flowforever-macos-universal.dmg",
}
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
def version_tuple(version):
    require(isinstance(version, str) and VERSION.fullmatch(version), "Expected stable numeric version")
    return tuple(map(int, version.split(".")))
LAYER = "packaged-published-qualification"
BRANCH = "refs/heads/test/e2e-published-regression-qualification-015112"
REPO = "flowforever/GitEverything"
REPO_ID = "1460836179"
# Public key already pinned in the exact stable release workflow, not secret.
PUBLIC_KEY = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDg3OTk4ODU2QTdFRkVGNjQKUldSazcrK25Wb2laaDFRNitIaVZuSWNqYmF4aFloUmErRG9zdEwvVDRiS04vVXQyQ1RFb1dhQVcK"
ALIASES = {
    "linux-x86_64": "linux", "linux-x86_64-appimage": "linux",
    "windows-x86_64": "windows", "windows-x86_64-nsis": "windows",
    "darwin-aarch64": "macos", "darwin-aarch64-app": "macos",
    "darwin-x86_64": "macos", "darwin-x86_64-app": "macos",
}

def require(condition, msg):
    if not condition:
        raise ValueError(msg)

def pins():
    data = json.loads(PIN_PATH.read_text(encoding="utf-8"))
    require(isinstance(data,dict) and len(data)==2, "Expected exactly two reviewed stable releases")
    old,new = sorted(data,key=version_tuple)
    require(len({p["commit"] for p in data.values()})==2 and len({p["releaseId"] for p in data.values()})==2,
            "Distinct releases and source commits required")
    names = {"BUILD.json", "fork-stable.json"} | {x for n in LAYOUT.values() for x in (n, n + ".sig")}
    for v, p in data.items():
        require(set(p)=={"commit","tag","releaseId","assets"} and re.fullmatch(r"[a-f0-9]{40}",p["commit"]) and p["tag"] == "fork-v" + v and type(p["releaseId"]) is int and p["releaseId"] > 0, "Unexpected release identity")
        require(set(p["assets"]) == names, "Unexpected release asset roster")
        for a in p["assets"].values():
            require(set(a) == {"bytes", "sha256"} and type(a["bytes"]) is int and 0 < a["bytes"] <= 200 * 1024 * 1024
                    and re.fullmatch(r"[a-f0-9]{64}", a["sha256"]), "Malformed pin")
    require(all(data[old]["assets"][n]["sha256"] != data[new]["assets"][n]["sha256"] for n in LAYOUT.values()),
            "Old/new installer bytes must be different")
    return data

def check_context(platform, env=os.environ, downloading=False):
    require(platform in LAYOUT and env.get("GE_PACKAGED_ROUTE") == "published-smoke", "Unexpected platform/route")
    require(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_REPOSITORY_ID") == REPO_ID
            and env.get("GITHUB_EVENT_NAME") == "push" and env.get("GITHUB_REF") == BRANCH
            and env.get("RUNNER_ENVIRONMENT") == "github-hosted" and env.get("GITHUB_JOB") == "smoke",
            "Not a canonical hosted published-smoke job")
    require(re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA", "")) and
            all(re.fullmatch(r"[1-9][0-9]*", env.get(k, "")) for k in ("GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT")),
            "No exact test source/run identity")
    if downloading:
        event = json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        require(event.get("ref")==BRANCH and event.get("after")==env["GITHUB_SHA"]
                and event.get("repository",{}).get("id")==int(REPO_ID)
                and event.get("repository",{}).get("full_name")==REPO
                and event.get("deleted") is False,
                "Unrecognized exact qualification push event")
        require(env.get("GITHUB_ACTIONS") == "true" and
                env.get("RUNNER_OS") == {"linux":"Linux","windows":"Windows","macos":"macOS"}[platform],
                "Downloader must run on its hosted target")
    else:
        require(env.get("GITHUB_ACTIONS") == "true" or env.get("GE_PACKAGED_CONTAINER") == "offline-fixture",
                "Package must run in the hosted/isolated runtime")

def check_file(file, a):
    require(file.is_file() and not file.is_symlink() and file.stat().st_size == a["bytes"], f"Incorrect file size/type: {file.name}")
    h = hashlib.sha256()
    with file.open("rb") as f:
        for block in iter(lambda: f.read(1024*1024), b""):
            h.update(block)
    require(h.hexdigest() == a["sha256"], f"Incorrect file digest: {file.name}")

def selected_names(platform):
    n = LAYOUT[platform]
    return ("BUILD.json", "fork-stable.json", n, n + ".sig")

def validate_manifest(folder, version, release, platform):
    build = json.loads((folder/"BUILD.json").read_text(encoding="utf-8"))
    require(build["version"] == version and build["commit"] == release["commit"], "Incorrect BUILD source/version")
    require(build["files"] == {n: p["sha256"] for n,p in release["assets"].items() if n != "BUILD.json"},
            "BUILD does not bind entire published asset roster")
    updater = json.loads((folder/"fork-stable.json").read_text(encoding="utf-8"))
    require(updater["version"] == version and set(updater["platforms"]) == set(ALIASES), "Incorrect updater version/platforms")
    for alias, target in ALIASES.items():
        item = updater["platforms"][alias]
        url = f"https://github.com/flowforever/GitDesktop/releases/download/{release['tag']}/{LAYOUT[target]}"
        require(item["url"] == url, "Unexpected updater URL")
        if target == platform:
            require(item["signature"] == (folder/(LAYOUT[platform]+".sig")).read_text(encoding="utf-8").strip(),
                    "Updater signature does not match detached signature")

def verify_signature(file):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    key = base64.b64decode(base64.b64decode(PUBLIC_KEY).splitlines()[1], validate=True)
    lines = base64.b64decode(file.with_name(file.name + ".sig").read_bytes().strip(), validate=True).splitlines()
    require(len(lines) == 4 and lines[0].startswith(b"untrusted comment: ") and lines[2].startswith(b"trusted comment: "),
            "Invalid updater signature envelope")
    raw = base64.b64decode(lines[1], validate=True)
    require(len(key) == 42 and key[:2] == b"Ed" and len(raw) == 74 and raw[:2] in (b"Ed", b"ED")
            and raw[2:10] == key[2:10], "Incorrect signing key/algorithm")
    signature = raw[10:]
    if raw[:2] == b"ED":
        h = hashlib.blake2b()
        with file.open("rb") as f:
            for block in iter(lambda: f.read(1024*1024), b""):
                h.update(block)
        payload = h.digest()
    else:
        payload = file.read_bytes()
    pub = Ed25519PublicKey.from_public_bytes(key[10:])
    pub.verify(signature, payload)
    pub.verify(base64.b64decode(lines[3], validate=True), signature + lines[2][len(b"trusted comment: "):])

def check_url(url):
    parsed = urllib.parse.urlsplit(url)
    require(parsed.scheme == "https" and parsed.hostname in {
        "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}
        and parsed.username is None and parsed.password is None and parsed.port is None, "Unexpected asset URL/redirect")
    return url

class RedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, check_url(newurl))

def download_asset(release, name, out):
    a = release["assets"][name]
    url = check_url(f"https://github.com/{REPO}/releases/download/{release['tag']}/{name}")
    partial = out.with_name(out.name+".partial")
    try:
        opener = urllib.request.build_opener(RedirectHandler())
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "GitEverything-published-smoke"}), timeout=90) as response, partial.open("xb") as f:
            require(response.status == 200, "Asset HTTP error")
            size = 0
            while block := response.read(1024*1024):
                size += len(block)
                require(size <= a["bytes"], "Asset larger than pin")
                f.write(block)
        check_file(partial, a)
        partial.rename(out)
    finally:
        partial.unlink(missing_ok=True)

def read_pair(root, platform, env=os.environ, verify_files=True):
    check_context(platform, env)
    root = pathlib.Path(root)
    require(verify_files and root.is_dir() and not root.is_symlink(), "Missing verified input directory")
    data = pins()
    old,new = sorted(data,key=version_tuple)
    require({p.name for p in root.iterdir()} == set(data), "Unexpected pair directory roster")
    for ver, release in data.items():
        folder = root / ver
        require(folder.is_dir() and not folder.is_symlink() and {p.name for p in folder.iterdir()} == set(selected_names(platform)),
                "Unexpected package folder roster")
        for name in selected_names(platform):
            check_file(folder / name, release["assets"][name])
        validate_manifest(folder, ver, release, platform)
    return {"oldVersion": old, "candidateVersion": new, "layer":LAYER, "candidate":False, "publishedSmoke":True,"qualificationOnly":True,
            "caseAdmitted":False, "releaseVerification":"Exact pinned public asset bytes and BUILD; host independently verifies stable updater signature before runtime",
            "platform":platform, "testSourceSha":env["GITHUB_SHA"], "runId":env["GITHUB_RUN_ID"], "attempt":env["GITHUB_RUN_ATTEMPT"],
            "releasePins":{ver:{"tag":p["tag"],"commit":p["commit"],"releaseId":p["releaseId"],"assets":{n:p["assets"][n] for n in selected_names(platform)}} for ver,p in data.items()}}

def download_pair(root, platform):
    check_context(platform, downloading=True)
    root = pathlib.Path(root).resolve()
    require(root == pathlib.Path(os.environ["GE_PACKAGED_DIR"]).resolve() and pathlib.Path(os.environ["RUNNER_TEMP"]).resolve() in root.parents,
            "Expected fresh runner-private input directory")
    root.mkdir()
    for ver, release in pins().items():
        folder = root / ver
        folder.mkdir()
        for name in selected_names(platform):
            download_asset(release, name, folder / name)
    pair = read_pair(root, platform)
    for ver in pins():
        verify_signature(root / ver / LAYOUT[platform])
    return dict(pair, stableUpdaterSignaturesVerified=True, scope="Qualification-only published assets; not runtime, scheduled regression or historical admission")

if __name__ == "__main__":
    require(len(sys.argv)==4 and sys.argv[1] in ("download","read"), "Expected download/read ROOT PLATFORM")
    print(json.dumps((download_pair if sys.argv[1]=="download" else read_pair)(sys.argv[2],sys.argv[3]),indent=2 if sys.argv[1]=="download" else None))
