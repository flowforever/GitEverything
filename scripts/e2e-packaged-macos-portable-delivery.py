"""One actual signed 0.15.111 DMG copy/launch/normal Quit/remove.

Hosted, disposable fixture only. No app build, public install, global input,
TCC change, force quit, or release admission. A signal is exclusively
failure cleanup, and cannot create a success receipt.
"""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time

VERSION = "0.15.111"
BUNDLE_ID = "io.github.flowforever.gitdesktop"
ASSET = "GitDesktop-Flowforever-macos-universal.dmg"
ASSET_SHA = "5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"
ASSET_BYTES = 54890104
BASELINE = "12e765ef63790bd41900bcd0164e088ae2a8b520"
SCENARIO = "macos-portable-delivery"
QUIT_OPERATION = "targeted native Cmd+Q"
CHECKS = (
    "actual signed 0.15.111 DMG mounts read-only, private copied bundle verifies and launches exact native window",
    "actual signed macOS app exits normally after one targeted native Cmd+Q and exact process wait status zero",
    "actual private copied DMG bundle and synthetic profile removed after native exit; source payload unchanged",
)


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def emit(out, name, value):
    with (out / name).open("x", encoding="utf-8") as stream:
        json.dump(value, stream, sort_keys=True, indent=2)
        stream.write("\n")


def digest(path):
    require(path.is_file() and not path.is_symlink(), "missing or linked payload")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def exact_absent(path):
    return not os.path.lexists(path)


