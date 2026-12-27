#!/usr/bin/python3 -I
"""Synthetic local Codex JSONL executable; no network, shell, credentials or user files.

Accepts only fixed test prompts/argv and an exact private fixture CWD/home. The
app's actual process spawn, pipes, parser and cancel behavior are outside this
fake. Never use this as a production provider.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import time

SYSTEM = "Synthetic E2E system. Read only."
NATIVE_ID = "00000000-0000-4000-8000-000000000042"
MODES = {"review-ok", "review-error", "review-hang", "session-start", "session-resume", "session-hang"}
MODEL = "fixture-model"


def refuse():
    # Do not print arbitrary argv, environment or prompt from a misdirected run.
    print("Synthetic agent fixture refused unexpected context", file=sys.stderr)
    sys.exit(76)


def context():
    root = Path(os.environ.get("GE_NATIVE_DIR", "/refused"))
    if not root.is_absolute() or root.is_symlink() or not root.name.startswith("ge-native-e2e."):
        refuse()
    base = root / "agent-bridge"
    worktree = base / "worktree"
    journal = base / "journal"
    try:
        valid = (root.resolve(strict=True) == root and
                 root.stat().st_mode & 0o077 == 0 and
                 Path(os.environ.get("HOME", "/refused")).resolve(strict=True) == root / "home" and
                 base.resolve(strict=True) == base and
                 journal.resolve(strict=True) == journal and
                 worktree.resolve(strict=True) == worktree and
                 Path.cwd() == worktree and
                 Path(__file__).resolve(strict=True) == base / "fixture-codex" and
                 (worktree / ".git").is_file())
    except OSError:
        refuse()
    if not valid:
        refuse()
    return base, journal, worktree


def record(journal, mode, suffix, value):
    # Exclusive create; refuse symlinks, duplicates, accidental overwrites.
    try:
        with (journal / (mode + "." + suffix + ".json")).open("x", encoding="utf-8") as f:
            json.dump(value, f, sort_keys=True)
    except OSError:
        refuse()


def event(obj):
    print(json.dumps(obj), flush=True)


def main():
    base, journal, worktree = context()
    argv = sys.argv[1:]
    if len(argv) == 2 and argv[0] == "--fixture-child":
        mode = argv[1]
        if mode not in ("review-hang", "session-hang"):
            refuse()
        record(journal, mode, "child", {"pid": os.getpid(), "pgid": os.getpgrp(), "cwd": str(worktree)})
        # Self-exit bound if the bridge is broken. No work besides sleeping.
        time.sleep(45)
        return
    data = sys.stdin.read(4097)
    if len(data) > 4096:
        refuse()
    mode = data.removeprefix(SYSTEM + "\n\n")
    if mode not in MODES:
        refuse()
    if mode.startswith("review-"):
        expected = ["--cd", str(worktree), "--ask-for-approval", "never",
                    "--sandbox", "read-only", "-m", MODEL, "exec", "--json", "-"]
    else:
        expected = ["exec", "-s", "read-only"]
        if mode in ("session-resume", "session-hang"):
            expected += ["resume", NATIVE_ID]
        expected += ["--skip-git-repo-check", "--json", "-m", MODEL, "-"]
    expected_text = mode if mode in ("session-resume", "session-hang") else SYSTEM + "\n\n" + mode
    if argv != expected or data != expected_text:
        refuse()
    record(journal, mode, "started", {
        "pid": os.getpid(), "pgid": os.getpgrp(), "cwd": str(worktree),
        "argv": expected, "stdin": expected_text,
    })
    if mode == "review-error":
        print("Synthetic CLI nonzero stderr without terminal", file=sys.stderr, flush=True)
        sys.exit(7)
    event({"type": "thread.started", "thread_id": NATIVE_ID if mode.startswith("session-") else "review-fixture-id"})
    # Emits transcript descriptions only; never executes these strings.
    event({"type": "item.started", "item": {"type": "command_execution", "command": "cat e2e-agent.txt"}})
    if mode.endswith("-hang"):
        # Real child process in the same group, bounded lifetime. The production
        # app must kill both; no subprocess from a real provider is used here.
        child = subprocess.Popen(["/usr/bin/python3", "-I", str(base / "fixture-codex"), "--fixture-child", mode],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL)
        for _ in range(100):
            if (journal / (mode + ".child.json")).is_file():
                record(journal, mode, "ready", {"pid": os.getpid(), "childPid": child.pid})
                break
            if child.poll() is not None:
                refuse()
            time.sleep(0.02)
        else:
            refuse()
        # If cancelled, production must return null and never emit terminal.
        time.sleep(45)
    event({"type": "item.completed", "item": {"type": "agent_message", "text": "Synthetic result " + mode}})
    event({"type": "turn.completed"})
    if mode == "review-ok":
        # Raw Rust bridge forwards both terminals, returns the first. The
        # renderer's separate terminal gate is NOT tested by this native case.
        event({"type": "item.completed", "item": {"type": "agent_message", "text": "Synthetic late terminal"}})
        event({"type": "turn.completed"})


if __name__ == "__main__":
    main()
