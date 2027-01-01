#!/usr/bin/env python3
"""Build a real, credential-free synthetic local Git history. No App launch."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess

COUNT = 120
FILES = 240
FIRST = "GE_HISTORY_001"
LAST = "GE_HISTORY_120"
def need(ok, msg):
    if not ok:
        raise RuntimeError(msg)

def owned_private(root):
    st = root.stat()
    need(os.getuid() > 0 and os.getuid() == os.geteuid() and
         os.getgid() == os.getegid(), "not a real unprivileged account")
    need(root.resolve(strict=True) == root and not root.is_symlink() and
         root.name.startswith("ge-published-plugin.") and root.parent == Path("/tmp")
         and stat.S_ISDIR(st.st_mode) and stat.S_IMODE(st.st_mode) == 0o700 and
         (st.st_uid, st.st_gid) == (os.getuid(), os.getgid()),
         "not an owned private fixture")

def git(repo, *args):
    env = {"HOME": str(repo.parent / "home"), "PATH": "/usr/bin:/bin",
           "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
           "GIT_ALLOW_PROTOCOL": "", "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C",
           "GIT_AUTHOR_DATE": "2020-01-01T00:00:00+00:00",
           "GIT_COMMITTER_DATE": "2020-01-01T00:00:00+00:00"}
    return subprocess.check_output(["/usr/bin/git", "-C", str(repo), *args],
                                   env=env, stderr=subprocess.STDOUT, timeout=30).decode().strip()

def verify(root):
    owned_private(root)
    repo = root / "FixtureRepo"
    need(repo.resolve(strict=True) == repo and not repo.is_symlink() and
         (repo / ".git").is_dir() and not (repo / ".git").is_symlink(),
         "fixture checkout identity changed")
    log = git(repo, "log", "--format=%H %s").splitlines()
    need(len(log) == COUNT and all(re.fullmatch(r"[a-f0-9]{40} GE_HISTORY_\d{3}", item)
                                  for item in log), "unexpected local history")
    commits = {s: h for h, s in (line.split(" ", 1) for line in log)}
    need([line.split(" ", 1)[1] for line in log] ==
         [f"GE_HISTORY_{i:03}" for i in range(COUNT, 0, -1)], "history order changed")
    head = commits[LAST]
    need(git(repo, "rev-parse", "HEAD") == head and
         git(repo, "rev-parse", "--show-toplevel") == str(repo) and
         git(repo, "rev-parse", "--show-object-format") == "sha1" and
         git(repo, "symbolic-ref", "--short", "HEAD") == "main" and
         not git(repo, "remote") and not git(repo, "status", "--porcelain=v1"),
         "unexpected checkout or Git state")
    files = [f"fixture-{i:03}.txt" for i in range(1, FILES + 1)]
    need(git(repo, "diff-tree", "--no-commit-id", "--name-only", "-r", head).splitlines()
         == files, "long commit file set changed")
    for i, name in enumerate(files, 1):
        expected = "\n".join(f"GE_DIFF_{i:03}_{line:03}" for line in
                             range(1, 161 if i in (1, FILES) else 3)) + "\n"
        p = repo / name
        need(p.is_file() and not p.is_symlink() and p.read_text() == expected,
             "synthetic marker content changed")
    return {"head": head, "commits": commits, "files": files,
            "firstMarker": "GE_DIFF_001_001", "lastStart": "GE_DIFF_240_001",
            "lastEnd": "GE_DIFF_240_160", "caseAdmitted": False}

def seed(root):
    owned_private(root)
    need(not any(root.iterdir()), "fixture root must be empty")
    old_umask = os.umask(0o077)
    try:
        for name in ("home", "data", "config", "cache", "runtime", "FixtureRepo"):
            (root / name).mkdir(mode=0o700)
        repo = root / "FixtureRepo"
        git(repo, "init", "--object-format=sha1", "-b", "main")
        git(repo, "config", "user.name", "GE Synthetic Test")
        git(repo, "config", "user.email", "test@example.invalid")
        git(repo, "config", "commit.gpgsign", "false")
        (repo / "seed.txt").write_text("GE local history seed\n")
        git(repo, "add", "seed.txt")
        git(repo, "commit", "-m", FIRST)
        for i in range(2, COUNT):
            git(repo, "commit", "--allow-empty", "-m", f"GE_HISTORY_{i:03}")
        for i in range(1, FILES + 1):
            (repo / f"fixture-{i:03}.txt").write_text(
                "\n".join(f"GE_DIFF_{i:03}_{line:03}" for line in
                          range(1, 161 if i in (1, FILES) else 3)) + "\n")
        git(repo, "add", ".")
        git(repo, "commit", "-m", LAST)
        # Only the normal, already qualified recent-repo and preference fields.
        # No documents, synthetic MR, account, grants, pre-enabled plugin or IPC.
        settings = root / "data" / "io.github.flowforever.gitdesktop"
        settings.mkdir(mode=0o700)
        (settings / "settings.json").write_text(json.dumps({"settings": {
            "recentRepos": [{"path": str(repo), "name": "FixtureRepo",
                             "lastOpenedAt": "2027-01-01T00:00:00Z"}],
            "analyticsEnabled": False, "recordReplay": False,
            "seenAnalyticsNotice": True, "autoCheckUpdates": False,
            "autoFetch": False, "closeToTray": False, "theme": "light",
            "uiLanguage": "en"}}))
        return verify(root)
    finally:
        os.umask(old_umask)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    print(json.dumps(verify(args.root) if args.verify else seed(args.root), sort_keys=True))