def environment(env, scenario=SCENARIO):
    require(env.get("GITHUB_ACTIONS") == "true" and env.get("RUNNER_ENVIRONMENT") == "github-hosted" and
            env.get("RUNNER_OS") == "macOS" and env.get("GE_SIGNED_NATIVE_UI") == scenario and scenario in (SCENARIO,"core-open-restart","core-open-restart-diagnostic"),
            "controlled macOS delivery consumer only")
    flags={"core-git-index-commit":"GE_MAC_INDEX_ONLY","core-git-local-sync":"GE_MAC_SYNC_ONLY","core-worktree-repo":"GE_MAC_WORKTREE_ONLY","core-mr-review-diff":"GE_MAC_MR_ONLY","core-agent-session":"GE_MAC_AGENT_ONLY"}
    lane=env.get("GE_MAC_MATRIX_SCENARIO")
    require(scenario=="core-open-restart" and lane in ("core-git-local-sync","core-worktree-repo") and all(env.get(flag)==("1" if key==lane else None) for key,flag in flags.items()) and
            (env.get("GE_MAC_INDEX_ACTION_ONLY")=="1" if lane=="core-git-index-commit" else env.get("GE_MAC_INDEX_ACTION_ONLY") is None) and env.get("GE_MAC_INDEX_CENSUS_ONLY") is None and env.get("GE_MAC_LOCATOR_QUALIFICATION")=="1" and
            env.get("GITHUB_REF")=="refs/heads/test/e2e-signed-macos-locator-qualification" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything","wrong exact grouped signed Mac branch/scenario")
    temp = Path(env["RUNNER_TEMP"]).resolve(strict=True)
    source = Path(env["GE_PACKAGED_DIR"])
    out = Path(env["GE_E2E_OUTPUT_DIR"])
    require(source == temp / "ge-packaged-input" and out == temp / "ge-packaged-macos-evidence" and
            source.resolve(strict=True) == source and out.resolve(strict=True) == out,
            "wrong isolated package/evidence paths")
    return temp, source, out


def exact_payload(source, proof):
    path = source / VERSION / ASSET
    require(proof["platform"] == "macos" and proof["version"] == VERSION and
            proof["releaseCommit"] == BASELINE and proof["assetPath"] == str(path) and
            proof["asset"] == {"name": ASSET, "bytes": ASSET_BYTES, "digest": "sha256:" + ASSET_SHA},
            "wrong independently authenticated released payload")
    require(path.resolve(strict=True) == path and path.stat().st_size == ASSET_BYTES and
            digest(path) == ASSET_SHA, "released payload changed")
    return path


def subprocess_run(args, *, env=None, timeout=30, output=None, check=True):
    proc = subprocess.run(list(map(str, args)), env=env, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False)
    if output is not None:
        output.write_bytes(proc.stdout + proc.stderr)
    if check:
        require(proc.returncode == 0, f"external {Path(str(args[0])).name} returned {proc.returncode}: "
                + proc.stderr.decode("utf-8", errors="replace")[-1500:])
    return proc


def mount_points(plist):
    require(isinstance(plist, dict) and isinstance(plist.get("images"), list), "mount inventory unavailable")
    return {entity["mount-point"] for image in plist["images"] for entity in image["system-entities"]
            if isinstance(entity.get("mount-point"), str)}


def actual_mounts():
    return mount_points(plistlib.loads(subprocess_run(["hdiutil", "info", "-plist"]).stdout))


def attach_mount(asset, mount):
    actual = plistlib.loads(subprocess_run(
        ["hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", mount, "-plist", asset], timeout=60
    ).stdout)
    entities = actual["system-entities"]
    roots = [row for row in entities if row.get("mount-point") == str(mount)]
    require(len(roots) == 1 and str(mount) in actual_mounts(), "exact DMG mount absent or ambiguous")
    require(os.statvfs(mount).f_flag & os.ST_RDONLY, "actual mounted filesystem is not read-only")
    return {"mount": str(mount), "device": roots[0]["dev-entry"], "readOnlyAttach": True,
            "actualMountReadOnly": True}


def no_existing_app(home):
    paths = [Path("/Applications/GitEverything.app"), home / "Applications/GitEverything.app"]
    require(all(exact_absent(p) for p in paths), "existing application installation; refuse")
    running = subprocess_run(["ps", "-axo", "comm="]).stdout.decode("utf-8").splitlines()
    require(not any(Path(x.strip()).name == "gitdesktop-flowforever" for x in running),
            "existing app process; refuse")
    return paths


def app_environment(env, root, profile):
    out = dict(env)
    for key in ("GH_TOKEN", "GITHUB_TOKEN", "GITLAB_TOKEN", "GLAB_TOKEN", "GH_HOST", "GL_HOST",
                "SSH_AUTH_SOCK", "GIT_ASKPASS", "GIT_SSH_COMMAND", "GIT_DIR", "GIT_WORK_TREE",
                "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"):
        out.pop(key, None)
    out.update(GD_SETTINGS_DIR=str(profile), GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL="/dev/null",
               GIT_ALLOW_PROTOCOL="file", GIT_TERMINAL_PROMPT="0", GH_CONFIG_DIR=str(root / "gh-config"),
               GLAB_CONFIG_DIR=str(root / "glab-config"), HTTP_PROXY="http://127.0.0.1:1",
               HTTPS_PROXY="http://127.0.0.1:1", ALL_PROXY="http://127.0.0.1:1", NO_PROXY="127.0.0.1,localhost")
    for key in ("http_proxy", "https_proxy", "all_proxy", "no_proxy"):
        out[key] = out[key.upper()]
    return out


def git_snapshot(repo, env):
    def git(*args):
        return subprocess_run(["git", "--no-optional-locks", "-C", repo, *args], env=env).stdout.decode("utf-8").strip()
    return {"head": git("rev-parse", "HEAD"), "branch": git("symbolic-ref", "HEAD"),
            "index": git("ls-files", "--stage"), "status": git("status", "--porcelain=v1", "--untracked-files=all"),
            "refs": git("show-ref"), "remotes": git("remote"), "worktreeSha256": digest(repo / "fixture.txt")}


def validate_window_identity(window, pid, bundle, binary):
    require(window["pid"] == pid and type(window["window"]) is int and window["window"] > 0 and
            window["binary"] == str(binary) and window["bundle"] == str(bundle) and
            window["bundleId"] == BUNDLE_ID and window["width"] > 300 and window["height"] > 200,
            "wrong visible native window or copied app identity")

def validate_window(window, pid, bundle, binary):
    validate_window_identity(window, pid, bundle, binary)
    ready = window["ready"]
    require(ready["label"] == "Repositories" and ready["role"] == "AXRadioButton" and
            ready["existingGrant"] is True and window["foregroundVerified"] is True and len(ready["bounds"]) == 4 and
            ready["bounds"][0] < ready["bounds"][2] and ready["bounds"][1] < ready["bounds"][3],
            "real owned app accessibility startup not proved")


def validate_exit(window, request, retired, wait_status, *, cleanup_signal_used):
    require(not cleanup_signal_used and type(wait_status) is int and wait_status == 0,
            "normal native wait status zero not proved")
    identity = ("pid", "window", "binary", "bundle")
    require(all(request.get(k) == retired.get(k) == window[k] for k in identity),
            "native Quit/retirement identity differs")
    require(request.get("operation") == QUIT_OPERATION and all(request.get(k) is True for k in
            ("foregroundVerified", "accessibilityExistingGrant", "eventExistingGrant")) and all(
            request.get(k) is False for k in ("permissionsChanged", "globalInputPosted", "signalSent")),
            "normal targeted native Quit not proved")
    require(all(retired.get(k) is True for k in ("pidAbsent", "runningApplicationAbsent",
                "exactBundleNotRunning", "windowAbsent", "windowServerAvailable")),
            "native app/window retirement not proved")


def png(path):
    with path.open("rb") as stream:
        header = stream.read(24)
    require(len(header) == 24 and header[:8] == b"\x89PNG\r\n\x1a\n" and header[12:16] == b"IHDR",
            "actual owned screenshot missing")
    w, h = struct.unpack(">II", header[16:24])
    require(w > 300 and h > 200 and path.stat().st_size > 1000, "invalid actual screenshot")
    return {"path": path.name, "sha256": digest(path), "width": w, "height": h}


def observe(helper, env, *args, timeout=15):
    proc = subprocess_run([helper, *args], env=env, timeout=timeout)
    return json.loads(proc.stdout)


def wait_observe(helper, env, args, deadline, app=None):
    last = None
    while time.monotonic() < deadline:
        if app is not None:
            require(app.poll() is None, "actual app exited before native window startup")
        try:
            return observe(helper, env, *args, timeout=5)
        except (ValueError, subprocess.TimeoutExpired) as exc:
            last = str(exc)
            time.sleep(.25)
    raise ValueError(f"exact native observation unavailable: {last}")


def ensure_owned_directory(path):
    require(path.is_dir() and not path.is_symlink() and path.resolve(strict=True) == path,
            "refuse to remove non-owned or aliased fixture directory")


def verify_removed(bundle, profile, mount, original, proof, paths):
    require(all(exact_absent(p) for p in (bundle, profile, *paths)), "private removal or public install guard failed")
    require(str(mount) not in actual_mounts(), "private DMG remains mounted")
    exact_payload(original.parent.parent, proof)
    return {"privateAppBundleRemoved": True, "ownedSyntheticProfileRemoved": True,
            "mountDetached": True, "originalSignedPayloadUnchanged": True,
            "noSystemOrUserApplicationsInstall": True, "portableCopyOnly": True}


def run():
    temp, source, out = environment(os.environ)
    # Existing exact run/branch/producer/reverified signature input guard.
    subprocess_run([sys.executable, "-B", "scripts/e2e-packaged-external-native-proof.py", "macos"], timeout=90)
    proof = json.loads((out / "native-ui-package-proof.json").read_bytes())
    asset = exact_payload(source, proof)
    home = Path.home().resolve(strict=True)
    protected_paths = no_existing_app(home)
    # Same isolated conventional app-data path used by the prior hosted Mac
    # package consumer. Refuse any existing profile, and exclusively own the
    # synthetic one. A Mac runner is disposable; never remove another profile.
    profile = home / "Library" / "Application Support" / BUNDLE_ID
    require(exact_absent(profile) and profile.parent.resolve(strict=True) == profile.parent,
            "existing or aliased app profile; refuse")
    root = Path(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.", dir=temp)).resolve(strict=True)
    bundle = root / "install/GitEverything.app"
    binary = bundle / "Contents/MacOS/gitdesktop-flowforever"
    mount = root / "mount"
    repo = root / "FixtureRepo"
    helper = root / "observe"
    app = None
    profile_owned = False
    succeeded = False
    cleanup_signal_used = False
    normal_wait_status = None
    try:
        for p in (bundle.parent, mount, repo, root / "gh-config", root / "glab-config"):
            p.mkdir()
        profile.mkdir(exist_ok=False)
        profile_owned = True
        env = app_environment(os.environ, root, profile)
        env["GE_MAC_DELIVERY_ROOT"] = str(root)
        (repo / "fixture.txt").write_text("synthetic signed delivery fixture\n", encoding="utf-8")
        for args in (["init", "-b", "main"], ["add", "fixture.txt"],
                     ["-c", "user.name=GitEverything Test", "-c", "user.email=test@example.invalid",
                      "-c", "commit.gpgsign=false", "commit", "-m", "fixture baseline"]):
            subprocess_run(["git", "-C", repo, *args], env=env)
        before = git_snapshot(repo, env)
        require(before["status"] == before["remotes"] == "", "expected clean local fixture only")
        (profile / "settings.json").write_text(json.dumps({"settings": {
            "recentRepos": [{"path": str(repo), "name": "FixtureRepo", "lastOpenedAt": "2026-12-25T00:00:00Z"}],
            "analyticsEnabled": False, "recordReplay": False, "seenAnalyticsNotice": True,
            "autoCheckUpdates": False, "autoFetch": False, "closeToTray": False, "theme": "light", "uiLanguage": "en"
        }}), encoding="utf-8")
        launch = attach_mount(asset, mount)
        mounted_bundle = mount / "GitEverything.app"
        ensure_owned_directory(mounted_bundle)
        require(exact_absent(bundle), "private install already exists")
        subprocess_run(["ditto", mounted_bundle, bundle], timeout=90)
        subprocess_run(["hdiutil", "detach", mount], timeout=60)
        require(str(mount) not in actual_mounts(), "DMG not detached after copying")
        ensure_owned_directory(bundle)
        require(binary.resolve(strict=True) == binary and os.access(binary, os.X_OK), "wrong copied executable")
        with (bundle / "Contents/Info.plist").open("rb") as stream:
            info = plistlib.load(stream)
        require(info["CFBundleShortVersionString"] == VERSION and info["CFBundleExecutable"] == binary.name and
                info["CFBundleIdentifier"] == BUNDLE_ID, "wrong real copied bundle metadata")
        subprocess_run(["codesign", "--verify", "--deep", "--strict", "--verbose=2", bundle],
                       timeout=90, output=out / "codesign-delivery.log")
        exe_sha = digest(binary)
        emit(out, "delivery-installed.json", {**launch, "mountDetachedAfterCopy": True, "privateBundle": str(bundle),
             "binary": str(binary), "binarySha256": exe_sha, "bundleId": BUNDLE_ID, "version": VERSION,
             "localCodeSignVerified": True, "actualGitBefore": before, "profile": str(profile),
             "profileAbsentBefore": True, "systemInstallAbsentBefore": True})
        # Compile only the small native external observer, never the released app.
        subprocess_run(["swiftc", "test/e2e/packaged/signed-macos-normal-quit.swift", "-o", helper],
                       timeout=120, output=out / "delivery-helper-build.log")
        with (out / "actual-app-delivery.log").open("wb") as log:
            app = subprocess.Popen([str(binary)], env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
            env["GE_MAC_DELIVERY_PID"] = str(app.pid)
            initial = wait_observe(helper, env, ["window"], time.monotonic() + 45, app)
            validate_window_identity(initial, app.pid, bundle, binary)
            emit(out, "delivery-initial-window.json", initial)
            window = wait_observe(helper, env, ["ready", str(initial["window"])], time.monotonic() + 30, app)
            validate_window(window, app.pid, bundle, binary)
            require(window["window"] == initial["window"], "original visible native window changed")
            shot = out / "actual-signed-dmg-before-quit.png"
            subprocess_run(["screencapture", "-x", "-l", str(window["window"]), shot])
            capture = png(shot)
            require(app.poll() is None and git_snapshot(repo, env) == before and digest(binary) == exe_sha,
                    "app, Git fixture, or executable changed before Quit")
            emit(out, "delivery-window.json", {**window, "screenshot": capture})
            # Exactly one normal user-equivalent native Quit request, never
            # signal/terminate as a success path, and wait on the direct child.
            request = observe(helper, env, "quit", str(window["window"]))
            emit(out, "delivery-native-quit.json", request)
            normal_wait_status = app.wait(timeout=30)
            require(normal_wait_status == 0, "actual normal Quit wait status was nonzero")
            retired = wait_observe(helper, env, ["retired", str(window["window"])], time.monotonic() + 10)
            validate_exit(window, request, retired, normal_wait_status, cleanup_signal_used=cleanup_signal_used)
            require(git_snapshot(repo, env) == before and digest(binary) == exe_sha,
                    "normal Quit changed exact Git or executable")
            emit(out, "delivery-process-exit.json", {"window": window, "request": request, "retired": retired,
                "waitStatus": normal_wait_status, "cleanupSignalUsed": False, "gitUnchanged": True})
        ensure_owned_directory(bundle)
        ensure_owned_directory(profile)
        shutil.rmtree(bundle)
        shutil.rmtree(profile)
        profile_owned = False
        result = verify_removed(bundle, profile, mount, asset, proof, protected_paths)
        require(git_snapshot(repo, env) == before, "private removal altered exact Git fixture")
        result["gitUnchanged"] = True
        ensure_owned_directory(root)
        shutil.rmtree(root)
        require(exact_absent(root) and exact_absent(repo) and exact_absent(mount),
                "owned disposable fixture root was not removed")
        exact_payload(source, proof)
        result["privateFixtureRootRemoved"] = True
        result["syntheticRepoRemoved"] = True
        emit(out, "delivery-removal.json", result)
        rows = [{"caseId": "GE-NAT-004", "check": name, "result": "observed-passed-subcheck",
                 "scope": "actual signed private DMG copy, native normal Quit and removal; non-admission"}
                for name in CHECKS]
        with (out / "external-checks.jsonl").open("x", encoding="utf-8") as stream:
            for row in rows:
                stream.write(json.dumps(row) + "\n")
        emit(out, "external-ui-report.json", {"platform": "macos", "version": VERSION,
             "sourceSha": os.environ["GITHUB_SHA"], "run": os.environ["GITHUB_RUN_ID"],
             "outcome": "subchecks-passed", "checks": rows, "baselineAdmission": False,
             "scope": "actual DMG read-only mount/private copy/local codesign/owned window/normal native Cmd+Q/wait zero/removal; not Gatekeeper, notarization, updater or physical proof"})
        succeeded = True
    finally:
        # Failure-only normal process cleanup; never convert this to evidence.
        # Popen owns the actual child and poll checks its wait status before a
        # signal. If it cannot be retired, leave cleanup to disposable runner.
        if app is not None and app.poll() is None:
            require(not succeeded, "successful receipt cannot retain an app process")
            cleanup_signal_used = True
            app.terminate()
            try:
                app.wait(timeout=10)
            except subprocess.TimeoutExpired:
                pass
        if not succeeded:
            emit(out, "delivery-failure-cleanup.json", {"cleanupSignalUsed": cleanup_signal_used,
                "normalWaitStatus": normal_wait_status, "actualChildRetired": app is None or app.poll() is not None,
                "baselineAdmission": False})
            if exact_absent(out / "external-ui-report.json"):
                emit(out, "external-ui-report.json", {"platform": "macos", "version": VERSION,
                    "sourceSha": os.environ["GITHUB_SHA"], "run": os.environ["GITHUB_RUN_ID"],
                    "outcome": "failed", "checks": [], "baselineAdmission": False})
        if str(mount) in actual_mounts():
            require(not succeeded, "successful receipt cannot retain mount")
            subprocess_run(["hdiutil", "detach", mount], timeout=30)
        if app is None or app.poll() is not None:
            if profile_owned:
                ensure_owned_directory(profile)
                shutil.rmtree(profile)
            if not exact_absent(root):
                ensure_owned_directory(root)
                shutil.rmtree(root)


if __name__ == "__main__":
    run()
