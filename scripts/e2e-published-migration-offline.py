#!/usr/bin/env python3
"""Exact public .117→1.7.18 offline What's New migration observer.

Only reads actual files written by the signed fixture App. It never writes settings,
notes, cache or acknowledgements, and does not claim an online release-history pass.
"""
import json
import os
import pathlib
import re
import stat
import sys

OLD = "0.15.117"
NEW = "1.7.18"
RANGE = {"from": OLD, "to": NEW}
IDENTITIES = {
    OLD: ("fork-v0.15.117", "0cfb80b49b4d7288853feeca71e79747e0c25d65", 506525632),
    NEW: ("fork-v1.7.18", "7d7f3ead47777edf18e18e9ffc6447424e71156e", 507162225),
}
PROFILE = "io.github.flowforever.gitdesktop"
NOTICE = "The full update history is unavailable. These updates have not been marked as read."

def require(value, message):
    if not value:
        raise ValueError(message)

def enabled(env):
    pair = json.loads(env["GE_PACKAGE_PAIR"])
    if pair.get("publishedSmoke") is not True or (pair.get("oldVersion"), pair.get("candidateVersion")) != (OLD, NEW):
        return False
    require(pair.get("candidate") is False and pair.get("caseAdmitted") is False and
            pair.get("layer") == "packaged-published-smoke" and pair.get("platform") == "linux",
            "Not an exact public Linux migration")
    require(env.get("GE_PACKAGED_ROUTE") == "published-smoke" and
            env.get("GE_PACKAGED_CONTAINER") == "offline-fixture" and
            env.get("GITHUB_REPOSITORY") == "flowforever/GitEverything" and
            env.get("GITHUB_REPOSITORY_ID") == "1460836179" and
            env.get("GITHUB_REF") == "refs/heads/master" and
            env.get("GITHUB_EVENT_NAME") in ("schedule", "workflow_dispatch") and
            env.get("RUNNER_ENVIRONMENT") == "github-hosted" and env.get("GITHUB_JOB") == "smoke",
            "Unexpected hosted migration route")
    for k, e in (("testSourceSha", "GITHUB_SHA"), ("runId", "GITHUB_RUN_ID"), ("attempt", "GITHUB_RUN_ATTEMPT")):
        require(pair.get(k) == env.get(e) and bool(env.get(e)), "Migration source/run mismatch")
    require(set(pair["releasePins"]) == {OLD, NEW}, "Unexpected migration release pins")
    for version, identity in IDENTITIES.items():
        p = pair["releasePins"][version]
        require((p["tag"], p["commit"], p["releaseId"]) == identity, "Wrong exact release identity")
    return True

def guard(env):
    require(enabled(env), "Migration observer not enabled")
    root = pathlib.Path(env["GE_PACKAGED_ROOT"])
    require(root.parent == pathlib.Path("/tmp") and re.fullmatch(r"ge-packaged-fixture\.[a-zA-Z0-9]+", root.name),
            "Not the created fixture root")
    profile = root / "data" / PROFILE
    require(pathlib.Path(env["GD_SETTINGS_DIR"]) == profile and
            pathlib.Path(env["XDG_DATA_HOME"]) == root / "data" and
            pathlib.Path(env["HOME"]) == root / "home", "Fixture profile path changed")
    for p in (root, root / "home", root / "data", profile):
        require(p.is_dir() and not p.is_symlink() and p.resolve() == p and
                p.stat().st_uid == os.getuid(), "Fixture directory ownership changed")
    require(pathlib.Path("/evidence").is_dir() and not pathlib.Path("/evidence").is_symlink(), "Missing evidence volume")
    return profile

def read_json(file):
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    with os.fdopen(fd, "rb") as stream:
        before = os.fstat(stream.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_uid == os.getuid() and before.st_nlink == 1 and
                0 < before.st_size <= 1024*1024, "Unexpected actual profile file")
        data = stream.read(1024*1024 + 1)
        after = os.fstat(stream.fileno())
        require(len(data) == before.st_size and (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns)
                == (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns), "Profile file changed during observation")
    return json.loads(data)

