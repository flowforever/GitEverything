#!/usr/bin/env python3
"""Local, synthetic physical-acceptance data only. Never launches an app or hook."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

PREFIX = "giteverything-physical-"
MANIFEST = "fixture-manifest.json"
BASELINE_SHA = "12e765ef63790bd41900bcd0164e088ae2a8b520"
BASELINE_TREE = "bdaa0a50a89c8b4f76e02c0655bef056438c1043"
TAG = "fork-v0.15.111"
REPOS = {
    "alpha-main": ("repos/alpha/Fixture Repo 中文", "main"),
    "beta-main": ("repos/beta/Fixture Repo 中文", "main"),
    "active": ("worktrees/Alpha Active 中文", "e2e/physical-active"),
    "recent": ("worktrees/Beta Recent 中文", "e2e/physical-recent"),
}
OUTSIDE = "Outside Git/Not A Repo/child"
NESTED = "Nested Folder 中文"
TRACKPAD = {"00-previous.txt": 144, "10-long.txt": 720,
            "20-next.txt": 144, "30-short.txt": 3}
TRAY_BEFORE = b"synthetic tray marker base\n"
TRAY_AFTER = b"synthetic tray marker base\nsynthetic physical edit\n"
STAMP = "2026-12-26T00:00:00+00:00"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def plain_dir(p):
    return p.is_dir() and not p.is_symlink() and p.resolve() == p.absolute()


def safe_file(p):
    return p.is_file() and not p.is_symlink() and p.resolve() == p.absolute()


def sha_file(p):
    require(safe_file(p), "Not a regular fixture file: " + p.name)
    h = hashlib.sha256()
    with p.open("rb") as f:
        while block := f.read(1024 * 1024):
            h.update(block)
    return h.hexdigest()


def git_env():
    # Discard inherited Git overrides, global/system config and non-file
    # protocols; synthetic data must never consult the operator's accounts.
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_ALLOW_PROTOCOL="file", GIT_OPTIONAL_LOCKS="0",
               GIT_TERMINAL_PROMPT="0", GIT_AUTHOR_DATE=STAMP,
               GIT_COMMITTER_DATE=STAMP)
    return env


def git(repo, *args):
    result = subprocess.run(["git", "-C", str(repo), *args], env=git_env(),
                            check=True, capture_output=True, timeout=30)
    return result.stdout.decode("utf-8", errors="strict").rstrip("\r\n")


def new_file(p, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("xb") as f:
        f.write(data)


def new_json(p, value):
    new_file(p, (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def file_list(repo):
    return sorted([*TRACKPAD, "identity.txt", "tray-edit.txt", NESTED + "/marker.txt"])


def base_contents(role, path, n):
    return "".join(f"{role} {path}: original line {i:04d}\n" for i in range(1, n + 1)).encode()


def changed_contents(role, path, n):
    return "".join(f"{role} {path}: changed line {i:04d}\n" for i in range(1, n + 1)).encode()


def create_repo(root, role, rel):
    repo = root / rel
    repo.mkdir(parents=True)
    git(repo, "init", "-b", "main", "--template=" + str(root / "empty-template"))
    git(repo, "config", "--local", "user.name", "GitEverything Physical Fixture")
    git(repo, "config", "--local", "user.email", "fixture@example.invalid")
    git(repo, "config", "--local", "commit.gpgsign", "false")
    git(repo, "config", "--local", "core.autocrlf", "false")
    git(repo, "config", "--local", "core.quotePath", "false")
    for path, n in TRACKPAD.items():
        new_file(repo / path, base_contents(role, path, n))
    new_file(repo / "identity.txt", f"SYNTHETIC {role} fixture identity\n".encode())
    new_file(repo / "tray-edit.txt", TRAY_BEFORE)
    new_file(repo / NESTED / "marker.txt", f"SYNTHETIC {role} nested marker\n".encode())
    git(repo, "add", "--", ".")
    git(repo, "commit", "-m", f"synthetic {role} physical baseline")
    require(not git(repo, "remote"), "Unexpected remote")


def payload(root, role, kind):
    repo = root / REPOS[role][0]
    data = {
        "cwd": str(repo), "session_id": "physical-fixture-" + role,
        "hook_event_name": kind,
    }
    if kind != "SessionEnd":
        data.update(tool_use_id="physical-edit-" + role, tool_name="apply_patch",
                    tool_input={"command": "*** Begin Patch\n*** Update File: tray-edit.txt\n@@\n synthetic tray marker base\n+synthetic physical edit\n*** End Patch"},
                    tool_response={"isError": False})
    return data


def create():
    root = Path(tempfile.mkdtemp(prefix=PREFIX)).resolve()
    (root / "empty-template").mkdir()
    (root / "evidence").mkdir()
    (root / "codex-home").mkdir()
    (root / OUTSIDE).mkdir(parents=True)
    for name in ("alpha", "beta"):
        create_repo(root, name, REPOS[name + "-main"][0])
    (root / "worktrees").mkdir()
    for role, main in (("active", "alpha-main"), ("recent", "beta-main")):
        rel, branch = REPOS[role]
        git(root / REPOS[main][0], "worktree", "add", "-b", branch, str(root / rel))
    # Only the primary alpha checkout contains the four real working changes.
    # The two linked worktrees stay clean until the operator supplies a genuine
    # edit between synthetic PreToolUse and PostToolUse hook requests.
    for path, n in TRACKPAD.items():
        (root / REPOS["alpha-main"][0] / path).write_bytes(changed_contents("alpha", path, n))
    for role in ("active", "recent"):
        for kind, suffix in (("PreToolUse", "pre"), ("PostToolUse", "post"), ("SessionEnd", "end")):
            new_json(root / "hook-input" / f"{role}-{suffix}.json", payload(root, role, kind))
    # Distinct positive identity proof even if both checkout names are the same.
    expect = {
        role: {"path": rel, "branch": branch, "head": git(root / rel, "rev-parse", "HEAD")}
        for role, (rel, branch) in REPOS.items()
    }
    require(expect["alpha-main"]["head"] != expect["beta-main"]["head"], "Same-name repos not distinct")
    new_json(root / MANIFEST, {
        "schemaVersion": 1, "scope": "synthetic disposable physical fixture, not test evidence",
        "baselineTag": TAG, "baselineSha": BASELINE_SHA, "baselineTree": BASELINE_TREE,
        "repos": expect, "outsideRepo": OUTSIDE, "nested": NESTED,
        "trayBeforeSha256": hashlib.sha256(TRAY_BEFORE).hexdigest(),
        "trayAfterSha256": hashlib.sha256(TRAY_AFTER).hexdigest(),
    })
    template = Path(__file__).with_name("evidence-template.json").read_bytes()
    new_file(root / "evidence" / "evidence-template.json", template)
    new_json(root / "evidence" / "before.json", snapshot(root))
    return root


def guard(root):
    require(root.is_absolute() and root.name.startswith(PREFIX) and plain_dir(root),
            "Refusing non-fixture root or link")
    p = root / MANIFEST
    require(safe_file(p), "Missing synthetic fixture manifest")
    data = json.loads(p.read_text("utf-8"))
    require(data.get("schemaVersion") == 1 and data.get("baselineSha") == BASELINE_SHA
            and data.get("baselineTree") == BASELINE_TREE and data.get("baselineTag") == TAG,
            "Wrong fixture generation or baseline")
    require(set(data["repos"]) == set(REPOS), "Unexpected repo roster")
    for role, (rel, branch) in REPOS.items():
        r = data["repos"][role]
        require(r.get("path") == rel and r.get("branch") == branch, "Invalid fixture roster")
        repo = root / rel
        require(plain_dir(repo), "Linked/missing fixture directory")
        require((repo / ".git").exists() and not (repo / ".git").is_symlink(),
                "Missing fixture Git entry")
        main_role = role if role.endswith("-main") else ("alpha-main" if role == "active" else "beta-main")
        main_repo = root / REPOS[main_role][0]
        require(plain_dir(main_repo / ".git"), "Not an isolated main Git directory")
        # Validate both top-level and common directory. A spoofed .git worktree
        # file pointing into a non-fixture repository must not be inspected.
        if role.endswith("-main"):
            require(plain_dir(repo / ".git"), "Invalid main Git directory")
        else:
            entry = repo / ".git"
            require(safe_file(entry), "Invalid linked Git entry")
            value = entry.read_text("utf-8").strip()
            require(value.startswith("gitdir: "), "Unrecognized linked Git entry")
            dest = Path(value[8:])
            if not dest.is_absolute():
                dest = repo / dest
            dest = dest.resolve()
            require(dest.parent == (main_repo / ".git" / "worktrees").resolve()
                    and plain_dir(dest), "Linked Git entry escapes fixture")
            common = dest / "commondir"
            require(safe_file(common) and (dest / common.read_text("utf-8").strip()).resolve() == (main_repo / ".git").resolve(),
                    "Linked common directory escapes fixture")
        top = Path(git(repo, "rev-parse", "--show-toplevel")).resolve()
        require(top == repo.resolve(), "Unexpected Git checkout")
        require(not git(repo, "remote"), "Refusing a repo with a remote")
        common = Path(git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve()
        require(common == (main_repo / ".git").resolve(), "Unexpected Git common directory")
    return data


def snapshot(root):
    data = guard(root)
    states = {}
    for role, (rel, _) in REPOS.items():
        repo = root / rel
        states[role] = {
            "path": str(repo), "branch": git(repo, "branch", "--show-current"),
            "head": git(repo, "rev-parse", "HEAD"),
            "status": git(repo, "status", "--porcelain=v1", "--untracked-files=all"),
            "indexEntries": git(repo, "ls-files", "--stage"),
            "filesSha256": {name: sha_file(repo / name) for name in file_list(repo)},
        }
        require(data["repos"][role]["head"] == states[role]["head"],
                "Fixture HEAD changed: " + role)
        require(data["repos"][role]["branch"] == states[role]["branch"],
                "Fixture branch changed: " + role)
    outside = root / OUTSIDE
    require(plain_dir(outside) and not (outside / ".git").exists(), "Outside control was modified")
    return {"schemaVersion": 1, "scope": "read-only synthetic Git snapshot, not OS evidence",
            "baselineSha": BASELINE_SHA, "baselineTree": BASELINE_TREE,
            "repos": states, "outsidePath": str(outside)}


def tray_edit(root, role):
    guard(root)
    require(role in ("active", "recent"), "Invalid tray role")
    repo = root / REPOS[role][0]
    require(not git(repo, "status", "--porcelain=v1", "--untracked-files=all"), "Tray worktree must start clean")
    p = repo / "tray-edit.txt"
    require(safe_file(p) and p.read_bytes() == TRAY_BEFORE, "Refusing unexpected fixture content")
    p.write_bytes(TRAY_AFTER)
    require(git(repo, "status", "--porcelain=v1", "--untracked-files=all") == " M tray-edit.txt",
            "Unexpected fixture status")
    print("Synthetic edit written:", p)


def verify_asset(asset):
    pinned = json.loads((Path(__file__).resolve().parents[1] / "packaged" / "releases.json").read_text("utf-8"))["baseline"]
    require(pinned["tag"] == TAG and pinned["commit"] == BASELINE_SHA, "Wrong release pins")
    expect = next((x for x in pinned["assets"] if x["name"] == asset.name), None)
    require(expect is not None and safe_file(asset), "Not an exact baseline asset filename")
    digest = "sha256:" + sha_file(asset)
    require(expect["bytes"] == asset.stat().st_size and expect["digest"] == digest,
            "Asset digest/size mismatch; do not install")
    return {"tag": TAG, "commit": BASELINE_SHA, "asset": asset.name,
            "size": asset.stat().st_size, "digest": digest, "scope": "bytes pinned; not signature/admission proof"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("create")
    for cmd in ("snapshot", "tray-edit"):
        p = sub.add_parser(cmd)
        p.add_argument("--root", type=Path, required=True)
        if cmd == "tray-edit":
            p.add_argument("--worktree", choices=("active", "recent"), required=True)
    p = sub.add_parser("verify-asset")
    p.add_argument("--file", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "create":
        print(create())
    elif args.action == "snapshot":
        print(json.dumps(snapshot(args.root.absolute()), ensure_ascii=False, indent=2))
    elif args.action == "tray-edit":
        tray_edit(args.root.absolute(), args.worktree)
    else:
        print(json.dumps(verify_asset(args.file.absolute()), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