def validate_legacy(settings, phase, has_history):
    require(isinstance(settings, dict) and isinstance(settings.get("settings"), dict), "Missing actual settings")
    version = settings["settings"].get("lastSeenVersion")
    require(not has_history, "Unexpected existing new history")
    if phase == "pre-old":
        require(version in (None, ""), "Fixture must not seed installed version")
    else:
        require(phase == "old" and version == OLD, "Old App did not record exact running installed version")
    return {"legacyLastSeenVersion": version, "newHistoryAbsent": True}

def validate_pending(history):
    require(isinstance(history, dict) and isinstance(history.get("versionHistory"), dict), "Missing actual Whats New state")
    state = history["versionHistory"]
    expected = {"lastRunVersion": NEW, "acknowledgedVersion": None, "pending": RANGE,
                "lastAcknowledgedRange": None, "cached": None}
    require(state == expected, "Actual pending/ack/cache state differs from exact offline migration")
    return state

def check_modal(text):
    lines = text.splitlines()
    require(lines.count("What's New") == 1 and lines.count(NOTICE) == 1 and
            lines.count("Retry loading release notes") == 1 and lines.count("Later") == 1,
            "Unqualified exact offline What's New modal")
    # Entire exact numeric range must be observed in one capture, without
    # splitting partial OCR matches across scales or accepting mistyped digits.
    version = r"(?<![0-9.])" + re.escape(OLD) + r"(?![0-9.])"
    target = r"(?<![0-9.])" + re.escape(NEW) + r"(?![0-9.])"
    require(len(re.findall(version, text)) == 1 and len(re.findall(target, text)) == 1 and
            re.search(target + r"\s+Update installed\b", text) is not None and text.find(OLD) < text.find(NEW),
            "Exact visible migration version range not established")
    require("Continue" not in lines, "Unexpected complete/acknowledgement action offline")
    return {"visibleOldVersion": OLD, "visibleNewVersion": NEW, "visibleLater": True, "visibleIncomplete": True}

def modal_from_captures(*paths):
    # Each actual OCR file was produced by native owned-window screenshot; the
    # parent confirms active ownership before every capture/action.
    for path in paths:
        p = pathlib.Path(path)
        require(p.parent == pathlib.Path("/evidence") and p.is_file() and not p.is_symlink() and p.stat().st_size <= 128*1024,
                "Invalid actual screenshot OCR receipt")
        try:
            return check_modal(p.read_text(encoding="utf-8"))
        except ValueError:
            pass
    raise ValueError("No actual single exact offline migration modal capture qualifies")

def observe(phase, env, captures=()):
    profile = guard(env)
    history = profile / "whats-new.json"
    settings = profile / "settings.json"
    if phase in ("pre-old", "old"):
        proof = validate_legacy(read_json(settings), phase, os.path.lexists(history))
    elif phase in ("upgrade-before", "relaunch-before"):
        require(len(captures) == 2, "Expected two actual OCR scales")
        proof = dict(versionHistory=validate_pending(read_json(history)), **modal_from_captures(*captures))
    elif phase in ("upgrade-after", "relaunch-after"):
        require(not captures, "Unexpected capture arguments")
        proof = {"versionHistory": validate_pending(read_json(history))}
    else:
        raise ValueError("Unexpected migration observation phase")
    proof.update(phase=phase, caseAdmitted=False, onlineHistoryVerified=False, acknowledgementVerified=False)
    out = pathlib.Path("/evidence") / ("published-migration-" + phase + ".json")
    with out.open("x", encoding="utf-8") as f:
        json.dump(proof, f, indent=2)
        f.write("\n")

if __name__ == "__main__":
    require(len(sys.argv) >= 2, "Expected migration observation phase")
    if sys.argv[1:] == ["enabled"]:
        print("true" if enabled(os.environ) else "false")
    else:
        observe(sys.argv[1], os.environ, tuple(sys.argv[2:]))
